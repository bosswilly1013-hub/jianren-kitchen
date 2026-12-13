/* 健·人餐廚 網站背景音樂：進站先試著直接播放；瀏覽器擋自動播放時，第一次點擊／觸碰／按鍵就開始。靜音選擇存在 localStorage，換頁接續播放位置。 */
(function () {
  var VOLUME = 0.35, KEY_MUTE = "jk-bgm-muted", KEY_POS = "jk-bgm-pos";
  var s = document.currentScript;
  var src = s && s.getAttribute("data-src");
  if (!src) return;
  var audio = new Audio(src);
  audio.loop = true; audio.preload = "auto"; audio.volume = VOLUME;
  window.jkBgm = audio;
  var muted = false;
  try { muted = localStorage.getItem(KEY_MUTE) === "1"; } catch (e) {}
  try { var p = parseFloat(sessionStorage.getItem(KEY_POS)); if (p > 0) audio.addEventListener("loadedmetadata", function () { if (p < audio.duration) audio.currentTime = p; }, { once: true }); } catch (e) {}
  var btn = document.createElement("button");
  btn.type = "button"; btn.className = "bgm-toggle";
  btn.innerHTML = '<span class="bgm-bars" aria-hidden="true"><i></i><i></i><i></i></span>';
  function paint() {
    var on = !muted && !audio.paused;
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.setAttribute("aria-label", muted ? "開啟背景音樂" : "關閉背景音樂");
    btn.title = muted ? "開啟背景音樂" : "關閉背景音樂";
  }
  var events = ["pointerdown", "touchend", "click", "keydown"];
  function off() { events.forEach(function (ev) { document.removeEventListener(ev, onGesture, true); }); }
  function onGesture(e) {
    if (e && e.target && e.target.closest && e.target.closest(".bgm-toggle")) return;
    off();
    if (!muted && audio.paused) audio.play().then(paint, paint);
  }
  function tryPlay() {
    if (muted) { paint(); return; }
    var pr = audio.play();
    if (pr && pr.then) pr.then(function () { off(); paint(); }, function () { events.forEach(function (ev) { document.addEventListener(ev, onGesture, true); }); paint(); });
  }
  btn.addEventListener("click", function (e) {
    e.stopPropagation();
    muted = !muted;
    try { localStorage.setItem(KEY_MUTE, muted ? "1" : "0"); } catch (err) {}
    if (muted) audio.pause(); else { off(); audio.play().then(paint, paint); }
    paint();
  });
  audio.addEventListener("play", paint); audio.addEventListener("pause", paint);
  function save() { try { sessionStorage.setItem(KEY_POS, String(audio.currentTime || 0)); } catch (e) {} }
  window.addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") save(); });
  setInterval(save, 2000);
  function mount() { document.body.appendChild(btn); paint(); tryPlay(); }
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);
})();
