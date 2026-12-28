#!/usr/bin/env python3
"""Check consistency of the offline catalog files after a (re-)download.

Verifies:
  * data/raw/classic-day{1,2,3}.json  - page counts, pageSizes and main-circle total
  * data/circles.json                 - unique ids, count matches raw main entries
  * data/image-tasks.json             - exactly the image keys referenced by circles.json
  * data/images/                      - files present / missing / extra
  * data/images-manifest.js(on)       - matches what is actually on disk
  * data/map/layout.js(on) + raw/*    - layout matches raw map data, and every
                                        circle maps to an existing booth slot
  * data/booths.json / booths.js      - corporate booths (4F, classic hall c1)
                                        match data/booths/raw/* and the booth
                                        images; grid positions, sections and
                                        labels are valid; viewer files and docs
                                        reference the booth pipeline

Usage: python scripts/verify.py
Exit code 0 if everything is consistent, 1 otherwise.
"""
import collections
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_booths
import build_map

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
IMG = os.path.join(DATA, "images")
CATS = ("web", "paper", "book", "promo")


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def main():
    problems = []

    def bad(msg):
        problems.append(msg)
        print("  !! " + msg)

    # --- raw files -------------------------------------------------------
    print("== raw data ==")
    raw_entries = 0
    raw_main = 0
    raw_main_ids = set()
    for day in (1, 2, 3):
        path = os.path.join(DATA, "raw", "classic-day%d.json" % day)
        if not os.path.exists(path):
            print("  day %d: file missing (%s)" % (day, path))
            bad("missing raw file for day %d" % day)
            continue
        raw = load_json(path)
        sizes = raw.get("pageSizes") or []
        circles = raw.get("circles") or []
        pages = raw.get("pages")
        main_list = [c for c in circles if c.get("IsMain")]
        raw_entries += len(circles)
        raw_main += len(main_list)
        raw_main_ids.update(int(c["Id"]) for c in main_list)
        print("  day %d: pages=%s entries=%d main=%d" % (day, pages, len(circles), len(main_list)))
        if pages != len(sizes) or len(circles) != sum(sizes):
            bad("day %d raw file is internally inconsistent (pages=%s, len(pageSizes)=%d, entries=%d, sum=%d)" % (
                day, pages, len(sizes), len(circles), sum(sizes)))
    print("  total: entries=%d main=%d" % (raw_entries, raw_main))

    # --- circles.json ----------------------------------------------------
    print("== circles.json ==")
    circles_path = os.path.join(DATA, "circles.json")
    if not os.path.exists(circles_path):
        bad("missing data/circles.json")
        print("\nRESULT: FAILED")
        return 1
    data = load_json(circles_path)
    circles = data.get("circles") or []
    ids = [c["id"] for c in circles]
    expected_keys = set()
    for c in circles:
        for cat in CATS:
            for im in c["images"][cat]:
                expected_keys.add(im["key"])
    print("  circles: %d (unique ids: %d)" % (len(circles), len(set(ids))))
    print("  image keys referenced: %d %s" % (len(expected_keys), dict(collections.Counter(
        k.split("/", 1)[0] for k in expected_keys))))
    if len(ids) != len(set(ids)):
        bad("duplicate circle ids in circles.json")
    if raw_main_ids and set(ids) != raw_main_ids:
        bad("circle ids differ from raw IsMain ids (only in circles: %d, only in raw: %d)" % (
            len(set(ids) - raw_main_ids), len(raw_main_ids - set(ids))))
    elif len(circles) != raw_main:
        bad("circles.json count %d differs from raw main total %d" % (len(circles), raw_main))

    # --- image-tasks.json ------------------------------------------------
    print("== image-tasks.json ==")
    tasks_path = os.path.join(DATA, "image-tasks.json")
    task_keys = set()
    if not os.path.exists(tasks_path):
        bad("missing data/image-tasks.json")
    else:
        tasks = load_json(tasks_path)
        task_keys = {t["key"] for t in tasks}
        print("  tasks: %d %s" % (len(tasks), dict(collections.Counter(t["category"] for t in tasks))))
        if len(task_keys) != len(tasks):
            bad("duplicate keys in image-tasks.json")
        if task_keys != expected_keys:
            bad("image-tasks.json keys differ from circles.json (missing %d, extra %d)" % (
                len(expected_keys - task_keys), len(task_keys - expected_keys)))

    # --- files on disk ---------------------------------------------------
    print("== data/images ==")
    present = set()
    if os.path.isdir(IMG):
        for cat in CATS:
            d = os.path.join(IMG, cat)
            if os.path.isdir(d):
                for name in os.listdir(d):
                    if name.endswith(".webp"):
                        present.add(cat + "/" + name)
    if expected_keys:
        have = expected_keys & present
        missing = sorted(expected_keys - present)
        extra = sorted(present - expected_keys)
    else:
        have = set(present)
        missing = []
        extra = []
    print("  expected: %d" % len(expected_keys))
    print("  present (expected files): %d %s" % (len(have), dict(collections.Counter(
        k.split("/", 1)[0] for k in have))))
    print("  missing: %d" % len(missing))
    for k in missing[:20]:
        print("    - " + k)
    if len(missing) > 20:
        print("    ... and %d more" % (len(missing) - 20))
    print("  extra files not referenced by circles.json: %d" % len(extra))
    for k in extra[:10]:
        print("    + " + k)
    if extra:
        bad("%d extra image file(s) in data/images; run build_manifest.py to list them" % len(extra))

    # --- manifest --------------------------------------------------------
    print("== images-manifest ==")
    man_js = os.path.join(DATA, "images-manifest.js")
    man_json = os.path.join(DATA, "images-manifest.json")
    if not os.path.exists(man_js):
        bad("missing data/images-manifest.js")
    else:
        raw_js = open(man_js, encoding="utf-8").read()
        prefix = "window.COMIKET_IMAGE_INDEX="
        i = raw_js.find(prefix)
        try:
            manifest = json.loads(raw_js[i + len(prefix):].rstrip().rstrip(";"))
        except Exception as e:
            manifest = None
            bad("cannot parse images-manifest.js: %s" % e)
        if manifest is not None:
            keys = set(manifest.get("keys") or [])
            print("  total=%s expected=%s missing=%s" % (
                manifest.get("total"), manifest.get("expected"), manifest.get("missing")))
            if keys != have:
                bad("manifest keys differ from files on disk (manifest-only %d, disk-only %d)" % (
                    len(keys - have), len(have - keys)))
            if manifest.get("total") != len(have):
                bad("manifest total %s != present expected files %d" % (manifest.get("total"), len(have)))
            if manifest.get("expected") != len(expected_keys):
                bad("manifest expected %s != referenced keys %d" % (
                    manifest.get("expected"), len(expected_keys)))
            if manifest.get("missing") != len(missing):
                bad("manifest missing %s != actual missing %d" % (manifest.get("missing"), len(missing)))
    if os.path.exists(man_json):
        summary = load_json(man_json)
        if manifest is not None and summary.get("total") != manifest.get("total"):
            bad("images-manifest.json is out of sync with images-manifest.js")
    else:
        bad("missing data/images-manifest.json")

    # --- map layout ------------------------------------------------------
    print("== map layout ==")
    map_dir = os.path.join(DATA, "map")
    layout_json = os.path.join(map_dir, "layout.json")
    layout_js = os.path.join(map_dir, "layout.js")
    layout = None
    if not os.path.exists(layout_json):
        bad("missing data/map/layout.json (run scripts/fetch_map.py and scripts/build_map.py)")
    else:
        try:
            layout = load_json(layout_json)
        except Exception as e:
            bad("cannot parse data/map/layout.json: %s" % e)
    if not os.path.exists(layout_js):
        bad("missing data/map/layout.js")
    elif layout is not None:
        raw_js = open(layout_js, encoding="utf-8").read()
        prefix = "window.COMIKET_MAP_LAYOUT="
        i = raw_js.find(prefix)
        try:
            js_layout = json.loads(raw_js[i + len(prefix):].strip().rstrip(";"))
        except Exception as e:
            js_layout = None
            bad("cannot parse data/map/layout.js: %s" % e)
        if js_layout is not None and js_layout != layout:
            bad("data/map/layout.js is out of sync with data/map/layout.json")
    if layout is not None:
        halls = layout.get("halls") or {}
        raw_dir = os.path.join(map_dir, "raw")
        try:
            raw_map = build_map.load_raw(raw_dir)
        except Exception as e:
            raw_map = None
            bad("map raw data unavailable: %s" % e)
        if raw_map is not None:
            try:
                rebuilt = build_map.build_layout(raw_map, generated_at=(layout.get("meta") or {}).get("generatedAt"))
                if rebuilt != layout:
                    bad("data/map/layout.json differs from data rebuilt from data/map/raw/*")
            except Exception as e:
                bad("cannot rebuild map layout from raw data: %s" % e)
        for info in (layout.get("meta") or {}).get("halls") or []:
            print("  %-4s %-5s %2d x %2d tables, %4d spaces (%4d slots), %2d labels, %2d blocks" % (
                info.get("id"), info.get("name"), info.get("cols"), info.get("rows"),
                info.get("tables", 0), info.get("slots", 0), info.get("labels", 0), len(info.get("blocks") or [])))
        if circles:
            try:
                map_problems, map_stats = build_map.validate_against_circles(layout, circles)
            except Exception as e:
                map_problems, map_stats = ["validate_against_circles failed: %s" % e], {}
            for p in map_problems[:20]:
                bad(p)
            if len(map_problems) > 20:
                bad("... and %d more map/circle mismatches" % (len(map_problems) - 20))
            if not map_problems:
                total_slots = 0
                for h in build_map.HALLS:
                    parts = []
                    for d in (1, 2, 3):
                        s = map_stats[h][d]
                        total_slots += s["slots"]
                        parts.append("d%d %d circles/%d slots" % (d, s["circles"], s["slots"]))
                    print("  %-4s %s" % (h, "  ".join(parts)))
                mapped = sum(map_stats[h][d]["circles"] for h in build_map.HALLS for d in (1, 2, 3))
                print("  circles mapped to slots: %d / %d" % (mapped, len(circles)))
                if mapped != len(circles):
                    bad("only %d of %d circles mapped to map slots" % (mapped, len(circles)))

    # --- corporate booths (4F / c1) -------------------------------------
    print("== corporate booths (4F / c1) ==")
    booths_json = os.path.join(DATA, "booths.json")
    booths_js = os.path.join(DATA, "booths.js")
    booths_dir = os.path.join(DATA, "booths")
    bdata = None
    if not os.path.exists(booths_json):
        bad("missing data/booths.json (run scripts/fetch_booths.py and scripts/build_booths.py)")
    else:
        try:
            bdata = load_json(booths_json)
        except Exception as e:
            bad("cannot parse data/booths.json: %s" % e)
    if not os.path.exists(booths_js):
        bad("missing data/booths.js")
    elif bdata is not None:
        raw_js = open(booths_js, encoding="utf-8").read()
        prefix = "window.COMIKET_BOOTHS="
        i = raw_js.find(prefix)
        if i < 0:
            bad("data/booths.js does not assign window.COMIKET_BOOTHS")
        else:
            try:
                js_bdata = json.loads(raw_js[i + len(prefix):].strip().rstrip(";"))
            except Exception as e:
                js_bdata = None
                bad("cannot parse data/booths.js: %s" % e)
            if js_bdata is not None and js_bdata != bdata:
                bad("data/booths.js is out of sync with data/booths.json")

    if bdata is not None:
        bmeta = bdata.get("meta") or {}
        hall = bmeta.get("hall") or {}
        booths = bdata.get("booths") or []
        cols, rows = hall.get("cols"), hall.get("rows")
        bid_list = [b.get("id") for b in booths]
        bnum_list = [b.get("number") for b in booths]
        print("  booths: %d, hall %s %sx%s cells, sections: %s" % (
            len(booths), hall.get("id"), cols, rows,
            ", ".join("%s=%s" % (s.get("id"), s.get("count")) for s in hall.get("sections") or [])))
        if bmeta.get("count") != len(booths):
            bad("booths meta.count %r != %d booths in data/booths.json" % (bmeta.get("count"), len(booths)))
        if len(bid_list) != len(set(bid_list)):
            bad("duplicate booth ids in data/booths.json")
        if len(bnum_list) != len(set(bnum_list)):
            bad("duplicate booth numbers in data/booths.json")
        if hall.get("id") != "c1":
            bad("booths meta.hall.id is %r, expected 'c1'" % hall.get("id"))
        if not isinstance(cols, int) or not isinstance(rows, int) or cols <= 0 or rows <= 0:
            bad("booths meta.hall has invalid grid size %rx%r" % (cols, rows))
            cols = rows = 0
        collide = sorted(set(bid_list) & set(ids))
        if collide:
            bad("%d booth id(s) collide with circle ids (e.g. %s)" % (len(collide), collide[:5]))

        # per-booth sanity + grid occupancy
        grid = {}
        overlaps = set()
        seen_ids = set()
        for b in booths:
            bid = b.get("id")
            num = b.get("number")
            if bid in seen_ids:
                continue
            seen_ids.add(bid)
            for k in ("name", "description"):
                if not isinstance(b.get(k), str) or not b.get(k).strip():
                    bad("booth %s: empty %s" % (bid, k))
            links = b.get("links")
            if not isinstance(links, list):
                bad("booth %s: links is not a list" % bid)
                links = []
            for u in links:
                if not isinstance(u, str) or not u.startswith(("http://", "https://")):
                    bad("booth %s: non-http(s) link %r" % (bid, u))
            x, y, w, h = b.get("x"), b.get("y"), b.get("w"), b.get("h")
            if not all(isinstance(v, int) for v in (x, y, w, h)) or w <= 0 or h <= 0:
                bad("booth %s: invalid rect %r" % (bid, (x, y, w, h)))
                continue
            if cols and rows and (x < 0 or y < 0 or x + w > cols or y + h > rows):
                bad("booth %s: rect (%d,%d %dx%d) is outside the %dx%d grid" % (bid, x, y, w, h, cols, rows))
            sec = b.get("section")
            if sec not in ("south", "west"):
                bad("booth %s: unknown section %r" % (bid, sec))
            elif (sec == "south") != (y < build_booths.BLOCK_SPLIT_ROW):
                bad("booth %s (%s): section %s disagrees with its row block" % (bid, num, sec))
            img = b.get("image")
            if not isinstance(img, str) or not img:
                bad("booth %s: missing image path" % bid)
            else:
                ipath = os.path.join(DATA, img.replace("/", os.sep))
                if not os.path.isfile(ipath):
                    bad("booth %s: image file missing (%s)" % (bid, img))
            for gy in range(y, y + h):
                for gx in range(x, x + w):
                    prev = grid.get((gx, gy))
                    if prev is not None and prev != num:
                        overlaps.add((min(prev, num), max(prev, num)))
                    grid[(gx, gy)] = num
        for a, b in sorted(overlaps)[:10]:
            bad("booths %s and %s overlap on the c1 grid" % (a, b))

        # sections + labels
        valid_rects = [b for b in booths if all(isinstance(b.get(k), int) for k in ("x", "y", "w", "h"))]
        for sec in hall.get("sections") or []:
            members = [b for b in valid_rects if b.get("section") == sec.get("id")]
            if sec.get("count") != len(members):
                bad("section %s count %r != %d booths" % (sec.get("id"), sec.get("count"), len(members)))
            if members and cols and rows:
                bb = [min(b["x"] for b in members), min(b["y"] for b in members),
                      max(b["x"] + b["w"] for b in members), max(b["y"] + b["h"] for b in members)]
                if sec.get("bounds") != bb:
                    bad("section %s bounds %r != computed %r" % (sec.get("id"), sec.get("bounds"), bb))
        labels = hall.get("labels") or []
        if not labels:
            bad("booths meta.hall has no section labels")
        elif cols and rows:
            try:
                for p in build_booths.validate_labels(cols, rows, valid_rects, labels):
                    bad(p)
            except Exception as e:
                bad("cannot validate booth labels: %s" % e)

        # booth images on disk vs referenced
        img_dir = os.path.join(booths_dir, "images")
        referenced = {os.path.basename(b.get("image") or "") for b in booths}
        if os.path.isdir(img_dir):
            on_disk = {n for n in os.listdir(img_dir) if not n.endswith(".tmp")}
            extra_b = sorted(on_disk - referenced)
            if extra_b:
                bad("%d extra file(s) in data/booths/images not referenced by booths.json: %s" % (len(extra_b), extra_b[:5]))
            valid_imgs = 0
            for b in booths:
                _rel, ext = build_booths.find_image(img_dir, b.get("id"))
                if ext:
                    valid_imgs += 1
            print("  booth images: %d / %d valid files in data/booths/images" % (valid_imgs, len(booths)))
            if valid_imgs != len(booths):
                bad("only %d of %d booths have a valid local booth image" % (valid_imgs, len(booths)))
        else:
            bad("missing data/booths/images directory")

        # rebuild from raw data
        raw_dir = os.path.join(booths_dir, "raw")
        try:
            raw_b = build_booths.load_raw(raw_dir)
            rebuilt_b = build_booths.build_booths(raw_b[0], raw_b[1], raw_b[2], img_dir, generated_at=bmeta.get("generatedAt"))
            if rebuilt_b != bdata:
                bad("data/booths.json differs from data rebuilt from data/booths/raw/*")
        except Exception as e:
            bad("cannot rebuild booths from raw data: %s" % e)

    # viewer + docs integration
    idx_path = os.path.join(ROOT, "index.html")
    app_path = os.path.join(ROOT, "app.js")
    index_html = open(idx_path, encoding="utf-8").read() if os.path.exists(idx_path) else ""
    app_js = open(app_path, encoding="utf-8").read() if os.path.exists(app_path) else ""
    if 'src="data/booths.js"' not in index_html:
        bad("index.html does not load data/booths.js")
    elif 'src="app.js"' in index_html and index_html.find('src="data/booths.js"') > index_html.find('src="app.js"'):
        bad("index.html loads app.js before data/booths.js")
    for token in ('id="boothView"', 'id="boothModal"', 'id="viewBoothBtn"'):
        if token not in index_html:
            bad("index.html is missing %s" % token)
    if "COMIKET_BOOTHS" not in app_js:
        bad("app.js does not read window.COMIKET_BOOTHS")
    for doc_name in ("README.md", "DOWNLOAD_PROCESS.md"):
        doc_path = os.path.join(ROOT, doc_name)
        doc_text = open(doc_path, encoding="utf-8").read() if os.path.exists(doc_path) else ""
        for token in ("fetch_booths.py", "build_booths.py", "booths.json"):
            if token not in doc_text:
                bad("%s does not mention %s" % (doc_name, token))
    readme_path = os.path.join(ROOT, "README.md")
    readme_text = open(readme_path, encoding="utf-8").read() if os.path.exists(readme_path) else ""
    if "企業ブース" not in readme_text:
        bad("README.md does not mention 企業ブース")

    print("")
    if problems:
        print("RESULT: %d PROBLEM(S)" % len(problems))
        for p in problems:
            print("  - " + p)
        return 1
    print("RESULT: OK (catalog data, images, map and booths are consistent)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
