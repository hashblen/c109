#!/usr/bin/env python3
"""Shared helpers for the Circle.ms classic WebCatalog download scripts.

Standard library only (Python 3.9+). Used by fetch_data.py and fetch_images.py.
"""
import collections
import gzip
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from email.utils import parsedate_to_datetime
from http.cookies import SimpleCookie

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_BASE = "https://classic-webcatalog.circle.ms"
DEFAULT_COOKIE_FILE = os.path.join(ROOT, "cookies.txt")
ALT_COOKIE_FILE = os.path.join(ROOT, "cookie.txt")  # accepted as a fallback spelling
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36"
)


class CookieError(Exception):
    pass


def _cookie_from_json(obj):
    """Cookie-Editor / Playwright storage_state style JSON export."""
    cookies = obj.get("cookies") if isinstance(obj, dict) else obj
    if not isinstance(cookies, list):
        return None
    parts = []
    for c in cookies:
        if not isinstance(c, dict):
            continue
        name, value = c.get("name"), c.get("value")
        if not name or value is None:
            continue
        domain = str(c.get("domain") or "").lower()
        if domain and "circle.ms" not in domain:
            continue
        parts.append("%s=%s" % (name, value))
    return "; ".join(parts) if parts else None


def parse_cookie_text(text):
    """Accept several common formats and return a single Cookie header value.

    Supported:
      * "Cookie: name=value; name2=value2" (copied request header line)
      * "name=value; name2=value2" (raw value / multi-line list of pairs)
      * a copied cURL command containing -H 'cookie: ...' or -b '...'
      * Netscape cookies.txt (tabs) - only entries for circle.ms domains
      * JSON cookie export (list of {name, value, domain})
    """
    text = text.lstrip("\ufeff").strip()
    if not text:
        return None

    if text[0] in "[{":
        try:
            c = _cookie_from_json(json.loads(text))
            if c:
                return c
        except Exception:
            pass

    # 1) cookie header anywhere (plain header line or inside a copied cURL command)
    m = re.search(r"(?i)cookie:\s*([^'\"\r\n]+)", text)
    if m:
        val = m.group(1).strip().rstrip(";").strip()
        if "=" in val:
            return val

    # 1b) curl -b '<cookie>' / --cookie '<cookie>'
    m = re.search(r"(?i)(?:-b|--cookie)\s+['\"]([^'\"]+=[^'\"]*)['\"]", text)
    if m:
        return m.group(1).strip()

    # 2) Netscape cookies.txt
    ns = []
    for raw in text.splitlines():
        line = raw
        if line.startswith("#HttpOnly_"):
            line = line[len("#HttpOnly_"):]
        elif line.lstrip().startswith("#") or not line.strip():
            continue
        parts = line.rstrip("\r\n").split("\t")
        if len(parts) >= 7 and "circle.ms" in parts[0].lower():
            ns.append("%s=%s" % (parts[5], parts[6]))
    if ns:
        return "; ".join(ns)

    # 3) plain "name=value; name2=value2" pairs, possibly across lines
    pairs = []
    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        s = re.sub(r"(?i)^cookie:\s*", "", s)
        for piece in s.split(";"):
            piece = piece.strip()
            if "=" in piece and " " not in piece.split("=", 1)[0]:
                pairs.append(piece)
    if pairs:
        return "; ".join(pairs)
    return None


def load_cookie(cookie=None, cookie_file=None):
    """Resolve the Cookie header from --cookie, $CWC_COOKIE or cookies.txt.

    When no --cookie-file is given, cookies.txt is preferred and cookie.txt is
    accepted as a fallback spelling in the project root.
    """
    if cookie and cookie.strip():
        return cookie.strip()
    env = os.environ.get("CWC_COOKIE")
    if env and env.strip():
        return parse_cookie_text(env) or env.strip()
    if cookie_file:
        path = cookie_file
    elif os.path.exists(DEFAULT_COOKIE_FILE):
        path = DEFAULT_COOKIE_FILE
    elif os.path.exists(ALT_COOKIE_FILE):
        path = ALT_COOKIE_FILE
    else:
        path = DEFAULT_COOKIE_FILE
    if os.path.exists(path):
        with open(path, encoding="utf-8-sig", errors="replace") as f:
            c = parse_cookie_text(f.read())
        if c:
            return c
        raise CookieError("Cookie file exists but no cookie pairs were found in it: %s" % path)
    raise CookieError(
        "No cookie was given.\n"
        "Log in at https://classic-webcatalog.circle.ms/ in a browser, open DevTools > Network,\n"
        "click a request to classic-webcatalog.circle.ms, copy the value of its `cookie:` request\n"
        "header, and save it as a single line in:\n"
        "    %s\n"
        "    Cookie: name=value; name2=value2; ...\n"
        "(cookie.txt is accepted as well.)\n"
        "Alternatively pass --cookie \"...\" or set the CWC_COOKIE environment variable."
        % DEFAULT_COOKIE_FILE
    )


class CookieJar:
    """Thread-safe cookie store seeded from a Cookie header.

    The classic site rotates trial/viewing-limit cookies through Set-Cookie
    response headers.  A plain static header would go stale after the first
    rotation, so every response is fed back into this jar and later requests
    use the latest values.
    """

    def __init__(self, cookie=None):
        self._lock = threading.Lock()
        self._cookies = collections.OrderedDict()
        if cookie:
            for piece in cookie.split(";"):
                piece = piece.strip()
                if "=" not in piece:
                    continue
                name, value = piece.split("=", 1)
                name = name.strip()
                if name:
                    self._cookies[name] = value.strip()

    def header(self):
        with self._lock:
            return "; ".join("%s=%s" % (k, v) for k, v in self._cookies.items())

    def update_from_headers(self, headers):
        if headers is None:
            return
        try:
            values = headers.get_all("Set-Cookie") or []
        except Exception:
            values = []
        for raw in values:
            self._apply_set_cookie(raw)

    def _apply_set_cookie(self, raw):
        now = time.time()
        name = value = None
        expired = False
        try:
            sc = SimpleCookie()
            sc.load(raw)
            for n, morsel in sc.items():
                name, value = n, morsel.value
                max_age = morsel["max-age"]
                if max_age:
                    try:
                        expired = int(max_age) <= 0
                    except ValueError:
                        pass
                if not expired and morsel["expires"]:
                    try:
                        dt = parsedate_to_datetime(morsel["expires"])
                        expired = dt.timestamp() <= now
                    except Exception:
                        pass
                break
        except Exception:
            name = None
        if name is None:
            # Fallback for values SimpleCookie cannot parse: take the first pair.
            first = raw.split(";", 1)[0]
            if "=" not in first:
                return
            name, value = first.split("=", 1)
            name, value = name.strip(), value.strip()
            low = raw.lower()
            if re.search(r"max-age\s*=\s*0\b", low) or re.search(r"max-age\s*=\s*-\d+", low):
                expired = True
        if not name:
            return
        with self._lock:
            if expired:
                self._cookies.pop(name, None)
            else:
                self._cookies[name] = value
                self._cookies.move_to_end(name)


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_local = threading.local()


def _opener():
    op = getattr(_local, "opener", None)
    if op is None:
        op = urllib.request.build_opener(_NoRedirect)
        _local.opener = op
    return op


class Response:
    __slots__ = ("status", "headers", "body", "error")

    def __init__(self, status, headers, body, error):
        self.status = status
        self.headers = headers
        self.body = body
        self.error = error

    def header(self, name, default=""):
        if self.headers is None:
            return default
        return self.headers.get(name, default) or default

    @property
    def location(self):
        return self.header("Location")


def is_redirect(resp):
    return resp.status in (301, 302, 303, 307, 308)


def is_login_redirect(resp):
    return is_redirect(resp) and "/account/login" in resp.location.lower()


def _http_request(url, cookie, timeout=20, referer=None, accept=None, data=None, extra_headers=None):
    """Send a request without following redirects. Never raises for HTTP/network errors.

    cookie may be a plain Cookie header string or a CookieJar.  When a jar is
    passed, Set-Cookie headers from the response are stored back into it.
    """
    jar = cookie if isinstance(cookie, CookieJar) else None
    headers = {
        "User-Agent": UA,
        "Accept": accept or "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
        "Cache-Control": "no-cache",
    }
    cookie_header = jar.header() if jar is not None else (cookie or "")
    if cookie_header:
        headers["Cookie"] = cookie_header
    if referer:
        headers["Referer"] = referer
    if data is not None:
        headers["Content-Type"] = "application/x-www-form-urlencoded; charset=UTF-8"
    if extra_headers:
        headers.update(extra_headers)
    req = urllib.request.Request(url, data=data, headers=headers)
    try:
        resp = _opener().open(req, timeout=timeout)
        status = resp.status
        rh = resp.headers
        body = resp.read()
        if (rh.get("Content-Encoding") or "").lower() == "gzip":
            body = gzip.decompress(body)
        if jar is not None:
            jar.update_from_headers(rh)
        return Response(status, rh, body, None)
    except urllib.error.HTTPError as e:
        body = b""
        try:
            body = e.read()
        except Exception:
            pass
        if jar is not None:
            jar.update_from_headers(e.headers)
        return Response(e.code, e.headers, body, None)
    except Exception as e:  # URLError, timeout, connection reset, ...
        return Response(0, None, b"", "%s: %s" % (type(e).__name__, e))


def http_get(url, cookie, timeout=20, referer=None, accept=None):
    """GET url without following redirects. Never raises for HTTP/network errors."""
    return _http_request(url, cookie, timeout=timeout, referer=referer, accept=accept)


def http_post(url, fields, cookie, timeout=20, referer=None, accept=None, xhr=True):
    """POST application/x-www-form-urlencoded without following redirects.

    Unlike http_get, an explicit Content-Type header is sent.  When xhr is true
    (the default) the X-Requested-With header used by the classic site's jQuery
    AJAX calls is included as well.
    """
    data = urllib.parse.urlencode(fields or {}).encode("utf-8")
    extra = {"X-Requested-With": "XMLHttpRequest"} if xhr else None
    return _http_request(url, cookie, timeout=timeout, referer=referer, accept=accept,
                         data=data, extra_headers=extra)


def base_url(arg=None):
    b = arg or os.environ.get("CWC_BASE_URL") or DEFAULT_BASE
    return b.rstrip("/")
