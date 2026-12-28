#!/usr/bin/env python3
"""Download the full circle list from classic-webcatalog.circle.ms (event 240 / C109).

Fetches every /CircleRapid/Cut2 page of days 1-3 and writes:
    data/raw/classic-day1.json   (321 pages, 11,098 entries)
    data/raw/classic-day2.json   (318 pages, 10,994 entries)
    data/raw/classic-day3.json   (316 pages, 10,922 entries)
which are the inputs of scripts/build_data.py.

How the viewing limit is handled
--------------------------------
The classic site serves the Cut2 list only during a free viewing window of about
180 seconds.  When the window runs out, Cut2 requests are answered with a
redirect (observed: 302 to http://docs.circle.ms/feature/error/index.html) for
about 300 seconds.  The first successful Cut2 request after that cooldown opens
a new 180 s window.  On a typical connection the 955 pages finish within one
window with 16 workers; otherwise the cycle logic below finishes the rest.

* 302 to /Account/Login            -> the cookie is missing/expired: abort.
* any other non-200 or 200 lacking
  the TheModel JSON                -> we are in the cooldown: stop issuing new
                                      requests, sleep --cooldown seconds, then
                                      retry only the pages still missing.
* existing complete day files are skipped, so the script is resumable.

Set-Cookie headers are applied to the session cookie jar as the trial-state
cookies rotate.  All 955 pages are kept in memory per day while retrying and
written atomically only once the day is complete.

Usage:
    python scripts/fetch_data.py                 # uses cookies.txt
    python scripts/fetch_data.py --force         # refetch everything
    python scripts/fetch_data.py --days 2        # only day 2
"""
import argparse
import json
import os
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cwc_common as cwc

EVENT_ID = 240
DEFAULT_PAGES = {1: 321, 2: 318, 3: 316}  # C109 (event 240)
EXPECTED_MAIN_BY_DAY = {1: 10345, 2: 9789, 3: 10059}  # C109 (event 240)
EXPECTED_MAIN = sum(EXPECTED_MAIN_BY_DAY.values())  # 30193
MODEL_RE = re.compile(r'<script[^>]*\bid=["\']TheModel["\'][^>]*>(.*?)</script>', re.S)


def parse_model(text):
    m = MODEL_RE.search(text)
    if not m:
        return None
    try:
        data = json.loads(m.group(1))
    except Exception:
        return None
    return data if isinstance(data, dict) else None


def classify(resp):
    """Return (kind, payload) where kind is ok / auth / blocked / error."""
    if resp.error:
        return "error", resp.error
    if cwc.is_login_redirect(resp):
        return "auth", "redirected to /Account/Login"
    if resp.status == 200:
        text = resp.body.decode("utf-8", "replace")
        model = parse_model(text)
        if model is not None and isinstance(model.get("Circles"), list):
            return "ok", model["Circles"]
        # A 200 without TheModel is what the classic site normally returns instead
        # of Cut2 while the viewing limit is active.
        return "blocked", "HTTP 200 without TheModel (%d bytes)" % len(resp.body)
    if cwc.is_redirect(resp):
        loc = resp.location
        if "/account/login" in loc.lower():
            return "auth", "redirected to /Account/Login"
        return "blocked", "HTTP %d redirect to %s" % (resp.status, loc[:120])
    if resp.status in (401, 403):
        return "auth", "HTTP %d" % resp.status
    if resp.status in (404, 410):
        return "error", "HTTP %d" % resp.status
    return "error", "HTTP %d" % resp.status


def fetch_day(day, total_pages, jar, args, base):
    """Return {page: [circles]} for one day, cycling through cooldowns as needed."""
    pending = list(range(1, total_pages + 1))
    results = {}
    cycle = 0
    last_kinds = {}

    while pending and cycle < args.max_cycles:
        cycle += 1
        stop = threading.Event()
        lock = threading.Lock()
        queue = list(pending)
        next_i = [0]
        outcomes = {}

        def worker():
            while not stop.is_set():
                with lock:
                    if next_i[0] >= len(queue):
                        return
                    page = queue[next_i[0]]
                    next_i[0] += 1
                url = "%s/CircleRapid/Cut2?Day=%d&page=%d&_=%d" % (
                    base, day, page, int(time.time() * 1000))
                resp = cwc.http_get(url, jar, timeout=args.timeout,
                                    referer=base + "/CircleRapid/Cut2")
                kind, payload = classify(resp)
                with lock:
                    outcomes[page] = (kind, payload)
                    if kind in ("auth", "blocked"):
                        stop.set()

        t0 = time.time()
        n_workers = max(1, min(args.workers, len(queue)))
        with ThreadPoolExecutor(max_workers=n_workers) as pool:
            for _ in range(n_workers):
                pool.submit(worker)
        elapsed = time.time() - t0

        kinds = {}
        samples = {}
        for page, (kind, payload) in outcomes.items():
            kinds[kind] = kinds.get(kind, 0) + 1
            samples.setdefault(kind, payload)
        for page, (kind, payload) in outcomes.items():
            if kind == "ok":
                results[page] = payload
        last_kinds = kinds
        pending = [p for p in pending if p not in results]

        print("  day %d cycle %d: fetched %d ok, %d pending (%.1fs) %s" % (
            day, cycle, len(results), len(pending), elapsed, kinds), flush=True)

        if kinds.get("auth"):
            raise AuthError("authentication failed: %s" % samples.get("auth"))
        if not pending:
            break
        if cycle >= args.max_cycles:
            break
        if kinds.get("blocked"):
            print("  viewing limit reached (%s). Waiting %.0f s for the cooldown to end..."
                  % (samples.get("blocked"), args.cooldown), flush=True)
            time.sleep(args.cooldown)
        else:
            # transient errors only: short pause, retry the missing pages
            print("  transient errors (%s). Retrying in 2 s..." % samples.get("error"), flush=True)
            time.sleep(2)

    if pending:
        err = "day %d: %d pages could not be fetched: %s (last outcomes: %s)" % (
            day, len(pending), pending[:15], last_kinds)
        if last_kinds.get("auth"):
            raise AuthError(err)
        raise RuntimeError(err)

    circles = []
    page_sizes = []
    for p in range(1, total_pages + 1):
        cs = results[p]
        page_sizes.append(len(cs))
        circles.extend(cs)
    return {
        "day": day,
        "pages": total_pages,
        "sas": "",
        "circles": circles,
        "pageSizes": page_sizes,
    }


def complete_raw(path, total_pages):
    if not os.path.exists(path):
        return False
    try:
        with open(path, encoding="utf-8") as f:
            j = json.load(f)
    except Exception:
        return False
    sizes = j.get("pageSizes") or []
    circles = j.get("circles") or []
    return (j.get("pages") == total_pages and len(sizes) == total_pages
            and len(sizes) > 0 and len(circles) == sum(sizes))


def parse_pages(spec):
    pages = {}
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        d, n = part.split(":")
        pages[int(d)] = int(n)
    return pages


def main(argv=None):
    ap = argparse.ArgumentParser(description="Download classic WebCatalog Cut2 pages (event 240 / C109)")
    ap.add_argument("--cookie", help="Cookie header value (default: $CWC_COOKIE or cookies.txt / cookie.txt)")
    ap.add_argument("--cookie-file", help="path to the cookie file (default: cookies.txt, else cookie.txt, in the project root)")
    ap.add_argument("--days", default="1,2,3", help="comma separated days (default: 1,2,3)")
    ap.add_argument("--pages", default=None,
                    help="page counts, e.g. 1:321,2:318,3:316 (default: C109 counts)")
    ap.add_argument("--workers", type=int, default=16, help="concurrent requests (default: 16)")
    ap.add_argument("--cooldown", type=float, default=305.0,
                    help="seconds to wait when blocked (default: 305)")
    ap.add_argument("--max-cycles", type=int, default=8, help="max fetch cycles per day")
    ap.add_argument("--timeout", type=float, default=20.0, help="per-request timeout in seconds")
    ap.add_argument("--out", default=os.path.join(cwc.ROOT, "data", "raw"),
                    help="output directory (default: data/raw)")
    ap.add_argument("--force", action="store_true", help="refetch even if a complete day file exists")
    ap.add_argument("--base-url", default=None, help="override origin (default: classic site)")
    args = ap.parse_args(argv)

    try:
        cookie = cwc.load_cookie(args.cookie, args.cookie_file)
    except cwc.CookieError as e:
        print("ERROR: %s" % e, file=sys.stderr)
        return 2

    base = cwc.base_url(args.base_url)
    jar = cwc.CookieJar(cookie)
    pages = dict(DEFAULT_PAGES)
    if args.pages:
        pages.update(parse_pages(args.pages))
    days = [int(x) for x in args.days.split(",") if x.strip()]
    os.makedirs(args.out, exist_ok=True)

    try:
        for day in days:
            total = pages[day]
            out_path = os.path.join(args.out, "classic-day%d.json" % day)
            if not args.force and complete_raw(out_path, total):
                print("day %d: already complete (%s), skipping" % (day, out_path), flush=True)
                continue
            print("day %d: fetching %d pages from %s ..." % (day, total, base), flush=True)
            raw = fetch_day(day, total, jar, args, base)
            tmp = out_path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(raw, f, ensure_ascii=False, separators=(",", ":"))
            os.replace(tmp, out_path)
            print("day %d: saved %s (%d entries, %.1f KB)" % (
                day, out_path, len(raw["circles"]), os.path.getsize(out_path) / 1024.0), flush=True)
    except AuthError as e:
        print("ERROR: %s\nRefresh the cookie from a logged-in browser session and try again." % e,
              file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("\nInterrupted.", file=sys.stderr)
        return 130
    except Exception as e:
        print("ERROR: %s" % e, file=sys.stderr)
        return 1

    # summary over all day files present on disk
    total_main = 0
    total_entries = 0
    ok = True
    mismatches = []
    days_on_disk = 0
    for day in (1, 2, 3):
        p = os.path.join(args.out, "classic-day%d.json" % day)
        if not os.path.exists(p):
            continue
        try:
            j = json.load(open(p, encoding="utf-8"))
        except Exception:
            continue
        entries = len(j.get("circles", []))
        main = sum(1 for c in j.get("circles", []) if c.get("IsMain"))
        total_entries += entries
        total_main += main
        days_on_disk += 1
        print("  raw day %d: pages=%s entries=%d main=%d" % (day, j.get("pages"), entries, main))
        expected = EXPECTED_MAIN_BY_DAY.get(day)
        if expected is not None and main != expected:
            mismatches.append("day %d has %d main circles (C109 snapshot had %d)" % (day, main, expected))
    if mismatches:
        for w in mismatches:
            print("WARNING: " + w)
        print("NOTE: counts differ from the C109 snapshot; ignore this if you are adapting to another event.")
    else:
        suffix = " (matches the C109 snapshot)" if days_on_disk == 3 and total_main == EXPECTED_MAIN else ""
        print("OK: %d main circles (%d raw entries) across %d day(s)%s" % (total_main, total_entries, days_on_disk, suffix))
    return 0 if ok else 1


class AuthError(Exception):
    pass


if __name__ == "__main__":
    sys.exit(main())
