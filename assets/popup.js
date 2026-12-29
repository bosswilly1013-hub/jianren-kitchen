/* 立體翻頁書（試做頁 /lab/popup/）。原生捲動驅動，不鎖捲動、不吸附。
   進度一律由各區塊在視窗中的位置換算（0 到 1），往回捲就反向，停手就停住。
   可調參數都在 PB 物件裡（也可在載入前用 window.POPUP_PARAMS 覆寫）。 */
(function () {
  "use strict";
  var PB = {
    s1Dist: 1.5,        // 門市立起這段多給的捲動距離，單位是視窗高度（1.5 = 多捲 1.5 個螢幕高）
    s1Scale: 0.74,       // 鏡頭拉遠時書本最小縮放（手機）
    s1StoreVh: 0.58,    // 門市立起時最多佔視窗高度的比例（桌機用來縮小書本）
    s1Spine: 0.44,      // 立起時書脊在畫面上的位置（視窗高度比例）
    s1FloorDeg: 58,     // 下頁攤平成「地面」的角度
    s1UpperDeg: 10,     // 上頁（首屏）往後仰的角度
    s1Yaw: -7,          // 立起時整本書微微側轉的角度（參考影片 2.3 秒的斜角）
    s1PopScale: 0.84,   // 門市立起時縮成多少（留出下頁紙邊，也讓後面的首屏露出來）
    s1SignZ: 0.07,      // 招牌往讀者凸出的距離（門市寬度比例）
    s1AwningZ: 0.05,    // 雨棚往讀者凸出的距離
    s1Persp: 2.0,       // 透視距離（視窗高度倍數，越小越誇張）
    s1Back: 1.25,
    s1BackWide: 3.2,    // 桌機（寬螢幕）往後推的倍數       // 立起時整本書往後推的距離（門市高度 × 地面角度換算的倍數）
    s1Phase: [0.0, 0.34, 0.1, 0.44, 0.62, 1.0], // 拉遠開始、拉遠完成、立起開始、立起完成、收合開始、收合完成（佔 s1Dist 的比例）
    posterDeg: 84,      // 雙海報摺起時每片的角度
    posterRange: [1.0, 0.5], // 區塊頂端從視窗 100% 位置走到 50% 位置時，海報從摺起到全平
    introLag: 0.25,     // 「高雄健康餐」文字比海報晚多少開始（進度比例）
    igDeg: 70,          // IG 手風琴每欄摺起角度
    igRange: [1.0, 0.45],
    newsDeg: 62,        // 最新消息卡片翻起角度
    newsRange: [1.0, 0.6],
    boxTilt: 26,        // 餐盒照片立起角度
    lidDeg: 118,        // 盒蓋沿後緣翻開角度
    boxRange: [1.0, 0.42], // 每張餐盒卡從視窗底部走到 42% 位置時跑完：立起 → 開蓋 → 回到原照
    boxStagger: 0.1,    // 桌機三欄同一排時，每張依序延遲
    restDeg: 5,         // 後段（問答、文章、訂餐）只留很輕的透視
    restRange: [1.0, 0.75]
  };
  var o = window.POPUP_PARAMS || {};
  for (var key in o) if (Object.prototype.hasOwnProperty.call(o, key)) PB[key] = o[key];
  // 手機縮短門市立起的捲動距離，讓「高雄健康餐」更早出現
  if (window.matchMedia && window.matchMedia("(max-width: 768px)").matches && o.s1Dist == null) PB.s1Dist = 0.28;
  window.PB = PB;

  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  function supports() {
    return !!(window.CSS && CSS.supports && CSS.supports("transform-style", "preserve-3d") && CSS.supports("position", "sticky") && window.requestAnimationFrame);
  }
  if ((mq && mq.matches) || !supports()) return;

  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var seg = function (p, a, b) { return clamp((p - a) / (b - a), 0, 1); };
  var ease = function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  var lerp = function (a, b, t) { return a + (b - a) * t; };

  var S = { on: false, vh: 0, vw: 0, items: [], restore: [], geo: [], dirty: false };

  function el(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }

  // ---------- 1. 首屏 → 門市立起 ----------
  var s1 = null;
  function buildS1() {
    var hero = document.querySelector(".hero2");
    var storeSec = document.querySelector(".split-hero-store");
    if (!hero || !storeSec) return;
    // 門市區塊若收在 details 裡，維持原位，不要抽到主視覺後面。
    if (storeSec.closest("details")) return;
    var wrap = el("div", "pb-s1"), stage = el("div", "pb-stage"), book = el("div", "pb-book");
    var up = el("div", "pb-up"), low = el("div", "pb-low"), pop = el("div", "pb-pop");
    var sheetU = el("div", "pb-sheet"), sheetL = el("div", "pb-sheet"), shadow = el("div", "pb-shadow");
    [sheetU, sheetL, shadow].forEach(function (x) { x.setAttribute("aria-hidden", "true"); });
    var poster = storeSec.querySelector(".store-poster");
    var posterSrc = poster ? poster.getAttribute("src") : "";
    // 招牌與雨棚：從門市實拍裁出來的近似分層（缺正式去背素材時的替代）
    function layer(cls, l, t, w, h) {
      var d = el("div", "pb-layer " + cls); d.setAttribute("aria-hidden", "true");
      d.style.left = l + "%"; d.style.top = t + "%"; d.style.width = w + "%"; d.style.height = h + "%";
      d.style.backgroundImage = "url(" + JSON.stringify(posterSrc) + ")";
      d.style.backgroundSize = (100 / w * 100) + "% " + (100 / h * 100) + "%";
      d.style.backgroundPosition = (l / (100 - w) * 100) + "% " + (t / (100 - h) * 100) + "%";
      return d;
    }
    var sign = layer("pb-sign", 7.2, 6.0, 44, 11.2);
    var awning = layer("pb-awning", 49.3, 44.6, 46.4, 5.4);
    var heroParent = hero.parentNode, heroNext = hero.nextSibling;
    var storeParent = storeSec.parentNode, storeNext = storeSec.nextSibling;
    var heroH = hero.offsetHeight, storeH = storeSec.offsetHeight;
    heroParent.insertBefore(wrap, hero);
    up.appendChild(hero); up.appendChild(sheetU);
    pop.appendChild(storeSec); pop.appendChild(sign); pop.appendChild(awning);
    low.appendChild(sheetL); low.appendChild(shadow); low.appendChild(pop);
    book.appendChild(low); book.appendChild(up);
    stage.appendChild(book); wrap.appendChild(stage);
    S.restore.push(function () {
      heroParent.insertBefore(hero, heroNext && heroNext.parentNode === heroParent ? heroNext : wrap);
      storeParent.insertBefore(storeSec, storeNext && storeNext.parentNode === storeParent ? storeNext : storeParent.firstChild);
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
    });
    replay(hero); replay(storeSec);
    s1 = { wrap: wrap, stage: stage, book: book, up: up, low: low, pop: pop, sign: sign, awning: awning, shadow: shadow, hero: hero, store: storeSec, vids: [].slice.call(wrap.querySelectorAll("video")), active: false, folded: false, heroH: heroH, storeH: storeH, last: -1 };
  }
  var vidOn = null;
  function setVideos(on) {
    if (!s1 || on === vidOn) return; vidOn = on;
    s1.vids.forEach(function (v) {
      if (on) { if (v.paused) { var p = v.play(); if (p && p.catch) p.catch(function () {}); } }
      else if (!v.paused) v.pause();
    });
  }
  function replay(scope) {
    scope.querySelectorAll("video").forEach(function (v) { if (v.paused) { var p = v.play(); if (p && p.catch) p.catch(function () {}); } });
  }
  function layoutS1() {
    if (!s1) return;
    var vh = S.vh, W = S.vw;
    // 先還原尺寸量測（不受變形影響）
    s1.heroH = s1.hero.offsetHeight; s1.storeH = s1.store.offsetHeight; s1.W = s1.store.offsetWidth;
    var contentH = s1.heroH + s1.storeH;
    var stageH = Math.min(vh, contentH);
    var D = Math.round(PB.s1Dist * vh);
    var tFinal = stageH - contentH;                 // 收合後：門市底邊貼齊畫面底邊，和原站捲到這裡的樣子一樣
    var tMid = Math.max(-s1.heroH, tFinal);         // 收合完成時：門市回到滿版
    var extra = tMid - tFinal;                      // 桌機門市比螢幕高，剩下的部分照一般捲動速度走
    s1.D = D; s1.tMid = tMid; s1.tFinal = tFinal; s1.extra = extra; s1.stageH = stageH; s1.contentH = contentH;
    s1.wrap.style.height = (stageH + D + extra) + "px";
    s1.stage.style.height = stageH + "px";
    s1.persp = Math.round(PB.s1Persp * vh);   // 透視寫在書本自己的 transform 裡，消失點在書脊
    s1.book.style.height = contentH + "px";
    s1.up.style.height = s1.heroH + "px";
    s1.low.style.top = s1.heroH + "px"; s1.low.style.height = s1.storeH + "px";
    s1.book.style.transformOrigin = "50% " + s1.heroH + "px";
    s1.sMid = Math.min(PB.s1Scale, (PB.s1StoreVh * vh) / s1.storeH, 1);
    var wide = W > vh;   // 桌機寬螢幕：門市照片很高，推遠一點、不側轉
    s1.back = wide ? PB.s1BackWide : PB.s1Back; s1.yaw = wide ? 0 : PB.s1Yaw;
    s1.last = -1;
  }
  function frameS1(top) {
    if (!s1) return;
    var s = -top;
    var near = !(s < -S.vh || s > s1.D + s1.extra + S.vh);
    setVideos(near && !s1.folded);
    if (!near) return;   // 不在畫面附近就不算（影片也先暫停，省 GPU）
    var sc = clamp(s, 0, s1.D + s1.extra);
    if (sc === s1.last) return; s1.last = sc;
    var u = clamp(sc / s1.D, 0, 1), ph = PB.s1Phase;
    var e1 = ease(seg(u, ph[0], ph[1])), e2 = ease(seg(u, ph[2], ph[3])), e3 = ease(seg(u, ph[4], ph[5]));
    var k = e1 * (1 - e3), stand = e2 * (1 - e3);
    var spineTarget = PB.s1Spine * s1.stageH;
    var tyPull = spineTarget - s1.heroH;            // 讓書脊落在畫面 s1Spine 的位置
    var ty = (1 - e3) * lerp(0, tyPull, e1) + e3 * s1.tMid;
    if (sc > s1.D) ty = s1.tMid - (sc - s1.D);
    var scale = lerp(1, s1.sMid, k);
    var active = k > 0.001 || stand > 0.001;
    if (active !== s1.active) { s1.active = active; s1.wrap.classList.toggle("pb-active", active); }
    var folded = k > 0.02;   // 書本在立體翻折中：影片暫停（iOS 上 3D 裡同時播兩支影片很吃記憶體）
    if (folded !== s1.folded) { s1.folded = folded; setVideos(!folded); }
    if (!active) {
      s1.book.style.transform = ty ? "translate3d(0," + ty.toFixed(1) + "px,0)" : "";
      s1.up.style.transform = s1.low.style.transform = s1.pop.style.transform = "";
      s1.sign.style.transform = s1.awning.style.transform = "";
      s1.shadow.style.opacity = 0;
      return;
    }
    var zBack = s1.back * s1.storeH * scale * Math.sin(PB.s1FloorDeg * Math.PI / 180) * k;   // 整本書往後推，門市立在前緣時不會貼到鏡頭
    s1.book.style.transform = "translate3d(0," + ty.toFixed(1) + "px,0) perspective(" + s1.persp + "px) translateZ(" + (-zBack).toFixed(1) + "px) rotateY(" + (s1.yaw * k).toFixed(2) + "deg) scale(" + scale.toFixed(4) + ")";
    s1.up.style.transform = "rotateX(" + (PB.s1UpperDeg * k).toFixed(2) + "deg)";
    s1.low.style.transform = "rotateX(" + (PB.s1FloorDeg * k).toFixed(2) + "deg)";
    s1.pop.style.transform = "rotateX(" + (-PB.s1FloorDeg * k * stand).toFixed(2) + "deg) scale(" + (1 - (1 - PB.s1PopScale) * stand).toFixed(4) + ")";
    var W = s1.W;
    s1.sign.style.transform = "translateZ(" + (PB.s1SignZ * W * stand).toFixed(1) + "px)";
    s1.awning.style.transform = "translateZ(" + (PB.s1AwningZ * W * stand).toFixed(1) + "px)";
    s1.sign.style.opacity = s1.awning.style.opacity = stand.toFixed(3);
    s1.shadow.style.opacity = (stand * 0.9).toFixed(3);
  }

  // ---------- 2–5. 依區塊在視窗中的位置換算進度 ----------
  function prog(rectTop, range) {
    var a = range[0] * S.vh, b = range[1] * S.vh;
    return clamp((a - rectTop) / (a - b), 0, 1);
  }
  function addItem(target, measure, fn) {
    S.items.push({ target: target, measure: measure, fn: fn, last: -1 });
  }
  function setT(e, t) { e.style.transform = t; }

  function buildSections() {
    var posters = document.querySelector(".cv-posters");
    if (posters && posters.closest("details")) posters = null;
    if (posters) {
      var figs = posters.querySelectorAll("figure");
      addItem(posters, posters, function (q) {
        var a = (1 - ease(q)) * PB.posterDeg;
        if (figs[0]) { figs[0].style.transformOrigin = "100% 50%"; setT(figs[0], a > 0.01 ? "rotateY(" + a.toFixed(2) + "deg)" : ""); }
        if (figs[1]) { figs[1].style.transformOrigin = "0% 50%"; setT(figs[1], a > 0.01 ? "rotateY(" + (-a).toFixed(2) + "deg)" : ""); }
      }, PB.posterRange);
    }
    var intro = document.querySelector(".home-intro");
    if (posters && intro) {
      addItem(intro, posters, function (q) {
        var t = seg(q, PB.introLag, 1);
        intro.style.opacity = t < 1 ? (0.15 + 0.85 * t).toFixed(3) : "";
        setT(intro, t < 1 ? "translate3d(0," + ((1 - ease(t)) * 18).toFixed(1) + "px,0)" : "");
      }, PB.posterRange);
    }
    var mosaic = document.querySelector(".ig-mosaic");
    if (mosaic && mosaic.closest("details")) mosaic = null;
    if (mosaic) {
      var lis = Array.prototype.slice.call(mosaic.children), geo = {};
      S.geo.push(function () { geo = {}; });
      addItem(mosaic, mosaic, function (q) {
        var a = (1 - ease(q)) * PB.igDeg;
        if (a < 0.01) { lis.forEach(function (li) { setT(li, ""); }); return; }
        if (!geo.lefts) {   // 位置只在重排時量一次，不在每格動畫裡讀版面
          geo.lefts = []; geo.offs = lis.map(function (li) { return li.offsetLeft; });
          geo.offs.forEach(function (x) { if (geo.lefts.indexOf(x) < 0) geo.lefts.push(x); });
          geo.lefts.sort(function (x, y) { return x - y; }); geo.w = lis[0].offsetWidth; geo.total = mosaic.clientWidth;
        }
        var lefts = geo.lefts, n = lefts.length, w = geo.w, total = geo.total;
        var wc = w * Math.cos(a * Math.PI / 180), C = (total - n * wc) / 2 - lefts[0];
        lis.forEach(function (li, j) {
          var off = geo.offs[j], i = lefts.indexOf(off);
          if (i % 2 === 0) { li.style.transformOrigin = "0 50%"; setT(li, "translate3d(" + (C + i * wc - (off - lefts[0])).toFixed(1) + "px,0,0) rotateY(" + a.toFixed(2) + "deg)"); }
          else { li.style.transformOrigin = "100% 50%"; setT(li, "translate3d(" + (C + (i + 1) * wc - (off - lefts[0] + w)).toFixed(1) + "px,0,0) rotateY(" + (-a).toFixed(2) + "deg)"); }
        });
      }, PB.igRange);
    }
    var newsCard = document.querySelector(".news-card");
    if (newsCard && newsCard.closest("details")) newsCard = null;
    if (newsCard) {
      newsCard.style.transformOrigin = "50% 100%";
      addItem(newsCard, newsCard.parentNode, function (q) {
        var a = (1 - ease(q)) * PB.newsDeg;
        setT(newsCard, a > 0.01 ? "rotateX(" + a.toFixed(2) + "deg)" : "");
      }, PB.newsRange);
    }
    var cards = document.querySelector(".home-fold") ? [] : document.querySelectorAll(".sig-grid > li");
    Array.prototype.forEach.call(cards, function (li, idx) {
      var ph = li.querySelector(".sig-photo"), img = ph && ph.querySelector("img");
      if (!ph || !img) return;
      var lid = el("span", "pb-lid"); lid.setAttribute("aria-hidden", "true"); ph.appendChild(lid);
      var cs = getComputedStyle(img); lid.style.borderRadius = cs.borderRadius;
      S.restore.push(function () { if (lid.parentNode) lid.parentNode.removeChild(lid); });
      var sameRow = null;
      S.geo.push(function () { sameRow = null; });
      addItem(li, li, function (q) {
        if (sameRow === null) { sameRow = 0; for (var j = 0; j < idx; j++) if (Math.abs(cards[j].offsetTop - li.offsetTop) < 4) sameRow++; }
        var qq = clamp(q * (1 + PB.boxStagger * 2) - sameRow * PB.boxStagger, 0, 1);
        var tilt = PB.boxTilt * ease(seg(qq, 0, 0.3)) * (1 - ease(seg(qq, 0.72, 1)));
        var open = ease(seg(qq, 0.3, 0.66));
        var lidOn = 1 - seg(qq, 0.62, 0.74);
        setT(img, tilt > 0.01 ? "rotateX(" + tilt.toFixed(2) + "deg)" : "");
        lid.style.opacity = lidOn < 1 ? lidOn.toFixed(3) : (qq > 0 || q > 0 ? "1" : "1");
        if (qq >= 0.74) lid.style.opacity = "0";
        // 盒蓋看不見時不留 3D 變形，免得一直佔著一個 GPU 圖層
        setT(lid, lid.style.opacity === "0" ? "" : "rotateX(" + tilt.toFixed(2) + "deg) translateZ(2px) rotateX(" + (-PB.lidDeg * open).toFixed(2) + "deg)");
        lid.style.visibility = lid.style.opacity === "0" ? "hidden" : "";
        lid.style.transformOrigin = "50% 0";
      }, PB.boxRange);
    });
    var rest = document.querySelector(".home-fold") ? [] : document.querySelectorAll(".sig .seo, .split-info > div, .order-band");
    Array.prototype.forEach.call(rest, function (r) {
      r.style.transformOrigin = "50% 0";
      addItem(r, r.parentNode === document.querySelector(".split-info") ? r.parentNode : r, function (q) {
        var a = (1 - ease(q)) * PB.restDeg;
        setT(r, a > 0.01 ? "perspective(900px) rotateX(" + a.toFixed(2) + "deg) translate3d(0," + ((1 - ease(q)) * 14).toFixed(1) + "px,0)" : "");
      }, PB.restRange);
    });
  }
  // addItem 的第四個參數（range）
  var _add = addItem;
  addItem = function (t, m, fn, range) { _add(t, m, fn); S.items[S.items.length - 1].range = range; };

  function readItems() {   // 先一次讀完所有位置，再一次寫入變形，避免讀寫交錯造成強制重排
    var out = [];
    for (var i = 0; i < S.items.length; i++) out.push(S.items[i].measure.getBoundingClientRect());
    return out;
  }
  function frameItems(rects) {
    for (var i = 0; i < S.items.length; i++) {
      var it = S.items[i];
      var r = rects[i];
      if (r.bottom < -S.vh * 0.5 || r.top > S.vh * 1.5) {           // 離開畫面：停止運算，但先把狀態定在端點
        var endQ = r.top > S.vh ? 0 : 1;
        if (it.last !== endQ) { it.last = endQ; it.fn(endQ); }
        continue;
      }
      var q = prog(r.top, it.range);
      if (Math.abs(q - it.last) < 0.0005) continue;
      it.last = q; it.fn(q);
    }
  }

  var ticking = false;
  function frame() {
    ticking = false; if (!S.on) return;
    if (S.dirty) { S.dirty = false; layoutS1(); S.geo.forEach(function (f) { f(); }); S.items.forEach(function (it) { it.last = -1; }); }
    var top = s1 ? s1.wrap.getBoundingClientRect().top : 0, rects = readItems();
    frameS1(top); frameItems(rects);
  }
  function request() { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }
  // 視窗高度用「網址列收起時的最大高度」（100lvh）量一次就固定。
  // iOS 往上滑時網址列會跑出來、觸發 resize 並改變 innerHeight；如果跟著重排，捲動區的總高度會在手指滑動中變來變去，
  // 捲動位置被推動 → 網址列又伸縮 → 又重排，畫面就卡住。所以只有寬度改變（轉向）才重排。
  var probe = null;
  function stableVh() {
    if (!probe) { probe = el("div"); probe.setAttribute("aria-hidden", "true"); probe.style.cssText = "position:absolute;left:0;top:0;width:1px;height:100vh;height:100lvh;visibility:hidden;pointer-events:none"; document.body.appendChild(probe); S.restore.push(function () { if (probe && probe.parentNode) probe.parentNode.removeChild(probe); probe = null; }); }
    return Math.max(probe.offsetHeight || 0, window.innerHeight);
  }
  function measure() {
    var nw = root.clientWidth;
    if (S.vw && nw === S.vw) return false;
    S.vw = nw; S.vh = stableVh(); return true;
  }
  function relayout(force) {
    if (!S.on) return;
    if (measure() || force) S.dirty = true;   // 重排延到下一個畫格統一做
    request();
  }

  function teardown() {
    S.on = false;
    root.classList.remove("pb-on");
    S.items.forEach(function (it) { it.fn(1); });
    if (s1) { vidOn = null; replay(s1.wrap); }
    document.querySelectorAll(".cv-posters figure, .ig-mosaic li, .news-card, .sig-photo img, .home-intro, .sig .seo, .split-info > div, .order-band").forEach(function (e) { e.style.transform = ""; e.style.opacity = ""; e.style.transformOrigin = ""; });
    S.restore.forEach(function (f) { try { f(); } catch (e) {} });
    S.restore = []; S.items = []; s1 = null;
  }

  function init() {
    try {
      buildS1();
      measure();
      buildSections();
      root.classList.add("pb-on");
      S.on = true;
      layoutS1();
      frame();
      window.addEventListener("scroll", request, { passive: true });
      window.addEventListener("resize", function () { relayout(false); });
      window.addEventListener("orientationchange", function () { setTimeout(function () { relayout(true); }, 250); });
      document.addEventListener("toggle", function () { relayout(true); }, true);   // 問答展開後重算
      window.addEventListener("load", function () { relayout(true); });
      if (window.ResizeObserver && s1) {   // 主視覺尺寸真的變了才重排
        var lastHero = s1.hero.offsetWidth + "x" + s1.hero.offsetHeight;
        new ResizeObserver(function (es) { var c = es[0].contentRect, k2 = Math.round(c.width) + "x" + Math.round(c.height); if (k2 !== lastHero) { lastHero = k2; relayout(true); } }).observe(s1.hero);
      }
      if (mq) {
        var onChange = function (e) { if (e.matches) teardown(); };
        if (mq.addEventListener) mq.addEventListener("change", onChange); else if (mq.addListener) mq.addListener(onChange);
      }
    } catch (err) {
      try { teardown(); } catch (e) {}
      if (window.console) console.warn("popup book disabled:", err);
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
