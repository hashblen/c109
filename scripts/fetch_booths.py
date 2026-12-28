#!/usr/bin/env python3
"""Download the C109 corporate booth data (企業ブース, classic hall c1).

The classic WebCatalog serves the corporate booths from:

    GET  <base>/Booth                  list page 1 (23 booths per page, 6 pages)
    GET  <base>/Booth?page=N           list pages 2..6
    GET  <base>/Booth/<id>             detail page (name, booth number, description, links)
    GET  <base>/Booth/Image/<id>       booth cut image (PNG, 1000x750)
    GET  <base>/Map/Booth/c1           booth map page (contains the anti-forgery token)
    POST <base>/Map/GetBoothPosition   booth rectangles for map scales 30 and 120

Raw JSON outputs (default data/booths/raw/):
    list.json      all list entries (id, name, image, group, page)
    details.json   per-booth detail fields parsed from /Booth/<id>
    position.json  raw response of /Map/GetBoothPosition (boothList, minimapSettings)

Images (default data/booths/images/):
    <id>.<png|jpg|gif|webp>   booth cut images

Everything is resumable: existing raw files / valid images are skipped unless
--force is given.  The same cookie resolution as the other scripts is used
(cookies.txt preferred, cookie.txt fallback, CWC_COOKIE, --cookie, --cookie-file).

Usage:
    python scripts/fetch_booths.py
    python scripts/fetch_booths.py --force
    python scripts/fetch_booths.py --skip-images
"""
import argparse
import html as html_lib
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cwc_common as cwc

AREA = "c1"
IMAGE_EXTS = ("png", "jpg", "gif", "webp")
MAGIC = (
    (b"\x89PNG\r\n\x1a\n", "png"),
    (b"\xff\xd8\xff", "jpg"),
    (b"GIF87a", "gif"),
    (b"GIF89a", "gif"),
)
TAG_RE = re.compile(r"<[^>]+>")
WS_RE = re.compile(r"[ \t\r\f\v]+")


# --------------------------------------------------------------------------
# HTML parsing
# --------------------------------------------------------------------------
def _text(fragment):
    """Strip tags/entities and normalise whitespace, preserving line breaks."""
    s = re.sub(r"(?i)<br\s*/?>", "\n", fragment or "")
    s = re.sub(r"(?i)</(?:div|p|li|tr|h[1-6])>", "\n", s)
    s = TAG_RE.sub("", s)
    s = html_lib.unescape(s)
    lines = [WS_RE.sub(" ", line).strip() for line in s.replace("\r\n", "\n").replace("\r", "\n").split("\n")]
    out = []
    for line in lines:
        if line or (out and out[-1]):
            out.append(line)
    return "\n".join(out).strip()


def parse_list_page(html):
    """Parse one /Booth list page -> {booths, total, max_page}."""
    total = None
    m = re.search(r"([\d,]+)\s*件中", html)
    if m:
        try:
            total = int(m.group(1).replace(",", ""))
        except ValueError:
            total = None
    max_page = 1
    for pm in re.finditer(r"Booth\?page=(\d+)", html):
        max_page = max(max_page, int(pm.group(1)))

    ul = re.search(r'<ul[^>]*class="[^"]*m-boothlist[^"]*"[^>]*>(.*?)</ul>', html, re.S)
    segment = ul.group(1) if ul else html
    booths = []
    group = ""
    for li in re.finditer(r"<li[^>]*>(.*?)</li>", segment, re.S):
        inner = li.group(1)
        head = re.search(r'<div[^>]*class="[^"]*d-booth-head[^"]*"[^>]*>\s*<div[^>]*>(.*?)</div>', inner, re.S)
        if head:
            group = _text(head.group(1)).replace("\n", " ")
            continue
        if "booth-cut" not in inner and "data-webcatalog-booth-id" not in inner:
            continue
        bid = re.search(r'data-webcatalog-booth-id="(\d+)"', inner) or re.search(r'href="/Booth/(\d+)"', inner)
        if not bid:
            continue
        name = ""
        nm = re.search(r'data-webcatalog-booth-name="([^"]*)"', inner)
        if nm:
            name = html_lib.unescape(nm.group(1)).strip()
        if not name:
            alt = re.search(r'<img[^>]*alt="([^"]*)"', inner)
            if alt:
                name = html_lib.unescape(alt.group(1)).strip()
        img = ""
        im = re.search(r'data-webcatalog-booth-cut="([^"]*)"', inner)
        if im:
            img = html_lib.unescape(im.group(1)).strip()
        if not img:
            img = "/Booth/Image/%s" % bid.group(1)
        booths.append({"id": int(bid.group(1)), "name": name, "image": img, "group": group})
    return {"booths": booths, "total": total, "max_page": max_page}


def parse_detail_page(html, booth_id):
    """Parse one /Booth/<id> detail page -> raw detail dict."""
    table = re.search(r'<table[^>]*class="[^"]*m-companytable__table[^"]*"[^>]*>(.*?)</table>', html, re.S)
    if not table:
        raise ValueError("booth detail table not found")
    fields = {}
    for row in re.finditer(r"<tr[^>]*>(.*?)</tr>", table.group(1), re.S):
        cell = re.search(r"<th[^>]*>(.*?)</th>\s*<td[^>]*>(.*?)</td>", row.group(1), re.S)
        if not cell:
            continue
        label = _text(cell.group(1)).replace("\n", "")
        fields.setdefault(label, cell.group(2))

    name = _text(fields.get("ブース名", ""))
    if not name:
        h1 = re.search(r'<h1[^>]*class="[^"]*m-section-head__title[^"]*"[^>]*>(.*?)</h1>', html, re.S)
        if h1:
            name = _text(h1.group(1)).replace("\n", " ")

    number = None
    num_txt = _text(fields.get("ブース番号", "")).replace("\n", "")
    if num_txt:
        digits = re.sub(r"[^\d]", "", num_txt)
        number = int(digits) if digits and digits == num_txt.strip() else num_txt

    desc_raw = fields.get("出展内容", "")
    parts = []
    for chunk in re.split(r"(?i)<hr\s*/?>", desc_raw):
        txt = _text(chunk)
        if txt:
            parts.append(txt)
    description = "\n\n".join(parts)

    links = []
    link_raw = fields.get("公式リンク", "")
    for a in re.finditer(r'<a[^>]*href="([^"]*)"', link_raw, re.S):
        href = html_lib.unescape(a.group(1)).strip()
        if not href or href.startswith("#") or href.lower().startswith("javascript:"):
            continue
        if href not in links:
            links.append(href)

    return {
        "id": int(booth_id),
        "name": name,
        "number": number,
        "description": description,
        "links": links,
        "imageUrl": "/Booth/Image/%d" % int(booth_id),
    }


def parse_antiforgery(html):
    """Return (field_name, token_value) from ComiketWebCatalog.AntiForgeryToken."""
    m = re.search(
        r"AntiForgeryToken\s*=\s*\{\s*name\s*:\s*['\"]([^'\"]+)['\"]\s*,\s*value\s*:\s*['\"]([^'\"]+)['\"]",
        html, re.S)
    if not m:
        raise ValueError("AntiForgeryToken not found in map page")
    return m.group(1), m.group(2)


def image_ext(body):
    """Return the image extension for a response body, or None if not an image."""
    if not body:
        return None
    for magic, ext in MAGIC:
        if body.startswith(magic):
            return ext
    if len(body) >= 12 and body[:4] == b"RIFF" and body[8:12] == b"WEBP":
        return "webp"
    return None


def existing_image(images_dir, booth_id):
    """Return path of an existing valid image for booth_id, or None."""
    for ext in IMAGE_EXTS:
        path = os.path.join(images_dir, "%d.%s" % (booth_id, ext))
        if os.path.isfile(path):
            try:
                with open(path, "rb") as f:
                    head = f.read(16)
            except OSError:
                continue
            if image_ext(head) is not None:
                return path
    return None


def _rel(path):
    try:
        p = os.path.relpath(path, cwc.ROOT)
        return path if p.startswith("..") else p
    except ValueError:
        return path


def _write_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def _save_bytes(path, body):
    tmp = path + ".tmp"
    with open(tmp, "wb") as f:
        f.write(body)
    os.replace(tmp, path)


def _now():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _check_html_response(resp, what):
    """Return (error_message, is_auth_error)."""
    if resp.error:
        return "network error: %s" % resp.error, False
    if cwc.is_login_redirect(resp):
        return "authentication failed (redirected to /Account/Login)", True
    if resp.status != 200:
        return "HTTP %s%s" % (resp.status, (" -> " + resp.location) if resp.location else ""), False
    return None, False


# --------------------------------------------------------------------------
# Steps
# --------------------------------------------------------------------------
def fetch_list(base, jar, out_dir, timeout, force, delay=0.0):
    path = os.path.join(out_dir, "list.json")
    if os.path.exists(path) and not force:
        try:
            with open(path, encoding="utf-8") as f:
                old = json.load(f)
            pages = old.get("pages") or []
            booths = old.get("booths") or []
            if (isinstance(old, dict) and booths and pages and old.get("pageCount") == len(pages)
                    and old.get("total") in (None, len(booths))):
                ids = [int(b["id"]) for b in booths]
                if len(ids) == len(set(ids)):
                    print("  list: already present, skipped (%d booths, %d pages)" % (len(booths), len(pages)))
                    return old, 0
        except Exception:
            pass

    err, auth = None, False
    pages = []
    total = None
    first = cwc.http_get(base + "/Booth", jar, timeout=timeout, referer=base + "/Booth")
    err, auth = _check_html_response(first, "booth list")
    if err:
        print("  list: FAILED - %s" % err)
        return None, 2 if auth else 1
    p1 = parse_list_page(first.body.decode("utf-8", errors="replace"))
    total = p1["total"]
    page_count = max(1, p1["max_page"])
    pages.append({"page": 1, "booths": p1["booths"]})
    for page in range(2, page_count + 1):
        if delay:
            time.sleep(delay)
        resp = cwc.http_get("%s/Booth?page=%d" % (base, page), jar, timeout=timeout,
                            referer="%s/Booth" % base)
        err, auth = _check_html_response(resp, "booth list page %d" % page)
        if err:
            print("  list page %d: FAILED - %s" % (page, err))
            return None, 2 if auth else 1
        parsed = parse_list_page(resp.body.decode("utf-8", errors="replace"))
        pages.append({"page": page, "booths": parsed["booths"]})
        if parsed["total"] and not total:
            total = parsed["total"]
        if parsed["max_page"] > page_count:
            page_count = parsed["max_page"]

    booths = []
    for pg in pages:
        for b in pg["booths"]:
            b2 = dict(b)
            b2["page"] = pg["page"]
            b2["number"] = b["id"] - 2400000 if b["id"] >= 2400000 else None
            booths.append(b2)
    ids = [b["id"] for b in booths]
    if not booths:
        print("  list: FAILED - no booths found on the list pages")
        return None, 1
    if len(ids) != len(set(ids)):
        print("  list: FAILED - duplicate booth ids in list pages")
        return None, 1
    if total is not None and len(booths) != total:
        print("  list: FAILED - parsed %d booths but the page says %d" % (len(booths), total))
        return None, 1
    data = {
        "source": base + "/Booth",
        "fetchedAt": _now(),
        "total": total if total is not None else len(booths),
        "pageCount": len(pages),
        "pages": pages,
        "booths": booths,
    }
    _write_json(path, data)
    print("  list: saved %s (%d booths on %d pages, %d per page)" % (
        _rel(path), len(booths), len(pages), len(pages[0]["booths"])))
    return data, 0


def fetch_details(base, jar, out_dir, timeout, force, booth_ids, names_by_id, delay):
    path = os.path.join(out_dir, "details.json")
    stored = {}
    if os.path.exists(path) and not force:
        try:
            with open(path, encoding="utf-8") as f:
                old = json.load(f)
            if isinstance(old, dict) and isinstance(old.get("booths"), dict):
                stored = old["booths"]
        except Exception:
            stored = {}

    want = [str(i) for i in booth_ids]
    todo = [int(k) for k in want if k not in stored]
    if not todo:
        print("  details: already present, skipped (%d booths)" % len([k for k in want if k in stored]))
        return stored, 0
    print("  details: fetching %d / %d booth page(s) ..." % (len(todo), len(want)))
    failed = 0
    auth_fail = False
    done_new = 0
    for i, bid in enumerate(todo):
        if delay and i:
            time.sleep(delay)
        resp = cwc.http_get("%s/Booth/%d" % (base, bid), jar, timeout=timeout,
                            referer="%s/Booth" % base)
        err, auth = _check_html_response(resp, "booth %d" % bid)
        if err:
            print("    booth %d: FAILED - %s" % (bid, err))
            if auth:
                auth_fail = True
                break
            failed += 1
            continue
        try:
            detail = parse_detail_page(resp.body.decode("utf-8", errors="replace"), bid)
        except ValueError as e:
            print("    booth %d: FAILED - %s" % (bid, e))
            failed += 1
            continue
        if not detail["name"]:
            detail["name"] = names_by_id.get(bid, "")
        stored[str(bid)] = detail
        done_new += 1
        if done_new % 10 == 0:
            _write_json(path, {"source": base + "/Booth/<id>", "fetchedAt": _now(), "booths": stored})
            print("    ... %d / %d" % (len([k for k in want if k in stored]), len(want)))
    # keep only booths that are in the current list
    pruned = {k: stored[k] for k in want if k in stored}
    _write_json(path, {"source": base + "/Booth/<id>", "fetchedAt": _now(), "booths": pruned})
    print("  details: saved %s (%d booths%s)" % (
        _rel(path), len(pruned), ", %d failed" % failed if failed else ""))
    if auth_fail:
        return pruned, 2
    return pruned, (1 if failed else 0)


def fetch_position(base, jar, out_dir, timeout, force, area=AREA):
    path = os.path.join(out_dir, "position.json")
    if os.path.exists(path) and not force:
        try:
            with open(path, encoding="utf-8") as f:
                old = json.load(f)
            if isinstance(old, dict) and isinstance(old.get("boothList"), list) and isinstance(old.get("minimapSettings"), list):
                print("  position: already present, skipped (%d raw entries)" % len(old["boothList"]))
                return old, 0
        except Exception:
            pass

    page_url = "%s/Map/Booth/%s" % (base, area)
    resp = cwc.http_get(page_url, jar, timeout=timeout, referer=base + "/Map")
    err, auth = _check_html_response(resp, "booth map page")
    if err:
        print("  position: FAILED - %s" % err)
        return None, 2 if auth else 1
    try:
        field_name, token = parse_antiforgery(resp.body.decode("utf-8", errors="replace"))
    except ValueError as e:
        print("  position: FAILED - %s" % e)
        return None, 1
    resp = cwc.http_post(
        base + "/Map/GetBoothPosition", {field_name: token}, jar, timeout=timeout,
        referer=page_url, accept="application/json, text/javascript, */*; q=0.01")
    err, auth = _check_html_response(resp, "booth position")
    if err:
        print("  position: FAILED - %s" % err)
        return None, 2 if auth else 1
    ctype = resp.header("Content-Type")
    if "json" not in ctype.lower():
        print("  position: FAILED - unexpected Content-Type %r (login page?)" % ctype)
        return None, 1
    try:
        data = json.loads(resp.body.decode("utf-8"))
    except Exception as e:
        print("  position: FAILED - invalid JSON: %s" % e)
        return None, 1
    if not isinstance(data, dict) or not isinstance(data.get("boothList"), list):
        print("  position: FAILED - JSON has no boothList")
        return None, 1
    area_entries = [b for b in data["boothList"] if b.get("AreaName") == area]
    if not area_entries:
        print("  position: FAILED - no boothList entries for area %s" % area)
        return None, 1
    _write_json(path, data)
    print("  position: saved %s (%d entries, %d booths in %s)" % (
        _rel(path), len(data["boothList"]), len({b.get("Id") for b in area_entries}), area))
    return data, 0


def fetch_images(base, jar, images_dir, timeout, force, booth_ids, delay):
    os.makedirs(images_dir, exist_ok=True)
    saved = skipped = failed = auth_fail = 0
    todo = []
    for bid in booth_ids:
        if not force and existing_image(images_dir, bid):
            skipped += 1
        else:
            todo.append(bid)
    if not todo:
        print("  images: already present, skipped (%d images)" % skipped)
        return 0
    print("  images: downloading %d / %d image(s) (skipped %d) ..." % (len(todo), len(booth_ids), skipped))
    for i, bid in enumerate(todo):
        if delay and i:
            time.sleep(delay)
        body = None
        err = None
        for attempt in range(3):
            resp = cwc.http_get(
                "%s/Booth/Image/%d" % (base, bid), jar, timeout=timeout,
                referer="%s/Booth/%d" % (base, bid),
                accept="image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8")
            if resp.error:
                err = "network error: %s" % resp.error
            elif cwc.is_login_redirect(resp):
                print("    image %d: FAILED - authentication failed (redirected to /Account/Login)" % bid)
                auth_fail = True
                break
            elif resp.status != 200:
                err = "HTTP %s" % resp.status
                if resp.status < 500 and resp.status != 429:
                    break
            else:
                ext = image_ext(resp.body)
                if ext:
                    body = (resp.body, ext)
                    break
                err = "not an image (Content-Type %r, %d bytes)" % (resp.header("Content-Type"), len(resp.body))
                break
            if attempt < 2:
                time.sleep(0.4 * (attempt + 1))
        if auth_fail:
            break
        if body is None:
            print("    image %d: FAILED - %s" % (bid, err))
            failed += 1
            continue
        blob, ext = body
        for old_ext in IMAGE_EXTS:
            if old_ext != ext:
                old_path = os.path.join(images_dir, "%d.%s" % (bid, old_ext))
                if os.path.exists(old_path):
                    try:
                        os.remove(old_path)
                    except OSError:
                        pass
        _save_bytes(os.path.join(images_dir, "%d.%s" % (bid, ext)), blob)
        saved += 1
        if saved % 20 == 0:
            print("    ... %d / %d" % (saved, len(todo)))
    print("  images: saved %d, skipped %d, failed %d (%s)" % (
        saved, skipped, failed, _rel(images_dir)))
    if auth_fail:
        return 2
    return 1 if failed else 0


def main(argv=None):
    ap = argparse.ArgumentParser(description="Fetch C109 corporate booth data and images")
    ap.add_argument("--cookie", default=None, help="Cookie header value")
    ap.add_argument("--cookie-file", default=None, help="Path to cookies.txt (default: project cookies.txt / cookie.txt)")
    ap.add_argument("--base-url", default=None, help="Origin override (default: classic-webcatalog.circle.ms)")
    ap.add_argument("--out", default=None, help="Raw output directory (default: data/booths/raw)")
    ap.add_argument("--images", default=None, help="Image output directory (default: data/booths/images)")
    ap.add_argument("--timeout", type=int, default=25, help="Per-request timeout in seconds")
    ap.add_argument("--delay", type=float, default=0.03, help="Pause between requests in seconds")
    ap.add_argument("--force", action="store_true", help="Refetch even if raw files / images exist")
    ap.add_argument("--skip-details", action="store_true", help="Do not fetch /Booth/<id> detail pages")
    ap.add_argument("--skip-position", action="store_true", help="Do not fetch /Map/GetBoothPosition")
    ap.add_argument("--skip-images", action="store_true", help="Do not download booth cut images")
    args = ap.parse_args(argv)
    args.delay = max(0.0, args.delay)

    out_dir = args.out or os.path.join(cwc.ROOT, "data", "booths", "raw")
    images_dir = args.images or os.path.join(cwc.ROOT, "data", "booths", "images")
    os.makedirs(out_dir, exist_ok=True)
    base = cwc.base_url(args.base_url)

    try:
        cookie = cwc.load_cookie(args.cookie, args.cookie_file)
    except cwc.CookieError as e:
        print("ERROR: %s" % e)
        print("The booth pages require a logged-in session cookie. See DOWNLOAD_PROCESS.md section 3.")
        return 2
    jar = cwc.CookieJar(cookie)

    print("fetching corporate booth data from %s ..." % base)
    rc = 0
    list_data, r = fetch_list(base, jar, out_dir, args.timeout, args.force, args.delay)
    rc = max(rc, r)
    if list_data is None:
        return rc or 1
    booths = list_data["booths"]
    booth_ids = [int(b["id"]) for b in booths]
    names_by_id = {int(b["id"]): b.get("name", "") for b in booths}

    if not args.skip_details:
        _, r = fetch_details(base, jar, out_dir, args.timeout, args.force, booth_ids, names_by_id, args.delay)
        rc = max(rc, r)
    if not args.skip_position:
        _, r = fetch_position(base, jar, out_dir, args.timeout, args.force, AREA)
        rc = max(rc, r)
    if not args.skip_images:
        r = fetch_images(base, jar, images_dir, args.timeout, args.force, booth_ids, args.delay)
        rc = max(rc, r)

    if rc == 2:
        print("authentication failed; re-run with a fresh cookie. Downloaded files were kept.")
        return 2
    if rc:
        print("done with some failures; re-run to retry missing items.")
        return rc
    print("OK (%d booths). Next: python scripts/build_booths.py" % len(booths))
    return 0


if __name__ == "__main__":
    sys.exit(main())
