#!/usr/bin/env python3
"""Merge raw classic-webcatalog day dumps into the offline catalog dataset.

Input : data/raw/classic-day{1,2,3}.json  (from /CircleRapid/Cut2?Day=N&page=M)
Output: data/circles.json, data/circles.js, data/image-tasks.json, data/stats.json
"""
import collections
import json
import os
import re
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
OUT = os.path.join(ROOT, "data")

DAY_NUM = {"火": 1, "水": 2, "木": 3}
DAY_INFO = {
    1: {"num": 1, "label": "1日目", "weekday": "火", "date": "2026-12-29"},
    2: {"num": 2, "label": "2日目", "weekday": "水", "date": "2026-12-30"},
    3: {"num": 3, "label": "3日目", "weekday": "木", "date": "2026-12-31"},
}
HALL_ORDER = {"東": 0, "西": 1, "南": 2}
FOLDER_BY_TYPE = {1: "paper", 2: "web", 3: "promo", 4: "book"}
CACHED_RE = re.compile(r"^/Spa/(CachedImage|BigImage)/(\d+)/(\d+)/([^/]+)/(\d+)$")


def image_info(url):
    """Map a classic /Spa/... image URL to its local zip key / viewer path."""
    if not url:
        return None
    m = CACHED_RE.match(url)
    if not m:
        return None
    _kind, wcid, typ, guid, _ts = m.groups()
    typ = int(typ)
    folder = FOLDER_BY_TYPE.get(typ, "other%d" % typ)
    if typ == 3:
        filename = "%s_%s.webp" % (wcid, guid[:8])
    else:
        filename = "%s.webp" % wcid
    key = "%s/%s" % (folder, filename)
    return {
        "key": key,
        "path": url,
        "local": "images/" + key,
        "category": folder,
        "wcid": int(wcid),
        "type": typ,
        "guid": guid,
        "ts": _ts,
    }


def image_meta(img, url):
    info = image_info(url)
    if not info:
        return None
    return {
        "file": info["local"],
        "key": info["key"],
        "r18": bool(img.get("R18")) if isinstance(img, dict) else False,
        "caption": (img.get("キャプション") if isinstance(img, dict) else None) or "",
        "id": (img.get("Id") if isinstance(img, dict) else None) or "",
    }


def text(v):
    return "" if v is None else str(v)


def main():
    days = {}
    for d in (1, 2, 3):
        p = os.path.join(RAW, "classic-day%d.json" % d)
        if not os.path.exists(p):
            sys.exit("missing raw file: %s" % p)
        j = json.load(open(p, encoding="utf-8"))
        days[d] = j
        print("day %d: pages=%s entries=%d" % (d, j.get("pages"), len(j.get("circles", []))))

    circles = []
    tasks = collections.OrderedDict()
    skipped_non_main = 0
    bad_urls = []
    seen_ids = set()

    for d in (1, 2, 3):
        for c in days[d].get("circles", []):
            if not c.get("IsMain"):
                skipped_non_main += 1
                continue
            wid = int(c["Id"])
            if wid in seen_ids:
                print("duplicate main Id skipped:", wid)
                continue
            seen_ids.add(wid)
            day_weekday = c.get("Day") or {1: "火", 2: "水", 3: "木"}[d]
            day_num = DAY_NUM.get(day_weekday, d)

            images = {"web": [], "paper": [], "promo": [], "book": []}
            for field, cat in (("WebCircleCutUrls", "web"), ("CircleCutUrls", "paper")):
                for url in c.get(field) or []:
                    if not url:
                        continue
                    info = image_info(url)
                    if not info:
                        bad_urls.append((wid, field, url))
                        continue
                    tasks.setdefault(info["key"], {"key": info["key"], "path": info["path"], "category": info["category"]})
                    images[cat].append({"file": info["local"], "key": info["key"], "half": len(images[cat]) + 1})

            book = None
            bi = c.get("BookImage")
            if isinstance(bi, dict) and bi.get("サムネイル画像"):
                meta = image_meta(bi, bi["サムネイル画像"])
                if meta:
                    tasks.setdefault(meta["key"], {"key": meta["key"], "path": bi["サムネイル画像"], "category": "book"})
                    book = meta
                    images["book"].append({"file": meta["file"], "key": meta["key"]})

            promo = []
            for fld in ("Image1", "Image2"):
                im = c.get(fld)
                if isinstance(im, dict) and im.get("サムネイル画像"):
                    meta = image_meta(im, im["サムネイル画像"])
                    if meta:
                        tasks.setdefault(meta["key"], {"key": meta["key"], "path": im["サムネイル画像"], "category": "promo"})
                        promo.append(meta)
                        images["promo"].append({"file": meta["file"], "key": meta["key"]})

            hall = text(c.get("Hall"))
            block = text(c.get("Block"))
            space = text(c.get("Space"))
            space_key = re.sub(r"[^0-9A-Za-z]", "", space).lower()
            circles.append({
                "id": wid,
                "circleId": c.get("CircleId"),
                "name": text(c.get("Name")),
                "author": text(c.get("Author")),
                "genre": text(c.get("Genre")),
                "day": DAY_INFO[day_num],
                "hall": hall,
                "block": block,
                "space": space,
                "spaceText": text(c.get("HaichiStr")),
                "is2sp": bool(c.get("Is2SP")),
                "isNew": bool(c.get("IsNew")),
                "canCashless": bool(c.get("CanCashless")),
                "cashlessTypes": text(c.get("CashlessTypes")),
                "hasHanpuImage": bool(c.get("HasHanpuImage")),
                "hasKokutiImage": bool(c.get("HasKokutiImage")),
                "onlineBooks": bool(c.get("IsOnlineBooksRegistered")),
                "description": text(c.get("Description")),
                "links": {
                    "twitter": text(c.get("TwitterUrl")),
                    "pixiv": text(c.get("PixivUrl")),
                    "niconico": text(c.get("NiconicoUrl")),
                    "clipstudio": text(c.get("ClipstudioUrl")),
                    "website": text(c.get("WebSite")),
                },
                "images": {
                    "web": images["web"],
                    "paper": images["paper"],
                    "book": images["book"],
                    "promo": images["promo"],
                },
                "book": book,
                "promo": promo,
                "sourceOrder": len(circles),
            })

    circles.sort(key=lambda c: (
        c["day"]["num"], HALL_ORDER.get(c["hall"], 9), c["block"], c["space"], c["genre"], c["name"]
    ))
    for i, c in enumerate(circles):
        c["order"] = i

    genres = collections.Counter(c["genre"] for c in circles)
    halls = collections.Counter(c["hall"] for c in circles)
    by_day = collections.Counter(c["day"]["num"] for c in circles)
    task_cats = collections.Counter(t["category"] for t in tasks.values())

    meta = {
        "event": {
            "id": 240,
            "name": "コミックマーケット109",
            "nameEn": "Comiket 109",
            "dates": ["2026-12-29", "2026-12-30", "2026-12-31"],
            "days": [DAY_INFO[i] for i in (1, 2, 3)],
        },
        "source": "classic-webcatalog.circle.ms (CircleRapid/Cut2, event 240)",
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "counts": {
            "circles": len(circles),
            "rawEntries": sum(len(days[d].get("circles", [])) for d in days),
            "skippedNonMain": skipped_non_main,
            "images": len(tasks),
            "byDay": {str(k): v for k, v in sorted(by_day.items())},
            "byHall": dict(halls),
            "byGenre": dict(genres.most_common()),
            "imageTasks": dict(task_cats),
        },
        "genres": [g for g, _ in genres.most_common()],
        "halls": sorted(halls, key=lambda h: HALL_ORDER.get(h, 9)),
        "blocks": sorted({(c["hall"], c["block"]) for c in circles}, key=lambda x: (HALL_ORDER.get(x[0], 9), x[1])),
    }

    os.makedirs(OUT, exist_ok=True)
    data = {"meta": meta, "circles": circles}
    with open(os.path.join(OUT, "circles.json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(OUT, "circles.js"), "w", encoding="utf-8") as f:
        f.write("/* Offline Comiket 109 catalog data - generated by scripts/build_data.py */\n")
        f.write("window.COMIKET_DATA=")
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")
    with open(os.path.join(OUT, "image-tasks.json"), "w", encoding="utf-8") as f:
        json.dump(list(tasks.values()), f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(OUT, "stats.json"), "w", encoding="utf-8") as f:
        json.dump({"meta": meta, "badUrls": bad_urls}, f, ensure_ascii=False, indent=1)

    print("main circles:", len(circles), "skipped non-main:", skipped_non_main)
    print("by day:", dict(by_day))
    print("by hall:", dict(halls))
    print("genres:", len(genres), "image tasks:", len(tasks), dict(task_cats))
    if bad_urls:
        print("WARNING unmatched image urls:", len(bad_urls), bad_urls[:3])
    for name in ("circles.json", "circles.js"):
        print(name, "%.1f MB" % (os.path.getsize(os.path.join(OUT, name)) / 1048576))


if __name__ == "__main__":
    main()
