#!/usr/bin/env python3
"""Build the offline corporate booth catalog and c1 map geometry.

Inputs:
    data/booths/raw/list.json       (scripts/fetch_booths.py: /Booth list pages)
    data/booths/raw/details.json    (scripts/fetch_booths.py: /Booth/<id> details)
    data/booths/raw/position.json   (scripts/fetch_booths.py: /Map/GetBoothPosition)
    data/booths/images/<id>.png     (scripts/fetch_booths.py: /Booth/Image/<id>)

Outputs:
    data/booths.json   compact booth data + c1 hall geometry (cells, labels, sections)
    data/booths.js     the same JSON as window.COMIKET_BOOTHS=...; (works over file://)

Classic /Map/Booth/c1 combines the 4F corporate halls (西3・4 / 南3・4) into one
map on a 60 x 112 cell grid (scale 30 = 1 cell, scale 120 = 4x cell).  The
sheet has two blocks separated at row 58:
    * rows 0..57  -> 南4F block (南4ホール / 南3ホール), booths 111-122, 911-913,
                     2121-2916, all in cols 32..57 (top-right)
    * rows 58..111 -> 西4F block (西4ホール / 西3ホール), booths 1111-1943,
                     cols 5..28 (bottom-left) and cols 34..56 (top-right of the
                     bottom block, rows 61..74)
Booths are axis-aligned rectangles in cell units.  The empty top-left and
bottom-right areas of the sheet hold the section labels (generated here and
validated against the booth rectangles).

Usage:
    python scripts/build_booths.py
"""
import json
import os
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
BOOTH_DIR = os.path.join(DATA, "booths")
RAW_DIR = os.path.join(BOOTH_DIR, "raw")
IMAGES_DIR = os.path.join(BOOTH_DIR, "images")
IMAGE_REL = "booths/images"

AREA = "c1"
BASE_SCALE = 30
DETAIL_SCALE = 120
# Row boundary between the 南4F block (top, rows 0..57) and the 西4F block
# (bottom, rows 58..111) of the classic c1 sheet.
BLOCK_SPLIT_ROW = 58
IMAGE_EXTS = ("png", "jpg", "gif", "webp")

SECTIONS = [
    {"id": "south", "name": "南3・4", "floorLabel": "南4F", "sub": "南4ホール / 南3ホール"},
    {"id": "west", "name": "西3・4", "floorLabel": "西4F", "sub": "西4ホール / 西3ホール"},
]

# Section captions placed in the empty areas of the c1 grid (x/y in cell units;
# `s` is the font size in overview px at zoom 1, where 1 cell = 10 px wide).
# The South cluster fills the top-right of the 南4F block, so its caption sits
# in the blank top-left area; the West cluster fills the left side plus the top
# right of the 西4F block, so its caption sits in the blank bottom-right area.
LABEL_SPECS = [
    {"section": "south", "kind": "section", "x": 15.5, "y": 22.0, "s": 44.0},
    {"section": "south", "kind": "sub", "x": 15.5, "y": 27.8, "s": 12.5},
    {"section": "west", "kind": "section", "x": 44.5, "y": 88.0, "s": 44.0},
    {"section": "west", "kind": "sub", "x": 44.5, "y": 93.8, "s": 12.5},
]


def _label_rect(x, y, size, text):
    """Conservative bounding box of a centred label (overview px)."""
    w = max(size * 0.95, len(text) * size * 0.92)
    return (x - w / 2.0, y - size / 2.0, w, size)


def _rects_overlap(a, b, tol=0.01):
    return (a[0] + tol < b[0] + b[2] and b[0] + tol < a[0] + a[2] and
            a[1] + tol < b[1] + b[3] and b[1] + tol < a[1] + a[3])


def _image_ext(head):
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if head.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if head.startswith(b"GIF87a") or head.startswith(b"GIF89a"):
        return "gif"
    if len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "webp"
    return None


def find_image(images_dir, booth_id):
    """Return (rel_path, ext) of the valid local image for booth_id, or (None, None)."""
    for ext in IMAGE_EXTS:
        name = "%d.%s" % (booth_id, ext)
        path = os.path.join(images_dir, name)
        if not os.path.isfile(path):
            continue
        try:
            with open(path, "rb") as f:
                head = f.read(16)
        except OSError:
            continue
        real = _image_ext(head)
        if real:
            return IMAGE_REL + "/" + name, real
    return None, None


def compute_section(booth):
    """South (南4F block, rows < 58) or West (西4F block, rows >= 58)."""
    return "south" if booth["y"] < BLOCK_SPLIT_ROW else "west"


def cell_rect(entry):
    """Convert a scale-30 position entry into integer cell units (x, y, w, h)."""
    if entry.get("Scale") != BASE_SCALE:
        raise ValueError("unexpected Scale %r" % entry.get("Scale"))
    vals = []
    for k in ("X1", "Y1", "X2", "Y2"):
        v = entry.get(k)
        if not isinstance(v, (int, float)) or v % BASE_SCALE != 0:
            raise ValueError("booth %s: %s=%r is not a multiple of %d" % (entry.get("Id"), k, v, BASE_SCALE))
        vals.append(int(v // BASE_SCALE))
    x1, y1, x2, y2 = vals
    if x2 <= x1 or y2 <= y1:
        raise ValueError("booth %s: empty rect (%d,%d)-(%d,%d)" % (entry.get("Id"), x1, y1, x2, y2))
    return x1, y1, x2 - x1, y2 - y1


def section_label_text(section, count):
    return "%s（4F） ・ %d社" % (section["sub"].replace(" / ", "/"), count)


def compute_labels(cols, rows, sections, booths):
    """Return label dicts in cell units (x, y) + font size s (overview px at z=1)."""
    labels = []
    for spec in LABEL_SPECS:
        sec = next(s for s in sections if s["id"] == spec["section"])
        if spec["kind"] == "section":
            text = sec["name"]
        else:
            text = section_label_text(sec, sec["count"])
        labels.append({
            "t": text, "x": spec["x"], "y": spec["y"], "s": spec["s"],
            "kind": spec["kind"], "section": sec["id"],
        })
    return labels


def validate_labels(cols, rows, booths, labels):
    """Check labels stay inside the hall and clear of every booth rectangle."""
    problems = []
    w, h = cols * 10.0, rows * 10.0
    brects = [(b["x"] * 10.0, b["y"] * 10.0, b["w"] * 10.0, b["h"] * 10.0, b["number"]) for b in booths]
    rects = []
    for lab in labels:
        r = _label_rect(lab["x"] * 10.0, lab["y"] * 10.0, lab["s"], lab["t"])
        rects.append(r)
        if r[0] < -0.01 or r[1] < -0.01 or r[0] + r[2] > w + 0.01 or r[1] + r[3] > h + 0.01:
            problems.append("label %r at (%.1f, %.1f) is outside the %dx%d hall" % (lab["t"], lab["x"], lab["y"], cols, rows))
        for br in brects:
            if _rects_overlap(r, br):
                problems.append("label %r at (%.1f, %.1f) overlaps booth %s" % (lab["t"], lab["x"], lab["y"], br[4]))
                break
    for i in range(len(labels)):
        for j in range(i + 1, len(labels)):
            if _rects_overlap(rects[i], rects[j]):
                problems.append("labels %r and %r overlap" % (labels[i]["t"], labels[j]["t"]))
    return problems


def build_booths(raw_list, raw_details, raw_position, images_dir=None, generated_at=None):
    """Build the compact booth catalog dict or raise ValueError."""
    images_dir = images_dir or IMAGES_DIR
    problems = []

    list_booths = raw_list.get("booths")
    if not isinstance(list_booths, list) or not list_booths:
        raise ValueError("list.json has no booths")
    if raw_list.get("total") is not None and len(list_booths) != raw_list.get("total"):
        raise ValueError("list.json count %d != total %s" % (len(list_booths), raw_list.get("total")))
    detail_map = raw_details.get("booths")
    if not isinstance(detail_map, dict):
        raise ValueError("details.json has no booths map")

    # --- positions (scale 30 base grid + scale 120 detail cross-check) ------
    pos_list = raw_position.get("boothList")
    if not isinstance(pos_list, list):
        raise ValueError("position.json has no boothList")
    pos30, pos120 = {}, {}
    for entry in pos_list:
        if entry.get("AreaName") != AREA:
            continue
        bid = entry.get("Id")
        if entry.get("Scale") == BASE_SCALE:
            if bid in pos30:
                problems.append("duplicate scale-30 position for booth %s" % bid)
            pos30[bid] = entry
        elif entry.get("Scale") == DETAIL_SCALE:
            if bid in pos120:
                problems.append("duplicate scale-120 position for booth %s" % bid)
            pos120[bid] = entry
        else:
            problems.append("booth %s: unknown Scale %r" % (bid, entry.get("Scale")))
    minimap = raw_position.get("minimapSettings") or []
    mm30 = next((m for m in minimap if m.get("AreaName") == AREA and m.get("TableSize") == BASE_SCALE), None)
    if not mm30:
        raise ValueError("position.json has no minimapSettings for area %s scale %d" % (AREA, BASE_SCALE))
    big_w, big_h = mm30.get("BigmapWidth"), mm30.get("BigmapHeight")
    if not (isinstance(big_w, (int, float)) and isinstance(big_h, (int, float)) and big_w > 0 and big_h > 0):
        raise ValueError("position.json has invalid BigmapWidth/BigmapHeight")
    cols = int(round(big_w / float(BASE_SCALE)))
    rows = int(round(big_h / float(BASE_SCALE)))
    if cols * BASE_SCALE != big_w or rows * BASE_SCALE != big_h:
        raise ValueError("Bigmap size %sx%s is not a multiple of %d" % (big_w, big_h, BASE_SCALE))

    # --- merge list + details + positions -------------------------------------
    booths = []
    seen_ids, seen_numbers = set(), set()
    for lb in list_booths:
        bid = int(lb["id"])
        if bid in seen_ids:
            problems.append("duplicate booth id %s in list.json" % bid)
            continue
        seen_ids.add(bid)
        det = detail_map.get(str(bid))
        if not isinstance(det, dict):
            problems.append("booth %s: missing detail entry" % bid)
            det = {}
        number = det.get("number")
        if not isinstance(number, int):
            problems.append("booth %s: invalid booth number %r" % (bid, number))
            continue
        if number in seen_numbers:
            problems.append("duplicate booth number %s" % number)
        seen_numbers.add(number)
        name = (det.get("name") or lb.get("name") or "").strip()
        if not name:
            problems.append("booth %s: empty name" % bid)
        p = pos30.get(bid)
        if not p:
            problems.append("booth %s (%s): no scale-30 position" % (bid, number))
            continue
        try:
            x, y, w, h = cell_rect(p)
        except ValueError as e:
            problems.append(str(e))
            continue
        if p.get("Number") != number:
            problems.append("booth %s: position Number %r != detail number %r" % (bid, p.get("Number"), number))
        p120 = pos120.get(bid)
        if p120 is not None:
            if any(p120.get(k) != p.get(k) * (DETAIL_SCALE // BASE_SCALE) for k in ("X1", "Y1", "X2", "Y2")):
                problems.append("booth %s: scale-120 position is not 4x the scale-30 rect" % bid)
        if x < 0 or y < 0 or x + w > cols or y + h > rows:
            problems.append("booth %s (%s): rect (%d,%d %dx%d) is outside the %dx%d grid" % (bid, number, x, y, w, h, cols, rows))
        image, ext = find_image(images_dir, bid)
        if not image:
            try:
                shown = os.path.relpath(images_dir, ROOT)
            except ValueError:
                shown = images_dir
            problems.append("booth %s (%s): image missing in %s" % (bid, number, shown))
        links = [str(u).strip() for u in (det.get("links") or []) if str(u).strip()]
        description = str(det.get("description") or "").replace("\r\n", "\n").replace("\r", "\n").strip()
        booths.append({
            "id": bid, "number": number, "name": name,
            "description": description, "links": links,
            "image": image,
            "x": x, "y": y, "w": w, "h": h,
            "section": compute_section({"y": y}),
            "sectionName": next(s["name"] for s in SECTIONS if s["id"] == compute_section({"y": y})),
        })

    # positions without a list entry
    for bid in pos30:
        if bid not in seen_ids:
            problems.append("position.json has booth %s which is not in list.json" % bid)

    # --- overlap check (cell grid) -------------------------------------------
    grid = {}
    overlaps = set()
    for b in booths:
        for gy in range(b["y"], b["y"] + b["h"]):
            for gx in range(b["x"], b["x"] + b["w"]):
                prev = grid.get((gx, gy))
                if prev is not None and prev != b["number"]:
                    overlaps.add((min(prev, b["number"]), max(prev, b["number"])))
                grid[(gx, gy)] = b["number"]
    for a, b in sorted(overlaps):
        problems.append("booths %s and %s overlap on the c1 grid" % (a, b))

    # block/section sanity: no booth may cross the row-58 block boundary
    for b in booths:
        if b["y"] < BLOCK_SPLIT_ROW < b["y"] + b["h"]:
            problems.append("booth %s crosses the block boundary row %d" % (b["number"], BLOCK_SPLIT_ROW))
        in_south_block = b["y"] + b["h"] <= BLOCK_SPLIT_ROW
        if (b["section"] == "south") != in_south_block:
            problems.append("booth %s section %s disagrees with its block" % (b["number"], b["section"]))

    # --- sections + labels ------------------------------------------------------
    booths.sort(key=lambda b: (b["number"], b["id"]))
    sections = []
    for sec in SECTIONS:
        members = [b for b in booths if b["section"] == sec["id"]]
        if not members:
            raise ValueError("section %s has no booths" % sec["id"])
        x0 = min(b["x"] for b in members)
        y0 = min(b["y"] for b in members)
        x1 = max(b["x"] + b["w"] for b in members)
        y1 = max(b["y"] + b["h"] for b in members)
        sections.append({
            "id": sec["id"], "name": sec["name"], "floorLabel": sec["floorLabel"], "sub": sec["sub"],
            "count": len(members), "bounds": [x0, y0, x1, y1],
        })
    labels = compute_labels(cols, rows, sections, booths)
    problems.extend(validate_labels(cols, rows, booths, labels))

    if problems:
        raise ValueError("; ".join(problems[:12]) + (" (+%d more)" % (len(problems) - 12) if len(problems) > 12 else ""))

    hall = {
        "id": AREA,
        "name": "企業",
        "area": "企業",
        "floor": "4f",
        "displayName": "企業ブース",
        "cols": cols,
        "rows": rows,
        "tableSize": BASE_SCALE,
        "detailTableSize": DETAIL_SCALE,
        "bigmap": {"overview": [int(big_w), int(big_h)]},
        "sections": sections,
        "labels": labels,
    }
    mm120 = next((m for m in minimap if m.get("AreaName") == AREA and m.get("TableSize") == DETAIL_SCALE), None)
    if mm120:
        hall["bigmap"]["detail"] = [int(mm120.get("BigmapWidth", 0)), int(mm120.get("BigmapHeight", 0))]

    data = {
        "meta": {
            "event": "C109",
            "source": "https://classic-webcatalog.circle.ms/Booth",
            "mapSource": "https://classic-webcatalog.circle.ms/Map/GetBoothPosition",
            "generatedAt": generated_at or time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "count": len(booths),
            "days": [1, 2, 3],
            "hall": hall,
        },
        "booths": booths,
    }
    return data


def load_raw(raw_dir=None):
    raw_dir = raw_dir or RAW_DIR
    out = []
    for name in ("list.json", "details.json", "position.json"):
        path = os.path.join(raw_dir, name)
        if not os.path.exists(path):
            raise FileNotFoundError("missing %s (run scripts/fetch_booths.py first)" % path)
        with open(path, encoding="utf-8") as f:
            out.append(json.load(f))
    return out


def write_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def main():
    try:
        raw_list, raw_details, raw_position = load_raw(RAW_DIR)
    except FileNotFoundError as e:
        print("ERROR: %s" % e)
        return 1
    try:
        data = build_booths(raw_list, raw_details, raw_position, IMAGES_DIR)
    except ValueError as e:
        msg = str(e)
        print("VALIDATION FAILED: " + msg)
        if ": " in msg and "; " in msg:
            for p in msg.split("; "):
                print("  !! " + p)
        return 1

    meta = data["meta"]
    hall = meta["hall"]
    print("corporate booths: %d on the %dx%d cell grid (c1)" % (meta["count"], hall["cols"], hall["rows"]))
    for sec in hall["sections"]:
        print("  %-6s %-8s %2d booths  bounds=[%d,%d - %d,%d]" % (
            sec["id"], sec["name"], sec["count"], sec["bounds"][0], sec["bounds"][1],
            sec["bounds"][2], sec["bounds"][3]))
    for lab in hall["labels"]:
        print("  label %-28r at (%.2f, %.2f) cells, size %.1f" % (lab["t"], lab["x"], lab["y"], lab["s"]))

    os.makedirs(BOOTH_DIR, exist_ok=True)
    json_path = os.path.join(DATA, "booths.json")
    js_path = os.path.join(DATA, "booths.js")
    write_json(json_path, data)
    js_text = ("/* Offline Comiket 109 corporate booth data - generated by scripts/build_booths.py */\n"
               "window.COMIKET_BOOTHS=" + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n")
    tmp = js_path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        f.write(js_text)
    os.replace(tmp, js_path)
    print("saved %s (%.1f KB)" % (os.path.relpath(json_path, ROOT), os.path.getsize(json_path) / 1024.0))
    print("saved %s (%.1f KB)" % (os.path.relpath(js_path, ROOT), os.path.getsize(js_path) / 1024.0))
    print("OK: booth catalog and c1 layout are consistent")
    return 0


if __name__ == "__main__":
    sys.exit(main())
