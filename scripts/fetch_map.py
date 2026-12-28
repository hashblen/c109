#!/usr/bin/env python3
"""Download the hall booth layout for the C109 offline map.

Fetches the classic WebCatalog map layout endpoint for every circle hall:

    GET <base>/Map/GetMapDataFromExcel?hall=<hall>

and saves the raw JSON responses to data/map/raw/excel_<hall>.json.  These files
are the input of scripts/build_map.py, which converts them into the compact
data/map/layout.{json,js} used by the offline viewer.

Halls (C109):
    e123  東123ホール      e7  東7ホール
    w12   西12ホール       s12 南12ホール

The endpoint lives on classic-webcatalog.circle.ms and currently answers with a
302 to /Account/Login unless the request carries a logged-in cookie, so this
script uses the same cookie resolution as fetch_data.py / fetch_images.py
(cookies.txt, cookie.txt fallback, CWC_COOKIE, --cookie, --cookie-file).

The map image tiles (Azure blob SAS URLs embedded in /Map) are NOT needed and
are not downloaded; the offline viewer draws its own interactive map from the
layout JSON plus the locally saved circle-cut images.

Usage:
    python scripts/fetch_map.py                 # uses cookies.txt / cookie.txt
    python scripts/fetch_map.py --force         # refetch even if files exist
    python scripts/fetch_map.py --halls e123,e7 # only some halls
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cwc_common as cwc

HALLS = ("e123", "e7", "w12", "s12")
HALL_NAMES = {"e123": "東123", "e7": "東7", "w12": "西12", "s12": "南12"}


def fetch_hall(base, hall, jar, timeout):
    url = "%s/Map/GetMapDataFromExcel?hall=%s" % (base, hall)
    resp = cwc.http_get(
        url, jar, timeout=timeout, referer=base + "/Map",
        accept="application/json, text/javascript, */*; q=0.01",
    )
    if resp.error:
        return None, "network error: %s" % resp.error
    if cwc.is_login_redirect(resp):
        return None, "authentication failed (redirected to /Account/Login)"
    if resp.status != 200:
        return None, "HTTP %s%s" % (resp.status, (" -> " + resp.location) if resp.location else "")
    ctype = resp.header("Content-Type")
    if "json" not in ctype.lower():
        return None, "unexpected Content-Type %r (login page?)" % ctype
    try:
        data = json.loads(resp.body.decode("utf-8"))
    except Exception as e:
        return None, "invalid JSON: %s" % e
    if not isinstance(data, dict) or not isinstance(data.get("mapcsv"), list):
        return None, "JSON has no mapcsv list"
    return data, None


def main(argv=None):
    ap = argparse.ArgumentParser(description="Fetch C109 hall layouts for the offline map")
    ap.add_argument("--cookie", default=None, help="Cookie header value")
    ap.add_argument("--cookie-file", default=None, help="Path to cookies.txt (default: project cookies.txt / cookie.txt)")
    ap.add_argument("--base-url", default=None, help="Origin override (default: classic-webcatalog.circle.ms)")
    ap.add_argument("--halls", default=",".join(HALLS), help="Comma-separated hall ids (default: e123,e7,w12,s12)")
    ap.add_argument("--out", default=None, help="Output directory (default: data/map/raw)")
    ap.add_argument("--timeout", type=int, default=25, help="Per-request timeout in seconds")
    ap.add_argument("--force", action="store_true", help="Refetch even if a raw file already exists")
    args = ap.parse_args(argv)

    halls = [h.strip() for h in args.halls.split(",") if h.strip()]
    bad = [h for h in halls if h not in HALLS]
    if bad:
        ap.error("unknown hall id(s): %s (known: %s)" % (", ".join(bad), ", ".join(HALLS)))
    out_dir = args.out or os.path.join(cwc.ROOT, "data", "map", "raw")
    os.makedirs(out_dir, exist_ok=True)
    base = cwc.base_url(args.base_url)

    try:
        cookie = cwc.load_cookie(args.cookie, args.cookie_file)
    except cwc.CookieError as e:
        print("ERROR: %s" % e)
        print("The map layout endpoint requires a logged-in session cookie. See DOWNLOAD_PROCESS.md section 3.")
        return 2
    jar = cwc.CookieJar(cookie)

    print("fetching map layout from %s ..." % base)
    failed = 0
    for hall in halls:
        path = os.path.join(out_dir, "excel_%s.json" % hall)
        if os.path.exists(path) and not args.force:
            try:
                old = json.load(open(path, encoding="utf-8"))
                if isinstance(old, dict) and isinstance(old.get("mapcsv"), list):
                    print("  %-4s (%s): already present, skipped (%d mapcsv rows)" % (hall, HALL_NAMES[hall], len(old["mapcsv"])))
                    continue
            except Exception:
                pass  # corrupt -> refetch
        data, err = fetch_hall(base, hall, jar, args.timeout)
        if err:
            print("  %-4s (%s): FAILED - %s" % (hall, HALL_NAMES[hall], err))
            if "authentication" in err:
                return 2
            failed += 1
            continue
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8", newline="\n") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(tmp, path)
        slots = [r for r in data["mapcsv"] if not r.get("isLocationLabel")]
        labels = len(data["mapcsv"]) - len(slots)
        try:
            shown = os.path.relpath(path, cwc.ROOT)
            if shown.startswith(".."):
                shown = path
        except ValueError:  # different drive (e.g. --out on C: while project is on Z:)
            shown = path
        print("  %-4s (%s): saved %s (%d spaces + %d labels, %.1f KB)" % (
            hall, HALL_NAMES[hall], shown, len(slots), labels, os.path.getsize(path) / 1024.0))

    if failed:
        print("done with %d failure(s). Re-run to retry missing halls." % failed)
        return 1
    print("OK. Next: python scripts/build_map.py")
    return 0


if __name__ == "__main__":
    sys.exit(main())
