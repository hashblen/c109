#!/usr/bin/env python3
"""Build the offline map layout from the raw classic WebCatalog map data.

Inputs:
    data/map/raw/excel_{e123,e7,w12,s12}.json   (scripts/fetch_map.py)
    data/circles.json                           (scripts/build_data.py)

Outputs:
    data/map/layout.json   compact hall geometry used by tooling / verify.py
    data/map/layout.js     the same JSON as window.COMIKET_MAP_LAYOUT=...;
                           (works over file:// without fetch/CORS issues)

The classic /Map API returns one row per "space" (two neighbouring booths a/b
inside one table cell), with its table coordinate `locate` and a facing
`dirbase`/`direction`.  The viewer reproduces the classic client's layout rule
(from bundle-hall.js, ProcessMapDataFromExcelItem + MapCsvItem):

    LocatedblX = locate[0] * 2 + r
    LocatedblY = locate[1] * 2 + h

where (r, h) depend on which half (a = first copy, b = second copy) and on
direction/dirbase; see slot_offsets() below.  No image tiles are stored: the
viewer draws booths directly from this layout and the local circle-cut images.

Usage:
    python scripts/build_map.py
"""
import json
import os
import re
import sys
import time
import unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
MAP_DIR = os.path.join(DATA, "map")
RAW_DIR = os.path.join(MAP_DIR, "raw")

HALLS = ("e123", "e7", "w12", "s12")
HALL_META = {
    "e123": {"name": "東123", "area": "東"},
    "e7": {"name": "東7", "area": "東"},
    "w12": {"name": "西12", "area": "西"},
    "s12": {"name": "南12", "area": "南"},
}
SPACE_RE = re.compile(r"^([^\d]+)(\d+)$")
WEEKDAY_RE = re.compile(r"^[火水木]曜日\s*")

# Blocks that run along the hall perimeter (their clusters are scattered, so
# they get hand-placed extra labels below instead of the automatic column
# label placement).
PERIMETER_BLOCKS = {
    "e123": {"ア"},
    "e7": {"A"},
    "w12": {"め", "あ"},
    "s12": {"a"},
}

# Extra labels for the perimeter blocks and selected spots.  Coordinates are
# overview world pixels (20 px per table, 10 px corner cells): (text, x, y, size).
# They are checked against all table boxes by validate_block_labels().
EXTRA_LABELS = {
    "e123": [
        ("ア", 240, 70, 30), ("ア", 700, 70, 30), ("ア", 1180, 70, 30),
        ("ア", 1560, 70, 30), ("ア", 2060, 70, 30),
        ("ア", 50, 270, 30), ("ア", 50, 440, 30), ("ア", 50, 600, 28), ("ア", 50, 720, 28),
        ("ア", 2290, 150, 28), ("ア", 2290, 280, 28), ("ア", 2290, 440, 30),
        ("ア", 2290, 600, 28), ("ア", 2290, 720, 28),
        ("ア", 42, 836, 32), ("ア", 2298, 836, 32),
    ],
    "e7": [
        ("A", 20, 70, 30), ("A", 460, 70, 30), ("A", 760, 70, 30),
        ("A", 1040, 70, 30), ("A", 1190, 70, 30),
        ("A", 90, 1080, 32), ("A", 90, 1240, 28),
        ("A", 1100, 930, 34), ("A", 830, 1080, 30), ("A", 1080, 760, 30),
    ],
    "w12": [
        ("め", 34, 25, 26), ("あ", 1760, 25, 26),
        ("め", 480, 1312, 24), ("め", 36, 1312, 24),
        ("あ", 1320, 1312, 24), ("あ", 1760, 1312, 24),
        ("め", 50, 430, 30), ("め", 50, 830, 30),
        ("あ", 1750, 400, 30), ("あ", 1750, 850, 30),
    ],
    "s12": [
        ("a", 250, 60, 24), ("a", 820, 60, 24),
        ("a", 17, 648, 24), ("a", 1212, 652, 24),
    ],
}

# Map variants used by the viewer (classic TableSize 20 overview and
# TableSize 80 detail with circle cuts).  Coordinates are in world pixels.
VARIANTS = {
    "overview": {"tableW": 20, "tableH": 20, "slotW": 10, "slotH": 10, "circleCut": False},
    "detail": {"tableW": 60, "tableH": 80, "slotW": 30, "slotH": 40, "circleCut": True},
}


def norm_block(block):
    """Same normalisation as the viewer: NFKC + lower case (Ａ→A, ａ→a)."""
    return unicodedata.normalize("NFKC", block).lower()


def slot_offsets(dirbase, direction, first, circle_cut):
    """Return (r, h) added to locate*2 for one half of a mapcsv row.

    first=True is half "a", first=False is half "b"; mirrors the classic
    HallTiledMap.ProcessMapDataFromExcelItem logic.
    """
    r = h = 0
    if first:
        if direction == 4:  # HorizontalMinus (右)
            r = 1
        if direction == 3:  # VerticalMinus (下)
            h = 1
    else:
        if direction == 2:  # HorizontalPlus (左)
            r = 1
        if direction == 1:  # VerticalPlus (上)
            h = 1
    if circle_cut:
        # offsets of the facing edge (classic offset table, left/right = r,
        # top/bottom = h)
        if dirbase in ("右", "左下"):
            h += 1
        elif dirbase in ("下", "左→"):
            r += 1
        elif dirbase == "右→":
            h += 1
            r += 1
        elif dirbase == "右←":
            h += 1
            r -= 1
        elif dirbase == "左←":
            r -= 1
        elif dirbase == "上↑":
            h -= 1
            r += 1
        elif dirbase == "下↑":
            h -= 1
    else:
        if dirbase.endswith("←"):
            r -= 1
        elif dirbase.endswith("→"):
            r += 1
        elif dirbase.endswith("↑"):
            h -= 1
    return r, h


def pad2(num):
    return str(num).zfill(2)


def _label_rect(x, y, size, text):
    """Conservative bounding box of a centred canvas label (overview px)."""
    w = max(size * 0.95, len(text) * size * 0.92)
    return (x - w / 2.0, y - size / 2.0, w, size)


def _rects_overlap(a, b, tol=0.01):
    return (a[0] + tol < b[0] + b[2] and b[0] + tol < a[0] + a[2] and
            a[1] + tol < b[1] + b[3] and b[1] + tol < a[1] + a[3])


def compute_block_labels(hall, slots, rows):
    """Place a green block label under each column-like block run, plus the
    hand placed perimeter labels.  Coordinates are overview world pixels."""
    all_boxes = []  # (cx, cy) in 10px cells; each table box is 2x2 cells
    by_block = {}
    for s in slots:
        r_a, h_a = slot_offsets(s["base"], s["dir"], True, False)
        r_b, h_b = slot_offsets(s["base"], s["dir"], False, False)
        cx = min(s["x"] * 2 + r_a, s["x"] * 2 + r_b)
        cy = min(s["y"] * 2 + h_a, s["y"] * 2 + h_b)
        all_boxes.append((cx, cy))
        by_block.setdefault(s["block"], set()).add((cx, cy))

    perimeter = PERIMETER_BLOCKS[hall]
    out = []
    for block, cells in by_block.items():
        if block in perimeter:
            continue
        # connected clusters of touching table boxes
        rem = set(cells)
        comps = []
        while rem:
            st = next(iter(rem))
            rem.remove(st)
            stack = [st]
            comp = [st]
            while stack:
                x, y = stack.pop()
                for dx in range(-2, 3):
                    for dy in range(-2, 3):
                        if dx == 0 and dy == 0:
                            continue
                        nb = (x + dx, y + dy)
                        if nb in rem:
                            rem.remove(nb)
                            stack.append(nb)
                            comp.append(nb)
            xs = [p[0] for p in comp]
            ys = [p[1] for p in comp]
            comps.append([min(xs), min(ys), max(xs) + 2, max(ys) + 2])
        # merge segments of one column (overlapping x range, small vertical gap)
        comps.sort(key=lambda c: (c[0], c[1]))
        runs = []
        for c in comps:
            placed = False
            for r in runs:
                if c[0] <= r[2] + 2 and r[0] <= c[2] + 2 and max(c[1] - r[3], r[1] - c[3]) <= 14:
                    r[0] = min(r[0], c[0])
                    r[1] = min(r[1], c[1])
                    r[2] = max(r[2], c[2])
                    r[3] = max(r[3], c[3])
                    placed = True
                    break
            if not placed:
                runs.append(list(c))
        for x0, y0, x1, y1 in runs:
            below = sorted(cy for cx, cy in all_boxes if cy >= y1 and cx < x1 and cx + 2 > x0)
            limit = below[0] if below else rows * 2
            gap = limit - y1
            cxw = (x0 + x1) * 5.0
            if gap >= 4:
                y = (y1 + min(gap / 2.0, 5.0)) * 10.0
                size = max(16.0, min(34.0, gap * 10 * 0.72))
            else:
                # tight spot (e.g. s12 columns above the bottom row of the
                # perimeter block): put the label right below that obstacle
                obs_bottom = max(cy + 2 for cx, cy in all_boxes
                                 if cy == limit and cx < x1 and cx + 2 > x0)
                y = (obs_bottom + 2.2) * 10.0
                size = 26.0
            out.append((block, cxw, y, size))

    out.extend(EXTRA_LABELS[hall])
    labels = [{"t": t, "x": round(x, 1), "y": round(y, 1), "s": round(size, 1)}
              for (t, x, y, size) in out]
    return labels


def validate_block_labels(hall, cols, rows, slots, labels):
    """Return a list of label layout problems (bounds / table / label overlap)."""
    problems = []
    w, h = cols * 20.0, rows * 20.0
    trects = []
    for s in slots:
        r_a, h_a = slot_offsets(s["base"], s["dir"], True, False)
        r_b, h_b = slot_offsets(s["base"], s["dir"], False, False)
        cx = min(s["x"] * 2 + r_a, s["x"] * 2 + r_b)
        cy = min(s["y"] * 2 + h_a, s["y"] * 2 + h_b)
        trects.append((cx * 10.0, cy * 10.0, 20.0, 20.0, s["space"]))
    rects = []
    for lab in labels:
        r = _label_rect(lab["x"], lab["y"], lab["s"], lab["t"])
        rects.append(r)
        if r[0] < -0.01 or r[1] < -0.01 or r[0] + r[2] > w + 0.01 or r[1] + r[3] > h + 0.01:
            problems.append("%s: label %r at (%.1f, %.1f) is outside the hall" % (hall, lab["t"], lab["x"], lab["y"]))
        for tr in trects:
            if _rects_overlap(r, tr):
                problems.append("%s: label %r at (%.1f, %.1f) overlaps table %s" % (hall, lab["t"], lab["x"], lab["y"], tr[4]))
                break
    for i in range(len(labels)):
        for j in range(i + 1, len(labels)):
            if _rects_overlap(rects[i], rects[j]):
                problems.append("%s: labels %r and %r overlap" % (hall, labels[i]["t"], labels[j]["t"]))
    return problems


def build_hall(hall, raw):
    meta = HALL_META[hall]
    rows = raw.get("mapcsv")
    if not isinstance(rows, list) or not rows:
        raise ValueError("%s: raw map data has no mapcsv rows" % hall)
    slots = []
    labels = []
    seen = set()
    for r in rows:
        loc = r.get("locate")
        if not (isinstance(loc, list) and len(loc) == 2):
            raise ValueError("%s: bad locate in row %r" % (hall, r))
        x, y = int(loc[0]), int(loc[1])
        if r.get("isLocationLabel"):
            labels.append({"text": str(r.get("space", "")), "x": x, "y": y})
            continue
        space = str(r.get("space", ""))
        m = SPACE_RE.match(space)
        if not m:
            raise ValueError("%s: cannot parse space %r" % (hall, space))
        block, num = m.group(1), int(m.group(2))
        base = r.get("dirbase")
        direction = r.get("direction")
        if not base or direction not in (1, 2, 3, 4):
            raise ValueError("%s: bad dirbase/direction in %r" % (hall, r))
        if space in seen:
            raise ValueError("%s: duplicate space %r" % (hall, space))
        seen.add(space)
        slots.append({
            "space": space, "block": block, "num": num,
            "x": x, "y": y, "base": base, "dir": direction,
        })
    if not slots:
        raise ValueError("%s: no spaces in mapcsv" % hall)
    all_x = [s["x"] for s in slots] + [l["x"] for l in labels]
    all_y = [s["y"] for s in slots] + [l["y"] for l in labels]
    cols = max(all_x) + 1
    rows_n = max(all_y) + 1

    # validate the derived geometry stays inside the hall's table grid
    for s in slots:
        for mode, v in VARIANTS.items():
            for first in (True, False):
                r, h = slot_offsets(s["base"], s["dir"], first, v["circleCut"])
                dbx = s["x"] * 2 + r
                dby = s["y"] * 2 + h
                if v["circleCut"]:
                    if not (0 <= dbx < cols * 2 and 0 <= dby < rows_n * 2):
                        raise ValueError("%s: %s slot %s%s out of bounds (%d,%d)" % (hall, mode, s["space"], "a" if first else "b", dbx, dby))
                else:
                    # overview duplicates the slot by one cell along its axis
                    ex = dbx + (1 if s["dir"] in (1, 3) else 0)
                    ey = dby + (1 if s["dir"] in (2, 4) else 0)
                    if not (0 <= dbx and ex < cols * 2 and 0 <= dby and ey < rows_n * 2):
                        raise ValueError("%s: %s slot %s%s out of bounds (%d,%d)" % (hall, mode, s["space"], "a" if first else "b", dbx, dby))

    # blocks in layout order (first appearance) + counts
    blocks = []
    block_counts = {}
    for s in slots:
        b = s["block"]
        if b not in block_counts:
            blocks.append(b)
            block_counts[b] = 0
        block_counts[b] += 1

    block_labels = compute_block_labels(hall, slots, rows_n)
    label_problems = validate_block_labels(hall, cols, rows_n, slots, block_labels)
    if label_problems:
        raise ValueError("block label layout: " + "; ".join(label_problems[:6]))

    hall_obj = {
        "id": hall,
        "name": meta["name"],
        "area": meta["area"],
        "cols": cols,
        "rows": rows_n,
        "slots": slots,
        "labels": labels,
        "blockLabels": block_labels,
    }
    info = {
        "id": hall, "name": meta["name"], "area": meta["area"],
        "cols": cols, "rows": rows_n,
        "tables": len(slots), "slots": len(slots) * 2, "labels": len(labels),
        "blockLabels": len(block_labels),
        "blocks": blocks, "blockCounts": block_counts,
    }
    return hall_obj, info


def build_layout(raw_by_hall, generated_at=None):
    """Return the complete layout dict for the four circle halls."""
    halls = {}
    hall_infos = []
    for hall in HALLS:
        if hall not in raw_by_hall:
            raise ValueError("missing raw map data for hall %s" % hall)
        hall_obj, info = build_hall(hall, raw_by_hall[hall])
        halls[hall] = hall_obj
        hall_infos.append(info)
    layout = {
        "meta": {
            "event": "C109",
            "source": "https://classic-webcatalog.circle.ms/Map/GetMapDataFromExcel",
            "generatedAt": generated_at or time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "variants": VARIANTS,
            "halls": hall_infos,
        },
        "halls": halls,
    }
    return layout


def circle_slot_keys(c):
    """Return the list of placement keys (normalised block + space) a circle occupies."""
    block = norm_block(c["block"])
    space = str(c["space"]).lower()
    keys = [block + space]
    text = WEEKDAY_RE.sub("", str(c.get("spaceText", "")))
    if c.get("is2sp") and text.endswith("ab"):
        # 2SP circles with both a and b slots occupy the partner half as well.
        # (Some 2SP entries have only a single slot, e.g. HaichiStr "東エ25b";
        # those keep their single key, matching /Map/GetMapping2.)
        partner = space[:-1] + ("b" if space.endswith("a") else "a")
        keys.append(block + partner)
    return keys


def block_hall_index(layout):
    """Map (area, normalised block) -> hall id.

    The area (東/西/南) is needed because e7's Latin blocks A..W and s12's
    full-width lowercase blocks ａ..ｔ both normalise to 'a'..'t/w'.
    """
    idx = {}
    for h in HALLS:
        area = layout["halls"][h]["area"]
        for s in layout["halls"][h]["slots"]:
            idx.setdefault((area, norm_block(s["block"])), h)
    return idx


def map_circle_hall(layout, c):
    """Return (hall_id, keys) for a circle or raise ValueError."""
    want_block = norm_block(c["block"])
    idx = block_hall_index(layout)
    hall_id = idx.get((c["hall"], want_block))
    if not hall_id:
        raise ValueError("circle %s: block %r not found in %s hall layout" % (c["id"], c["block"], c["hall"]))
    return hall_id, circle_slot_keys(c)


def validate_against_circles(layout, circles):
    """Check every circle maps to an existing slot with no collisions.

    Returns (problems, stats) where stats has per-hall/day circle & slot counts.
    """
    problems = []
    block_hall = block_hall_index(layout)
    slot_keys = {}
    for h in HALLS:
        keys = set()
        for s in layout["halls"][h]["slots"]:
            nb = norm_block(s["block"])
            for letter in ("a", "b"):
                keys.add(nb + pad2(s["num"]) + letter)
        slot_keys[h] = keys

    stats = {h: {d: {"circles": 0, "slots": 0} for d in (1, 2, 3)} for h in HALLS}
    occ = {h: {d: {} for d in (1, 2, 3)} for h in HALLS}
    missing_blocks = {}
    for c in circles:
        cid = c["id"]
        day = c["day"]["num"]
        nb = norm_block(c["block"])
        hall = block_hall.get((c["hall"], nb))
        if not hall:
            missing_blocks.setdefault((c["hall"], c["block"]), 0)
            missing_blocks[(c["hall"], c["block"])] += 1
            continue
        keys = circle_slot_keys(c)
        for k in keys:
            if k not in slot_keys[hall]:
                problems.append("circle %s (%s%s): slot %s missing in hall %s" % (cid, c["block"], c["space"], k, hall))
                continue
            prev = occ[hall][day].get(k)
            if prev is not None and prev != cid:
                problems.append("day %d hall %s slot %s collision: circles %s and %s" % (day, hall, k, prev, cid))
            occ[hall][day][k] = cid
        stats[hall][day]["circles"] += 1
    for (area, b), n in missing_blocks.items():
        problems.append("block %s %r (%d circles) not found in hall layout" % (area, b, n))
    for h in HALLS:
        for d in (1, 2, 3):
            stats[h][d]["slots"] = len(occ[h][d])
    return problems, stats


def load_raw(raw_dir=None):
    raw_dir = raw_dir or RAW_DIR
    raw = {}
    for hall in HALLS:
        path = os.path.join(raw_dir, "excel_%s.json" % hall)
        if not os.path.exists(path):
            raise FileNotFoundError("missing %s (run scripts/fetch_map.py first)" % path)
        with open(path, encoding="utf-8") as f:
            raw[hall] = json.load(f)
    return raw


def write_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def main():
    raw_dir = RAW_DIR
    try:
        raw = load_raw(raw_dir)
    except FileNotFoundError as e:
        print("ERROR: %s" % e)
        return 1
    try:
        layout = build_layout(raw)
    except ValueError as e:
        print("ERROR: %s" % e)
        return 1

    circles_path = os.path.join(DATA, "circles.json")
    if not os.path.exists(circles_path):
        print("ERROR: missing data/circles.json (run scripts/build_data.py first)")
        return 1
    with open(circles_path, encoding="utf-8") as f:
        data = json.load(f)
    circles = data.get("circles") or []
    problems, stats = validate_against_circles(layout, circles)

    print("map layout:")
    for info in layout["meta"]["halls"]:
        print("  %-4s %-5s %2d x %2d tables, %4d spaces (%4d slots), %2d labels, %2d blocks" % (
            info["id"], info["name"], info["cols"], info["rows"], info["tables"],
            info["slots"], info["labels"], len(info["blocks"])))
    print("circles mapped to slots:")
    total = 0
    for h in HALLS:
        parts = []
        for d in (1, 2, 3):
            s = stats[h][d]
            total += s["circles"]
            parts.append("day%d %d circles / %d slots" % (d, s["circles"], s["slots"]))
        print("  %-4s %s" % (h, "  ".join(parts)))
    print("  total: %d circles" % total)
    if problems:
        print("VALIDATION FAILED (%d problem(s)):" % len(problems))
        for p in problems[:40]:
            print("  !! " + p)
        if len(problems) > 40:
            print("  ... and %d more" % (len(problems) - 40))
        return 1

    os.makedirs(MAP_DIR, exist_ok=True)
    layout_path = os.path.join(MAP_DIR, "layout.json")
    layout_js = os.path.join(MAP_DIR, "layout.js")
    write_json(layout_path, layout)
    js_text = "/* Offline Comiket 109 map layout - generated by scripts/build_map.py */\nwindow.COMIKET_MAP_LAYOUT=" + json.dumps(layout, ensure_ascii=False, separators=(",", ":")) + ";\n"
    tmp = layout_js + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        f.write(js_text)
    os.replace(tmp, layout_js)
    print("saved %s (%.1f KB)" % (os.path.relpath(layout_path, ROOT), os.path.getsize(layout_path) / 1024.0))
    print("saved %s (%.1f KB)" % (os.path.relpath(layout_js, ROOT), os.path.getsize(layout_js) / 1024.0))
    print("OK: map layout is consistent with circles.json")
    return 0


if __name__ == "__main__":
    sys.exit(main())
