/* 健·人餐廚 網站背景音樂：預設不載入音檔，使用者點右下角按鈕才開始下載並播放。開啟後同一個分頁換頁會接續播放（sessionStorage）；再點一次就暫停。 */
(function () {
  var VOLUME = 0.35, KEY_ON = "jk-bgm-on", KEY_POS = "jk-bgm-pos";
  var s = document.currentScript;
  var src = s && s.getAttribute("data-src");
  if (!src) return;
  var audio = null;
  var wantOn = false;
  try { wantOn = sessionStorage.getItem(KEY_ON) === "1"; } catch (e) {}
  var btn = document.createElement("button");
  btn.type = "button"; btn.className = "bgm-toggle";
  btn.innerHTML = '<span class="bgm-bars" aria-hidden="true"><i></i><i></i><i></i></span>';
  function playing() { return !!audio && !audio.paused; }
  function paint() {
    var on = playing();
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.setAttribute("aria-label", on ? "關閉背景音樂" : "開啟背景音樂");
    btn.title = on ? "關閉背景音樂" : "開啟背景音樂";
  }
  function ensureAudio() {
    if (audio) return audio;
    audio = new Audio(src);
    audio.loop = true; audio.preload = "auto"; audio.volume = VOLUME;
    window.jkBgm = audio;
    try { var p = parseFloat(sessionStorage.getItem(KEY_POS)); if (p > 0) audio.addEventListener("loadedmetadata", function () { if (p < audio.duration) audio.currentTime = p; }, { once: true }); } catch (e) {}
    audio.addEventListener("play", paint); audio.addEventListener("pause", paint);
    return audio;
  }
  function setOn(v) { wantOn = v; try { sessionStorage.setItem(KEY_ON, v ? "1" : "0"); } catch (e) {} }
  btn.addEventListener("click", function (e) {
    e.stopPropagation();
    if (playing()) { audio.pause(); setOn(false); paint(); return; }
    setOn(true);
    var a = ensureAudio();
    var pr = a.play();
    if (pr && pr.then) pr.then(paint, paint);
  });
  function save() { try { if (audio) sessionStorage.setItem(KEY_POS, String(audio.currentTime || 0)); } catch (e) {} }
  window.addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") save(); });
  setInterval(save, 2000);
  /* 只有在同一個分頁已經點過開啟，換頁後才接續載入並播放；瀏覽器擋住自動播放時，等下一次點擊／觸碰。 */
  function resume() {
    var a = ensureAudio();
    var events = ["pointerdown", "touchend", "keydown"];
    function onGesture(ev) {
      if (ev && ev.target && ev.target.closest && ev.target.closest(".bgm-toggle")) return;
      events.forEach(function (n) { document.removeEventListener(n, onGesture, true); });
      if (wantOn && a.paused) a.play().then(paint, paint);
    }
    var pr = a.play();
    if (pr && pr.then) pr.then(paint, function () { events.forEach(function (n) { document.addEventListener(n, onGesture, true); }); paint(); });
  }
  function mount() { document.body.appendChild(btn); paint(); if (wantOn) resume(); }
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);
})();
