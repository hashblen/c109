/* ==========================================================================
   Comiket 109 Offline Catalog — viewer logic (vanilla JS, no dependencies)
   ========================================================================== */
(function () {
  "use strict";

  var DATA = window.COMIKET_DATA;
  var root = document.documentElement;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }
  function fmt(n) { return Number(n).toLocaleString("ja-JP"); }

  if (!DATA || !Array.isArray(DATA.circles)) {
    document.body.innerHTML = '<div class="fatal">カタログデータ（data/circles.js）を読み込めませんでした。<br>circle-dl フォルダごとコピーして index.html を開いてください。</div>';
    return;
  }

  var CIRCLES = DATA.circles;
  var META = DATA.meta;
  var IMG_MANIFEST = (window.COMIKET_IMAGE_INDEX && Array.isArray(window.COMIKET_IMAGE_INDEX.keys)) ? window.COMIKET_IMAGE_INDEX : null;
  var HAVE = IMG_MANIFEST ? new Set(IMG_MANIFEST.keys) : null;
  function hasImg(im) { return !HAVE || HAVE.has(im.key); }

  // ---------- corporate booth data (4F, classic hall c1) ----------
  var BOOTH_DATA = window.COMIKET_BOOTHS || null;
  var BOOTHS = (BOOTH_DATA && Array.isArray(BOOTH_DATA.booths)) ? BOOTH_DATA.booths : [];
  var B_META = (BOOTH_DATA && BOOTH_DATA.meta) ? BOOTH_DATA.meta : null;
  var BOOTH_HALL_ID = "c1";
  var boothById = new Map();
  function normSearch(s) {
    s = String(s == null ? "" : s);
    try { if (s.normalize) s = s.normalize("NFKC"); } catch (e) {}
    return s.toLowerCase();
  }
  function boothSection(id) {
    var secs = (B_META && B_META.hall && B_META.hall.sections) || [];
    for (var i = 0; i < secs.length; i++) if (secs[i].id === id) return secs[i];
    return { id: id || "", name: "", floorLabel: "", sub: "", count: 0 };
  }
  for (var bi0 = 0; bi0 < BOOTHS.length; bi0++) {
    var b0 = BOOTHS[bi0];
    b0._i = bi0;
    b0._sec = boothSection(b0.section);
    b0._s = normSearch(b0.name + "\n" + b0.number + "\n" + b0.id + "\n" + b0.sectionName + "\n" + b0.description + "\n" + (b0.links || []).join("\n"));
    boothById.set(b0.id, b0);
  }

  var DAY_WEEK = { 1: "火", 2: "水", 3: "木" };
  var DAY_LABEL = { 1: "1日目（火）", 2: "2日目（水）", 3: "3日目（木）" };
  var PAGE_SIZE = 60;

  // ---------- DOM refs ----------
  var grid = $("grid"), emptyBox = $("empty"), resultCount = $("resultCount"), resultSummary = $("resultSummary");
  var searchInput = $("searchInput"), searchClear = $("searchClear");
  var favFilterBtn = $("favFilterBtn"), favCount = $("favCount"), themeBtn = $("themeBtn");
  var dayChips = $("dayChips"), hallChips = $("hallChips"), blockSelect = $("blockSelect"), genreSelect = $("genreSelect"), sortSelect = $("sortSelect");
  var flagBoxes = $("flagBoxes"), resetBtn = $("resetBtn"), loadMoreBtn = $("loadMoreBtn"), sentinel = $("sentinel");
  var modal = $("modal"), mPrev = $("mPrev"), mNext = $("mNext"), mPos = $("mPos");
  var mStage = $("mStage"), mCaption = $("mCaption"), mThumbs = $("mThumbs"), mTitle = $("mTitle"), mAuthor = $("mAuthor");
  var mBadges = $("mBadges"), mFav = $("mFav"), mClassic = $("mClassic"), mDesc = $("mDesc"), mLinks = $("mLinks"), mMeta = $("mMeta");
  var modalBody = modal.querySelector(".modal-body");
  var modalPanel = modal.querySelector(".modal-panel");

  // booth DOM refs
  var boothView = $("boothView"), boothGrid = $("boothGrid"), boothEmpty = $("boothEmpty"), boothSort = $("boothSort");
  var boothSectionChips = $("boothSectionChips"), boothResultCount = $("boothResultCount"), boothResultSummary = $("boothResultSummary");
  var boothHeroCount = $("boothHeroCount"), boothHeroNote = $("boothHeroNote"), boothMapBtn = $("boothMapBtn");
  var viewBoothBtn = $("viewBoothBtn"), mapColorWrap = $("mapColorWrap");
  var boothModal = $("boothModal"), bmPrev = $("bmPrev"), bmNext = $("bmNext"), bmPos = $("bmPos");
  var bmStage = $("bmStage"), bmCaption = $("bmCaption"), bmTitle = $("bmTitle"), bmBadges = $("bmBadges");
  var bmDesc = $("bmDesc"), bmLinks = $("bmLinks"), bmMeta = $("bmMeta"), bmMap = $("bmMap"), bmClassic = $("bmClassic");
  var boothModalBody = boothModal ? boothModal.querySelector(".modal-body") : null;
  var boothModalPanel = boothModal ? boothModal.querySelector(".modal-panel") : null;

  // map DOM refs
  var MAP_LAYOUT = window.COMIKET_MAP_LAYOUT || null;
  var mMapBtn = $("mMap"), viewMapBtn = $("viewMapBtn"), viewListBtn = $("viewListBtn");
  var filtersSection = $("filtersSection"), listView = $("listView"), siteFooter = $("siteFooter");
  var mapView = $("mapView"), mapDayTabs = $("mapDayTabs"), mapHallTabs = $("mapHallTabs");
  var mapStage = $("mapStage"), mapCanvas = $("mapCanvas"), mapHint = $("mapHint");
  var mapTooltip = $("mapTooltip"), mapPopup = $("mapPopup");
  var mapMinimap = $("mapMinimap"), mapMinimapCanvas = $("mapMinimapCanvas");
  var mapBlockSelect = $("mapBlockSelect"), mapGenreFocusBar = $("mapGenreFocusBar");
  var mapBlockLabel = $("mapBlockLabel"), mapVenueNote = $("mapVenueNote");
  var mapFloorGroup = $("mapFloorGroup"), mapFloorTabs = $("mapFloorTabs");
  var mapEmphasisWrap = $("mapEmphasisWrap"), mapEmphasisToggle = $("mapEmphasisToggle"), mapEmphasisText = $("mapEmphasisText");
  var mapColorToggle = $("mapColorToggle");
  var mapZoomInBtn = $("mapZoomInBtn"), mapZoomOutBtn = $("mapZoomOutBtn"), mapFitBtn = $("mapFitBtn");
  var mapBackListBtn = $("mapBackListBtn"), mapToListFilteredBtn = $("mapToListFilteredBtn");
  var mapLegend = $("mapLegend"), mapLegendBody = $("mapLegendBody");

  // ---------- state ----------
  var FAV_KEY = "comiket109.favorites";
  var THEME_KEY = "comiket109.theme";
  var favs = new Set();
  try {
    var rawFavs = localStorage.getItem(FAV_KEY);
    if (rawFavs) {
      var arr = JSON.parse(rawFavs);
      if (Array.isArray(arr)) favs = new Set(arr.map(Number));
    }
  } catch (e) {}
  function persistFavs() { try { localStorage.setItem(FAV_KEY, JSON.stringify(Array.from(favs))); } catch (e) {} }

  var state = {
    q: "", day: 0, hall: "", block: "", genre: "", sort: "space",
    flags: { new: false, cashless: false, books: false, two: false, desc: false, bookimg: false, fav: false }
  };
  var boothState = { q: "", section: "", sort: "number", scroll: 0 };
  var boothResults = [];
  var boothIdToPos = new Map();
  var SEARCH_PH_CIRCLE = searchInput.getAttribute("placeholder") || "";
  var SEARCH_PH_BOOTH = "企業ブース名・ブース番号・説明文で検索（スペース区切りで AND 検索）";

  function scrollPos() { return (window.scrollY != null ? window.scrollY : (document.documentElement.scrollTop || 0)); }
  function syncHashReplace(h) {
    try { history.replaceState(null, "", h || (location.pathname + location.search)); } catch (e) {}
  }

  var byId = new Map();
  var blockCounts = Object.create(null);
  var hallCounts = { "": 0 };
  for (var hi = 0; hi < META.halls.length; hi++) hallCounts[META.halls[hi]] = 0;

  for (var ci = 0; ci < CIRCLES.length; ci++) {
    var c0 = CIRCLES[ci];
    byId.set(c0.id, c0);
    c0._s = (
      c0.name + "\n" + c0.author + "\n" + c0.genre + "\n" + c0.spaceText + "\n" +
      c0.hall + c0.block + c0.space + "\n" + c0.description
    ).toLowerCase();
    var bk = c0.hall + "|" + c0.block;
    blockCounts[bk] = (blockCounts[bk] || 0) + 1;
    hallCounts[c0.hall] = (hallCounts[c0.hall] || 0) + 1;
    hallCounts[""]++;
  }

  // ---------- results / filtering ----------
  var results = [];
  var idToPos = new Map();
  var rendered = 0;
  var searchTimer = 0;

  function matches(c, tokens) {
    if (state.day && c.day.num !== state.day) return false;
    if (state.hall && c.hall !== state.hall) return false;
    if (state.block && (c.hall + "|" + c.block) !== state.block) return false;
    if (state.genre && c.genre !== state.genre) return false;
    var f = state.flags;
    if (f.fav && !favs.has(c.id)) return false;
    if (f.new && !c.isNew) return false;
    if (f.cashless && !c.canCashless) return false;
    if (f.books && !c.onlineBooks) return false;
    if (f.two && !c.is2sp) return false;
    if (f.desc && !c.description) return false;
    if (f.bookimg && !c.images.book.length) return false;
    if (tokens.length) {
      for (var i = 0; i < tokens.length; i++) if (c._s.indexOf(tokens[i]) === -1) return false;
    }
    return true;
  }

  function sortResults(res) {
    if (state.sort === "name") res.sort(function (a, b) { return a.name.localeCompare(b.name, "ja") || a.order - b.order; });
    else if (state.sort === "author") res.sort(function (a, b) { return (a.author || "\uffff").localeCompare(b.author || "\uffff", "ja") || a.order - b.order; });
    else if (state.sort === "genre") res.sort(function (a, b) { return a.genre.localeCompare(b.genre, "ja") || a.order - b.order; });
    // "space" keeps the pre-sorted catalog order (day -> hall -> block -> space -> genre -> name)
  }

  function applyFilters() {
    var tokens = state.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    var res = [];
    for (var i = 0; i < CIRCLES.length; i++) if (matches(CIRCLES[i], tokens)) res.push(CIRCLES[i]);
    sortResults(res);
    results = res;
    idToPos = new Map();
    for (var j = 0; j < res.length; j++) idToPos.set(res[j].id, j);
    grid.innerHTML = "";
    rendered = 0;
    emptyBox.hidden = res.length !== 0;
    updateResultBar();
    updateResetButton();
    loadMore();
    if (typeof mapOnResultsChanged === "function") mapOnResultsChanged();
  }

  function describeFilters() {
    var parts = [];
    if (state.q.trim()) parts.push("検索: 「" + state.q.trim() + "」");
    if (state.day) parts.push(DAY_LABEL[state.day]);
    if (state.hall) parts.push(state.hall + "ホール");
    if (state.block) { var bb = state.block.split("|"); parts.push("ブロック " + bb[0] + bb[1]); }
    if (state.genre) parts.push("ジャンル: " + state.genre);
    var f = state.flags;
    if (f.fav) parts.push("お気に入りのみ");
    if (f.new) parts.push("新刊あり");
    if (f.cashless) parts.push("キャッシュレス対応");
    if (f.books) parts.push("オンライン書籍");
    if (f.two) parts.push("2SP");
    if (f.desc) parts.push("説明文あり");
    if (f.bookimg) parts.push("書籍画像あり");
    return parts.join(" ・ ");
  }

  function hasAnyFilter() {
    if (state.q.trim() || state.day || state.hall || state.block || state.genre || state.sort !== "space") return true;
    for (var k in state.flags) if (state.flags[k]) return true;
    return false;
  }

  function updateResultBar() {
    var total = META.counts.circles;
    var filtered = results.length !== total || hasAnyFilter();
    resultCount.innerHTML = "該当 <b>" + fmt(results.length) + "</b> 件" +
      (filtered ? " <span style=\"font-weight:600;color:var(--muted);font-size:12px\">/ 全 " + fmt(total) + " サークル</span>" : "");
    var desc = describeFilters();
    resultSummary.textContent = desc ? "絞り込み: " + desc : "すべてのサークルを配置順で表示しています";
  }

  function updateResetButton() {
    resetBtn.hidden = !hasAnyFilter();
    favFilterBtn.setAttribute("aria-pressed", String(state.flags.fav));
    favCount.textContent = fmt(favs.size);
  }

  // ---------- card rendering ----------
  function spaceShort(c) { return String(c.spaceText || "").replace(/^[火水木]曜日\s*/, ""); }

  function cardHTML(c) {
    var web = [];
    for (var i = 0; i < c.images.web.length; i++) if (hasImg(c.images.web[i])) web.push(c.images.web[i]);
    var two = web.length > 1;
    var isFav = favs.has(c.id);

    var badges = '<span class="badge space">' + esc(DAY_WEEK[c.day.num] + " " + spaceShort(c)) + "</span>";
    if (c.is2sp) badges += '<span class="badge two">2SP</span>';
    if (c.isNew) badges += '<span class="badge new">新刊</span>';

    var thumbInner = "";
    if (web.length) {
      for (var w = 0; w < web.length; w++) {
        thumbInner += '<img loading="lazy" decoding="async" src="data/' + esc(web[w].file) + '" alt="" width="180" height="256">';
      }
    } else {
      thumbInner = '<span class="noimg-msg">画像なし</span>';
    }

    var marks = "";
    if (c.links.twitter) marks += '<span title="X (Twitter) 登録あり" style="color:var(--ink)">X</span>';
    if (c.links.pixiv) marks += '<span title="Pixiv 登録あり">P</span>';
    if (c.links.website) marks += '<span title="Webサイト登録あり">Web</span>';

    return '<article class="card" tabindex="0" role="button" data-id="' + c.id + '" aria-label="' + esc(c.name + " " + c.author + " " + spaceShort(c)) + '">' +
      '<div class="thumb' + (two ? " two" : "") + (web.length ? "" : " empty-thumb") + '">' +
        '<div class="badges">' + badges + "</div>" +
        '<button class="card-fav' + (isFav ? " on" : "") + '" type="button" data-fav="' + c.id + '" aria-pressed="' + isFav + '" aria-label="お気に入り' + (isFav ? "から削除" : "に追加") + '" title="お気に入り">' + (isFav ? "★" : "☆") + "</button>" +
        '<button class="card-map" type="button" data-map="' + c.id + '" aria-label="地図でこのサークルの位置を見る" title="地図で見る"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z"/></svg></button>' +
        thumbInner +
      "</div>" +
      '<div class="card-body">' +
        '<div class="card-name">' + esc(c.name || "（無名）") + "</div>" +
        '<div class="card-author">' + (c.author ? esc(c.author) : "&nbsp;") + "</div>" +
        '<div class="card-foot">' +
          '<span class="genre-chip" title="' + esc(c.genre) + '">' + esc(c.genre) + "</span>" +
          '<span class="mini-mark">' + marks + "</span>" +
        "</div>" +
      "</div>" +
    "</article>";
  }

  function loadMore() {
    if (rendered >= results.length) {
      loadMoreBtn.hidden = true;
      sentinel.style.display = "none";
      return;
    }
    var end = Math.min(rendered + PAGE_SIZE, results.length);
    var html = "";
    for (var i = rendered; i < end; i++) html += cardHTML(results[i]);
    var tmp = document.createElement("div");
    tmp.innerHTML = html;
    var frag = document.createDocumentFragment();
    while (tmp.firstElementChild) frag.appendChild(tmp.firstElementChild);
    grid.appendChild(frag);
    rendered = end;
    var remain = results.length - rendered;
    if (remain > 0) {
      loadMoreBtn.hidden = false;
      loadMoreBtn.textContent = "さらに表示（残り " + fmt(remain) + " 件）";
      sentinel.style.display = "";
    } else {
      loadMoreBtn.hidden = true;
      sentinel.style.display = "none";
    }
  }

  // ---------- corporate booth list ----------
  function boothMatches(b, tokens) {
    if (boothState.section && b.section !== boothState.section) return false;
    for (var i = 0; i < tokens.length; i++) if (b._s.indexOf(tokens[i]) === -1) return false;
    return true;
  }

  function boothCardHTML(b) {
    var sec = b._sec || boothSection(b.section);
    var links = (b.links || []).length;
    var img = b.image
      ? '<img loading="lazy" decoding="async" src="data/' + esc(b.image) + '" alt="" width="1000" height="750">'
      : '<span class="noimg-msg">画像なし</span>';
    return '<article class="booth-card" tabindex="0" role="button" data-booth-id="' + b.id + '" aria-label="' + esc(b.name + " " + sec.name + " " + b.number) + '">' +
      '<div class="booth-thumb' + (b.image ? "" : " empty-thumb") + '">' +
        '<div class="badges"><span class="badge space">' + esc(sec.name + " ・ " + b.number) + "</span></div>" +
        '<button class="booth-map-btn" type="button" data-booth-map="' + b.id + '" aria-label="4Fマップでこの企業ブースの位置を見る" title="4Fマップで見る"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z"/></svg></button>' +
        img +
      "</div>" +
      '<div class="booth-card-body">' +
        '<div class="booth-card-name">' + esc(b.name || "（無名）") + "</div>" +
        '<div class="booth-card-foot">' +
          '<span class="genre-chip" title="' + esc(sec.floorLabel + "：" + sec.sub) + '">' + esc(sec.floorLabel + " ・ " + sec.name) + "</span>" +
          '<span class="mini-mark">' + (links ? "リンク " + links : "") + "</span>" +
        "</div>" +
      "</div>" +
    "</article>";
  }

  function boothDescribeFilters() {
    var parts = [];
    if (boothState.q.trim()) parts.push("検索: 「" + boothState.q.trim() + "」");
    if (boothState.section) parts.push("エリア: " + boothSection(boothState.section).name);
    return parts.join(" ・ ");
  }

  function updateBoothResultBar() {
    var filtered = boothResults.length !== BOOTHS.length || !!(boothState.q.trim() || boothState.section);
    boothResultCount.innerHTML = "該当 <b>" + fmt(boothResults.length) + "</b> 社" +
      (filtered ? ' <span style="font-weight:600;color:var(--muted);font-size:12px">/ 全 ' + fmt(BOOTHS.length) + " 社</span>" : "");
    var desc = boothDescribeFilters();
    boothResultSummary.textContent = desc
      ? "絞り込み: " + desc
      : "すべての企業ブースを" + (boothState.sort === "name" ? "企業名順" : "ブース番号順") + "で表示しています";
  }

  function renderBoothSectionChips() {
    if (!boothSectionChips) return;
    boothSectionChips.innerHTML = "";
    boothSectionChips.appendChild(makeChip("すべて", BOOTHS.length, boothState.section === "", function () {
      boothState.section = ""; applyBoothFilters();
    }));
    var secs = (B_META && B_META.hall && B_META.hall.sections) || [];
    for (var i = 0; i < secs.length; i++) {
      (function (sec) {
        boothSectionChips.appendChild(makeChip(sec.name + "（" + sec.floorLabel + "）", sec.count, boothState.section === sec.id, function () {
          boothState.section = (boothState.section === sec.id) ? "" : sec.id;
          applyBoothFilters();
        }));
      })(secs[i]);
    }
  }

  function applyBoothFilters() {
    if (!BOOTHS.length) return;
    var tokens = normSearch(boothState.q).trim().split(/\s+/).filter(Boolean);
    var res = [];
    for (var i = 0; i < BOOTHS.length; i++) if (boothMatches(BOOTHS[i], tokens)) res.push(BOOTHS[i]);
    if (boothState.sort === "name") res.sort(function (a, b) { return a.name.localeCompare(b.name, "ja") || a.number - b.number; });
    else res.sort(function (a, b) { return a.number - b.number || a.id - b.id; });
    boothResults = res;
    boothIdToPos = new Map();
    for (var j = 0; j < res.length; j++) boothIdToPos.set(res[j].id, j);
    var html = "";
    for (var k = 0; k < res.length; k++) html += boothCardHTML(res[k]);
    boothGrid.innerHTML = html;
    if (boothEmpty) boothEmpty.hidden = res.length !== 0;
    renderBoothSectionChips();
    updateBoothResultBar();
    if (boothSort) boothSort.value = boothState.sort;
    if (boothModalOpen) updateBoothModalNav();
  }

  function initBoothsUI() {
    if (viewBoothBtn) viewBoothBtn.hidden = !BOOTHS.length;
    if (!BOOTHS.length) return;
    var secs = (B_META && B_META.hall && B_META.hall.sections) || [];
    if (boothHeroCount) boothHeroCount.textContent = "全 " + fmt(BOOTHS.length) + " 社";
    if (boothHeroNote && secs.length) {
      var parts = [];
      for (var i = 0; i < secs.length; i++) parts.push(secs[i].floorLabel + "（" + secs[i].name + "・" + fmt(secs[i].count) + "社）");
      boothHeroNote.textContent = parts.join(" / ") + " の企業ブース一覧です。開催日：1日目〜3日目 10:30〜17:00（3日目は16:00まで）。";
    }
    applyBoothFilters();
  }

  // ---------- favorites ----------
  function updateFavCount() { favCount.textContent = fmt(favs.size); }

  function syncFavUI(id) {
    var on = favs.has(id);
    if (typeof mapOnFavChanged === "function") mapOnFavChanged(id, on);
    var btns = document.querySelectorAll('.card-fav[data-fav="' + id + '"]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle("on", on);
      btns[i].textContent = on ? "★" : "☆";
      btns[i].setAttribute("aria-pressed", String(on));
      btns[i].setAttribute("aria-label", "お気に入り" + (on ? "から削除" : "に追加"));
    }
    if (currentId === id) updateModalFav();
    updateFavCount();
  }

  function toggleFav(id) {
    if (favs.has(id)) favs.delete(id); else favs.add(id);
    persistFavs();
    if (state.flags.fav && !favs.has(id)) { applyFilters(); return; }
    syncFavUI(id);
  }

  // ---------- modal ----------
  var currentId = null;
  var modalOpen = false;
  var lastFocus = null;
  var galleryEntries = [];
  var galleryIdx = 0;

  function srcOf(im) { return "data/" + im.file; }

  function buildGallery(c) {
    var entries = [];
    var kinds = [["web", "WEBカット"], ["paper", "紙カット"]];
    for (var k = 0; k < kinds.length; k++) {
      var imgs = [];
      var list = c.images[kinds[k][0]] || [];
      for (var i = 0; i < list.length; i++) if (hasImg(list[i])) imgs.push(srcOf(list[i]));
      if (imgs.length) entries.push({ label: kinds[k][1], imgs: imgs, two: imgs.length > 1 });
    }
    var books = [];
    for (var b = 0; b < c.images.book.length; b++) if (hasImg(c.images.book[b])) books.push(srcOf(c.images.book[b]));
    if (books.length) entries.push({ label: "書籍画像", imgs: books, two: books.length > 1 });
    var promo = [];
    for (var p = 0; p < c.images.promo.length; p++) if (hasImg(c.images.promo[p])) promo.push(srcOf(c.images.promo[p]));
    for (var q = 0; q < promo.length; q++) entries.push({ label: promo.length > 1 ? "告知画像 " + (q + 1) : "告知画像", imgs: [promo[q]], two: false });
    return entries;
  }

  function renderStage() {
    var e = galleryEntries[galleryIdx];
    mStage.innerHTML = "";
    if (!e) {
      mStage.innerHTML = '<div class="stage-placeholder">画像がありません</div>';
      mCaption.textContent = "";
      return;
    }
    var wrap = document.createElement("div");
    wrap.className = e.two ? "stage-two" : "stage-single";
    for (var i = 0; i < e.imgs.length; i++) {
      (function (src) {
        var img = document.createElement("img");
        img.decoding = "async";
        img.alt = e.label;
        img.addEventListener("error", function () {
          img.remove();
          if (!wrap.querySelector("img") && !wrap.querySelector(".stage-placeholder")) {
            wrap.className = "";
            wrap.innerHTML = '<div class="stage-placeholder">画像を読み込めませんでした</div>';
          }
        });
        img.src = src;
        wrap.appendChild(img);
      })(e.imgs[i]);
    }
    mStage.appendChild(wrap);
    var cap = e.label;
    if (e.two) cap += "（2SP：左右2枚を並べて表示）";
    mCaption.textContent = cap;
    var tb = mThumbs.querySelectorAll(".thumb-btn");
    for (var j = 0; j < tb.length; j++) tb[j].classList.toggle("active", j === galleryIdx);
  }

  function renderThumbs() {
    mThumbs.innerHTML = "";
    for (var i = 0; i < galleryEntries.length; i++) {
      (function (e, idx) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "thumb-btn" + (e.two ? " two" : "") + (idx === galleryIdx ? " active" : "");
        var timg = el("div", "timg");
        for (var k = 0; k < e.imgs.length; k++) {
          var im = document.createElement("img");
          im.loading = "lazy";
          im.decoding = "async";
          im.alt = "";
          im.src = e.imgs[k];
          timg.appendChild(im);
        }
        b.appendChild(timg);
        b.appendChild(el("span", "tlabel", e.label));
        b.addEventListener("click", function () { galleryIdx = idx; renderStage(); });
        mThumbs.appendChild(b);
      })(galleryEntries[i], i);
    }
    mThumbs.hidden = galleryEntries.length <= 1;
  }

  function linkHTML(label, url) {
    if (!url) return "";
    var href = String(url).trim();
    if (!/^https?:\/\//i.test(href)) href = "https://" + href;
    return '<a class="btn ghost small link-btn" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer" title="' + esc(href) + '">' + esc(label) + ' <span class="ext">↗</span></a>';
  }

  function metaRow(dt, dd, ddClass) {
    return "<dt>" + esc(dt) + "</dt><dd" + (ddClass ? ' class="' + ddClass + '"' : "") + ">" + dd + "</dd>";
  }

  function fillModal(c) {
    mTitle.textContent = c.name || "（無名）";
    mAuthor.textContent = c.author ? ("作：" + c.author) : "";

    var badges = [];
    badges.push('<span class="mbadge space">' + esc(DAY_LABEL[c.day.num] + " " + spaceShort(c)) + "</span>");
    badges.push('<span class="mbadge">' + esc(c.genre) + "</span>");
    if (c.is2sp) badges.push('<span class="mbadge gold">2SP</span>');
    if (c.isNew) badges.push('<span class="mbadge accent">新刊</span>');
    if (c.canCashless) badges.push('<span class="mbadge">キャッシュレス対応</span>');
    if (c.onlineBooks) badges.push('<span class="mbadge">オンライン書籍</span>');
    mBadges.innerHTML = badges.join("");

    mDesc.textContent = c.description || "";

    var links = "";
    links += linkHTML("X (Twitter)", c.links.twitter);
    links += linkHTML("Pixiv", c.links.pixiv);
    links += linkHTML("ニコニコ", c.links.niconico);
    links += linkHTML("Clip Studio", c.links.clipstudio);
    links += linkHTML("Webサイト / ブログ", c.links.website);
    mLinks.innerHTML = links;

    var rows = "";
    rows += metaRow("配置", esc(c.spaceText));
    rows += metaRow("ホール / ブロック", esc(c.hall + "ホール " + c.block + "ブロック " + c.space));
    rows += metaRow("開催日", esc(DAY_LABEL[c.day.num] + "（" + c.day.date + "）"));
    if (c.canCashless) rows += metaRow("キャッシュレス", esc(c.cashlessTypes || "対応"));
    var attrs = [];
    if (c.is2sp) attrs.push("2SP（2スペース合同）");
    if (c.isNew) attrs.push("新刊あり");
    if (c.onlineBooks) attrs.push("オンライン書籍登録");
    if (c.hasHanpuImage) attrs.push("頒布物画像あり");
    if (c.hasKokutiImage) attrs.push("告知画像あり");
    if (attrs.length) rows += metaRow("属性", esc(attrs.join(" / ")));
    rows += metaRow("WebCatalog ID", esc(String(c.id)), "break");
    rows += metaRow("Circle ID", esc(String(c.circleId)), "break");
    mMeta.innerHTML = rows;

    mClassic.href = "https://classic-webcatalog.circle.ms/Circle/" + c.id;
  }

  function updateModalFav() {
    if (currentId == null) return;
    var on = favs.has(currentId);
    mFav.classList.toggle("on", on);
    mFav.setAttribute("aria-pressed", String(on));
    mFav.textContent = on ? "★ お気に入り登録済み（解除する）" : "☆ お気に入りに追加";
  }

  function updateModalNav() {
    var pos = idToPos.get(currentId);
    if (pos == null) {
      mPos.textContent = "絞り込み結果に含まれていません";
      mPrev.disabled = true;
      mNext.disabled = true;
      return;
    }
    mPos.textContent = fmt(pos + 1) + " / " + fmt(results.length) + " 件目";
    mPrev.disabled = pos <= 0;
    mNext.disabled = pos >= results.length - 1;
  }

  function silentCloseCircleModal() {
    if (!modalOpen) return;
    modalOpen = false;
    currentId = null;
    modal.hidden = true;
    if (!boothModalOpen) document.body.style.overflow = "";
    lastFocus = null;
  }

  function silentCloseBoothModal() {
    if (!boothModalOpen) return;
    boothModalOpen = false;
    currentBoothId = null;
    boothModal.hidden = true;
    if (!modalOpen) document.body.style.overflow = "";
    lastBoothFocus = null;
  }

  function openModal(id, opener) {
    var c = byId.get(id);
    if (!c) return;
    silentCloseBoothModal();
    if (!modalOpen) lastFocus = opener || document.activeElement;
    currentId = c.id;
    galleryEntries = buildGallery(c);
    galleryIdx = 0;
    fillModal(c);
    renderThumbs();
    renderStage();
    updateModalFav();
    updateModalNav();
    modal.hidden = false;
    modalOpen = true;
    document.body.style.overflow = "hidden";
    modalBody.scrollTop = 0;
    try { modalPanel.focus({ preventScroll: true }); } catch (e) { modalPanel.focus(); }
    var mh = modalHash(c.id);
    try { history.replaceState(null, "", mh || (location.pathname + location.search)); } catch (e) {}
  }

  function closeModal() {
    if (!modalOpen) return;
    modalOpen = false;
    currentId = null;
    modal.hidden = true;
    document.body.style.overflow = "";
    var ch = mapState && mapState.view === "map" ? mapHash(mapState.day, mapState.hall, mapState.selId, null, null) : "";
    syncHashReplace(ch);
    if (lastFocus && document.contains(lastFocus)) {
      try { lastFocus.focus({ preventScroll: true }); } catch (e) {}
    }
    lastFocus = null;
  }

  // URL hash for the currently open modal: "#c=<id>" in list view,
  // "#map/day=D/hall=H[/s=..]/c=<id>" in map view.
  function modalHash(id) {
    if (mapState && mapState.view === "map") return mapHash(mapState.day, mapState.hall, mapState.selId, id, null);
    return "#c=" + id;
  }

  // ---------- booth detail modal ----------
  var currentBoothId = null;
  var boothModalOpen = false;
  var lastBoothFocus = null;

  function linkHost(url) {
    try { return new URL(url).hostname.replace(/^www\./i, ""); } catch (e) { return ""; }
  }

  function fillBoothModal(b) {
    var sec = b._sec || boothSection(b.section);
    bmTitle.textContent = b.name || "（無名）";
    var badges = [];
    badges.push('<span class="mbadge space">' + esc(sec.name + " ・ " + b.number) + "</span>");
    badges.push('<span class="mbadge">' + esc(sec.floorLabel + "（" + sec.sub + "）") + "</span>");
    badges.push('<span class="mbadge">企業ブース</span>');
    bmBadges.innerHTML = badges.join("");
    bmStage.innerHTML = "";
    if (b.image) {
      var wrap = document.createElement("div");
      wrap.className = "stage-single";
      var img = document.createElement("img");
      img.decoding = "async";
      img.alt = (b.name || "") + " ブースカット";
      img.addEventListener("error", function () {
        wrap.className = "";
        wrap.innerHTML = '<div class="stage-placeholder">画像を読み込めませんでした</div>';
      });
      img.src = "data/" + b.image;
      wrap.appendChild(img);
      bmStage.appendChild(wrap);
      bmCaption.textContent = "ブースカット（" + sec.name + " ・ " + b.number + "）";
    } else {
      bmStage.innerHTML = '<div class="stage-placeholder">画像がありません</div>';
      bmCaption.textContent = "";
    }
    bmDesc.textContent = b.description || "";
    var linksHTML = "";
    var list = b.links || [];
    for (var i = 0; i < list.length; i++) linksHTML += linkHTML(linkHost(list[i]) || ("リンク " + (i + 1)), list[i]);
    bmLinks.innerHTML = linksHTML;
    var rows = "";
    rows += metaRow("ブース番号", esc(String(b.number)));
    rows += metaRow("エリア", esc(sec.name + "（" + sec.floorLabel + "：" + sec.sub + "）"));
    rows += metaRow("開催日", "1日目〜3日目（全日程出展）");
    rows += metaRow("開催時間", "10:30〜17:00（3日目は16:00まで）");
    rows += metaRow("WebCatalog ID", esc(String(b.id)), "break");
    bmMeta.innerHTML = rows;
    bmClassic.href = "https://classic-webcatalog.circle.ms/Booth/" + b.id;
  }

  function updateBoothModalNav() {
    var pos = boothIdToPos.get(currentBoothId);
    if (pos == null) {
      bmPos.textContent = boothResults.length ? "絞り込み結果に含まれていません" : "全 " + fmt(BOOTHS.length) + " 社";
      bmPrev.disabled = true;
      bmNext.disabled = true;
      return;
    }
    bmPos.textContent = fmt(pos + 1) + " / " + fmt(boothResults.length) + " 件目";
    bmPrev.disabled = pos <= 0;
    bmNext.disabled = pos >= boothResults.length - 1;
  }

  function boothModalHash(id) {
    if (mapState && mapState.view === "map") return mapHash(mapState.day, mapState.hall, mapState.selId, null, id);
    return "#booths/b=" + id;
  }

  function openBoothModal(id, opener) {
    var b = boothById.get(id);
    if (!b) return;
    if (!boothModalOpen) lastBoothFocus = opener || document.activeElement;
    silentCloseCircleModal();
    currentBoothId = b.id;
    fillBoothModal(b);
    updateBoothModalNav();
    boothModal.hidden = false;
    boothModalOpen = true;
    document.body.style.overflow = "hidden";
    if (boothModalBody) boothModalBody.scrollTop = 0;
    try { boothModalPanel.focus({ preventScroll: true }); } catch (e) { try { boothModalPanel.focus(); } catch (e2) {} }
    syncHashReplace(boothModalHash(b.id));
  }

  function closeBoothModal() {
    if (!boothModalOpen) return;
    boothModalOpen = false;
    currentBoothId = null;
    boothModal.hidden = true;
    document.body.style.overflow = modalOpen ? "hidden" : "";
    var ch = "";
    if (mapState && mapState.view === "map") ch = mapHash(mapState.day, mapState.hall, mapState.selId, modalOpen ? currentId : null, null);
    else if (mapState && mapState.view === "booths") ch = "#booths";
    syncHashReplace(ch);
    if (lastBoothFocus && document.contains(lastBoothFocus)) {
      try { lastBoothFocus.focus({ preventScroll: true }); } catch (e) {}
    }
    lastBoothFocus = null;
  }

  function stepBoothModal(delta) {
    var pos = boothIdToPos.get(currentBoothId);
    if (pos == null) return;
    var np = pos + delta;
    if (np < 0 || np >= boothResults.length) return;
    openBoothModal(boothResults[np].id);
  }

  function stepModal(delta) {
    var pos = idToPos.get(currentId);
    if (pos == null) return;
    var np = pos + delta;
    if (np < 0 || np >= results.length) return;
    openModal(results[np].id);
  }

  // ---------- controls ----------
  function makeChip(label, count, pressed, onClick) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.setAttribute("aria-pressed", String(pressed));
    b.innerHTML = esc(label) + (count != null ? ' <span class="n">' + fmt(count) + "</span>" : "");
    b.addEventListener("click", onClick);
    return b;
  }

  function renderDayChips() {
    dayChips.innerHTML = "";
    var total = META.counts.circles;
    dayChips.appendChild(makeChip("すべて", total, state.day === 0, function () { state.day = 0; refreshAll(); }));
    for (var d = 1; d <= 3; d++) {
      (function (day) {
        dayChips.appendChild(makeChip(DAY_LABEL[day], META.counts.byDay[String(day)] || 0, state.day === day, function () { state.day = day; refreshAll(); }));
      })(d);
    }
  }

  function renderHallChips() {
    hallChips.innerHTML = "";
    hallChips.appendChild(makeChip("すべて", META.counts.circles, state.hall === "", function () { state.hall = ""; state.block = ""; refreshAll(); }));
    for (var i = 0; i < META.halls.length; i++) {
      (function (h) {
        hallChips.appendChild(makeChip(h + "ホール", hallCounts[h] || 0, state.hall === h, function () {
          if (state.hall === h) { state.hall = ""; } else { state.hall = h; }
          state.block = "";
          refreshAll();
        }));
      })(META.halls[i]);
    }
  }

  function rebuildBlockSelect() {
    var cur = state.block;
    blockSelect.innerHTML = "";
    var all = document.createElement("option");
    all.value = "";
    all.textContent = "すべて";
    blockSelect.appendChild(all);
    var halls = state.hall ? [state.hall] : META.halls;
    for (var i = 0; i < halls.length; i++) {
      var h = halls[i];
      var og = document.createElement("optgroup");
      og.label = h + "ホール";
      for (var j = 0; j < META.blocks.length; j++) {
        var bh = META.blocks[j][0], bb = META.blocks[j][1];
        if (bh !== h) continue;
        var o = document.createElement("option");
        o.value = bh + "|" + bb;
        o.textContent = bh + bb + "（" + fmt(blockCounts[bh + "|" + bb] || 0) + "）";
        og.appendChild(o);
      }
      blockSelect.appendChild(og);
    }
    if (cur && Array.prototype.some.call(blockSelect.options, function (o) { return o.value === cur; })) blockSelect.value = cur;
    else state.block = "";
  }

  function renderGenreSelect() {
    genreSelect.innerHTML = "";
    var all = document.createElement("option");
    all.value = "";
    all.textContent = "すべてのジャンル（" + fmt(META.counts.circles) + "）";
    genreSelect.appendChild(all);
    var order = META.genres || [];
    for (var g = 0; g < order.length; g++) {
      var o = document.createElement("option");
      o.value = order[g];
      o.textContent = order[g] + "（" + fmt((META.counts.byGenre && META.counts.byGenre[order[g]]) || 0) + "）";
      genreSelect.appendChild(o);
    }
    genreSelect.value = state.genre;
  }

  function refreshAll() {
    renderDayChips();
    renderHallChips();
    rebuildBlockSelect();
    renderGenreSelect();
    sortSelect.value = state.sort;
    var boxes = flagBoxes.querySelectorAll("input[data-flag]");
    for (var i = 0; i < boxes.length; i++) boxes[i].checked = !!state.flags[boxes[i].dataset.flag];
    applyFilters();
    updateResetButton();
  }

  // ---------- events ----------
  searchInput.addEventListener("input", function () {
    searchClear.hidden = !searchInput.value;
    clearTimeout(searchTimer);
    var v = searchInput.value;
    var inBooths = mapState.view === "booths";
    searchTimer = setTimeout(function () {
      if (inBooths) { boothState.q = v; applyBoothFilters(); }
      else { state.q = v; applyFilters(); }
    }, 140);
  });
  function clearSearchBox() {
    clearTimeout(searchTimer);
    searchInput.value = "";
    searchClear.hidden = true;
    if (mapState.view === "booths") { boothState.q = ""; applyBoothFilters(); }
    else { state.q = ""; applyFilters(); }
  }
  searchInput.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && searchInput.value) {
      e.stopPropagation();
      clearSearchBox();
    }
  });
  searchClear.addEventListener("click", function () {
    clearSearchBox();
    searchInput.focus();
  });

  favFilterBtn.addEventListener("click", function () {
    state.flags.fav = !state.flags.fav;
    favFilterBtn.setAttribute("aria-pressed", String(state.flags.fav));
    applyFilters();
    updateResetButton();
  });

  blockSelect.addEventListener("change", function () { state.block = blockSelect.value; applyFilters(); updateResetButton(); });
  genreSelect.addEventListener("change", function () { state.genre = genreSelect.value; applyFilters(); updateResetButton(); });
  sortSelect.addEventListener("change", function () { state.sort = sortSelect.value; applyFilters(); updateResetButton(); });

  flagBoxes.addEventListener("change", function (e) {
    var cb = e.target.closest("input[data-flag]");
    if (!cb) return;
    state.flags[cb.dataset.flag] = cb.checked;
    applyFilters();
    updateResetButton();
  });

  resetBtn.addEventListener("click", function () {
    state.q = ""; state.day = 0; state.hall = ""; state.block = ""; state.genre = ""; state.sort = "space";
    for (var k in state.flags) state.flags[k] = false;
    searchInput.value = "";
    searchClear.hidden = true;
    refreshAll();
  });

  loadMoreBtn.addEventListener("click", loadMore);

  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting && rendered < results.length && rendered > 0) loadMore();
      }
    }, { rootMargin: "900px 0px" });
    io.observe(sentinel);
  } else {
    window.addEventListener("scroll", function () {
      if (rendered < results.length && window.innerHeight + window.scrollY > document.body.offsetHeight - 1200) loadMore();
    });
  }

  grid.addEventListener("click", function (e) {
    var favBtn = e.target.closest(".card-fav");
    if (favBtn) {
      e.stopPropagation();
      toggleFav(Number(favBtn.dataset.fav));
      return;
    }
    var mapBtn = e.target.closest(".card-map");
    if (mapBtn) {
      e.stopPropagation();
      openMapForCircle(Number(mapBtn.dataset.map), { push: true });
      return;
    }
    var card = e.target.closest(".card");
    if (card) openModal(Number(card.dataset.id), card);
  });
  grid.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var card = e.target.closest(".card");
    if (card && e.target === card) {
      e.preventDefault();
      openModal(Number(card.dataset.id), card);
    }
  });
  grid.addEventListener("error", function (e) {
    var t = e.target;
    if (t && t.tagName === "IMG" && t.parentElement && t.parentElement.classList.contains("thumb")) {
      var wrap = t.parentElement;
      t.remove();
      if (!wrap.querySelector("img") && !wrap.querySelector(".noimg-msg")) {
        wrap.appendChild(el("span", "noimg-msg", "画像なし"));
      }
    }
  }, true);

  // booth list controls / events
  if (boothSort) boothSort.addEventListener("change", function () { boothState.sort = boothSort.value; applyBoothFilters(); });
  if (boothMapBtn) boothMapBtn.addEventListener("click", function () { openMapForBooths({ push: true }); });
  if (boothGrid) {
    boothGrid.addEventListener("click", function (e) {
      var mapBtn = e.target.closest(".booth-map-btn");
      if (mapBtn) { e.stopPropagation(); openMapForBooths({ boothId: Number(mapBtn.dataset.boothMap), push: true }); return; }
      var card = e.target.closest(".booth-card");
      if (card) openBoothModal(Number(card.dataset.boothId), card);
    });
    boothGrid.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") return;
      var card = e.target.closest(".booth-card");
      if (card && e.target === card) { e.preventDefault(); openBoothModal(Number(card.dataset.boothId), card); }
    });
    boothGrid.addEventListener("error", function (e) {
      var t = e.target;
      if (t && t.tagName === "IMG" && t.parentElement && t.parentElement.classList.contains("booth-thumb")) {
        var wrap2 = t.parentElement;
        t.remove();
        if (!wrap2.querySelector("img") && !wrap2.querySelector(".noimg-msg")) wrap2.appendChild(el("span", "noimg-msg", "画像なし"));
      }
    }, true);
  }
  if (boothModal) {
    boothModal.addEventListener("click", function (e) { if (e.target.closest("[data-bclose]")) closeBoothModal(); });
    bmPrev.addEventListener("click", function () { stepBoothModal(-1); });
    bmNext.addEventListener("click", function () { stepBoothModal(1); });
    bmMap.addEventListener("click", function () { if (currentBoothId != null) openMapForBooths({ boothId: currentBoothId, fromModal: true }); });
  }

  modal.addEventListener("click", function (e) {
    if (e.target.closest("[data-close]")) closeModal();
  });
  mPrev.addEventListener("click", function () { stepModal(-1); });
  mNext.addEventListener("click", function () { stepModal(1); });
  mFav.addEventListener("click", function () { if (currentId != null) toggleFav(currentId); });
  if (mMapBtn) mMapBtn.addEventListener("click", function () {
    if (currentId == null) return;
    openMapForCircle(currentId, { fromModal: true });
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && modalOpen) { e.preventDefault(); closeModal(); return; }
    if (modalOpen) {
      if (!e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === "ArrowLeft") { e.preventDefault(); stepModal(-1); }
        else if (e.key === "ArrowRight") { e.preventDefault(); stepModal(1); }
      }
      return;
    }
    if (e.key === "Escape" && boothModalOpen) { e.preventDefault(); closeBoothModal(); return; }
    if (boothModalOpen) {
      if (!e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === "ArrowLeft") { e.preventDefault(); stepBoothModal(-1); }
        else if (e.key === "ArrowRight") { e.preventDefault(); stepBoothModal(1); }
      }
      return;
    }
    var tag = document.activeElement && document.activeElement.tagName;
    var typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    if (mapState.view === "map") {
      if (e.key === "Escape" && !typing) {
        if (mapState.selId != null) { e.preventDefault(); mapSelect(null); return; }
      }
      if (!typing && !e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === "ArrowLeft") { e.preventDefault(); mapPanPx(90, 0); return; }
        if (e.key === "ArrowRight") { e.preventDefault(); mapPanPx(-90, 0); return; }
        if (e.key === "ArrowUp") { e.preventDefault(); mapPanPx(0, 90); return; }
        if (e.key === "ArrowDown") { e.preventDefault(); mapPanPx(0, -90); return; }
        if (e.key === "+" || e.key === "=") { e.preventDefault(); mapZoomCenter(1.35); return; }
        if (e.key === "-" || e.key === "_") { e.preventDefault(); mapZoomCenter(1 / 1.35); return; }
        if (e.key === "0") { e.preventDefault(); mapFit(); mapUpdateHint(); return; }
      }
    }
    if (e.key === "/" && !typing) {
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
  });

  // ---------- theme ----------
  function applyTheme(t) {
    if (t !== "light" && t !== "dark") t = "auto";
    root.setAttribute("data-theme", t);
    themeBtn.textContent = t === "dark" ? "☀" : t === "light" ? "☾" : "◐";
    themeBtn.title = "テーマ: " + (t === "dark" ? "ダーク" : t === "light" ? "ライト" : "自動（OS 設定に追従）") + "（クリックで切替）";
    try { localStorage.setItem(THEME_KEY, t); } catch (e) {}
    if (typeof mapOnThemeChanged === "function") mapOnThemeChanged();
  }
  var themeInit = "auto";
  try { themeInit = localStorage.getItem(THEME_KEY) || "auto"; } catch (e) {}
  applyTheme(themeInit);
  themeBtn.addEventListener("click", function () {
    var cur = root.getAttribute("data-theme") || "auto";
    var next = cur === "auto" ? "light" : cur === "light" ? "dark" : "auto";
    applyTheme(next);
  });

  // ---------- header / footer ----------
  var countImages = META.counts.images;
  var statsText = "全 " + fmt(META.counts.circles) + " サークル" + (BOOTHS.length ? " ・ 企業ブース " + fmt(BOOTHS.length) + " 社" : "") + " ・ 画像 " + (IMG_MANIFEST ? fmt(IMG_MANIFEST.total) + " / " : "") + fmt(countImages) + " 点";
  var brandStats = $("brandStats");
  if (brandStats) brandStats.textContent = statsText;
  var footerNote = $("footerNote");
  if (footerNote) {
    var genDate = "";
    try { genDate = new Date(META.generatedAt).toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric" }); } catch (e) {}
    footerNote.textContent = "コミックマーケット109（2026-12-29 〜 2026-12-31）のサークル情報 " + fmt(META.counts.circles) + " 件・画像 " + fmt(countImages) + " 点をオフライン閲覧用に保存した非公式ビューアです。" + (genDate ? "（データ作成: " + genDate + "）" : "");
  }

  // ==========================================================================
  // Map view
  // ==========================================================================
  var Z_OV_TO_DT = 1.5;     // overview -> detail switch zoom
  var Z_DT_TO_OV = 0.383;   // detail -> overview switch zoom
  var FOCUS_Z = 4.2;        // zoom used when jumping to a circle (detail cell = 42 x 56 px)
  var MAP_HALL_ORDER = ["e123", "e7", "w12", "s12"];
  var MAP_HALL_AREA_FIRST = { "東": "e123", "西": "w12", "南": "s12" };
  var MAP_VENUE_HALL = "all"; // pseudo hall id: whole-venue overview map
  // Venue overview layout aligned with the official C109 "Information Map"
  // (1F floor plan): East block on the left (E123, with active E7 and unused
  // E8 to its lower left and E4-E6 closed for construction below), West 12 on
  // the right, and South 12 rotated vertically above West 2 (南2 on top, 南1
  // below; rot: 90 turns the landscape s12 slot layout 90° counter-clockwise).
  // E7 keeps its rectangular card and rotates only its inner slot preview
  // 180°. A muted 2F inset, entry labels and waiting-line labels mirror the
  // official guide. Coordinates are in "venue units" (20 px at zoom 1).
  var VENUE_BOUNDS = [0.6, 1.0, 49.0, 27.6];
  var VENUE_FLOORS = {
    "1f": {
      label: "1F",
      bounds: VENUE_BOUNDS,
      context: [
        { type: "panel", rect: [39.8, 1.6, 7.4, 19.6], t: "2F", note: "C109 では未使用" },
        { type: "inset", rect: [42.5, 3.5, 3.9, 4.2], label: "南2" },
        { type: "inset", rect: [42.5, 7.9, 3.9, 4.0], label: "南1" },
        { type: "inset", rect: [40.9, 12.4, 5.5, 7.6], label: "西2" },
        { type: "link", pts: [[23.2, 17.6], [28.0, 18.9]], width: 0.9 },
        { type: "area", rect: [27.8, 17.4, 5.9, 2.3], t: "西・南エントランス" },
        { type: "pill", t: "東エントランス", x: 0.9, y: 25.5 },
        { type: "text", t: "東待機列", x: 0.9, y: 14.7, size: 0.44 },
        { type: "text", t: "（早朝）", x: 0.9, y: 15.55, size: 0.38 },
        { type: "text", t: "東待機列", x: 0.9, y: 18.6, size: 0.44 },
        { type: "text", t: "（AM）", x: 0.9, y: 19.45, size: 0.38 }
      ],
      blocks: [
        { id: "e123", rect: [11.1, 13.5, 12.1, 5.3], area: "東",
          sub: [{ t: "東3", fx: 1 / 6 }, { t: "東2", fx: 3 / 6 }, { t: "東1", fx: 5 / 6 }] },
        // E7 keeps a plain rectangle outline; only its inner slot preview is
        // rotated 180° (see mapVenueRotRect) to match the official map's E7
        // orientation. E8 stays a plain dashed rectangle.
        { id: "e7", rect: [4.1, 20.2, 3.5, 5.0], area: "東", rot: 180 },
        { label: "東8", rect: [6.3, 15.3, 3.2, 4.1], inactive: true },
        { label: "東6", rect: [8.8, 20.3, 4.45, 4.8], inactive: true, note: "工事中" },
        { label: "東5", rect: [13.35, 20.3, 4.45, 4.8], inactive: true, note: "工事中" },
        { label: "東4", rect: [17.9, 20.3, 4.45, 4.8], inactive: true, note: "工事中" },
        { id: "w12", rect: [29.2, 9.7, 9.4, 7.0], area: "西",
          sub: [{ t: "西1", fx: 0.27 }, { t: "西2", fx: 0.73 }] },
        { id: "s12", rect: [34.7, 2.7, 3.7, 6.0], area: "南", rot: 90,
          sub: [{ t: "南2", fx: 0.5, fy: 0.2 }, { t: "南1", fx: 0.5, fy: 0.8 }] }
      ],
      floorLabels: [
        { t: "東1F", x: 4.0, y: 11.9 },
        { t: "西1F", x: 29.2, y: 8.45 },
        { t: "南1F", x: 34.7, y: 1.5 }
      ]
    },
    "2f": {
      label: "2F",
      bounds: VENUE_BOUNDS,
      blocks: [
        { label: "南2", rect: [37.4, 4.0, 6.4, 4.2], inactive: true, note: "未使用" },
        { label: "南1", rect: [37.4, 8.6, 6.4, 4.2], inactive: true, note: "未使用" },
        { label: "西2", rect: [36.4, 13.4, 7.4, 6.2], inactive: true, note: "未使用" }
      ],
      floorLabels: [
        { t: "2F", x: 36.4, y: 3.0 }
      ]
    },
    "4f": {
      label: "4F",
      bounds: VENUE_BOUNDS,
      blocks: [
        { id: "c1", booth: true, area: "企業", label: "南4", name: "南3・4", sec: "south", count: boothSection("south").count || 60, rect: [34.7, 2.7, 3.7, 2.8] },
        { id: "c1", booth: true, area: "企業", label: "南3", name: "南3・4", sec: "south", count: boothSection("south").count || 60, rect: [34.7, 5.7, 3.7, 3.0] },
        { id: "c1", booth: true, area: "企業", label: "西4", name: "西3・4", sec: "west", count: boothSection("west").count || 67, rect: [29.2, 9.7, 9.4, 3.35] },
        { id: "c1", booth: true, area: "企業", label: "西3", name: "西3・4", sec: "west", count: boothSection("west").count || 67, rect: [29.2, 13.5, 4.5, 3.2] }
      ],
      floorLabels: [
        { t: "西4F", x: 29.2, y: 8.45 },
        { t: "南4F", x: 34.7, y: 1.5 }
      ]
    }
  };

  var mapState = {
    ready: false, view: "list", lastDay: 1, lastHall: "e123",
    day: 1, hall: "e123", floor: "1f", mode: "overview", tx: 0, ty: 0, z: 0.5,
    selId: null, hover: null, focusGenre: "", showColor: true, emphasis: true,
    w: 0, h: 0, dpr: 1, raf: 0, popupW: 0, popupH: 0, legendBuilt: false,
    hoverKey: "", tipKey: "", minimapBase: null, miniW: 0, miniH: 0
  };
  var mapHalls = null;
  var mapOcc = [null, null, null, null];
  var mapCounts = [null, null, null, null];
  var mapFeat = null;

  function mapNormBlock(b) {
    b = String(b);
    try { if (b.normalize) b = b.normalize("NFKC"); } catch (e) {}
    return b.toLowerCase();
  }
  function mapPad2(n) { n = String(n); return n.length < 2 ? "0" + n : n; }

  // Same rule as scripts/build_map.py::slot_offsets (classic HallTiledMap).
  function mapSlotOffsets(dirbase, direction, first, cut) {
    var r = 0, h = 0;
    if (first) {
      if (direction === 4) r = 1;
      if (direction === 3) h = 1;
    } else {
      if (direction === 2) r = 1;
      if (direction === 1) h = 1;
    }
    if (cut) {
      if (dirbase === "右" || dirbase === "左下") h += 1;
      else if (dirbase === "下" || dirbase === "左→") r += 1;
      else if (dirbase === "右→") { h += 1; r += 1; }
      else if (dirbase === "右←") { h += 1; r -= 1; }
      else if (dirbase === "左←") r -= 1;
      else if (dirbase === "上↑") { h -= 1; r += 1; }
      else if (dirbase === "下↑") h -= 1;
    } else {
      if (/←$/.test(dirbase)) r -= 1;
      else if (/→$/.test(dirbase)) r += 1;
      else if (/↑$/.test(dirbase)) h -= 1;
    }
    return [r, h];
  }

  function mapBuildHall(hid, raw) {
    var slots = raw.slots, n = slots.length;
    var keyToPos = new Map();
    var geoms = new Array(n);
    var minOBx = 1e9, minOBy = 1e9, maxOBx = -1e9, maxOBy = -1e9;
    var minDx = 1e9, minDy = 1e9, maxDx = -1e9, maxDy = -1e9;
    var blockBounds = Object.create(null);
    var blockList = [];
    var i, s, g;
    for (i = 0; i < n; i++) {
      s = slots[i];
      var a0 = mapSlotOffsets(s.base, s.dir, true, false);
      var b0 = mapSlotOffsets(s.base, s.dir, false, false);
      var obx = s.x * 2 + Math.min(a0[0], b0[0]), oby = s.y * 2 + Math.min(a0[1], b0[1]);
      var a1 = mapSlotOffsets(s.base, s.dir, true, true);
      var b1 = mapSlotOffsets(s.base, s.dir, false, true);
      var dax = s.x * 2 + a1[0], day = s.y * 2 + a1[1];
      var dbx = s.x * 2 + b1[0], dby = s.y * 2 + b1[1];
      g = {
        space: s.space, block: s.block, num: s.num,
        // overview: 20x20 box at double-cell (obx, oby); halves are 10x10 px quadrants
        obx: obx, oby: oby,
        ovBox: [obx * 10, oby * 10, 20, 20],
        ovA: [(obx + (s.x * 2 + a0[0] - obx)) * 10, (oby + (s.y * 2 + a0[1] - oby)) * 10, 10, 10],
        ovB: [(obx + (s.x * 2 + b0[0] - obx)) * 10, (oby + (s.y * 2 + b0[1] - oby)) * 10, 10, 10],
        // detail: 30x40 px cell per half
        dtDax: dax, dtDay: day, dtDbx: dbx, dtDby: dby,
        dtA: [dax * 30, day * 40, 30, 40],
        dtB: [dbx * 30, dby * 40, 30, 40],
        keyA: mapNormBlock(s.block) + mapPad2(s.num) + "a",
        keyB: mapNormBlock(s.block) + mapPad2(s.num) + "b"
      };
      geoms[i] = g;
      keyToPos.set(g.keyA, i * 2);
      keyToPos.set(g.keyB, i * 2 + 1);
      if (obx < minOBx) minOBx = obx;
      if (oby < minOBy) minOBy = oby;
      if (obx + 2 > maxOBx) maxOBx = obx + 2;
      if (oby + 2 > maxOBy) maxOBy = oby + 2;
      if (dax < minDx) minDx = dax;
      if (dbx < minDx) minDx = dbx;
      if (day < minDy) minDy = day;
      if (dby < minDy) minDy = dby;
      if (dax + 1 > maxDx) maxDx = dax + 1;
      if (dbx + 1 > maxDx) maxDx = dbx + 1;
      if (day + 1 > maxDy) maxDy = day + 1;
      if (dby + 1 > maxDy) maxDy = dby + 1;
      var bb = blockBounds[s.block];
      var tx0 = obx / 2, ty0 = oby / 2;
      if (!bb) { blockBounds[s.block] = [tx0, ty0, tx0 + 1, ty0 + 1]; blockList.push(s.block); }
      else {
        if (tx0 < bb[0]) bb[0] = tx0;
        if (ty0 < bb[1]) bb[1] = ty0;
        if (tx0 + 1 > bb[2]) bb[2] = tx0 + 1;
        if (ty0 + 1 > bb[3]) bb[3] = ty0 + 1;
      }
    }
    // hit grids: value = slotIdx*2 + half + 1 (0 = nothing)
    var ovW = maxOBx - minOBx, ovH = maxOBy - minOBy;
    var ovGrid = new Int32Array(ovW * ovH);
    var dtW = maxDx - minDx, dtH = maxDy - minDy;
    var dtGrid = new Int32Array(dtW * dtH);
    for (i = 0; i < n; i++) {
      g = geoms[i];
      // overview: the whole 20x20 box is clickable. Halves are stacked top/bottom
      // (vertical blocks) or left/right (horizontal blocks); the other half of
      // the box mirrors its neighbour along the split axis.
      var ovVert = g.ovA[1] !== g.ovB[1];
      var ovFirst = ovVert ? (g.ovA[1] === g.oby * 10 ? 0 : 1) : (g.ovA[0] === g.obx * 10 ? 0 : 1);
      for (var qy = 0; qy < 2; qy++) {
        for (var qx = 0; qx < 2; qx++) {
          var qcx = g.obx + qx - minOBx, qcy = g.oby + qy - minOBy;
          if (qcx < 0 || qcy < 0 || qcx >= ovW || qcy >= ovH) continue;
          var qh = ovVert ? (qy === 0 ? ovFirst : 1 - ovFirst) : (qx === 0 ? ovFirst : 1 - ovFirst);
          ovGrid[qcy * ovW + qcx] = i * 2 + qh + 1;
        }
      }
      // detail cells (30x40px)
      var adx = g.dtDax - minDx, ady = g.dtDay - minDy;
      var bdx = g.dtDbx - minDx, bdy = g.dtDby - minDy;
      if (adx >= 0 && ady >= 0 && adx < dtW && ady < dtH) dtGrid[ady * dtW + adx] = i * 2 + 1;
      if (bdx >= 0 && bdy >= 0 && bdx < dtW && bdy < dtH) dtGrid[bdy * dtW + bdx] = i * 2 + 2;
    }
    return {
      id: hid, name: raw.name, area: raw.area, cols: raw.cols, rows: raw.rows,
      slots: geoms, n: n, keyToPos: keyToPos,
      labels: raw.labels || [], blockLabels: raw.blockLabels || [],
      blockList: blockList, blockBounds: blockBounds,
      ovGrid: ovGrid, ovGW: ovW, ovGH: ovH, ovMinX: minOBx, ovMinY: minOBy,
      dtGrid: dtGrid, dtGW: dtW, dtGH: dtH, dtMinX: minDx, dtMinY: minDy,
      // hall bounds in table units [x0, y0, x1, y1] (overview and detail)
      ovBounds: [minOBx / 2, minOBy / 2, maxOBx / 2, maxOBy / 2],
      dtBounds: [minDx / 2, minDy / 2, maxDx / 2, maxDy / 2],
      zFit: 0.5
    };
  }

  // c1: 4F corporate booth hall.  Booth rects are in cells of the 60 x 112
  // classic sheet; 1 table unit = 2 x 2 cells (same grid step as circle halls)
  // and both axes use 20 * z px per table unit, so cells stay square.
  function mapBuildBoothHall() {
    var hm = B_META.hall;
    var cols = hm.cols, rows = hm.rows;
    var grid = new Int16Array(cols * rows);
    for (var i = 0; i < BOOTHS.length; i++) {
      var b = BOOTHS[i];
      for (var gy = b.y; gy < b.y + b.h; gy++) {
        for (var gx = b.x; gx < b.x + b.w; gx++) {
          if (gx >= 0 && gy >= 0 && gx < cols && gy < rows) grid[gy * cols + gx] = i + 1;
        }
      }
    }
    return {
      id: BOOTH_HALL_ID, name: hm.name || "企業", area: hm.area || "企業", displayName: hm.displayName || "企業ブース",
      isBooths: true, floor: hm.floor || "4f",
      cols: cols, rows: rows,
      sections: hm.sections || [], labels: hm.labels || [],
      grid: grid,
      ovBounds: [0, 0, cols / 2, rows / 2],
      dtBounds: [0, 0, cols / 2, rows / 2],
      zFit: 0.5
    };
  }

  function mapEnsure() {
    if (mapState.ready || !MAP_LAYOUT || !MAP_LAYOUT.halls) return mapState.ready;
    var i, j, hid;
    mapHalls = {};
    var blockHall = new Map();
    for (i = 0; i < MAP_HALL_ORDER.length; i++) {
      hid = MAP_HALL_ORDER[i];
      var raw = MAP_LAYOUT.halls[hid];
      if (!raw) continue;
      var h = mapBuildHall(hid, raw);
      mapHalls[hid] = h;
      for (j = 0; j < h.slots.length; j++) {
        var nb = mapNormBlock(h.slots[j].block);
        var bk = raw.area + "|" + nb;
        if (!blockHall.has(bk)) blockHall.set(bk, hid);
      }
    }
    if (BOOTHS.length && B_META && B_META.hall) mapHalls[BOOTH_HALL_ID] = mapBuildBoothHall();
    var occ = [null, new Array(4), new Array(4), new Array(4)];
    for (var d = 1; d <= 3; d++) {
      for (i = 0; i < MAP_HALL_ORDER.length; i++) {
        hid = MAP_HALL_ORDER[i];
        if (mapHalls[hid]) occ[d][i] = new Int32Array(mapHalls[hid].n * 2).fill(-1);
      }
    }
    mapOcc = occ;
    var counts = [null, Object.create(null), Object.create(null), Object.create(null)];
    mapFeat = new Array(CIRCLES.length);
    for (i = 0; i < CIRCLES.length; i++) {
      var c = CIRCLES[i];
      c._i = i;
      var nb2 = mapNormBlock(c.block);
      var hallId = blockHall.get(c.hall + "|" + nb2);
      var feat = { hall: hallId || "", day: c.day.num, pos: [] };
      if (hallId) {
        var hall = mapHalls[hallId];
        var keys = [nb2 + String(c.space).toLowerCase()];
        var txt = String(c.spaceText || "").replace(/^[火水木]曜日\s*/, "");
        if (c.is2sp && /ab$/.test(txt)) {
          var sp = String(c.space).toLowerCase();
          keys.push(nb2 + sp.slice(0, -1) + (sp.slice(-1) === "a" ? "b" : "a"));
        }
        var dayOcc = occ[c.day.num][MAP_HALL_ORDER.indexOf(hallId)];
        for (j = 0; j < keys.length; j++) {
          var pos = hall.keyToPos.get(keys[j]);
          if (pos == null) continue;
          if (dayOcc[pos] === -1) dayOcc[pos] = i;
          feat.pos.push(pos);
        }
      }
      mapFeat[i] = feat;
      if (feat.hall && counts[feat.day]) counts[feat.day][feat.hall] = (counts[feat.day][feat.hall] || 0) + 1;
    }
    mapCounts = counts;
    mapState.ready = true;
    mapUpdateHallTabs();
    mapBuildLegend();
    return true;
  }

  // ---------- genre colours ----------
  var GENRE_STYLES = null;
  function mapGenreData() {
    if (GENRE_STYLES) return GENRE_STYLES;
    var order = META.genres || [], map = Object.create(null);
    for (var i = 0; i < order.length; i++) {
      map[order[i]] = { h: (i * 137.508 + 8) % 360, s: 58 + (i % 3) * 7, l: 48 + (i % 2) * 9 };
    }
    GENRE_STYLES = { map: map, order: order };
    return GENRE_STYLES;
  }
  function mapGenreHsl(g) {
    var st = mapGenreData().map[g] || { h: 210, s: 12, l: 50 };
    return st;
  }
  function genreColor(g) {
    var st = mapGenreHsl(g);
    return "hsl(" + st.h.toFixed(1) + "," + st.s + "%," + st.l + "%)";
  }
  function genreOvFill(g) {
    var st = mapGenreHsl(g);
    return mapIsDark()
      ? "hsl(" + st.h.toFixed(1) + "," + Math.round(st.s * 0.62) + "%,32%)"
      : "hsl(" + st.h.toFixed(1) + "," + Math.round(st.s * 0.82) + "%,78%)";
  }
  function genreTint(g) {
    var st = mapGenreHsl(g);
    return mapIsDark()
      ? "hsl(" + st.h.toFixed(1) + "," + Math.round(st.s * 0.45) + "%,28%)"
      : "hsl(" + st.h.toFixed(1) + "," + Math.round(st.s * 0.7) + "%,86%)";
  }

  function mapIsDark() {
    var t = root.getAttribute("data-theme") || "auto";
    if (t === "dark") return true;
    if (t === "light") return false;
    return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  }
  var PALETTE_LIGHT = {
    bg: "#f1eee8", ground: "#fbfaf7", hallLine: "#dcd5c8",
    boxFill: "#ffffff", boxStroke: "#38404e", boxText: "#1b2130",
    label: "#168a58", labelHalo: "rgba(255,255,255,.82)", pillar: "#8b8f98",
    dtEmpty: "#f4f1ea", dtEmptyStroke: "#ded8cb", dtText: "#7b8290",
    dtChipBg: "rgba(17,24,39,.84)", dtChipFg: "#ffffff",
    dtNameBg: "rgba(255,255,255,.92)", dtNameFg: "#111827",
    sel: "#c9402a", selGlow: "rgba(201,64,42,.35)", hover: "#2563eb",
    minimapBg: "#f3f0ea", minimapBox: "#c7bfb0", minimapView: "#c9402a",
    placeholderText: "#1f2937"
  };
  var PALETTE_DARK = {
    bg: "#10151d", ground: "#181e28", hallLine: "#2b3442",
    boxFill: "#222b38", boxStroke: "#8f9bb0", boxText: "#eef2f8",
    label: "#3ddc97", labelHalo: "rgba(10,14,20,.7)", pillar: "#6c7788",
    dtEmpty: "#1c232e", dtEmptyStroke: "#2b3443", dtText: "#8b96a8",
    dtChipBg: "rgba(8,12,18,.82)", dtChipFg: "#f8fafc",
    dtNameBg: "rgba(14,19,27,.92)", dtNameFg: "#f1f5f9",
    sel: "#ff6b52", selGlow: "rgba(255,107,82,.35)", hover: "#7fb0f0",
    minimapBg: "#171d27", minimapBox: "#3b4759", minimapView: "#ff6b52",
    placeholderText: "#e5eaf2"
  };
  function mapPalette() { return mapIsDark() ? PALETTE_DARK : PALETTE_LIGHT; }

  // ---------- circle-cut thumbnail cache ----------
  var CUT_W = 90, CUT_H = 120, CUT_CAP = 1000, CUT_PAR = 24;
  var cutCache = new Map();       // key -> { ok:true, cv:canvas } | { ok:false }
  var cutQueue = [], cutQueued = new Set(), cutPending = 0, cutTries = new Map();

  function mapPickCut(c, prefHalf) {
    var kinds = [c.images.web || [], c.images.paper || []];
    for (var k = 0; k < 2; k++) {
      var list = kinds[k], any = null;
      for (var i = 0; i < list.length; i++) {
        var im = list[i];
        if (!hasImg(im)) continue;
        if (prefHalf && im.half === prefHalf) return im;
        if (!any) any = im;
      }
      if (any) return any;
    }
    return null;
  }

  function mapQueueCut(im) {
    if (!im || cutCache.has(im.key) || cutQueued.has(im.key)) return;
    cutQueued.add(im.key);
    cutQueue.push(im);
    mapPumpCuts();
  }
  function mapPumpCuts() {
    while (cutPending < CUT_PAR && cutQueue.length) {
      (function (im) {
        cutPending++;
        var img = new Image();
        img.decoding = "async";
        img.onload = function () {
          cutTries.delete(im.key);
          var cv = document.createElement("canvas");
          cv.width = CUT_W; cv.height = CUT_H;
          var cx = cv.getContext("2d");
          var iw = img.naturalWidth || 180, ih = img.naturalHeight || 256;
          var sc = Math.max(CUT_W / iw, CUT_H / ih);
          var sw = CUT_W / sc, sh = CUT_H / sc;
          cx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, CUT_W, CUT_H);
          cutCache.set(im.key, { ok: true, cv: cv });
          mapTrimCuts();
          cutDone(im.key);
        };
        img.onerror = function () {
          // transient I/O errors (slow drives, preview proxies) get a couple of retries
          var tries = cutTries.get(im.key) || 0;
          cutQueued.delete(im.key);
          cutPending = Math.max(0, cutPending - 1);
          if (tries < 2) {
            cutTries.set(im.key, tries + 1);
            window.setTimeout(function () {
              if (cutCache.has(im.key) || cutQueued.has(im.key)) return;
              cutQueued.add(im.key);
              cutQueue.push(im);
              mapPumpCuts();
            }, 160 * (tries + 1));
          } else {
            cutTries.delete(im.key);
            cutCache.set(im.key, { ok: false });
            if (mapState.view === "map" && mapState.mode === "detail") mapInvalidate();
          }
          mapPumpCuts();
        };
        img.src = "data/" + im.file;
      })(cutQueue.shift());
    }
  }
  function cutDone(key) {
    cutQueued.delete(key);
    cutPending--;
    if (mapState.view === "map" && mapState.mode === "detail") mapInvalidate();
    mapPumpCuts();
  }
  function mapTrimCuts() {
    if (cutCache.size <= CUT_CAP) return;
    var it = cutCache.keys();
    while (cutCache.size > CUT_CAP) {
      var k = it.next().value;
      if (!cutQueued.has(k)) cutCache.delete(k);
    }
  }
  function mapGetCut(im) {
    var e = cutCache.get(im.key);
    if (e) {
      // refresh LRU position
      cutCache.delete(im.key);
      cutCache.set(im.key, e);
      return e;
    }
    mapQueueCut(im);
    return null;
  }

  // ---------- booth cut thumbnail cache (1000x750 PNG -> 200x150 canvas once) ----------
  var BOOTH_THUMB_W = 200, BOOTH_THUMB_H = 150, BOOTH_PAR = 6;
  var boothThumbCache = new Map();
  var boothThumbQueue = [], boothThumbQueued = new Set(), boothThumbPending = 0;

  function boothQueueThumb(b) {
    if (boothThumbCache.has(b.id) || boothThumbQueued.has(b.id)) return;
    boothThumbQueued.add(b.id);
    boothThumbQueue.push(b);
    boothPumpThumbs();
  }
  function boothPumpThumbs() {
    while (boothThumbPending < BOOTH_PAR && boothThumbQueue.length) {
      (function (b) {
        boothThumbPending++;
        var img = new Image();
        img.decoding = "async";
        img.onload = function () {
          var cv = document.createElement("canvas");
          cv.width = BOOTH_THUMB_W; cv.height = BOOTH_THUMB_H;
          var cx = cv.getContext("2d");
          try { cx.drawImage(img, 0, 0, BOOTH_THUMB_W, BOOTH_THUMB_H); } catch (e) {}
          boothThumbCache.set(b.id, { ok: true, cv: cv });
          boothThumbDone(b.id);
        };
        img.onerror = function () {
          boothThumbCache.set(b.id, { ok: false });
          boothThumbDone(b.id);
        };
        img.src = "data/" + b.image;
      })(boothThumbQueue.shift());
    }
  }
  function boothThumbDone(key) {
    boothThumbQueued.delete(key);
    boothThumbPending--;
    if (mapState.view === "map" && mapIsBoothHall() && mapState.mode === "detail") mapInvalidate();
    boothPumpThumbs();
  }
  function mapGetBoothThumb(b) {
    var e = boothThumbCache.get(b.id);
    if (e) return e;
    if (b.image) boothQueueThumb(b);
    return null;
  }

  // ---------- camera / geometry helpers ----------
  function mapHall() { return mapHalls ? mapHalls[mapState.hall] : null; }
  function mapIsVenue() { return mapState.hall === MAP_VENUE_HALL; }
  function mapIsBoothHall() { return mapState.hall === BOOTH_HALL_ID; }
  // booth rect [x, y, w, h] in cells -> table units
  function mapBoothTableRect(b) { return [b.x / 2, b.y / 2, b.w / 2, b.h / 2]; }
  function mapFloor() { return VENUE_FLOORS[mapState.floor] || VENUE_FLOORS["1f"]; }
  function mapClamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function mapZLimits(mode) {
    if (mapIsVenue()) {
      var vf = mapFloor().zFit || 1;
      return { min: Math.min(vf * 0.6, Z_DT_TO_OV), max: 9.6 };
    }
    var hall = mapHall();
    var zf = hall ? hall.zFit : 0.5;
    return {
      min: mode === "detail" ? Math.min(zf * 0.6, Z_DT_TO_OV - 0.01) : Math.min(zf * 0.6, Z_DT_TO_OV),
      max: 9.6
    };
  }
  // screen px per table unit (or venue unit in the whole-venue overview)
  function mapPxPerTable() {
    var px = 20 * mapState.z;
    if (mapIsBoothHall()) return [px, px];
    return [px, (!mapIsVenue() && mapState.mode !== "overview") ? px * 4 / 3 : px];
  }
  function mapTableToScreen(tx, ty) {
    var p = mapPxPerTable();
    return [mapState.w / 2 + (tx - mapState.tx) * p[0], mapState.h / 2 + (ty - mapState.ty) * p[1]];
  }
  function mapScreenToTable(px, py) {
    var p = mapPxPerTable();
    return [mapState.tx + (px - mapState.w / 2) / p[0], mapState.ty + (py - mapState.h / 2) / p[1]];
  }
  function mapClampCamera() {
    var b;
    if (mapIsVenue()) {
      b = mapFloor().bounds;
    } else {
      var hall = mapHall();
      if (!hall) return;
      b = mapState.mode === "overview" ? hall.ovBounds : hall.dtBounds;
    }
    var lim = mapZLimits(mapState.mode);
    mapState.z = mapClamp(mapState.z, lim.min, lim.max);
    // The camera centre may reach the bbox edges, so focusing a corner circle
    // always centres its cell (and the popup stays clear of overlays).
    mapState.tx = mapClamp(mapState.tx, b[0], b[2]);
    mapState.ty = mapClamp(mapState.ty, b[1], b[3]);
  }
  function mapComputeFit() {
    var W = Math.max(50, mapState.w), H = Math.max(50, mapState.h);
    if (mapIsVenue()) {
      var floor = mapFloor();
      var vb = floor.bounds;
      var vbw = Math.max(1, vb[2] - vb[0]), vbh = Math.max(1, vb[3] - vb[1]);
      floor.zFit = Math.max(0.12, Math.min((W * 0.95) / (vbw * 20), (H * 0.88) / (vbh * 20)));
      return;
    }
    var hall = mapHall();
    if (!hall) return;
    var b = hall.ovBounds;
    var bw = Math.max(1, b[2] - b[0]), bh = Math.max(1, b[3] - b[1]);
    hall.zFit = Math.min((W * 0.93) / (bw * 20), (H * 0.88) / (bh * 20));
    hall.zFit = Math.max(0.12, hall.zFit);
  }
  function mapFit() {
    mapComputeFit();
    if (mapIsVenue()) {
      var floor = mapFloor(), vb = floor.bounds;
      mapState.mode = "venue";
      mapState.z = floor.zFit;
      mapState.tx = (vb[0] + vb[2]) / 2;
      mapState.ty = (vb[1] + vb[3]) / 2;
    } else {
      var hall = mapHall();
      if (!hall) return;
      var b = hall.ovBounds;
      mapState.mode = "overview";
      mapState.z = hall.zFit;
      mapState.tx = (b[0] + b[2]) / 2;
      mapState.ty = (b[1] + b[3]) / 2;
    }
    mapState.isFit = true;
    mapState.camReady = true;
    mapState.hover = null;
    mapState.hoverKey = "";
    mapHideTooltip();
    mapClampCamera();
    mapInvalidate();
  }
  function mapSetZoom(nz, px, py) {
    if (mapIsVenue()) {
      var TV = mapScreenToTable(px, py);
      var limV = mapZLimits("venue");
      nz = mapClamp(nz, limV.min, limV.max);
      mapState.mode = "venue";
      mapState.z = nz;
      var pV = mapPxPerTable();
      mapState.tx = TV[0] - (px - mapState.w / 2) / pV[0];
      mapState.ty = TV[1] - (py - mapState.h / 2) / pV[1];
      mapState.isFit = false;
      mapClampCamera();
      mapState.hover = null; mapState.hoverKey = "";
      mapHideTooltip();
      mapInvalidate();
      return;
    }
    var hall = mapHall();
    if (!hall) return;
    var T = mapScreenToTable(px, py);
    var mode = mapState.mode;
    if (mode === "overview" && nz >= Z_OV_TO_DT) mode = "detail";
    else if (mode === "detail" && nz <= Z_DT_TO_OV) mode = "overview";
    var lim = mapZLimits(mode);
    nz = mapClamp(nz, lim.min, lim.max);
    if (mode === "detail" && nz < Z_DT_TO_OV - 0.005) { mode = "overview"; lim = mapZLimits(mode); nz = mapClamp(nz, lim.min, lim.max); }
    mapState.mode = mode;
    mapState.z = nz;
    var p = mapPxPerTable();
    mapState.tx = T[0] - (px - mapState.w / 2) / p[0];
    mapState.ty = T[1] - (py - mapState.h / 2) / p[1];
    mapState.isFit = false;
    mapClampCamera();
    mapState.hover = null;
    mapHideTooltip();
    mapInvalidate();
  }
  function mapResize() {
    if (mapState.view !== "map") return;
    var W = mapStage.clientWidth, H = mapStage.clientHeight;
    if (W < 10 || H < 10) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (W !== mapState.w || H !== mapState.h || dpr !== mapState.dpr) {
      var first = mapState.w === 0;
      mapState.w = W; mapState.h = H; mapState.dpr = dpr;
      mapCanvas.width = Math.round(W * dpr);
      mapCanvas.height = Math.round(H * dpr);
      mapState.popupW = 0; mapState.popupH = 0;
      mapComputeFit();
      if (first || mapState.isFit) mapFit();
      else mapClampCamera();
      mapState.minimapBase = null;
      mapInvalidate();
    }
  }
  function mapInvalidate() {
    if (mapState.raf) return;
    mapState.raf = window.requestAnimationFrame(mapDraw);
  }

  // circle slot helpers
  function mapFeatOf(c) {
    if (!c || !mapFeat) return null;
    var idx = c._i;
    if (idx == null) return null;
    return mapFeat[idx] || null;
  }
  // table-unit rect [x,y,w,h] of one slot position (pos = slotIdx*2 + half)
  function mapPosTableRect(hall, pos, mode) {
    var half = pos & 1;
    var g = hall.slots[pos >> 1];
    if (!g) return null;
    if (mode === "overview") {
      // whole half-box: 20x10 or 10x20 overview px (1 x 0.5 table units)
      var gx0 = g.obx / 2, gy0 = g.oby / 2;
      if (g.ovA[1] !== g.ovB[1]) {
        var topHalf = (g.ovA[1] === g.oby * 10) ? 0 : 1;
        return [gx0, gy0 + (half === topHalf ? 0 : 0.5), 1, 0.5];
      }
      var leftHalf = (g.ovA[0] === g.obx * 10) ? 0 : 1;
      return [gx0 + (half === leftHalf ? 0 : 0.5), gy0, 0.5, 1];
    }
    var d = half ? g.dtB : g.dtA;
    return [d[0] / 60, d[1] / 80, 0.5, 0.5];
  }
  function mapCircleSelRect(c, mode) {
    var feat = mapFeatOf(c);
    if (!feat || !feat.hall) return null;
    var hall = mapHalls[feat.hall];
    if (!hall) return null;
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (var i = 0; i < feat.pos.length; i++) {
      var r = mapPosTableRect(hall, feat.pos[i], mode);
      if (!r) continue;
      if (r[0] < x0) x0 = r[0];
      if (r[1] < y0) y0 = r[1];
      if (r[0] + r[2] > x1) x1 = r[0] + r[2];
      if (r[1] + r[3] > y1) y1 = r[1] + r[3];
    }
    if (x1 < x0) return null;
    return [x0, y0, x1 - x0, y1 - y0];
  }
  function mapTableRectToScreen(r) {
    var a = mapTableToScreen(r[0], r[1]);
    var b = mapTableToScreen(r[0] + r[2], r[1] + r[3]);
    return [a[0], a[1], b[0] - a[0], b[1] - a[1]];
  }
  function mapSelScreenBox() {
    if (mapState.selId == null) return null;
    var r = null;
    if (mapIsBoothHall()) {
      var b = boothById.get(mapState.selId);
      if (!b) return null;
      r = mapBoothTableRect(b);
    } else {
      var c = byId.get(mapState.selId);
      if (!c) return null;
      if (!mapFeatOf(c) || mapFeatOf(c).hall !== mapState.hall) return null;
      r = mapCircleSelRect(c, mapState.mode);
    }
    if (!r) return null;
    var s = mapTableRectToScreen(r);
    return { x0: s[0], y0: s[1], x1: s[0] + s[2], y1: s[1] + s[3], cx: s[0] + s[2] / 2, cy: s[1] + s[3] / 2 };
  }

  // hit test at stage CSS px -> { si, half, pos, idx(circle array index or -1) } or null
  // (c1 corporate booths: { booth:true, bi, id })
  function mapHitTest(px, py) {
    var hall = mapHall();
    if (!hall) return null;
    if (hall.isBooths) {
      var t = mapScreenToTable(px, py);
      var bcx = Math.floor(t[0] * 2), bcy = Math.floor(t[1] * 2);
      if (bcx < 0 || bcy < 0 || bcx >= hall.cols || bcy >= hall.rows) return null;
      var bv = hall.grid[bcy * hall.cols + bcx];
      if (!bv) return null;
      return { booth: true, bi: bv - 1, id: BOOTHS[bv - 1].id };
    }
    if (mapState.mode === "overview") {
      var ox = px - (mapState.w / 2 - mapState.tx * 20 * mapState.z);
      var oy = py - (mapState.h / 2 - mapState.ty * 20 * mapState.z);
      var cx = Math.floor(ox / (10 * mapState.z)) - hall.ovMinX;
      var cy = Math.floor(oy / (10 * mapState.z)) - hall.ovMinY;
      if (cx < 0 || cy < 0 || cx >= hall.ovGW || cy >= hall.ovGH) return null;
      var v = hall.ovGrid[cy * hall.ovGW + cx];
      if (!v) return null;
      var pos = v - 1;
      return { si: pos >> 1, half: pos & 1, pos: pos, idx: mapOcc[mapState.day][MAP_HALL_ORDER.indexOf(hall.id)][pos] };
    }
    var s = mapState.z / 3;
    var dx0 = mapState.w / 2 - mapState.tx * 60 * s;
    var dy0 = mapState.h / 2 - mapState.ty * 80 * s;
    var dcx = Math.floor((px - dx0) / (30 * s)) - hall.dtMinX;
    var dcy = Math.floor((py - dy0) / (40 * s)) - hall.dtMinY;
    if (dcx < 0 || dcy < 0 || dcx >= hall.dtGW || dcy >= hall.dtGH) return null;
    var v2 = hall.dtGrid[dcy * hall.dtGW + dcx];
    if (!v2) return null;
    var pos2 = v2 - 1;
    return { si: pos2 >> 1, half: pos2 & 1, pos: pos2, idx: mapOcc[mapState.day][MAP_HALL_ORDER.indexOf(hall.id)][pos2] };
  }

  function mapRoundRect(ctx, x, y, w, h, r) {
    if (w < 2 * r) r = w / 2;
    if (h < 2 * r) r = h / 2;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  var MAP_FONT = '"Segoe UI", "Hiragino Kaku Gothic ProN", "Hiragino Sans", "Yu Gothic UI", Meiryo, system-ui, sans-serif';
  function mapFont(px, weight) { return (weight || 700) + " " + Math.max(1, px).toFixed(1) + "px " + MAP_FONT; }
  function mapFitText(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    var s = text;
    while (s.length > 1 && ctx.measureText(s + "…").width > maxW) s = s.slice(0, -1);
    return s + "…";
  }

  function mapIsMatched(c, emph, fgen) {
    if (emph && !idToPos.has(c.id)) return false;
    if (fgen && c.genre !== fgen) return false;
    return true;
  }
  function mapEmphasisOn() {
    return !!(mapState.emphasis && hasAnyFilter()) || !!mapState.focusGenre;
  }

  // ---------- rendering ----------
  function mapDraw() {
    mapState.raf = 0;
    if (mapState.view !== "map" || !mapState.ready) return;
    mapResize();
    var W = mapState.w, H = mapState.h, dpr = mapState.dpr;
    if (W < 10 || H < 10) return;
    var ctx = mapCanvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    var pal = mapPalette();
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);
    if (mapIsVenue()) {
      mapDrawVenue(ctx, W, H, pal);
      mapDrawMinimap();
      mapUpdateHint();
      return;
    }
    var hall = mapHall();
    if (!hall) return;
    if (hall.isBooths) {
      if (mapState.mode === "overview") mapDrawBoothOverview(ctx, W, H, pal, hall);
      else mapDrawBoothDetail(ctx, W, H, pal, hall);
      mapDrawBoothDecor(ctx, W, H, pal, hall);
      mapDrawBoothHighlights(ctx, W, H, pal, hall);
    } else {
      if (mapState.mode === "overview") mapDrawOverview(ctx, W, H, pal, hall);
      else mapDrawDetail(ctx, W, H, pal, hall);
      mapDrawDecor(ctx, W, H, pal, hall);
      mapDrawHighlights(ctx, W, H, pal, hall);
    }
    mapDrawMinimap();
    mapPositionPopup();
    mapUpdateHint();
  }

  function mapDrawOverview(ctx, W, H, pal, hall) {
    var z = mapState.z, tx = mapState.tx, ty = mapState.ty;
    var offX = W / 2 - tx * 20 * z, offY = H / 2 - ty * 20 * z;
    var dayIdx = MAP_HALL_ORDER.indexOf(hall.id);
    var occ = mapOcc[mapState.day][dayIdx];
    var emph = mapEmphasisOn(), fgen = mapState.focusGenre || "";
    var listEmph = mapState.emphasis && hasAnyFilter();
    var dimA = 0.16;
    // hall ground
    var b = hall.ovBounds;
    var gx = offX + b[0] * 20 * z, gy = offY + b[1] * 20 * z, gw = (b[2] - b[0]) * 20 * z, gh = (b[3] - b[1]) * 20 * z;
    ctx.fillStyle = pal.ground;
    ctx.fillRect(gx, gy, gw, gh);
    ctx.strokeStyle = pal.hallLine;
    ctx.lineWidth = 1;
    ctx.strokeRect(gx + 0.5, gy + 0.5, gw - 1, gh - 1);
    // visible slot range (cull)
    var vx0 = -(offX) / z, vx1 = (W - offX) / z, vy0 = -(offY) / z, vy1 = (H - offY) / z;
    var boxSz = 20 * z;
    var showNums = boxSz >= 11.2;
    var numFont = boxSz * 0.43;
    var lw = Math.max(0.7, Math.min(2, z));
    var strokeCol = pal.boxStroke;
    var level = mapState.day + ":" + hall.id;
    var slots = hall.slots;
    for (var i = 0; i < slots.length; i++) {
      var g = slots[i];
      var bx = g.ovBox[0], by = g.ovBox[1];
      if (bx + 20 < vx0 || bx > vx1 || by + 20 < vy0 || by > vy1) continue;
      var sx = offX + bx * z, sy = offY + by * z;
      var pa = i * 2, pb = pa + 1;
      var ia = occ[pa], ib = occ[pb];
      var ca = ia >= 0 ? CIRCLES[ia] : null, cb = ib >= 0 ? CIRCLES[ib] : null;
      var ma = !ca ? false : mapIsMatched(ca, listEmph, fgen);
      var mb = !cb ? false : mapIsMatched(cb, listEmph, fgen);
      var anyMatch = ma || mb;
      var dimBox = emph && !anyMatch;
      // base box fill
      ctx.fillStyle = pal.boxFill;
      ctx.globalAlpha = dimBox ? 0.3 : 1;
      ctx.fillRect(sx, sy, boxSz, boxSz);
      // genre half fills: each half covers its whole 20x10 / 10x20 half-box so the
      // painted area matches the hover / selection / click area.
      if (mapState.showColor) {
        var ovVert = g.ovA[1] !== g.ovB[1];
        if (ca) {
          ctx.fillStyle = genreOvFill(ca.genre);
          ctx.globalAlpha = (!ma && emph) ? dimA : 1;
          if (ovVert) ctx.fillRect(sx, sy + ((g.ovA[1] / 10) - g.oby) * 10 * z, boxSz, 10 * z);
          else ctx.fillRect(sx + ((g.ovA[0] / 10) - g.obx) * 10 * z, sy, 10 * z, boxSz);
        }
        if (cb) {
          ctx.fillStyle = genreOvFill(cb.genre);
          ctx.globalAlpha = (!mb && emph) ? dimA : 1;
          if (ovVert) ctx.fillRect(sx, sy + ((g.ovB[1] / 10) - g.oby) * 10 * z, boxSz, 10 * z);
          else ctx.fillRect(sx + ((g.ovB[0] / 10) - g.obx) * 10 * z, sy, 10 * z, boxSz);
        }
      }
      // box border
      ctx.globalAlpha = dimBox ? 0.28 : 1;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = lw;
      ctx.strokeRect(sx + lw / 2, sy + lw / 2, boxSz - lw, boxSz - lw);
      // space number
      if (showNums) {
        ctx.fillStyle = pal.boxText;
        ctx.font = mapFont(numFont, 700);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.globalAlpha = (emph && !anyMatch) ? 0.25 : 1;
        ctx.fillText(String(g.num), sx + boxSz / 2, sy + boxSz / 2 + numFont * 0.04);
      }
      ctx.globalAlpha = 1;
    }
  }

  function mapDrawDetail(ctx, W, H, pal, hall) {
    var z = mapState.z, s = z / 3;
    var offX = W / 2 - mapState.tx * 60 * s, offY = H / 2 - mapState.ty * 80 * s;
    var dayIdx = MAP_HALL_ORDER.indexOf(hall.id);
    var occ = mapOcc[mapState.day][dayIdx];
    var emph = mapEmphasisOn(), fgen = mapState.focusGenre || "";
    var listEmph = mapState.emphasis && hasAnyFilter();
    var dimA = 0.16;
    // hall ground
    var b = hall.dtBounds;
    var gx = offX + b[0] * 60 * s, gy = offY + b[1] * 80 * s, gw = (b[2] - b[0]) * 60 * s, gh = (b[3] - b[1]) * 80 * s;
    ctx.fillStyle = pal.ground;
    ctx.fillRect(gx, gy, gw, gh);
    ctx.strokeStyle = pal.hallLine;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(gx + 0.75, gy + 0.75, gw - 1.5, gh - 1.5);
    var vx0 = -offX / s, vx1 = (W - offX) / s, vy0 = -offY / s, vy1 = (H - offY) / s;
    var cellW = 30 * s, cellH = 40 * s;
    var gap = cellW >= 46 ? 2 : cellW >= 24 ? 1 : 0.5;
    var showEmptyLabel = cellW >= 24;
    var showChip = cellW >= 25;
    var showName = cellW >= 62;
    var slots = hall.slots;
    var chipFont = Math.max(8.5, Math.min(15.5, cellW * 0.27));
    var stripH = Math.max(13, Math.min(20, cellH * 0.24));
    for (var i = 0; i < slots.length; i++) {
      var g = slots[i];
      for (var half = 0; half < 2; half++) {
        var d = half ? g.dtB : g.dtA;
        if (d[0] + 30 < vx0 || d[0] > vx1 || d[1] + 40 < vy0 || d[1] > vy1) continue;
        var x = offX + d[0] * s, y = offY + d[1] * s;
        var pos = i * 2 + half;
        var idx = occ[pos];
        var ix = x + gap, iy = y + gap, iw = cellW - 2 * gap, ih = cellH - 2 * gap;
        if (idx < 0) {
          ctx.globalAlpha = emph ? dimA : 1;
          ctx.fillStyle = pal.dtEmpty;
          ctx.fillRect(ix, iy, iw, ih);
          ctx.strokeStyle = pal.dtEmptyStroke;
          ctx.lineWidth = 1;
          ctx.strokeRect(ix + 0.5, iy + 0.5, iw - 1, ih - 1);
          if (showEmptyLabel) {
            ctx.fillStyle = pal.dtText;
            ctx.font = mapFont(cellW * 0.24, 700);
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(String(g.num) + (half ? "b" : "a"), x + cellW / 2, y + cellH / 2);
          }
          ctx.globalAlpha = 1;
          continue;
        }
        var c = CIRCLES[idx];
        var feat = mapFeat[idx];
        var matched = mapIsMatched(c, listEmph, fgen);
        var dim = emph && !matched;
        var full2 = c.is2sp && feat && feat.pos.length > 1;
        var im = mapPickCut(c, full2 ? (half === 0 ? 1 : 2) : 0);
        var ent = im ? mapGetCut(im) : null;
        ctx.globalAlpha = dim ? dimA : 1;
        if (ent && ent.ok) {
          ctx.drawImage(ent.cv, ix, iy, iw, ih);
        } else {
          ctx.fillStyle = mapState.showColor ? genreTint(c.genre) : pal.boxFill;
          ctx.fillRect(ix, iy, iw, ih);
          ctx.strokeStyle = pal.dtCellStroke;
          ctx.lineWidth = 1;
          ctx.strokeRect(ix + 0.5, iy + 0.5, iw - 1, ih - 1);
          if (!im || (ent && !ent.ok)) {
            // no image available: subtle cross marks
            ctx.globalAlpha = (dim ? dimA : 1) * 0.28;
            ctx.strokeStyle = pal.placeholderText;
            ctx.lineWidth = Math.max(1, cellW * 0.03);
            var m = iw * 0.3;
            ctx.beginPath();
            ctx.moveTo(ix + m, iy + m); ctx.lineTo(ix + iw - m, iy + ih - m);
            ctx.moveTo(ix + iw - m, iy + m); ctx.lineTo(ix + m, iy + ih - m);
            ctx.stroke();
            ctx.globalAlpha = dim ? dimA : 1;
          }
        }
        // space label chip
        if (showChip) {
          var txt = String(g.num) + (half ? "b" : "a");
          ctx.font = mapFont(chipFont, 800);
          var tw = ctx.measureText(txt).width;
          var cw = tw + chipFont * 0.75, chh = chipFont * 1.55;
          var chipX = ix + 3, chipY = iy + 3;
          ctx.fillStyle = pal.dtChipBg;
          mapRoundRect(ctx, chipX, chipY, cw, chh, 3);
          ctx.fill();
          ctx.fillStyle = pal.dtChipFg;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(txt, chipX + cw / 2, chipY + chh / 2 + chipFont * 0.05);
        }
        // circle name strip (high zoom)
        if (showName && c.name) {
          var nf = Math.max(9.5, Math.min(13, stripH * 0.68));
          ctx.font = mapFont(nf, 700);
          var sy2 = iy + ih - stripH;
          ctx.fillStyle = pal.dtNameBg;
          ctx.fillRect(ix, sy2, iw, stripH);
          ctx.fillStyle = pal.dtNameFg;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          var label = mapFitText(ctx, c.name, iw - 8);
          ctx.fillText(label, ix + 4, sy2 + stripH / 2 + nf * 0.04);
        }
        ctx.globalAlpha = 1;
        ctx.textAlign = "center";
      }
    }
    ctx.globalAlpha = 1;
  }

  function mapDrawDecor(ctx, W, H, pal, hall) {
    var z = mapState.z;
    var i, sx, sy;
    // smaller place labels (柱, 西1, spa ...) from the classic layout data
    var pf = mapClamp(8 + z * 2.2, 7.5, 13.5);
    ctx.font = mapFont(pf, 700);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = pal.pillar;
    for (i = 0; i < hall.labels.length; i++) {
      var pl = hall.labels[i];
      var p = mapTableToScreen(pl.x + 0.5, pl.y + 0.5);
      if (p[0] < -60 || p[0] > W + 60 || p[1] < -30 || p[1] > H + 30) continue;
      ctx.fillText(pl.text, p[0], p[1]);
    }
    // green block labels (overview orientation aid; fade out once individual
    // circle cuts are large enough to read on their own)
    var labelAlpha = 1;
    if (mapState.mode === "detail") {
      var cellW = 10 * z;
      labelAlpha = mapClamp((28 - cellW) / 9, 0, 1);
    }
    if (labelAlpha > 0.02) {
      ctx.lineJoin = "round";
      for (i = 0; i < hall.blockLabels.length; i++) {
        var lb = hall.blockLabels[i];
        var fs = Math.min(lb.s * z, 44);
        if (fs < 7.5) continue;
        var q = mapTableToScreen(lb.x / 20, lb.y / 20);
        if (q[0] < -80 || q[0] > W + 80 || q[1] < -60 || q[1] > H + 60) continue;
        ctx.globalAlpha = labelAlpha;
        ctx.font = mapFont(fs, 800);
        ctx.strokeStyle = pal.labelHalo;
        ctx.lineWidth = Math.max(2, fs * 0.16);
        ctx.strokeText(lb.t, q[0], q[1]);
        ctx.fillStyle = pal.label;
        ctx.fillText(lb.t, q[0], q[1]);
      }
      ctx.globalAlpha = 1;
    }
  }

  function mapDrawHighlights(ctx, W, H, pal, hall) {
    // hovered booth cell
    if (mapState.hover && !mapState.dragging) {
      var hr = mapPosTableRect(hall, mapState.hover.pos, mapState.mode);
      if (hr) {
        var hs = mapTableRectToScreen(hr);
        ctx.globalAlpha = 0.16;
        ctx.fillStyle = pal.hover;
        ctx.fillRect(hs[0], hs[1], hs[2], hs[3]);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = pal.hover;
        ctx.lineWidth = 2;
        ctx.strokeRect(hs[0] + 1, hs[1] + 1, hs[2] - 2, hs[3] - 2);
      }
    }
    // selected circle
    if (mapState.selId != null) {
      var sb = mapSelScreenBox();
      if (sb) {
        ctx.globalAlpha = 0.11;
        ctx.fillStyle = pal.sel;
        ctx.fillRect(sb.x0, sb.y0, sb.x1 - sb.x0, sb.y1 - sb.y0);
        ctx.globalAlpha = 1;
        ctx.save();
        ctx.shadowColor = pal.selGlow;
        ctx.shadowBlur = 12;
        ctx.strokeStyle = pal.sel;
        ctx.lineWidth = 2.6;
        var inset = 1.6;
        ctx.strokeRect(sb.x0 + inset, sb.y0 + inset, sb.x1 - sb.x0 - inset * 2, sb.y1 - sb.y0 - inset * 2);
        ctx.restore();
      }
    }
  }

  // ---------- c1: 4F corporate booth map ----------
  function mapBoothSectionFill(sec) {
    var dark = mapIsDark();
    if (sec === "south") return dark ? "#3a2530" : "#fbe9ef";
    return dark ? "#3a3220" : "#fdf4dc";
  }
  function mapBoothLabelColor(sec) { return mapAreaStyle(sec === "south" ? "南" : "西").line; }

  function mapBoothGround(ctx, pal, z, offX, offY, hall) {
    var b = hall.ovBounds;
    var gx = offX + b[0] * 20 * z, gy = offY + b[1] * 20 * z;
    var gw = (b[2] - b[0]) * 20 * z, gh = (b[3] - b[1]) * 20 * z;
    ctx.fillStyle = pal.ground;
    ctx.fillRect(gx, gy, gw, gh);
    ctx.strokeStyle = pal.hallLine;
    ctx.lineWidth = 1;
    ctx.strokeRect(gx + 0.5, gy + 0.5, gw - 1, gh - 1);
    // dashed divider between the 南4F block (rows 0..57) and 西4F block (rows 58..111)
    var dy = gy + 58 * 10 * z;
    if (dy > 0 && dy < mapState.h && gw > 20) {
      ctx.save();
      ctx.setLineDash([Math.max(4, 8 * z), Math.max(3, 6 * z)]);
      ctx.strokeStyle = pal.hallLine;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(gx + 2, dy);
      ctx.lineTo(gx + gw - 2, dy);
      ctx.stroke();
      ctx.restore();
    }
  }

  function mapDrawBoothOverview(ctx, W, H, pal, hall) {
    var z = mapState.z, offX = W / 2 - mapState.tx * 20 * z, offY = H / 2 - mapState.ty * 20 * z;
    mapBoothGround(ctx, pal, z, offX, offY, hall);
    var vx0 = -offX / z, vx1 = (W - offX) / z, vy0 = -offY / z, vy1 = (H - offY) / z;
    var lw = Math.max(0.7, Math.min(2, z));
    for (var i = 0; i < BOOTHS.length; i++) {
      var b = BOOTHS[i];
      var bx = b.x * 10, by = b.y * 10, bw = b.w * 10, bh = b.h * 10;
      if (bx + bw < vx0 || bx > vx1 || by + bh < vy0 || by > vy1) continue;
      var sx = offX + bx * z, sy = offY + by * z, sw = bw * z, sh = bh * z;
      ctx.fillStyle = mapBoothSectionFill(b.section);
      ctx.fillRect(sx, sy, sw, sh);
      ctx.strokeStyle = pal.boxStroke;
      ctx.lineWidth = lw;
      ctx.strokeRect(sx + lw / 2, sy + lw / 2, sw - lw, sh - lw);
      var txt = String(b.number);
      var fs = Math.min(sh * 0.42, 12);
      if (fs >= 5.5) {
        ctx.font = mapFont(fs, 800);
        if (ctx.measureText(txt).width <= sw - 3) {
          ctx.fillStyle = pal.boxText;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(txt, sx + sw / 2, sy + sh / 2 + fs * 0.04);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  function mapDrawBoothDetail(ctx, W, H, pal, hall) {
    var z = mapState.z, offX = W / 2 - mapState.tx * 20 * z, offY = H / 2 - mapState.ty * 20 * z;
    mapBoothGround(ctx, pal, z, offX, offY, hall);
    var vx0 = -offX / z, vx1 = (W - offX) / z, vy0 = -offY / z, vy1 = (H - offY) / z;
    var cellPx = 10 * z;
    var gap = cellPx >= 30 ? Math.min(2, cellPx * 0.04) : cellPx >= 16 ? 1 : 0.5;
    for (var i = 0; i < BOOTHS.length; i++) {
      var b = BOOTHS[i];
      var bx = b.x * 10, by = b.y * 10, bw = b.w * 10, bh = b.h * 10;
      if (bx + bw < vx0 || bx > vx1 || by + bh < vy0 || by > vy1) continue;
      var x = offX + bx * z + gap, y = offY + by * z + gap;
      var w = bw * z - gap * 2, h = bh * z - gap * 2;
      if (w < 2 || h < 2) continue;
      var ent = mapGetBoothThumb(b);
      if (ent && ent.ok) {
        // contain-fit the 4:3 booth cut inside the booth rectangle
        ctx.fillStyle = pal.boxFill;
        ctx.fillRect(x, y, w, h);
        var sc = Math.min(w / BOOTH_THUMB_W, h / BOOTH_THUMB_H);
        var dw = BOOTH_THUMB_W * sc, dh = BOOTH_THUMB_H * sc;
        ctx.drawImage(ent.cv, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
      } else {
        ctx.fillStyle = mapBoothSectionFill(b.section);
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = pal.dtEmptyStroke;
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
        var pTxt = String(b.number);
        var pfs = Math.min(h * 0.36, 18);
        if (pfs >= 7) {
          ctx.font = mapFont(pfs, 800);
          if (ctx.measureText(pTxt).width <= w - 4) {
            ctx.fillStyle = pal.boxText;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(pTxt, x + w / 2, y + h / 2 + pfs * 0.04);
          }
        }
      }
      // number chip (top-left) once cells are big enough
      if (cellPx >= 18) {
        var chipTxt = String(b.number);
        var cfs = mapClamp(cellPx * 0.26, 8.5, 13);
        ctx.font = mapFont(cfs, 800);
        var tw = ctx.measureText(chipTxt).width;
        var cw = tw + cfs * 0.7, chh = cfs * 1.55;
        if (cw + 4 <= w && chh + 4 <= h) {
          var chipX = x + 2, chipY = y + 2;
          ctx.fillStyle = pal.dtChipBg;
          mapRoundRect(ctx, chipX, chipY, cw, chh, 3);
          ctx.fill();
          ctx.fillStyle = pal.dtChipFg;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(chipTxt, chipX + cw / 2, chipY + chh / 2 + cfs * 0.05);
        }
      }
      // name strip for large booths
      if (b.name && w >= 120 && h >= 46) {
        var nf = mapClamp(cellPx * 0.34, 10, 14);
        var stripH = nf * 1.7;
        ctx.font = mapFont(nf, 700);
        ctx.fillStyle = pal.dtNameBg;
        ctx.fillRect(x, y + h - stripH, w, stripH);
        ctx.fillStyle = pal.dtNameFg;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(mapFitText(ctx, b.name, w - 8), x + 4, y + h - stripH / 2 + nf * 0.04);
      }
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = "center";
  }

  function mapDrawBoothDecor(ctx, W, H, pal, hall) {
    var z = mapState.z;
    // fade section captions out once individual booth cuts are large enough
    var labelAlpha = 1;
    if (mapState.mode === "detail") labelAlpha = mapClamp((28 - 10 * z) / 9, 0, 1);
    if (labelAlpha <= 0.02) return;
    var labels = hall.labels || [];
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.globalAlpha = labelAlpha;
    for (var i = 0; i < labels.length; i++) {
      var lb = labels[i];
      var q = mapTableToScreen(lb.x / 2, lb.y / 2);
      if (q[0] < -320 || q[0] > W + 320 || q[1] < -120 || q[1] > H + 120) continue;
      var isSection = lb.kind === "section";
      var fs = isSection ? Math.min(lb.s * z, 44) : Math.min(lb.s * z, 14);
      if (!isSection && fs < 7.5) continue;
      ctx.font = mapFont(Math.max(7, fs), isSection ? 800 : 700);
      ctx.strokeStyle = pal.labelHalo;
      ctx.lineWidth = Math.max(2, fs * 0.16);
      ctx.strokeText(lb.t, q[0], q[1]);
      ctx.fillStyle = isSection ? mapBoothLabelColor(lb.section) : pal.dtText;
      ctx.fillText(lb.t, q[0], q[1]);
    }
    ctx.globalAlpha = 1;
  }

  function mapDrawBoothHighlights(ctx, W, H, pal, hall) {
    if (mapState.hover && mapState.hover.booth && !mapState.dragging) {
      var hb = BOOTHS[mapState.hover.bi];
      if (hb) {
        var hs = mapTableRectToScreen(mapBoothTableRect(hb));
        ctx.globalAlpha = 0.16;
        ctx.fillStyle = pal.hover;
        ctx.fillRect(hs[0], hs[1], hs[2], hs[3]);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = pal.hover;
        ctx.lineWidth = 2;
        ctx.strokeRect(hs[0] + 1, hs[1] + 1, hs[2] - 2, hs[3] - 2);
      }
    }
    if (mapState.selId != null && boothById.has(mapState.selId)) {
      var sb = mapSelScreenBox();
      if (sb) {
        ctx.globalAlpha = 0.11;
        ctx.fillStyle = pal.sel;
        ctx.fillRect(sb.x0, sb.y0, sb.x1 - sb.x0, sb.y1 - sb.y0);
        ctx.globalAlpha = 1;
        ctx.save();
        ctx.shadowColor = pal.selGlow;
        ctx.shadowBlur = 12;
        ctx.strokeStyle = pal.sel;
        ctx.lineWidth = 2.6;
        var inset = 1.6;
        ctx.strokeRect(sb.x0 + inset, sb.y0 + inset, sb.x1 - sb.x0 - inset * 2, sb.y1 - sb.y0 - inset * 2);
        ctx.restore();
      }
    }
  }

  // ---------- whole-venue overview (1F / 4F) ----------
  function mapAreaStyle(area) {
    var dark = mapIsDark();
    if (area === "東") return dark
      ? { line: "#3ddc97", bg: "#14261f" }
      : { line: "#1f9d6b", bg: "#eef8f2" };
    if (area === "西") return dark
      ? { line: "#e6b943", bg: "#282212" }
      : { line: "#c99700", bg: "#fcf6e3" };
    if (area === "企業") return dark
      ? { line: "#7fb0f0", bg: "#152238" }
      : { line: "#3b6fc4", bg: "#eaf1fc" };
    return dark
      ? { line: "#f07aa5", bg: "#2a1921" }
      : { line: "#cc5c86", bg: "#fceef3" };
  }
  function mapVenueRectScreen(rect, p) {
    var s = mapTableToScreen(rect[0], rect[1]);
    return [s[0], s[1], rect[2] * p, rect[3] * p];
  }
  function mapBlockInactive(b) {
    return !!b.inactive || (!!b.booth && !(mapHalls && mapHalls[BOOTH_HALL_ID]));
  }
  function mapVenuePointInBlock(b, vx, vy) {
    var r = b.rect;
    return vx >= r[0] && vx <= r[0] + r[2] && vy >= r[1] && vy <= r[1] + r[3];
  }
  function mapVenueHitTable(vx, vy) {
    var blocks = mapFloor().blocks;
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      if (mapVenuePointInBlock(b, vx, vy)) {
        if (mapBlockInactive(b)) return { inactive: true, label: b.label, note: b.note || "", key: "x:" + b.label };
        if (b.booth) return { inactive: false, booth: true, hid: b.id, label: b.label, name: b.name, count: b.count, key: "b:" + b.label };
        return { inactive: false, hid: b.id, label: null, key: "h:" + b.id };
      }
    }
    return null;
  }
  function mapVenueHitAt(px, py) {
    var v = mapScreenToTable(px, py);
    return mapVenueHitTable(v[0], v[1]);
  }
  function mapVenueTooltipHTML(hit) {
    if (hit.inactive) {
      var msg = hit.note === "工事中"
        ? "工事中のため C109 では使用されていません"
        : "C109 では使用されていません";
      return '<div class="tt-empty"><b>' + esc(hit.label) + '</b><div>' + msg + '</div></div>';
    }
    if (hit.booth) {
      return '<div class="tt-body">' +
        '<div class="tt-name">' + esc(hit.label + "（" + hit.name + "）") + '</div>' +
        '<div class="tt-meta"><span class="tt-space">' + esc("4F ・ 企業ブース ・ " + fmt(hit.count) + "社") + '</span></div>' +
        '<div class="tt-genre">クリックで 4F 企業ブースマップ（c1）を開く</div>' +
        '</div>';
    }
    var hall = mapHalls[hit.hid];
    if (!hall) return "";
    var cnt = (mapCounts[mapState.day] && mapCounts[mapState.day][hit.hid]) || 0;
    return '<div class="tt-body">' +
      '<div class="tt-name">' + esc(hall.name) + 'ホール</div>' +
      '<div class="tt-meta"><span class="tt-space">' + esc(DAY_LABEL[mapState.day] + " ・ " + fmt(cnt) + " サークル") + '</span></div>' +
      '<div class="tt-genre">クリックでこのホールを開く</div>' +
      '</div>';
  }

  function mapDrawVenueInactive(ctx, W, H, pal, block, p) {
    var r = mapVenueRectScreen(block.rect, p);
    var x = r[0], y = r[1], w = r[2], h = r[3];
    if (x + w < -20 || x > W + 20 || y + h < -20 || y > H + 20) return;
    var rad = mapClamp(0.3 * p, 3, 16);
    mapRoundRect(ctx, x, y, w, h, rad);
    ctx.fillStyle = pal.dtEmpty;
    ctx.fill();
    ctx.save();
    ctx.setLineDash([Math.max(3, 0.2 * p), Math.max(3, 0.14 * p)]);
    ctx.strokeStyle = pal.dtEmptyStroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
    var fs = mapClamp(Math.min(w, h) * 0.3, 9, 20);
    ctx.fillStyle = pal.dtText;
    ctx.font = mapFont(fs, 700);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(block.label, x + w / 2, y + h / 2 + fs * 0.04);
    if (h >= fs * 3.4) {
      ctx.font = mapFont(Math.max(8.5, fs * 0.52), 600);
      ctx.fillText(block.note || "未使用", x + w / 2, y + h / 2 + fs * 1.15);
    }
  }

  // Rotate a rect [x, y, w, h] in normalised hall-local table units for blocks
  // that draw their slot layout rotated. rot: 90 turns the landscape s12
  // layout 90° counter-clockwise (南2 top, 南1 bottom on the official C109
  // map); rot: 180 turns the 東7 inner preview upside-down (180°) so its
  // narrower top-right / wider bottom silhouette matches the official map
  // while the card outline stays a plain rectangle.
  function mapVenueRotRect(block, localW, localH, x, y, w, h) {
    var rot = (((block.rot || 0) % 360) + 360) % 360;
    if (rot === 90) return [y, localW - x - w, h, w];
    if (rot === 180) return [localW - x - w, localH - y - h, w, h];
    if (rot === 270) return [localH - y - h, x, h, w];
    return [x, y, w, h];
  }
  // The two half-box rects (a/b) of an overview slot in raw hall-local table
  // units (each half is 1 x 0.5 or 0.5 x 1 table units).
  function mapVenueHalfRects(g) {
    var gx = g.obx / 2, gy = g.oby / 2;
    if (g.ovA[1] !== g.ovB[1]) {
      return [
        [gx, gy + ((g.ovA[1] / 10) - g.oby) * 0.5, 1, 0.5],
        [gx, gy + ((g.ovB[1] / 10) - g.oby) * 0.5, 1, 0.5]
      ];
    }
    return [
      [gx + ((g.ovA[0] / 10) - g.obx) * 0.5, gy, 0.5, 1],
      [gx + ((g.ovB[0] / 10) - g.obx) * 0.5, gy, 0.5, 1]
    ];
  }

  function mapDrawVenueHall(ctx, W, H, pal, block, p) {
    var hall = mapHalls[block.id];
    if (!hall) return;
    var r = mapVenueRectScreen(block.rect, p);
    var x = r[0], y = r[1], w = r[2], h = r[3];
    if (x + w < -30 || x > W + 30 || y + h < -30 || y > H + 30) return;
    var st = mapAreaStyle(block.area);
    var rad = mapClamp(0.3 * p, 3, 16);
    var narrow = w < h * 0.8; // portrait card such as the rotated 南12
    // card background
    mapRoundRect(ctx, x, y, w, h, rad);
    ctx.fillStyle = st.bg;
    ctx.fill();
    ctx.strokeStyle = st.line;
    ctx.lineWidth = mapClamp(0.09 * p, 1.4, 2.8);
    ctx.stroke();
    // header: hall name + number of circles on the selected day
    var cnt = (mapCounts[mapState.day] && mapCounts[mapState.day][hall.id]) || 0;
    var cntTxt = fmt(cnt) + " サークル";
    var title = hall.name;
    var hh = narrow ? Math.min(h * 0.28, Math.max(25, 1.45 * p))
      : Math.min(h * 0.34, Math.max(14, 0.95 * p));
    var fs = mapClamp(hh * (narrow ? 0.5 : 0.64), 8.5, 21);
    if (narrow) fs = Math.max(7, Math.min(fs, (w - 4) / 4.1));
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = mapFont(fs, 800);
    ctx.fillStyle = st.line;
    if (narrow) {
      var hpad = fs * 0.5;
      ctx.fillText(title, x + hpad, y + fs * 0.78);
      var nfs = Math.max(8, fs * 0.64), maxCntW = w - hpad * 2;
      var cLine = cntTxt;
      ctx.font = mapFont(nfs, 700);
      var cW = ctx.measureText(cLine).width;
      if (cW > maxCntW) {
        nfs = Math.max(7, nfs * maxCntW / cW);
        ctx.font = mapFont(nfs, 700);
      }
      if (ctx.measureText(cLine).width > maxCntW) {
        cLine = fmt(cnt) + "サークル";
        cW = ctx.measureText(cLine).width;
        if (cW > maxCntW) {
          nfs = Math.max(6.5, nfs * maxCntW / cW);
          ctx.font = mapFont(nfs, 700);
          if (ctx.measureText(cLine).width > maxCntW) cLine = fmt(cnt);
        }
      }
      ctx.fillStyle = pal.dtText;
      ctx.fillText(cLine, x + hpad, y + hh - nfs * 0.8);
    } else {
      ctx.fillText(title, x + fs * 0.55, y + hh * 0.55);
      var titleW = ctx.measureText(title).width;
      var cfs = Math.max(9.5, fs * 0.62);
      ctx.font = mapFont(cfs, 700);
      var cw = ctx.measureText(cntTxt).width;
      if (w > titleW + cw + fs * 2.2) {
        ctx.fillStyle = pal.dtText;
        ctx.textAlign = "right";
        ctx.fillText(cntTxt, x + w - fs * 0.55, y + hh * 0.55);
      }
    }
    // slots area
    var sx = x + 0.28 * p, sy = y + hh + 0.05 * p;
    var sw = w - 0.56 * p, sh = h - hh - 0.33 * p;
    if (sw < 4 || sh < 4) return;
    var ob = hall.ovBounds;
    var lbw = Math.max(0.01, ob[2] - ob[0]), lbh = Math.max(0.01, ob[3] - ob[1]);
    var rot = (((block.rot || 0) % 360) + 360) % 360;
    var rot90 = (rot === 90 || rot === 270);
    var bw = rot90 ? lbh : lbw, bh = rot90 ? lbw : lbh;
    var k = Math.min(sw / bw, sh / bh); // screen px per hall table unit
    var ox = sx + (sw - bw * k) / 2;
    var oy = sy + (sh - bh * k) / 2;
    var tx0 = (Math.max(x, sx) - ox) / k, tx1 = (Math.min(W, x + w) - ox) / k;
    var ty0 = (Math.max(y + hh, sy) - oy) / k, ty1 = (Math.min(H, y + h) - oy) / k;
    var dayIdx = MAP_HALL_ORDER.indexOf(hall.id);
    var occ = mapOcc[mapState.day][dayIdx];
    var emph = mapEmphasisOn(), fgen = mapState.focusGenre || "";
    var listEmph = mapState.emphasis && hasAnyFilter();
    var showColor = mapState.showColor;
    var box = k;
    var showStroke = box >= 4.2;
    var slots = hall.slots;
    ctx.save();
    mapRoundRect(ctx, x + 1, y + hh, w - 2, h - hh - 1, Math.max(0, rad - 2));
    ctx.clip();
    for (var i = 0; i < slots.length; i++) {
      var g = slots[i];
      var lx = g.obx / 2 - ob[0], ly = g.oby / 2 - ob[1];
      var boxR = mapVenueRotRect(block, lbw, lbh, lx, ly, 1, 1);
      if (boxR[0] + boxR[2] < tx0 || boxR[0] > tx1 || boxR[1] + boxR[3] < ty0 || boxR[1] > ty1) continue;
      var bx = ox + boxR[0] * k, by = oy + boxR[1] * k;
      var bwpx = boxR[2] * k, bhpx = boxR[3] * k;
      var pa = i * 2, pb = pa + 1;
      var ia = occ[pa], ib = occ[pb];
      var ca = ia >= 0 ? CIRCLES[ia] : null, cb = ib >= 0 ? CIRCLES[ib] : null;
      var ma = !ca ? false : mapIsMatched(ca, listEmph, fgen);
      var mb = !cb ? false : mapIsMatched(cb, listEmph, fgen);
      var anyMatch = ma || mb;
      var dimBox = emph && !anyMatch;
      ctx.globalAlpha = dimBox ? 0.28 : 1;
      ctx.fillStyle = pal.boxFill;
      ctx.fillRect(bx, by, bwpx, bhpx);
      if (showColor) {
        var hr = mapVenueHalfRects(g);
        if (ca) {
          var ra = mapVenueRotRect(block, lbw, lbh, hr[0][0] - ob[0], hr[0][1] - ob[1], hr[0][2], hr[0][3]);
          ctx.fillStyle = genreOvFill(ca.genre);
          ctx.globalAlpha = (!ma && emph) ? 0.15 : 1;
          ctx.fillRect(ox + ra[0] * k, oy + ra[1] * k, ra[2] * k, ra[3] * k);
        }
        if (cb) {
          var rb = mapVenueRotRect(block, lbw, lbh, hr[1][0] - ob[0], hr[1][1] - ob[1], hr[1][2], hr[1][3]);
          ctx.fillStyle = genreOvFill(cb.genre);
          ctx.globalAlpha = (!mb && emph) ? 0.15 : 1;
          ctx.fillRect(ox + rb[0] * k, oy + rb[1] * k, rb[2] * k, rb[3] * k);
        }
      }
      if (showStroke) {
        ctx.globalAlpha = dimBox ? 0.2 : 0.55;
        ctx.strokeStyle = pal.boxStroke;
        ctx.lineWidth = 0.6;
        ctx.strokeRect(bx + 0.3, by + 0.3, bwpx - 0.6, bhpx - 0.6);
      }
    }
    ctx.globalAlpha = 1;
    // sub-hall labels (東3/東2/東1, 西1/西2, and 南2 above 南1 on rotated 南12)
    if (block.sub && sh >= 26) {
      var sfs = mapClamp(0.5 * p, 9.5, 15);
      ctx.font = mapFont(sfs, 800);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      var subY = sy + sh - sfs * 0.72;
      for (var sIdx = 0; sIdx < block.sub.length; sIdx++) {
        var sb = block.sub[sIdx];
        var sxp = sx + (sb.fx != null ? sb.fx : 0.5) * sw;
        var syp = sb.fy != null ? sy + sb.fy * sh : subY;
        ctx.lineJoin = "round";
        ctx.strokeStyle = pal.labelHalo;
        ctx.lineWidth = Math.max(2.5, sfs * 0.28);
        ctx.strokeText(sb.t, sxp, syp);
        ctx.fillStyle = st.line;
        ctx.fillText(sb.t, sxp, syp);
      }
    }
    ctx.restore();
  }

  function mapDrawVenueBooth(ctx, W, H, pal, block, p) {
    var r = mapVenueRectScreen(block.rect, p);
    var x = r[0], y = r[1], w = r[2], h = r[3];
    if (x + w < -30 || x > W + 30 || y + h < -30 || y > H + 30) return;
    var st = mapAreaStyle(block.area || "企業");
    var rad = mapClamp(0.3 * p, 3, 16);
    mapRoundRect(ctx, x, y, w, h, rad);
    ctx.fillStyle = st.bg;
    ctx.fill();
    ctx.strokeStyle = st.line;
    ctx.lineWidth = mapClamp(0.09 * p, 1.4, 2.8);
    ctx.stroke();
    var pad = mapClamp(0.26 * p, 5, 11);
    var fs = mapClamp(Math.min(h * 0.3, 0.62 * p), 10, 20);
    var f2 = Math.max(9.5, fs * 0.6);
    var innerW = w - pad * 2;
    if (innerW < 20 || h < fs + pad * 2 - 2) return;
    var title = block.label || "";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = mapFont(fs, 800);
    ctx.fillStyle = st.line;
    var base1 = y + pad + fs * 0.5;
    ctx.fillText(title, x + pad, base1);
    var titleW = ctx.measureText(title).width;
    var compact = innerW < 84;
    var tag = "企業ブース";
    var tfs = Math.max(8.5, fs * 0.48);
    ctx.font = mapFont(tfs, 700);
    var tagW = ctx.measureText(tag).width;
    if (titleW + tagW + pad * 2 + 6 > w) {
      tag = "企業";
      tagW = ctx.measureText(tag).width;
    }
    if (titleW + tagW + pad * 2 + 6 <= w) {
      ctx.fillStyle = pal.dtText;
      ctx.textAlign = "right";
      ctx.fillText(tag, x + w - pad, base1);
    }
    var base2 = y + pad + fs + f2 * 0.85;
    if (base2 + f2 * 0.45 <= y + h - 2) {
      ctx.textAlign = "left";
      ctx.font = mapFont(f2, 700);
      ctx.fillStyle = pal.boxText;
      var line2 = compact
        ? (block.name + " " + fmt(block.count) + "社")
        : (block.name + " ・ " + fmt(block.count) + "社");
      ctx.fillText(mapFitText(ctx, line2, innerW), x + pad, base2);
      var f3 = Math.max(8.5, f2 * 0.9);
      var base3 = base2 + f3 * 1.45;
      if (base3 + f3 * 0.45 <= y + h - 2) {
        ctx.font = mapFont(f3, 700);
        ctx.fillStyle = st.line;
        ctx.fillText(mapFitText(ctx, compact ? "4Fマップへ →" : "4F マップを開く →", innerW), x + pad, base3);
      }
    }
  }

  // Muted, non-interactive context items copied from the official information
  // map: the 2F inset (unused halls: 南2/南1/西2), entry labels and waiting
  // line labels. Drawn behind the interactive hall cards.
  function mapDrawVenueContext(ctx, W, H, pal, floor, p) {
    var items = floor.context;
    if (!items) return;
    var i, it;
    for (i = 0; i < items.length; i++) {
      it = items[i];
      if (it.type === "panel") {
        var r = mapVenueRectScreen(it.rect, p);
        if (r[0] + r[2] < -20 || r[0] > W + 20 || r[1] + r[3] < -20 || r[1] > H + 20) continue;
        var rad = mapClamp(0.3 * p, 3, 16);
        ctx.save();
        mapRoundRect(ctx, r[0], r[1], r[2], r[3], rad);
        ctx.fillStyle = pal.dtEmpty;
        ctx.globalAlpha = 0.55;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.setLineDash([Math.max(4, 0.26 * p), Math.max(3, 0.18 * p)]);
        ctx.strokeStyle = pal.dtEmptyStroke;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
        var fs = mapClamp(0.5 * p, 10, 15);
        ctx.font = mapFont(fs, 800);
        ctx.fillStyle = pal.dtText;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(it.t || "", r[0] + fs * 0.55, r[1] + fs * 0.85);
        if (it.note) {
          ctx.font = mapFont(Math.max(8.5, fs * 0.62), 600);
          ctx.textAlign = "right";
          ctx.fillText(it.note, r[0] + r[2] - fs * 0.5, r[1] + fs * 0.85);
        }
      } else if (it.type === "inset") {
        var r2 = mapVenueRectScreen(it.rect, p);
        var rad2 = mapClamp(0.24 * p, 3, 12);
        ctx.save();
        mapRoundRect(ctx, r2[0], r2[1], r2[2], r2[3], rad2);
        ctx.fillStyle = pal.dtEmpty;
        ctx.fill();
        ctx.setLineDash([Math.max(3, 0.18 * p), Math.max(3, 0.14 * p)]);
        ctx.strokeStyle = pal.dtEmptyStroke;
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
        var ifs = mapClamp(Math.min(r2[2], r2[3]) * 0.24, 9, 15);
        ctx.font = mapFont(ifs, 700);
        ctx.fillStyle = pal.dtText;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(it.label || "", r2[0] + r2[2] / 2, r2[1] + r2[3] / 2);
      } else if (it.type === "link") {
        var pts = it.pts;
        ctx.save();
        ctx.strokeStyle = pal.dtEmptyStroke;
        ctx.lineWidth = Math.max(2, (it.width || 0.8) * p);
        ctx.lineCap = "round";
        ctx.globalAlpha = 0.75;
        ctx.beginPath();
        for (var j = 0; j < pts.length; j++) {
          var q = mapTableToScreen(pts[j][0], pts[j][1]);
          if (j === 0) ctx.moveTo(q[0], q[1]); else ctx.lineTo(q[0], q[1]);
        }
        ctx.stroke();
        ctx.restore();
      } else if (it.type === "area") {
        var r3 = mapVenueRectScreen(it.rect, p);
        var rad3 = mapClamp(0.24 * p, 3, 12);
        ctx.save();
        mapRoundRect(ctx, r3[0], r3[1], r3[2], r3[3], rad3);
        ctx.fillStyle = pal.dtEmpty;
        ctx.globalAlpha = 0.7;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = pal.dtEmptyStroke;
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
        var afs = mapClamp(Math.min(0.48 * p, r3[3] * 0.3), 9, 13);
        ctx.font = mapFont(afs, 700);
        ctx.fillStyle = pal.dtText;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(mapFitText(ctx, it.t, r3[2] - afs), r3[0] + r3[2] / 2, r3[1] + r3[3] / 2);
      } else if (it.type === "text") {
        var q2 = mapTableToScreen(it.x, it.y);
        var tfs = mapClamp((it.size || 0.42) * p, 8.5, 13);
        ctx.font = mapFont(tfs, 700);
        ctx.fillStyle = pal.dtText;
        ctx.textAlign = it.align || "left";
        ctx.textBaseline = "top";
        ctx.fillText(it.t, q2[0], q2[1]);
      } else if (it.type === "pill") {
        var q3 = mapTableToScreen(it.x, it.y);
        var pfs = mapClamp((it.size || 0.42) * p, 8.5, 12);
        ctx.font = mapFont(pfs, 700);
        var tw = ctx.measureText(it.t).width;
        var padX = pfs * 0.55, padY = pfs * 0.32;
        var pw = tw + padX * 2, ph = pfs + padY * 2;
        mapRoundRect(ctx, q3[0], q3[1], pw, ph, 4);
        ctx.fillStyle = pal.dtEmpty;
        ctx.fill();
        ctx.strokeStyle = pal.dtEmptyStroke;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = pal.dtText;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(it.t, q3[0] + pw / 2, q3[1] + ph / 2 + pfs * 0.04);
      }
    }
  }

  function mapDrawVenue(ctx, W, H, pal) {
    var floor = mapFloor();
    var p = 20 * mapState.z;
    var b = floor.bounds;
    var g0 = mapTableToScreen(b[0], b[1]);
    var g1 = mapTableToScreen(b[2], b[3]);
    ctx.fillStyle = pal.ground;
    ctx.fillRect(g0[0], g0[1], g1[0] - g0[0], g1[1] - g0[1]);
    ctx.strokeStyle = pal.hallLine;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(g0[0] + 0.75, g0[1] + 0.75, g1[0] - g0[0] - 1.5, g1[1] - g0[1] - 1.5);
    mapDrawVenueContext(ctx, W, H, pal, floor, p);
    var blocks = floor.blocks, i;
    for (i = 0; i < blocks.length; i++) if (mapBlockInactive(blocks[i])) mapDrawVenueInactive(ctx, W, H, pal, blocks[i], p);
    for (i = 0; i < blocks.length; i++) if (!mapBlockInactive(blocks[i]) && blocks[i].booth) mapDrawVenueBooth(ctx, W, H, pal, blocks[i], p);
    for (i = 0; i < blocks.length; i++) if (!mapBlockInactive(blocks[i]) && !blocks[i].booth) mapDrawVenueHall(ctx, W, H, pal, blocks[i], p);
    // floor labels (pill tags, like the official guide's 東1F / 西1F / 南1F)
    for (i = 0; i < floor.floorLabels.length; i++) {
      var fl = floor.floorLabels[i];
      var q = mapTableToScreen(fl.x, fl.y);
      var fs = mapClamp(0.48 * p, 9, 14);
      ctx.font = mapFont(fs, 800);
      var tw = ctx.measureText(fl.t).width;
      var padX = fs * 0.55, padY = fs * 0.3;
      var pw = tw + padX * 2, ph = fs + padY * 2;
      ctx.fillStyle = pal.boxFill;
      ctx.strokeStyle = pal.hallLine;
      ctx.lineWidth = 1;
      mapRoundRect(ctx, q[0], q[1], pw, ph, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pal.boxText;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(fl.t, q[0] + pw / 2, q[1] + ph / 2 + fs * 0.04);
    }
    // 2F note (unused at C109)
    if (floor.label === "2F") {
      var n2 = mapTableToScreen(1.8, 9.2);
      var g1f = mapClamp(0.78 * p, 11, 20), g2f = mapClamp(0.52 * p, 9.5, 13.5);
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = pal.boxText;
      ctx.font = mapFont(g1f, 800);
      ctx.fillText("2F は C109 では未使用です", n2[0], n2[1]);
      ctx.fillStyle = pal.dtText;
      ctx.font = mapFont(g2f, 600);
      ctx.fillText("南2・南1・西2 にサークルや企業ブースの配置はありません。", n2[0], n2[1] + g1f * 1.55);
      ctx.fillText("サークルは 1F、企業ブースは 4F にあります。", n2[0], n2[1] + g1f * 1.55 + g2f * 1.6);
    }
    // 4F note (corporate booths only; circle halls are all on 1F)
    if (floor.label === "4F") {
      var n = mapTableToScreen(1.8, 9.2);
      var f1 = mapClamp(0.78 * p, 11, 20), f2 = mapClamp(0.52 * p, 9.5, 13.5);
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = pal.boxText;
      ctx.font = mapFont(f1, 800);
      if (mapHalls && mapHalls[BOOTH_HALL_ID]) {
        ctx.fillText("4F は企業ブース（南4・南3・西4・西3）", n[0], n[1]);
        ctx.fillStyle = pal.dtText;
        ctx.font = mapFont(f2, 600);
        ctx.fillText("南3・4 と 西3・4 は 1 つのマップ（c1）にまとまっています。", n[0], n[1] + f1 * 1.55);
        ctx.fillText("ブロックをクリックすると 4F 企業ブースマップが開きます。", n[0], n[1] + f1 * 1.55 + f2 * 1.6);
        ctx.fillText("サークルは 1F の 東123・東7・西12・南12 にあります。", n[0], n[1] + f1 * 1.55 + f2 * 3.2);
      } else {
        ctx.fillText("4F には C109 のサークル配置はありません", n[0], n[1]);
        ctx.fillStyle = pal.dtText;
        ctx.font = mapFont(f2, 600);
        ctx.fillText("西3・西4・南3・南4 は今回使用されていません。", n[0], n[1] + f1 * 1.55);
        ctx.fillText("サークルは 1F の 東123・東7・西12・南12 にあります。", n[0], n[1] + f1 * 1.55 + f2 * 1.6);
      }
    }
    // hovered block outline
    var hv = mapState.hover;
    if (hv && hv.venue && !mapState.dragging) {
      var hb = null;
      for (i = 0; i < blocks.length; i++) {
        var blk = blocks[i];
        if (hv.label && blk.label) { if (blk.label === hv.label) { hb = blk; break; } }
        else if (!hv.label && !blk.label && blk.id && blk.id === hv.hid) { hb = blk; break; }
      }
      if (hb) {
        var hr = mapVenueRectScreen(hb.rect, p);
        var hrad = mapClamp(0.3 * p, 3, 16);
        ctx.globalAlpha = 0.1;
        ctx.fillStyle = pal.hover;
        mapRoundRect(ctx, hr[0], hr[1], hr[2], hr[3], hrad);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = pal.hover;
        ctx.lineWidth = 2.5;
        mapRoundRect(ctx, hr[0] + 1.25, hr[1] + 1.25, hr[2] - 2.5, hr[3] - 2.5, hrad);
        ctx.stroke();
      }
    }
  }

  // ---------- minimap ----------
  function mapBuildMinimapBase(hall) {
    var b = hall.ovBounds;
    var bw = Math.max(1, b[2] - b[0]), bh = Math.max(1, b[3] - b[1]);
    var s = Math.min(186 / bw, 128 / bh);
    if (s <= 0) { mapState.minimapBase = null; return; }
    var cw = Math.max(20, Math.round(bw * s)), ch = Math.max(20, Math.round(bh * s));
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var cv = document.createElement("canvas");
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    var ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var pal = mapPalette();
    ctx.fillStyle = pal.minimapBg;
    ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = pal.ground;
    ctx.fillRect(0, 0, cw, ch);
    if (hall.isBooths) {
      for (var bi = 0; bi < BOOTHS.length; bi++) {
        var bb = BOOTHS[bi];
        ctx.fillStyle = mapBoothSectionFill(bb.section);
        ctx.globalAlpha = 0.95;
        ctx.fillRect((bb.x / 2 - b[0]) * s, (bb.y / 2 - b[1]) * s, Math.max(1, bb.w / 2 * s - 0.2), Math.max(1, bb.h / 2 * s - 0.2));
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = pal.hallLine;
      ctx.lineWidth = 1;
      ctx.strokeRect(0.5, 0.5, cw - 1, ch - 1);
      mapState.minimapBase = { cv: cv, w: cw, h: ch, dpr: dpr, s: s, bounds: b.slice() };
      return;
    }
    var dayIdx = MAP_HALL_ORDER.indexOf(hall.id);
    var occ = mapOcc[mapState.day][dayIdx];
    var slots = hall.slots;
    var dark = mapIsDark();
    for (var i = 0; i < slots.length; i++) {
      var g = slots[i];
      var ia = occ[i * 2], ib = occ[i * 2 + 1];
      var x = (g.obx / 2 - b[0]) * s, y = (g.oby / 2 - b[1]) * s;
      var w = Math.max(1, s - 0.25), h = Math.max(1, s - 0.25);
      if (ia >= 0 || ib >= 0) {
        if (mapState.showColor) {
          var c = CIRCLES[ia >= 0 ? ia : ib];
          ctx.fillStyle = genreColor(c.genre);
          ctx.globalAlpha = dark ? 0.75 : 0.65;
        } else {
          ctx.fillStyle = pal.minimapView;
          ctx.globalAlpha = 0.55;
        }
      } else {
        ctx.fillStyle = pal.minimapBox;
        ctx.globalAlpha = 0.9;
      }
      ctx.fillRect(x, y, w, h);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = pal.hallLine;
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, cw - 1, ch - 1);
    mapState.minimapBase = { cv: cv, w: cw, h: ch, dpr: dpr, s: s, bounds: b.slice() };
  }

  function mapBuildVenueMinimapBase() {
    var floor = mapFloor();
    var b = floor.bounds;
    var bw = Math.max(1, b[2] - b[0]), bh = Math.max(1, b[3] - b[1]);
    var s = Math.min(186 / bw, 128 / bh);
    if (s <= 0) { mapState.minimapBase = null; return; }
    var cw = Math.max(20, Math.round(bw * s)), ch = Math.max(20, Math.round(bh * s));
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var cv = document.createElement("canvas");
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    var ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var pal = mapPalette();
    ctx.fillStyle = pal.minimapBg;
    ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = pal.ground;
    ctx.fillRect(0, 0, cw, ch);
    var blocks = floor.blocks;
    for (var i = 0; i < blocks.length; i++) {
      var blk = blocks[i], r = blk.rect;
      var x = (r[0] - b[0]) * s, y = (r[1] - b[1]) * s, w = r[2] * s, h = r[3] * s;
      if (mapBlockInactive(blk)) {
        ctx.fillStyle = pal.minimapBox;
        ctx.globalAlpha = 0.7;
      } else {
        ctx.fillStyle = mapAreaStyle(blk.area).line;
        ctx.globalAlpha = 0.55;
      }
      ctx.fillRect(x, y, w, h);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = pal.hallLine;
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, cw - 1, ch - 1);
    mapState.minimapBase = { cv: cv, w: cw, h: ch, dpr: dpr, s: s, bounds: b.slice() };
  }

  function mapDrawMinimap() {
    if (!mapMinimapCanvas) return;
    if (mapIsVenue()) {
      if (!mapState.minimapBase) mapBuildVenueMinimapBase();
    } else {
      var hall = mapHall();
      if (!hall) return;
      if (!mapState.minimapBase) mapBuildMinimapBase(hall);
    }
    var base = mapState.minimapBase;
    if (!base) return;
    var cw = base.w, ch = base.h, dpr = base.dpr;
    var needW = Math.round(cw * dpr), needH = Math.round(ch * dpr);
    if (mapMinimapCanvas.width !== needW || mapMinimapCanvas.height !== needH) {
      mapMinimapCanvas.width = needW;
      mapMinimapCanvas.height = needH;
      mapMinimapCanvas.style.width = cw + "px";
      mapMinimapCanvas.style.height = ch + "px";
    }
    var ctx = mapMinimapCanvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(base.cv, 0, 0, cw, ch);
    var r0 = mapScreenToTable(0, 0), r1 = mapScreenToTable(mapState.w, mapState.h);
    var b = base.bounds;
    var x0 = (Math.min(r0[0], r1[0]) - b[0]) * base.s;
    var y0 = (Math.min(r0[1], r1[1]) - b[1]) * base.s;
    var x1 = (Math.max(r0[0], r1[0]) - b[0]) * base.s;
    var y1 = (Math.max(r0[1], r1[1]) - b[1]) * base.s;
    var pal = mapPalette();
    // clamp view rect to canvas for drawing
    var cx0 = Math.max(0, Math.min(cw, x0)), cy0 = Math.max(0, Math.min(ch, y0));
    var cx1 = Math.max(0, Math.min(cw, x1)), cy1 = Math.max(0, Math.min(ch, y1));
    if (cx1 > cx0 && cy1 > cy0) {
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = pal.minimapView;
      ctx.fillRect(cx0, cy0, cx1 - cx0, cy1 - cy0);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = pal.minimapView;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx0 + 0.75, cy0 + 0.75, Math.max(1, cx1 - cx0 - 1.5), Math.max(1, cy1 - cy0 - 1.5));
    }
    ctx.globalAlpha = 1;
  }

  function mapPositionPopup() {
    if (!mapState.selId || !mapPopup || mapPopup.hidden) return;
    var sb = mapSelScreenBox();
    if (!sb) return;
    var W = mapState.w, H = mapState.h;
    if (!mapState.popupW || !mapState.popupH) {
      mapState.popupW = mapPopup.offsetWidth || 312;
      mapState.popupH = mapPopup.offsetHeight || 170;
    }
    var pw = mapState.popupW, ph = mapState.popupH;
    var left = sb.cx + 16;
    if (left + pw > W - 8) left = sb.cx - pw - 16;
    left = mapClamp(left, 8, Math.max(8, W - pw - 8));
    var top = sb.cy - ph * 0.35;
    top = mapClamp(top, 8, Math.max(8, H - ph - 8));
    // keep clear of the minimap and zoom controls
    var ex = [];
    if (mapMinimap && mapMinimap.offsetWidth) ex.push(mapMinimap);
    var zoomBox = mapStage.querySelector(".map-zoom");
    if (zoomBox && zoomBox.offsetWidth) ex.push(zoomBox);
    var hitsUI = function (l, t) {
      for (var i = 0; i < ex.length; i++) {
        var e = ex[i], ex0 = e.offsetLeft, ey0 = e.offsetTop, ew = e.offsetWidth, eh = e.offsetHeight;
        if (l < ex0 + ew + 6 && l + pw > ex0 - 6 && t < ey0 + eh + 6 && t + ph > ey0 - 6) return e;
      }
      return null;
    };
    var hitEl = hitsUI(left, top);
    if (hitEl) {
      var t2 = hitEl.offsetTop - ph - 10;
      var l2 = hitEl.offsetLeft - pw - 10;
      if (t2 >= 8 && !hitsUI(left, t2)) top = t2;
      else if (l2 >= 8 && !hitsUI(l2, top)) left = l2;
      else if (t2 >= 8 && hitEl.offsetLeft > W * 0.6) top = t2;
    }
    mapPopup.style.transform = "translate(" + Math.round(left) + "px," + Math.round(top) + "px)";
  }

  // ---------- popup / tooltip / legend ----------
  function mapPreviewImages(c) {
    var out = [], lists = [c.images.web || [], c.images.paper || []];
    for (var k = 0; k < lists.length && !out.length; k++) {
      for (var i = 0; i < lists[k].length && out.length < 2; i++) if (hasImg(lists[k][i])) out.push(lists[k][i]);
    }
    return out;
  }

  function mapRenderPopup(c) {
    var imgs = mapPreviewImages(c);
    var thumbs = "";
    if (imgs.length) {
      thumbs += '<div class="mp-thumbs' + (imgs.length > 1 ? " two" : "") + '">';
      for (var i = 0; i < imgs.length; i++) {
        thumbs += '<div class="mp-thumb"><img src="data/' + esc(imgs[i].file) + '" alt="" loading="lazy" decoding="async"></div>';
      }
      thumbs += "</div>";
    } else {
      thumbs = '<div class="mp-thumbs"><div class="mp-thumb">画像なし</div></div>';
    }
    var on = favs.has(c.id);
    var badges = (c.is2sp ? '<span class="mp-badge two">2SP</span>' : "") + (c.isNew ? '<span class="mp-badge new">新刊</span>' : "");
    return '<button class="map-popup-close" type="button" data-mp-close aria-label="閉じる">✕</button>' +
      '<div class="mp-head">' + thumbs +
        '<div class="mp-body">' +
          '<div class="mp-space">' + esc(DAY_WEEK[c.day.num] + " " + spaceShort(c)) + badges + "</div>" +
          '<div class="mp-name">' + esc(c.name || "（無名）") + "</div>" +
          (c.author ? '<div class="mp-author">作：' + esc(c.author) + "</div>" : "") +
          '<span class="mp-genre"><span class="swatch" style="background:' + genreColor(c.genre) + '"></span><span class="mp-gname">' + esc(c.genre) + "</span></span>" +
        "</div>" +
      "</div>" +
      '<div class="mp-actions">' +
        '<button class="btn primary small mp-detail" type="button" data-mp-detail>詳細を見る</button>' +
        '<button class="btn ghost small mp-fav' + (on ? " on" : "") + '" type="button" data-mp-fav aria-pressed="' + on + '">' + (on ? "★ お気に入り済み" : "☆ お気に入り") + "</button>" +
        '<button class="btn ghost small mp-list" type="button" data-mp-list>リストで見る</button>' +
      "</div>";
  }

  function mapRenderBoothPopup(b) {
    var sec = b._sec || boothSection(b.section);
    var thumb = b.image
      ? '<div class="mp-thumbs"><div class="mp-thumb"><img src="data/' + esc(b.image) + '" alt="" decoding="async"></div></div>'
      : '<div class="mp-thumbs"><div class="mp-thumb">画像なし</div></div>';
    return '<button class="map-popup-close" type="button" data-mp-close aria-label="閉じる">✕</button>' +
      '<div class="mp-head">' + thumb +
        '<div class="mp-body">' +
          '<div class="mp-space">' + esc("4F ・ " + sec.name + " ・ " + b.number) + '</div>' +
          '<div class="mp-name">' + esc(b.name || "（無名）") + "</div>" +
          '<span class="mp-genre"><span class="swatch" style="background:' + mapBoothLabelColor(b.section) + '"></span><span class="mp-gname">' + esc("企業ブース（" + sec.floorLabel + "）") + "</span></span>" +
        "</div>" +
      "</div>" +
      '<div class="mp-actions">' +
        '<button class="btn primary small mp-detail" type="button" data-mp-bdetail>詳細を見る</button>' +
        '<button class="btn ghost small mp-blist" type="button" data-mp-blist>ブース一覧で見る</button>' +
      "</div>";
  }

  function mapRefreshPopup() {
    if (mapState.selId == null) return;
    if (mapIsBoothHall()) {
      var b = boothById.get(mapState.selId);
      if (!b) { mapSelect(null, true); return; }
      mapPopup.innerHTML = mapRenderBoothPopup(b);
      mapState.popupW = 0; mapState.popupH = 0;
      mapPopup.hidden = false;
      mapPositionPopup();
      return;
    }
    var c = byId.get(mapState.selId);
    if (!c) { mapSelect(null, true); return; }
    mapPopup.innerHTML = mapRenderPopup(c);
    mapState.popupW = 0; mapState.popupH = 0;
    mapPopup.hidden = false;
    mapPositionPopup();
  }

  function mapSelect(id, noHash) {
    if (mapIsBoothHall()) {
      if (id != null && !boothById.has(id)) id = null;
      mapState.selId = id;
      mapHideTooltip();
      mapState.popupW = 0; mapState.popupH = 0;
      if (id == null) {
        mapPopup.hidden = true;
        mapPopup.innerHTML = "";
      } else {
        var b = boothById.get(id);
        mapPopup.innerHTML = mapRenderBoothPopup(b);
        mapPopup.hidden = false;
        mapState.popupW = mapPopup.offsetWidth || 312;
        mapState.popupH = mapPopup.offsetHeight || 170;
        mapPositionPopup();
      }
      mapInvalidate();
      if (!noHash && mapState.view === "map") mapSyncHash(true);
      return;
    }
    if (id != null && !byId.has(id)) id = null;
    mapState.selId = id;
    mapHideTooltip();
    mapState.popupW = 0; mapState.popupH = 0;
    if (id == null) {
      mapPopup.hidden = true;
      mapPopup.innerHTML = "";
    } else {
      var c = byId.get(id);
      mapPopup.innerHTML = mapRenderPopup(c);
      mapPopup.hidden = false;
      mapState.popupW = mapPopup.offsetWidth || 312;
      mapState.popupH = mapPopup.offsetHeight || 170;
      mapPositionPopup();
    }
    mapInvalidate();
    if (!noHash && mapState.view === "map") mapSyncHash(true);
  }

  function mapOnFavChanged(id, on) {
    if (mapState.selId !== id || mapPopup.hidden) return;
    var b = mapPopup.querySelector("[data-mp-fav]");
    if (!b) return;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
    b.textContent = on ? "★ お気に入り済み" : "☆ お気に入り";
  }

  function mapTooltipHTML(info) {
    var hall = mapHall();
    if (info.booth) {
      var b = BOOTHS[info.bi];
      if (!b) return "";
      var sec = b._sec || boothSection(b.section);
      var bthumb = b.image
        ? '<div class="tt-img"><img src="data/' + esc(b.image) + '" alt="" decoding="async"></div>'
        : '<div class="tt-img">画像なし</div>';
      return bthumb + '<div class="tt-body">' +
        '<div class="tt-name">' + esc(b.name || "（無名）") + "</div>" +
        '<div class="tt-meta"><span class="tt-space">' + esc("4F ・ " + sec.name + " ・ " + b.number) + "</span></div>" +
        '<div class="tt-genre">' + esc("企業ブース（" + sec.floorLabel + "）") + "</div>" +
        "</div>";
    }
    var g = hall.slots[info.si];
    var letter = info.half ? "b" : "a";
    if (info.idx < 0) {
      return '<div class="tt-empty"><b>空きスペース</b><div>' + esc(hall.name + " " + g.space + letter + " ・ サークルなし") + "</div></div>";
    }
    var c = CIRCLES[info.idx];
    var imgs = mapPreviewImages(c);
    var thumb;
    if (imgs.length === 1) thumb = '<div class="tt-img"><img src="data/' + esc(imgs[0].file) + '" alt=""></div>';
    else if (imgs.length > 1) {
      thumb = '<div class="tt-two">';
      for (var i = 0; i < imgs.length; i++) thumb += '<div class="tt-img"><img src="data/' + esc(imgs[i].file) + '" alt=""></div>';
      thumb += "</div>";
    } else thumb = '<div class="tt-img">画像なし</div>';
    var badges = (c.is2sp ? '<span class="badge two">2SP</span>' : "") + (c.isNew ? '<span class="badge new">新刊</span>' : "");
    return thumb + '<div class="tt-body">' +
      '<div class="tt-name">' + esc(c.name || "（無名）") + "</div>" +
      (c.author ? '<div class="tt-sub">作：' + esc(c.author) + "</div>" : "") +
      '<div class="tt-meta"><span class="tt-space">' + esc(DAY_WEEK[c.day.num] + " " + spaceShort(c)) + "</span>" + badges + "</div>" +
      '<div class="tt-genre">' + esc(c.genre) + "</div>" +
      "</div>";
  }

  function mapHideTooltip() {
    if (!mapTooltip || mapTooltip.hidden) { mapState.hoverKey = ""; mapState.tipKey = ""; return; }
    mapTooltip.hidden = true;
    mapTooltip.innerHTML = "";
    mapState.hoverKey = "";
    mapState.tipKey = "";
    mapState.tipW = 0; mapState.tipH = 0;
  }

  function mapPlaceTooltip(px, py, tw, th) {
    var W = mapState.w, H = mapState.h;
    var left = px + 16;
    if (left + tw > W - 8) left = px - tw - 16;
    left = mapClamp(left, 8, Math.max(8, W - tw - 8));
    var top = py + 18;
    if (top + th > H - 8) top = py - th - 14;
    top = mapClamp(top, 8, Math.max(8, H - th - 8));
    mapTooltip.style.transform = "translate(" + Math.round(left) + "px," + Math.round(top) + "px)";
  }

  function mapUpdateHover(px, py) {
    if (mapIsVenue()) {
      var vhit = mapVenueHitAt(px, py);
      var vkey = vhit ? ("venue:" + mapState.day + ":" + mapState.floor + ":" + vhit.key) : "";
      var vh = vhit ? { venue: true, hid: vhit.hid || null, label: vhit.label || null, inactive: !!vhit.inactive } : null;
      if (vkey !== mapState.hoverKey) {
        mapState.hoverKey = vkey;
        mapState.hover = vh;
        if (vhit && mapState.selId == null) {
          mapState.tipKey = vkey;
          mapTooltip.innerHTML = mapVenueTooltipHTML(vhit);
          mapTooltip.hidden = false;
          mapState.tipW = mapTooltip.offsetWidth || 220;
          mapState.tipH = mapTooltip.offsetHeight || 70;
        } else {
          mapHideTooltip();
        }
        mapInvalidate();
      }
      if (vhit) {
        if (!mapTooltip.hidden) mapPlaceTooltip(px, py, mapState.tipW || 220, mapState.tipH || 70);
        mapCanvas.style.cursor = vhit.inactive ? "" : "pointer";
      } else {
        mapHideTooltip();
        if (!mapState.dragging) mapCanvas.style.cursor = "";
      }
      return;
    }
    var hit = mapHitTest(px, py);
    var key = hit ? (hit.booth ? (mapState.day + ":" + mapState.hall + ":b:" + hit.id)
      : (mapState.day + ":" + mapState.hall + ":" + hit.si + ":" + hit.half + ":" + hit.idx)) : "";
    if (key !== mapState.hoverKey) {
      mapState.hoverKey = key;
      mapState.hover = hit;
      if (hit && mapState.selId == null) {
        mapState.tipKey = key;
        mapTooltip.innerHTML = mapTooltipHTML(hit);
        mapTooltip.hidden = false;
        mapState.tipW = mapTooltip.offsetWidth || 250;
        mapState.tipH = mapTooltip.offsetHeight || 90;
      } else {
        mapHideTooltip();
      }
      mapInvalidate();
    }
    if (hit) {
      if (mapState.selId == null && !mapTooltip.hidden) {
        mapPlaceTooltip(px, py, mapState.tipW || 250, mapState.tipH || 90);
      }
      mapCanvas.style.cursor = (hit.booth || hit.idx >= 0) ? "pointer" : "";
    } else {
      mapHideTooltip();
      if (!mapState.dragging) mapCanvas.style.cursor = "";
    }
  }

  function mapBuildLegend() {
    if (!mapLegendBody || mapState.legendBuilt) return;
    var gd = mapGenreData();
    mapLegendBody.innerHTML = '<div class="legend-note">ジャンルをクリックすると、そのジャンルを強調表示します（もう一度クリックで解除）。</div>';
    for (var i = 0; i < gd.order.length; i++) {
      (function (g) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "legend-item";
        b.dataset.genre = g;
        b.setAttribute("aria-pressed", "false");
        b.innerHTML = '<span class="swatch" style="background:' + genreColor(g) + '"></span><span class="lname">' + esc(g) + '</span><span class="lcount">' + fmt((META.counts.byGenre && META.counts.byGenre[g]) || 0) + "</span>";
        b.addEventListener("click", function () { mapSetFocusGenre(mapState.focusGenre === g ? "" : g); });
        mapLegendBody.appendChild(b);
      })(gd.order[i]);
    }
    mapState.legendBuilt = true;
  }

  function mapSetFocusGenre(g) {
    mapState.focusGenre = g || "";
    if (mapLegendBody) {
      var bs = mapLegendBody.querySelectorAll(".legend-item");
      for (var i = 0; i < bs.length; i++) bs[i].setAttribute("aria-pressed", String(bs[i].dataset.genre === mapState.focusGenre));
    }
    mapUpdateFocusBar();
    mapInvalidate();
  }
  function mapUpdateFocusBar() {
    if (!mapGenreFocusBar) return;
    if (!mapState.focusGenre) { mapGenreFocusBar.hidden = true; mapGenreFocusBar.innerHTML = ""; return; }
    mapGenreFocusBar.hidden = false;
    mapGenreFocusBar.innerHTML = "ジャンル強調: " + esc(mapState.focusGenre) + ' <button type="button" data-clear-focus aria-label="ジャンル強調を解除">解除</button>';
  }
  function mapUpdateEmphasisUI() {
    if (!mapEmphasisWrap) return;
    var any = hasAnyFilter() && !mapIsBoothHall();
    mapEmphasisWrap.hidden = !any;
    mapEmphasisText.textContent = "リストの絞り込みを強調（" + fmt(results.length) + "件）";
  }
  function mapOnResultsChanged() {
    if (mapState.view !== "map") return;
    mapUpdateEmphasisUI();
    mapRefreshPopup();
    mapInvalidate();
  }
  function mapOnThemeChanged() {
    if (!mapState || mapState.view !== "map") return;
    mapState.minimapBase = null;
    mapInvalidate();
  }

  // ---------- toolbar tabs / hint ----------
  function mapUpdateDayTabs() {
    mapDayTabs.innerHTML = "";
    for (var d = 1; d <= 3; d++) {
      (function (day) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "chip";
        b.setAttribute("aria-pressed", String(mapState.day === day));
        b.textContent = DAY_LABEL[day];
        b.addEventListener("click", function () { mapUserSetDayHall(day, mapState.hall); });
        mapDayTabs.appendChild(b);
      })(d);
    }
  }
  function mapUpdateHallTabs() {
    mapHallTabs.innerHTML = "";
    var b0 = document.createElement("button");
    b0.type = "button";
    b0.className = "chip";
    b0.setAttribute("data-hall", MAP_VENUE_HALL);
    b0.setAttribute("aria-pressed", String(mapState.hall === MAP_VENUE_HALL));
    b0.textContent = "全体";
    b0.title = "会場全体マップ（1F / 4F）";
    b0.addEventListener("click", function () { mapUserSetDayHall(mapState.day, MAP_VENUE_HALL); });
    mapHallTabs.appendChild(b0);
    var infos = (MAP_LAYOUT && MAP_LAYOUT.meta && MAP_LAYOUT.meta.halls) || [];
    for (var i = 0; i < infos.length; i++) {
      (function (info) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "chip";
        b.setAttribute("data-hall", info.id);
        b.setAttribute("aria-pressed", String(mapState.hall === info.id));
        b.textContent = info.name;
        b.title = info.area + "ホール";
        b.addEventListener("click", function () { mapUserSetDayHall(mapState.day, info.id); });
        mapHallTabs.appendChild(b);
      })(infos[i]);
    }
    if (mapHalls && mapHalls[BOOTH_HALL_ID]) {
      var bh = mapHalls[BOOTH_HALL_ID];
      var bb = document.createElement("button");
      bb.type = "button";
      bb.className = "chip chip-booth";
      bb.setAttribute("data-hall", BOOTH_HALL_ID);
      bb.setAttribute("aria-pressed", String(mapState.hall === BOOTH_HALL_ID));
      bb.textContent = "企業";
      bb.title = bh.displayName + "（4F：南3・4／西3・4）";
      bb.addEventListener("click", function () { mapUserSetDayHall(mapState.day, BOOTH_HALL_ID); });
      mapHallTabs.appendChild(bb);
    }
  }
  function mapUpdateFloorTabs() {
    if (!mapFloorTabs || !mapFloorGroup) return;
    mapFloorGroup.hidden = !mapIsVenue();
    if (!mapIsVenue()) return;
    mapFloorTabs.innerHTML = "";
    var order = ["1f", "2f", "4f"];
    for (var i = 0; i < order.length; i++) {
      (function (fid) {
        var f = VENUE_FLOORS[fid];
        var b = document.createElement("button");
        b.type = "button";
        b.className = "chip";
        b.setAttribute("data-floor", fid);
        b.setAttribute("aria-pressed", String(mapState.floor === fid));
        b.textContent = f.label;
        b.title = fid === "1f" ? "1F：C109 のサークルホール（東123・東7・西12・南12）"
          : fid === "2f" ? "2F：C109 では未使用（南2・南1・西2）"
          : (mapHalls && mapHalls[BOOTH_HALL_ID] ? "4F：企業ブース（南4・南3・西4・西3）" : "4F：C109 では未使用");
        b.addEventListener("click", function () { mapSetFloor(fid, true); });
        mapFloorTabs.appendChild(b);
      })(order[i]);
    }
  }
  function mapUpdateBlockSelect() {
    var hall = mapHall();
    mapBlockSelect.innerHTML = "";
    if (!hall) {
      // venue overview: no block list, show a short note instead
      if (mapBlockLabel) mapBlockLabel.hidden = true;
      mapBlockSelect.hidden = true;
      if (mapVenueNote) {
        mapVenueNote.hidden = false;
        var has4f = !!(mapHalls && mapHalls[BOOTH_HALL_ID]);
        mapVenueNote.textContent = mapState.floor === "4f"
          ? (has4f ? "4F の企業ブース（南4・南3・西4・西3）をクリックすると 4F マップが開きます" : "4F に C109 のサークル配置はありません")
          : mapState.floor === "2f"
          ? "2F は C109 では未使用です（南2・南1・西2）"
          : "ホールをクリックすると、そのホールのマップに移動します";
      }
      return;
    }
    if (hall.isBooths) {
      if (mapBlockLabel) mapBlockLabel.hidden = true;
      mapBlockSelect.hidden = true;
      if (mapVenueNote) {
        mapVenueNote.hidden = false;
        var secs = hall.sections || [], parts = [];
        for (var si = 0; si < secs.length; si++) parts.push(secs[si].floorLabel + "（" + secs[si].name + "） " + fmt(secs[si].count) + "社");
        mapVenueNote.textContent = parts.join(" ・ ") + " ／ 全3日開催 10:30〜17:00（3日目は16:00まで）";
      }
      return;
    }
    if (mapBlockLabel) mapBlockLabel.hidden = false;
    mapBlockSelect.hidden = false;
    if (mapVenueNote) { mapVenueNote.hidden = true; mapVenueNote.textContent = ""; }
    var ph = document.createElement("option");
    ph.value = "";
    ph.textContent = "ブロックを選択（" + hall.name + "）";
    mapBlockSelect.appendChild(ph);
    for (var i = 0; i < hall.blockList.length; i++) {
      var o = document.createElement("option");
      o.value = hall.blockList[i];
      o.textContent = hall.blockList[i] + " ブロック";
      mapBlockSelect.appendChild(o);
    }
    mapBlockSelect.value = "";
  }
  function mapUpdateHint() {
    if (!mapHint) return;
    var txt;
    if (mapIsVenue()) {
      var fl = mapFloor();
      var has4f = !!(mapHalls && mapHalls[BOOTH_HALL_ID]);
      txt = DAY_LABEL[mapState.day] + " ・ 会場全体（" + fl.label + "） ・ " +
        (mapState.floor === "4f"
          ? (has4f ? "4F 企業ブース：ブロックをクリックして 4F マップへ" : "C109 ではサークル配置なし")
          : mapState.floor === "2f"
          ? "2F は C109 では未使用です"
          : "ホールをクリックして移動");
    } else if (mapIsBoothHall()) {
      txt = DAY_LABEL[mapState.day] + " ・ 企業ブース（4F） ・ " + (mapState.mode === "overview" ? "全体マップ" : "詳細マップ");
    } else {
      var hall = mapHall();
      if (!hall) return;
      txt = DAY_LABEL[mapState.day] + " ・ " + hall.name + "ホール（1F） ・ " + (mapState.mode === "overview" ? "全体マップ" : "詳細マップ");
    }
    if (mapState.hintTxt !== txt) { mapState.hintTxt = txt; mapHint.textContent = txt; }
    mapUpdateActionUI();
  }

  // Context-sensitive controls: c1 (4F corporate booths) has no genre colours or
  // circle-filter emphasis, and its list button opens the booth list.
  function mapUpdateActionUI() {
    var booths = mapIsBoothHall();
    if (mapColorWrap) mapColorWrap.hidden = booths;
    if (mapLegend) mapLegend.hidden = booths;
    if (mapToListFilteredBtn) {
      mapToListFilteredBtn.textContent = booths ? "企業ブースをリストで表示" : "この日・ホールをリストで表示";
      mapToListFilteredBtn.title = booths ? "4F の企業ブースリストを表示" : "この開催日・ホールでリストを絞り込んで表示";
    }
  }

  // ---------- view switching / hashing ----------
  function mapHash(day, hall, selId, modalId, bmodalId) {
    var h = "#map/day=" + day + "/hall=" + hall;
    if (hall === MAP_VENUE_HALL && mapState && mapState.floor && mapState.floor !== "1f") h += "/floor=" + mapState.floor;
    if (selId != null) h += "/s=" + selId;
    if (modalId != null) h += "/c=" + modalId;
    if (bmodalId != null) h += "/b=" + bmodalId;
    return h;
  }
  function mapSyncHash(replace) {
    if (mapState.view !== "map") return;
    var h = mapHash(mapState.day, mapState.hall, mapState.selId, modalOpen ? currentId : null, boothModalOpen ? currentBoothId : null);
    if (location.hash === h) return;
    try {
      var url = location.pathname + location.search + h;
      if (replace) history.replaceState(null, "", url);
      else history.pushState(null, "", url);
    } catch (e) {}
  }
  function mapParseHash(h) {
    if (!h || h.indexOf("#map") !== 0) return null;
    var parts = h.slice(1).split("/");
    if (parts[0] !== "map") return null;
    var day = 0, hall = "", selId = null, modId = null, bmodId = null, floor = "";
    for (var i = 1; i < parts.length; i++) {
      var eq = parts[i].indexOf("=");
      if (eq < 0) continue;
      var k = parts[i].slice(0, eq), v = parts[i].slice(eq + 1);
      try { v = decodeURIComponent(v); } catch (e) {}
      if (k === "day") day = parseInt(v, 10) || 0;
      else if (k === "hall") hall = v;
      else if (k === "floor") floor = String(v).toLowerCase();
      else if (k === "s") selId = /^\d+$/.test(v) ? Number(v) : null;
      else if (k === "c") modId = /^\d+$/.test(v) ? Number(v) : null;
      else if (k === "b") bmodId = /^\d+$/.test(v) ? Number(v) : null;
    }
    if (floor !== "1f" && floor !== "2f" && floor !== "4f") floor = "";
    return { day: day, hall: hall, selId: selId, modalId: modId, bmodId: bmodId, floor: floor };
  }

  // Three views: "list" (circle list), "booths" (4F corporate booth list), "map".
  function mapSetViewUI(view) {
    var isMap = view === "map", isBooths = view === "booths", isList = !isMap && !isBooths;
    mapView.hidden = !isMap;
    filtersSection.hidden = !isList;
    listView.hidden = !isList;
    if (boothView) boothView.hidden = !isBooths;
    if (siteFooter) siteFooter.hidden = isMap;
    viewMapBtn.setAttribute("aria-pressed", String(isMap));
    viewListBtn.setAttribute("aria-pressed", String(isList));
    if (viewBoothBtn) viewBoothBtn.setAttribute("aria-pressed", String(isBooths));
    if (favFilterBtn) favFilterBtn.hidden = isBooths;
  }

  // The top search box targets whichever list is visible.
  function syncSearchBox() {
    if (!searchInput) return;
    var inBooths = mapState.view === "booths";
    searchInput.placeholder = inBooths ? SEARCH_PH_BOOTH : SEARCH_PH_CIRCLE;
    searchInput.setAttribute("aria-label", inBooths ? "企業ブース検索" : "検索");
    searchInput.value = inBooths ? boothState.q : state.q;
    if (searchClear) searchClear.hidden = !searchInput.value;
  }

  function clearMapTransient() {
    mapState.dragging = false;
    mapState.selId = null;
    mapState.hover = null;
    mapState.hoverKey = "";
    mapState.tipKey = "";
    mapState.popupW = 0; mapState.popupH = 0;
    if (mapPopup) { mapPopup.hidden = true; mapPopup.innerHTML = ""; }
    if (mapTooltip) { mapTooltip.hidden = true; mapTooltip.style.transform = "translate(-9999px,-9999px)"; }
    if (mapCanvas) {
      mapCanvas.classList.remove("dragging");
      mapCanvas.style.cursor = "";
    }
  }

  function mapEnterUI() {
    if (!mapEnsure()) return false;
    if (mapState.view === "map") return true;
    if (mapState.view === "list") mapState.listScroll = scrollPos();
    else if (mapState.view === "booths") {
      boothState.scroll = scrollPos();
      silentCloseBoothModal();
    }
    mapState.view = "map";
    mapSetViewUI("map");
    window.scrollTo(0, 0);
    mapState.w = 0; mapState.h = 0; // force fresh measurement / fit on first show
    mapState.isFit = true;
    mapResize();
    mapUpdateDayTabs();
    mapUpdateHallTabs();
    mapUpdateFloorTabs();
    mapUpdateBlockSelect();
    mapUpdateEmphasisUI();
    mapUpdateFocusBar();
    mapBuildLegend();
    mapUpdateHint();
    mapInvalidate();
    return true;
  }

  function mapShowListUI(restoreScroll) {
    var wasMap = mapState.view === "map";
    var wasBooths = mapState.view === "booths";
    if (wasBooths) boothState.scroll = scrollPos();
    mapState.view = "list";
    clearMapTransient();
    mapSetViewUI("list");
    syncSearchBox();
    if (wasMap && restoreScroll && mapState.listScroll != null) window.scrollTo(0, mapState.listScroll);
  }

  // Enter the 4F corporate booth list view (from circle list, map, or hash routing).
  function boothEnterUI() {
    if (!BOOTHS.length) return false;
    if (mapState.view === "booths") return true;
    if (mapState.view === "list") mapState.listScroll = scrollPos();
    else if (mapState.view === "map") clearMapTransient();
    mapState.view = "booths";
    mapSetViewUI("booths");
    syncSearchBox();
    window.scrollTo(0, boothState.scroll || 0);
    return true;
  }
  function boothOpenListView(pushHash) {
    if (!boothEnterUI()) return;
    if (pushHash) {
      try { history.pushState(null, "", location.pathname + location.search + "#booths"); } catch (e) {}
    }
  }
  function boothGoList() {
    if (mapState.view !== "booths") return;
    if (boothModalOpen) silentCloseBoothModal();
    boothState.scroll = scrollPos();
    mapState.view = "list";
    mapSetViewUI("list");
    syncSearchBox();
    try { history.pushState(null, "", location.pathname + location.search); } catch (e) {}
    if (mapState.listScroll != null) window.scrollTo(0, mapState.listScroll);
  }

  function mapSetDayHall(day, hall, fromUI) {
    if (hall !== MAP_VENUE_HALL && (!mapHalls || !mapHalls[hall])) return;
    day = mapClamp(Number(day) || 1, 1, 3);
    var changed = mapState.day !== day || mapState.hall !== hall;
    if (changed && hall === MAP_VENUE_HALL && mapState.hall !== MAP_VENUE_HALL) {
      mapState.floor = mapState.hall === BOOTH_HALL_ID ? "4f" : "1f";
    }
    if (changed && hall === BOOTH_HALL_ID) mapState.floor = "4f";
    mapState.day = day; mapState.hall = hall;
    if (hall === MAP_VENUE_HALL) mapState.lastDay = day;
    else if (hall !== BOOTH_HALL_ID) mapState.lastHall = hall;
    if (changed) {
      if (mapState.selId != null) mapSelect(null, true);
      mapState.hover = null; mapState.hoverKey = ""; mapHideTooltip();
      mapState.minimapBase = null;
      mapUpdateDayTabs(); mapUpdateHallTabs(); mapUpdateFloorTabs(); mapUpdateBlockSelect(); mapUpdateEmphasisUI();
      mapFit();
      mapUpdateHint(); mapInvalidate();
    }
    if (fromUI) mapSyncHash(true);
  }
  function mapUserSetDayHall(day, hall) {
    mapSetDayHall(day, hall, true);
  }
  // Switch between 1F / 4F in the whole-venue overview.
  function mapSetFloor(fid, fromUI) {
    if (!VENUE_FLOORS[fid] || !mapIsVenue()) return;
    if (mapState.floor !== fid) {
      mapState.floor = fid;
      mapState.hover = null; mapState.hoverKey = ""; mapHideTooltip();
      mapState.minimapBase = null;
      mapUpdateFloorTabs(); mapUpdateBlockSelect();
      mapFit();
      mapUpdateHint(); mapInvalidate();
    }
    if (fromUI) mapSyncHash(true);
  }

  function mapFocusCircle(c, noHash) {
    var feat = mapFeatOf(c);
    if (!feat || !feat.hall) return false;
    mapState.day = feat.day; mapState.hall = feat.hall; mapState.floor = "1f";
    mapState.lastDay = feat.day; mapState.lastHall = feat.hall;
    mapState.minimapBase = null;
    mapUpdateDayTabs(); mapUpdateHallTabs(); mapUpdateFloorTabs(); mapUpdateBlockSelect(); mapUpdateEmphasisUI();
    mapState.mode = "detail";
    var lim = mapZLimits("detail");
    mapState.z = mapClamp(FOCUS_Z, Math.max(lim.min, 1.6), lim.max);
    var r = mapCircleSelRect(c, "detail");
    if (r) { mapState.tx = r[0] + r[2] / 2; mapState.ty = r[1] + r[3] / 2; }
    mapState.isFit = false;
    mapState.camReady = true;
    mapState.hover = null; mapHideTooltip();
    mapClampCamera();
    mapSelect(c.id, true);
    mapUpdateHint();
    mapInvalidate();
    if (!noHash) mapSyncHash(true);
    return true;
  }

  // Focus a corporate booth on the c1 (4F) map in detail mode.
  function mapFocusBooth(b, noHash, day) {
    if (!b) return false;
    mapState.hall = BOOTH_HALL_ID; mapState.floor = "4f";
    if (day >= 1 && day <= 3) { mapState.day = day; mapState.lastDay = day; }
    mapState.minimapBase = null;
    mapUpdateDayTabs(); mapUpdateHallTabs(); mapUpdateFloorTabs(); mapUpdateBlockSelect(); mapUpdateEmphasisUI();
    mapState.mode = "detail";
    var lim = mapZLimits("detail");
    mapState.z = mapClamp(FOCUS_Z, Math.max(lim.min, 1.6), lim.max);
    var r = mapBoothTableRect(b);
    mapState.tx = r[0] + r[2] / 2; mapState.ty = r[1] + r[3] / 2;
    mapState.isFit = false;
    mapState.camReady = true;
    mapState.hover = null; mapState.hoverKey = ""; mapHideTooltip();
    mapClampCamera();
    mapSelect(b.id, true);
    mapUpdateHint();
    mapInvalidate();
    if (!noHash) mapSyncHash(true);
    return true;
  }

  // Entry points used by booth list / booth modal / top view switch.
  function openMapForBooths(opts) {
    opts = opts || {};
    if (!BOOTHS.length || !mapEnsure()) return;
    var wasMap = mapState.view === "map";
    var b = opts.boothId != null ? boothById.get(opts.boothId) : null;
    if (opts.fromModal && boothModalOpen) silentCloseBoothModal();
    if (modalOpen) silentCloseCircleModal();
    if (!mapEnterUI()) return;
    if (b) {
      mapFocusBooth(b, true);
    } else {
      var wasBoothHall = mapState.hall === BOOTH_HALL_ID;
      mapState.hall = BOOTH_HALL_ID; mapState.floor = "4f";
      mapUpdateDayTabs(); mapUpdateHallTabs(); mapUpdateFloorTabs(); mapUpdateBlockSelect(); mapUpdateEmphasisUI();
      if (!wasBoothHall || !mapState.camReady) {
        mapState.minimapBase = null;
        if (mapState.selId != null) mapSelect(null, true);
        mapFit();
      }
      mapUpdateHint(); mapInvalidate();
    }
    var replace;
    if (opts.fromModal) replace = wasMap;
    else if (opts.push) replace = false;
    else replace = true;
    mapSyncHash(replace);
  }

  // Entry points used by list cards / modal / top view switch
  function openMapForCircle(id, opts) {
    opts = opts || {};
    var c = byId.get(id);
    if (!c) return;
    if (!mapEnsure()) return;
    var wasMap = mapState.view === "map";
    if (opts.fromModal && modalOpen) {
      // close the modal silently; we are navigating into the map
      modalOpen = false;
      currentId = null;
      modal.hidden = true;
      document.body.style.overflow = "";
      lastFocus = null;
    }
    if (!mapEnterUI()) return;
    mapFocusCircle(c, true);
    mapUpdateHint();
    mapInvalidate();
    var replace;
    if (opts.fromModal) replace = wasMap;
    else if (opts.push) replace = false;
    else replace = true;
    mapSyncHash(replace);
  }

  function openMapDefault(opts) {
    opts = opts || {};
    if (!mapEnsure()) return;
    if (mapState.view === "map") return;
    var day = state.day || mapState.lastDay || 1;
    var hall = mapState.lastHall || "e123";
    if (state.hall) {
      if (!mapHalls[hall] || mapHalls[hall].area !== state.hall) {
        hall = MAP_HALL_AREA_FIRST[state.hall] || hall;
      }
    }
    if (!mapHalls[hall]) hall = "e123";
    if (!mapEnterUI()) return;
    var changed = mapState.day !== day || mapState.hall !== hall;
    mapState.day = day; mapState.hall = hall; mapState.floor = "1f";
    mapState.lastDay = day; mapState.lastHall = hall;
    mapUpdateDayTabs(); mapUpdateHallTabs(); mapUpdateFloorTabs(); mapUpdateBlockSelect(); mapUpdateEmphasisUI();
    if (changed || !mapState.camReady) {
      mapState.minimapBase = null;
      if (mapState.selId != null) mapSelect(null, true);
      mapFit();
    }
    mapUpdateHint(); mapInvalidate();
    mapSyncHash(!(opts.push === true));
  }

  function mapGoList(filterDayHall) {
    if (filterDayHall) {
      var hall = mapHall();
      if (hall && hall.isBooths) {
        boothOpenListView(true);
        return;
      }
      state.day = mapState.day;
      state.hall = hall ? hall.area : "";
      state.block = "";
      refreshAll();
    }
    mapShowListUI(true);
    try { history.pushState(null, "", location.pathname + location.search); } catch (e) {}
    if (filterDayHall) window.scrollTo(0, 0);
  }

  // Switch to the booth list and scroll to / flash one booth (from the map popup).
  function revealBoothInList(id) {
    var b = boothById.get(id);
    if (!b) return;
    boothState.q = ""; boothState.section = ""; boothState.sort = "number";
    applyBoothFilters();
    if (!boothEnterUI()) return;
    if (searchInput) { searchInput.value = ""; }
    if (searchClear) searchClear.hidden = true;
    boothState.scroll = 0;
    try { history.pushState(null, "", location.pathname + location.search + "#booths"); } catch (e) {}
    window.scrollTo(0, 0);
    var card = boothGrid.querySelector('.booth-card[data-booth-id="' + id + '"]');
    if (card) {
      try { card.scrollIntoView({ block: "center", behavior: "auto" }); } catch (e) { try { card.scrollIntoView(); } catch (e2) {} }
      card.classList.remove("flash");
      void card.offsetWidth;
      card.classList.add("flash");
      window.setTimeout(function () { card.classList.remove("flash"); }, 1900);
    }
  }

  function revealCircleInList(id) {
    var c = byId.get(id);
    if (!c) return;
    state.q = ""; state.day = c.day.num; state.hall = c.hall; state.block = c.hall + "|" + c.block;
    state.genre = ""; state.sort = "space";
    for (var k in state.flags) state.flags[k] = false;
    searchInput.value = "";
    searchClear.hidden = true;
    refreshAll();
    mapShowListUI(false);
    try { history.pushState(null, "", location.pathname + location.search); } catch (e) {}
    window.scrollTo(0, 0);
    var pos = idToPos.get(id);
    if (pos != null) {
      while (rendered <= pos) loadMore();
      var card = grid.querySelector('.card[data-id="' + id + '"]');
      if (card) {
        try { card.scrollIntoView({ block: "center", behavior: "auto" }); } catch (e) { try { card.scrollIntoView(); } catch (e2) {} }
        card.classList.remove("flash");
        void card.offsetWidth;
        card.classList.add("flash");
        window.setTimeout(function () { card.classList.remove("flash"); }, 1900);
      }
    }
  }

  function mapFocusBlock(block) {
    var hall = mapHall();
    if (!hall || !block) return;
    var bb = hall.blockBounds[block];
    if (!bb) return;
    var bw = Math.max(0.5, bb[2] - bb[0]), bh = Math.max(0.5, bb[3] - bb[1]);
    var lim = mapZLimits("overview");
    var z = Math.min((mapState.w * 0.82) / (bw * 20), (mapState.h * 0.8) / (bh * 20));
    z = mapClamp(z, hall.zFit, Math.min(1.42, lim.max));
    mapState.mode = "overview";
    mapState.z = z;
    mapState.tx = (bb[0] + bb[2]) / 2;
    mapState.ty = (bb[1] + bb[3]) / 2;
    var ob = hall.ovBounds;
    mapState.isFit = Math.abs(z - hall.zFit) < 0.004 && Math.abs(mapState.tx - (ob[0] + ob[2]) / 2) < 0.01 && Math.abs(mapState.ty - (ob[1] + ob[3]) / 2) < 0.01;
    mapState.camReady = true;
    mapState.hover = null; mapState.hoverKey = ""; mapHideTooltip();
    if (mapState.selId != null) mapSelect(null, true);
    mapClampCamera();
    mapUpdateHint();
    mapInvalidate();
  }

  function mapPanPx(dx, dy) {
    var p = mapPxPerTable();
    mapState.tx += dx / p[0];
    mapState.ty += dy / p[1];
    mapState.isFit = false;
    mapState.hover = null; mapState.hoverKey = ""; mapHideTooltip();
    mapClampCamera();
    mapInvalidate();
  }
  function mapZoomCenter(factor) {
    var px = mapState.w / 2, py = mapState.h / 2;
    mapSetZoom(mapState.z * factor, px, py);
    mapUpdateHint();
  }

  function applyLocation() {
    var h = location.hash || "";
    var ml = mapParseHash(h);
    if (ml) {
      if (!mapEnsure() || !mapEnterUI()) {
        mapState.view = "list";
        mapSetViewUI("list");
        if (modalOpen) closeModal();
        return;
      }
      var locDay = ml.day, locHall = ml.hall, locFloor = "1f";
      if (locHall !== MAP_VENUE_HALL && !mapHalls[locHall]) {
        locHall = mapState.lastHall && mapHalls[mapState.lastHall] ? mapState.lastHall : "e123";
      }
      if (locHall === MAP_VENUE_HALL) locFloor = ml.floor || "1f";
      else if (locHall === BOOTH_HALL_ID) locFloor = "4f";
      if (!(locDay >= 1 && locDay <= 3)) locDay = mapState.lastDay || 1;
      var norm = locDay !== ml.day || locHall !== ml.hall ||
        (locHall === MAP_VENUE_HALL && (ml.floor || "1f") !== locFloor);
      var selC = null, selB = null;
      if (locHall === BOOTH_HALL_ID) {
        if (ml.selId != null) {
          if (boothById.has(ml.selId)) selB = boothById.get(ml.selId);
          else { ml.selId = null; norm = true; }
        }
      } else if (ml.selId != null && byId.has(ml.selId)) {
        selC = byId.get(ml.selId);
        var feat = mapFeatOf(selC);
        if (feat && feat.hall && (feat.hall !== locHall || feat.day !== locDay)) {
          locHall = feat.hall; locDay = feat.day; locFloor = "1f"; norm = true;
        }
      } else if (ml.selId != null) {
        ml.selId = null; norm = true;
      }
      if (locHall !== MAP_VENUE_HALL && locHall !== BOOTH_HALL_ID) locFloor = "1f";
      var changed = mapState.day !== locDay || mapState.hall !== locHall ||
        (locHall === MAP_VENUE_HALL && (mapState.hall !== MAP_VENUE_HALL || mapState.floor !== locFloor));
      if (selB && locHall === BOOTH_HALL_ID) {
        if (mapState.selId !== selB.id || changed || !mapState.camReady) {
          mapFocusBooth(selB, true, locDay);
        } else if (mapPopup.hidden) {
          mapSelect(selB.id, true);
        }
      } else if (selC && mapFeatOf(selC) && mapFeatOf(selC).hall === locHall) {
        if (mapState.selId !== selC.id || changed || !mapState.camReady) {
          mapFocusCircle(selC, true);
        } else if (mapPopup.hidden) {
          mapSelect(selC.id, true);
        }
      } else {
        if (changed) {
          mapState.day = locDay; mapState.hall = locHall;
          mapState.lastDay = locDay;
          if (locHall === MAP_VENUE_HALL || locHall === BOOTH_HALL_ID) mapState.floor = locFloor;
          else mapState.lastHall = locHall;
          mapState.minimapBase = null;
          mapState.hover = null; mapState.hoverKey = ""; mapHideTooltip();
          mapUpdateDayTabs(); mapUpdateHallTabs(); mapUpdateFloorTabs(); mapUpdateBlockSelect(); mapUpdateEmphasisUI();
          if (mapState.selId != null) mapSelect(null, true);
          mapFit();
          mapState.camReady = true;
        } else if (mapState.selId != null) {
          mapSelect(null, true);
        } else if (!mapState.camReady) {
          mapFit();
          mapState.camReady = true;
        }
      }
      mapUpdateHint();
      mapInvalidate();
      if (norm) mapSyncHash(true);
      if (ml.modalId != null && byId.has(ml.modalId) && locHall !== BOOTH_HALL_ID) {
        silentCloseBoothModal();
        if (!modalOpen || currentId !== ml.modalId) openModal(ml.modalId, mapCanvas);
      } else if (modalOpen) {
        closeModal();
      }
      if (ml.bmodId != null && boothById.has(ml.bmodId) && locHall === BOOTH_HALL_ID) {
        if (!boothModalOpen || currentBoothId !== ml.bmodId) openBoothModal(ml.bmodId, mapCanvas);
      } else if (boothModalOpen) {
        silentCloseBoothModal();
      }
      return;
    }
    // ---------- booth list view (#booths, #booths/b=<id>, #b=<id>) ----------
    var mbm = /^#booths(?:\/b=(\d+))?$/.exec(h);
    var mb1 = /^#b=(\d+)$/.exec(h);
    if ((mbm || mb1) && BOOTHS.length) {
      if (!boothEnterUI()) return;
      var bid = mbm && mbm[1] ? Number(mbm[1]) : (mb1 ? Number(mb1[1]) : null);
      if (modalOpen) closeModal();
      if (bid != null && boothById.has(bid)) {
        if (!boothModalOpen || currentBoothId !== bid) openBoothModal(bid);
      } else if (boothModalOpen) {
        silentCloseBoothModal();
      }
      return;
    }
    // ---------- list view (optionally with #c=<id> modal) ----------
    if (mapState.view === "map") mapShowListUI(true);
    else if (mapState.view === "booths") {
      boothState.scroll = scrollPos();
      mapState.view = "list";
      mapSetViewUI("list");
      syncSearchBox();
      if (mapState.listScroll != null) window.scrollTo(0, mapState.listScroll);
    }
    if (boothModalOpen) silentCloseBoothModal();
    var m = /^#c=(\d+)$/.exec(h);
    if (m) {
      var id = Number(m[1]);
      if (byId.has(id)) {
        if (!modalOpen || currentId !== id) openModal(id);
        return;
      }
    }
    if (modalOpen) closeModal();
  }

  // ---------- map events ----------
  var mapPtrs = new Map();
  var mapDrag = null;
  var mapPinch = null;

  function mapEventPos(e) {
    var r = mapCanvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function mapHandleClick(px, py) {
    if (mapIsVenue()) {
      // In the whole-venue overview, clicking an active hall opens that hall.
      var vhit = mapVenueHitAt(px, py);
      if (vhit && !vhit.inactive && vhit.hid) mapUserSetDayHall(mapState.day, vhit.hid);
      return;
    }
    var hit = mapHitTest(px, py);
    if (hit && hit.booth) {
      if (mapState.selId !== hit.id) mapSelect(hit.id);
    } else if (hit && hit.idx >= 0) {
      var c = CIRCLES[hit.idx];
      if (mapState.selId !== c.id) mapSelect(c.id);
    } else if (mapState.selId != null) {
      mapSelect(null);
    }
  }

  mapCanvas.addEventListener("pointerdown", function (e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (mapState.view !== "map") return;
    var p = mapEventPos(e);
    try { mapCanvas.setPointerCapture(e.pointerId); } catch (err) {}
    mapPtrs.set(e.pointerId, { x: p.x, y: p.y });
    if (mapPtrs.size === 1) {
      mapDrag = { id: e.pointerId, startX: p.x, startY: p.y, lastX: p.x, lastY: p.y, moved: false };
      mapPinch = null;
    } else if (mapPtrs.size === 2) {
      var pts = [];
      mapPtrs.forEach(function (v) { pts.push(v); });
      var dx = pts[0].x - pts[1].x, dy = pts[0].y - pts[1].y;
      mapPinch = {
        d: Math.max(1, Math.sqrt(dx * dx + dy * dy)),
        mx: (pts[0].x + pts[1].x) / 2, my: (pts[0].y + pts[1].y) / 2
      };
      if (mapDrag) mapDrag.moved = true;
      mapState.dragging = true;
      mapCanvas.classList.add("dragging");
      mapHideTooltip();
    }
  });

  mapCanvas.addEventListener("pointermove", function (e) {
    if (mapState.view !== "map") return;
    var p = mapEventPos(e);
    var prev = mapPtrs.get(e.pointerId);
    if (prev) { prev.x = p.x; prev.y = p.y; }
    if (mapPinch && mapPtrs.size >= 2) {
      var pts = [];
      mapPtrs.forEach(function (v) { pts.push(v); });
      var dx = pts[0].x - pts[1].x, dy = pts[0].y - pts[1].y;
      var d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
      var mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
      var pp = mapPxPerTable();
      mapState.tx -= (mx - mapPinch.mx) / pp[0];
      mapState.ty -= (my - mapPinch.my) / pp[1];
      mapState.isFit = false;
      mapClampCamera();
      var nz = mapState.z * (d / mapPinch.d);
      mapPinch.d = d; mapPinch.mx = mx; mapPinch.my = my;
      mapSetZoom(nz, mx, my);
      return;
    }
    if (mapDrag && e.pointerId === mapDrag.id) {
      if (!mapDrag.moved) {
        if (Math.abs(p.x - mapDrag.startX) > 4 || Math.abs(p.y - mapDrag.startY) > 4) {
          mapDrag.moved = true;
          mapState.dragging = true;
          mapCanvas.classList.add("dragging");
          mapCanvas.style.cursor = "";
          mapHideTooltip();
        }
      }
      if (mapDrag.moved) {
        var pp2 = mapPxPerTable();
        mapState.tx -= (p.x - mapDrag.lastX) / pp2[0];
        mapState.ty -= (p.y - mapDrag.lastY) / pp2[1];
        mapState.isFit = false;
        mapState.hover = null; mapState.hoverKey = "";
        mapClampCamera();
        mapInvalidate();
      }
      mapDrag.lastX = p.x; mapDrag.lastY = p.y;
      return;
    }
    if (mapPtrs.size === 0 && e.pointerType !== "touch") {
      mapUpdateHover(p.x, p.y);
    }
  });

  function mapEndPointer(e, cancelled) {
    if (!mapPtrs.has(e.pointerId)) return;
    var p = mapEventPos(e);
    mapPtrs.delete(e.pointerId);
    try { mapCanvas.releasePointerCapture(e.pointerId); } catch (err) {}
    if (mapPinch) {
      if (mapPtrs.size < 2) {
        mapPinch = null;
        mapDrag = null;
        mapState.dragging = false;
        mapCanvas.classList.remove("dragging");
      }
      return;
    }
    if (mapDrag && e.pointerId === mapDrag.id) {
      var wasClick = !cancelled && !mapDrag.moved && e.type === "pointerup";
      mapDrag = null;
      mapState.dragging = false;
      mapCanvas.classList.remove("dragging");
      if (wasClick) {
        mapHandleClick(p.x, p.y);
        if (e.pointerType !== "touch" && mapState.selId == null) mapUpdateHover(p.x, p.y);
      } else if (e.pointerType !== "touch") {
        mapUpdateHover(p.x, p.y);
      }
    }
  }
  mapCanvas.addEventListener("pointerup", function (e) { mapEndPointer(e, false); });
  mapCanvas.addEventListener("pointercancel", function (e) { mapEndPointer(e, true); });
  mapCanvas.addEventListener("lostpointercapture", function (e) {
    if (mapPtrs.has(e.pointerId)) {
      mapPtrs.delete(e.pointerId);
      mapDrag = null; mapPinch = null; mapState.dragging = false;
      mapCanvas.classList.remove("dragging");
    }
  });
  mapCanvas.addEventListener("pointerleave", function () {
    if (mapPtrs.size > 0 || mapDrag) return;
    mapState.hover = null; mapState.hoverKey = "";
    mapHideTooltip();
    mapCanvas.style.cursor = "";
    mapInvalidate();
  });

  mapCanvas.addEventListener("wheel", function (e) {
    if (mapState.view !== "map") return;
    e.preventDefault();
    var p = mapEventPos(e);
    var dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= mapState.h;
    var factor = Math.exp(-dy * 0.0016);
    factor = mapClamp(factor, 0.45, 2.2);
    mapSetZoom(mapState.z * factor, p.x, p.y);
    mapUpdateHint();
  }, { passive: false });

  mapCanvas.addEventListener("dblclick", function (e) {
    e.preventDefault();
    var p = mapEventPos(e);
    if (mapIsVenue()) {
      var vhit = mapVenueHitAt(p.x, p.y);
      if (vhit && !vhit.inactive && vhit.hid) { mapUserSetDayHall(mapState.day, vhit.hid); return; }
      mapSetZoom(mapState.z * 1.6, p.x, p.y);
      mapUpdateHint();
      return;
    }
    var nz = mapState.mode === "overview" ? Math.max(mapState.z * 1.8, Z_OV_TO_DT + 0.05) : mapState.z * 1.6;
    mapSetZoom(nz, p.x, p.y);
    mapUpdateHint();
  });

  // minimap pan
  var miniDrag = false;
  function mapMiniToCenter(e) {
    var base = mapState.minimapBase;
    if (!base) return;
    var r = mapMinimapCanvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    var mx = (e.clientX - r.left) * (base.w / r.width);
    var my = (e.clientY - r.top) * (base.h / r.height);
    mapState.tx = base.bounds[0] + mx / base.s;
    mapState.ty = base.bounds[1] + my / base.s;
    mapState.isFit = false;
    mapState.hover = null; mapState.hoverKey = ""; mapHideTooltip();
    mapClampCamera();
    mapInvalidate();
  }
  mapMinimap.addEventListener("pointerdown", function (e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    miniDrag = true;
    try { mapMinimap.setPointerCapture(e.pointerId); } catch (err) {}
    mapMiniToCenter(e);
  });
  mapMinimap.addEventListener("pointermove", function (e) { if (miniDrag) mapMiniToCenter(e); });
  mapMinimap.addEventListener("pointerup", function () { miniDrag = false; });
  mapMinimap.addEventListener("pointercancel", function () { miniDrag = false; });

  // toolbar / overlay buttons
  mapZoomInBtn.addEventListener("click", function () { mapZoomCenter(1.4); });
  mapZoomOutBtn.addEventListener("click", function () { mapZoomCenter(1 / 1.4); });
  mapFitBtn.addEventListener("click", function () { mapFit(); mapUpdateHint(); });
  mapBackListBtn.addEventListener("click", function () { mapGoList(false); });
  mapToListFilteredBtn.addEventListener("click", function () { mapGoList(true); });
  viewMapBtn.addEventListener("click", function () { openMapDefault({ push: true }); });
  viewListBtn.addEventListener("click", function () {
    if (mapState.view === "map") mapGoList(false);
    else if (mapState.view === "booths") boothGoList();
  });
  if (viewBoothBtn) viewBoothBtn.addEventListener("click", function () {
    if (mapState.view === "booths") return;
    boothOpenListView(true);
  });

  mapBlockSelect.addEventListener("change", function () {
    var v = mapBlockSelect.value;
    // action menu: always return to the placeholder so the same block can be
    // picked again later
    mapBlockSelect.value = "";
    if (v) mapFocusBlock(v);
  });
  mapEmphasisToggle.addEventListener("change", function () {
    mapState.emphasis = mapEmphasisToggle.checked;
    mapUpdateEmphasisUI();
    mapInvalidate();
  });
  mapColorToggle.addEventListener("change", function () {
    mapState.showColor = mapColorToggle.checked;
    mapState.minimapBase = null;
    mapInvalidate();
  });
  mapGenreFocusBar.addEventListener("click", function (e) {
    if (e.target.closest("[data-clear-focus]")) mapSetFocusGenre("");
  });
  mapPopup.addEventListener("click", function (e) {
    var t;
    if ((t = e.target.closest("[data-mp-close]"))) { mapSelect(null); return; }
    if ((t = e.target.closest("[data-mp-fav]"))) { if (mapState.selId != null) toggleFav(mapState.selId); return; }
    if ((t = e.target.closest("[data-mp-detail]"))) { if (mapState.selId != null) openModal(mapState.selId, mapCanvas); return; }
    if ((t = e.target.closest("[data-mp-list]"))) { if (mapState.selId != null) revealCircleInList(mapState.selId); return; }
    if ((t = e.target.closest("[data-mp-bdetail]"))) { if (mapState.selId != null) openBoothModal(mapState.selId, mapCanvas); return; }
    if ((t = e.target.closest("[data-mp-blist]"))) { if (mapState.selId != null) revealBoothInList(mapState.selId); return; }
  });

  if ("ResizeObserver" in window) {
    try {
      new ResizeObserver(function () {
        if (mapState.view !== "map") return;
        mapResize();
        mapInvalidate();
      }).observe(mapStage);
    } catch (e) {}
  }
  window.addEventListener("resize", function () {
    if (mapState.view !== "map") return;
    mapResize();
    mapInvalidate();
  });
  if (window.matchMedia) {
    try {
      var darkMq = window.matchMedia("(prefers-color-scheme: dark)");
      if (darkMq.addEventListener) darkMq.addEventListener("change", mapOnThemeChanged);
      else if (darkMq.addListener) darkMq.addListener(mapOnThemeChanged);
    } catch (e) {}
  }

  // [[MAP-END]]

  // ---------- init ----------
  if ("scrollRestoration" in history) { try { history.scrollRestoration = "manual"; } catch (e) {} }
  initBoothsUI();
  refreshAll();
  syncSearchBox();
  applyLocation();
  window.addEventListener("popstate", applyLocation);
  window.addEventListener("hashchange", applyLocation);
})();
