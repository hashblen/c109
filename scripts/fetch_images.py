#!/usr/bin/env python3
"""Download all images listed in data/image-tasks.json into data/images/<key>.

image-tasks.json is produced by scripts/build_data.py and looks like:
    [{"key": "web/24018442.webp",
      "path": "/Spa/CachedImage/24018442/2/c0667338-.../1794052895729",
      "category": "web"}, ...]

Unlike the Cut2 list pages, the image endpoints are not affected by the viewing
limit's cooldown, so this script can run at any time.  It is fully resumable:
files that already exist in data/images/ are skipped.

Responses are verified to be image files (RIFF/PNG/JPEG/GIF magic):
  * "broken" (not retried): HTTP 404/410, HTTP 200 with a small non-image body
    (e.g. the dead promo images that serve a 63-byte HTML error page), or a
    redirect to a "/notice/notfound" page (the current response for those two
    promo URLs).
  * HTTP 200 with a full HTML page, or HTTP 429 -> "blocked": stop issuing new
    requests, wait --cooldown seconds and retry the remaining tasks.
  * Network errors, timeouts, 403/5xx -> retried a few times ("failed" if they
    still do not succeed; re-run the script to retry only those).
  * A redirect to /Account/Login aborts the run with exit code 2.

Usage:
    python scripts/fetch_images.py                 # uses cookies.txt, skips existing files
    python scripts/fetch_images.py --limit 50      # try a few first
    python scripts/fetch_images.py --category web  # only one category
    python scripts/fetch_images.py --force         # re-download everything
"""
import argparse
import json
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cwc_common as cwc

IMAGE_MAGIC = (b"RIFF", b"\x89PNG", b"\xff\xd8\xff", b"GIF8")
MIN_IMAGE_BYTES = 100
HTML_PAGE_MIN_BYTES = 1024
EXPECTED_TASKS = {"web": 32400, "paper": 33014, "book": 6739, "promo": 4088}  # C109


def looks_like_image(body):
    return len(body) >= MIN_IMAGE_BYTES and body[:4] in IMAGE_MAGIC


def looks_like_html_page(resp):
    """True for full HTML documents (limit/WAF pages); tiny error bodies stay 'broken'."""
    body = resp.body
    if len(body) < HTML_PAGE_MIN_BYTES:
        return False
    head = body[:4096].lower()
    return b"<!doctype html" in head or b"<html" in head


def is_notfound_redirect(location):
    """Permanent 'missing image' redirect, e.g. https://docs.circle.ms/notice/notfound/."""
    low = (location or "").lower()
    return "/notice/notfound" in low or "/notice/not_found" in low


def existing_names(out_root, categories):
    """Map category -> set of file names already present (one listdir each)."""
    have = {}
    for cat in categories:
        d = os.path.join(out_root, cat)
        try:
            names = os.listdir(d)
        except OSError:
            names = []
        have[cat] = {n for n in names if n.endswith(".webp")}
    return have


def save_image(out_root, key, body):
    parts = key.split("/")
    dest = os.path.join(out_root, *parts)
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    tmp = dest + ".part"
    with open(tmp, "wb") as f:
        f.write(body)
    os.replace(tmp, dest)


def download_one(task, jar, base, args, stop):
    """Return (kind, body_or_None, reason).

    kind: ok / broken / failed / blocked / auth / stopped.
    """
    url = base + task["path"]
    last = "unknown"
    for attempt in range(args.retries + 1):
        if stop.is_set():
            return "stopped", None, None
        resp = cwc.http_get(
            url, jar, timeout=args.timeout, referer=base + "/",
            accept="image/avif,image/webp,image/apng,image/*,*/*;q=0.8")
        if resp.error:
            last = "network error: %s" % resp.error
        elif cwc.is_login_redirect(resp):
            return "auth", None, "redirected to /Account/Login"
        elif resp.status == 200:
            body = resp.body
            if looks_like_image(body):
                return "ok", body, None
            ct = resp.header("Content-Type", "?")
            if looks_like_html_page(resp):
                return "blocked", None, "got an HTML page instead of an image (%s, %d bytes)" % (
                    ct, len(body))
            return "broken", None, "HTTP 200 but not an image (%s, %d bytes)" % (ct, len(body))
        elif resp.status == 429:
            return "blocked", None, "HTTP 429 (rate limited)"
        elif resp.status == 401:
            return "auth", None, "HTTP 401"
        elif cwc.is_redirect(resp):
            loc = resp.location or ""
            if is_notfound_redirect(loc):
                return "broken", None, "HTTP %d redirect to %s (not found)" % (resp.status, loc[:100])
            last = "HTTP %d redirect to %s" % (resp.status, loc[:100])
        elif resp.status in (404, 410):
            return "broken", None, "HTTP %d" % resp.status
        else:
            last = "HTTP %d" % resp.status
        if attempt < args.retries:
            time.sleep(0.8 * (attempt + 1))
    return "failed", None, last


def main(argv=None):
    ap = argparse.ArgumentParser(description="Download C109 WebCatalog images listed in image-tasks.json")
    ap.add_argument("--cookie", help="Cookie header value (default: $CWC_COOKIE or cookies.txt / cookie.txt)")
    ap.add_argument("--cookie-file", help="path to the cookie file (default: cookies.txt, else cookie.txt, in the project root)")
    ap.add_argument("--tasks", default=os.path.join(cwc.ROOT, "data", "image-tasks.json"),
                    help="task list (default: data/image-tasks.json)")
    ap.add_argument("--out", default=os.path.join(cwc.ROOT, "data", "images"),
                    help="output directory (default: data/images)")
    ap.add_argument("--category", default="", help="comma separated subset: web,paper,book,promo")
    ap.add_argument("--workers", type=int, default=12, help="concurrent downloads (default: 12)")
    ap.add_argument("--retries", type=int, default=2, help="retries for transient errors (default: 2)")
    ap.add_argument("--max-cycles", type=int, default=4,
                    help="passes over remaining tasks when blocked/failed (default: 4)")
    ap.add_argument("--cooldown", type=float, default=305.0,
                    help="seconds to wait after a blocked response (default: 305)")
    ap.add_argument("--timeout", type=float, default=20.0, help="per-request timeout in seconds")
    ap.add_argument("--limit", type=int, default=0, help="only process the first N pending tasks")
    ap.add_argument("--force", action="store_true", help="re-download even if the file exists")
    ap.add_argument("--progress-every", type=int, default=500, help="progress line interval")
    ap.add_argument("--failed-out", default=os.path.join(cwc.ROOT, "data", "failed-images.json"),
                    help="where to record failed/broken images (default: data/failed-images.json)")
    ap.add_argument("--base-url", default=None, help="override origin (default: classic site)")
    args = ap.parse_args(argv)

    if not os.path.exists(args.tasks):
        print("ERROR: task list not found: %s\nRun scripts/build_data.py first." % args.tasks, file=sys.stderr)
        return 2
    try:
        cookie = cwc.load_cookie(args.cookie, args.cookie_file)
    except cwc.CookieError as e:
        print("ERROR: %s" % e, file=sys.stderr)
        return 2

    with open(args.tasks, encoding="utf-8") as f:
        tasks = json.load(f)
    cats = [c.strip() for c in args.category.split(",") if c.strip()]
    if cats:
        tasks = [t for t in tasks if t.get("category") in cats]
    total_listed = len(tasks)
    if args.limit and args.limit > 0:
        tasks = tasks[:args.limit]
    elif not cats and not args.force:
        for cat, n in EXPECTED_TASKS.items():
            have_n = sum(1 for t in tasks if t["category"] == cat)
            if have_n != n:
                print("note: task list has %d %s tasks (C109 snapshot had %d)" % (have_n, cat, n))

    out_root = args.out
    os.makedirs(out_root, exist_ok=True)
    have = {} if args.force else existing_names(out_root, {t["category"] for t in tasks})
    todo = []
    skipped = 0
    for t in tasks:
        cat = t["category"]
        fname = t["key"].split("/", 1)[1]
        if not args.force and fname in have.get(cat, ()):
            skipped += 1
            continue
        todo.append(t)

    print("tasks: %d total (%d listed), %d already present, %d to download -> %s" % (
        len(tasks), total_listed, skipped, len(todo), out_root), flush=True)
    if not todo:
        print("Nothing to do.")
        return 0

    base = cwc.base_url(args.base_url)
    jar = cwc.CookieJar(cookie)
    pending = todo
    failures = {}
    stats = {"ok": 0, "bytes": 0, "finished": 0, "auth": False}
    blocked = {"reason": None}
    t0 = time.time()
    cycles = 0

    while pending and cycles < max(1, args.max_cycles):
        cycles += 1
        blocked["reason"] = None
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
                    task = queue[next_i[0]]
                    next_i[0] += 1
                kind, body, reason = download_one(task, jar, base, args, stop)
                if kind == "ok":
                    try:
                        save_image(out_root, task["key"], body)
                    except Exception as e:
                        kind, reason = "failed", "write error: %s" % e
                report = None
                with lock:
                    outcomes[task["key"]] = (kind, reason, len(body) if body else 0)
                    if kind == "ok":
                        stats["ok"] += 1
                        stats["bytes"] += len(body)
                    if kind in ("ok", "broken", "failed"):
                        stats["finished"] += 1
                        if args.progress_every > 0 and stats["finished"] % args.progress_every == 0:
                            dt = time.time() - t0
                            rate = stats["finished"] / dt if dt > 0 else 0
                            report = "  [%d done] saved=%d  %.1f MB  %.1f/s  elapsed=%ds" % (
                                stats["finished"], stats["ok"], stats["bytes"] / 1048576.0, rate, dt)
                    elif kind == "auth":
                        stats["auth"] = True
                        stop.set()
                    elif kind == "blocked":
                        blocked["reason"] = reason
                        stop.set()
                if report:
                    print(report, flush=True)

        cycle_t0 = time.time()
        try:
            with ThreadPoolExecutor(max_workers=max(1, min(args.workers, len(queue)))) as pool:
                for _ in range(max(1, min(args.workers, len(queue)))):
                    pool.submit(worker)
        except KeyboardInterrupt:
            stop.set()
            print("\nInterrupted.", file=sys.stderr)
            return 130

        cycle_counts = {}
        next_pending = []
        for task in pending:
            key = task["key"]
            res = outcomes.get(key)
            if res is None:
                next_pending.append(task)
                continue
            kind, reason, _nbytes = res
            cycle_counts[kind] = cycle_counts.get(kind, 0) + 1
            if kind == "ok":
                failures.pop(key, None)
            elif kind == "broken":
                failures[key] = {"key": key, "path": task["path"], "kind": "broken", "reason": reason}
            elif kind == "failed":
                failures[key] = {"key": key, "path": task["path"], "kind": "failed", "reason": reason}
                next_pending.append(task)
            else:
                # blocked / auth / stopped: retry on the next cycle if any
                next_pending.append(task)
        pending = next_pending
        print("cycle %d: saved=%d broken=%d failed=%d blocked=%d pending=%d (%.1fs)" % (
            cycles, cycle_counts.get("ok", 0), cycle_counts.get("broken", 0),
            cycle_counts.get("failed", 0), cycle_counts.get("blocked", 0),
            len(pending), time.time() - cycle_t0), flush=True)

        if stats["auth"] or not pending or cycles >= max(1, args.max_cycles):
            break
        if blocked["reason"]:
            print("  image endpoint returned %s; waiting %.0f s before retrying %d remaining image(s)..." % (
                blocked["reason"], args.cooldown, len(pending)), flush=True)
            time.sleep(args.cooldown)
        else:
            time.sleep(2)

    elapsed = time.time() - t0
    failure_list = [failures[k] for k in sorted(failures)]
    broken_count = sum(1 for f in failure_list if f["kind"] == "broken")
    failed_count = sum(1 for f in failure_list if f["kind"] == "failed")
    pending_count = 0 if stats["auth"] else len(pending)
    print("done in %.1fs: saved=%d broken=%d failed=%d blocked_pending=%d (%.1f MB downloaded)" % (
        elapsed, stats["ok"], broken_count, failed_count, pending_count,
        stats["bytes"] / 1048576.0), flush=True)

    if failure_list:
        with open(args.failed_out, "w", encoding="utf-8") as f:
            json.dump(failure_list, f, ensure_ascii=False, indent=1)
        print("%d image(s) unavailable; details written to %s" % (len(failure_list), args.failed_out))
        for item in failure_list[:10]:
            print("  %-8s %s  (%s)" % (item["kind"], item["key"], item["reason"]))
        if len(failure_list) > 10:
            print("  ... and %d more" % (len(failure_list) - 10))
    elif os.path.exists(args.failed_out):
        os.remove(args.failed_out)

    if stats["auth"]:
        print("ERROR: authentication failed (redirected to /Account/Login).\n"
              "Refresh the cookie from a logged-in browser session and run again; "
              "already downloaded images are kept.", file=sys.stderr)
        return 2
    if pending_count > 0:
        print("ERROR: %d image(s) could not be downloaded after %d cycle(s).\n"
              "Check data/failed-images.json, wait for the limit to expire or refresh the cookie, "
              "then run the script again (completed images are skipped)." % (pending_count, cycles),
              file=sys.stderr)
        return 1
    if failed_count > 0:
        print("Re-run the script to retry the %d transient failure(s)." % failed_count,
              file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
