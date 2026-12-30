import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const root = dirname(fileURLToPath(import.meta.url));
// Preview builds write to another folder: DIST_DIR=preview-out node build.mjs
// CSS 版本碼：樣式一改，網址就變，避免瀏覽器沿用舊的 site.css（快取 10 分鐘）
const cssVer = createHash("sha1").update(readFileSync(join(root, "assets/site.css"))).digest("hex").slice(0, 8);
const dist = process.env.DIST_DIR ? join(root, process.env.DIST_DIR) : join(root, "dist");
const config = JSON.parse(readFileSync(join(root, "site.config.json"), "utf8"));
const data = JSON.parse(readFileSync(join(root, "data/stores.json"), "utf8"));
// GA4：環境變數優先，其次 site.config.json。空白時不輸出任何 gtag / G- 標記。
const GA4_ID = String(process.env.GA4_MEASUREMENT_ID || config.ga4MeasurementId || "").trim();
const GA4_READY = /^G-[A-Z0-9]+$/.test(GA4_ID);

const SLUG = {
  巨蛋店: "judan",
  中正店: "zhongzheng",
  四維店: "siwei",
  澄清店: "chengqing",
  文自店: "wenzi",
  榮總店: "rongzong",
  三多店: "sanduo",
  鳳山店: "fengshan",
  竹科店: "zhuke",
  馬偕店: "makai",
  巨城店: "jucheng",
  成功店: "chenggong",
};
const DAYS = ["週一", "週二", "週三", "週四", "週五", "週六", "週日"];
const DAY_EN = {
  週一: "https://schema.org/Monday",
  週二: "https://schema.org/Tuesday",
  週三: "https://schema.org/Wednesday",
  週四: "https://schema.org/Thursday",
  週五: "https://schema.org/Friday",
  週六: "https://schema.org/Saturday",
  週日: "https://schema.org/Sunday",
};
const IMAGE_EXT = [".jpg", ".jpeg", ".webp", ".png"];

function rel(fromPath, toPath) {
  const fromParts = fromPath.split("/").filter(Boolean);
  const toIsDir = toPath.endsWith("/");
  const hash = toPath.includes("#") ? toPath.slice(toPath.indexOf("#")) : "";
  const toClean = hash ? toPath.slice(0, toPath.indexOf("#")) : toPath;
  const toParts = toClean.split("/").filter(Boolean);
  let i = 0;
  while (i < fromParts.length && i < toParts.length && fromParts[i] === toParts[i]) i += 1;
  const rest = toParts.slice(i);
  let out = "../".repeat(fromParts.length - i) + rest.join("/");
  if ((toIsDir || toClean.endsWith("/")) && rest.length && !out.endsWith("/")) out += "/";
  if (out === "") out = "./";
  return out + hash;
}

function assertRel() {
  const cases = [
    ["/", "/menu/", "menu/"],
    ["/stores/judan/", "/menu/", "../../menu/"],
    ["/stores/judan/", "/", "../../"],
    ["/menu/", "/stores/judan/", "../stores/judan/"],
    ["/", "/assets/site.css", "assets/site.css"],
    ["/stores/judan/", "/assets/site.css", "../../assets/site.css"],
    ["/articles/kaohsiung-8-stores/", "/faq/", "../../faq/"],
    ["/articles/kaohsiung-8-stores/", "/#stores", "../../#stores"],
  ];
  for (const [from, to, expected] of cases) {
    const got = rel(from, to);
    if (got !== expected) throw new Error(`rel(${from}, ${to}) = ${got}, want ${expected}`);
  }
}
assertRel();

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function nowrapPhones(value) {
  return escapeHtml(value).replace(/0\d(?:-\d+)+/g, '<span class="tel-nowrap">$&</span>');
}

function imageSize(file) {
  const buf = readFileSync(file);
  if (buf.length > 24 && buf[0] === 0x89 && buf.toString("ascii", 1, 4) === "PNG") {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    const kind = buf.toString("ascii", 12, 16);
    if (kind === "VP8X" && buf.length >= 30) {
      return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
    }
    if (kind === "VP8 " && buf.length >= 30) {
      return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    }
    if (kind === "VP8L" && buf.length >= 25 && buf[20] === 0x2f) {
      const b0 = buf[21];
      const b1 = buf[22];
      const b2 = buf[23];
      const b3 = buf[24];
      return {
        w: 1 + (((b1 & 0x3f) << 8) | b0),
        h: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
      };
    }
  }
  return null;
}

function sizedImg(fromPath, publicPath, alt, attrs = "") {
  const file = join(dist, publicPath.replace(/^\//, ""));
  const size = existsSync(file) ? imageSize(file) : null;
  const wh = size ? ` width="${size.w}" height="${size.h}"` : "";
  const altAttr = alt === "" ? ` alt=""` : ` alt="${escapeHtml(alt)}"`;
  return `<img src="${rel(fromPath, publicPath)}"${altAttr}${wh}${attrs}>`;
}

function canonical(path) {
  const base = config.siteUrl.replace(/\/$/, "");
  if (path === "/") return `${base}/`;
  return base + path;
}

function displayName(store) {
  return `健人餐廚（${store.short}）`;
}

function storePath(store) {
  return `/stores/${SLUG[store.short]}/`;
}

function district(store) {
  const kh = store.address.match(/高雄市(.+?區)/);
  if (kh) return kh[1];
  const hc = store.address.match(/新竹市(.+?區)/);
  if (hc) return hc[1];
  const zb = store.address.match(/新竹縣(.+?市)/);
  if (zb) return zb[1];
  throw new Error(`no district: ${store.address}`);
}

function cityKey(store) {
  if (store.address.includes("高雄市")) return "高雄";
  if (store.address.includes("新竹")) return "新竹";
  throw new Error(`unknown city: ${store.address}`);
}

function areaLabel(store) {
  if (store.address.includes("竹北")) return "竹北";
  if (store.address.includes("新竹市")) return "新竹";
  return district(store).replace(/區$/, "");
}

function localityPhrase(store) {
  if (store.address.includes("高雄市")) return `高雄市${district(store)}`;
  if (store.address.includes("竹北")) return "新竹縣竹北市";
  return `新竹市${district(store)}`;
}

function orderChannels(store) {
  return [store.line_url && "LINE", store.foodpanda && "Foodpanda", store.ubereats && "Uber Eats"].filter(Boolean);
}

function street(store) {
  const match = store.address.match(/區(.+)$/);
  return match ? match[1] : store.address;
}

function telHref(phone) {
  return `tel:+886${phone.replace(/^0/, "").replaceAll("-", "")}`;
}

function isLiffMenuUrl(url) {
  return typeof url === "string" && /https:\/\/liff\.line\.me\/.+\/menu\/?$/.test(url);
}

function storeLineHref(store) {
  return store.line_order_url || store.line_url || "";
}

function storeLineLabel(store) {
  if (isLiffMenuUrl(store.line_order_url)) return "LINE 線上點餐";
  if (storeLineHref(store)) return "加 LINE 詢問／訂餐";
  return "";
}

function ga4Head() {
  if (!GA4_READY) return "";
  const id = escapeHtml(GA4_ID);
  return `<script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>
<script>
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag("js", new Date());
gtag("config", "${id}");
</script>
`;
}

function trackScript() {
  return `<script>
(function () {
  function send(name) {
    if (typeof window.gtag === "function") window.gtag("event", name);
  }
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a") : null;
    if (!a) return;
    var href = a.getAttribute("href") || "";
    if (href.indexOf("tel:") === 0) send("click_phone");
    else if (/foodpanda\\./i.test(href)) send("click_foodpanda");
    else if (/ubereats\\./i.test(href)) send("click_ubereats");
    else if (/lin\\.ee|line\\.me|liff\\.line\\.me/i.test(href)) send("click_line_order");
  }, true);
  window.__trackFranchiseSubmit = function () { send("submit_franchise_form"); };
})();
</script>`;
}

function telephone(phone) {
  return `+886-${phone.slice(1)}`;
}

function parseAddress(address) {
  const withPostal = address.match(/^(\d+)\s+(高雄市|新竹市|新竹縣)(.+?(?:區|市))(.+)$/);
  if (withPostal) {
    return {
      "@type": "PostalAddress",
      streetAddress: withPostal[4],
      addressLocality: withPostal[3],
      addressRegion: withPostal[2],
      postalCode: withPostal[1],
      addressCountry: "TW",
    };
  }
  const bare = address.match(/^(新竹市)(.+?區)(.+)$/);
  if (bare) {
    return {
      "@type": "PostalAddress",
      streetAddress: bare[3],
      addressLocality: bare[2],
      addressRegion: bare[1],
      addressCountry: "TW",
    };
  }
  throw new Error(`bad address: ${address}`);
}

function hourLabel(value) {
  return value.startsWith("休息") ? "休息" : value;
}

// 營業時間一律照各店 Google 商家（Google 地圖）顯示。special_closures 是 Google 商家標示的單日公休，過了那一天就不再顯示。
const BUILD_DATE = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });

function upcomingClosures(store) {
  return (store.special_closures || []).filter((day) => day >= BUILD_DATE);
}

function hoursNote(store) {
  const days = upcomingClosures(store).map((day) => {
    const [, month, date] = day.split("-");
    return `${Number(month)} 月 ${Number(date)} 日`;
  });
  return days.length ? `Google 商家標示近期公休：${days.join("、")}。` : "";
}

function specialClosureSpecs(store) {
  return upcomingClosures(store).map((day) => ({
    "@type": "OpeningHoursSpecification",
    validFrom: day,
    validThrough: day,
    opens: "00:00",
    closes: "00:00",
  }));
}

function openingSpecs(store) {
  if (!store.hours) return [];
  const specs = [];
  for (const day of DAYS) {
    const raw = store.hours[day];
    if (!raw || raw.startsWith("休息")) continue;
    const re = /(\d{2}:\d{2})–(\d{2}:\d{2})/g;
    let match;
    let count = 0;
    while ((match = re.exec(raw))) {
      count += 1;
      specs.push({
        "@type": "OpeningHoursSpecification",
        dayOfWeek: DAY_EN[day],
        opens: match[1],
        closes: match[2],
      });
    }
    if (!count) throw new Error(`unparsed hours ${store.short} ${day} ${raw}`);
  }
  return specs;
}

function publicDesc(store) {
  const text = (store.google_desc || "").trim();
  if (!text || text === "查不到") return "";
  const pieces = text.split(/[／/、，,]/).map((part) => part.trim()).filter(Boolean);
  const shortLabels = pieces.filter((part) => part.length <= 12);
  if (shortLabels.length >= 6) return "";
  return text;
}

function landmarks(store) {
  const seo = KH_SEARCH[store.short] || HC_SEARCH[store.short];
  if (seo?.nearby) return seo.nearby;
  if (store.short === "四維店") return "苓雅四維路商辦區";
  if (store.short === "澄清店") return "澄清醫院";
  return "";
}

function cleanDesc(desc, name) {
  if (!desc) return "";
  const text = desc
    .replaceAll("\uFFFD", "")
    .replaceAll('"', "")
    .replaceAll("“", "")
    .replaceAll("”", "")
    .replace(/\s+/g, " ")
    .trim();
  const norm = (value) => value.replace(/\s/g, "").replaceAll("（", "(").replaceAll("）", ")");
  if (!text || norm(text) === norm(name)) return "";
  return text;
}

function listedStores(item) {
  return data.stores.filter((store) => item.prices[store.short] != null);
}

function findImage(slot) {
  for (const ext of IMAGE_EXT) {
    const path = join(root, "images", `${slot}${ext}`);
    if (existsSync(path)) return path;
  }
  return null;
}

const imageLog = [];
const pages = [];

function useImage(slot, label, fromPath, variant = "") {
  const found = findImage(slot);
  const classes = [
    "frame",
    variant === "hero" ? "frame-hero" : "",
    variant === "menu" ? "frame-menu" : "",
    variant === "square" ? "frame-square" : "",
  ]
    .filter(Boolean)
    .join(" ");
  if (!found) {
    imageLog.push({ slot, kind: "placeholder", label });
    return `<div class="${classes} ph" aria-hidden="true"><span>${escapeHtml(label)}</span></div>`;
  }
  const ext = extname(found);
  const publicPath = `/images/${slot}${ext}`;
  const dest = join(dist, publicPath);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(found, dest);
  imageLog.push({ slot, kind: "photo", file: publicPath, label });
  return sizedImg(fromPath, publicPath, label, ` class="${classes}"`);
}

function jsonScript(graph) {
  const json = JSON.stringify({
    "@context": "https://schema.org",
    "@graph": graph,
  }).replaceAll("<", "\\u003c");
  return `<script type="application/ld+json">${json}</script>`;
}

function crumbs(items) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: canonical(item.path),
    })),
  };
}

function toWebp(srcRel, destRel, maxWidth) {
  const src = join(root, srcRel);
  const dest = join(dist, destRel);
  mkdirSync(dirname(dest), { recursive: true });
  const cached = join(root, "webp-cache", destRel);
  if (existsSync(cached)) {
    copyFileSync(cached, dest);
    return `/${destRel}`;
  }
  const py = `
from PIL import Image
from pathlib import Path
im = Image.open(${JSON.stringify(src)})
if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
    im = im.convert("RGBA")
else:
    im = im.convert("RGB")
w, h = im.size
maxw = ${maxWidth}
if w > maxw:
    im = im.resize((maxw, int(round(h * maxw / w))), Image.Resampling.LANCZOS)
dest = Path(${JSON.stringify(dest)})
q = 80
while True:
    im.save(dest, "WEBP", quality=q, method=6)
    if dest.stat().st_size <= 300 * 1024 or q <= 42:
        break
    q -= 6
print(dest.stat().st_size)
`;
  const result = spawnSync("python3", ["-c", py], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr || `webp failed: ${srcRel}`);
  const size = Number(String(result.stdout).trim().split("\n").pop());
  mkdirSync(dirname(cached), { recursive: true });
  copyFileSync(dest, cached);
  if (!Number.isFinite(size) || size > 300 * 1024) throw new Error(`${destRel} is ${size} bytes`);
  return `/${destRel}`;
}

const LAB_PATH = "/lab/popup/";
function homeLike(path) {
  return path === "/" || path === LAB_PATH;
}

function siteHref(path, href, home = homeLike(path)) {
  if (href.startsWith("/#")) {
    const hash = href.slice(1);
    return home ? hash : `${rel(path, "/")}${hash}`;
  }
  return rel(path, href);
}

function navLabel(store) {
  if (cityKey(store) === "新竹") {
    const place = store.address.includes("竹北") ? "竹北" : "新竹";
    return `${place} ${store.short}`;
  }
  return `${district(store)} ${store.short}`;
}

function storeLinks(path, city) {
  return data.stores
    .filter((store) => !city || cityKey(store) === city)
    .map((store) => {
      const here = path === storePath(store) ? ' aria-current="page"' : "";
      return `<li><a href="${rel(path, storePath(store))}"${here}>${escapeHtml(navLabel(store))}</a></li>`;
    })
    .join("");
}

function groupedStoreMenu(path) {
  return ["高雄", "新竹"]
    .map((city) => {
      const id = city === "高雄" ? "nav-kaohsiung" : "nav-hsinchu";
      return `<li class="menu-group"><p class="menu-city" id="${id}">${city}</p><ul aria-labelledby="${id}">${storeLinks(path, city)}</ul></li>`;
    })
    .join("");
}

function nav(path, home = homeLike(path)) {
  const item = (href, label) => {
    const current =
      (href === "/" && path === "/" && home) ||
      (href === "/menu/" && path.startsWith("/menu")) ||
      (href === "/story/" && path.startsWith("/story")) ||
      (href === "/news/" && path.startsWith("/news")) ||
      (href === "/faq/" && path.startsWith("/faq")) ||
      (href === "/franchise/" && path.startsWith("/franchise")) ||
      (href === "/articles/" && path.startsWith("/articles"));
    return `<a href="${siteHref(path, href, home)}"${current ? ' aria-current="page"' : ""}>${label}</a>`;
  };
  const onStore = path.startsWith("/stores") ? ' aria-current="true"' : "";
  return [
    item("/", "首頁"),
    item("/menu/", "菜單"),
    `<details class="drop">
      <summary${onStore}>分店</summary>
      <ul class="drop-panel">${groupedStoreMenu(path)}</ul>
    </details>`,
    item("/story/", "品牌故事"),
    item("/franchise/", "加盟"),
    item("/news/", "最新消息"),
    item("/faq/", "常見問題"),
    item("/articles/", "文章"),
  ].join("");
}

function wheelItems(path) {
  const link = (href, label) => `<li><a href="${siteHref(path, href)}">${label}</a></li>`;
  return [
    link("/menu/", "菜單"),
    `<li><button type="button" class="wheel-store" aria-haspopup="true" aria-expanded="false" aria-controls="store-panel">分店</button></li>`,
    link("/story/", "品牌故事"),
    link("/franchise/", "加盟"),
    link("/news/", "最新消息"),
    link("/faq/", "常見問題"),
    link("/articles/", "文章"),
  ].join("");
}

function footer(path, home = homeLike(path)) {
  const pages = [
    ["/", "首頁"],
    ["/menu/", "菜單"],
    ["/story/", "品牌故事"],
    ["/news/", "最新消息"],
    ["/faq/", "常見問題"],
    ["/articles/", "文章"],
    ["/franchise/", "加盟"],
    ["/group-order/", "團體訂餐"],
    ["/menu/", "線上訂餐"],
  ]
    .map(([href, label]) => `<a href="${siteHref(path, href, home)}">${label}</a>`)
    .join("");
  return `<footer class="site-footer">
    <div class="wrap foot">
      <div>
        ${sizedImg(path, "/images/logo-smile-white.png", "健·人餐廚", ` class="foot-logo"`)}
        <p>${extLink(data.brand.instagram, `Instagram ${escapeHtml(data.brand.instagram_handle)}`)}</p>
        <p>${extLink(data.brand.linktree, "Linktree")}</p>
      </div>
      <nav aria-label="頁尾">${pages}</nav>
      <nav aria-label="分店">${["高雄", "新竹"]
        .map(
          (city) =>
            `<p class="foot-label">${city}分店</p>${storeLinks(path, city)
              .replaceAll("<li>", "")
              .replaceAll("</li>", "")}`,
        )
        .join("")}</nav>
    </div>
    <div class="wrap"><p class="fine"><span>營業時間依 Google 商家顯示，以門市公告為準。</span> <span>食材照片來自 Unsplash。</span> <span>色塊海報為健人餐廚自製。</span></p></div>
  </footer>`;
}

function extLink(href, label) {
  return `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

function orderLinks(store) {
  const items = [
    store.line_url ? `<li>${extLink(store.line_url, `LINE ${escapeHtml(store.line_id)}`)}</li>` : "",
    store.foodpanda ? `<li>${extLink(store.foodpanda, "Foodpanda")}</li>` : "",
    store.ubereats ? `<li>${extLink(store.ubereats, "Uber Eats")}</li>` : "",
  ].filter(Boolean);
  if (!items.length) return `<p>訂餐請來電 ${escapeHtml(store.phone)}。</p>`;
  return `<ul class="order">${items.join("")}</ul>`;
}

function mapSrc(store) {
  if (Array.isArray(store.coords) && store.coords.length === 2) {
    return `https://maps.google.com/maps?q=${store.coords[0]},${store.coords[1]}&amp;hl=zh-TW&amp;z=16&amp;output=embed`;
  }
  const q = encodeURIComponent(`${displayName(store)} ${store.address}`);
  return `https://maps.google.com/maps?q=${q}&amp;hl=zh-TW&amp;z=16&amp;output=embed`;
}

function layout({ title, description, path, body, graph, bleed = false, hero = "", robots = "index, follow", canonicalPath = path, head = "", storeHero = false, home = homeLike(path), ogImage = "/images/og-orange-v2.jpg", ogImageAlt = "健·人餐廚 白色笑臉標誌，橘紅色牆面背景", ogImageWidth = "1200", ogImageHeight = "630", ogType = "website" }) {
  const html = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="google-site-verification" content="kGiFwOhkrlVcOsI0o0yKGN-JK9VsqAjTEcMQNqqrWrk">
<meta name="google-site-verification" content="BfN7MFr3SOLTbbuqpTs_oPPQtChJSly6Liy0TU7u2Xg">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${canonical(canonicalPath)}">
<link rel="alternate" hreflang="zh-Hant" href="${canonical(canonicalPath)}">
<meta name="robots" content="${escapeHtml(robots)}">
<meta property="og:locale" content="zh_TW">
<meta property="og:site_name" content="健人餐廚">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${canonical(canonicalPath)}">
<meta property="og:type" content="${escapeHtml(ogType)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${canonical(ogImage)}">
<meta name="theme-color" content="#EBE8E4">
<link rel="icon" href="${rel(path, "/favicon.ico")}" sizes="any">
<link rel="icon" href="${rel(path, "/favicon.svg")}" type="image/svg+xml">
<link rel="icon" href="${rel(path, "/images/favicon-32.png")}" type="image/png" sizes="32x32">
<link rel="icon" href="${rel(path, "/images/favicon-48.png")}" type="image/png" sizes="48x48">
<link rel="icon" href="${rel(path, "/images/favicon-96.png")}" type="image/png" sizes="96x96">
<link rel="icon" href="${rel(path, "/images/favicon-192.png")}" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="${rel(path, "/images/apple-touch-icon.png")}" sizes="180x180">
<link rel="manifest" href="${rel(path, "/site.webmanifest")}">
<meta property="og:image" content="${canonical(ogImage)}">
<meta property="og:image:width" content="${escapeHtml(String(ogImageWidth))}">
<meta property="og:image:height" content="${escapeHtml(String(ogImageHeight))}">
<meta property="og:image:alt" content="${escapeHtml(ogImageAlt)}">
<script>document.documentElement.classList.add("js")</script>
<link rel="stylesheet" href="${rel(path, "/assets/site.css")}?v=${cssVer}">
<link rel="sitemap" type="application/xml" title="Sitemap" href="${canonical("/sitemap.xml")}">
${jsonScript(graph)}
${ga4Head()}${head}</head>
<body class="${home ? "home" : ""}${storeHero ? " store-hero-page" : ""}">
<a class="skip" href="#main">跳到本文</a>
<header class="site-header"><div class="wrap bar">
  <a class="brand" href="${rel(path, "/")}">
    <span class="brand-mark">${sizedImg(path, "/images/logo-smile-mark-terra.png", "")}</span>
    <span class="brand-name">健·人餐廚</span>
  </a>
  ${storeHero ? `<button type="button" class="hero-menu" aria-label="開啟選單" aria-expanded="false" aria-controls="site-nav"><span></span><span></span><span></span></button>` : ""}
  <nav class="nav" id="site-nav" aria-label="主要">${nav(path, home)}</nav>
</div></header>
${hero}
<script>
(function () {
  var mq = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
  function applyMotion() {
    var reduce = !!(mq && mq.matches);
    document.documentElement.classList.toggle("reduce-motion", reduce);
    document.querySelectorAll("video.hero2-media, video.store-media").forEach(function (v) {
      if (reduce) { v.pause(); v.removeAttribute("autoplay"); return; }
      v.muted = true; v.defaultMuted = true; v.loop = true;
      if (!v.__loopGuard) {
        v.__loopGuard = true;
        // 若瀏覽器沒有照 loop 屬性重播，播完時從頭再播，讓上下兩支影片一直循環
        v.addEventListener("ended", function () {
          if (document.documentElement.classList.contains("reduce-motion")) return;
          try { v.currentTime = 0; } catch (e) {}
          var q = v.play(); if (q && q.catch) q.catch(function () {});
        });
        // 從背景分頁切回來時，若影片停住就繼續播放
        document.addEventListener("visibilitychange", function () {
          if (document.visibilityState === "visible" && v.paused && !document.documentElement.classList.contains("reduce-motion")) {
            var r = v.play(); if (r && r.catch) r.catch(function () {});
          }
        });
      }
      var p = v.play(); if (p && p.catch) p.catch(function () {});
    });
  }
  applyMotion();
  // 門市影片在這段程式後面才出現，頁面解析完再套用一次
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", applyMotion);
  if (mq && mq.addEventListener) mq.addEventListener("change", applyMotion);
  // 低耗電模式等情況會擋住自動播放：使用者第一次觸控、點擊或按鍵時，把停住的影片播起來
  var kick = function () {
    if (document.documentElement.classList.contains("reduce-motion")) return;
    document.querySelectorAll("video.hero2-media, video.store-media").forEach(function (v) {
      if (v.paused) { v.muted = true; var p = v.play(); if (p && p.catch) p.catch(function () {}); }
    });
  };
  ["touchend", "pointerup", "click", "keydown"].forEach(function (ev) {
    document.addEventListener(ev, kick, { passive: true, capture: true });
  });

  var heroMenu = document.querySelector(".hero-menu");
  if (heroMenu) {
    var siteNav = document.getElementById("site-nav");
    var setMenu = function (open) {
      heroMenu.setAttribute("aria-expanded", open ? "true" : "false");
      heroMenu.setAttribute("aria-label", open ? "關閉選單" : "開啟選單");
      siteNav.classList.toggle("open", open);
    };
    heroMenu.addEventListener("click", function () { setMenu(heroMenu.getAttribute("aria-expanded") !== "true"); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") setMenu(false); });
    siteNav.addEventListener("click", function (e) { if (e.target.closest && e.target.closest("a")) setMenu(false); });
  }
  var navEl = document.querySelector(".nav");
  if (navEl) {
    var fade = function () {
      var more = navEl.scrollWidth - navEl.clientWidth > 2;
      navEl.classList.toggle("is-scrollable", more);
      navEl.classList.toggle("at-end", more && navEl.scrollLeft + navEl.clientWidth >= navEl.scrollWidth - 2);
    };
    fade();
    navEl.addEventListener("scroll", fade, { passive: true });
    window.addEventListener("resize", fade);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fade);
  }
  var drop = document.querySelector(".nav .drop");
  if (drop) {
    var panel = drop.querySelector(":scope > ul");
    var sum = drop.querySelector("summary");
    var wbtn = document.querySelector(".wheel-store");
    var trig = sum;
    var hoverMQ = window.matchMedia("(hover: hover) and (pointer: fine)");
    var desktopMQ = window.matchMedia("(min-width: 721px)");
    var closeTimer = null;
    // 面板移到 body，position:fixed 才會以視窗為準，不會被手機可左右滑的選單列裁掉
    panel.classList.add("drop-panel");
    panel.id = "store-panel";
    panel.hidden = true;
    document.body.appendChild(panel);
    sum.setAttribute("aria-controls", "store-panel");
    sum.setAttribute("aria-expanded", "false");
    var place = function () {
      var hr = document.querySelector(".site-header").getBoundingClientRect();
      var sr = trig.getBoundingClientRect();
      var fromWheel = trig === wbtn;
      panel.classList.toggle("sheet", fromWheel && !desktopMQ.matches);
      panel.style.bottom = "auto";
      panel.style.top = Math.round(hr.bottom) + "px";
      if (fromWheel) {
        if (!desktopMQ.matches) {
          panel.style.left = "0px"; panel.style.right = "0px"; panel.style.top = "auto"; panel.style.bottom = "0px";
        } else {
          var ph = panel.offsetHeight || 300;
          panel.style.left = "auto";
          panel.style.right = Math.round(document.documentElement.clientWidth - sr.left + 20) + "px";
          panel.style.top = Math.round(Math.max(12, Math.min(sr.top + sr.height / 2 - ph / 2, window.innerHeight - ph - 12))) + "px";
        }
      } else if (!desktopMQ.matches) {
        panel.style.left = "0px";
        panel.style.right = "0px";
      } else {
        panel.style.right = "auto";
        var w = panel.offsetWidth || 192;
        var left = Math.max(8, Math.min(sr.left + sr.width / 2 - w / 2, document.documentElement.clientWidth - w - 8));
        panel.style.left = Math.round(left) + "px";
      }
    };
    var setOpen = function (open, t) {
      clearTimeout(closeTimer);
      if (t) trig = t;
      drop.open = open;
      panel.hidden = !open;
      sum.setAttribute("aria-expanded", open && trig === sum ? "true" : "false");
      if (wbtn) wbtn.setAttribute("aria-expanded", open && trig === wbtn ? "true" : "false");
      if (open) place();
    };
    var isOpen = function () { return !panel.hidden; };
    window.__openStores = function (t) { setOpen(!(isOpen() && trig === t), t); };
    sum.addEventListener("click", function (e) {
      e.preventDefault();
      // 桌機滑鼠移上去已打開時，點一下維持打開（點外面才關）；其他情況切換開關
      if (hoverMQ.matches && desktopMQ.matches && isOpen() && trig === sum) { setOpen(true, sum); return; }
      setOpen(!(isOpen() && trig === sum), sum);
    });
    drop.addEventListener("mouseenter", function () {
      if (hoverMQ.matches && desktopMQ.matches) setOpen(true, sum);
    });
    var leave = function () {
      if (!(hoverMQ.matches && desktopMQ.matches)) return;
      clearTimeout(closeTimer);
      closeTimer = setTimeout(function () {
        if (trig === sum && !drop.matches(":hover") && !panel.matches(":hover")) setOpen(false);
      }, 180);
    };
    drop.addEventListener("mouseleave", leave);
    panel.addEventListener("mouseleave", leave);
    panel.addEventListener("mouseenter", function () { clearTimeout(closeTimer); });
    document.addEventListener("click", function (e) {
      if (isOpen() && !drop.contains(e.target) && !panel.contains(e.target) && !(wbtn && wbtn.contains(e.target))) setOpen(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && isOpen()) { var back = trig; setOpen(false); back.focus(); }
    });
    sum.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setOpen(true, sum);
        var first = panel.querySelector("a");
        if (first) first.focus();
      }
    });
    panel.addEventListener("focusout", function (e) {
      setTimeout(function () {
        if (isOpen() && !panel.contains(document.activeElement) && !drop.contains(document.activeElement) && document.activeElement !== wbtn) setOpen(false);
      }, 0);
    });
    window.addEventListener("resize", function () { if (isOpen()) place(); });
    window.addEventListener("scroll", function () { if (isOpen()) place(); }, { passive: true });
    var navEl2 = document.querySelector(".nav");
    if (navEl2) navEl2.addEventListener("scroll", function () { if (isOpen()) place(); }, { passive: true });
  }

  // 首頁主視覺：靠右的垂直滾輪選單（只有使用者操作才會動，不會自動換）
  var hero = document.querySelector(".hero2");
  if (hero) {
    var list = hero.querySelector(".wheel-list");
    var items = [].slice.call(list.children);
    var reduce = document.documentElement.classList.contains("reduce-motion");
    var n = items.length, target = 0, steady = null;   // 一開始停在第一項「菜單」（泡泡樣式的起始畫面）
    var pitch = function () { return items[0].offsetHeight || 48; };
      // 停靠位置：新樣式把「停在中間的那一項」移到上方的泡泡位置（--slot）；沒有設定時就是原本的正中間
      var slot = function () { var bb = hero.querySelector(".ken-bubble"); if (!bb || !bb.offsetHeight) return list.clientHeight / 2; var br = bb.getBoundingClientRect(); return br.top + br.height / 2 - list.getBoundingClientRect().top; };
    var pad = function () { list.style.paddingTop = Math.max(0, slot() - pitch() / 2) + "px"; list.style.paddingBottom = Math.max(0, list.clientHeight - slot() - pitch() / 2) + "px"; };
    var centerOf = function (i) { return items[i].offsetTop + items[i].offsetHeight / 2 - slot(); };
    var nearest = function () {
      var c = list.scrollTop + slot(), best = 0, bd = 1e9;
      items.forEach(function (li, i) { var d = Math.abs(li.offsetTop + li.offsetHeight / 2 - c); if (d < bd) { bd = d; best = i; } });
      return best;
    };
    var paint = function () {
      var c = list.scrollTop + slot(), h = pitch();
      items.forEach(function (li, i) {
        var d = Math.abs(li.offsetTop + li.offsetHeight / 2 - c) / h;
        li.style.setProperty("--d", reduce ? "0" : d.toFixed(3));
        li.classList.toggle("is-active", d < 0.5);
      });
    };
    var goTo = function (i, smooth) {
      i = Math.max(0, Math.min(n - 1, i));
      target = i;
      list.scrollTo({ top: centerOf(i), behavior: smooth && !reduce ? "smooth" : "auto" });
    };
    var setup = function () { pad(); goTo(target, false); paint(); };
    if (!reduce) {
      setup();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(setup);
      window.addEventListener("resize", setup);
      list.addEventListener("scroll", function () {
        paint();
        clearTimeout(steady);
        steady = setTimeout(settle, 110);
      }, { passive: true });
      // 手指放開、滾動停下後，自己吸附到最近的一項（不用 CSS scroll-snap，因為它會讓滾到底時頁面無法接著捲）
      var touching = false;
      var settle = function () {
        if (touching) return;
        target = nearest();
        if (Math.abs(list.scrollTop - centerOf(target)) > 1) goTo(target, true);
      };
      list.addEventListener("touchstart", function () { touching = true; clearTimeout(steady); }, { passive: true });
      var released = function () { touching = false; clearTimeout(steady); steady = setTimeout(settle, 140); };
      list.addEventListener("touchend", released, { passive: true });
      list.addEventListener("touchcancel", released, { passive: true });
      // 滑鼠滾輪／觸控板：在滾輪上滾動時只動滾輪；到頭了就讓頁面繼續捲
      var accum = 0, lastOwned = 0, lockUntil = 0;
      list.addEventListener("wheel", function (e) {
        if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
        var dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        if (!dy) return;
        var dir = dy > 0 ? 1 : -1, now = Date.now();
        var atEdge = (dir > 0 && target >= n - 1) || (dir < 0 && target <= 0);
        if (atEdge && now - lastOwned > 260) return;
        e.preventDefault();
        lastOwned = now;
        if (atEdge) return;
        accum += dy;
        if (Math.abs(accum) >= 36 && now >= lockUntil) {
          accum = 0; lockUntil = now + 230;
          goTo(target + dir, true);
        }
      }, { passive: false });
      list.addEventListener("keydown", function (e) {
        var k = e.key, to = null;
        var cur = items.indexOf(document.activeElement && document.activeElement.closest ? document.activeElement.closest("li") : null);
        if (cur < 0) cur = target;
        if (k === "ArrowDown") to = cur + 1; else if (k === "ArrowUp") to = cur - 1;
        else if (k === "Home") to = 0; else if (k === "End") to = n - 1;
        if (to === null) return;
        e.preventDefault();
        to = Math.max(0, Math.min(n - 1, to));
        var el = items[to].querySelector("a, button");
        if (el) el.focus({ preventScroll: true });
        goTo(to, true);
      });
      list.addEventListener("focusin", function (e) {
        var li = e.target.closest ? e.target.closest("li") : null;
        var i = items.indexOf(li);
        if (i >= 0 && i !== target) goTo(i, true);
      });
    }
    // 點到不在中間的項目：先把它轉到中間；點中間那一項才前往（或打開分店清單）
    items.forEach(function (li, i) {
      var el = li.querySelector("a, button");
      el.addEventListener("click", function (e) {
        var isStore = el.classList.contains("wheel-store");
        if (!reduce && nearest() !== i) { e.preventDefault(); goTo(i, true); return; }
        if (isStore) { e.preventDefault(); window.__openStores && window.__openStores(el); }
      });
    });
    // 捲過主視覺後，顯示精簡頁首讓人繼續往下逛
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) {
        document.body.classList.toggle("show-header", !es[0].isIntersecting);
      }).observe(hero);
    } else {
      document.body.classList.add("show-header");
    }
  }
})();
</script>
<main id="main">
${bleed ? body : `<div class="wrap page">${body}</div>`}
</main>
${footer(path, home)}
<script src="${rel(path, "/assets/bgm.js")}" data-src="${rel(path, "/assets/audio/bgm.mp3")}"><\/script>
${trackScript()}
</body>
</html>
`;
  return html;
}

function writePage(path, html, lastmod, options = {}) {
  const relFile = path === "/" ? "index.html" : `${path.replace(/^\//, "").replace(/\/$/, "")}/index.html`;
  const out = join(dist, relFile);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  pages.push({ path, lastmod, sitemap: options.sitemap !== false });
}

const BRAND_DISH_IMAGES = ["/images/dish-grill.webp", "/images/dish-breast.webp"];

function restaurantNode(store) {
  const path = storePath(store);
  const slug = SLUG[store.short];
  const photo = findImage(`stores/${slug}`);
  const area = district(store);
  const node = {
    "@type": ["Restaurant", "LocalBusiness"],
    "@id": `${canonical(path)}#restaurant`,
    name: displayName(store),
    url: canonical(path),
    telephone: telephone(store.phone),
    address: parseAddress(store.address),
    servesCuisine: "餐盒",
    areaServed: store.address.includes("竹北")
      ? [
          { "@type": "City", name: "竹北市" },
          { "@type": "AdministrativeArea", name: "新竹縣" },
        ]
      : [
          { "@type": "City", name: store.address.includes("新竹市") ? "新竹市" : "高雄市" },
          { "@type": "AdministrativeArea", name: area },
        ],
    hasMenu: canonical("/menu/"),
    parentOrganization: { "@id": `${canonical("/")}#organization` },
    sameAs: [
      data.brand.instagram,
      store.line_url,
      store.google_maps_place_url,
      store.facebook,
      store.foodpanda,
      store.ubereats,
    ].filter(Boolean),
    description: [
      `${displayName(store)}在${localityPhrase(store)}，賣健康餐盒，可外帶。`,
      landmarks(store) ? (/[。！？]$/.test(landmarks(store)) ? landmarks(store) : `${landmarks(store)}。`) : "",
      orderChannels(store).length ? `外送平台有 ${orderChannels(store).join("、")}。` : "",
      `地址 ${store.address}，電話 ${store.phone}。`,
      store.hours_summary
        ? `Google 商家營業時間：${store.hours_summary}。`
        : "",
      hoursNote(store),
      store.short === "中正店" ? "Google 地圖店名為「健.人餐廚（中正店）」。" : "",
      "營業時間以門市公告為準。",
    ]
      .filter(Boolean)
      .join(""),
  };
  const specs = openingSpecs(store);
  if (specs.length) node.openingHoursSpecification = specs;
  const closures = specialClosureSpecs(store);
  if (closures.length) node.specialOpeningHoursSpecification = closures;
  if (Array.isArray(store.coords) && store.coords.length === 2) {
    node.geo = {
      "@type": "GeoCoordinates",
      latitude: store.coords[0],
      longitude: store.coords[1],
    };
  }
  if (store.google_name !== displayName(store)) node.alternateName = store.google_name;
  if (photo) node.image = canonical(`/images/stores/${slug}${extname(photo)}`);
  // 目前沒有各店自己的照片：用品牌官方 IG 的餐點照片當代表圖，之後有各店照片會優先用上面那張。
  else node.image = BRAND_DISH_IMAGES.map((file) => canonical(file));
  return node;
}

function orgNode() {
  return {
    "@type": "Organization",
    "@id": `${canonical("/")}#organization`,
    name: "健人餐廚",
    alternateName: "健·人餐廚",
    url: canonical("/"),
    slogan: data.brand.slogan,
    logo: canonical("/images/logo-smile-terra.png"),
    foundingDate: "2019",
    areaServed: [
      { "@type": "City", name: "高雄市" },
      { "@type": "City", name: "新竹市" },
      { "@type": "City", name: "竹北市" },
    ],
    image: [canonical("/images/cover-storefront.webp"), ...BRAND_DISH_IMAGES.map((file) => canonical(file))],
    sameAs: [data.brand.instagram, data.brand.linktree, data.brand.foodpanda_chain].filter(Boolean),
    subOrganization: data.stores.map((store) => ({ "@id": `${canonical(storePath(store))}#restaurant` })),
    description:
      "健人餐廚，2019 年創立，賣健康餐盒、健康餐和高蛋白便當。高雄 8 間（左營、三民、苓雅、前鎮、新興、鳳山），新竹市有竹科、馬偕、巨城，竹北成功店是從嘉豐店搬過去的。招牌是炙烤蜜香雞腿，也有舒肥雞胸。",
  };
}

function websiteNode() {
  return {
    "@type": "WebSite",
    "@id": `${canonical("/")}#website`,
    url: canonical("/"),
    name: "健人餐廚",
    inLanguage: "zh-Hant",
    publisher: { "@id": `${canonical("/")}#organization` },
  };
}

function botanical() {
  return `<svg class="botanical" viewBox="0 0 160 220" aria-hidden="true" focusable="false">
    <path d="M80 210 C78 150 70 120 80 40"/>
    <path d="M80 150 C40 140 24 100 36 70 C58 92 74 120 80 150"/>
    <path d="M80 128 C118 112 140 78 128 48 C104 70 90 100 80 128"/>
    <path d="M80 96 C46 78 30 48 48 28"/>
    <circle cx="80" cy="36" r="3"/>
    <path d="M80 36 C92 20 110 18 118 28"/>
  </svg>`;
}

function waves() {
  return `<svg class="waves" viewBox="0 0 360 48" aria-hidden="true" focusable="false">
    <path d="M0 14 Q18 4 36 14 T72 14 T108 14 T144 14 T180 14 T216 14 T252 14 T288 14 T324 14 T360 14"/>
    <path d="M0 26 Q18 16 36 26 T72 26 T108 26 T144 26 T180 26 T216 26 T252 26 T288 26 T324 26 T360 26"/>
    <path d="M0 38 Q18 28 36 38 T72 38 T108 38 T144 38 T180 38 T216 38 T252 38 T288 38 T324 38 T360 38"/>
  </svg>`;
}

// 首頁的常見問題直接用 /faq/ 的同一份內容，問答和 FAQPage 結構化資料都不會和 /faq/ 不一致。
function homeFaqItems() {
  return faqEntries();
}

function faqAnswerHtml(item, path) {
  const link = item.link ? `<p class="faq-link"><a href="${rel(path, item.link.href)}">${escapeHtml(item.link.label)}</a></p>` : "";
  return item.a
    .split("\n")
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("") + link;
}

function faqLd(path, items) {
  return {
    "@type": "FAQPage",
    "@id": `${canonical(path)}#faq`,
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
}

function homePage(articles, options = {}) {
  const lab = Boolean(options.lab);
  const path = lab ? LAB_PATH : "/";
  const description =
    "今天想找高雄健康餐？健人餐廚的健康餐盒有炙烤蜜香雞腿餐盒、舒肥嫩雞胸餐盒。查看高雄健康餐盒的菜單，或從高雄 8 間門市找一間。";
  const coverStore = toWebp("brand/cover/storefront.jpg", "images/cover-storefront.webp", 1200);
  const coverBento = toWebp("brand/cover/bento.jpg", "images/cover-bento.webp", 1400);
  const coverSalmon = toWebp("brand/cover/salmon.jpg", "images/cover-salmon.webp", 1400);
  const grill = toWebp("brand/ig/29_p_DaUvXiFx7pS.jpg", "images/dish-grill.webp", 1200);
  const breast = toWebp("brand/ig/30_p_DaUvQYwxt_h.jpg", "images/dish-breast.webp", 1200);
  const salmonCard = toWebp("brand/ig/28_p_DaUvb5XRQaP.jpg", "images/ig-28.webp", 1200);
  const igUrl = data.brand.instagram;
  const anniversaryPoster = toWebp("brand/events/7th-anniversary.jpg", "images/event-7th.webp", 900);
  const latest = articles
    .slice(0, 3)
    .map(
      (article) => `<li>
        <a href="${rel(path, `/articles/${article.slug}/`)}">${escapeHtml(article.title)}</a>
        <p>${escapeHtml(article.description)}</p>
      </li>`,
    )
    .join("\n");
  const igTile = (src, alt) =>
    `<li><a href="${igUrl}" target="_blank" rel="noopener noreferrer">${sizedImg(path, src, alt)}</a></li>`;
  const igPoster = (file, dest, alt) =>
    igTile(toWebp(`brand/posters2/${file}`, dest, 800), alt);
  const igExisting = [
    igPoster("natural-bites.jpg", "images/ig2-natural.webp", "生菜沙拉海報：叉子上的綠葉與紫葉生菜，標題是天然好食、NATURAL BITES"),
    igPoster("salad.jpg", "images/ig2-salad.webp", "蔬菜沙拉海報：菠菜、鷹嘴豆、毛豆、酪梨、番茄、西瓜蘿蔔與石榴籽"),
    igPoster("lettuce.jpg", "images/ig2-lettuce.webp", "綠色背景的結球生菜海報，寫著爽脆生菜與 CRISP GREEN"),
    igPoster("corn.jpg", "images/ig2-corn.webp", "黃色背景的玉米海報，寫著豐收甜玉米與 SWEET HARVEST"),
    igPoster("berry.jpg", "images/ig2-berry.webp", "鮮嫩莓果海報：整面草莓與覆盆子，中間字卡寫 FRESH BERRY"),
    igPoster("nourish.jpg", "images/ig2-nourish.webp", "陶土色字卡海報，手寫 Nourish Your Body、Eat Green、Live Light，角落是橄欖枝線稿"),
  ];
  const igAltLogo = "健·人餐廚品牌照：橘紅色牆面上的白色笑臉 logo 與「健·人餐廚」字樣，牆上有樹葉影子";
  const igAltBento = "健·人餐廚四款便當俯拍：橘紅色桌面上擺著四盒便當，旁邊有叉子和湯匙";
  const igLogoTile = () => `<li class="ig-new">${igTile(toWebp("brand/ig-logo-wall-tile.jpg", "images/ig-logo-wall-tile.webp", 800), igAltLogo).replace(/^<li>|<\/li>$/g, "")}</li>`;
  const igBentoTile = () => `<li class="ig-new">${igTile(toWebp("brand/ig-bento-flatlay-tile.jpg", "images/ig-bento-flatlay-tile.webp", 800), igAltBento).replace(/^<li>|<\/li>$/g, "")}</li>`;
  const igPosters = [igLogoTile(), igBentoTile(), ...igExisting].join("");
  const card = (src, tag, name, en, line, alt) => `<li>
      <a class="sig-photo" href="${rel(path, "/menu/")}">${sizedImg(path, src, alt)}</a>
      <p class="sig-tag">${escapeHtml(tag)}</p>
      <h3 class="sig-name">${escapeHtml(name)} <span>${escapeHtml(en)}</span></h3>
      <p class="sig-line">${escapeHtml(line)}</p>
      <a class="pill pill-order" href="${rel(path, "/menu/")}">Order / 立即訂購</a>
    </li>`;
  const heroHtml = `
  <section class="hero2 ken-hero" aria-label="健·人餐廚">
    <video class="hero2-media" autoplay muted loop playsinline webkit-playsinline preload="metadata" width="1280" height="720" poster="${rel(path, "/assets/video/hero-poster.webp")}" aria-label="健·人餐廚品牌影片：橘紅色牆面上的光影">
      <source src="${rel(path, "/assets/video/hero.webm")}" type="video/webm">
      <source src="${rel(path, "/assets/video/hero.mp4")}" type="video/mp4">
    </video>
    <img class="hero2-poster" src="${rel(path, "/assets/video/hero-poster.webp")}" width="1280" height="720" alt="健·人餐廚品牌影片畫面：橘紅色牆面上的光影">
    <img class="hero2-logo" src="${rel(path, "/images/logo-hero-white.png")}" width="399" height="350" alt="健·人餐廚">
    <div class="hero2-copy">
      <p class="eat-well">EAT<br>WELL.</p>
      <p class="live-light">Live Light.</p>
      <h1 class="hero-zh">高雄健康餐盒，每一天更好的選擇</h1>
      <p class="hero-en">Every day, a better box.</p>
    </div>
    <div class="hero2-cta">
      <a class="hero2-cta-primary" href="${rel(path, "/menu/")}">立即訂餐</a>
      <a class="hero2-cta-secondary" href="${rel(path, "/menu/")}">看菜單</a>
    </div>
    <div class="ken-fit">
    <nav class="wheel ken-wheel" aria-label="首頁選單">
      <div class="ken-bubble" aria-hidden="true">
        <span class="ken-arrow">
          <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
            <path d="M29 16H3M14 5 3 16l11 11"/>
          </svg>
        </span>
      </div>
      <ul class="wheel-list">${wheelItems(path)}</ul>
    </nav>
    </div>
  </section>`;
  const faqHtml = homeFaqItems()
    .map(
      (item) => `<details>
          <summary>${escapeHtml(item.q)}</summary>
          ${faqAnswerHtml(item, path)}
        </details>`,
    )
    .join("\n");
  const body = `
  <div class="home-shell">
    <section class="split-hero split-hero-store">
      <figure class="cv-cell cv-store">
        <video class="store-media" data-lazy-video autoplay muted loop playsinline webkit-playsinline preload="none" width="1176" height="1338" poster="${rel(path, "/assets/video/store-poster.webp")}" aria-label="健·人餐廚門市外觀夜景影片：橘色招牌、落地玻璃窗上寫著 Stay Healthy, Stay Together.">
          <source data-src="${rel(path, "/assets/video/store.webm")}" type="video/webm">
          <source data-src="${rel(path, "/assets/video/store.mp4")}" type="video/mp4">
        </video>
        <script>(function(){var v=document.querySelector("video[data-lazy-video]");if(!v)return;var go=function(){v.querySelectorAll("source[data-src]").forEach(function(s){s.src=s.getAttribute("data-src");s.removeAttribute("data-src")});v.preload="auto";v.load();var p=v.play();if(p&&p.catch)p.catch(function(){})};var watch=function(){if("IntersectionObserver" in window){new IntersectionObserver(function(e,o){if(e[0].isIntersecting){o.disconnect();go()}},{rootMargin:"300px"}).observe(v)}else{go()}};if(document.readyState==="complete"){setTimeout(watch,1500)}else{window.addEventListener("load",function(){setTimeout(watch,1500)})}})();<\/script>
        <img class="store-poster" src="${rel(path, "/assets/video/store-poster.webp")}" width="1176" height="1338" alt="健·人餐廚門市外觀夜景：橘色招牌、落地玻璃窗上寫著 Stay Healthy, Stay Together." loading="lazy" decoding="async">
      </figure>
    </section>
    <section class="cv-posters" aria-label="餐盒海報">
      <figure class="cv-cell">${sizedImg(path, coverBento, "健·人餐廚便當海報，兩盒便當擺在桌上，標語「每日均衡，剛好健康」")}</figure>
      <figure class="cv-cell">${sizedImg(path, coverSalmon, "健·人餐廚檸檬鮭魚餐盒海報")}</figure>
    </section>
    <section class="home-intro">
      <h2>高雄健康餐</h2>
      <p>今天想找高雄健康餐？健人餐廚的健康餐盒有<a href="${rel(path, "/menu/")}">炙烤蜜香雞腿餐盒</a>、<a href="${rel(path, "/menu/")}">舒肥嫩雞胸餐盒</a>等選擇。<a href="${rel(path, "/menu/")}">查看高雄健康餐盒的菜單</a>，或從<a href="${rel(path, "/articles/kaohsiung-8-stores/")}">高雄 8 間門市</a>找到離你近的一間。</p>
    </section>
    <section class="ig-board" aria-labelledby="ig-title">
      <h2 id="ig-title">From our Instagram</h2>
      <p class="ig-handle"><a href="${igUrl}" target="_blank" rel="noopener noreferrer">${escapeHtml(data.brand.instagram_handle)}</a></p>
      <ul class="ig-mosaic">${igPosters}</ul>
    </section>
    <section class="news-tease" aria-labelledby="news-title">
      <h2 id="news-title">最新消息 <span>News</span></h2>
      <a class="news-card" href="${rel(path, "/news/")}">
        ${sizedImg(path, anniversaryPoster, "健·人餐廚七週年海報：2019 到 2026，飛機飛向富士山與鳥居，寫著歡慶 7 週年、這次換我們抽你去日本")}
        <span>
          <span class="news-kicker">2019–2026</span>
          <span class="news-name">歡慶 7 週年</span>
          <span class="news-line">這次換我們抽你去日本。立即預訂自取，每盒即送一張抽獎卷。</span>
        </span>
      </a>
    </section>
    <section class="sig">
      <h2>招牌餐盒 <span>/ Signature Boxes</span></h2>
      <p class="sig-lead">舒肥與炙烤。一份蛋白質、蔬菜，和適量的飯。</p>
      <ul class="sig-grid">
        ${card(grill, "High Protein", "炙烤雞腿", "Grilled Chicken", "烤雞腿、白飯、時蔬與溏心蛋。", "牛皮紙餐盒裡的烤雞腿、白飯、小黃瓜、青菜與溏心蛋")}
        ${card(breast, "舒肥", "舒肥雞胸", "Sous Vide Breast", "切片雞胸、蔬菜與飯。", "牛皮紙餐盒裡的切片雞胸、白飯、南瓜、青菜與溏心蛋")}
        ${card(salmonCard, "鮮魚", "鮭魚餐盒", "Salmon Box", "鮭魚、時蔬、溏心蛋與飯。", "牛皮紙餐盒裡的烤鮭魚、白飯、檸檬、時蔬與溏心蛋")}
      </ul>
    </section>
    <section class="home-more">
      <details class="home-fold">
        <summary>高雄健身餐・健身餐盒・高蛋白便當</summary>
        <div class="seo">
          <p>減脂餐、低脂便當，也有舒肥雞胸。想少一點澱粉，可以選無飯。配菜每天更換，走<span class="nowrap">少油、少鹽</span>。</p>
          <p>外送健身餐可以看各店頁的 LINE、Foodpanda 或 Uber Eats 連結。</p>
        </div>
      </details>
      <details class="home-fold split-info">
        <summary>常見問題 <span>FAQ</span></summary>
        ${faqHtml}
        <p class="info-more"><a class="more" href="${rel(path, "/faq/")}">看全部問答</a></p>
      </details>
      <details class="home-fold">
        <summary>品牌文章 <span>Brand Journal</span></summary>
        <ul class="latest">${latest}</ul>
        <p class="info-more">想依區域慢慢挑店，可以看<a href="${rel(path, HEALTHY_MEAL_PATH)}">2026 高雄健康餐推薦</a>。</p>
        <p class="info-more"><a class="more" href="${rel(path, "/articles/")}">全部文章</a></p>
      </details>
    </section>
  </div>`;
  writePage(
    path,
    layout({
      title: "高雄健康餐、健康餐盒｜健人餐廚",
      description,
      path,
      body,
      bleed: true,
      hero: heroHtml,
      ...(lab
        ? {
            robots: "noindex, nofollow",
            canonicalPath: "/",
            head: `<link rel="stylesheet" href="${rel(path, "/assets/navigation.css")}">\n<link rel="stylesheet" href="${rel(path, "/assets/nav-fit.css")}">\n<link rel="stylesheet" href="${rel(path, "/assets/popup.css")}">\n<script src="${rel(path, "/assets/popup.js")}" defer><\/script>\n`,
          }
        : {
            // 首頁正式上線立體翻頁書：載入和試做頁相同的 popup.css 與 popup.js
            head: `<link rel="stylesheet" href="${rel(path, "/assets/navigation.css")}">\n<link rel="stylesheet" href="${rel(path, "/assets/nav-fit.css")}">\n<link rel="stylesheet" href="${rel(path, "/assets/popup.css")}">\n<script src="${rel(path, "/assets/popup.js")}" defer></script>\n`,
          }),
      graph: lab ? [] : [
        websiteNode(),
        orgNode(),
        faqLd(path, homeFaqItems()),
        {
          "@type": "ItemList",
          name: "健人餐廚分店",
          numberOfItems: data.stores.length,
          itemListElement: data.stores.map((store, index) => ({
            "@type": "ListItem",
            position: index + 1,
            name: displayName(store),
            url: canonical(storePath(store)),
          })),
        },
        ...data.stores.map(restaurantNode),
      ],
    }),
    "2026-12-14",
    { sitemap: !lab },
  );
}

const KH_SEARCH = {
  巨蛋店: {
    title: "健人餐廚巨蛋店菜單｜左營富民路健康餐",
    description: "健人餐廚巨蛋店在左營區富民路 420 號，鄰近捷運巨蛋站與高雄巨蛋。可看菜單，也能用 LINE、電話、Foodpanda、Uber Eats 訂健康餐。午餐、晚餐營業，週六公休。",
    primary: "高雄巨蛋健康餐盒",
    h1Area: "左營富民路・近捷運巨蛋站",
    intro: "高雄巨蛋健康餐盒可以到健人餐廚巨蛋店。店在左營區富民路 420 號，左營巨蛋健康便當也是向這間店訂。附近要找健康餐，可以先看這間的地址和營業時間。",
    nearby: "鄰近高雄捷運巨蛋站與高雄巨蛋。從富民路過來，用地圖找門牌 420 號即可。",
    about: "這間是左營巨蛋一帶的門市。招牌是炙烤蜜香雞腿，完整品項在菜單頁。中午 11:00–13:00、晚上 17:00–19:00，週六公休。",
    order: "要訂巨蛋店，可以用 LINE 線上點餐，或打 07-5560627。外送走 Foodpanda、Uber Eats。先訂再去拿，比較不會碰到午晚餐只開兩小時的空檔。",
    menuLine: "巨蛋店的餐盒和單點名稱，都在菜單頁。",
  },
  文自店: {
    title: "健人餐廚文自店菜單｜左營重化街健康餐",
    description: "健人餐廚文自店在左營區重化街 21 號，鄰近捷運生態園區站。週一到週日都有營業。可看菜單，也能用 LINE、電話、Foodpanda、Uber Eats 訂。",
    primary: "左營健康餐盒",
    h1Area: "左營重化街・近捷運生態園區站",
    intro: "左營健康餐盒可以到健人餐廚文自店。地址在左營區重化街 21 號（菜公里），左營區健康便當也是向這間店訂。文自店和巨蛋店都在左營，但這間開在重化街巷內。",
    nearby: "鄰近高雄捷運生態園區站。從博愛路轉進重化街，門牌是 21 號。",
    about: "文自店週一到週日都營業，時段一樣是中午 11:00–13:00、晚上 17:00–19:00。巨蛋店週六公休時，左營要吃健康餐可以改看這間的時間。",
    order: "文自店可以加 LINE 詢問或訂餐，電話是 07-3500615。外送有 Foodpanda、Uber Eats。品項名稱先看菜單，再決定要外帶或外送。",
    menuLine: "文自店要對品項，先打開菜單頁。",
  },
  中正店: {
    title: "健人餐廚中正店菜單｜新興復興一路健康餐",
    description: "健人餐廚中正店在新興區復興一路 73 號，鄰近逍遙園與捷運信義國小站。可看菜單，也能用 LINE、電話、Foodpanda、Uber Eats 訂。週六公休。",
    primary: "新興區健康餐盒",
    h1Area: "新興復興一路・近逍遙園",
    intro: "新興區健康餐盒可以到健人餐廚中正店。店在新興區復興一路 73 號（成功里），高雄新興區健康便當也是向這間店訂。Google 地圖店名寫作「健.人餐廚（中正店）」。",
    nearby: "店就在逍遙園旁邊，也鄰近高雄捷運信義國小站。從美麗島站過來則要再走一段。",
    about: "中正店服務新興區這一帶。中午 11:00–13:00、晚上 17:00–19:00，週六公休。要找中正店菜單，從這頁連到菜單即可。",
    order: "中正店可用 LINE 線上點餐，電話 07-2360786。外送有 Foodpanda、Uber Eats。午餐時段短，建議先訂再去復興一路拿。",
    menuLine: "中正店要看品項，打開菜單頁。",
  },
  四維店: {
    title: "健人餐廚四維店菜單｜苓雅四維二路健康餐",
    description: "健人餐廚四維店在苓雅區四維二路 94 號，位於四維路商辦區。晚上 16:30 開始營業。可看菜單，也能用 LINE、電話、Foodpanda、Uber Eats 訂企業餐盒。",
    primary: "苓雅區健康餐盒",
    h1Area: "苓雅四維二路・商辦區",
    intro: "苓雅區健康餐盒可以到健人餐廚四維店，就在四維二路 94 號（林泉里）。四維二路健康便當指的就是這間店。Google 地圖店名是「健人餐廚（四維店）企業餐盒」。",
    nearby: "店在苓雅四維路商辦區，附近多是辦公與住家，適合中午外帶。",
    about: "四維店晚上從 16:30 開始，比多數高雄門市早半小時。週六公休。公司要訂會議便當，可以直接打這間電話或用 LINE。",
    order: "四維店可用 LINE 線上點餐，電話 07-7210712。外送有 Foodpanda、Uber Eats。菜單與其他門市大致相同，實際供應以當天為準。",
    menuLine: "四維店可先看菜單，再決定要不要加訂會議便當。",
  },
  澄清店: {
    title: "健人餐廚澄清店菜單｜三民澄清路健康餐",
    description: "健人餐廚澄清店在三民區澄清路 329 號，Google 商家簡介寫鄰近澄清醫院。可看菜單，也能用 LINE、電話、Foodpanda、Uber Eats 訂。週六公休。",
    primary: "三民區健康餐盒",
    h1Area: "三民澄清路",
    intro: "三民區健康餐盒可以到健人餐廚澄清店，店在澄清路 329 號。澄清路健康便當指的就是這間店。Google 地圖店名是「健人餐廚（澄清店）醫院便當」。",
    nearby: "Google 商家簡介寫鄰近澄清醫院。店址在澄清路上，找門牌 329 號即可。",
    about: "澄清店在三民區澄清路，和榮總店不是同一間。中午 11:00–13:00、晚上 17:00–19:00，週六公休。醫院周邊要訂團體餐，簡介寫可以提前來電。",
    order: "澄清店可用 LINE 線上點餐，電話 07-3852520。外送有 Foodpanda、Uber Eats。先看菜單再訂，配菜依當天供應。",
    menuLine: "澄清店的餐盒名稱以菜單頁為準。",
  },
  榮總店: {
    title: "健人餐廚榮總店菜單｜三民鼎中路健康餐",
    description: "健人餐廚榮總店在三民區鼎中路 773 號，鄰近高雄榮民總醫院。可看菜單，也能用 LINE、電話、Foodpanda、Uber Eats 訂。週六公休。",
    primary: "三民區健康便當",
    h1Area: "三民鼎中路・近高雄榮總",
    intro: "三民區健康便當可以到健人餐廚榮總店。店在鼎中路 773 號（鼎盛里），鼎中路健康餐盒指的就是這間店。這間和澄清店都在三民區，但一個在鼎中路、一個在澄清路。",
    nearby: "鄰近高雄榮民總醫院。從鼎中路找門牌 773 號，文藻外語大學也在同一帶。",
    about: "榮總店中午 11:00–13:00、晚上 17:00–19:00，週六公休。要找榮總店菜單，從這頁進菜單頁。",
    order: "榮總店可以加 LINE 詢問或訂餐，電話 07-3509822。外送有 Foodpanda、Uber Eats。現場時段短，建議先訂再去拿。",
    menuLine: "榮總店要找菜單，從這頁連過去即可。",
  },
  三多店: {
    title: "健人餐廚三多店菜單｜前鎮三多二路健康餐",
    description: "健人餐廚三多店在前鎮區三多二路 355-1 號。週一到週日都有營業。可看菜單，也能用 LINE、電話、Foodpanda、Uber Eats 訂健康餐。",
    primary: "前鎮區健康餐盒",
    h1Area: "前鎮三多二路",
    intro: "前鎮區健康餐盒可以到健人餐廚三多店，地址在三多二路 355-1 號（復國里）。三多二路健康便當指的就是這間店。Google 地圖店名寫作「健人餐廚【三多店】」。",
    nearby: "店在前鎮區三多二路上，門牌 355-1 號。這一帶是前鎮與苓雅交界附近的住商混合路段，用地圖導航最準。",
    about: "三多店週一到週日都營業，中午 11:00–13:00、晚上 17:00–19:00。前鎮要找健康餐，可以先看這間的時間和訂餐方式。",
    order: "三多店可用 LINE 線上點餐，電話 07-3388796。外送有 Foodpanda、Uber Eats。菜單品項以菜單頁為準。",
    menuLine: "三多店的餐盒清單在菜單頁。",
  },
  鳳山店: {
    title: "健人餐廚鳳山店菜單｜鳳山自由路健康餐",
    description: "健人餐廚鳳山店在鳳山區自由路 6 號，鄰近捷運鳳山站。週一至週五營業，中午開到 13:30，週六日公休。可看菜單，也能用 LINE、電話、Foodpanda、Uber Eats 訂。",
    primary: "鳳山健康餐盒",
    h1Area: "鳳山自由路・近捷運鳳山站",
    intro: "鳳山健康餐盒可以到健人餐廚鳳山店，店在鳳山區自由路 6 號（鎮西里）。鳳山健康便當也是向這間店訂。鳳山店的營業日和高雄其他門市不一樣。",
    nearby: "店就在高雄捷運鳳山站旁邊，自由路上。從鳳山車站過來也可以用地圖找自由路 6 號。",
    about: "鳳山店只有週一到週五營業，中午 11:00–13:30、晚上 17:00–19:00，週六、週日公休。中午比其他高雄門市多開半小時。",
    order: "鳳山店可用 LINE 線上點餐，電話 07-7191141。外送有 Foodpanda、Uber Eats。週末要吃，得改看其他有營業的門市。",
    menuLine: "鳳山店平日要點什麼，先看菜單。",
  },
};

const HC_SEARCH = {
  竹科店: {
    title: "健人餐廚竹科店菜單｜新竹光復路一段",
    description: "健人餐廚竹科店在新竹市東區光復路一段 389 號。週一至週六營業，週日休息。可看菜單，電話 03-579-5228，也能用 Uber Eats 訂。",
    primary: "新竹竹科健康餐盒",
    h1Area: "新竹光復路一段",
    intro: "新竹健康餐盒可以到健人餐廚竹科店。地址在新竹市東區光復路一段 389 號。新竹竹科健康餐盒指的就是這間店。店名是竹科，門牌在光復路一段。",
    nearby: "店在光復路一段上。新莊車站在同一帶，實際路程以地圖為準。",
    about: "竹科店週一到週六營業，中午 11:00–13:30、晚上 17:00–19:30，週日休息。新竹要找健康餐，可以先核對這間的電話和時間。",
    order: "竹科店可打 03-579-5228，外送目前頁面上有 Uber Eats。品項先看菜單，再決定外帶或外送。",
    menuLine: "竹科店的餐盒名稱看菜單頁。",
  },
  馬偕店: {
    title: "健人餐廚馬偕店菜單｜新竹光復路二段",
    description: "健人餐廚馬偕店在新竹市東區光復路二段 263 號，鄰近新竹馬偕紀念醫院。週一至週六營業，晚上 16:30 開始。電話 03-575-1518，也可 Uber Eats。",
    primary: "新竹馬偕健康餐盒",
    h1Area: "新竹光復路二段・近馬偕醫院",
    intro: "新竹健康餐盒可以到健人餐廚馬偕店。地址在新竹市東區光復路二段 263 號。新竹馬偕健康餐盒指的就是這間店。這間和竹科店都在光復路，但一個在一段、一個在二段。",
    nearby: "鄰近新竹馬偕紀念醫院。店在光復路二段，找門牌 263 號即可。",
    about: "馬偕店週一到週六營業，中午 11:00–13:30、晚上 16:30–19:00，週日休息。晚上開始時間和竹科店不同。",
    order: "馬偕店電話 03-575-1518，外送可走 Uber Eats。菜單先看品項名稱，供應以門市當天為準。",
    menuLine: "馬偕店要對品項，打開菜單頁即可。",
  },
  巨城店: {
    title: "健人餐廚巨城店菜單｜新竹民生路",
    description: "健人餐廚巨城店在新竹市東區民生路 131 號，鄰近遠東巨城購物中心。週一至週六營業，週日休息。電話 03-535-6025，也可 Uber Eats。",
    primary: "新竹巨城健康餐盒",
    h1Area: "新竹民生路・近巨城",
    intro: "新竹健康餐盒可以到健人餐廚巨城店。地址在新竹市東區民生路 131 號。新竹巨城健康餐盒指的就是這間店。巨城店開在民生路，不是在購物中心裡面。",
    nearby: "鄰近遠東巨城購物中心。從巨城走到民生路 131 號，用地圖看最清楚。",
    about: "巨城店週一到週五中午 11:00–13:00、晚上 16:30–19:30；週六晚上到 19:00，週日休息。時間和竹科、馬偕店都不完全一樣。",
    order: "巨城店電話 03-535-6025，外送可走 Uber Eats。要找巨城店菜單，從這頁進菜單頁。",
    menuLine: "巨城店的餐盒清單在菜單頁。",
  },
  成功店: {
    title: "健人餐廚成功店菜單｜竹北成功一街",
    description: "健人餐廚成功店在竹北市成功一街 26 號，鄰近遠東百貨竹北店。原為嘉豐店。週一至週六營業，週日休息。電話 03-668-5770，也可 Uber Eats。",
    primary: "竹北健康餐盒",
    h1Area: "竹北成功一街・近遠東百貨",
    intro: "竹北健康餐盒可以到健人餐廚成功店。地址在新竹縣竹北市成功一街 26 號。成功店是從嘉豐店搬過來的，現在營業的是成功店。",
    nearby: "鄰近遠東百貨竹北店。店在成功一街，門牌 26 號。",
    about: "成功店週一到週六營業，中午 11:00–13:30、晚上 17:00–19:30，週日休息。竹北要找健康餐，先看這間地址和電話。",
    order: "成功店電話 03-668-5770，外送可走 Uber Eats。Google 地圖店名仍寫原嘉豐店，找店時認成功一街 26 號即可。",
    menuLine: "成功店要看餐盒名稱，先打開菜單頁。",
  },
};

// 各店頁最上面：7 週年活動橫幅（完整顯示，不裁切）
function storeAnnivHero(store, path) {
  const alt = `健·人餐廚（${store.short}）歡慶 7 週年，抽日本來回機票`;
  return `<img class="store-anniv" src="${rel(path, "/images/anniv7-banner.webp")}" width="1800" height="820" alt="${escapeHtml(alt)}" decoding="async" fetchpriority="high">`;
}

// 各店頁最上面：3D 動畫主視覺（影片裡只有牆面、手與紙袋，大字與按鈕全是網頁文字）
// 主視覺大字依縣市：高雄 8 店共用 KAOHSIUNG，新竹與竹北 4 店共用 HSINCHU。影片也依縣市共用兩支。
const STORE_HERO_WORD = {
  巨蛋店: "KAOHSIUNG", 中正店: "KAOHSIUNG", 四維店: "KAOHSIUNG", 澄清店: "KAOHSIUNG", 文自店: "KAOHSIUNG", 榮總店: "KAOHSIUNG",
  三多店: "KAOHSIUNG", 鳳山店: "KAOHSIUNG", 竹科店: "HSINCHU", 馬偕店: "HSINCHU", 巨城店: "HSINCHU", 成功店: "HSINCHU",
};
const STORE_EYEBROW = {
  巨蛋店: "KAOHSIUNG / ZUOYING", 中正店: "KAOHSIUNG / XINXING", 四維店: "KAOHSIUNG / LINGYA", 澄清店: "KAOHSIUNG / SANMIN",
  文自店: "KAOHSIUNG / ZUOYING", 榮總店: "KAOHSIUNG / SANMIN", 三多店: "KAOHSIUNG / QIANZHEN", 鳳山店: "KAOHSIUNG / FENGSHAN",
  竹科店: "HSINCHU / EAST DISTRICT", 馬偕店: "HSINCHU / EAST DISTRICT", 巨城店: "HSINCHU / EAST DISTRICT", 成功店: "HSINCHU COUNTY / ZHUBEI",
};

// 「LINE 線上點餐」：各店 LINE 線上點餐連結（data/stores.json 的 line_order_url）；沒有的店用該店 LINE 官方帳號 line_url；兩個都沒有的店不放這顆按鈕。
function storeHeroSection(store, path, seo = null) {
  const slug = cityKey(store) === "新竹" ? "hc" : "kh";
  const word = STORE_HERO_WORD[store.short];
  const eyebrow = STORE_EYEBROW[store.short];
  if (!slug || !word || !eyebrow) throw new Error(`缺少門市主視覺設定：${store.short}`);
  const mp4 = rel(path, `/assets/video/store-hero-${slug}.mp4`);
  const poster = rel(path, `/assets/video/store-hero-${slug}-poster.webp`);
  // 影片開始前顯示進場第一格（沒有紙袋），不會先閃出最後的樣子；靜態海報（減少動態用）是進場完成後的畫面
  const first = rel(path, `/assets/video/store-hero-${slug}-first.webp`);
  const lineUrl = storeLineHref(store);
  const lineLabel = storeLineLabel(store);
  const address = store.address.replace(/^\d+\s*/, "");
  const label = `健人餐廚（${store.short}）`;
  const alt = `${label}門市主視覺：橘紅色牆面前的大字 ${word}，一隻手提著印有笑臉的橘色紙袋`;
  const pin = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="10" r="2.4" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>`;
  const lineBtn = lineUrl
    ? `<a class="shb shb-line" href="${escapeHtml(lineUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(lineLabel)}</a>`
    : "";
  return `<section class="store-hero" aria-label="${escapeHtml(label)}">
  <div class="store-hero-inner">
    <div class="store-hero-media">
      <video class="store-hero-video" autoplay muted loop playsinline webkit-playsinline preload="auto" width="720" height="886" poster="${first}" aria-label="${escapeHtml(alt)}">
        <source src="${mp4}" type="video/mp4">
      </video>
      <img class="store-hero-poster" src="${poster}" width="720" height="886" alt="${escapeHtml(alt)}" decoding="async">
    </div>
    <div class="store-hero-info">
      <p class="store-eyebrow"><span class="store-eyebrow-rule" aria-hidden="true"></span><span>${escapeHtml(eyebrow)}</span></p>
      <h1 class="store-title"><span class="store-brand">健人餐廚</span><span class="store-name">${escapeHtml(store.short)}</span>${
        seo?.h1Area ? `<span class="store-area">${escapeHtml(seo.h1Area)}</span>` : ""
      }</h1>
      <div class="store-addr">
        <p class="store-addr-text">${escapeHtml(address)}</p>
        <a class="store-pin" href="${escapeHtml(store.google_maps_place_url)}" target="_blank" rel="noopener noreferrer" aria-label="在 Google 地圖開啟${escapeHtml(label)}">${pin}</a>
      </div>
      <div class="store-cta${lineBtn ? "" : " store-cta-solo"}">
        ${lineBtn}
        <a class="shb shb-menu" href="${rel(path, "/menu/")}">看菜單</a>
      </div>
    </div>
  </div>
  <script>
  (function () {
    var v = document.currentScript.parentNode.querySelector("video.store-hero-video");
    if (!v) return;
    var LOOP_FROM = 2.8667; // 進場動畫（約 2.9 秒）只播一次，之後從這裡接回去循環紙袋輕輕擺動的段落
    var mq = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
    function reduced() { return !!(mq && mq.matches); }
    function play() {
      if (reduced()) { v.pause(); return; }
      v.muted = true; v.defaultMuted = true;
      var p = v.play(); if (p && p.catch) p.catch(function () {});
    }
    v.loop = false; // 有 JavaScript 時由下面接回循環點；沒有時保留 loop 屬性整支重播
    function wrap() {
      if (!reduced() && v.duration && !v.paused && v.currentTime >= v.duration - 0.035) {
        try { v.currentTime = LOOP_FROM; } catch (e) {}
      }
      requestAnimationFrame(wrap);
    }
    requestAnimationFrame(wrap);
    v.addEventListener("ended", function () {
      if (reduced()) return;
      try { v.currentTime = LOOP_FROM; } catch (e) {}
      play();
    });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && v.paused) play();
    });
    ["touchend", "pointerup", "click", "keydown"].forEach(function (ev) {
      document.addEventListener(ev, function () { if (v.paused) play(); }, { passive: true, capture: true });
    });
    if (mq && mq.addEventListener) mq.addEventListener("change", function () { if (reduced()) v.pause(); else play(); });
    play();
  })();
  <\/script>
</section>`;
}


// 門市頁底部：沿用主視覺卡片的樣式（奶油底、橘色圓角按鈕、圓形地圖圖釘）
const SB_PIN = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="10" r="2.4" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>`;
function sbPill(href, label, kind, external) {
  const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : "";
  return `<a class="sb-btn sb-${kind}" href="${href}"${attrs}>${label}</a>`;
}
const HEALTHY_MEAL_PATH = "/articles/kaohsiung-healthy-meal-recommendation/";
const ZUOYING_MEAL_PATH = "/articles/zuoying-healthy-meal/";

// 高雄門市頁底部延伸閱讀：錨點依店家所在區域變化，避免每頁同一句。
const KH_MEAL_READMORE = {
  巨蛋店: (href) => `在巨蛋附近比較幾家店，可以看<a href="${href}">依區域整理的高雄健康餐</a>。左營這一帶也可以看<a href="${href.replace(/kaohsiung-healthy-meal-recommendation\/?$/, "zuoying-healthy-meal/")}">左營健康餐推薦</a>。`,
  文自店: (href) => `左營還想看看別家，整理在<a href="${href}">高雄健康餐推薦</a>。同一區的店也可以看<a href="${href.replace(/kaohsiung-healthy-meal-recommendation\/?$/, "zuoying-healthy-meal/")}">左營健康餐推薦</a>。`,
  中正店: (href) => `新興區以外的選擇，可以看<a href="${href}">高雄健康餐盒清單</a>。新興這一帶也可以看<a href="${href.replace(/kaohsiung-healthy-meal-recommendation\/?$/, "xinxing-healthy-meal/")}">新興健康餐推薦</a>。`,
  四維店: (href) => `苓雅附近想換口味，可以看<a href="${href}">依區域挑的高雄健康餐盒</a>。苓雅這一帶也可以看<a href="${href.replace(/kaohsiung-healthy-meal-recommendation\/?$/, "lingya-healthy-meal/")}">苓雅健康餐推薦</a>。`,
  澄清店: (href) => `三民區還有哪些店可以考慮，看<a href="${href}">高雄健康餐推薦清單</a>。三民這一帶也可以看<a href="${href.replace(/kaohsiung-healthy-meal-recommendation\/?$/, "sanmin-healthy-meal/")}">三民健康餐推薦</a>。`,
  榮總店: (href) => `想對照其他區域的店，可以看<a href="${href}">高雄健康餐盒怎麼挑</a>。鼎中、澄清這一帶也可以看<a href="${href.replace(/kaohsiung-healthy-meal-recommendation\/?$/, "sanmin-healthy-meal/")}">三民健康餐推薦</a>。`,
  三多店: (href) => `前鎮一帶想多看幾家，整理在<a href="${href}">附近可以參考的高雄健康餐</a>。三多、亞灣這一帶也可以看<a href="${href.replace(/kaohsiung-healthy-meal-recommendation\/?$/, "qianzhen-healthy-meal/")}">前鎮健康餐推薦</a>。`,
  鳳山店: (href) => `鳳山以外的區域，可以看<a href="${href}">2026 高雄健康餐推薦</a>。五甲、文山這一帶也可以看<a href="${href.replace(/kaohsiung-healthy-meal-recommendation\/?$/, "fengshan-healthy-meal/")}">鳳山健康餐推薦</a>。`,
  竹科店: (href) => `竹科、光復路這一帶也可以看<a href="${href.replace(/kaohsiung-healthy-meal-recommendation\/?$/, "hsinchu-east-healthy-meal/")}">新竹東區健康餐推薦</a>。`,
  馬偕店: (href) => `馬偕、光復路二段這一帶也可以看<a href="${href.replace(/kaohsiung-healthy-meal-recommendation\/?$/, "hsinchu-east-healthy-meal/")}">新竹東區健康餐推薦</a>。`,
  巨城店: (href) => `巨城、民生路這一帶也可以看<a href="${href.replace(/kaohsiung-healthy-meal-recommendation\/?$/, "hsinchu-east-healthy-meal/")}">新竹東區健康餐推薦</a>。`,
  成功店: (href) => `成功一街這一帶也可以看<a href="${href.replace(/kaohsiung-healthy-meal-recommendation\/?$/, "zhubei-healthy-meal/")}">竹北健康餐推薦</a>。`,
};

const ARTICLE_MEAL_READMORE = {
  "kaohsiung-8-stores": (href) => `想順便比較其他店，可以看<a href="${href}">依區域整理的高雄健康餐</a>。`,
  "kaohsiung-high-protein-bento": (href) => `除了主菜怎麼挑，也可以看<a href="${href}">高雄健康餐盒清單</a>。`,
  "kaohsiung-arena-lunch": (href) => `巨蛋附近若想多看幾家，整理在<a href="${href}">高雄健康餐推薦</a>。`,
};

const GUIDE_MEAL_READMORE = {
  "kaohsiung-healthy-bento-guide": (href) => `想看高雄還有哪些店，可以看<a href="${href}">依區域整理的高雄健康餐盒</a>。`,
  "how-to-order-healthy-bento": (href) => `訂之前若還在挑店，可以看<a href="${href}">高雄健康餐推薦</a>。`,
  "office-worker-lunch-bento-guide": (href) => `若想比較不同區的店，可以看<a href="${href}">高雄健康餐盒怎麼挑</a>。`,
};

function mealReadMoreBlock(path, sentence) {
  if (!sentence) return "";
  return `<aside class="faq-more">
    <h2>延伸閱讀</h2>
    <p>${sentence(rel(path, HEALTHY_MEAL_PATH))}</p>
  </aside>`;
}

function storeBottomSection(store, path, seo, desc) {
  const label = `健人餐廚（${store.short}）`;
  const address = store.address.replace(/^\d+\s*/, "");
  const map = `<div class="store-addr sb-addr">
      <p class="store-addr-text">${escapeHtml(address)}</p>
      <a class="store-pin" href="${store.google_maps_place_url}" target="_blank" rel="noopener noreferrer" aria-label="在 Google 地圖開啟${escapeHtml(label)}">${SB_PIN}</a>
    </div>`;
  const order = [];
  if (store.line_url) order.push(sbPill(store.line_url, `LINE ${escapeHtml(store.line_id)}`, "fill", true));
  if (store.foodpanda) order.push(sbPill(store.foodpanda, "Foodpanda", "line", true));
  if (store.ubereats) order.push(sbPill(store.ubereats, "Uber Eats", "line", true));
  const orderHtml = order.length
    ? `<div class="sb-grid">${order.join("")}</div>`
    : `<p>訂餐請來電 ${escapeHtml(store.phone)}。</p>`;
  const more = [];
  if (store.facebook) more.push(sbPill(store.facebook, "Facebook 粉專", "line", true));
  if (store.google_review_url) more.push(sbPill(store.google_review_url, "留下評論", "line", true));
  const menuLabel = seo ? `看${escapeHtml(seo.primary)}的菜單` : "看菜單";
  const mealMore = KH_MEAL_READMORE[store.short];
  const mealHtml = mealMore ? `<p class="sb-read">${mealMore(rel(path, HEALTHY_MEAL_PATH))}</p>` : "";
  const qaHtml =
    cityKey(store) === "高雄"
      ? `<p class="sb-read">外帶時段看<a href="${rel(path, "/articles/kaohsiung-takeout-bento/")}">高雄外帶餐盒怎麼選</a>。公司或活動要一次訂多份，看<a href="${rel(path, "/articles/kaohsiung-group-order-bento/")}">高雄企業團體訂餐、會議便當怎麼訂</a>。</p>`
      : "";
  return `<section class="store-bottom" aria-label="${escapeHtml(store.short)}地圖與訂餐">
  <div class="store-bottom-inner">
    ${map}
    <h2 class="sb-h">怎麼訂</h2>
    ${orderHtml}
    ${more.length ? `<div class="sb-grid sb-more">${more.join("")}</div>` : ""}
    ${desc ? `<div class="sb-desc"><h2>Google 商家簡介</h2><p>${escapeHtml(desc)}</p></div>` : ""}
    <div class="sb-grid sb-menu">${sbPill(rel(path, "/menu/"), menuLabel, "line", false)}</div>
    ${mealHtml}
    ${qaHtml}
  </div>
</section>`;
}

function storePage(store) {
  const path = storePath(store);
  const note = hoursNote(store);
  const desc = publicDesc(store);
  const seo = KH_SEARCH[store.short] || HC_SEARCH[store.short] || null;
  if (!seo) throw new Error(`缺少搜尋文案：${store.short}`);
  const near = landmarks(store);
  const channels = orderChannels(store);
  const description = seo.description
    ? seo.description
    : `${seo.primary}：${displayName(store)}，${store.address}，電話 ${store.phone}。${store.hours_summary}。${
        channels.length ? `可看菜單，或用 ${channels.join("、")} 訂。` : ""
      }營業時間以門市公告為準。`;
  const rows = store.hours
    ? DAYS.map(
        (day) => `<tr><th scope="row">${day}</th><td>${escapeHtml(hourLabel(store.hours[day]))}</td></tr>`,
      ).join("")
    : "";
  const hoursLead = store.hours_summary ? `Google 商家營業時間：${store.hours_summary}` : "";
  const rest = `
  <p class="crumb"><a href="${rel(path, "/")}">首頁</a> / ${escapeHtml(store.short)}</p>
  ${storeAnnivHero(store, path)}
  ${
    seo
      ? `<h2 class="place">${escapeHtml(seo.primary)}</h2>
  <div class="store-copy">
  <p>${escapeHtml(seo.intro)}</p>
  ${seo.about ? `<p>${escapeHtml(seo.about)}</p>` : ""}
  </div>`
      : ""
  }
  ${
    store.google_name && store.google_name !== displayName(store)
      ? `<p class="note">Google 地圖店名：${escapeHtml(store.google_name)}。</p>`
      : ""
  }
  ${store.relocated_from ? `<p class="note">成功店是從${escapeHtml(store.relocated_from)}搬過來的，現在營業的是成功店。</p>` : ""}
  ${
    store.rating
      ? `<p>Google 地圖 ${store.rating} 星，${store.reviews} 則評論（${escapeHtml(store.google_data_captured)} 資料）。</p>`
      : ""
  }
  <dl class="facts">
    <div><dt>地址</dt><dd>${escapeHtml(store.address)}</dd></div>
    <div><dt>電話</dt><dd><a href="${telHref(store.phone)}">${escapeHtml(store.phone)}</a></dd></div>
  </dl>
  ${near ? `<h2>附近</h2><p>${escapeHtml(near)}</p>` : ""}
  ${
    seo?.order
      ? `<h2>訂餐方式</h2>
  <div class="store-copy">
  <p>${nowrapPhones(seo.order)}</p>
  <p>${escapeHtml(seo.menuLine || "餐盒和單點名稱在菜單頁。")}<a class="nowrap-link" href="${rel(path, "/menu/")}">看菜單</a></p>
  </div>`
      : ""
  }
  <h2>營業時間</h2>
  <p>${escapeHtml(hoursLead)}</p>
  ${rows ? `<table class="hours"><tbody>${rows}</tbody></table>` : ""}
  ${note ? `<p class="note">${escapeHtml(note)}</p>` : ""}
  <p>營業時間以門市公告為準。</p>
  <h2>地圖</h2>
  <iframe class="map" title="${escapeHtml(displayName(store))}地圖" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="${mapSrc(store)}"></iframe>
</div>`;
  const body = `${storeHeroSection(store, path, seo)}
<div class="wrap page">${rest}
  ${storeBottomSection(store, path, seo, desc)}`;
  writePage(
    path,
    layout({
      title: seo.title,
      description,
      path,
      body,
      bleed: true,
      storeHero: true,
      graph: [
        orgNode(),
        restaurantNode(store),
        crumbs([{ name: "首頁", path: "/" }, { name: store.short, path }]),
      ],
    }),
    "2026-12-29",
  );
}

function priceLine(item) {
  if (!config.showPrices) return "";
  const groups = new Map();
  for (const store of data.stores) {
    const price = item.prices[store.short];
    if (price == null) continue;
    const key = String(price);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(store.short);
  }
  const text = [...groups.entries()]
    .map(([price, names]) => `${names.join("、")} ${price} 元`)
    .join("；");
  return `<p class="price">Foodpanda 原價（新台幣）：${escapeHtml(text)}。</p>`;
}

function menuOffers(item) {
  if (!config.showPrices) return undefined;
  const groups = new Map();
  for (const store of data.stores) {
    const price = item.prices[store.short];
    if (price == null) continue;
    const key = String(price);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(store.short);
  }
  return [...groups.entries()].map(([price, names]) => ({
    "@type": "Offer",
    priceCurrency: "TWD",
    price,
    description: `Foodpanda 原價，${names.join("、")}`,
  }));
}

const onlineMenu = JSON.parse(readFileSync(join(root, "data/menu_online.json"), "utf8"));

// 價格只收錄店內菜單圖 brand/menu/menu-board.jpg 上清楚可讀、且品名能對上的項目。
// 餐盒列一般價與會員價；單點欄只標會員價；飲品為圖上標價。對不上或寫時價的品項不標價。
const MENU_BOARD_PRICES = {
  炙烤蜜香雞腿: { general: 139, member: 129 },
  舒肥嫩雞胸: { general: 135, member: 125 },
  泰式炒打拋: { general: 129, member: 119 },
  香煎豬里肌: { general: 145, member: 135 },
  慢烤蒲燒鯛: { general: 145, member: 135 },
  清炒薑汁燒肉: { general: 139, member: 129 },
  BBQ醬烤雞腿: { general: 145, member: 135 },
  五香滷雞腿: { general: 135, member: 125 },
  舒肥嫩牛排: { general: 229, member: 219 },
  炙燒鮭魚菲力: { general: 219, member: 209 },
  健人輕蔬食: { general: 115, member: 105 },
  "【單】炙烤蜜香雞腿": { member: 65 },
  "【單】BBQ醬烤雞腿": { member: 70 },
  "【單】舒肥嫩雞胸": { member: 50 },
  "【單】泰式炒打拋": { member: 35 },
  "【單】慢烤蒲燒鯛": { member: 30 },
  "【單】炙燒鮭魚菲力": { member: 145 },
  冰心地瓜: { member: 40 },
  "『瓶裝』東爵醇厚奶": { price: 39 },
  "『瓶裝』季節果醋飲": { price: 39 },
  "『瓶裝』無糖高纖豆漿": { price: 45 },
};

function menuBoardPrice(title) {
  return MENU_BOARD_PRICES[title] || null;
}

function menuPriceHtml(title) {
  const price = menuBoardPrice(title);
  if (!price) return "";
  if (price.general != null) {
    return `<p class="mi-price">NT$ ${price.general}<span>一般</span> · 會員 NT$ ${price.member}</p>`;
  }
  if (price.member != null) {
    return `<p class="mi-price">會員 NT$ ${price.member}</p>`;
  }
  return `<p class="mi-price">NT$ ${price.price}</p>`;
}

function menuPriceOffer(title) {
  const price = menuBoardPrice(title);
  if (!price) return undefined;
  if (price.general != null) {
    return {
      "@type": "Offer",
      priceCurrency: "TWD",
      price: price.general,
      description: `店內菜單一般價，會員 NT$ ${price.member}`,
    };
  }
  const amount = price.member != null ? price.member : price.price;
  return {
    "@type": "Offer",
    priceCurrency: "TWD",
    price: amount,
    description: price.member != null ? "店內菜單會員價" : "店內菜單標價",
  };
}

// 品名換行：括號內容、數字＋單位各自不拆開，只在標點或空白處換行
function menuItemTitle(title) {
  const parts = title.split(/(【[^】]*】|『[^』]*』|（[^）]*）|\([^)]*\))/).filter(Boolean);
  return parts
    .map((part) => {
      const html = escapeHtml(part).replace(/(\d+(?:\.\d+)?\s?(?:g|kg|ml)?)(?![\d])/g, '<span class="nw">$1</span>');
      if (!/^[【『（(]/.test(part)) return html;
      // 括號內容太長時，只在「+」後面換行
      return `<span class="nw">${html.replace(/\+/g, "+<wbr>")}</span>`;
    })
    .join("<wbr>");
}

function onlineMenuSections(path) {
  const desc = (lines) => lines.map((line) => escapeHtml(line)).join("<br>");
  return onlineMenu.categories
    .filter((cat) => cat.items.length)
    .map((cat) => {
      const cards = cat.items
        .map((item) => {
          const src = item.image ? toWebp("", item.image, 640) : null;
          return `<li class="mi-card">
          ${src ? sizedImg(path, src, item.title, ` class="mi-photo" loading="lazy" decoding="async"`) : ""}
          <div class="mi-body">
            <h3>${menuItemTitle(item.title)}</h3>
            ${menuPriceHtml(item.title)}
            ${item.description.length ? `<p>${desc(item.description)}</p>` : ""}
          </div>
        </li>`;
        })
        .join("\n");
      return `<section class="mi-section"><h2>${escapeHtml(cat.category)}</h2>
    ${cat.description.length ? `<p class="mi-cat-desc">${desc(cat.description)}</p>` : ""}
    <ul class="mi-grid">${cards}</ul></section>`;
    })
    .join("\n");
}

function menuPage() {
  const path = "/menu/";
  const menuBoard = toWebp("brand/menu/menu-board.jpg", "images/menu-board.webp", 1791);
  const body = `
  <p class="crumb"><a href="${rel(path, "/")}">首頁</a> / 菜單</p>
  <h1>健康餐盒菜單</h1>
  <p>這份健康餐菜單列出健人餐廚的健康餐盒與單點。招牌是炙烤蜜香雞腿餐盒；想吃清爽一點，可以看舒肥嫩雞胸。高雄舒肥雞胸餐盒是有飯的舒肥嫩雞胸餐盒；舒肥嫩雞胸餐盒（無飯）沒有飯，對應高雄無飯便當。配菜每天更換。卡片上的價格來自店內菜單圖：餐盒標一般價與會員價，單點標會員價；圖上沒有的品項不標價。實際金額以門市為準。</p>
  <figure class="menu-board">
    <a href="${rel(path, menuBoard)}" target="_blank" rel="noopener">${sizedImg(path, menuBoard, "健·人餐廚菜單：首選餐盒、餐盒、蔬食餐盒、單點品項與飲品")}</a>
    <figcaption>點圖片可以看大圖。</figcaption>
  </figure>
  ${onlineMenuSections(path)}
  <p class="info-more">挑餐盒、訂餐的說明：<a href="${rel(path, "/guide/how-to-order-healthy-bento/")}">健康餐盒怎麼訂</a>、<a href="${rel(path, "/guide/office-worker-lunch-bento-guide/")}">上班族健康便當怎麼訂</a>。想對照其他店家，可以看<a href="${rel(path, HEALTHY_MEAL_PATH)}">高雄健康餐盒依區域怎麼挑</a>。</p>`;
  const menuLd = {
    "@type": "Menu",
    "@id": `${canonical(path)}#menu`,
    name: "健人餐廚菜單",
    url: canonical(path),
    inLanguage: "zh-Hant",
    image: canonical(menuBoard),
    hasMenuSection: onlineMenu.categories
      .filter((cat) => cat.items.length)
      .map((cat) => ({
        "@type": "MenuSection",
        name: cat.category,
        hasMenuItem: cat.items.map((item) => {
          const entry = { "@type": "MenuItem", name: item.title };
          if (item.description.length) entry.description = item.description.join(" ");
          if (item.image) entry.image = canonical(`/${item.image}`);
          const offer = menuPriceOffer(item.title);
          if (offer) entry.offers = offer;
          return entry;
        }),
      })),
  };
  writePage(
    path,
    layout({
      title: "健康餐盒菜單｜健人餐廚・健康餐與舒肥雞胸",
      description: "健人餐廚健康餐菜單：炙烤蜜香雞腿、舒肥嫩雞胸、無飯舒肥雞胸等健康餐盒。配菜每天更換，可從高雄、新竹與竹北門市挑選後訂餐。",
      path,
      body,
      graph: [orgNode(), menuLd, crumbs([{ name: "首頁", path: "/" }, { name: "菜單", path }])],
    }),
    "2026-12-14",
  );
}

function faqEntries() {
  const lineLines = data.stores
    .filter((store) => store.line_url)
    .map((store) => `${store.short} ${store.line_id} ${store.line_url}`);
  return [
    {
      q: "健康餐、健康餐盒在哪裡買得到？",
      a: "健康餐盒通常是一份主菜搭配飯和幾樣蔬菜，可以外帶或外送。想找附近的店，可以用地圖搜尋「健康餐」。\n健人餐廚在高雄有 8 間：左營巨蛋店、左營文自店、新興中正店、苓雅四維店、三民澄清店、三民榮總店、前鎮三多店、鳳山店。新竹市有竹科店、馬偕店、巨城店，竹北有成功店（從嘉豐店搬過去）。各店地址、電話和地圖在分店頁。",
    },
    {
      q: "健康餐可以外送嗎？",
      a: "可以，很多健康餐盒店都能透過外送平台訂。\n健人餐廚高雄 8 間都可以用 Foodpanda 和 Uber Eats 外送；新竹竹科店、馬偕店、巨城店和竹北成功店可以用 Uber Eats。各店連結在分店頁，也可以加各店 LINE 詢問。外送範圍和費用依平台顯示為準。",
    },
    {
      q: "公司或團體可以訂企業餐盒、會議便當嗎？",
      a: "可以，很多便當店接受公司午餐、會議便當這類團體訂購。\n健人餐廚每一間門市都可以接企業訂購。請直接聯絡離你最近的門市，用 LINE 或電話都可以，門市會依人數和需求安排。",
      link: { href: "/group-order/", label: "企業餐盒、團體訂餐說明" },
    },
    {
      q: "健康餐盒怎麼線上訂？可以用 LINE 訂嗎？",
      a: `線上訂餐常見的方式有外送平台和店家的 LINE。\n健人餐廚高雄每一間都有自己的 LINE 官方帳號，可以加 LINE 訂餐或詢問，也可以用 Foodpanda、Uber Eats。\n${lineLines.join("\n")}`,
    },
    {
      q: "健康餐店的營業時間怎麼看？",
      a: "營業時間每間店不一樣，出門前建議先看該店的 Google 地圖或直接打電話。\n健人餐廚大多在午餐和晚餐兩個時段營業，部分門市有固定公休日。每間店的時間列在各分店頁，以門市公告為準。",
    },
    {
      q: "想吃清爽一點、澱粉少一點的健康便當，可以怎麼選？",
      a: "一般會挑蔬菜多、主菜是雞胸或魚類的便當。\n健人餐廚菜單有舒肥嫩雞胸餐盒，也有無飯的舒肥雞胸，以菜代飯。另外有炙燒鮭魚、薄鹽烤鯖魚等餐盒。配菜每天更換，不能指定。",
    },
    {
      q: "健康餐是什麼？健康餐盒裡通常有什麼？",
      a: "健康餐、健康餐盒一般是指一份有主菜、飯和多種蔬菜的餐點，常見主菜是雞肉、魚或牛肉。\n健人餐廚的餐盒有雞肉、魚類、豬肉、牛肉等主菜可以選，招牌是炙烤蜜香雞腿，配菜每天更換。完整品項在菜單頁。",
    },
    {
      q: "健康餐盒有標熱量嗎？",
      a: "有些健康餐品牌會在菜單上標熱量，有些沒有。\n健人餐廚目前沒有公開各餐點的熱量或蛋白質公克數。想知道某樣餐點的內容，可以看菜單頁，或問門市。",
    },
    {
      q: "有素食的健康餐嗎？",
      a: "有些健康餐店會提供蔬食餐盒，但每家內容不一樣，點之前可以先看菜單或問店家。\n健人餐廚菜單有「健人輕蔬食」，是八道配菜，但不是全素，含五辛。",
    },
    {
      q: "增肌的人可以點什麼？",
      a: "一般會挑蛋白質比較多的主菜，例如雞胸、牛肉、魚。\n健人餐廚菜單有舒肥嫩雞胸、重量級舒肥嫩雞胸，也有「增肌好搭餐」（滑蛋＋單點舒肥嫩雞胸）。本網站不標蛋白質公克數。",
    },
    {
      q: "招牌是什麼？",
      a: "招牌是炙烤蜜香雞腿。菜單頁還有其他餐盒和單點的名稱與說明。不是每一項都會出現在每一間店的 Foodpanda 菜單上。",
    },
  ];
}

function faqPage() {
  const path = "/faq/";
  const faqs = faqEntries();
  const body = `
  <p class="crumb"><a href="${rel(path, "/")}">首頁</a> / 問答</p>
  <h1>常見問題</h1>
  <div class="reading faq-list">
  ${faqs
    .map(
      (item) => `<section class="faq-item">
      <h2>${escapeHtml(item.q)}</h2>
      ${faqAnswerHtml(item, path)}
    </section>`,
    )
    .join("\n")}
  </div>
  <div class="reading faq-more">
    <h2>延伸閱讀</h2>
    <ul>
      <li><a href="${rel(path, "/guide/kaohsiung-healthy-bento-guide/")}">高雄的健康餐盒怎麼選</a></li>
      <li><a href="${rel(path, "/guide/office-worker-lunch-bento-guide/")}">上班族健康便當怎麼訂</a></li>
      <li><a href="${rel(path, "/guide/how-to-order-healthy-bento/")}">健康餐盒怎麼訂：LINE、外送平台、電話</a></li>
      <li><a href="${rel(path, HEALTHY_MEAL_PATH)}">依區域整理的高雄健康餐</a></li>
      <li><a href="${rel(path, "/guide/")}">全部訂餐指南</a></li>
    </ul>
  </div>`;
  writePage(
    path,
    layout({
      title: "常見問題｜外送、分店與營業時間｜健人餐廚",
      description: "健康餐、健康餐盒在哪裡買得到、可以外送嗎、企業餐盒怎麼訂、怎麼用 LINE 訂餐、營業時間怎麼看。健人餐廚高雄、新竹與竹北門市的常見問題。",
      path,
      body,
      graph: [
        orgNode(),
        faqLd(path, faqs),
        crumbs([{ name: "首頁", path: "/" }, { name: "問答", path }]),
      ],
    }),
    "2026-12-14",
  );
}

function parseFrontMatter(raw, file) {
  const match = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) throw new Error(`文章缺少開頭資料：${file}`);
  const meta = {};
  for (const line of match[1].split("\n")) {
    const index = line.indexOf(":");
    if (index === -1) continue;
    meta[line.slice(0, index).trim()] = line.slice(index + 1).trim();
  }
  for (const key of ["title", "description", "date", "slug"]) {
    if (!meta[key]) throw new Error(`${file} 缺少 ${key}`);
  }
  return { meta, body: match[2].trim() };
}

function inline(text, fromPath, externalRel = "noopener noreferrer") {
  let html = escapeHtml(text);
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
    const external = href.startsWith("http://") || href.startsWith("https://");
    const url = href.startsWith("/") ? rel(fromPath, href) : href;
    const attrs = external ? ` target="_blank" rel="${externalRel}"` : "";
    return `<a href="${url}"${attrs}>${label}</a>`;
  });
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  return html;
}

const ARTICLE_IMAGES = {
  "/images/camarche-kv.webp": { src: "brand/articles/camarche-kv.jpg", dest: "images/camarche-kv.webp", maxWidth: 1200 },
  "/images/camarche-amberjack.webp": { src: "brand/ig/07_p_DeytJPyse8-.jpg", dest: "images/camarche-amberjack.webp", maxWidth: 1200 },
  "/images/camarche-pork.webp": { src: "brand/ig/09_p_DeyusnzsYkY.jpg", dest: "images/camarche-pork.webp", maxWidth: 1200 },
  "/images/feast-chicken-bento.webp": { src: "brand/ig/30_p_DaUvQYwxt_h.jpg", dest: "images/feast-chicken-bento.webp", maxWidth: 1200 },
  "/images/feast-chicken-breast.webp": { src: "brand/menu/items/06-01.jpg", dest: "images/feast-chicken-breast.webp", maxWidth: 1200 },
  "/images/feast-salmon.webp": { src: "brand/menu/items/07-01.jpg", dest: "images/feast-salmon.webp", maxWidth: 1200 },
  "/images/after-feast-cover.webp": { src: "brand/articles/after-feast-cover.jpg", dest: "images/after-feast-cover.webp", maxWidth: 1200 },
  "/images/after-feast-walk.webp": { src: "brand/articles/after-feast-walk.jpg", dest: "images/after-feast-walk.webp", maxWidth: 1200 },
  "/images/story-food.webp": { src: "brand/story/food.jpg", dest: "images/story-food.webp", maxWidth: 800 },
  "/images/jianren-bento.webp": { src: "brand/articles/jianren-bento.jpg", dest: "images/jianren-bento.webp", maxWidth: 900 },
  "/images/zuoying-yixie.webp": { src: "brand/articles/zuoying-yixie.jpg", dest: "images/zuoying-yixie.webp", maxWidth: 900 },
  "/images/zuoying-shuizhu.webp": { src: "brand/articles/zuoying-shuizhu.jpg", dest: "images/zuoying-shuizhu.webp", maxWidth: 900 },
  "/images/zuoying-colorbowl.webp": { src: "brand/articles/zuoying-colorbowl.jpg", dest: "images/zuoying-colorbowl.webp", maxWidth: 900 },
  "/images/zuoying-fago.webp": { src: "brand/articles/zuoying-fago.jpg", dest: "images/zuoying-fago.webp", maxWidth: 900 },
  "/images/zuoying-mybao.webp": { src: "brand/articles/zuoying-mybao.jpg", dest: "images/zuoying-mybao.webp", maxWidth: 900 },
  "/images/zuoying-sendu.webp": { src: "brand/articles/zuoying-sendu.jpg", dest: "images/zuoying-sendu.webp", maxWidth: 900 },
  "/images/zuoying-doujiyan.webp": { src: "brand/articles/zuoying-doujiyan.jpg", dest: "images/zuoying-doujiyan.webp", maxWidth: 900 },
  "/images/zuoying-caicai.webp": { src: "brand/articles/zuoying-caicai.jpg", dest: "images/zuoying-caicai.webp", maxWidth: 900 },
  "/images/zuoying-salady.webp": { src: "brand/articles/zuoying-salady.webp", dest: "images/zuoying-salady.webp", maxWidth: 900 },
  "/images/xinxing-haoqiu.webp": { src: "brand/articles/xinxing-haoqiu.jpg", dest: "images/xinxing-haoqiu.webp", maxWidth: 900 },
  "/images/xinxing-yinshao.webp": { src: "brand/articles/xinxing-yinshao.jpg", dest: "images/xinxing-yinshao.webp", maxWidth: 900 },
  "/images/xinxing-aibo.webp": { src: "brand/articles/xinxing-aibo.jpg", dest: "images/xinxing-aibo.webp", maxWidth: 900 },
  "/images/xinxing-xs.webp": { src: "brand/articles/xinxing-xs.jpg", dest: "images/xinxing-xs.webp", maxWidth: 900 },
  "/images/xinxing-shuying.webp": { src: "brand/articles/xinxing-shuying.jpg", dest: "images/xinxing-shuying.webp", maxWidth: 900 },
  "/images/xinxing-dongchi.webp": { src: "brand/articles/xinxing-dongchi.jpg", dest: "images/xinxing-dongchi.webp", maxWidth: 900 },
  "/images/xinxing-smoko.webp": { src: "brand/articles/xinxing-smoko.jpg", dest: "images/xinxing-smoko.webp", maxWidth: 900 },
  "/images/xinxing-jinqing.webp": { src: "brand/articles/xinxing-jinqing.jpg", dest: "images/xinxing-jinqing.webp", maxWidth: 900 },
  "/images/xinxing-lexiang.webp": { src: "brand/articles/xinxing-lexiang.jpg", dest: "images/xinxing-lexiang.webp", maxWidth: 900 },
  "/images/xinxing-xiabaobao.webp": { src: "brand/articles/xinxing-xiabaobao.jpg", dest: "images/xinxing-xiabaobao.webp", maxWidth: 900 },
  "/images/lingya-fago.webp": { src: "brand/articles/lingya-fago.jpg", dest: "images/lingya-fago.webp", maxWidth: 900 },
  "/images/lingya-mumu.webp": { src: "brand/articles/lingya-mumu.jpg", dest: "images/lingya-mumu.webp", maxWidth: 900 },
  "/images/lingya-pokepoke.webp": { src: "brand/articles/lingya-pokepoke.jpg", dest: "images/lingya-pokepoke.webp", maxWidth: 900 },
  "/images/lingya-yixie.webp": { src: "brand/articles/lingya-yixie.jpg", dest: "images/lingya-yixie.webp", maxWidth: 900 },
  "/images/lingya-sendo.webp": { src: "brand/articles/lingya-sendo.jpg", dest: "images/lingya-sendo.webp", maxWidth: 900 },
  "/images/lingya-suizhucan.webp": { src: "brand/articles/lingya-suizhucan.jpg", dest: "images/lingya-suizhucan.webp", maxWidth: 900 },
  "/images/lingya-meizizi.webp": { src: "brand/articles/lingya-meizizi.jpg", dest: "images/lingya-meizizi.webp", maxWidth: 900 },
  "/images/lingya-shiershicui.webp": { src: "brand/articles/lingya-shiershicui.jpg", dest: "images/lingya-shiershicui.webp", maxWidth: 900 },
  "/images/lingya-kiwi.webp": { src: "brand/articles/lingya-kiwi.jpg", dest: "images/lingya-kiwi.webp", maxWidth: 900 },
  "/images/lingya-jinqing.webp": { src: "brand/articles/lingya-jinqing.jpg", dest: "images/lingya-jinqing.webp", maxWidth: 900 },
  "/images/sanmin-honeyblend.webp": { src: "brand/articles/sanmin-honeyblend.jpg", dest: "images/sanmin-honeyblend.webp", maxWidth: 900 },
  "/images/sanmin-picnic.webp": { src: "brand/articles/sanmin-picnic.jpg", dest: "images/sanmin-picnic.webp", maxWidth: 900 },
  "/images/sanmin-pokepoke.webp": { src: "brand/articles/sanmin-pokepoke.jpg", dest: "images/sanmin-pokepoke.webp", maxWidth: 900 },
  "/images/sanmin-mybao.webp": { src: "brand/articles/sanmin-mybao.jpg", dest: "images/sanmin-mybao.webp", maxWidth: 900 },
  "/images/sanmin-jinqing.webp": { src: "brand/articles/sanmin-jinqing.jpg", dest: "images/sanmin-jinqing.webp", maxWidth: 900 },
  "/images/sanmin-yuanlai.webp": { src: "brand/articles/sanmin-yuanlai.jpg", dest: "images/sanmin-yuanlai.webp", maxWidth: 900 },
  "/images/sanmin-leka-dashun.webp": { src: "brand/articles/sanmin-leka-dashun.jpg", dest: "images/sanmin-leka-dashun.webp", maxWidth: 900 },
  "/images/sanmin-leka-zhonghua.webp": { src: "brand/articles/sanmin-leka-zhonghua.jpg", dest: "images/sanmin-leka-zhonghua.webp", maxWidth: 900 },
  "/images/sanmin-hehe.webp": { src: "brand/articles/sanmin-hehe.jpg", dest: "images/sanmin-hehe.webp", maxWidth: 900 },
  "/images/qianzhen-salady.webp": { src: "brand/articles/qianzhen-salady.jpg", dest: "images/qianzhen-salady.webp", maxWidth: 900 },
  "/images/qianzhen-colorbowl.webp": { src: "brand/articles/qianzhen-colorbowl.jpg", dest: "images/qianzhen-colorbowl.webp", maxWidth: 900 },
  "/images/qianzhen-picnic.webp": { src: "brand/articles/qianzhen-picnic.jpg", dest: "images/qianzhen-picnic.webp", maxWidth: 900 },
  "/images/qianzhen-mumu.webp": { src: "brand/articles/qianzhen-mumu.jpg", dest: "images/qianzhen-mumu.webp", maxWidth: 900 },
  "/images/qianzhen-yongcui.webp": { src: "brand/articles/qianzhen-yongcui.jpg", dest: "images/qianzhen-yongcui.webp", maxWidth: 900 },
  "/images/qianzhen-shuizhu.webp": { src: "brand/articles/qianzhen-shuizhu.jpg", dest: "images/qianzhen-shuizhu.webp", maxWidth: 900 },
  "/images/qianzhen-riyang.webp": { src: "brand/articles/qianzhen-riyang.jpg", dest: "images/qianzhen-riyang.webp", maxWidth: 900 },
  "/images/qianzhen-jinqing.webp": { src: "brand/articles/qianzhen-jinqing.jpg", dest: "images/qianzhen-jinqing.webp", maxWidth: 900 },
  "/images/qianzhen-huajian.webp": { src: "brand/articles/qianzhen-huajian.jpg", dest: "images/qianzhen-huajian.webp", maxWidth: 900 },
  "/images/fengshan-jinqing.webp": { src: "brand/articles/fengshan-jinqing.jpg", dest: "images/fengshan-jinqing.webp", maxWidth: 900 },
  "/images/fengshan-mumu.webp": { src: "brand/articles/fengshan-mumu.jpg", dest: "images/fengshan-mumu.webp", maxWidth: 900 },
  "/images/fengshan-gagaduck.webp": { src: "brand/articles/fengshan-gagaduck.jpg", dest: "images/fengshan-gagaduck.webp", maxWidth: 900 },
  "/images/fengshan-proteinbox.webp": { src: "brand/articles/fengshan-proteinbox.jpg", dest: "images/fengshan-proteinbox.webp", maxWidth: 900 },
  "/images/fengshan-picnic.webp": { src: "brand/articles/fengshan-picnic.jpg", dest: "images/fengshan-picnic.webp", maxWidth: 900 },
  "/images/fengshan-yinshao.webp": { src: "brand/articles/fengshan-yinshao.jpg", dest: "images/fengshan-yinshao.webp", maxWidth: 900 },
  "/images/fengshan-pokepoke.webp": { src: "brand/articles/fengshan-pokepoke.jpg", dest: "images/fengshan-pokepoke.webp", maxWidth: 900 },
  "/images/fengshan-riri.webp": { src: "brand/articles/fengshan-riri.jpg", dest: "images/fengshan-riri.webp", maxWidth: 900 },
  "/images/fengshan-dongchi.webp": { src: "brand/articles/fengshan-dongchi.jpg", dest: "images/fengshan-dongchi.webp", maxWidth: 900 },
  "/images/fengshan-shuizhu.webp": { src: "brand/articles/fengshan-shuizhu.jpg", dest: "images/fengshan-shuizhu.webp", maxWidth: 900 },
  "/images/hsinchu-housekitchen.webp": { src: "brand/articles/hsinchu-housekitchen.jpg", dest: "images/hsinchu-housekitchen.webp", maxWidth: 900 },
  "/images/hsinchu-colorbowl.webp": { src: "brand/articles/hsinchu-colorbowl.jpg", dest: "images/hsinchu-colorbowl.webp", maxWidth: 900 },
  "/images/hsinchu-yiyuechu.webp": { src: "brand/articles/hsinchu-yiyuechu.jpg", dest: "images/hsinchu-yiyuechu.webp", maxWidth: 900 },
  "/images/hsinchu-haloa.webp": { src: "brand/articles/hsinchu-haloa.jpg", dest: "images/hsinchu-haloa.webp", maxWidth: 900 },
  "/images/hsinchu-wuyou.webp": { src: "brand/articles/hsinchu-wuyou.jpg", dest: "images/hsinchu-wuyou.webp", maxWidth: 900 },
  "/images/hsinchu-pokepoke-xida.webp": { src: "brand/articles/hsinchu-pokepoke-xida.jpg", dest: "images/hsinchu-pokepoke-xida.webp", maxWidth: 900 },
  "/images/hsinchu-pokepoke-jinshan.webp": { src: "brand/articles/hsinchu-pokepoke-jinshan.jpg", dest: "images/hsinchu-pokepoke-jinshan.webp", maxWidth: 900 },
  "/images/hsinchu-feijin-guangfu.webp": { src: "brand/articles/hsinchu-feijin-guangfu.jpg", dest: "images/hsinchu-feijin-guangfu.webp", maxWidth: 900 },
  "/images/hsinchu-feijin-minsheng.webp": { src: "brand/articles/hsinchu-feijin-minsheng.jpg", dest: "images/hsinchu-feijin-minsheng.webp", maxWidth: 900 },
  "/images/hsinchu-cfine.webp": { src: "brand/articles/hsinchu-cfine.jpg", dest: "images/hsinchu-cfine.webp", maxWidth: 900 },
  "/images/zhubei-picnic.webp": { src: "brand/articles/zhubei-picnic.jpg", dest: "images/zhubei-picnic.webp", maxWidth: 900 },
  "/images/zhubei-cfine.webp": { src: "brand/articles/zhubei-cfine.jpg", dest: "images/zhubei-cfine.webp", maxWidth: 900 },
  "/images/zhubei-isla.webp": { src: "brand/articles/zhubei-isla.jpg", dest: "images/zhubei-isla.webp", maxWidth: 900 },
  "/images/zhubei-valofresh.webp": { src: "brand/articles/zhubei-valofresh.jpg", dest: "images/zhubei-valofresh.webp", maxWidth: 900 },
  "/images/zhubei-pokepoke.webp": { src: "brand/articles/zhubei-pokepoke.jpg", dest: "images/zhubei-pokepoke.webp", maxWidth: 900 },
  "/images/zhubei-colorbowl.webp": { src: "brand/articles/zhubei-colorbowl.jpg", dest: "images/zhubei-colorbowl.webp", maxWidth: 900 },
  "/images/zhubei-youfan.webp": { src: "brand/articles/zhubei-youfan.jpg", dest: "images/zhubei-youfan.webp", maxWidth: 900 },
  "/images/zhubei-feijin.webp": { src: "brand/articles/zhubei-feijin.jpg", dest: "images/zhubei-feijin.webp", maxWidth: 900 },
  "/images/zhubei-lexin.webp": { src: "brand/articles/zhubei-lexin.jpg", dest: "images/zhubei-lexin.webp", maxWidth: 900 },
  "/images/zhubei-youfuji.webp": { src: "brand/articles/zhubei-youfuji.jpg", dest: "images/zhubei-youfuji.webp", maxWidth: 900 },
};

function articleImageKey(src) {
  if (!src) return "";
  return src.startsWith("/") ? src : `/${src}`;
}

function resolveArticleImage(src) {
  const key = articleImageKey(src);
  const mapped = ARTICLE_IMAGES[key];
  if (!mapped) throw new Error(`未知文章圖片：${src}`);
  return toWebp(mapped.src, mapped.dest, mapped.maxWidth);
}

function articleCoverPublicPath(article) {
  if (!article.cover) return "";
  return resolveArticleImage(article.cover);
}

function parseMarkdownImage(line) {
  const match = line.trim().match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/);
  if (!match) return null;
  return { alt: match[1], src: match[2], caption: match[3] || "" };
}

function isMarkdownCaption(line) {
  const text = line.trim();
  if (!text) return false;
  if (parseMarkdownImage(text)) return false;
  if (text.startsWith("#") || text.startsWith("- ") || /^\d+\.\s+/.test(text) || text.startsWith(":::")) return false;
  return !/[。！？]$/.test(text);
}

function articleFigureHtml(fromPath, image, caption, district = false) {
  const publicPath = resolveArticleImage(image.src);
  const img = sizedImg(fromPath, publicPath, image.alt, ` loading="lazy" decoding="async"`);
  const sourceCaption = caption.includes("圖片來源");
  const cap = caption ? `<figcaption>${inline(caption, fromPath, sourceCaption ? "nofollow noopener" : "noopener noreferrer")}</figcaption>` : "";
  const figureClass = district ? "article-figure district-photo" : "article-figure";
  return `<figure class="${figureClass}">${img}${cap}</figure>`;
}

function shopCardHtml(item, fromPath, district = false) {
  const dash = item.indexOf(" — ");
  if (dash === -1) return `<li>${inline(item, fromPath)}</li>`;
  const left = item.slice(0, dash);
  const note = item.slice(dash + 3);
  const pipe = left.lastIndexOf("｜");
  if (pipe === -1) return `<li>${inline(item, fromPath)}</li>`;
  const name = left.slice(0, pipe);
  const area = left.slice(pipe + 1);
  const fitAt = note.indexOf("｜");
  const feature = fitAt === -1 ? note : note.slice(0, fitAt);
  const fit = fitAt === -1 ? "" : note.slice(fitAt + 1);
  if (!district) {
    const fitHtml = fit ? `<p class="shop-fit"><span>適合</span>${inline(fit, fromPath)}</p>` : "";
    const featureLabel = fit ? "<span>特色</span>" : "";
    return `<li class="shop-card"><p class="shop-name">${inline(name, fromPath)}</p><p class="shop-area">${inline(area, fromPath)}</p><p class="shop-note">${featureLabel}${inline(feature, fromPath)}</p>${fitHtml}</li>`;
  }
  const fitHtml = fit ? `<p class="shop-fit"><span>適合</span>${inline(fit, fromPath)}</p>` : "";
  return `<li class="shop-card"><p class="shop-name">${inline(name, fromPath)}</p><p class="shop-area"><span>地址</span>${inline(area, fromPath)}</p><p class="shop-note"><span>特色</span>${inline(feature, fromPath)}</p>${fitHtml}</li>`;
}

function articleHeadingId(text) {
  const shop = text.match(/^(\d+)\.\s/);
  if (shop) return `shop-${shop[1]}`;
  if (text === "快速看") return "quick";
  if (text === "怎麼挑") return "how-to-pick";
  if (text === "常見問題") return "faq";
  return "";
}

function isMarkdownTableRow(line) {
  const text = line.trim();
  return text.startsWith("|") && text.endsWith("|") && text.length > 2;
}

function isMarkdownTableSep(line) {
  return /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line.trim());
}

function splitMarkdownTableRow(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
}

function markdownTableHtml(rows, fromPath) {
  if (rows.length < 2) return "";
  const head = splitMarkdownTableRow(rows[0]);
  const bodyRows = rows.slice(1).filter((row) => !isMarkdownTableSep(row)).map(splitMarkdownTableRow);
  const thead = `<thead><tr>${head.map((cell) => `<th>${inline(cell, fromPath)}</th>`).join("")}</tr></thead>`;
  const tbody = `<tbody>${bodyRows
    .map((cells) => `<tr>${cells.map((cell) => `<td>${inline(cell, fromPath)}</td>`).join("")}</tr>`)
    .join("")}</tbody>`;
  return `<div class="table-scroll" tabindex="0" role="region" aria-label="對照表"><table>${thead}${tbody}</table></div>`;
}

function renderMarkdown(markdown, fromPath, district = false) {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  let html = "";
  let paragraph = [];
  let list = [];
  let listKind = "ul";
  let inFaq = false;
  let faqOpen = false;
  const flushParagraph = () => {
    if (!paragraph.length) return;
    const text = inline(paragraph.join(" "), fromPath);
    if (district && faqOpen) html += `<p>${text}</p>\n</section>\n`;
    else html += `<p>${text}</p>\n`;
    if (district && faqOpen) faqOpen = false;
    paragraph = [];
  };
  const flushList = () => {
    if (!list.length) return;
    const shopCards = listKind === "ul" && list.every((item) => item.includes("｜") && item.includes(" — "));
    const quickLook = listKind === "ol" && list.every((item) => item.includes("](#shop-"));
    if (shopCards) {
      html += `<ul class="shop-cards">\n${list.map((item) => shopCardHtml(item, fromPath, district)).join("\n")}\n</ul>\n`;
    } else if (quickLook) {
      html += `<ol class="quick-look">\n${list.map((item) => `<li>${inline(item, fromPath)}</li>`).join("\n")}\n</ol>\n`;
    } else {
      const tag = listKind === "ol" ? "ol" : "ul";
      html += `<${tag}>\n${list.map((item) => `<li>${inline(item, fromPath)}</li>`).join("\n")}\n</${tag}>\n`;
    }
    list = [];
    listKind = "ul";
  };
  const takeCaption = (index, preset) => {
    if (preset) return { caption: preset, next: index };
    let cursor = index;
    while (cursor < lines.length && lines[cursor].trim() === "") cursor += 1;
    if (cursor < lines.length && isMarkdownCaption(lines[cursor])) {
      return { caption: lines[cursor].trim(), next: cursor + 1 };
    }
    return { caption: "", next: index };
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === ":::pair") {
      flushParagraph();
      flushList();
      const figures = [];
      i += 1;
      while (i < lines.length && lines[i].trim() !== ":::") {
        const image = parseMarkdownImage(lines[i]);
        if (image) {
          const taken = takeCaption(i + 1, image.caption);
          figures.push(articleFigureHtml(fromPath, image, taken.caption, district));
          i = taken.next - 1;
        }
        i += 1;
      }
      html += `<div class="article-pair">\n${figures.join("\n")}\n</div>\n`;
      continue;
    }
    const image = parseMarkdownImage(line);
    if (image) {
      flushParagraph();
      flushList();
      const taken = takeCaption(i + 1, image.caption);
      html += `${articleFigureHtml(fromPath, image, taken.caption, district)}\n`;
      i = taken.next - 1;
      continue;
    }
    if (isMarkdownTableRow(line) || isMarkdownTableSep(line)) {
      flushParagraph();
      flushList();
      const rows = [];
      while (i < lines.length && (isMarkdownTableRow(lines[i]) || isMarkdownTableSep(lines[i]))) {
        rows.push(lines[i]);
        i += 1;
      }
      html += `${markdownTableHtml(rows, fromPath)}\n`;
      i -= 1;
      continue;
    }
    if (line.startsWith("### ")) {
      flushParagraph();
      flushList();
      if (district && inFaq) {
        if (faqOpen) html += `</section>\n`;
        html += `<section class="district-faq"><h3>${inline(line.slice(4), fromPath)}</h3>\n`;
        faqOpen = true;
      } else {
        html += `<h3>${inline(line.slice(4), fromPath)}</h3>\n`;
      }
    } else if (line.startsWith("## ")) {
      flushParagraph();
      flushList();
      if (faqOpen) {
        html += `</section>\n`;
        faqOpen = false;
      }
      const heading = line.slice(3);
      inFaq = heading === "常見問題";
      const id = articleHeadingId(heading);
      const shop = heading.match(/^(\d+)\.\s/);
      const headingClass = district && shop ? ` class="shop-heading"` : "";
      html += `<h2${id ? ` id="${id}"` : ""}${headingClass}>${inline(heading, fromPath)}</h2>\n`;
    } else if (line.startsWith("- ")) {
      flushParagraph();
      if (list.length && listKind !== "ul") flushList();
      listKind = "ul";
      list.push(line.slice(2));
    } else if (/^\d+\.\s+/.test(line)) {
      flushParagraph();
      if (list.length && listKind !== "ol") flushList();
      listKind = "ol";
      list.push(line.replace(/^\d+\.\s+/, ""));
    } else if (trimmed === "") {
      flushParagraph();
      flushList();
    } else {
      flushList();
      paragraph.push(trimmed);
    }
  }
  flushParagraph();
  flushList();
  if (faqOpen) html += `</section>\n`;
  return html;
}

function articleFaqs(markdown) {
  const start = markdown.search(/^## 常見問題\s*$/m);
  if (start === -1) return [];
  const rest = markdown.slice(start).replace(/^## 常見問題\s*/, "");
  const section = rest.split(/^## /m)[0];
  const faqs = [];
  const blocks = section.split(/^### /m).slice(1);
  for (const block of blocks) {
    const lines = block.split("\n");
    const q = lines[0].trim();
    const answerLines = [];
    for (const line of lines.slice(1)) {
      if (!line.trim()) {
        if (answerLines.length) break;
        continue;
      }
      answerLines.push(line.trim());
    }
    const a = answerLines.join("");
    if (q && a) faqs.push({ q, a });
  }
  return faqs;
}

// 各區健康餐推薦：總覽清單寫成「店名｜區域 — 一句特色」，會變成卡片，並輸出 ItemList。
function articleShopList(markdown) {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  const names = [];
  let list = [];
  const flush = () => {
    if (list.length && list.every((item) => item.includes("｜") && item.includes(" — "))) {
      for (const item of list) {
        const dash = item.indexOf(" — ");
        const left = item.slice(0, dash);
        const pipe = left.lastIndexOf("｜");
        names.push((pipe === -1 ? left : left.slice(0, pipe)).trim());
      }
    }
    list = [];
  };
  for (const line of lines) {
    if (line.startsWith("- ")) list.push(line.slice(2));
    else flush();
  }
  flush();
  return names;
}

function itemListLd(path, names) {
  return {
    "@type": "ItemList",
    "@id": `${canonical(path)}#list`,
    name: "店家列表",
    numberOfItems: names.length,
    itemListOrder: "https://schema.org/ItemListUnordered",
    itemListElement: names.map((name, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name,
    })),
  };
}

function loadArticles() {
  const dir = join(root, "content/articles");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith(".md") || file.endsWith(".html"))
    .map((file) => {
      const raw = readFileSync(join(dir, file), "utf8");
      const { meta, body } = parseFrontMatter(raw, file);
      return { ...meta, file, body, isHtml: file.endsWith(".html") };
    })
    .sort((a, b) => b.date.localeCompare(a.date))
    // 2026-12-14：依 Willy 指示，Ça marche 聯名文章固定排在最上面（pin: first）。
    .sort((a, b) => (b.pin === "first") - (a.pin === "first"));
}

const MICHELIN_COLLAB = {
  published: false,
};

// 品牌故事和最新消息各放一行：米其林指南推薦的是 Ça marche 薩瑪法國小館，不是健人餐廚。
function michelinLine(path) {
  return `<p class="michelin-line"><strong>米其林聯名：</strong>健人餐廚與米其林指南推薦餐廳 Ça marche 薩瑪法國小館聯名。獲米其林指南推薦的是 Ça marche 薩瑪，不是健人餐廚。<a href="${rel(path, "/articles/michelin-camarche-collab/")}">看聯名文章</a></p>`;
}

function storyPage() {
  const path = "/story/";
  const photo = (name, alt) => {
    const file = toWebp(`brand/story/${name}.jpg`, `images/story-${name}.webp`, 800);
    return sizedImg(path, file, alt, ` loading="lazy"`);
  };
  const body = `
  <p class="crumb"><a href="${rel(path, "/")}">首頁</a> / 品牌故事</p>
  <h1>品牌故事</h1>
  <div class="reading story-read">
    <p>健人餐廚是一個為了爸爸的品牌。第一間店，2019 年 12 月在高雄開幕。官方 Instagram 是 <a href="${data.brand.instagram}" target="_blank" rel="noopener noreferrer">${escapeHtml(data.brand.instagram_handle)}</a>，英文寫成 fitness meal for my father。</p>
    <h2>爸爸的樣子</h2>
    <figure class="story-photo story-photo-single">${photo("founder", "創辦人貝滋坐在綠色植物前")}</figure>
    <p>創辦人貝滋是彰化人，來高雄念大學。她大學時就創過業，賣過服飾；畢業後做行銷企劃和設計。在開健人餐廚以前，她沒有做過餐飲。</p>
    <p>她的爸爸樂於助人，參加過不少民間救援活動，也很愛登山。貝滋大二那年，爸爸跟團挑戰百岳縱走，剩最後一天時胃痛到無法走路，被直升機載下山，送醫後確定是胃癌初期。</p>
    <p>爸爸沒有因此消沉。他開始運動、登山，也參加民間的海上救難，一件一件完成自己的心願，就這樣和病相處了十年。</p>
    <div class="story-photo-pair">
      <figure class="story-photo">${photo("father-hiking", "雪山東峰的標示牌前，兩個人戴著帽子合照")}</figure>
      <figure class="story-photo">${photo("father-rescue", "穿著救生衣、雙手交叉站在海邊的爸爸")}</figure>
    </div>
    <p>2019 年 4 月，爸爸還參加了大甲媽祖繞境。7 月，病情突然惡化，才發現已經是第四期，住院化療。後來一度出院回家，卻因為身體虛弱跌倒，送醫發現是腦中風，9 月底就離開了。從住院到離開，只有短短兩個月。</p>
    <p>貝滋從小就不太會撒嬌，在她心裡，爸爸是嚴父，嘴上總說「不行」，心卻很軟。當年她從彰化到高雄念書，爸爸擔心女孩子一個人在外地不安全，交代一定要住宿舍。她沒抽到宿舍，鼓起勇氣告訴家人，爸爸嚴厲地問她：「你是不是騙我？」後來媽媽才私下告訴她，爸爸其實不放心，早就悄悄幫她找好了房子。</p>
    <p>上了大學，課業忙，她大多住在高雄，三、四個月才回家一次；出了社會，回家更少。她說，原本想著「我們還年輕，不會這麼快分離」，以為爸媽還有很長的時間可以陪伴，卻沒有好好把握。</p>
    <h2>為什麼做健人餐廚</h2>
    <p>爸爸離開以後，貝滋決定把難過化成力量，延續爸爸樂於助人的精神，做一個品牌。</p>
    <p>她看到很多爸爸為了養家，不太在乎自己的吃飯，不定時吃，常覺得有吃就好。她想讓這些爸爸記得好好吃飯，也想讓一家人都吃得健康、營養。和家人討論之後，她找朋友一起合夥創業。</p>
    <p>店名「健人餐廚」，是給三種人：健康的人、健身的人、健忘的人。</p>
    <p>標語是：<span class="nowrap">「${escapeHtml(data.brand.slogan)}」</span></p>
    <div class="story-photo-pair">
      <figure class="story-photo">${photo("kitchen", "貝滋在廚房裡切生菜")}</figure>
      <figure class="story-photo">${photo("food", "裝在紙盒裡的雞肉、花椰菜、水煮蛋與玉米")}</figure>
    </div>
    <p>從料理、菜單到包裝，都是貝滋親手設計，後來被稱為「最美便當」。</p>
    <figure class="story-photo story-photo-single">${photo("store", "店門口排了很多客人的健人餐廚")}</figure>
    <p>第一間店開幕以後，貝滋常常鼓勵客人，勇敢向家人說出愛。講完這段故事，她最後還是提醒大家：「定時吃飯！」</p>
    <h2>現在</h2>
    <p>高雄現在有 8 間店。新竹市有竹科店、馬偕店、巨城店。竹北的成功店，是從原來的嘉豐店搬過去的。餐盒以舒肥和炙烤為主，招牌是炙烤蜜香雞腿。</p>
    ${michelinLine(path)}
  </div>`;
  writePage(
    path,
    layout({
      title: "品牌故事｜2019 高雄創立｜健人餐廚",
      description: "健人餐廚是一個為了爸爸的品牌，2019 年在高雄創立。官方 Instagram 是 @fitnessmeal.formyfather。高雄、新竹、竹北都有店，餐盒以舒肥和炙烤為主。",
      path,
      body,
      graph: [
        orgNode(),
        {
          "@type": "AboutPage",
          "@id": `${canonical(path)}#about`,
          name: "品牌故事",
          url: canonical(path),
          inLanguage: "zh-Hant",
          about: { "@id": `${canonical("/")}#organization` },
          citation: [
            { "@type": "NewsArticle", url: "https://www.setn.com/news/789857", datePublished: "2020-08-01" },
            { "@type": "NewsArticle", url: "https://newsday.tw/news/478139", datePublished: "2026-01-16" },
          ],
        },
        crumbs([{ name: "首頁", path: "/" }, { name: "品牌故事", path }]),
      ],
    }),
    "2026-12-14",
  );
}

function newsPage() {
  const path = "/news/";
  const poster = toWebp("brand/events/7th-anniversary.jpg", "images/event-7th.webp", 900);
  const south = ["仙桃素", "不老松", "頤森美學診所", "森樂 Pilates", "賽特體適能", "NIKIBI’ 澧淇美容", "菲韻"];
  const north = ["武拳拳擊", "沐日心嶼", "豆流瑜伽", "宸忱營養諮詢中心", "泰國爸爸好物選品"];
  const names = (list) => list.map((name) => `<li>${escapeHtml(name)}</li>`).join("");
  const michelin = michelinLine(path);
  const body = `
  <p class="crumb"><a href="${rel(path, "/")}">首頁</a> / 最新消息</p>
  <h1>最新消息</h1>
  <article class="event">
    <h2>歡慶 7 週年</h2>
    <p class="kicker kicker-tight"><span class="nowrap">2019–2026 · KAOHSIUNG / 7TH ANNIVERSARY</span></p>
    ${sizedImg(path, poster, "健·人餐廚七週年海報：2019 到 2026，飛機飛向富士山與鳥居，寫著歡慶 7 週年、這次換我們抽你去日本，以及南區、北區共同參與品牌", ` class="event-poster"`)}
    <p>這次換我們抽你去日本。</p>
    <p>立即預訂自取，每盒即送一張抽獎卷。</p>
    <h3>感謝共同參與品牌</h3>
    <div class="partner-grid">
      <div><h3>南區</h3><ul>${names(south)}</ul></div>
      <div><h3>北區</h3><ul>${names(north)}</ul></div>
    </div>
    <p><a href="${rel(path, "/menu/")}">線上訂餐</a></p>
  </article>
  ${michelin}`;
  writePage(
    path,
    layout({
      title: "最新消息｜歡慶 7 週年｜健人餐廚",
      description: "健·人餐廚 2019–2026 歡慶 7 週年。這次換我們抽你去日本。立即預訂自取，每盒即送一張抽獎卷。",
      path,
      body,
      graph: [
        orgNode(),
        {
          "@type": "CollectionPage",
          "@id": `${canonical(path)}#news`,
          name: "最新消息",
          url: canonical(path),
          inLanguage: "zh-Hant",
        },
        crumbs([{ name: "首頁", path: "/" }, { name: "最新消息", path }]),
      ],
    }),
    "2026-12-14",
  );
}

// 部落客「虎麗笑嗨嗨」寫健人餐廚的文章：只做外部引用（標題、日期、來源、一兩句摘要），連到原文。第一張是鮭魚（奶油檸香紙包鮭）那篇。
const HULI_POSTS = [
  {
    title: "健人餐廚 巨蛋店(高雄)輕奢餐盒便當!海鮮控必吃奶油檸香紙包鮭,超下飯的醬燒塔香魷魚",
    date: "2023-03-20",
    url: "https://hoolee.tw/jianren/",
    photo: "jianren",
    note: "介紹巨蛋店搬到左營富民路後的新門市，虎麗笑嗨嗨說她私心推薦「奶油檸香紙包鮭」，紙包把鮭魚和奶油檸香醬汁的風味鎖住。",
  },
  {
    title: "健人餐廚 文自店(高雄)左營外帶餐盒推薦!新主食香煎嫩鴨胸和油蔥嫩雞腿,首次推出即食個人小火鍋",
    date: "2025-01-06",
    url: "https://hoolee.tw/fitnessmeal-wenzi/",
    photo: "fitnessmeal-wenzi",
    note: "介紹左營文自店，寫到新主食香煎嫩鴨胸、油蔥嫩雞腿，以及首次推出的即食個人小火鍋。",
  },
  {
    title: "健人餐廚 巨蛋店(高雄)美美的風味便當!新推出私房老滷牛筋,還有依需求搭配客製化餐盒",
    date: "2024-02-19",
    url: "https://hoolee.tw/fitness-meal/",
    photo: "fitness-meal",
    note: "介紹巨蛋店的風味餐盒，推薦炙烤嫩雞腿、泰式炒打拋和新推出的私房老滷牛筋，也寫到可依需求搭配的客製化餐盒。",
  },
  {
    title: "健人餐廚(高雄)八間分店!輕奢限定鮭魚卵牛翼板滑蛋,啵啵啵厚切牛排超療癒",
    date: "2022-03-14",
    url: "https://hoolee.tw/fitnessmeal/",
    photo: "fitnessmeal",
    note: "介紹巨蛋店和當時的八間分店，推薦季節限定的「鮭魚卵牛翼板 滑蛋健康餐盒」。",
  },
  {
    title: "健人餐廚 鳳山店(高雄)最美便當店!肉食推薦炙烤雞腿健康餐盒,還有雙倍肉量舒肥牛排",
    date: "2021-04-26",
    url: "https://hoolee.tw/fitnessmeal-fengshan/",
    photo: "fitnessmeal-fengshan",
    note: "介紹捷運鳳山站旁的鳳山店，推薦炙烤雞腿和雙倍肉量舒肥牛排健康餐盒。",
  },
  {
    title: "健人餐廚 四維店(高雄)最美健康便當!八年級女孩思念父親開的店,低負擔炙燒雞腿餐盒",
    date: "2020-07-07",
    url: "https://hoolee.tw/fitness-meal-lunch-box/",
    photo: "fitness-meal-lunch-box",
    note: "介紹當時新開幕的四維店，寫到創辦人貝滋為了因癌症離開的爸爸開店，並推薦炙烤雞腿健康餐盒。",
  },
];

function huliCitations(indexPath) {
  const cards = HULI_POSTS.map(
    (post) => `<li class="cite-card">
          <figure class="cite-photo"><a href="${post.url}" target="_blank" rel="noopener noreferrer">${sizedImg(indexPath, toWebp(`brand/articles-ext/huli-${post.photo}.jpg`, `images/huli-${post.photo}.webp`, 800), post.title, ` loading="lazy" decoding="async"`)}</a><figcaption class="cite-credit">圖／虎麗笑嗨嗨</figcaption></figure>
          <p class="cite-meta"><span class="cite-source">虎麗笑嗨嗨</span> · <time datetime="${post.date}">${post.date}</time></p>
          <h3 class="cite-title"><a href="${post.url}" target="_blank" rel="noopener noreferrer">${escapeHtml(post.title)}</a></h3>
          <p class="cite-note">${escapeHtml(post.note)}<span class="cite-by">（摘要自虎麗笑嗨嗨原文）</span></p>
          <p class="cite-link"><a href="${post.url}" target="_blank" rel="noopener noreferrer">閱讀原文<span class="sr-only">（另開新視窗）</span> ↗</a></p>
        </li>`,
  ).join("\n");
  return `<section class="reading cite-section" aria-labelledby="huli-title">
          <h2 id="huli-title">部落客文章：虎麗笑嗨嗨</h2>
          <p class="cite-intro">美食部落客「虎麗笑嗨嗨」寫過的健人餐廚文章，點標題會開新視窗到原文。</p>
          <ol class="cite-list">
        ${cards}
          </ol>
        </section>`;
}

function articlesPages(articles) {
  const indexPath = "/articles/";
  const cardOf = (article) => {
    const path = `/articles/${article.slug}/`;
    const cover = articleCoverPublicPath(article);
    return `<li class="cite-card own-card">
          <figure class="cite-photo"><a href="${rel(indexPath, path)}">${sizedImg(indexPath, cover, article.cover_alt || article.title, ` decoding="async"`)}</a></figure>
          <p class="cite-meta"><span class="cite-source">健人餐廚</span> · <time datetime="${escapeHtml(article.date)}">${escapeHtml(article.date)}</time></p>
          <h3 class="cite-title"><a href="${rel(indexPath, path)}">${escapeHtml(article.title)}</a></h3>
          <p class="cite-note">${escapeHtml(article.description)}</p>
          <p class="cite-link"><a href="${rel(indexPath, path)}">閱讀文章 →</a></p>
        </li>`;
  };
  const featured = articles.filter((article) => article.cover);
  const featuredHtml = featured.length
    ? `<ol class="cite-list own-list">
        ${featured.map(cardOf).join("\n")}
        </ol>`
    : "";
  const list = articles
    .filter((article) => !article.cover)
    .map((article) => {
      const path = `/articles/${article.slug}/`;
      return `<li>
        <a href="${rel(indexPath, path)}">${escapeHtml(article.title)}</a>
        <p class="muted"><time datetime="${escapeHtml(article.date)}">${escapeHtml(article.date)}</time></p>
        <p>${escapeHtml(article.description)}</p>
      </li>`;
    })
    .join("\n");
  writePage(
    indexPath,
    layout({
      title: "健人餐廚文章｜門市介紹、聯名企劃、部落客報導",
      description: "健人餐廚的文章：門市介紹、聯名企劃、健康餐盒與訂餐相關短文，以及部落客報導摘要。",
      path: indexPath,
      body: `<p class="crumb"><a href="${rel(indexPath, "/")}">首頁</a> / 文章</p>
        <h1>文章</h1>
        ${featuredHtml}
        <ul class="article-list">${list}</ul>
        ${huliCitations(indexPath)}
        <p>另外有<a href="${rel(indexPath, "/guide/")}">訂餐指南</a>：健康餐盒怎麼選、怎麼訂。</p>`,
      graph: [
        {
          "@type": "CollectionPage",
          name: "健人餐廚文章",
          url: canonical(indexPath),
        },
        crumbs([{ name: "首頁", path: "/" }, { name: "文章", path: indexPath }]),
      ],
    }),
    articles.reduce((max, article) => {
      const stamp = article.dateModified || article.date;
      return stamp > max ? stamp : max;
    }, articles[0]?.date || "2026-12-10"),
  );

  for (const article of articles) {
    const path = `/articles/${article.slug}/`;
    const district = article.layout === "district";
    const bodyHtml = article.isHtml ? article.body : renderMarkdown(article.body, path, district);
    const faqs = article.isHtml ? [] : articleFaqs(article.body);
    const shops = article.isHtml ? [] : articleShopList(article.body);
    const coverPublic = article.cover ? articleCoverPublicPath(article) : "";
    const coverFile = coverPublic ? join(dist, coverPublic.replace(/^\//, "")) : "";
    const coverSize = coverFile && existsSync(coverFile) ? imageSize(coverFile) : null;
    const modified = article.dateModified || article.date;
    const updatedLine =
      article.dateModified && article.dateModified !== article.date
        ? ` · 更新 <time datetime="${escapeHtml(article.dateModified)}">${escapeHtml(article.dateModified)}</time>`
        : "";
    writePage(
      path,
      layout({
        title: `${article.title}｜健人餐廚`,
        description: article.description,
        path,
        ogType: "article",
        ...(coverPublic
          ? {
              ogImage: coverPublic,
              ogImageAlt: article.cover_alt || article.title,
              ogImageWidth: coverSize?.w || 1200,
              ogImageHeight: coverSize?.h || 630,
            }
          : {}),
        body: `<article class="prose${district ? " district-article" : ""}">
          <p class="crumb"><a href="${rel(path, "/")}">首頁</a> / <a href="${rel(path, "/articles/")}">文章</a></p>
          <p class="kicker"><time datetime="${escapeHtml(article.date)}">${escapeHtml(article.date)}</time>${updatedLine}</p>
          <h1>${escapeHtml(article.h1 || article.title)}</h1>
          ${coverPublic ? `<figure class="article-hero${district ? " district-photo" : ""}">${sizedImg(path, coverPublic, article.cover_alt || article.title, ` decoding="async"`)}</figure>` : ""}
          ${bodyHtml}
        </article>
        ${mealReadMoreBlock(path, ARTICLE_MEAL_READMORE[article.slug])}`,
        graph: [
          {
            "@type": "Article",
            headline: article.h1 || article.title,
            description: article.description,
            datePublished: article.date,
            dateModified: modified,
            inLanguage: "zh-Hant",
            mainEntityOfPage: canonical(path),
            ...(coverPublic ? { image: canonical(coverPublic) } : {}),
            ...(article.keywords ? { keywords: article.keywords } : {}),
            author: { "@type": "Organization", name: "健人餐廚", url: canonical("/") },
            publisher: { "@id": `${canonical("/")}#organization` },
          },
          ...(faqs.length ? [faqLd(path, faqs)] : []),
          ...(shops.length ? [itemListLd(path, shops)] : []),
          orgNode(),
          crumbs([
            { name: "首頁", path: "/" },
            { name: "文章", path: "/articles/" },
            { name: article.title, path },
          ]),
        ],
      }),
      modified,
    );
  }
}

// 2026-12-14：Ça marche 聯名文章網址改成含 michelin 的 slug；舊網址留轉址頁（meta refresh＋canonical 指到新網址，noindex、不進 sitemap）。
const ARTICLE_REDIRECTS = [["/articles/camarche-collab/", "/articles/michelin-camarche-collab/"]];

function articleRedirects() {
  for (const [from, to] of ARTICLE_REDIRECTS) {
    const target = canonical(to);
    const html = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>文章已移至新網址｜健人餐廚</title>
<meta name="robots" content="noindex, follow">
<link rel="canonical" href="${target}">
<link rel="icon" href="${rel(from, "/favicon.ico")}" sizes="any">
<link rel="icon" href="${rel(from, "/favicon.svg")}" type="image/svg+xml">
<link rel="icon" href="${rel(from, "/images/favicon-32.png")}" type="image/png" sizes="32x32">
<link rel="icon" href="${rel(from, "/images/favicon-48.png")}" type="image/png" sizes="48x48">
<link rel="icon" href="${rel(from, "/images/favicon-96.png")}" type="image/png" sizes="96x96">
<link rel="icon" href="${rel(from, "/images/favicon-192.png")}" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="${rel(from, "/images/apple-touch-icon.png")}" sizes="180x180">
<link rel="manifest" href="${rel(from, "/site.webmanifest")}">
<meta http-equiv="refresh" content="0; url=${target}">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage","url":"${target}","name":"健人餐廚 × 米其林指南推薦餐廳 Ça marche 薩瑪聯名"}</script>
<link rel="stylesheet" href="${rel(from, "/assets/site.css")}?v=${cssVer}">
</head>
<body>
<main class="wrap page">
<p>這篇文章已經移到新網址：<a href="${rel(from, to)}">健人餐廚 × 米其林指南推薦餐廳 Ça marche 薩瑪聯名</a></p>
</main>
</body>
</html>
`;
    writePage(from, html, "2026-12-14", { sitemap: false });
  }
}

function loadGuides() {
  const dir = join(root, "content/guide");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith(".md"))
    .map((file) => {
      const { meta, body } = parseFrontMatter(readFileSync(join(dir, file), "utf8"), file);
      return { ...meta, file, body };
    })
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

// 指南頁：不放首頁、不進頁首選單，只從問答、菜單、文章列表和指南首頁連過去。
function guidePages(guides) {
  const indexPath = "/guide/";
  const lastmod = guides.reduce((max, guide) => (guide.date > max ? guide.date : max), "2026-12-12");
  const list = guides
    .map((guide) => {
      const path = `/guide/${guide.slug}/`;
      return `<li>
        <a href="${rel(indexPath, path)}">${escapeHtml(guide.title)}</a>
        <p class="muted"><time datetime="${escapeHtml(guide.date)}">${escapeHtml(guide.date)}</time></p>
        <p>${escapeHtml(guide.description)}</p>
      </li>`;
    })
    .join("\n");
  writePage(
    indexPath,
    layout({
      title: "健康餐盒、健康便當訂餐指南｜健人餐廚",
      description: "健人餐廚的訂餐指南：健康餐盒怎麼選、上班族健康便當怎麼訂、LINE 和外送平台怎麼用。根據菜單與門市公開資料整理。",
      path: indexPath,
      body: `<p class="crumb"><a href="${rel(indexPath, "/")}">首頁</a> / 指南</p>
        <h1>訂餐指南</h1>
        <p>健康餐、健康餐盒、健康便當怎麼挑、怎麼訂。內容整理自健人餐廚的菜單和各店公開資料。想直接看餐點，到<a href="${rel(indexPath, "/menu/")}">菜單</a>；常見問題在<a href="${rel(indexPath, "/faq/")}">問答</a>。</p>
        <ul class="article-list">${list}</ul>`,
      graph: [
        {
          "@type": "CollectionPage",
          "@id": `${canonical(indexPath)}#collection`,
          name: "健人餐廚訂餐指南",
          url: canonical(indexPath),
          inLanguage: "zh-Hant",
          hasPart: guides.map((guide) => ({ "@id": `${canonical(`/guide/${guide.slug}/`)}#article` })),
        },
        orgNode(),
        crumbs([{ name: "首頁", path: "/" }, { name: "指南", path: indexPath }]),
      ],
    }),
    lastmod,
  );

  for (const guide of guides) {
    const path = `/guide/${guide.slug}/`;
    writePage(
      path,
      layout({
        title: `${guide.title}｜健人餐廚`,
        description: guide.description,
        path,
        body: `<article class="prose">
          <p class="crumb"><a href="${rel(path, "/")}">首頁</a> / <a href="${rel(path, indexPath)}">指南</a></p>
          <p class="kicker"><time datetime="${escapeHtml(guide.date)}">${escapeHtml(guide.date)}</time></p>
          <h1>${escapeHtml(guide.title)}</h1>
          ${renderMarkdown(guide.body, path)}
        </article>
        ${mealReadMoreBlock(path, GUIDE_MEAL_READMORE[guide.slug])}`,
        graph: [
          {
            "@type": "Article",
            "@id": `${canonical(path)}#article`,
            headline: guide.title,
            description: guide.description,
            datePublished: guide.date,
            dateModified: guide.date,
            inLanguage: "zh-Hant",
            mainEntityOfPage: canonical(path),
            url: canonical(path),
            image: [canonical("/images/dish-grill.webp")],
            author: { "@type": "Organization", name: "健人餐廚", url: canonical("/") },
            publisher: { "@id": `${canonical("/")}#organization` },
          },
          orgNode(),
          crumbs([
            { name: "首頁", path: "/" },
            { name: "指南", path: indexPath },
            { name: guide.title, path },
          ]),
        ],
      }),
      guide.date,
    );
  }
}

function writeSeoFiles(articles, guides = []) {
  const urls = pages
    .filter((page) => page.sitemap)
    .map(
      (page) => `  <url><loc>${canonical(page.path)}</loc><lastmod>${page.lastmod}</lastmod></url>`,
    )
    .join("\n");
  writeFileSync(
    join(dist, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
  );

  const robots = `User-agent: *
Allow: /

User-agent: GPTBot
Allow: /

User-agent: OAI-SearchBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: Google-Extended
Allow: /

User-agent: Applebot-Extended
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: anthropic-ai
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: Amazonbot
Allow: /

User-agent: CCBot
Allow: /

User-agent: Bytespider
Allow: /

User-agent: meta-externalagent
Allow: /

# llms.txt: ${canonical("/llms.txt")}
# llms-full.txt: ${canonical("/llms-full.txt")}
Sitemap: ${canonical("/sitemap.xml")}
`;
  writeFileSync(join(dist, "robots.txt"), robots);

  const storeLines = data.stores
    .map((store) => {
      const bits = [`- [${displayName(store)}](${canonical(storePath(store))})：${store.address}。電話 ${store.phone}。`];
      if (store.hours_summary) bits.push(`${store.hours_summary}。`);
      if (store.line_id) bits.push(`LINE ${store.line_id}。`);
      if (store.ubereats) bits.push("Uber Eats 有這間。");
      return bits.join("");
    })
    .join("\n");
  const articleLines = articles
    .map((article) => `- [${article.title}](${canonical(`/articles/${article.slug}/`)})：${article.description}`)
    .join("\n");
  const guideLines = guides
    .map((guide) => `- [${guide.title}](${canonical(`/guide/${guide.slug}/`)})：${guide.description}`)
    .join("\n");
  const categories = ["精選餐盒", "單點料理"]
    .map((category) => {
      const names = data.menu_foodpanda
        .filter((item) => item.category === category)
        .map((item) => `- ${item.name}`)
        .join("\n");
      return `### ${category}\n\n${names}`;
    })
    .join("\n\n");
  const faqLines = faqEntries()
    .map((item) => `### ${item.q}\n\n${item.a}`)
    .join("\n\n");
  const intro = `健人餐廚賣健身餐盒、高蛋白便當和低脂便當，也有舒肥雞胸。招牌是炙烤蜜香雞腿。2019 年創立。高雄 8 間：左營（巨蛋、文自）、新興（中正）、苓雅（四維）、三民（澄清、榮總）、前鎮（三多）、鳳山。新竹市有竹科、馬偕、巨城。竹北成功店是從嘉豐店搬過去的。標語：「${data.brand.slogan}」`;
  const ordering = `高雄每間有自己的 LINE、Foodpanda 和 Uber Eats。新竹的竹科、馬偕、巨城和竹北成功店有 Uber Eats。外送部官方 LINE：@947hibta。企業、團體、會議便當：每一間門市都可以接，請用 LINE 或電話聯絡最近的門市，說明見 ${canonical("/group-order/")}。營業時間依 Google 商家顯示，以門市公告為準。`;
  const llms = `# 健人餐廚

> ${intro}

${ordering}
菜單分「精選餐盒」和「單點料理」，完整名稱見 ${canonical("/menu/")}。菜單名稱整理自高雄各店 Foodpanda。

## 頁面

- [首頁](${canonical("/")})：高雄健康餐、健康餐盒菜單、高雄 8 間門市
- [菜單](${canonical("/menu/")})：健康餐盒菜單、舒肥雞胸與無飯
- [品牌故事](${canonical("/story/")})：2019 年在高雄創立，以及目前的店
- [最新消息](${canonical("/news/")})：2019–2026 歡慶 7 週年
- [問答](${canonical("/faq/")})：健身餐盒在哪裡買、減脂便當、外送、分店數
- [文章](${canonical("/articles/")})：短文列表
${articleLines}
- [訂餐指南](${canonical("/guide/")})：健康餐盒怎麼選、上班族健康便當怎麼訂、怎麼訂餐
${guideLines}

## 分店

${storeLines}

## 訂餐

- Instagram：${data.brand.instagram}
- Linktree：${data.brand.linktree}
- 外送部 LINE：@947hibta
`;
  const llmsFull = `# 健人餐廚

> ${intro}

好視新聞網（2026-01-16）寫，主理人的父母都因癌症過世。虎麗笑嗨嗨（2020-07）寫，創辦人是美食部落客「貝滋」，為了因癌症離開的爸爸開店。
公開介紹寫到少油、少鹽、低卡、低 GI。
有會員制度，買餐盒可集點換折抵券。疫情期間捐款給癌症基金會；2025 花蓮地震每賣一份餐盒捐一元。

## 怎麼訂

${ordering}
減脂餐若想少一點澱粉，菜單有無飯的舒肥雞胸，以菜代飯。配菜每天更換，不能指定。網站不標熱量或蛋白質公克數。

## 菜單分類

${categories}

## 分店

${storeLines}

## 常見問題

${faqLines}

## 文章

${articleLines || "（尚無）"}

## 訂餐指南

${guideLines || "（尚無）"}

## 其他

- Instagram：${data.brand.instagram}
- Linktree：${data.brand.linktree}
- 較短的說明：${canonical("/llms.txt")}
`;
  for (const [name, text] of [
    ["llms.txt", llms],
    ["llms-full.txt", llmsFull],
  ]) {
    if (/\b(390|299|365)\b/.test(text) || text.includes("Foodpanda 原價")) {
      throw new Error(`${name} 出現價格`);
    }
    writeFileSync(join(dist, name), text);
  }
  writeFileSync(join(dist, `${config.indexNowKey}.txt`), `${config.indexNowKey}\n`);

  const notFound = layout({
    title: "找不到頁面｜健人餐廚",
    description: "這個網址沒有對應的頁面。",
    path: "/",
    home: false,
    robots: "noindex",
    canonicalPath: "/",
    body: `<h1>找不到這個頁面</h1><p><a href="${rel("/", "/")}">回首頁</a></p>`,
    graph: [
      orgNode(),
      {
        "@type": "WebPage",
        name: "找不到頁面",
        description: "這個網址沒有對應的頁面。",
        url: canonical("/"),
      },
    ],
  });
  writeFileSync(join(dist, "404.html"), notFound);
}

// 加盟留資料表單送到哪裡。留空時，表單只會顯示「目前無法送出」。
// 兩種接法擇一（做法見 scripts/franchise-lead-setup.md）：
//  1) Google 表單：action 填 https://docs.google.com/forms/d/e/<表單ID>/formResponse，
//     fields 換成各題的 entry.xxxxxxx。
//  2) Apps Script 網頁應用程式：action 填 /exec 網址，fields 照預設名稱即可。
// 這裡只放公開網址，不放任何金鑰。
const FRANCHISE_FORM = {
  action: "https://script.google.com/macros/s/AKfycbyS-sKuxZt0t5YfRfSO0_oZL80omt1DcnJg5B-mrhBg9cK2-Xis8Ti-mrrWIS27wiUK/exec",
  fields: {
    name: "name",
    phone: "phone",
    line: "line",
    area: "area",
    funds: "funds",
    timing: "timing",
    premises: "premises",
    experience: "experience",
    operation: "operation",
    note: "note",
    consent: "consent",
  },
};

// 加盟篩選題（單選、選填）。順序同試算表欄位。
const FRANCHISE_QUESTIONS = [
  { key: "funds", label: "預計可投入資金", options: ["50 萬以下", "50–100 萬", "100–200 萬", "200 萬以上"] },
  { key: "timing", label: "預計多久開店", options: ["3 個月內", "半年內", "一年內", "還在了解"] },
  { key: "premises", label: "店面", options: ["已經有店面", "正在找", "還沒開始找"] },
  { key: "experience", label: "餐飲經驗", options: ["自己開過店", "在餐飲業工作過", "沒有"] },
  { key: "operation", label: "經營方式", options: ["全職親自顧店", "請人經營", "還不確定"] },
];

function franchisePage() {
  const path = "/franchise/";
  const f = FRANCHISE_FORM.fields;
  const questions = FRANCHISE_QUESTIONS.map(
    (q) => `    <fieldset class="fr-row fr-q" id="fr-${q.key}" aria-describedby="fr-${q.key}-err">
      <legend>${q.label} <span class="fr-opt">選填</span></legend>
      <div class="fr-opts">
${q.options
  .map(
    (opt, i) => `        <label class="fr-opt-item"><input type="radio" name="${f[q.key]}" value="${escapeHtml(opt)}"${i === 0 ? ` id="fr-${q.key}-0"` : ""}> <span>${opt}</span></label>`,
  )
  .join("\n")}
      </div>
      <p class="fr-err" id="fr-${q.key}-err" data-for="fr-${q.key}" role="alert"></p>
    </fieldset>`,
  ).join("\n");
  const faqs = franchiseFaqEntries();
  const faqHtml = faqs
    .map(
      (item) => `<section class="faq-item">
      <h2>${escapeHtml(item.q)}</h2>
      ${faqAnswerHtml(item, path)}
    </section>`,
    )
    .join("\n");
  const body = `
  <div class="wrap page fr-intro">
  <p class="crumb"><a href="${rel(path, "/")}">首頁</a> / 加盟</p>
  <h1>健人餐廚加盟</h1>
  <p>想了解健人餐廚加盟、健康餐盒加盟，或把餐飲加盟創業當成下一步，可以先在這頁留下資料。目前開放的是高雄地區的加盟洽詢。我們會主動與您聯繫。</p>
  <p class="fr-jump-wrap"><a class="sb-btn sb-fill fr-jump" href="#franchise-form">填寫加盟資料</a></p>
  <div class="reading">
    <h2>品牌簡介</h2>
    <p>健人餐廚是一個為了爸爸的品牌，2019 年在高雄創立。店名給三種人：健康的人、健身的人、健忘的人。標語是「${escapeHtml(data.brand.slogan)}」</p>
    <p>品牌做的是健康餐盒，主打少油、少鹽，招牌是炙烤蜜香雞腿，也有舒肥雞胸。餐盒以舒肥和炙烤為主。高雄現在有 8 間店：巨蛋、中正、四維、澄清、文自、榮總、三多、鳳山。新竹市有竹科店、馬偕店、巨城店。竹北的成功店，是從原來的嘉豐店搬過去的。</p>
    <p>各店也接企業、團體、會議便當。更多品牌由來，可以看<a href="${rel(path, "/story/")}">品牌故事</a>；餐點名稱在<a href="${rel(path, "/menu/")}">健康餐盒菜單</a>。</p>
    <h2>加盟洽詢流程</h2>
    <ol class="fr-steps">
      <li>留資料：在下方表單填寫姓名、手機。預計可投入資金、開店時程、店面、餐飲經驗和經營方式可以選填。</li>
      <li>專人聯繫：我們收到資料後，會主動與您聯繫。</li>
      <li>條件與商圈評估：依您留下的區域、資金準備和開店條件，一起看是否適合再往下談。</li>
      <li>深入了解：若雙方都想繼續，再安排更完整的說明。</li>
    </ol>
    <h2>總部這邊可以先說明的事</h2>
    <p>這一頁能先公開的，是品牌目前的樣子：健康餐盒菜單、高雄與新竹、竹北的門市，以及各店既有的外帶、外送和團體訂餐方式。合作條件、開店準備和後續怎麼配合，本頁不寫成固定方案，會在專人聯繫時依您的狀況說明。</p>
    <h2>適合先來了解的人</h2>
    <p>如果您認同健康飲食，也想把日常健康餐盒做好，可以先留下資料。預計可投入資金可選 50 萬以下、50–100 萬、100–200 萬、200 萬以上，用來了解目前的準備程度，這一題可以選填。有沒有自己開過店、能不能全職親自顧店，都可以照實際狀況填。細節仍以聯繫時的說明為準。</p>
  </div>
  </div>
  <section class="store-bottom fr-block" aria-label="加盟留資料"><div class="store-bottom-inner">
  <h2>留下加盟資料</h2>
  <p class="fr-lead" id="fr-lead">留下聯絡方式，我們會主動與您聯繫。</p>
  <form class="fr-form" id="franchise-form" method="post" action="${escapeHtml(FRANCHISE_FORM.action)}" data-fields='${escapeHtml(JSON.stringify(f))}' novalidate>
    <div class="fr-row">
      <label for="fr-name">姓名 <span class="fr-req">必填</span></label>
      <input id="fr-name" name="${f.name}" type="text" autocomplete="name" required maxlength="40">
      <p class="fr-err" data-for="fr-name" role="alert"></p>
    </div>
    <div class="fr-row">
      <label for="fr-phone">手機 <span class="fr-req">必填</span></label>
      <input id="fr-phone" name="${f.phone}" type="tel" inputmode="tel" autocomplete="tel" placeholder="0912345678" required maxlength="14">
      <p class="fr-err" data-for="fr-phone" role="alert"></p>
    </div>
    <div class="fr-row">
      <label for="fr-line">LINE ID <span class="fr-opt">選填</span></label>
      <input id="fr-line" name="${f.line}" type="text" autocomplete="off" maxlength="60">
    </div>
    <div class="fr-row">
      <label for="fr-area">想開店的區域 <span class="fr-opt">選填</span></label>
      <input id="fr-area" name="${f.area}" type="text" maxlength="80">
    </div>
${questions}
    <div class="fr-row">
      <label for="fr-note">備註 <span class="fr-opt">選填</span></label>
      <textarea id="fr-note" name="${f.note}" rows="4" maxlength="500"></textarea>
    </div>
    <p class="fr-privacy">您留下的資料只用於加盟聯繫，不會提供給第三方。</p>
    <div class="fr-row fr-consent">
      <input id="fr-consent" name="${f.consent}" type="checkbox" value="已同意" required>
      <label for="fr-consent">我同意提供上述資料，作為加盟聯繫使用</label>
      <p class="fr-err" data-for="fr-consent" role="alert"></p>
    </div>
    <p class="fr-err fr-fail" id="fr-fail" role="alert"></p>
    <button class="sb-btn sb-fill fr-submit" type="submit">送出</button>
  </form>
  <div class="fr-thanks" id="fr-thanks" role="status" tabindex="-1" hidden>
    <h2>謝謝您</h2>
    <p>已收到您的資料，我們會主動與您聯繫。</p>
    <p><a class="sb-btn sb-line" href="${rel(path, "/")}">回首頁</a></p>
  </div>
  <script>
(function () {
  var form = document.getElementById("franchise-form");
  var thanks = document.getElementById("fr-thanks");
  var fail = document.getElementById("fr-fail");
  var fields = JSON.parse(form.getAttribute("data-fields"));
  var action = form.getAttribute("action");
  function show(id, msg) {
    var el = form.querySelector('[data-for="' + id + '"]');
    if (el) el.textContent = msg;
    var input = document.getElementById(id);
    if (input) input.setAttribute("aria-invalid", msg ? "true" : "false");
  }
  var questions = ["funds", "timing", "premises", "experience", "operation"];
  function picked(q) {
    var el = form.querySelector('input[name="' + fields[q] + '"]:checked');
    return el ? el.value : "";
  }
  questions.forEach(function (q) {
    var group = document.getElementById("fr-" + q);
    group.addEventListener("change", function () {
      group.removeAttribute("aria-invalid");
      show("fr-" + q, "");
    });
  });
  function done() {
    form.hidden = true;
    document.getElementById("fr-lead").hidden = true;
    thanks.hidden = false;
    thanks.focus();
  }
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    fail.textContent = "";
    var name = document.getElementById("fr-name").value.trim();
    var phone = document.getElementById("fr-phone").value.replace(/[\\s\\-()]/g, "");
    var ok = true;
    show("fr-name", name ? "" : "請填姓名");
    if (!name) ok = false;
    var phoneOk = /^(09\\d{8}|\\+?8869\\d{8})$/.test(phone);
    show("fr-phone", phoneOk ? "" : "請填正確的手機號碼，例如 0912345678");
    if (!phoneOk) ok = false;
    questions.forEach(function (q) {
      var group = document.getElementById("fr-" + q);
      group.removeAttribute("aria-invalid");
      show("fr-" + q, "");
    });
    var consent = document.getElementById("fr-consent").checked;
    show("fr-consent", consent ? "" : "請勾選同意才能送出");
    if (!consent) ok = false;
    if (!ok) {
      var bad = form.querySelector('[aria-invalid="true"]');
      if (bad && bad.tagName === "FIELDSET") bad = bad.querySelector("input");
      if (bad) bad.focus();
      return;
    }
    phone = phone.replace(/^\\+?886/, "0");
    if (!action) {
      fail.textContent = "目前無法送出，請稍後再試。";
      return;
    }
    var params = new URLSearchParams();
    params.append(fields.name, name);
    params.append(fields.phone, phone);
    params.append(fields.line, document.getElementById("fr-line").value.trim());
    params.append(fields.area, document.getElementById("fr-area").value.trim());
    questions.forEach(function (q) {
      params.append(fields[q], picked(q));
    });
    params.append(fields.note, document.getElementById("fr-note").value.trim());
    params.append(fields.consent, "已同意");
    var btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    if (typeof window.__trackFranchiseSubmit === "function") window.__trackFranchiseSubmit();
    fetch(action, { method: "POST", mode: "no-cors", body: params })
      .then(done)
      .catch(function () {
        btn.disabled = false;
        fail.textContent = "送出失敗，請稍後再試。";
      });
  });
})();
  </script>
  </div></section>
  <div class="wrap page fr-faq">
    <h2>加盟常見問題</h2>
    <div class="reading faq-list">
    ${faqHtml}
    </div>
  </div>`;
  writePage(
    path,
    layout({
      title: "健人餐廚加盟｜健康餐盒加盟、餐飲加盟創業",
      description: "想了解健人餐廚加盟、健康餐盒加盟或餐飲加盟創業，可先留下聯絡方式。目前開放高雄地區洽詢，我們會主動聯繫。",
      path,
      bleed: true,
      body,
      graph: [
        orgNode(),
        {
          "@type": "WebPage",
          name: "健人餐廚加盟",
          description: "想了解健人餐廚加盟、健康餐盒加盟或餐飲加盟創業，可先留下聯絡方式。目前開放高雄地區洽詢，我們會主動聯繫。",
          url: canonical(path),
          isPartOf: { "@id": `${canonical("/")}#website` },
        },
        faqLd(path, faqs),
        crumbs([{ name: "首頁", path: "/" }, { name: "加盟", path }]),
      ],
    }),
    "2026-12-24",
  );
}

function franchiseFaqEntries() {
  return [
    {
      q: "健人餐廚加盟怎麼開始？",
      a: "先在本頁留下姓名和手機。預計可投入資金、開店時程、店面、餐飲經驗和經營方式可以選填。我們收到後會主動聯繫，再一起看條件與商圈，決定要不要深入了解。",
    },
    {
      q: "健康餐盒加盟要準備哪些資料？",
      a: "表單必填姓名、手機，並勾選同意提供資料。預計可投入資金、預計多久開店、店面、餐飲經驗、經營方式、LINE ID、想開店的區域和備註都可以選填。留下的資料只用於加盟聯繫。",
    },
    {
      q: "餐飲加盟創業一定要有餐飲經驗嗎？",
      a: "表單裡的餐飲經驗有三個選項：自己開過店、在餐飲業工作過、沒有。沒有餐飲經驗也可以先留下資料，後續由專人依您的狀況說明。",
    },
    {
      q: "預計可投入資金怎麼填？",
      a: "可以依目前準備程度，從表單上的四個區間選一個：50 萬以下、50–100 萬、100–200 萬、200 萬以上。這題選填，用來了解準備程度，實際合作條件以專人聯繫時的說明為準。",
    },
    {
      q: "加盟費用會在網站上列出嗎？",
      a: "本頁不列出費用數字。請先留下資料，由專人聯繫後再說明。",
    },
    {
      q: "現在可以洽詢哪些地區？",
      a: "目前開放的是高雄地區的加盟洽詢。想開店的區域可以寫在表單裡，方便我們聯繫時一起看。",
    },
  ];
}

function groupOrderPage() {
  const path = "/group-order/";
  const storeLinks = (city) =>
    data.stores
      .filter((store) => cityKey(store) === city)
      .map((store) => `<li><a href="${rel(path, storePath(store))}">${escapeHtml(displayName(store))}</a></li>`)
      .join("");
  const faqs = groupOrderFaqEntries();
  const faqHtml = faqs
    .map(
      (item) => `<section class="faq-item">
      <h2>${escapeHtml(item.q)}</h2>
      ${faqAnswerHtml(item, path)}
    </section>`,
    )
    .join("\n");
  const body = `
  <p class="crumb"><a href="${rel(path, "/")}">首頁</a> / 團體訂餐</p>
  <h1>高雄會議便當、企業餐盒、團體訂餐</h1>
  <p>想訂高雄會議便當、找會議便當推薦，或安排企業餐盒、團體訂餐，健人餐廚每一間門市都可以接。高雄團體便當、高雄公司午餐外送也請洽最近的門市。人數、品項和送達方式依人數與地區客製評估，歡迎私訊各門市 LINE 或來電洽詢。</p>
  <h2>怎麼訂高雄會議便當</h2>
  <p>先看<a href="${rel(path, "/menu/")}">健康餐盒菜單</a>，再從下面選離公司或會場最近的門市。各店的 LINE 和電話都在門市頁。門市會依人數和需求安排。</p>
  <h2>企業餐盒與團體訂餐</h2>
  <p>公司午餐、教育訓練、部門聚餐這類企業餐盒，也可以由最近的門市承接。本頁沒有固定的最少份數、提前天數或套餐價格；實際安排依人數與地區客製評估。</p>
  <h2>高雄門市</h2>
  <ul>${storeLinks("高雄")}</ul>
  <h2>新竹、竹北門市</h2>
  <ul>${storeLinks("新竹")}</ul>
  <p>各店的 LINE 和電話都在門市頁。</p>
  <p><a href="${rel(path, "/menu/")}">看菜單</a></p>
  <h2>團體訂餐常見問題</h2>
  <div class="reading faq-list">
  ${faqHtml}
  </div>`;
  writePage(
    path,
    layout({
      title: "高雄會議便當、會議便當推薦｜企業餐盒｜健人餐廚",
      description: "高雄會議便當、企業餐盒、團體訂餐，健人餐廚每一間門市都可以接。依人數與地區客製評估，請用 LINE 或電話聯絡最近的門市。",
      path,
      body,
      graph: [
        orgNode(),
        {
          "@type": "WebPage",
          name: "高雄會議便當、企業餐盒、團體訂餐",
          description: "健人餐廚每一間門市都可以接企業、團體訂餐。請用 LINE 或電話聯絡離你最近的門市。",
          url: canonical(path),
          isPartOf: { "@id": `${canonical("/")}#website` },
        },
        faqLd(path, faqs),
        crumbs([
          { name: "首頁", path: "/" },
          { name: "團體訂餐", path },
        ]),
      ],
    }),
    "2026-12-24",
  );
}

function groupOrderFaqEntries() {
  return [
    {
      q: "高雄會議便當怎麼訂？",
      a: "健人餐廚每一間門市都可以接會議便當。請用 LINE 或電話聯絡離你最近的門市，說明人數、日期和送達地點。門市會依人數和需求安排。",
    },
    {
      q: "會議便當推薦要看什麼？",
      a: "可以先看健康餐盒菜單，挑大家都能接受的主菜，例如炙烤蜜香雞腿或舒肥雞胸。配菜每天更換，不能指定。實際品項以門市當天能供應的為準。",
    },
    {
      q: "企業餐盒最少要訂幾份？",
      a: "本頁沒有寫固定的最少份數。依人數與地區客製評估，歡迎私訊各門市 LINE 或來電洽詢。",
    },
    {
      q: "會議便當要提前多久訂？",
      a: "本頁沒有寫固定的提前天數。請先聯絡最近的門市，依人數與地區安排。",
    },
    {
      q: "新竹、竹北可以訂企業餐盒或會議便當嗎？",
      a: "可以。新竹市的竹科店、馬偕店、巨城店，以及竹北成功店，也都可以接團體訂餐。請從門市頁找到電話或外送連結後洽詢。",
    },
  ];
}

function main() {
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist, { recursive: true });
  mkdirSync(join(dist, "assets"), { recursive: true });
  copyFileSync(join(root, "assets/site.css"), join(dist, "assets/site.css"));
  cpSync(join(root, "assets/video"), join(dist, "assets/video"), { recursive: true });
  copyFileSync(join(root, "assets/favicon.svg"), join(dist, "favicon.svg"));
  copyFileSync(join(root, "brand/favicon.ico"), join(dist, "favicon.ico"));
  copyFileSync(join(root, "assets/site.webmanifest"), join(dist, "site.webmanifest"));
  // 全站背景音樂
  cpSync(join(root, "assets/audio"), join(dist, "assets/audio"), { recursive: true });
  copyFileSync(join(root, "assets/bgm.js"), join(dist, "assets/bgm.js"));
  // Custom domain for GitHub Pages: keep CNAME in the published output on every build.
  if (existsSync(join(root, "CNAME"))) copyFileSync(join(root, "CNAME"), join(dist, "CNAME"));

  cpSync(join(root, "brand/fonts"), join(dist, "fonts"), { recursive: true });
  mkdirSync(join(dist, "images"), { recursive: true });
  for (const file of ["logo-hero-white.png", "logo-smile-white.png", "logo-mark-white.png", "logo-smile-terra.png", "logo-smile-mark-terra.png", "favicon-32.png", "favicon-48.png", "favicon-96.png", "favicon-192.png", "favicon-512.png", "apple-touch-icon.png"]) {
    copyFileSync(join(root, "brand", file), join(dist, "images", file));
  }
  copyFileSync(join(root, "webp-cache/images/og.webp"), join(dist, "images/og.webp"));
  for (const file of ["og-orange-v2.jpg", "og-orange-v2-square.jpg"]) copyFileSync(join(root, "images", file), join(dist, "images", file));
  copyFileSync(join(root, "brand/events/anniv7-banner.webp"), join(dist, "images/anniv7-banner.webp"));

  const articles = loadArticles();
  homePage(articles);
  // 立體翻頁書試做頁（noindex、不進 sitemap、不被連結）：同一份首頁內容，加上 assets/popup.css 與 assets/popup.js
  homePage(articles, { lab: true });
  for (const file of ["popup.css", "popup.js"]) copyFileSync(join(root, "assets", file), join(dist, "assets", file));
  // 首頁右側選單新版（設計師套件）：navigation.css 與 Type 字型資料夾放同一層，附授權說明
  for (const file of ["navigation.css", "nav-fit.css"]) copyFileSync(join(root, "assets", file), join(dist, "assets", file));
  cpSync(join(root, "assets/Type"), join(dist, "assets/Type"), { recursive: true });
  for (const store of data.stores) storePage(store);
  menuPage();
  groupOrderPage();
  storyPage();
  newsPage();
  faqPage();
  franchisePage();
  articlesPages(articles);
  articleRedirects();
  const guides = loadGuides();
  guidePages(guides);
  writeSeoFiles(articles, guides);

  const photos = imageLog.filter((item) => item.kind === "photo");
  const placeholders = imageLog.filter((item) => item.kind === "placeholder");
  console.log(`pages ${pages.length}`);
  console.log(`photos ${photos.length}`);
  console.log(`placeholders ${placeholders.length}`);
  for (const item of [...photos, ...placeholders]) {
    console.log(`${item.kind}\t${item.slot}\t${item.label}`);
  }
}

main();
