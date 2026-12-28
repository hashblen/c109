#!/usr/bin/env python3
"""Unpack browser-captured image packs (img-*.pack) into data/images/.

Each pack is a simple binary container produced in-page by the downloader:
    b"CPK1" followed by repeated records of
        uint32_be key_len, key (utf-8), uint32_be data_len, data

Usage:
    python scripts/unpack.py [PACK_DIR ...]
PACK_DIR defaults to the bridge spool directory in the temp folder.
"""
import collections
import os
import re
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "images")
DEFAULT_SPOOL = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Temp", "circlejs", "spool")
KEY_RE = re.compile(r"^(web|paper|book|promo)/[0-9A-Za-z_]+\.webp$")


def unpack_file(path, out_root, stats, write=True):
    size = os.path.getsize(path)
    with open(path, "rb") as f:
        data = f.read()
    if data[:4] != b"CPK1":
        stats["bad"].append("%s: bad magic" % os.path.basename(path))
        return 0, 0
    pos = 4
    n = 0
    total = 0
    while pos < len(data):
        if pos + 4 > len(data):
            stats["bad"].append("%s: truncated header at %d" % (os.path.basename(path), pos))
            break
        klen = struct.unpack_from(">I", data, pos)[0]
        pos += 4
        if pos + klen > len(data):
            stats["bad"].append("%s: truncated key at %d" % (os.path.basename(path), pos))
            break
        key = data[pos:pos + klen].decode("utf-8", "replace")
        pos += klen
        if pos + 4 > len(data):
            stats["bad"].append("%s: truncated len at %d" % (os.path.basename(path), pos))
            break
        dlen = struct.unpack_from(">I", data, pos)[0]
        pos += 4
        if pos + dlen > len(data):
            stats["bad"].append("%s: truncated data for %s at %d" % (os.path.basename(path), key, pos))
            break
        blob = data[pos:pos + dlen]
        pos += dlen
        if not KEY_RE.match(key):
            stats["bad"].append("%s: invalid key %r" % (os.path.basename(path), key))
            continue
        if blob[:4] != b"RIFF":
            stats["nonriff"][key.split("/")[0]] += 1
        dest = os.path.join(out_root, *key.split("/"))
        if write:
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            with open(dest, "wb") as g:
                g.write(blob)
        n += 1
        total += len(blob)
    stats["packs"].append((os.path.basename(path), n, total, size))
    return n, total


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    quiet = "--quiet" in sys.argv
    dirs = args or [DEFAULT_SPOOL]
    packs = []
    for d in dirs:
        if os.path.isfile(d) and d.endswith(".pack"):
            packs.append(d)
        elif os.path.isdir(d):
            for name in sorted(os.listdir(d)):
                if re.match(r"^img-\d+\.pack$", name):
                    packs.append(os.path.join(d, name))
    packs = sorted(set(packs))
    if not packs:
        print("no img-*.pack files found in", dirs)
        return 1
    stats = {"bad": [], "nonriff": collections.Counter(), "packs": []}
    grand_n = 0
    grand_t = 0
    for p in packs:
        n, total = unpack_file(p, OUT, stats)
        grand_n += n
        grand_t += total
    # existing files summary
    have = {}
    for cat in ("web", "paper", "book", "promo"):
        d = os.path.join(OUT, cat)
        have[cat] = len([x for x in os.listdir(d) if x.endswith(".webp")]) if os.path.isdir(d) else 0
    if not quiet:
        for name, n, total, size in stats["packs"]:
            print("  %-22s %5d images  %8.1f KB  (pack %8.1f KB)" % (name, n, total / 1024, size / 1024))
        print("packs:", len(packs), "entries:", grand_n, "bytes: %.1f MB" % (grand_t / 1048576))
        print("present in data/images:", have, "total", sum(have.values()))
        if stats["nonriff"]:
            print("non-RIFF data (by category):", dict(stats["nonriff"]))
        if stats["bad"]:
            print("WARNINGS (%d):" % len(stats["bad"]))
            for b in stats["bad"][:12]:
                print("  ", b)
    else:
        print("packs=%d entries=%d MB=%.1f present=%s" % (len(packs), grand_n, grand_t / 1048576, have))
    return 0


if __name__ == "__main__":
    sys.exit(main())
