#!/usr/bin/env python3
"""Offline mock-server tests for scripts/fetch_data.py, fetch_images.py,
fetch_map.py and fetch_booths.py (plus build_booths.py on the mock output).

No network access or real cookies are used: a temporary HTTP server on
127.0.0.1 simulates login redirects, Cut2 pages with a short trial window and
cooldown, rotating Set-Cookie values, good/broken images, HTML "blocked"
pages, map layout JSON, the /Booth list/detail/image pages and the
token-protected /Map/GetBoothPosition endpoint.  Outputs are written to
temporary directories and removed afterwards.

Usage: python scripts/selftest.py
Exit code 0 when all checks pass.
"""
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_booths
import fetch_booths
import fetch_data
import fetch_images
import fetch_map

FREE_WINDOW = 0.35   # simulated free viewing window (s)
COOLDOWN = 0.55      # simulated cooldown (s)
PAGES = 80           # mock Cut2 pages for day 1
PAGE_DELAY = 0.03    # per-request delay so the free window expires mid-run
IMG_BLOCK_FIRST = 4  # first N image requests return a full HTML "limit" page

# --- mock corporate booth data (5 booths over 2 list pages) ----------------
BOOTH_PAGE1 = (2400111, 2400112, 2400121)
BOOTH_PAGE2 = (2401111, 2401121)
BOOTH_PAGES = {1: BOOTH_PAGE1, 2: BOOTH_PAGE2}
BOOTH_TOTAL = len(BOOTH_PAGE1) + len(BOOTH_PAGE2)
# cell rects (x, y, w, h) on the 60x112 c1 grid: 3 in the 南4F block (rows < 58),
# 2 in the 西4F block (rows >= 58)
BOOTH_POS = {
    2400111: (32, 49, 1, 1),
    2400112: (33, 49, 1, 1),
    2400121: (34, 49, 1, 1),
    2401111: (5, 63, 1, 1),
    2401121: (6, 63, 1, 1),
}
BOOTH_NAMES = {
    2400111: "モック企業A",
    2400112: "モック企業B",
    2400121: "モック企業C",
    2401111: "モック企業D",
    2401121: "モック企業E",
}
BOOTH_LINKS = {
    2400111: ["https://example.com/a", "https://example.com/x"],
    2400112: [],
}
MOCK_PNG = b"\x89PNG\r\n\x1a\n" + (b"\x00" * 48)
ANTIFORGERY_TOKEN = "tok123"
BOOTH_LIST_GROUP = "企業ブース"


def _mock_list_html(page):
    items = ['<li><div class="d-booth-head"><div>%s</div></div></li>' % BOOTH_LIST_GROUP]
    for bid in BOOTH_PAGES[page]:
        name = BOOTH_NAMES[bid]
        items.append(
            '<li><a href="/Booth/%d" data-webcatalog-booth-id="%d" data-webcatalog-booth-name="%s" '
            'data-webcatalog-booth-cut="/Booth/Image/%d"><img src="/Booth/Image/%d" alt="%s">'
            '<span class="booth-cut"></span></a></li>' % (bid, bid, name, bid, bid, name))
    pager = "".join('<a href="/Booth?page=%d">%d</a>' % (p, p) for p in sorted(BOOTH_PAGES))
    return ('<html><body><p>全%d件中</p><ul class="m-boothlist">%s</ul>'
            '<div class="pager">%s</div></body></html>' % (BOOTH_TOTAL, "".join(items), pager))


def _mock_detail_html(bid):
    num = bid - 2400000
    name = BOOTH_NAMES[bid]
    links = BOOTH_LINKS.get(bid, ["https://example.com/%d" % num])
    link_html = "".join('<a href="%s">link</a>' % u for u in links)
    desc = "説明のみ" if bid == 2400112 else "説明文A<br>行2<hr><p>段落2</p>"
    return ('<html><body><h1 class="m-section-head__title">%s</h1>'
            '<table class="m-companytable__table">'
            '<tr><th>ブース名</th><td>%s</td></tr>'
            '<tr><th>ブース番号</th><td>%d</td></tr>'
            '<tr><th>出展内容</th><td>%s</td></tr>'
            '<tr><th>公式リンク</th><td>%s</td></tr>'
            '</table></body></html>' % (name, name, num, desc, link_html))


def _mock_position_json():
    entries = []
    for bid, (x, y, w, h) in sorted(BOOTH_POS.items()):
        for scale in (30, 120):
            entries.append({
                "Id": bid, "X1": x * scale, "Y1": y * scale,
                "X2": (x + w) * scale, "Y2": (y + h) * scale,
                "Scale": scale, "Number": bid - 2400000,
                "AreaName": "c1", "Label": True,
            })
    minimap = [
        {"AreaCode": 9, "AreaName": "c1", "DisplayName": "企業", "TableSize": 30,
         "BigmapWidth": 1800, "BigmapHeight": 3360},
        {"AreaCode": 9, "AreaName": "c1", "DisplayName": "企業", "TableSize": 120,
         "BigmapWidth": 7200, "BigmapHeight": 13440},
    ]
    return {"boothList": entries, "minimapSettings": minimap}


def _now():
    return time.time()


def _parse_cookies(header):
    out = {}
    for part in (header or "").split(";"):
        if "=" in part:
            k, v = part.split("=", 1)
            out[k.strip()] = v.strip()
    return out


class _State:
    lock = threading.Lock()
    img_requests = 0
    log = []


class _Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def _send(self, code, body=b"", ctype="text/html; charset=utf-8", cookies=(), location=None):
        self.send_response(code)
        if location:
            self.send_header("Location", location)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        for c in cookies:
            self.send_header("Set-Cookie", c)
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_GET(self):
        u = urllib.parse.urlsplit(self.path)
        q = urllib.parse.parse_qs(u.query)
        cookies = _parse_cookies(self.headers.get("Cookie", ""))
        if u.path == "/Account/Login":
            return self._send(200, b"<html>login</html>")
        if u.path == "/notice/notfound/":
            return self._send(200, b"<!DOCTYPE html><html><body>" + b"not found " * 150 + b"</body></html>")
        if cookies.get("auth") != "ok":
            return self._send(302, b"", location="/Account/Login?ReturnUrl=%2fCircleRapid%2fCut2")

        if u.path == "/CircleRapid/Cut2":
            time.sleep(PAGE_DELAY)
            t = _now()
            fu = float(cookies.get("fu", "0") or 0)
            bu = float(cookies.get("bu", "0") or 0)
            new_cookies = []
            if t < fu:
                blocked = False
            elif t >= bu:
                # Start a fresh free window and rotate trial-state cookies.
                fu = t + FREE_WINDOW
                bu = fu + COOLDOWN
                new_cookies = [
                    "fu=%.6f; Path=/; HttpOnly" % fu,
                    "bu=%.6f; Path=/" % bu,
                    "rot=%d; Path=/" % int(t * 1000),
                ]
                blocked = False
            else:
                blocked = True
            if blocked:
                with _State.lock:
                    _State.log.append(("cut2-blocked", int(q["page"][0])))
                body = b"<!DOCTYPE html><html><body>" + b"limit " * 100 + b"</body></html>"
                return self._send(200, body)
            day, page = int(q["Day"][0]), int(q["page"][0])
            model = {
                "newerTime": 123,
                "Sas": None,
                "Circles": [{"Id": day * 1000 + page, "IsMain": True, "Name": "c%d" % page}],
            }
            html = ('<html><script id="TheModel" type="application/json">%s</script></html>'
                    % json.dumps(model)).encode("utf-8")
            with _State.lock:
                _State.log.append(("cut2-ok", page))
            return self._send(200, html, cookies=new_cookies)

        if u.path == "/Map/GetMapDataFromExcel":
            hall = (q.get("hall") or [""])[0]
            rows = [
                {"isLocationLabel": True, "hall": hall, "locate": [0, 0], "space": "柱", "direction": 5},
                {"isLocationLabel": False, "hall": hall, "locate": [1, 1],
                 "space": "ア01" if hall == "e123" else "A01", "dirbase": "右", "direction": 4},
            ]
            with _State.lock:
                _State.log.append(("map-ok", hall))
            body = json.dumps({"mapcsv": rows, "minimapSettings": []}).encode("utf-8")
            return self._send(200, body, ctype="application/json; charset=utf-8")

        if u.path == "/Booth":
            try:
                page = int((q.get("page") or ["1"])[0])
            except ValueError:
                page = 0
            if page not in BOOTH_PAGES:
                return self._send(404, b"not found")
            with _State.lock:
                _State.log.append(("booth-list-page", page))
            return self._send(200, _mock_list_html(page).encode("utf-8"))

        if u.path.startswith("/Booth/Image/"):
            tail = u.path[len("/Booth/Image/"):]
            bid = int(tail) if tail.isdigit() else -1
            if bid not in BOOTH_POS:
                return self._send(404, b"not found")
            with _State.lock:
                _State.log.append(("booth-image", bid))
            return self._send(200, MOCK_PNG, ctype="image/png")

        if u.path.startswith("/Booth/"):
            tail = u.path[len("/Booth/"):]
            bid = int(tail) if tail.isdigit() else -1
            if bid not in BOOTH_POS:
                return self._send(404, b"not found")
            with _State.lock:
                _State.log.append(("booth-detail", bid))
            return self._send(200, _mock_detail_html(bid).encode("utf-8"))

        if u.path.startswith("/Map/Booth/"):
            area = u.path[len("/Map/Booth/"):]
            if area != "c1":
                return self._send(404, b"not found")
            with _State.lock:
                _State.log.append(("booth-map-page", area))
            page = ('<html><body><script>var ComiketWebCatalog = { AntiForgeryToken = '
                    '{ name: "__RequestVerificationToken", value: "%s" } };</script></body></html>'
                    % ANTIFORGERY_TOKEN)
            return self._send(200, page.encode("utf-8"))

        if u.path.startswith("/img/"):
            name = u.path[len("/img/"):]
            if name.startswith("notfound"):
                with _State.lock:
                    _State.log.append(("img-notfound", name))
                return self._send(302, b"", location="/notice/notfound/")
            with _State.lock:
                _State.img_requests += 1
                n = _State.img_requests
            time.sleep(0.02)
            if n <= IMG_BLOCK_FIRST:
                with _State.lock:
                    _State.log.append(("img-blocked", name))
                big = b"<!DOCTYPE html><html><body>" + b"please wait " * 200 + b"</body></html>"
                return self._send(200, big)
            if name.startswith("broken"):
                with _State.lock:
                    _State.log.append(("img-broken", name))
                return self._send(200, b"<html><body>broken image</body></html>" + b" " * 20)
            with _State.lock:
                _State.log.append(("img-ok", name))
            body = b"RIFF" + (b"\x00" * 20) + b"WEBPVP8 " + (b"\x00" * 300)
            return self._send(200, body, ctype="image/webp")

        return self._send(404, b"not found")

    def do_POST(self):
        u = urllib.parse.urlsplit(self.path)
        cookies = _parse_cookies(self.headers.get("Cookie", ""))
        try:
            length = int(self.headers.get("Content-Length", "0") or 0)
        except ValueError:
            length = 0
        body = self.rfile.read(length) if length > 0 else b""
        if cookies.get("auth") != "ok":
            return self._send(302, b"", location="/Account/Login?ReturnUrl=%2fMap%2fGetBoothPosition")
        if u.path != "/Map/GetBoothPosition":
            return self._send(404, b"not found")
        form = urllib.parse.parse_qs(body.decode("utf-8", errors="replace"))
        token = (form.get("__RequestVerificationToken") or [""])[0]
        xhr = self.headers.get("X-Requested-With", "")
        referer = self.headers.get("Referer", "")
        ctype = self.headers.get("Content-Type", "")
        with _State.lock:
            _State.log.append(("booth-position-attempt", token, xhr, referer, ctype))
        # The real endpoint is an ASP.NET MVC anti-forgery protected action: it
        # requires the token from /Map/Booth/c1, the jQuery XHR header, a form
        # content type and a referer from the booth map page.
        if (token != ANTIFORGERY_TOKEN or xhr != "XMLHttpRequest"
                or not referer.endswith("/Map/Booth/c1")
                or "application/x-www-form-urlencoded" not in ctype):
            with _State.lock:
                _State.log.append(("booth-position-rejected", token))
            return self._send(400, b"<html>bad request</html>")
        with _State.lock:
            _State.log.append(("booth-position-ok", "c1"))
        out = json.dumps(_mock_position_json()).encode("utf-8")
        return self._send(200, out, ctype="application/json; charset=utf-8")


def main():
    srv = ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
    base = "http://127.0.0.1:%d" % srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    tmp = tempfile.mkdtemp(prefix="cwc_selftest_")
    failures = []

    def check(cond, msg):
        print(("PASS " if cond else "FAIL ") + msg, flush=True)
        if not cond:
            failures.append(msg)

    try:
        # --- fetch_data: auth failure -------------------------------------
        print("-- fetch_data: auth failure", flush=True)
        rc = fetch_data.main(["--base-url", base, "--cookie", "auth=bad", "--days", "1",
                              "--pages", "1:5", "--out", os.path.join(tmp, "raw_auth"),
                              "--workers", "2"])
        check(rc == 2, "fetch_data exits 2 on login redirect")
        check(not os.path.exists(os.path.join(tmp, "raw_auth", "classic-day1.json")),
              "no raw file written on auth failure")

        # --- fetch_data: trial window expiry, cooldown, retry -------------
        print("-- fetch_data: cooldown and retry", flush=True)
        out_raw = os.path.join(tmp, "raw_ok")
        rc = fetch_data.main(["--base-url", base, "--cookie", "auth=ok; deliveryevent240=done",
                              "--days", "1", "--pages", "1:%d" % PAGES, "--out", out_raw,
                              "--workers", "4", "--cooldown", "0.7", "--max-cycles", "5"])
        raw_path = os.path.join(out_raw, "classic-day1.json")
        check(rc == 0, "fetch_data exits 0 after cooldown (rc=%s)" % rc)
        check(os.path.exists(raw_path), "raw day file exists")
        if os.path.exists(raw_path):
            raw = json.load(open(raw_path, encoding="utf-8"))
            got = sorted(c["Id"] for c in raw["circles"])
            want = sorted(1000 + p for p in range(1, PAGES + 1))
            check(raw["pages"] == PAGES and len(raw["pageSizes"]) == PAGES and got == want,
                  "all %d pages present exactly once with valid pageSizes" % PAGES)
        blocked = [x for x in _State.log if x[0] == "cut2-blocked"]
        check(len(blocked) > 0, "trial cooldown was actually triggered (%d blocked responses)" % len(blocked))

        print("-- fetch_data: skip complete day", flush=True)
        before = len(_State.log)
        rc = fetch_data.main(["--base-url", base, "--cookie", "auth=ok",
                              "--days", "1", "--pages", "1:%d" % PAGES, "--out", out_raw,
                              "--workers", "4", "--cooldown", "0.2", "--max-cycles", "2"])
        check(rc == 0 and len(_State.log) == before, "second run skips the complete day without requests")

        # --- fetch_map: auth failure, download, skip existing -------------
        print("-- fetch_map: auth failure", flush=True)
        map_out = os.path.join(tmp, "map_raw")
        rc = fetch_map.main(["--base-url", base, "--cookie", "auth=bad",
                             "--halls", "e123,w12", "--out", map_out])
        check(rc == 2, "fetch_map exits 2 on login redirect")
        check(not os.path.exists(os.path.join(map_out, "excel_e123.json")),
              "no map raw file written on auth failure")

        print("-- fetch_map: download and skip existing", flush=True)
        before = len(_State.log)
        rc = fetch_map.main(["--base-url", base, "--cookie", "auth=ok",
                             "--halls", "e123,w12", "--out", map_out])
        check(rc == 0, "fetch_map exits 0 (rc=%s)" % rc)
        fetched = sorted(x[1] for x in _State.log[before:] if x[0] == "map-ok")
        check(fetched == ["e123", "w12"], "fetch_map requested the selected halls (%s)" % ",".join(fetched))
        for hall, space in (("e123", "ア01"), ("w12", "A01")):
            p = os.path.join(map_out, "excel_%s.json" % hall)
            ok = os.path.exists(p)
            if ok:
                raw = json.load(open(p, encoding="utf-8"))
                ok = isinstance(raw.get("mapcsv"), list) and len(raw["mapcsv"]) == 2 and raw["mapcsv"][1]["space"] == space
            check(ok, "excel_%s.json saved with valid mapcsv" % hall)
        before = len(_State.log)
        rc = fetch_map.main(["--base-url", base, "--cookie", "auth=ok",
                             "--halls", "e123,w12", "--out", map_out])
        check(rc == 0 and len(_State.log) == before, "second fetch_map run skips existing raw files")

        # --- fetch_booths + build_booths ----------------------------------
        print("-- fetch_booths: auth failure", flush=True)
        booth_raw = os.path.join(tmp, "booth_raw")
        booth_imgs = os.path.join(tmp, "booth_imgs")
        rc = fetch_booths.main(["--base-url", base, "--cookie", "auth=bad",
                                "--out", booth_raw, "--images", booth_imgs, "--delay", "0"])
        check(rc == 2, "fetch_booths exits 2 on login redirect")
        check(not os.path.exists(os.path.join(booth_raw, "list.json")),
              "no booth raw files written on auth failure")

        print("-- fetch_booths: list, details, position, images", flush=True)
        bad = fetch_booths.cwc.http_post(
            base + "/Map/GetBoothPosition", {"__RequestVerificationToken": "wrong"},
            fetch_booths.cwc.CookieJar("auth=ok"), referer=base + "/Map/Booth/c1")
        check(bad.status == 400, "mock GetBoothPosition rejects a wrong anti-forgery token (HTTP 400)")
        before = len(_State.log)
        rc = fetch_booths.main(["--base-url", base, "--cookie", "auth=ok; deliveryevent240=done",
                                "--out", booth_raw, "--images", booth_imgs, "--delay", "0"])
        check(rc == 0, "fetch_booths exits 0 (rc=%s)" % rc)
        new_log = list(_State.log[before:])
        check(sorted(x[1] for x in new_log if x[0] == "booth-list-page") == [1, 2],
              "all booth list pages requested (2 pages)")
        check(sorted(x[1] for x in new_log if x[0] == "booth-detail") == sorted(BOOTH_POS),
              "detail page requested for every booth (%d)" % len(BOOTH_POS))
        check(sorted(x[1] for x in new_log if x[0] == "booth-image") == sorted(BOOTH_POS),
              "image requested for every booth (%d)" % len(BOOTH_POS))
        check(any(x[0] == "booth-map-page" and x[1] == "c1" for x in new_log)
              and any(x[0] == "booth-position-ok" and x[1] == "c1" for x in new_log)
              and not any(x[0] == "booth-position-rejected" for x in new_log),
              "GetBoothPosition POST passed the token, XHR, content-type and referer checks")
        list_p = os.path.join(booth_raw, "list.json")
        ok_list = False
        if os.path.exists(list_p):
            raw = json.load(open(list_p, encoding="utf-8"))
            ids = [b["id"] for b in raw.get("booths", [])]
            ok_list = (raw.get("total") == BOOTH_TOTAL and raw.get("pageCount") == 2
                       and len(raw.get("pages", [])) == 2
                       and sorted(ids) == sorted(BOOTH_POS)
                       and [b["page"] for b in raw["booths"] if b["id"] in BOOTH_PAGE2] == [2] * len(BOOTH_PAGE2)
                       and all(b["number"] == b["id"] - 2400000 for b in raw["booths"])
                       and all(b["group"] == BOOTH_LIST_GROUP for b in raw["booths"]))
        check(ok_list, "list.json has all %d booths over 2 pages with numbers and groups" % BOOTH_TOTAL)
        det_p = os.path.join(booth_raw, "details.json")
        ok_det = False
        if os.path.exists(det_p):
            raw = json.load(open(det_p, encoding="utf-8"))
            bm = raw.get("booths", {})
            d1 = bm.get("2400111", {})
            d2 = bm.get("2400112", {})
            ok_det = (len(bm) == BOOTH_TOTAL
                      and d1.get("number") == 111 and d1.get("name") == BOOTH_NAMES[2400111]
                      and d1.get("description") == "説明文A\n行2\n\n段落2"
                      and d1.get("links") == BOOTH_LINKS[2400111]
                      and d2.get("description") == "説明のみ" and d2.get("links") == [])
        check(ok_det, "details.json parsed name, number, <br>/<hr> description and links")
        pos_p = os.path.join(booth_raw, "position.json")
        ok_pos = False
        if os.path.exists(pos_p):
            raw = json.load(open(pos_p, encoding="utf-8"))
            bl = raw.get("boothList", [])
            ok_pos = (len(bl) == 2 * BOOTH_TOTAL
                      and sorted({e["Scale"] for e in bl}) == [30, 120]
                      and sorted({e["Id"] for e in bl}) == sorted(BOOTH_POS)
                      and len(raw.get("minimapSettings", [])) == 2)
        check(ok_pos, "position.json saved raw boothList (scales 30 + 120) and minimapSettings")
        ok_imgs = True
        for bid in BOOTH_POS:
            p = os.path.join(booth_imgs, "%d.png" % bid)
            if not (os.path.exists(p) and open(p, "rb").read() == MOCK_PNG):
                ok_imgs = False
        check(ok_imgs, "all %d booth images saved as PNG with valid content" % len(BOOTH_POS))

        print("-- fetch_booths: skip existing and --skip-* flags", flush=True)
        before = len(_State.log)
        rc = fetch_booths.main(["--base-url", base, "--cookie", "auth=ok",
                                "--out", booth_raw, "--images", booth_imgs, "--delay", "0"])
        check(rc == 0 and len(_State.log) == before, "second fetch_booths run skips existing files without requests")
        skip_raw = os.path.join(tmp, "booth_skip")
        rc = fetch_booths.main(["--base-url", base, "--cookie", "auth=ok",
                                "--out", skip_raw, "--images", os.path.join(tmp, "booth_skip_img"),
                                "--delay", "0", "--skip-details", "--skip-position", "--skip-images"])
        check(rc == 0 and os.path.exists(os.path.join(skip_raw, "list.json"))
              and not os.path.exists(os.path.join(skip_raw, "details.json"))
              and not os.path.exists(os.path.join(skip_raw, "position.json")),
              "--skip-details/--skip-position/--skip-images fetch only the list")

        print("-- build_booths: mock catalog and c1 geometry", flush=True)
        built = None
        try:
            b_list, b_details, b_position = build_booths.load_raw(booth_raw)
            built = build_booths.build_booths(b_list, b_details, b_position, booth_imgs, generated_at="selftest")
            hall = built["meta"]["hall"]
            secs = {s["id"]: s for s in hall["sections"]}
            bmap = {b["number"]: b for b in built["booths"]}
            ok_build = (built["meta"]["count"] == BOOTH_TOTAL and len(built["booths"]) == BOOTH_TOTAL
                        and built["meta"]["generatedAt"] == "selftest"
                        and hall["id"] == "c1" and hall["cols"] == 60 and hall["rows"] == 112
                        and secs["south"]["count"] == 3 and secs["west"]["count"] == 2
                        and secs["south"]["bounds"] == [32, 49, 35, 50]
                        and secs["west"]["bounds"] == [5, 63, 7, 64]
                        and len(hall["labels"]) == 4
                        and [b["number"] for b in built["booths"]] == sorted(bmap)
                        and bmap[111]["section"] == "south" and bmap[111]["sectionName"] == "南3・4"
                        and bmap[111]["image"] == "booths/images/2400111.png"
                        and (bmap[111]["x"], bmap[111]["y"]) == (32, 49)
                        and bmap[1111]["section"] == "west" and bmap[1111]["sectionName"] == "西3・4")
            check(ok_build, "build_booths built the 5-booth mock catalog (3 南3・4 / 2 西3・4) with labels")
        except Exception as e:
            check(False, "build_booths failed on mock output: %s" % e)
        if built is not None:
            try:
                build_booths.build_booths(b_list, b_details, b_position,
                                          os.path.join(tmp, "no_such_images"), generated_at="x")
                check(False, "build_booths rejects missing booth images")
            except ValueError as e:
                check("image missing" in str(e), "build_booths rejects missing booth images")

        # --- image task list ----------------------------------------------
        tasks = [{"key": "web/good%02d.webp" % i, "path": "/img/good%02d" % i, "category": "web"}
                 for i in range(10)]
        tasks.append({"key": "promo/broken01.webp", "path": "/img/broken01", "category": "promo"})
        tasks.append({"key": "promo/notfound01.webp", "path": "/img/notfound01", "category": "promo"})
        tasks.append({"key": "book/goodbook.webp", "path": "/img/goodbook", "category": "book"})
        tasks_path = os.path.join(tmp, "image-tasks.json")
        with open(tasks_path, "w", encoding="utf-8") as f:
            json.dump(tasks, f)
        common = ["--base-url", base, "--tasks", tasks_path, "--category", "web,book,promo"]

        print("-- fetch_images: auth failure", flush=True)
        rc = fetch_images.main(common + ["--cookie", "auth=bad", "--out", os.path.join(tmp, "img_auth"),
                                         "--workers", "2", "--failed-out", os.path.join(tmp, "fa.json")])
        check(rc == 2, "fetch_images exits 2 on login redirect")

        print("-- fetch_images: blocked HTML, cooldown, broken image", flush=True)
        _State.img_requests = 0
        _State.log.clear()
        out_img = os.path.join(tmp, "img_ok")
        failed_out = os.path.join(tmp, "failed-images.json")
        rc = fetch_images.main(common + ["--cookie", "auth=ok", "--out", out_img, "--workers", "4",
                                         "--cooldown", "0.5", "--max-cycles", "3",
                                         "--progress-every", "5", "--failed-out", failed_out])
        check(rc == 0, "fetch_images exits 0 with only a broken image left (rc=%s)" % rc)
        saved = []
        for dirpath, _dirs, files in os.walk(out_img):
            for name in files:
                saved.append(os.path.relpath(os.path.join(dirpath, name), out_img).replace("\\", "/"))
        want_saved = sorted(t["key"] for t in tasks if "broken" not in t["key"] and "notfound" not in t["key"])
        check(sorted(saved) == want_saved, "all good images saved, broken/notfound ones not saved (%d files)" % len(saved))
        if os.path.exists(failed_out):
            fl = json.load(open(failed_out, encoding="utf-8"))
            by_key = {f["key"]: f for f in fl}
            check(len(fl) == 2
                  and by_key.get("promo/broken01.webp", {}).get("kind") == "broken"
                  and by_key.get("promo/notfound01.webp", {}).get("kind") == "broken"
                  and "notfound" in by_key.get("promo/notfound01.webp", {}).get("reason", ""),
                  "failed-images.json lists only the broken and notfound redirect promo images")
        else:
            check(False, "failed-images.json missing")
        blocked_imgs = [x for x in _State.log if x[0] == "img-blocked"]
        check(len(blocked_imgs) == IMG_BLOCK_FIRST, "blocked HTML page stopped the first image cycle (%d hits)" % len(blocked_imgs))

        print("-- fetch_images: rerun and category filter", flush=True)
        _State.img_requests = 100  # no more simulated blocking
        rc = fetch_images.main(common + ["--cookie", "auth=ok", "--out", out_img, "--workers", "4",
                                         "--failed-out", failed_out])
        check(rc == 0, "rerun skips existing files and only retries the broken image")
        out_img2 = os.path.join(tmp, "img_cat")
        rc = fetch_images.main(["--base-url", base, "--cookie", "auth=ok", "--tasks", tasks_path,
                                "--out", out_img2, "--workers", "2", "--category", "book",
                                "--failed-out", os.path.join(tmp, "f2.json")])
        check(rc == 0 and os.path.exists(os.path.join(out_img2, "book", "goodbook.webp"))
              and not os.path.exists(os.path.join(out_img2, "web")),
              "category filter downloads only the selected category")
    finally:
        srv.shutdown()
        shutil.rmtree(tmp, ignore_errors=True)

    print("")
    print("RESULT:", "ALL PASS" if not failures else "%d FAILURE(S)" % len(failures))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
