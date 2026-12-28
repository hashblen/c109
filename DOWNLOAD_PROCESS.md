# Download Process & Scripts — Comiket 109 Offline Catalog

This document explains how the offline catalog in this folder was obtained from
`classic-webcatalog.circle.ms` (the classic / "旧版" Comike Web Catalog, event 240
/ Comiket 109), and how to redo or adapt the process with the Python scripts in
`scripts/`.

The data currently on disk was captured on **2026-12-27** (circles, images, map
layouts; two days before the event) and **2026-12-28** (corporate booths):
30,193 circles, 76,239 circle images (76,241 expected, 2 broken server-side),
the booth layout of all four circle halls, and the 127 corporate booths (企業ブース)
of the 4F halls with their 127 booth-cut images and the combined `c1` booth map.
Everything is already local and the viewer needs no network access or cookies;
the download steps below are only needed if you want to refresh or rebuild the
catalog.

---

## 1. Quick start

Requirements:

- Python 3.9+ (standard library only; no `pip install` needed)
- A logged-in browser session for `https://classic-webcatalog.circle.ms/` whose
  account can open the circle list (Gold plan, or whichever trial/promo access
  you have)
- About 1.4 GB of free disk space (plus temporary space if you also use the
  legacy browser-pack flow)

```bash
# 1) Save the browser's cookie header for classic-webcatalog.circle.ms to cookies.txt
#    (see section 3 for how to copy it)

# 2) Circle list (955 pages -> data/raw/classic-day{1,2,3}.json)
python scripts/fetch_data.py

# 3) Raw pages -> data/circles.json, circles.js, image-tasks.json, stats.json
python scripts/build_data.py

# 4) All images referenced by image-tasks.json -> data/images/{web,paper,book,promo}/
python scripts/fetch_images.py

# 5) Hall booth layouts (4 halls -> data/map/raw/excel_<hall>.json)
python scripts/fetch_map.py

# 6) Corporate booths: list/detail pages, c1 positions, booth-cut images -> data/booths/
python scripts/fetch_booths.py

# 7) Raw layouts + circles.json -> data/map/layout.json / layout.js
python scripts/build_map.py

# 8) Corporate booth raw data + images -> data/booths.json / booths.js
python scripts/build_booths.py

# 9) Build the image index used by the viewer (data/images-manifest.js / .json)
python scripts/build_manifest.py

# 10) Check that raw data, circles.json, image tasks, files, manifest, map and booths agree
python scripts/verify.py

# 11) View offline
python serve.py            # or start-viewer.bat, or open index.html directly
```

On Windows use `py -3` if `python` is not on `PATH`. If Japanese text looks
garbled in your console, run `set PYTHONIOENCODING=utf-8` first (cmd) or
`export PYTHONIOENCODING=utf-8` (bash/Git Bash).

Expected end state for C109:

| Stage | Result |
|---|---|
| `fetch_data.py` | 955 pages, 33,014 raw entries (11,098 + 10,994 + 10,922) |
| `build_data.py` | 30,193 main circles, 76,241 image tasks |
| `fetch_images.py` | 76,239 saved, 2 broken (promo), 0 failed |
| `fetch_map.py` | 4 halls saved: `excel_{e123,e7,w12,s12}.json` |
| `build_map.py` | 5,619 tables / 11,238 slots, 30,193 / 30,193 circles mapped |
| `fetch_booths.py` | 127 booths on 6 list pages, 127 detail pages, 254 raw position entries (scales 30 + 120), 127 booth images (`data/booths/images/<id>.png`) |
| `build_booths.py` | 127 booths (南3・4 60 / 西3・4 67) in a 60×112 cell `c1` grid, 0 overlaps |
| `build_manifest.py` | `total=76239`, `expected=76241`, `missing=2` |
| `verify.py` | `RESULT: OK` (exit 0) |

> `build_manifest.py` exits with code **2** when any expected file is missing.
> With the C109 snapshot that is normal (the 2 broken promo images). Use
> `verify.py` for the overall pass/fail check.

---

## 2. What is downloaded, and from where

### 2.1 Why the classic site

`webcatalog.circle.ms` is the renewed (β) catalog. During our capture it was not
usable for bulk access (the app was effectively dead under the trial), while the
classic site still served the full list as server-rendered HTML with an embedded
JSON model. The classic site is what this catalog uses as its source.

- Origin: `https://classic-webcatalog.circle.ms`
- Event: **240** (Comiket 109, 2026-12-29 ～ 2026-12-31)

### 2.2 Circle list endpoint

```
GET /CircleRapid/Cut2?Day=<1|2|3>&page=<1..N>
```

Each response is an HTML page containing a JSON blob:

```html
<script id="TheModel" type="application/json">
  {"newerTime": ..., "Sas": null, "Circles": [ ... ]}
</script>
```

`Circles` holds the entries for that page (up to 36; the first page had 34 in
C109, and the final page is shorter). The page also carries pager HTML and the
usual site chrome, which the scripts ignore.

C109 pagination:

| Day | Weekday / date | Pages | Raw entries | Main circles |
|---|---|---:|---:|---:|
| 1 | 火 / 2026-12-29 | 321 | 11,098 | 10,345 |
| 2 | 水 / 2026-12-30 | 318 | 10,994 | 9,789 |
| 3 | 木 / 2026-12-31 | 316 | 10,922 | 10,059 |
| **Total** | | **955** | **33,014** | **30,193** |

Raw entries include `IsMain: false` rows (2,821 in total): 2SP partner slots and
similar companion records. `build_data.py` keeps only `IsMain: true` entries,
which yields the 30,193 circles shown by the site and by the viewer.

Per-circle fields available in `Circles` (stored in `data/raw/` and transformed
into `data/circles.json`):

- Identity: `Id` (WebCatalog ID, e.g. `24018442`), `CircleId`
- Text: `Name`, `Author`, `Genre`, `Description`, `HaichiStr`
- Placement: `Day` (`火`/`水`/`木`), `Hall` (`東`/`西`/`南`), `Block`, `Space`
- Flags: `Is2SP`, `IsMain`, `IsNew`, `CanCashless`, `CashlessTypes`,
  `IsOnlineBooksRegistered`, `HasHanpuImage`, `HasKokutiImage`
- Links: `TwitterUrl`, `PixivUrl`, `NiconicoUrl`, `ClipstudioUrl`, `WebSite`
- Images: `WebCircleCutUrls`, `CircleCutUrls` (arrays; 2SP circles have two cuts
  each, left/right), `BookImage`, `Image1`, `Image2`

The detail page (`/Circle/<Id>`) was not needed: the list payload already has
all fields the offline viewer displays.

### 2.3 Image URLs and local keys

Images are served from the same origin as plain GETs:

```
https://classic-webcatalog.circle.ms/Spa/(CachedImage|BigImage)/<wcid>/<type>/<guid>/<timestamp>
```

`<wcid>` is the circle's `Id` (e.g. `24018442`). `build_data.py` maps the URL
type to a category and a deterministic local filename:

| `type` | Field in `Circles` | Category | Local key |
|---:|---|---|---|
| 1 | `CircleCutUrls` (紙カット) | `paper` | `paper/<Id>.webp` |
| 2 | `WebCircleCutUrls` (Web カット) | `web` | `web/<Id>.webp` |
| 3 | `Image1` / `Image2` (告知画像) | `promo` | `promo/<Id>_<guid first 8 chars>.webp` |
| 4 | `BookImage` (書籍画像) | `book` | `book/<Id>.webp` |

Only the thumbnail URL stored in the list payload is downloaded. The origin
normally returns WebP bytes, and the viewer keys files with a `.webp` suffix;
`fetch_images.py` validates the actual magic (RIFF/PNG/JPEG/GIF) and stores the
bytes unchanged. In the C109 capture all 76,239 saved files were RIFF/WebP.

Unique image tasks built from the C109 snapshot (76,241):

| Category | Expected | Saved | Notes |
|---|---:|---:|---|
| `web` | 32,400 | 32,400 | |
| `paper` | 33,014 | 33,014 | |
| `book` | 6,739 | 6,739 | |
| `promo` | 4,088 | 4,086 | 2 broken on the origin |
| **Total** | **76,241** | **76,239** | |

### 2.4 Map layout endpoint

The classic map page (`/Map`) loads each hall's booth layout as JSON:

```
GET /Map/GetMapDataFromExcel?hall=<hall>
Referer: https://classic-webcatalog.circle.ms/Map
Accept: application/json, text/javascript, */*; q=0.01
```

- Requires the same logged-in session cookie (without it the endpoint answers
  `302 /Account/Login`).
- Circle halls in C109: `e123` (東123), `e7` (東7), `w12` (西12), `s12` (南12).
  The corporate/company hall `c1` does not use this endpoint (it is fetched by
  `fetch_booths.py` from `/Map/GetBoothPosition`; see section 2.5).
- Response shape: `{"mapcsv": [...], "minimapSettings": [...]}`. `mapcsv` has one
  row per **space** (two neighbouring booths `a`/`b` inside one table cell):

  ```json
  {"isLocationLabel": false, "hall": "e123", "locate": [1, 1],
   "space": "ア73", "dirbase": "右", "direction": 4}
  ```

  Rows with `"isLocationLabel": true` are facility labels (`柱`, stairs/`sp*` in
  南12, etc.) with a `locate` coordinate.

| Hall | `mapcsv` rows | Spaces (tables) | Slots (a/b) | Facility labels | Raw size |
|---|---:|---:|---:|---:|---:|
| `e123` 東123 | 2,194 | 2,191 | 4,382 | 3 | 228 KB |
| `e7` 東7 | 1,018 | 1,014 | 2,028 | 4 | 103 KB |
| `w12` 西12 | 1,518 | 1,514 | 3,028 | 4 | 156 KB |
| `s12` 南12 | 946 | 900 | 1,800 | 46 | 96 KB |
| **Total** | **5,676** | **5,619** | **11,238** | **57** | **~580 KB** |

The classic map *image tiles* (Azure Blob SAS URLs embedded in the `/Map` HTML;
they expire) are **not** downloaded or referenced. The offline viewer draws the
map itself from `data/map/layout.{json,js}` and the local circle-cut images.

**Whole-venue overview (1F / 2F / 4F)**: the classic `/Map` page only knows the four
circle halls above plus the separate corporate booth map (`c1`) — it has no
floor concept — and the new site's 1F/4F venue diagram is a static illustration.
C109's circle halls are all on 1F; the 4F halls 西3・西4・南3・南4 hold the
corporate booths (`c1`, section 2.5). The viewer's "全体" (whole venue) tab
draws a small schematic floor plan defined by hand in `app.js`
(`VENUE_BOUNDS` / `VENUE_FLOORS`), aligned with the official C109 Information
Map (1F floor plan): 東123 on the left, 東8 (unused) and 東7 as plain
rounded-rectangle cards to its lower left (the 東7 slot preview is rotated
180° inside its card to match the official map's orientation), 東6・東5・東4
below marked 工事中 (closed for construction), 西12 on the right, and vertically
rotated 南12 above the right side of West with 南2 on top and 南1 below (the
landscape `s12` slot layout is rotated 90° counter-clockwise). The
muted 2F inset (南2/南1/西2), entry labels and East waiting-line labels are
decorative non-interactive references. The 2F tab shows those unused halls as
non-clickable reference blocks. On 4F the four corporate-booth blocks
(南4・南3・西4・西3) are schematic clickable blocks that open the `c1` booth
map. No extra data download is needed for the overview itself.

### 2.5 Corporate booths and the c1 booth map

The 4F corporate booths (企業ブース, 127 companies in C109) come from five
classic-site endpoints:

```
GET  /Booth                        list, page 1 (23 booths per page, 6 pages for C109)
GET  /Booth?page=N                 list pages 2..6
GET  /Booth/<id>                   detail page (name, number, description, links)
GET  /Booth/Image/<id>             booth-cut image (PNG, 1000x750)
GET  /Map/Booth/c1                 booth-map page containing the anti-forgery token
POST /Map/GetBoothPosition         booth rectangles for map scales 30 and 120
```

- All of them require the same logged-in session cookie (anonymous requests are
  redirected to `/Account/Login`).
- **List pages** (`/Booth`, `/Booth?page=N`): each entry carries
  `data-webcatalog-booth-id`, `data-webcatalog-booth-name` and
  `data-webcatalog-booth-cut`; group headings (`d-booth-head`) split the list
  into categories. The page header shows the total (`127件中`), and pager links
  `Booth?page=N` give the last page. Booth IDs are `2400000 + booth number`
  (e.g. `2400111` = booth 111, `2402916` = booth 2916); they do not collide
  with circle IDs (which start at 8 digits, `24000002`).
- **Detail pages** (`/Booth/<id>`): contain the company name, booth number,
  description paragraphs and external links (0–3 links per booth; 1 booth has
  none). The fetched text is stored with `\n\n` paragraph breaks.
- **Booth-cut images** (`/Booth/Image/<id>`): 127 PNG files, 1000×750 each,
  saved as `data/booths/images/<id>.png` (~57 MB total). Like the circle images,
  existing valid files are skipped on re-runs.
- **Booth positions** (`c1`): the classic `/Map/Booth/c1` page renders one
  combined map for the 4F corporate halls (南3・4 and 西3・4). It embeds an
  anti-forgery token (`__RequestVerificationToken`); posting it to
  `/Map/GetBoothPosition` with `X-Requested-With: XMLHttpRequest`,
  `Content-Type: application/x-www-form-urlencoded; charset=UTF-8` and
  `Referer: /Map/Booth/c1` returns JSON:

  ```json
  {"boothList": [{"Id": 2400111, "X1": 960, "Y1": 1470, "X2": 990, "Y2": 1500,
                  "Scale": 30, "Number": 111, "AreaName": "c1", "Label": true},
                 {"Id": 2400111, "X1": 3840, "Y1": 5880, "X2": 3960, "Y2": 6000,
                  "Scale": 120, "Number": 111, "AreaName": "c1", "Label": true}],
   "minimapSettings": [{"AreaCode": 9, "AreaName": "c1", "DisplayName": "企業",
                        "TableSize": 30, "BigmapWidth": 1800, "BigmapHeight": 3360}, ...]}
  ```

  The response holds 254 entries for C109: 127 booths at `Scale: 30` (overview
  grid, 60×112 cells of 30 units) and the same 127 booths at `Scale: 120`
  (detail grid, 4× larger). `POST /Map/GetBoothPosition` is the only POST
  endpoint in the pipeline; no new-site endpoint is used (the new site's
  `/api/v2/Booth/Base?event_id=240` rejected the classic cookie with HTTP 401).
- **c1 sheet layout**: the 60×112 cell sheet has two blocks separated at row 58:
  - rows 0–57 = 南4F block (南4ホール / 南3ホール, area name `南3・4`): 60 booths
    (numbers 111–122, 911–913, 2121–2916), all in columns 32–57 (top-right);
  - rows 58–111 = 西4F block (西4ホール / 西3ホール, area name `西3・4`): 67
    booths (all 1xxx, 1111–1943), in columns 5–28 (rows 63–108) and in
    columns 34–56 (rows 61–74, top-right of the lower block).

  `build_booths.py` converts the scale-30 rectangles into cell units
  (`X1/30`, etc.), assigns each booth to `south` (`南3・4`) or `west` (`西3・4`)
  by row, and generates the section captions (`南3・4`, `西3・4` plus sub-labels)
  in the empty parts of the sheet, validating that no label overlaps a booth.
  The viewer's overview px are 10 per cell (1 cell = 10×10 overview px), so the
  `c1` sheet maps onto the same camera code as the circle halls.
- The classic booth-map *image tiles* (expiring SAS URLs) are **not** used; the
  viewer draws the `c1` map from `data/booths.{json,js}` and the local booth-cut
  images, exactly like the circle halls.

---

## 3. Authentication: getting `cookies.txt`

All endpoints (circle list, images, map layout, corporate booth pages/images and
booth positions) require login. Anonymous requests are answered with
`302 Location: /Account/Login?ReturnUrl=...` (or a login HTML page for the XHR
endpoint). There is no separate API token or special header for the GET
requests — a valid session cookie is what matters. The only POST endpoint
(`/Map/GetBoothPosition`) additionally needs the anti-forgery token from
`/Map/Booth/c1`, which `fetch_booths.py` reads and submits automatically.

### 3.1 Recommended: copy the Cookie request header from DevTools

1. Open Chrome/Edge/Firefox and log in at
   `https://classic-webcatalog.circle.ms/`.
2. Open the circle list for any day (e.g. サークル一覧 → 1日目), and confirm
   circles are visible. Also try `https://classic-webcatalog.circle.ms/CircleRapid/Cut2?Day=1&page=1`.
3. Press `F12` → **Network** tab → reload the page (or trigger the list reload).
4. Click the `Cut2?Day=1&page=1` request → **Headers** → **Request Headers**.
5. Copy the full value of the `cookie:` header.
6. Save it in `cookies.txt` in this project folder (`Z:\SmallProjects\circle-dl\cookies.txt`):

   ```text
   Cookie: __RequestVerificationToken=...; .AspNetCore.Cookies=...; ARRAffinity=...; ARRAffinitySameSite=...; ...your cookies...
   ```

   Cookie names above are only examples — copy your real header verbatim. Do not
   cherry-pick: include every entry, including the HttpOnly auth cookies (the
   browser's header copy already includes them). The `deliveryevent240=done`
   cookie alone is **not** authentication (anonymous requests with only that
   cookie still redirect to `/Account/Login`).

   `cookie.txt` (without the `s`) in the project root is also accepted as a
   fallback spelling; `cookies.txt` is preferred when both exist. For a classic
   (non-ASP.NET Core) login the auth cookie is named `.ASPXAUTH` instead of
   `.AspNetCore.Cookies`, as in the `cookie.txt` currently in this folder — any
   set of names is fine as long as the full `cookie:` header is copied verbatim
   while the list is loading.

Alternative copy method: right-click the `Cut2` request → **Copy** → **Copy as
cURL (bash)**, then paste the whole command into `cookies.txt`. The parser finds
`-H 'cookie: ...'` / `-b '...'` automatically.

### 3.2 Other accepted formats for `cookies.txt`

`scripts/cwc_common.py:parse_cookie_text()` accepts:

- `Cookie: name=value; name2=value2` (what DevTools shows)
- raw `name=value; name2=value2` (one line or several lines)
- a copied cURL command containing `-H 'cookie: ...'` or `-b '...'`
- Netscape `cookies.txt` (tab-separated export; only `circle.ms` rows are used)
- JSON export from Cookie-Editor or Playwright storage state
  (`[{"name":..., "value":..., "domain":...}, ...]` or `{"cookies":[...]}`;
  only cookies whose domain contains `circle.ms` are used)

Precedence: `--cookie "..."` > environment variable `CWC_COOKIE` >
`--cookie-file PATH` > `cookies.txt` (or `cookie.txt`) in the project root.

```bash
python scripts/fetch_data.py --cookie "name=value; name2=value2"
python scripts/fetch_data.py --cookie-file "C:\path\to\my-cookies.txt"
```

### 3.3 Cookie handling and safety

- The scripts wrap the cookie in a thread-safe `CookieJar` and feed every
  response's `Set-Cookie` headers back into it. This matters because the classic
  site rotates trial/viewing-limit state via cookies; a frozen initial header
  would go stale after the first rotation.
- **Treat `cookies.txt` / `cookie.txt` as a password.** It grants access to the
  account; do not commit, share, or paste it anywhere. Delete it when finished.
- Cookies expire or are invalidated by logging out. If a script reports
  `authentication failed: redirected to /Account/Login`, copy a fresh header from
  a request that currently loads `Cut2`.
- If you use `--cookie` or `CWC_COOKIE` on a shared machine, remember shell
  history / process listings can expose it; `cookies.txt` is usually cleaner.

---

## 4. The trial viewing limit (countdown / cooldown)

The classic catalog applies a timed free-viewing limit to the circle list. What
we know from the site's own scripts and from the capture session:

- `pclayout.js` (loaded on catalog pages) renders three "life" hearts. The base
  free window comes from `ComiketWebCatalog.FcookieFreeBase` (fallback
  `180000` ms = 180 s):

  ```js
  var freeOneThird = (ComiketWebCatalog.FcookieFreeBase > 0 ? ComiketWebCatalog.FcookieFreeBase : 180000) / 3.0;
  // every third of the window turns off one heart; when the window is over:
  location.reload();
  ```

  The server-rendered page supplies `ComiketWebCatalog.Now`, `.FcookieExpire`,
  `.FcookieFreeTick`, and `.FcookieFreeBase`; the scripts compute the countdown
  against server time and reload the page when the free window ends.
- Once the free window ends, list requests are blocked for a cooldown of about
  **300 s** (observed during the capture). While blocked, `Cut2` does not return
  the normal model: it answers with an HTML page that lacks `TheModel`, or a
  non-login redirect — observed live during the Python test:
  `HTTP 302 Location: http://docs.circle.ms/feature/error/index.html`. The page
  reload then shows the cooldown state (`FcookieExpire` > now).
- After the cooldown expires, the next successful list request opens a fresh
  ~180 s window. The trial state is carried in cookies and rotated through
  `Set-Cookie` responses.

How the Python scripts deal with it:

- **`fetch_data.py`** classifies each `Cut2` response into one of these outcomes:
  - valid `TheModel` JSON with a `Circles` list → keep the page;
  - redirect to `/Account/Login` (or HTTP 401/403) → cookie missing/expired,
    abort with exit code 2;
  - **blocked** (HTTP 200 without a usable `TheModel`, or any other redirect) →
    stop issuing new requests for this cycle, keep pages already fetched in
    memory, wait `--cooldown` seconds (default **305**), then retry **only the
    pages still missing**;
  - **transient error** (network error/timeout, 404/410, 429/5xx) → the rest of
    the cycle continues; missing pages are retried after a short 2 s pause (and
    again on later cycles if needed).
- A full day of ~320 pages takes about 15–20 s at 16 workers once a fresh 180 s
  window is open (live test: 261 pages in 15.5 s). If the window was already
  partly used by browsing or a previous run, the first cycle stops when the
  limit hits (live test: 60 ok, 4 blocked), waits out the ~305 s cooldown, then
  fetches the remaining pages in the fresh window. `--max-cycles` (default 8 per
  day) bounds the total waiting; `--cooldown`, `--workers` are tunable.
- **`fetch_images.py`**: in our capture the image endpoints were *not* blocked by
  the Cut2 viewing limit and could be downloaded at any time. As a safeguard the
  script also recognizes a full HTML page (≥ 1 KiB with `<html>`/`<!doctype html>`)
  or HTTP 429 returned for an image as "blocked": it stops the cycle, waits
  `--cooldown` and retries the remaining tasks. A tiny non-image body (the known
  63-byte broken-image response, or a redirect to `/notice/notfound`) is
  recorded as `broken`, not retried.

The countdown hearts and automatic page reloads are browser UI concerns. The
Python scripts do not execute JavaScript; they only inspect the response body
and cookies. No browser is needed for this logic.

---

## 5. The scripts, step by step

All scripts live in `scripts/`, use only the Python standard library, and print
their progress to stdout. `fetch_data.py` and `fetch_images.py` share
`cwc_common.py` (cookie parsing, `CookieJar`, HTTP GET without auto-redirect,
gzip handling).

### 5.1 `scripts/fetch_data.py` — circle list

```bash
python scripts/fetch_data.py
```

Fetches every `Cut2` page for days 1–3 and writes:

```
data/raw/classic-day1.json   { "day": 1, "pages": 321, "sas": "", "circles": [...], "pageSizes": [...] }
data/raw/classic-day2.json
data/raw/classic-day3.json
```

Illustrative output (timings vary):

```text
day 1: fetching 321 pages from https://classic-webcatalog.circle.ms ...
  day 1 cycle 1: fetched 321 ok, 0 pending (38.2s) {'ok': 321}
day 1: saved ...\data\raw\classic-day1.json (11098 entries, 13596.3 KB)
...
  raw day 1: pages=321 entries=11098 main=10345
  raw day 2: pages=318 entries=10994 main=9789
  raw day 3: pages=316 entries=10922 main=10059
OK: 30193 main circles (33014 raw entries) across all days
```

If the main-circle count differs from C109's 30,193, the script still saves the
files and prints a `WARNING` (useful when the live catalog changed or you adapt
it to another event).

Options:

| Option | Default | Meaning |
|---|---|---|
| `--cookie` | – | Cookie header value (overrides env and file) |
| `--cookie-file` | `./cookies.txt` | Cookie file path |
| `--days` | `1,2,3` | Comma-separated days to fetch |
| `--pages` | `1:321,2:318,3:316` | Page counts per day; override for another event |
| `--workers` | `16` | Concurrent requests |
| `--cooldown` | `305` | Seconds to wait after a blocked cycle |
| `--max-cycles` | `8` | Maximum fetch cycles per day |
| `--timeout` | `20` | Per-request timeout (s) |
| `--out` | `data/raw` | Output directory |
| `--force` | off | Refetch even if a complete day file exists |
| `--base-url` | classic origin | Override origin (testing/mirror) |

Behavior notes:

- **Resumable per day.** A day file is written atomically (`.tmp` then rename)
  only after all its pages are collected. On a rerun, complete day files are
  skipped (`complete_raw()` checks `pages`, `pageSizes` length and
  `entries == sum(pageSizes)`). A day interrupted mid-way is restarted from
  scratch; already completed days are kept.
- Use `--force` only when you want fresh data; it overwrites the raw day files.
- Exit codes: `0` success, `1` fetch/program error, `2` authentication/cookie
  problem, `130` interrupted.

### 5.2 `scripts/build_data.py` — transform raw pages

```bash
python scripts/build_data.py
```

No options. Inputs: the three `data/raw/classic-day*.json` files. Outputs:

- `data/circles.json` — `{meta, circles}` used by tooling/verify (about 29 MB)
- `data/circles.js` — the same JSON as `window.COMIKET_DATA=...;` for the viewer
  (works over `file://` without fetch/CORS issues)
- `data/image-tasks.json` — unique image tasks `{key, path, category}` (76,241)
- `data/stats.json` — counts by day/hall/genre/image category, plus any
  unmatched image URLs (`badUrls`; 0 for C109)

What it does:

- Keeps `IsMain == true` only (skips 2,821 non-main entries), de-duplicates IDs.
- Maps image URLs to categories/keys (table in section 2.3), collecting one task
  per unique key. 2SP web/paper entries keep both halves as array elements.
- Normalizes flags, links, and descriptions; sorts circles by day, hall (東→西→南),
  block, space, genre, name; assigns `order`.
- Embeds event metadata and genre/hall/block lists for the viewer's filters.

### 5.3 `scripts/fetch_images.py` — download images

```bash
python scripts/fetch_images.py
```

Reads `data/image-tasks.json`, checks which files already exist in
`data/images/<category>/`, and downloads only the missing ones directly from
`<base>/Spa/...` using the cookie.

- Expected result on a clean C109 run:

  ```text
  tasks: 76241 total (76241 listed), 0 already present, 76241 to download -> ...\data\images
    [500 done] saved=500  8.4 MB  12.3/s  elapsed=41s
    ...
  cycle 1: saved=76239 broken=2 failed=0 blocked=0 pending=0 (...)
  done in ...s: saved=76239 broken=2 failed=0 blocked_pending=0 (1050.9 MB downloaded)
  2 image(s) unavailable; details written to ...\data\failed-images.json
    broken   promo/24008677_0fff1939.webp  (HTTP 302 redirect to https://docs.circle.ms/notice/notfound/ (not found))
    broken   promo/24024820_5a923796.webp  (HTTP 302 redirect to https://docs.circle.ms/notice/notfound/ (not found))
  ```

  (when those two URLs served the 63-byte HTML body during the original
  capture, the reason text was `HTTP 200 but not an image (text/html, 63 bytes)`;
  both forms are classified as `broken`.)

  and exits `0`, because "broken" images are a server-side condition, not a
  transient failure (details in section 6).

- Outcome classification per image:
  - `ok` — HTTP 200 and body starts with `RIFF` (WebP), `\x89PNG`, `\xff\xd8\xff`
    (JPEG) or `GIF8`, at least 100 bytes. Saved atomically to
    `data/images/<key>`. Existing files are skipped unless `--force`.
  - `broken` — HTTP 404/410, HTTP 200 with a small non-image body (e.g. the
    63-byte HTML for the two known promo images), or a redirect to a
    `/notice/notfound` page. Not retried; listed in `data/failed-images.json`.
  - `failed` — network errors/timeouts/403/5xx after `--retries` attempts, or
    another redirect. Kept for the next cycle; if it still fails, recorded in
    `failed-images.json` with `"kind": "failed"`.
  - `blocked` — HTTP 429 or a full HTML page instead of an image. Stops the
    cycle, waits `--cooldown`, retries remaining tasks.
  - `auth` — redirect to `/Account/Login` or HTTP 401. Aborts with exit code 2.
- `--category web,paper,...` restricts categories, `--limit N` processes only
  the first N pending tasks (useful for a smoke test), `--progress-every`
  controls progress lines.
- Output `data/failed-images.json` is written only when something is unavailable;
  it is regenerated on every run. `failed` entries mean you should rerun the
  script: completed files are skipped, and only the still-missing tasks are
  attempted. `broken` entries are server-side failures (no file was saved), so
  they are also retried on each rerun and disappear from the list if the origin
  starts returning a real image.

Options:

| Option | Default | Meaning |
|---|---|---|
| `--cookie`, `--cookie-file` | as above | Authentication |
| `--tasks` | `data/image-tasks.json` | Task list from `build_data.py` |
| `--out` | `data/images` | Output directory (manifest expects `data/images` unless you copy/override) |
| `--category` | all | Comma-separated subset: `web,paper,book,promo` |
| `--workers` | `12` | Concurrent downloads |
| `--retries` | `2` | Retries per task for transient errors |
| `--max-cycles` | `4` | Passes over remaining tasks on blocked/failed |
| `--cooldown` | `305` | Seconds to wait after a blocked response |
| `--timeout` | `20` | Per-request timeout (s) |
| `--limit` | `0` | Only the first N pending tasks (0 = all) |
| `--force` | off | Re-download even if the file exists |
| `--progress-every` | `500` | Progress line interval |
| `--failed-out` | `data/failed-images.json` | Where broken/failed details go |
| `--base-url` | classic origin | Override origin |

Exit codes: `0` all downloadable tasks saved (broken-only is allowed), `1` some
tasks still `failed`/blocked after the cycles, `2` authentication/cookie error,
`130` interrupted.

Image sizes: the 76,239 C109 files total 1,050.9 MiB of content (about 1.2 GB
allocated on disk because of the 76k small files). Download time depends on your
connection; 12 workers is intentionally modest. If you see 429s, reduce
`--workers`.

### 5.4 `scripts/build_manifest.py` — build the viewer's image index

```bash
python scripts/build_manifest.py
```

- Collects every image key referenced by `data/circles.json`, checks which files
  exist in `data/images/`, and writes:
  - `data/images-manifest.js` — `window.COMIKET_IMAGE_INDEX = {...}` with metadata
    and the sorted list of available keys (used by `app.js` to hide missing
    images; about 1.6 MB)
  - `data/images-manifest.json` — the same without the `keys` array
  - `data/missing-images.txt` — one missing key per line (only if any are missing)
- Prints missing keys, expected-vs-have counts per category, and any **extra**
  files on disk that no circle references (extras are ignored by the viewer).
- Exit code `0` if nothing is missing; `2` if some expected images are missing.
  For the C109 snapshot the 2 broken promo images are expected, so exit `2` is
  normal; check `verify.py` instead when automating.
- If a previously missing image is later downloaded (e.g. origin fixed it), rerun
  this script; the viewer will pick it up.

### 5.5 `scripts/fetch_map.py` — hall booth layouts

```bash
python scripts/fetch_map.py                  # cookies.txt / cookie.txt
python scripts/fetch_map.py --force          # refetch even if raw files exist
python scripts/fetch_map.py --halls e123,e7  # only some halls
```

Fetches `/Map/GetMapDataFromExcel?hall=<hall>` (section 2.4) for the four circle
halls and writes the raw JSON responses to `data/map/raw/excel_<hall>.json`.
Existing valid files are skipped unless `--force` is given. Like the other
downloaders it accepts `--cookie`, `--cookie-file`, `--base-url`, `--timeout`
and `--out`; an authentication redirect stops the run with exit code `2`.
No pacing/cooldown handling is needed: it is only 4 small JSON requests, not the
trial-limited list endpoint.

### 5.6 `scripts/build_map.py` — offline map layout

```bash
python scripts/build_map.py
```

Converts `data/map/raw/excel_*.json` into the compact geometry consumed by the
viewer (`data/map/layout.json` and `data/map/layout.js` =
`window.COMIKET_MAP_LAYOUT=...;`, so it works over `file://` without `fetch`).
It does not need the network or cookies.

- **Booth positions**: each `mapcsv` space has a table coordinate `locate` and a
  facing `dirbase`/`direction`. The viewer reproduces the classic client's
  placement rule (from the classic `bundle-hall.js`):

  ```
  LocatedblX = locate[0] * 2 + r
  LocatedblY = locate[1] * 2 + h
  ```

  where `(r, h)` depend on which half (`a` = first, `b` = second) and on
  `dirbase`/`direction` (see `slot_offsets()`); the same rule is evaluated for
  the overview variant (`circleCut=false`; 20×20 table cells, each space is a
  20×20 box made of two 10×10 half-cells) and the detail variant
  (`circleCut=true`; 60×80 table cells, two 30×40 half-cells per space, with the
  local circle-cut image drawn in the detail map).
- **Labels**: facility labels (`柱`, `sp*`, …) are kept as `labels`; block names
  are placed as `blockLabels` (computed per block, with hand-tuned extras for
  perimeter blocks like 東123 `ア`, 東7 `A`, 西12 `め`/`あ`, 南12 `a`) and the
  layout is validated so labels do not overlap each other or booths.
- **Slot matching**: `validate_against_circles()` maps every circle in
  `circles.json` to a slot using `(area, NFKC-normalised block) + zero-padded
  space + a/b`. The area is needed because 東7 Latin blocks `A..W` and 南12
  full-width `ａ..ｔ` collide after NFKC. 2SP circles whose `spaceText` (minus
  the weekday prefix) ends with `ab` occupy both halves; other 2SP entries keep
  their single slot. The build fails if a circle's block/slot is missing or two
  circles collide in the same slot on the same day.
- Current C109 result: `e123` 117×44 (2,191 spaces), `e7` 61×66 (1,014), `w12`
  90×67 (1,514), `s12` 62×34 (900) — 5,619 spaces / 11,238 slots, 30,193 /
  30,193 circles mapped with 0 collisions. `layout.json` is about 417 KB.

### 5.7 `scripts/fetch_booths.py` — corporate booths (4F)

```bash
python scripts/fetch_booths.py                  # cookies.txt / cookie.txt
python scripts/fetch_booths.py --force          # refetch everything
python scripts/fetch_booths.py --skip-images    # pages + positions only
python scripts/fetch_booths.py --skip-details --skip-position --skip-images
```

Fetches everything described in section 2.5 and writes:

| Output | Contents |
|---|---|
| `data/booths/raw/list.json` | all 127 list entries from `/Booth` + `/Booth?page=N` (id, name, image URL, group, page, number) |
| `data/booths/raw/details.json` | per-booth detail fields from `/Booth/<id>` (name, number, description, links, …) keyed by id |
| `data/booths/raw/position.json` | raw JSON of `POST /Map/GetBoothPosition` (`boothList` 254 entries + `minimapSettings`) |
| `data/booths/images/<id>.png` | 127 booth-cut images (PNG magic checked; other formats would be saved with their real extension) |

It accepts the same `--cookie`, `--cookie-file`, `--base-url`, `--timeout`
options as the other downloaders, plus `--out`, `--images`, `--delay` and
`--force`. Existing valid raw files and images are skipped, so the script can
be re-run after an interruption; list pages and details are re-validated on
every run (duplicate IDs, parsed count vs. displayed total, missing booths).
It is small (6 list pages + 127 detail pages + 127 images + 2 map requests), so
no trial-cooldown handling is needed. An authentication failure stops the run
with exit code `2`; individual broken pages/images are retried once and
reported at the end.

### 5.8 `scripts/build_booths.py` — offline booth catalog and c1 geometry

```bash
python scripts/build_booths.py
```

Reads `data/booths/raw/{list,details,position}.json` and the booth images, and
writes `data/booths.json` (~60 KB) and `data/booths.js`
(`window.COMIKET_BOOTHS=...;`, so it loads over `file://`). No network or cookie
needed. For each booth it merges the list entry with the detail page, checks the
image exists, takes the scale-30 rectangle from `position.json` and divides by
30 into cell units (`x, y, w, h`), assigns the section (`south` = 南3・4 for
rows 0–57, `west` = 西3・4 for rows 58–111) and validates:

- 127 booths, unique IDs and numbers, no ID collision with `circles.json`;
- all booths inside the 60×112 grid, no two booths overlapping;
- every booth has a non-empty description and http(s) links only;
- section captions fit inside the empty parts of the sheet without overlapping
  booths (computed by `compute_labels` / `LABEL_SPECS`).

Output structure: `{meta: {event, source, mapSource, generatedAt, count, days,
hall: {id: "c1", cols: 60, rows: 112, tableSize: 30, detailTableSize: 120,
bigmap, sections: [{id, name, floorLabel, sub, count, bounds}], labels:
[{t, x, y, s, kind, section}]}}, booths: [{id, number, name, description,
links, image, x, y, w, h, section, sectionName}]}`. `bounds` are in cell units
(`[x0, y0, x1, y1]`); labels use cell units too (overview px = cell × 10).

### 5.9 `scripts/verify.py` — consistency check

```bash
python scripts/verify.py
```

Checks all of the following and exits `0` only if they agree:

- raw day files: `pages == len(pageSizes)` and `len(circles) == sum(pageSizes)`;
- `circles.json`: unique IDs; set/count of `IsMain` IDs equals raw `IsMain` total;
- `image-tasks.json`: unique keys; exact match with image keys referenced by
  `circles.json`;
- `data/images`: expected files present, missing list, extra files;
- `images-manifest.js` / `.json`: totals, missing count and key set match what is
  actually on disk;
- `data/map/layout.json` / `layout.js`: `layout.js` matches `layout.json`;
  `layout.json` is identical to a layout rebuilt from `data/map/raw/*`; every
  circle maps to an existing slot in its hall with no same-day collisions
  (30,193 / 30,193 for C109), and the viewer's `app.js`/`index.html` exist;
- corporate booths: `data/booths.json` / `booths.js` agree and match a copy
  rebuilt from `data/booths/raw/*`; 127 booths with unique IDs/numbers that do
  not collide with circles; all booth images exist; positions inside the 60×112
  grid with no overlaps and valid sections; labels do not overlap booths; the
  viewer includes the booth script/view elements and the docs mention the booth
  pipeline.

Current expected output ends with:

```text
RESULT: OK (catalog data, images, map and booths are consistent)
```

`extra files not referenced by circles.json` is reported as a problem because it
usually means stale files from a previous crawl; delete them (or rerun
`build_manifest.py` and inspect) before shipping.

### 5.10 `scripts/unpack.py` — legacy browser-pack unpacker (optional)

Only needed if you reproduce the original browser-based capture (section 8).
It reads `img-*.pack` files (CPK1 format) from a directory (default:
`%LOCALAPPDATA%\Temp\circlejs\spool`) and unpacks the entries into
`data/images/`:

```bash
python scripts/unpack.py [PACK_DIR ...]
```

CPK1 format: 4-byte magic `CPK1`, then repeated records of
`uint32 big-endian key_len`, `key` (UTF-8, e.g. `web/24018442.webp`),
`uint32 big-endian data_len`, `data` bytes. The script validates keys against
`^(web|paper|book|promo)/[0-9A-Za-z_]+\.webp$` and reports non-RIFF payloads.
It is not part of the normal Python-only flow; `fetch_images.py` replaces it.

### 5.11 `scripts/selftest.py` — offline mock test for the download scripts (optional)

```bash
python scripts/selftest.py
```

Runs `fetch_data.py`, `fetch_images.py`, `fetch_map.py` and `fetch_booths.py`
against a temporary local mock HTTP server (no network, no cookies needed),
then runs `build_booths.py` on the mock output. It simulates login redirects,
`Cut2` pages with a short trial window and cooldown, rotating `Set-Cookie`
values, good/broken images, HTML "blocked" pages, map-layout JSON, `/Booth`
list pages (with paging), `/Booth/<id>` details, `/Booth/Image/<id>` images and
the token-protected `/Map/Booth/c1` → `POST /Map/GetBoothPosition` flow, then
checks the outputs (exit codes, raw file contents, saved files,
`failed-images.json`, resume/skip-existing behavior, rebuilt booth catalog).
Useful after modifying the download scripts. Exits `0` when all checks pass.

---

## 6. Expected counts, known gaps, and data caveats

### 6.1 Counts (C109, captured 2026-12-27; corporate booths 2026-12-28)

- Raw entries: **33,014** = day1 11,098 + day2 10,994 + day3 10,922
- Main circles: **30,193** = 10,345 + 9,789 + 10,059
  - by hall: 東 17,510 / 西 7,879 / 南 4,804
  - non-main entries skipped: **2,821**
- Image tasks: **76,241** (web 32,400 / paper 33,014 / book 6,739 / promo 4,088)
- Saved images: **76,239** (web 32,400 / paper 33,014 / book 6,739 / promo 4,086)
- Manifest: `total=76239`, `expected=76241`, `missing=2`
- Map layout: **4** circle halls, **5,619** spaces (**11,238** a/b slots),
  **30,193 / 30,193** circles mapped to slots with 0 collisions (per day and
  hall; 2SP circles may hold both halves of a space). Layout size ~417 KB
  (`data/map/layout.json`).
- Corporate booths (4F, captured 2026-12-28): **127** booths on 6 list pages
  (23 per page), **127** detail pages, **127** booth-cut PNG images (~57 MB),
  **254** raw position entries (scale 30 + scale 120). In the combined `c1`
  sheet (60×112 cells): 南3・4 (`south`, 南4F) **60** booths and 西3・4 (`west`,
  西4F) **67** booths, all inside the grid with 0 overlaps; 0 ID collisions with
  circles. All 127 are 3-day exhibitors (10:30–17:00, day 3 until 16:00). Link
  counts: 0 links × 1 booth, 1 link × 63, 2 links × 36, 3 links × 27.
  `data/booths.json` / `data/booths.js` are ~60 KB.

### 6.2 The 2 missing promo images (broken on the origin)

```
promo/24008677_0fff1939.webp
  /Spa/CachedImage/24008677/3/0fff1939-76d4-48f6-a463-08df4aba948f/1796278185921
promo/24024820_5a923796.webp
  /Spa/CachedImage/24024820/3/5a923796-5ae1-426c-2ab8-08df5f290984/1798343140322
```

At capture time both URLs returned **HTTP 200** with `Content-Type: text/html` and
a 63-byte HTML body — not an image — on both the `CachedImage` and `BigImage`
variants. Re-checked live during the cookie test (2026-12-27, authenticated),
both now answer **HTTP 302** with `Location: https://docs.circle.ms/notice/notfound/`
(same for `CachedImage` and `BigImage`). This is a server-side data problem, not
an auth or throttling issue. `fetch_images.py` records both forms as `broken`;
`build_manifest.py` excludes them from the viewer's image index, so their circles
simply show the remaining images. If the site fixes them later, re-run
`fetch_images.py` (they are retried because the files are missing) and then
`build_manifest.py`; `verify.py` should then show `missing: 0`.

### 6.3 Images added after the snapshot

The `Circles` payload from the classic list is a snapshot. During the capture,
20 newer book/promo images appeared on the live image endpoint for circles that
did not reference them in the saved raw data (9 book, 11 promo, e.g. circles
`24003541`, `24008380`, `24011662`, `24024349`, `24006011`, `24009388`, ...).
They are not part of `circles.json`; the downloaded copies were removed so
`data/images` contains exactly the referenced 76,239 files. Re-running the data
pipeline (`fetch_data.py --force`, `build_data.py`, `fetch_images.py`,
`build_manifest.py`) would capture such additions if they are present in the
fresh `Circles` payload.

### 6.4 Other notes

- Some creator website URLs omit the scheme; the viewer prepends `https://` when
  opening them. No data is lost.
- 2SP circles store two image entries in `images.web` / `images.paper` (left and
  right halves); the viewer's detail modal shows both.
- Favorites are per-browser (`localStorage` key `comiket109.favorites`) and are
  not part of the downloaded data.
- Corporate booth descriptions are stored with `\n\n` between source
  paragraphs and rendered with line breaks preserved; external links are 0–3 per
  booth (1 booth has none). Booth IDs are `2400000 + booth number`, so they
  never collide with circle IDs.
- The viewer degrades gracefully without the booth data: if `data/booths.js` is
  not loaded, the 企業ブース button/view, the 企業 hall tab and the 4F venue
  blocks stay inactive and the circle catalog/map works as before.
- After the event ends or the site changes, live responses (and counts) may
  differ from this snapshot.

---

## 7. Troubleshooting

| Symptom / message | Cause and fix |
|---|---|
| `No cookie was given...` | Create `cookies.txt` (or `cookie.txt`; section 3) or pass `--cookie` / set `CWC_COOKIE`. |
| `authentication failed: redirected to /Account/Login` | Cookie missing/expired or not for the classic origin. Open the `Cut2` URL in the browser, confirm the list loads, re-copy the entire `cookie:` header from that request. Ensure your account has classic access. |
| `viewing limit reached (HTTP 302 redirect to http://docs.circle.ms/feature/error/index.html). Waiting 305 s for the cooldown to end...` | Normal trial cooldown. Let it wait; the next cycle resumes the remaining pages. If it never succeeds, your cookie may be stale or the site's timings changed; try a fresh cookie, reduce `--workers`, check `--cooldown`. Already-fetched pages are kept in memory during the run. |
| `day N: already complete (...), skipping` | A complete day file exists; use `--force` to overwrite it. |
| `WARNING: day N has X main circles (C109 snapshot had Y)` | Live data or page counts changed, or you are adapting to another event. Files are still valid; verify against the live site / adjust `--pages`. `NOTE: counts differ from the C109 snapshot...` follows. |
| `fetch_images.py` reports `failed` entries | Transient network/5xx issue. Rerun the script; completed files are skipped, only missing/failed tasks are retried. |
| `fetch_images.py` reports `broken` | Permanent server-side problem for that URL (or the URL is wrong). Check the URL in a logged-in browser. Known C109 case: the 2 promo images above. |
| `build_manifest.py` exits 2 | Some expected images are missing. With C109 that is the 2 broken promos (expected). Otherwise run `fetch_images.py`, then `verify.py`. |
| `fetch_booths.py`: `position: FAILED - AntiForgeryToken not found in map page` | The classic site changed the `/Map/Booth/c1` markup or the cookie is not logged in. Check the page in a logged-in browser and adjust `parse_antiforgery` in `scripts/fetch_booths.py`. |
| `fetch_booths.py`: `list: FAILED - parsed N booths but the page says M` | The live booth list changed during the run or its markup changed. Rerun with `--force`; if it persists, inspect the `/Booth` list markup (`data-webcatalog-booth-id`). |
| `build_booths.py`: `VALIDATION FAILED: ... image missing` | Rerun `fetch_booths.py` (valid images are skipped, missing ones are downloaded) and then `build_booths.py`. |
| `verify.py` reports booth problems | Rerun `fetch_booths.py` and `build_booths.py`, or remove stale files from `data/booths/images`; never hand-edit `data/booths.json` / `booths.js`. |
| `verify.py` lists `extra files` | Stale/unreferenced files in `data/images`; remove them or confirm why they exist. |
| `verify.py` says manifest differs | Rerun `build_manifest.py` after downloading; do not hand-edit `images-manifest.js`. |
| Japanese text garbled in console | `set PYTHONIOENCODING=utf-8` (cmd) / `export PYTHONIOENCODING=utf-8` (bash), or use `python -X utf8 ...`. |
| `python` not found (Windows) | Use `py -3 scripts/...`. |
| `serve.py`: port busy | It tries the next port (8765+); or pass `--port 9000`. |
| `file://` quirks | The viewer works from `file://`; if a browser restricts `localStorage` or you want a clean URL, use `start-viewer.bat` / `serve.py`. |

---

## 8. Browser automation: what we actually did, and was it necessary?

### 8.1 What the original capture used

The first capture (whose outputs are the checked-in data) was done with the
browser tool driving an authenticated tab on `classic-webcatalog.circle.ms`:

1. **List pages** — in-page `fetch()` of `Cut2` pages using the browser's session
   (`credentials: "include"`), with an IndexedDB task queue (`comiketOffline` /
   `kv`) holding the page checkpoints (`pg:<idx>`) and the 76,261 live image
   paths found across the pages (955 re-fetched pages; more paths than
   `circles.json` because 20 images were newer than the raw snapshot). The trial
   countdown / page-reload state was handled while pacing those fetches.
2. **Images** — in-page `fetch()` of each `/Spa/...` image, packed into a compact
   binary container (`CPK1`) in batches of about 20 MB, then POSTed as a top-level
   multipart form navigation to a tiny local HTTP bridge at
   `http://127.0.0.1:8787/ingest?name=img-XXXX.pack`. The bridge saved the bodies
   into a spool folder; `scripts/unpack.py` unpacked them into `data/images/`.
   This produced 51 packs (`img-0000.pack` … `img-0050.pack`, 1,053.42 MB) and
   76,239 valid images. (A top-level form navigation was used instead of XHR
   upload so the browser would not block a large localhost POST from an HTTPS
   page; the bridge, packs, and temp spool were temporary and have been removed.)
3. **Build** — `build_data.py`, `unpack.py`, `build_manifest.py`; 20 images not
   referenced by `circles.json` were deleted; `verify.py`-equivalent checks passed.

### 8.2 Was the browser necessary?

**No — not if you can supply the cookies.** With a cookie header, the whole
download is plain HTTP GETs, which is what `fetch_data.py` and `fetch_images.py`
do:

- `Cut2` and image URLs are ordinary GET endpoints; the data is embedded in the
  HTML (`TheModel`) or returned as image bytes.
- Authentication is cookie-based (no JS challenge, captcha, or extra token header
  was required in our tests; anonymous requests simply redirect to login).
- The countdown/cooldown is observable from the response (missing `TheModel`,
  HTML page, 429) and can be handled with sleep-and-retry. Cookie rotation is
  handled by `CookieJar`.
- With an invalid cookie both scripts correctly detect the login redirect and
  exit with code 2. With a real cookie (the user-supplied `cookie.txt`, 2026-12-27)
  they were verified live against the classic origin, into temporary directories
  only, without touching the existing catalog:
  - `fetch_data.py --days 1 --pages 1:321 --out <temp>`: the first cycle fetched
    60 pages, then hit the real limit (4 blocked responses, 302 to
    `http://docs.circle.ms/feature/error/index.html`), waited 305 s, and cycle 2
    fetched the remaining 261 pages. Output: 321 pages, 11,098 entries, 10,345
    main circles; `pageSizes` and the full 11,098-ID order were identical to the
    saved `data/raw/classic-day1.json`. 172 circles had updated fields since the
    snapshot (`IsNew` 120, `BookImage` 85, `HasHanpuImage` 70, `Image1` 51,
    `HasKokutiImage` 42, `Description` 19, `WebCircleCutUrls` 14, `Image2` 14,
    and a few site/flag edits) — the live catalog is still being updated, and a
    fresh full run would pick those up.
  - `fetch_images.py --limit 2 --out <temp>`: both downloaded files (web + paper
    for circle 24018442) were byte-identical (SHA-256) to the saved copies.
  - The 2 broken promo URLs now answer `HTTP 302` →
    `https://docs.circle.ms/notice/notfound/`; `fetch_images.py` classifies them
    as `broken` and does not treat them as auth or throttling errors.
  - A full re-download of all 955 pages and 76k images was not run (it would
    overwrite the verified snapshot and re-download ~1 GB of images); the
    complete flow, including image blocked/retry handling, cookie rotation and
    resume behavior, is covered by `python scripts/selftest.py`, an offline
    mock-server test, and `scripts/verify.py` re-checks the data still on disk.

Why the browser was used originally, then:

- At the start there was no exported cookie header — only a logged-in browser
  session provided by the browser tool. Driving that tab was the available route.
- It let the browser manage trial cookies and reloads automatically, and made it
  easy to discover the endpoints and response shapes by inspecting real pages
  from the same origin.
- It worked around the inability to read the browser profile's cookie SQLite
  database while the browser was running (copying it was blocked by file locks).

When browser automation would still be needed:

- If the site adds a JavaScript/bot challenge, captcha, or non-cookie header
  requirement to `Cut2`/images.
- If you cannot export cookies at all (locked profile, hardware-bound keys) — an
  in-page fetch script like the original one is then the fallback.
- For interactive verification that a trial window/cooldown is really over.

For normal repeat runs, the Python scripts are simpler, faster, resumable, and
don't require keeping a browser open.

---

## 9. Adapting the flow to another event (e.g. C110)

The code is C109-specific in a few constants and display strings. To reuse it:

1. **Discover page counts** — in a logged-in browser, open the new event's
   `Cut2?Day=1&page=1` and jump to the last page via the pager (or probe until an
   empty/invalid page). The classic site follows the current event for your
   session; the URL does not contain an event ID.
2. **`scripts/fetch_data.py`**: update `DEFAULT_PAGES` (and `EVENT_ID`,
   `EXPECTED_MAIN`, docstring/help strings). Or pass `--pages 1:N,2:N,3:N` on
   the command line; `--days` can select a subset. Days beyond 3 need values in
   `DEFAULT_PAGES`.
3. **`scripts/build_data.py`**: update `DAY_INFO` (dates/weekdays), `meta.event`
   (`id`, `name`, `nameEn`, `dates`), and the comment written to `circles.js`.
   Check weekdays in `DAY_NUM` if the event's day characters differ.
4. **`scripts/fetch_images.py`**: `EXPECTED_TASKS` is only used for the
   informational "task list differs from C109" note; update or ignore it.
5. **Map layout (`scripts/fetch_map.py`, `scripts/build_map.py`)**: update
   `HALLS` / `HALL_NAMES` / `HALL_META` if hall ids or names change, check the
   raw `mapcsv` shape/`dirbase` values, and adjust `PERIMETER_BLOCKS` /
   `EXTRA_LABELS` in `build_map.py` for the new hall's perimeter block labels.
   `build_map.py` fails loudly on unparsable spaces, out-of-bounds slots,
   overlapping labels, or circles that do not map to a slot. The viewer's hall
   tabs are generated from `data/map/layout.js` (`meta.halls`).
6. **Corporate booths (`scripts/fetch_booths.py`, `scripts/build_booths.py`)**:
   the fetcher discovers the booth count and page count from `/Booth` itself
   (`127件中`, `Booth?page=N`), so normally no constants need changing. In
   `build_booths.py`, check `BLOCK_SPLIT_ROW` (row separating 南4F and 西4F on
   the classic `c1` sheet), `SECTIONS` (area names / floor labels) and
   `LABEL_SPECS` (caption positions and sizes) against the new `position.json`,
   and adjust the day/time display strings in `app.js` (`fillBoothModal`,
   `mapUpdateBlockSelect`, `index.html` hero note) if the event schedule is not
   "all 3 days, 10:30–17:00 (day 3 until 16:00)". The viewer's 4F venue blocks
   (`VENUE_FLOORS["4f"]`) and the "企業" hall tab are generated from
   `data/booths.js` (`meta.hall.sections`) and hidden automatically if
   `window.COMIKET_BOOTHS` is absent. Review the hand-defined 1F geometry in
   `VENUE_FLOORS["1f"]` as well (rectangular 東7・東8 cards with the 東7 inner
   preview rotated 180°, rotated 南12, `工事中` labels and the decorative 2F
   inset/entry/waiting-line context items).
7. **Viewer strings**: `index.html` (title, brand mark `C109`, header/footer
   text, favicon), `app.js` (storage keys `comiket109.*`, footer text, the 開催日
   note in `fillBoothModal`), `serve.py` / `start-viewer.bat` titles, and
   `README.md`. The viewer otherwise reads everything from `data/circles.js`,
   `data/map/layout.js` and `data/booths.js` metadata, so filters/stat
   counts/hall tabs adapt automatically.
8. **Cookies**: log in to the classic site for the new event and refresh
   `cookies.txt`.
9. Run the pipeline in section 1. Compare counts against the site's displayed
   total.

If the classic site is retired for a future event, the same approach still
applies to whatever server-rendered list endpoint replaces it, but the endpoint
name and JSON shape will need to be re-inspected.

---

## 10. File map and housekeeping

```text
circle-dl/
├─ index.html, app.css, app.js        offline viewer (no dependencies)
├─ serve.py, start-viewer.bat         local server / launcher
├─ README.md                          viewer usage (Japanese)
├─ DOWNLOAD_PROCESS.md                this document
├─ cookies.txt (or cookie.txt)        YOUR secret cookie header (create locally; never share)
├─ data/
│  ├─ raw/classic-day{1,2,3}.json     raw Cut2 payloads
│  ├─ circles.json / circles.js       processed catalog
│  ├─ image-tasks.json                expected image URLs -> local keys
│  ├─ images-manifest.js / .json      available image index for the viewer
│  ├─ missing-images.txt              expected-but-absent keys (2 for C109)
│  ├─ failed-images.json              only present after a run with broken/failed images
│  ├─ stats.json                      counts + unmatched URLs
│  ├─ map/
│  │  ├─ raw/excel_{e123,e7,w12,s12}.json  raw GetMapDataFromExcel responses
│  │  └─ layout.json / layout.js      offline booth geometry (layout.js = window.COMIKET_MAP_LAYOUT)
│  ├─ booths.json / booths.js        corporate booth catalog + c1 map (booths.js = window.COMIKET_BOOTHS)
│  ├─ booths/
│  │  ├─ raw/list.json               /Booth + /Booth?page=N parsed list (127 booths, 6 pages)
│  │  ├─ raw/details.json            /Booth/<id> parsed details
│  │  ├─ raw/position.json           raw POST /Map/GetBoothPosition response (254 entries)
│  │  └─ images/<id>.png             127 booth-cut images, 1000x750 PNG (~57 MB)
│  └─ images/{web,paper,book,promo}/  76,239 .webp files (~1.1 GB content, 1.2 GB on disk)
└─ scripts/
   ├─ cwc_common.py                   cookie parsing, CookieJar, HTTP helpers (GET/POST)
   ├─ fetch_data.py                   Cut2 list downloader (trial-aware)
   ├─ fetch_images.py                 direct image downloader (resumable)
   ├─ fetch_map.py                    GetMapDataFromExcel layout downloader (4 halls)
   ├─ fetch_booths.py                 corporate booths: list, details, images, GetBoothPosition
   ├─ build_data.py                   raw -> circles/image-tasks/stats
   ├─ build_map.py                    raw layout + circles -> data/map/layout.{json,js}
   ├─ build_booths.py                 booth raw data + images -> data/booths.{json,js}
   ├─ build_manifest.py               disk -> viewer image manifest
   ├─ verify.py                       end-to-end consistency check (data, images, map, booths)
   ├─ selftest.py                     offline mock-server tests for the downloaders
   └─ unpack.py                       legacy CPK1 pack unpacker (browser flow only)
```

Housekeeping / etiquette:

- `cookies.txt` is a credential. Keep it out of archives and version control;
  delete it after use. No cookie is needed to view the finished offline catalog.
- The scripts only make GET requests at modest concurrency (16 for lists, 12 for
  images) and stop when the site signals a limit. Keep it that way; avoid
  hammering the origin.
- The downloaded catalog is for personal offline use. Respect the site's terms
  and do not redistribute the data or images.
- Temporary artifacts from the original capture (bridge on port 8787, local
  viewer server, the 1.1 GB pack spool `/tmp/circlejs`, browser tabs) were
  cleaned up. Data on disk is final.
