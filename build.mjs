import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, "dist");
const config = JSON.parse(readFileSync(join(root, "site.config.json"), "utf8"));
const data = JSON.parse(readFileSync(join(root, "data/stores.json"), "utf8"));

const SLUG = {
  巨蛋店: "judan",
  中正店: "zhongzheng",
  四維店: "siwei",
  澄清店: "chengqing",
  文自店: "wenzi",
  榮總店: "rongzong",
  三多店: "sanduo",
  鳳山店: "fengshan",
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
  const match = store.address.match(/高雄市(.+?區)/);
  if (!match) throw new Error(`no district: ${store.address}`);
  return match[1];
}

function street(store) {
  const match = store.address.match(/區(.+)$/);
  return match ? match[1] : store.address;
}

function telHref(phone) {
  return `tel:+886${phone.replace(/^0/, "").replaceAll("-", "")}`;
}

function telephone(phone) {
  return `+886-${phone.slice(1)}`;
}

function parseAddress(address) {
  const match = address.match(/^(\d+)\s+高雄市(.+?區)(.+)$/);
  if (!match) throw new Error(`bad address: ${address}`);
  return {
    "@type": "PostalAddress",
    streetAddress: match[3],
    addressLocality: match[2],
    addressRegion: "高雄市",
    postalCode: match[1],
    addressCountry: "TW",
  };
}

function hourLabel(value) {
  if (value.startsWith("休息")) {
    return value.includes("特殊") ? "休息（Google 標為特殊營業時間）" : "休息";
  }
  return value;
}

function hoursNote(store) {
  if (store.short === "中正店") return "";
  return (store.hours_note || "").trim();
}

function openingSpecs(store) {
  const specs = [];
  for (const day of DAYS) {
    if (store.short === "文自店" && day === "週日") continue;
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
  if (!text || text === "查不到" || text.includes("健康")) return "";
  return text;
}

function landmarks(store) {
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
  return `<img class="${classes}" src="${rel(fromPath, publicPath)}" alt="${escapeHtml(label)}">`;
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

function siteHref(path, href) {
  if (href.startsWith("/#")) {
    const hash = href.slice(1);
    return path === "/" ? hash : `${rel(path, "/")}${hash}`;
  }
  return rel(path, href);
}

function storeLinks(path) {
  return data.stores
    .map((store) => {
      const here = path === storePath(store) ? ' aria-current="page"' : "";
      return `<li><a href="${rel(path, storePath(store))}"${here}>${escapeHtml(district(store))} ${escapeHtml(store.short)}</a></li>`;
    })
    .join("");
}

function nav(path) {
  const item = (href, label) => {
    const current =
      (href === "/" && path === "/") ||
      (href === "/menu/" && path.startsWith("/menu")) ||
      (href === "/faq/" && path.startsWith("/faq")) ||
      (href === "/articles/" && path.startsWith("/articles"));
    return `<a href="${siteHref(path, href)}"${current ? ' aria-current="page"' : ""}>${label}</a>`;
  };
  const onStore = path.startsWith("/stores") ? ' aria-current="true"' : "";
  return [
    item("/menu/", "菜單"),
    `<details class="drop">
      <summary${onStore}>分店</summary>
      <ul>${storeLinks(path)}</ul>
    </details>`,
    item("/faq/", "常見問題"),
    item("/articles/", "文章"),
  ].join("");
}

function footer(path) {
  const pages = [
    ["/", "首頁"],
    ["/menu/", "菜單"],
    ["/faq/", "常見問題"],
    ["/articles/", "文章"],
    ["/#order", "線上訂餐"],
  ]
    .map(([href, label]) => `<a href="${siteHref(path, href)}">${label}</a>`)
    .join("");
  return `<footer class="site-footer">
    <div class="wrap foot">
      <div>
        <img class="foot-logo" src="${rel(path, "/images/logo-smile-white.png")}" alt="健·人餐廚">
        <p>${extLink(data.brand.instagram, `Instagram ${escapeHtml(data.brand.instagram_handle)}`)}</p>
        <p>${extLink(data.brand.linktree, "Linktree")}</p>
      </div>
      <nav aria-label="頁尾">${pages}</nav>
      <nav aria-label="高雄分店"><p class="foot-label">高雄分店</p>${storeLinks(path).replaceAll("<li>", "").replaceAll("</li>", "")}</nav>
    </div>
    <div class="wrap"><p class="fine">營業時間以門市公告為準。資料擷取日 2026-12-10。食材照片來自 Unsplash。色塊海報為健人餐廚自製。</p></div>
  </footer>`;
}

function extLink(href, label) {
  return `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

function orderLinks(store) {
  return `<ul class="order">
    <li>${extLink(store.line_url, `LINE ${escapeHtml(store.line_id)}`)}</li>
    <li>${extLink(store.foodpanda, "Foodpanda")}</li>
    <li>${extLink(store.ubereats, "Uber Eats")}</li>
  </ul>`;
}

function layout({ title, description, path, body, graph, bleed = false }) {
  const html = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="google-site-verification" content="kGiFwOhkrlVcOsI0o0yKGN-JK9VsqAjTEcMQNqqrWrk">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${canonical(path)}">
<link rel="alternate" hreflang="zh-Hant" href="${canonical(path)}">
<meta name="robots" content="index, follow">
<meta property="og:locale" content="zh_TW">
<meta property="og:site_name" content="健人餐廚">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${canonical(path)}">
<meta property="og:type" content="website">
<meta name="twitter:card" content="summary">
<meta name="theme-color" content="#EBE8E4">
<link rel="icon" href="${rel(path, "/images/favicon-32.png")}" type="image/png" sizes="32x32">
<link rel="apple-touch-icon" href="${rel(path, "/images/apple-touch-icon.png")}">
<meta property="og:image" content="${canonical("/images/og.webp")}">
<link rel="stylesheet" href="${rel(path, "/assets/site.css")}">
<link rel="sitemap" type="application/xml" title="Sitemap" href="${canonical("/sitemap.xml")}">
${jsonScript(graph)}
</head>
<body class="${path === "/" ? "home" : ""}">
<a class="skip" href="#main">跳到本文</a>
<header class="site-header"><div class="wrap bar">
  <a class="brand" href="${rel(path, "/")}">
    <span class="brand-mark"><img src="${rel(path, "/images/logo-smile-terra.png")}" alt=""></span>
    <span class="brand-name">健·人餐廚</span>
  </a>
  <nav class="nav" aria-label="主要">${nav(path)}</nav>
  <a class="order-pill" href="${siteHref(path, "/#order")}">線上訂餐</a>
</div></header>
<main id="main">
${bleed ? body : `<div class="wrap page">${body}</div>`}
</main>
${footer(path)}
</body>
</html>
`;
  const leftover = html.split(data.brand.slogan).join("");
  if (leftover.includes("健康")) throw new Error(`頁面出現標語以外的「健康」：${path}`);
  return html;
}

function writePage(path, html, lastmod) {
  const relFile = path === "/" ? "index.html" : `${path.replace(/^\//, "").replace(/\/$/, "")}/index.html`;
  const out = join(dist, relFile);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  pages.push({ path, lastmod });
}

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
    geo: {
      "@type": "GeoCoordinates",
      latitude: store.coords[0],
      longitude: store.coords[1],
    },
    servesCuisine: "餐盒",
    areaServed: [
      { "@type": "City", name: "高雄市" },
      { "@type": "AdministrativeArea", name: area },
    ],
    openingHoursSpecification: openingSpecs(store),
    hasMenu: canonical("/menu/"),
    parentOrganization: { "@id": `${canonical("/")}#organization` },
    sameAs: [
      data.brand.instagram,
      store.line_url,
      store.google_maps_place_url,
      store.facebook,
      store.foodpanda,
      store.ubereats,
    ],
    description: [
      `${displayName(store)}在高雄市${area}，賣健身餐盒，可外帶，也可由 LINE、Foodpanda、Uber Eats 外送。`,
      `地址 ${store.address}，電話 ${store.phone}。`,
      `Google 地圖（${store.google_data_captured}）：${store.hours_summary}。`,
      hoursNote(store),
      store.short === "中正店" ? "Google 地圖店名為「健.人餐廚（中正店）」。" : "",
      "營業時間以門市公告為準。",
    ]
      .filter(Boolean)
      .join(""),
  };
  if (store.google_name !== displayName(store)) node.alternateName = store.google_name;
  if (photo) node.image = canonical(`/images/stores/${slug}${extname(photo)}`);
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
    areaServed: { "@type": "City", name: "高雄市" },
    sameAs: [data.brand.instagram, data.brand.linktree],
    subOrganization: data.stores.map((store) => ({ "@id": `${canonical(storePath(store))}#restaurant` })),
    description:
      "健人餐廚，2019 年創立，在高雄賣健身餐盒、高蛋白便當和低脂便當。高雄 8 間店，左營、三民、苓雅、前鎮、新興、鳳山都有。招牌是炙烤蜜香雞腿，也有舒肥雞胸。外送走各店 LINE、Foodpanda、Uber Eats。",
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

function homeFaqItems() {
  return [
    {
      q: "高雄哪裡買得到健身餐盒？",
      a: "高雄 8 間店：左營巨蛋與文自、三民澄清與榮總、苓雅四維、前鎮三多、新興中正、鳳山。地址和地圖在各店頁。",
    },
    {
      q: "可以外送嗎？",
      a: "可以。外送健身餐每一間都有 Foodpanda 和 Uber Eats，也可以加各店 LINE。",
    },
    {
      q: "怎麼訂企業餐盒？",
      a: "四維、澄清、文自的公開簡介有寫到企業或團體訂餐。",
    },
  ];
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

function homePage(articles) {
  const path = "/";
  const description =
    "高雄健身餐、健身餐盒、高蛋白便當、減脂餐與低脂便當，也有舒肥雞胸。左營、三民、苓雅、前鎮、新興、鳳山共 8 間店，外送可走 LINE、Foodpanda、Uber Eats。";
  const hero = toWebp("brand/ig/29_p_DaUvXiFx7pS.jpg", "images/hero.webp", 1400);
  const grill = toWebp("brand/ig/29_p_DaUvXiFx7pS.jpg", "images/dish-grill.webp", 1200);
  const breast = toWebp("brand/ig/30_p_DaUvQYwxt_h.jpg", "images/dish-breast.webp", 1200);
  const salmonCard = toWebp("brand/ig/28_p_DaUvb5XRQaP.jpg", "images/ig-28.webp", 1200);
  const igUrl = data.brand.instagram;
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
    `<li><a href="${igUrl}" target="_blank" rel="noopener noreferrer"><img src="${rel(path, src)}" alt="${escapeHtml(alt)}"></a></li>`;
  const igPoster = (file, dest, alt) =>
    igTile(toWebp(`brand/posters2/${file}`, dest, 800), alt);
  const igPosters = [
    igPoster("lettuce.jpg", "images/ig2-lettuce.webp", "健身餐盒時蔬海報：綠色背景的結球生菜，寫著爽脆生菜與 CRISP GREEN"),
    igPoster("corn.jpg", "images/ig2-corn.webp", "高雄健身餐海報：黃色背景的玉米，寫著豐收甜玉米與 SWEET HARVEST"),
    igPoster("berry.jpg", "images/ig2-berry.webp", "鮮嫩莓果海報：整面草莓與覆盆子，中間字卡寫 FRESH BERRY"),
    igPoster("natural-bites.jpg", "images/ig2-natural.webp", "生菜沙拉海報：叉子上的綠葉與紫葉生菜，標題是天然好食、NATURAL BITES"),
    igPoster("nourish.jpg", "images/ig2-nourish.webp", "陶土色字卡海報，手寫 Nourish Your Body、Eat Green、Live Light，角落是橄欖枝線稿"),
    igPoster("salad.jpg", "images/ig2-salad.webp", "蔬菜沙拉海報：菠菜、鷹嘴豆、毛豆、酪梨、番茄、西瓜蘿蔔與石榴籽"),
  ].join("");
  const card = (src, tag, name, en, line, alt) => `<li>
      <a class="sig-photo" href="${rel(path, "/menu/")}"><img src="${rel(path, src)}" alt="${escapeHtml(alt)}"></a>
      <p class="sig-tag">${escapeHtml(tag)}</p>
      <h3 class="sig-name">${escapeHtml(name)} <span>${escapeHtml(en)}</span></h3>
      <p class="sig-line">${escapeHtml(line)}</p>
      <a class="pill pill-order" href="#order">Order / 立即訂購</a>
    </li>`;
  const body = `
  <div class="home-shell">
    <section class="split-hero">
      <div class="hero-terra">
        <p class="eat-well">EAT WELL.</p>
        <p class="live-light">Live Light.</p>
        <p class="hero-zh">每一天，更好的餐盒選擇</p>
        <p class="hero-en">Every day, a better box.</p>
        <p class="hero-pills"><a class="pill pill-cream" href="${rel(path, "/menu/")}">看菜單</a></p>
      </div>
      <div class="hero-shot">
        <img src="${rel(path, hero)}" alt="高雄健身餐盒：牛皮紙餐盒裡的炙烤雞腿、白飯、小黃瓜、青菜與溏心蛋，一份高蛋白便當">
      </div>
    </section>
    <section class="ig-board" aria-labelledby="ig-title">
      <h2 id="ig-title">From our Instagram</h2>
      <p class="vh">高雄健身餐、健身餐盒、高蛋白便當與減脂餐的照片，來自官方 Instagram。</p>
      <p class="ig-handle"><a href="${igUrl}" target="_blank" rel="noopener noreferrer">${escapeHtml(data.brand.instagram_handle)}</a></p>
      <ul class="ig-mosaic">${igPosters}</ul>
    </section>
    <section class="sig">
      <h2>招牌餐盒 <span>/ Signature Boxes</span></h2>
      <p class="vh">舒肥雞胸、低脂便當、炙烤雞腿高蛋白便當與鮭魚餐盒。</p>
      <p class="sig-lead">舒肥與炙烤。一份蛋白質、蔬菜，和適量的飯。</p>
      <ul class="sig-grid">
        ${card(grill, "High Protein", "炙烤雞腿", "Grilled Chicken", "烤雞腿、白飯、時蔬與溏心蛋。", "炙烤雞腿高蛋白便當：牛皮紙餐盒裡的烤雞腿、白飯、小黃瓜、青菜與溏心蛋")}
        ${card(breast, "舒肥", "舒肥雞胸", "Sous Vide Breast", "切片雞胸、蔬菜與飯。", "舒肥雞胸低脂便當：牛皮紙餐盒裡的切片雞胸、白飯、南瓜、青菜與溏心蛋")}
        ${card(salmonCard, "鮮魚", "鮭魚餐盒", "Salmon Box", "鮭魚、時蔬、溏心蛋與飯。", "鮭魚高蛋白餐盒：牛皮紙餐盒裡的烤鮭魚、白飯、檸檬、時蔬與溏心蛋")}
      </ul>
      <div class="seo">
        <h1>高雄健身餐・健身餐盒・高蛋白便當</h1>
        <p>減脂餐、低脂便當，也有舒肥雞胸。想少一點澱粉，可以選無飯。配菜每天更換，走少油、少鹽。</p>
        <p>外送健身餐在左營（巨蛋、文自）、三民（澄清、榮總）、苓雅（四維）、前鎮（三多）、新興（中正）和鳳山都有店。從頁首「分店」選一間，走 LINE、Foodpanda 或 Uber Eats。</p>
      </div>
    </section>
    <section class="split-info">
      <div>
        <h2>常見問題 <span>FAQ</span></h2>
        ${homeFaqItems()
          .map(
            (item) => `<details>
          <summary>${escapeHtml(item.q)}</summary>
          <p>${escapeHtml(item.a)}</p>
        </details>`,
          )
          .join("\n")}
        <p class="info-more"><a class="more" href="${rel(path, "/faq/")}">看全部問答</a></p>
      </div>
      <div>
        <h2>品牌文章 <span>Brand Journal</span></h2>
        <ul class="latest">${latest}</ul>
        <p class="info-more"><a class="more" href="${rel(path, "/articles/")}">全部文章</a></p>
      </div>
    </section>
    <section class="order-band" id="order">
      <h2>線上訂餐 <span>/ ORDER NOW</span></h2>
      <p>每一間店有自己的 LINE、Foodpanda 和 Uber Eats。從頁首「分店」選一家，店頁上就有三個連結。外送部 LINE：@947hibta。</p>
      <p><a class="pill pill-cream" href="${rel(path, "/menu/")}">看菜單</a></p>
    </section>
  </div>`;
  writePage(
    path,
    layout({
      title: "高雄健身餐盒・高蛋白便當・減脂餐｜健·人餐廚",
      description,
      path,
      body,
      bleed: true,
      graph: [
        websiteNode(),
        orgNode(),
        faqLd(path, homeFaqItems()),
        {
          "@type": "ItemList",
          name: "健人餐廚高雄 8 間店",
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
    "2026-12-11",
  );
}

function storePage(store) {
  const path = storePath(store);
  const note = hoursNote(store);
  const desc = publicDesc(store);
  const near = landmarks(store);
  const description = `${displayName(store)}在高雄市${district(store)}，地址 ${store.address}，電話 ${store.phone}。健身餐盒、舒肥雞胸可外帶或外送（LINE、Foodpanda、Uber Eats）。Google 地圖（${store.google_data_captured}）：${store.hours_summary}。`;
  const rows = DAYS.map(
    (day) => `<tr><th scope="row">${day}</th><td>${escapeHtml(hourLabel(store.hours[day]))}</td></tr>`,
  ).join("");
  const body = `
  <p class="crumb"><a href="${rel(path, "/")}">首頁</a> / ${escapeHtml(store.short)}</p>
  ${useImage(`stores/${SLUG[store.short]}`, displayName(store), path, "hero")}
  <p class="kicker">${escapeHtml(district(store))}</p>
  <h1>${escapeHtml(displayName(store))}</h1>
  <p class="vh">${escapeHtml(district(store))}的健身餐盒、高蛋白便當與外送。</p>
  ${
    store.google_name !== displayName(store)
      ? `<p class="note">Google 地圖店名：${escapeHtml(store.google_name)}。</p>`
      : ""
  }
  <p>Google 地圖 ${store.rating} 星，${store.reviews} 則評論（擷取日 ${escapeHtml(store.google_data_captured)}）。</p>
  <dl class="facts">
    <div><dt>地址</dt><dd>${escapeHtml(store.address)}</dd></div>
    <div><dt>電話</dt><dd><a href="${telHref(store.phone)}">${escapeHtml(store.phone)}</a></dd></div>
  </dl>
  ${near ? `<h2>附近</h2><p>${escapeHtml(near)}。寫在 Google 商家簡介裡。</p>` : ""}
  <h2>營業時間</h2>
  <p>Google 地圖（${escapeHtml(store.google_data_captured)}）：${escapeHtml(store.hours_summary)}</p>
  <table class="hours"><tbody>${rows}</tbody></table>
  ${note ? `<p class="note">${escapeHtml(note)}</p>` : ""}
  <p>營業時間以門市公告為準。</p>
  <h2>地圖</h2>
  <iframe class="map" title="${escapeHtml(displayName(store))}地圖" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://maps.google.com/maps?q=${store.coords[0]},${store.coords[1]}&amp;hl=zh-TW&amp;z=16&amp;output=embed"></iframe>
  <p>${extLink(store.google_maps_place_url, "在 Google 地圖開啟")}</p>
  <h2>怎麼訂</h2>
  ${orderLinks(store)}
  <p>${extLink(store.facebook, "Facebook 粉專")}</p>
  <p>${extLink(store.google_review_url, "留下評論").replace("<a ", '<a class="button" ')}</p>
  ${desc ? `<h2>Google 商家簡介</h2><p>${escapeHtml(desc)}</p>` : ""}
  <p><a href="${rel(path, "/menu/")}">看菜單</a></p>`;
  writePage(
    path,
    layout({
      title: `${displayName(store)}｜${district(store)}健身餐盒、外送`,
      description,
      path,
      body,
      graph: [
        orgNode(),
        restaurantNode(store),
        crumbs([{ name: "首頁", path: "/" }, { name: store.short, path }]),
      ],
    }),
    "2026-12-11",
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

function menuPage() {
  const path = "/menu/";
  const sections = ["精選餐盒", "單點料理"].map((category) => {
    const items = data.menu_foodpanda.filter((item) => item.category === category);
    const cards = items
      .map((item) => {
        const desc = cleanDesc(item.desc, item.name);
        const listed = listedStores(item);
        const partial =
          listed.length === data.stores.length
            ? ""
            : `<p class="muted">這次 Foodpanda 有列出的店：${listed
                .map((store) => store.short)
                .join("、")}。沒有列出，不代表店裡沒賣。</p>`;
        const aliases = item.aliases?.length ? `<p class="muted">其他寫法：${escapeHtml(item.aliases.join("、"))}</p>` : "";
        const note = item.note ? `<p class="muted">${escapeHtml(item.note)}</p>` : "";
        return `<li class="dish">
          ${useImage(`menu/${item.name}`, item.name, path, "menu")}
          <div>
            <h3>${escapeHtml(item.name)}</h3>
            ${desc ? `<p>${escapeHtml(desc)}</p>` : ""}
            ${aliases}
            ${note}
            ${partial}
            ${priceLine(item)}
          </div>
        </li>`;
      })
      .join("\n");
    return `<section><h2>${escapeHtml(category)}</h2><ul class="menu-list">${cards}</ul></section>`;
  });
  const priceNote = config.showPrices
    ? "下面標的是 Foodpanda 原價（新台幣，2026-12-10），不是頁面上的折扣價。Uber Eats 價格不同，沒有一起列。"
    : "Foodpanda 和 Uber Eats 的價格不一樣，這個網站先不標價格。請以各店頁面上的平台或 LINE 為準。";
  const body = `
  <p class="crumb"><a href="${rel(path, "/")}">首頁</a> / 菜單</p>
  <h1>菜單</h1>
  <p class="vh">高雄健身餐盒、舒肥雞胸、低脂便當與高蛋白便當。</p>
  <p>品項整理自各店 Foodpanda，擷取日 2026-12-10。各店品名不完全一樣，這裡併成一個名稱。</p>
  <p class="note">${priceNote}</p>
  <h2>用餐前</h2>
  <ul>
    <li>巨蛋店 Foodpanda 寫：11/26（四）起，五穀飯更換為紅藜麥飯，餐點隨機搭配紫米飯或紅藜麥飯，不提供指定飯種。</li>
    <li>配菜每日會更換、隨機出，無法指定。有飯餐盒是固定飯量。</li>
    <li>餐點不提供客製化。</li>
  </ul>
  ${sections.join("\n")}`;
  const menuLd = {
    "@type": "Menu",
    "@id": `${canonical(path)}#menu`,
    name: "健人餐廚菜單",
    url: canonical(path),
    inLanguage: "zh-Hant",
    description: priceNote,
    hasMenuSection: ["精選餐盒", "單點料理"].map((category) => ({
      "@type": "MenuSection",
      name: category,
      hasMenuItem: data.menu_foodpanda
        .filter((item) => item.category === category)
        .map((item) => {
          const entry = {
            "@type": "MenuItem",
            name: item.name,
          };
          const desc = cleanDesc(item.desc, item.name);
          if (desc) entry.description = desc;
          if (item.aliases?.length) entry.alternateName = item.aliases;
          const offers = menuOffers(item);
          if (offers) entry.offers = offers;
          return entry;
        }),
    })),
  };
  writePage(
    path,
    layout({
      title: "菜單｜健身餐盒、舒肥雞胸與高蛋白便當｜健人餐廚",
      description: "健人餐廚的精選餐盒和單點：舒肥雞胸、炙烤雞腿、鮭魚等。高雄左營、三民、苓雅、前鎮、新興、鳳山都可外送。價格先不標。",
      path,
      body,
      graph: [orgNode(), menuLd, crumbs([{ name: "首頁", path: "/" }, { name: "菜單", path }])],
    }),
    "2026-12-11",
  );
}

function faqEntries() {
  const storeLines = data.stores.map(
    (store) =>
      `${displayName(store)}（${district(store)}，${store.address}，${store.phone}）：${store.hours_summary}。頁面 ${canonical(storePath(store))}`,
  );
  const lineLines = data.stores.map((store) => `${store.short} ${store.line_id} ${store.line_url}`);
  return [
    {
      q: "高雄哪裡買得到健人餐廚？",
      a: `高雄有 8 間店：${data.stores.map((store) => `${district(store)}${store.short}`).join("、")}。地址、電話和地圖在各店頁。品牌 IG 貼文另外列了新竹的嘉豐店、竹科店、馬偕店；Uber Eats 另有「健人餐廚 成功店」（竹北）和「健人餐廚 巨城店」（新竹）。這次沒有整理新竹店的地址和電話，所以這個網站只做高雄 8 間。`,
    },
    {
      q: "有沒有外送？",
      a: "8 間店都有 Foodpanda 和 Uber Eats，連結在各店頁。也可以加各店的 LINE 官方帳號。沒有查到品牌自己的線上點餐網址。2025-01 的 Threads 貼文有外送部官方 LINE：@947hibta。",
    },
    {
      q: "有哪些分店、各店營業時間？",
      a: `${storeLines.join("\n")}\n以上是 Google 地圖 2026-12-10 的顯示。多家店的週六被標成特殊營業時間。文自店那天的週日（12/13）休息，也標成特殊營業時間；虎麗笑嗨嗨（2025-01）寫文自店週一到週日都營業，平常週日是否休息還要確認。鳳山店 Google 寫週六、週日休息，AutoReserve 寫週日有營業，Foodpanda 只列週一到週五接單。營業時間以門市公告為準。`,
    },
    {
      q: "怎麼訂購企業餐盒？",
      a: "四維店的 Google 商家簡介寫，店在苓雅四維路商辦區，專為企業用餐設計，可依人數與預算調整餐盒組合，適合定期訂餐、會議便當。澄清店寫，鄰近澄清醫院，接受醫院周邊團體訂購、企業午餐外送，歡迎提前來電，電話 07-3852520。文自店寫，接受企業午餐訂購。請聯絡該店 LINE 或電話。沒有查到全品牌共用的訂餐網址。",
    },
    {
      q: "招牌是什麼？",
      a: "招牌是炙烤蜜香雞腿。菜單頁還有其他餐盒和單點的名稱與說明。不是每一項都出現在每一間店這次的 Foodpanda 菜單上。",
    },
    {
      q: "為什麼網站上沒有標價格？",
      a: "Foodpanda 列的是原價，頁面另有折扣。Uber Eats 抓到的部分品項，價格跟 Foodpanda 不同。兩套價格還沒決定採用哪一套，所以網站先不標。請看各店的 Foodpanda、Uber Eats，或問 LINE。",
    },
    {
      q: "怎麼用 LINE 訂餐？",
      a: `沒有查到品牌 LINE 總帳號，每一間店有自己的官方帳號。\n${lineLines.join("\n")}`,
    },
    {
      q: "高雄哪裡買得到健身餐盒？",
      a: "高雄有 8 間健人餐廚。左營區有巨蛋店（富民路）和文自店（重化街），三民區有澄清店（澄清路，鄰近澄清醫院）和榮總店（鼎中路），苓雅區有四維店（四維二路），前鎮區有三多店（三多二路），新興區有中正店（復興一路），鳳山區有鳳山店（自由路）。地址、電話和地圖在各店頁。",
    },
    {
      q: "減脂期可以吃什麼便當？",
      a: "菜單有舒肥嫩雞胸餐盒，也有無飯的舒肥雞胸，以菜代飯、少一點澱粉。另外有炙烤蜜香雞腿、炙燒鮭魚、薄鹽烤鯖魚等餐盒。配菜每天更換，不能指定。這個網站不標熱量或蛋白質公克數。",
    },
    {
      q: "可以外送嗎？",
      a: "可以。8 間店都有 Foodpanda 和 Uber Eats，連結在各店頁，用來訂外送健身餐。也可以加各店 LINE 官方帳號。沒有查到品牌共用的線上點餐網址。外送部官方 LINE：@947hibta。",
    },
    {
      q: "高雄有幾間分店？",
      a: "高雄有 8 間：左營巨蛋店、左營文自店、新興中正店、苓雅四維店、三民澄清店、三民榮總店、前鎮三多店、鳳山店。新竹的嘉豐店、竹科店、馬偕店，以及 Uber Eats 上的成功店、巨城店，這次沒有收進這個網站。",
    },
  ];
}

function faqPage() {
  const path = "/faq/";
  const faqs = faqEntries();
  const body = `
  <p class="crumb"><a href="${rel(path, "/")}">首頁</a> / 問答</p>
  <h1>常見問題</h1>
  <p class="vh">高雄哪裡買得到健身餐盒、減脂期可以吃什麼便當、可以外送嗎、高雄有幾間分店。</p>
  <div class="prose">
  ${faqs
    .map(
      (item) => `<section>
      <h2>${escapeHtml(item.q)}</h2>
      ${item.a
        .split("\n")
        .map((line) => `<p>${escapeHtml(line)}</p>`)
        .join("")}
    </section>`,
    )
    .join("\n")}
  </div>`;
  writePage(
    path,
    layout({
      title: "常見問題｜高雄健身餐盒、外送、分店｜健人餐廚",
      description: "高雄哪裡買得到健身餐盒、減脂期可以吃什麼便當、可以外送嗎、高雄有幾間分店。左營、三民、苓雅、前鎮、新興、鳳山。",
      path,
      body,
      graph: [
        orgNode(),
        faqLd(path, faqs),
        crumbs([{ name: "首頁", path: "/" }, { name: "問答", path }]),
      ],
    }),
    "2026-12-11",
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

function inline(text, fromPath) {
  let html = escapeHtml(text);
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
    const external = href.startsWith("http://") || href.startsWith("https://");
    const url = href.startsWith("/") ? rel(fromPath, href) : href;
    const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : "";
    return `<a href="${url}"${attrs}>${label}</a>`;
  });
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  return html;
}

function renderMarkdown(markdown, fromPath) {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  let html = "";
  let paragraph = [];
  let list = [];
  const flushParagraph = () => {
    if (!paragraph.length) return;
    html += `<p>${inline(paragraph.join(" "), fromPath)}</p>\n`;
    paragraph = [];
  };
  const flushList = () => {
    if (!list.length) return;
    html += `<ul>\n${list.map((item) => `<li>${inline(item, fromPath)}</li>`).join("\n")}\n</ul>\n`;
    list = [];
  };
  for (const line of lines) {
    if (line.startsWith("### ")) {
      flushParagraph();
      flushList();
      html += `<h3>${inline(line.slice(4), fromPath)}</h3>\n`;
    } else if (line.startsWith("## ")) {
      flushParagraph();
      flushList();
      html += `<h2>${inline(line.slice(3), fromPath)}</h2>\n`;
    } else if (line.startsWith("- ")) {
      flushParagraph();
      list.push(line.slice(2));
    } else if (line.trim() === "") {
      flushParagraph();
      flushList();
    } else {
      flushList();
      paragraph.push(line.trim());
    }
  }
  flushParagraph();
  flushList();
  return html;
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
    .sort((a, b) => b.date.localeCompare(a.date));
}

function articlesPages(articles) {
  const indexPath = "/articles/";
  const list = articles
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
      title: "文章｜健人餐廚",
      description: "健人餐廚的短文。新的一篇只要加一個 Markdown 或 HTML 檔。",
      path: indexPath,
      body: `<p class="crumb"><a href="${rel(indexPath, "/")}">首頁</a> / 文章</p>
        <h1>文章</h1>
        <ul class="article-list">${list || "<li>還沒有文章。</li>"}</ul>`,
      graph: [
        {
          "@type": "CollectionPage",
          name: "健人餐廚文章",
          url: canonical(indexPath),
        },
        crumbs([{ name: "首頁", path: "/" }, { name: "文章", path: indexPath }]),
      ],
    }),
    articles[0]?.date || "2026-12-10",
  );

  for (const article of articles) {
    const path = `/articles/${article.slug}/`;
    const bodyHtml = article.isHtml ? article.body : renderMarkdown(article.body, path);
    writePage(
      path,
      layout({
        title: `${article.title}｜健人餐廚`,
        description: article.description,
        path,
        body: `<article class="prose">
          <p class="crumb"><a href="${rel(path, "/")}">首頁</a> / <a href="${rel(path, "/articles/")}">文章</a></p>
          <p class="kicker"><time datetime="${escapeHtml(article.date)}">${escapeHtml(article.date)}</time></p>
          <h1>${escapeHtml(article.title)}</h1>
          ${bodyHtml}
        </article>`,
        graph: [
          {
            "@type": "Article",
            headline: article.title,
            description: article.description,
            datePublished: article.date,
            inLanguage: "zh-Hant",
            mainEntityOfPage: canonical(path),
            author: { "@type": "Organization", name: "健人餐廚", url: canonical("/") },
            publisher: { "@id": `${canonical("/")}#organization` },
          },
          orgNode(),
          crumbs([
            { name: "首頁", path: "/" },
            { name: "文章", path: "/articles/" },
            { name: article.title, path },
          ]),
        ],
      }),
      article.date,
    );
  }
}

function writeSeoFiles(articles) {
  const urls = pages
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
    .map(
      (store) =>
        `- [${displayName(store)}](${canonical(storePath(store))})：${store.address}。電話 ${store.phone}。${store.hours_summary}。LINE ${store.line_id}。`,
    )
    .join("\n");
  const articleLines = articles
    .map((article) => `- [${article.title}](${canonical(`/articles/${article.slug}/`)})：${article.description}`)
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
  const intro = `健人餐廚在高雄賣健身餐盒、高蛋白便當和低脂便當，也有舒肥雞胸。招牌是炙烤蜜香雞腿。2019 年創立。高雄 8 間店：左營（巨蛋、文自）、新興（中正）、苓雅（四維）、三民（澄清、榮總）、前鎮（三多）、鳳山。標語：「${data.brand.slogan}」`;
  const ordering = `每一間店有自己的 LINE、Foodpanda 和 Uber Eats，連結在各店頁。沒有查到品牌共用的線上點餐網址，也沒有品牌 LINE 總帳號。外送部官方 LINE：@947hibta。企業、團體、會議便當：四維店、澄清店、文自店的公開簡介有寫，入口是該店 LINE 或電話。本站不標價格。營業時間以門市公告為準。資料擷取日 2026-12-10。`;
  const llms = `# 健人餐廚

> ${intro}

${ordering}
菜單分「精選餐盒」和「單點料理」，完整名稱見 ${canonical("/menu/")}。
新竹的嘉豐店、竹科店、馬偕店，以及 Uber Eats 上的成功店、巨城店，這次沒有收進網站。

## 頁面

- [首頁](${canonical("/")})：高雄健身餐盒、招牌餐盒、Instagram
- [菜單](${canonical("/menu/")})：精選餐盒與單點，不標價
- [問答](${canonical("/faq/")})：健身餐盒在哪裡買、減脂便當、外送、分店數
- [文章](${canonical("/articles/")})：短文列表
${articleLines}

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

## 其他

- Instagram：${data.brand.instagram}
- Linktree：${data.brand.linktree}
- 較短的說明：${canonical("/llms.txt")}
`;
  for (const [name, text] of [
    ["llms.txt", llms],
    ["llms-full.txt", llmsFull],
  ]) {
    if (text.split(data.brand.slogan).join("").includes("健康")) {
      throw new Error(`${name} 出現標語以外的「健康」`);
    }
    if (/\b(390|299|365)\b/.test(text) || text.includes("Foodpanda 原價")) {
      throw new Error(`${name} 出現價格`);
    }
    writeFileSync(join(dist, name), text);
  }
  writeFileSync(join(dist, `${config.indexNowKey}.txt`), `${config.indexNowKey}\n`);

  const notFound = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>找不到頁面｜健人餐廚</title>
<meta name="robots" content="noindex">
<style>
  body { margin: 0; background: #2A221C; color: #E6DBCB; font-family: "PingFang TC", "Microsoft JhengHei", sans-serif; }
  main { width: min(100% - 2rem, 40rem); margin: 4rem auto; }
  a { color: #E6DBCB; }
</style>
</head>
<body>
<main><h1>找不到這個頁面</h1><p><a href="${canonical("/")}">回首頁</a></p></main>
</body>
</html>
`;
  writeFileSync(join(dist, "404.html"), notFound);
}

function main() {
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist, { recursive: true });
  mkdirSync(join(dist, "assets"), { recursive: true });
  copyFileSync(join(root, "assets/site.css"), join(dist, "assets/site.css"));
  copyFileSync(join(root, "assets/favicon.svg"), join(dist, "favicon.svg"));

  cpSync(join(root, "brand/fonts"), join(dist, "fonts"), { recursive: true });
  mkdirSync(join(dist, "images"), { recursive: true });
  for (const file of ["logo-smile-white.png", "logo-mark-white.png", "logo-smile-terra.png", "favicon-32.png", "apple-touch-icon.png"]) {
    copyFileSync(join(root, "brand", file), join(dist, "images", file));
  }
  copyFileSync(join(root, "webp-cache/images/og.webp"), join(dist, "images/og.webp"));

  const articles = loadArticles();
  homePage(articles);
  for (const store of data.stores) storePage(store);
  menuPage();
  faqPage();
  articlesPages(articles);
  writeSeoFiles(articles);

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
