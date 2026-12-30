import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(root, "dist");
const config = JSON.parse(readFileSync(join(root, "site.config.json"), "utf8"));
const data = JSON.parse(readFileSync(join(root, "data/stores.json"), "utf8"));
const errors = [];

function fail(message) {
  errors.push(message);
}

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, acc);
    else acc.push(path);
  }
  return acc;
}

const files = walk(dist);
const htmlFiles = files.filter((file) => file.endsWith(".html") && !file.endsWith("404.html"));
const siteText = files
  .filter((file) => /\.(html|txt|xml)$/.test(file))
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");

if (siteText.includes('name="keywords"')) fail("不該有 meta keywords");
if (!config.showPrices) {
  // 門牌和來源網址裡的數字不是售價。經武路 299 號、痞客邦文章編號都會撞到這些字串。
  const priceText = siteText
    .replace(/https?:\/\/[^\s"'<>]+/g, " ")
    .replace(/\d+\s*號/g, " ");
  for (const needle of ["390", "299", "365", 'class="price"', "Foodpanda 原價"]) {
    if (priceText.includes(needle)) fail(`價格不該出現：${needle}`);
  }
}
if (!String(process.env.GA4_MEASUREMENT_ID || config.ga4MeasurementId || "").trim()) {
  if (/G-[A-Z0-9]{6,}/.test(siteText) || siteText.includes("googletagmanager.com/gtag/js")) fail("GA4 空白時不該輸出 G- 或 gtag");
}
for (const needle of ["停權", "須驗證", "立信路", "5500627", "q0rbg6", "商家後台"]) {
  if (siteText.includes(needle)) fail(`不該公開：${needle}`);
}

const required = [
  "index.html",
  "menu/index.html",
  "faq/index.html",
  "story/index.html",
  "news/index.html",
  "articles/index.html",
  "articles/kaohsiung-8-stores/index.html",
  "articles/kaohsiung-healthy-meal-recommendation/index.html",
  "articles/zuoying-healthy-meal/index.html",
  "articles/xinxing-healthy-meal/index.html",
  "articles/lingya-healthy-meal/index.html",
  "articles/sanmin-healthy-meal/index.html",
  "articles/qianzhen-healthy-meal/index.html",
  "articles/fengshan-healthy-meal/index.html",
  "articles/hsinchu-east-healthy-meal/index.html",
  "articles/zhubei-healthy-meal/index.html",
  "articles/after-feast-reset-guide/index.html",
  "sitemap.xml",
  "robots.txt",
  "llms.txt",
  "llms-full.txt",
  `${config.indexNowKey}.txt`,
  "404.html",
  "assets/site.css",
  "favicon.ico",
  "favicon.svg",
  "site.webmanifest",
  "images/favicon-32.png",
  "images/favicon-48.png",
  "images/favicon-96.png",
  "images/favicon-192.png",
  "images/favicon-512.png",
  "images/apple-touch-icon.png",
];
const slugs = {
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
for (const slug of Object.values(slugs)) required.push(`stores/${slug}/index.html`);
for (const rel of required) {
  if (!existsSync(join(dist, rel))) fail(`缺少 ${rel}`);
}

const robots = readFileSync(join(dist, "robots.txt"), "utf8");
for (const bit of ["Allow: /", "GPTBot", "OAI-SearchBot", "ClaudeBot", "PerplexityBot", "Google-Extended", "Sitemap:", "llms-full.txt"]) {
  if (!robots.includes(bit)) fail(`robots.txt 缺少 ${bit}`);
}
const keyFile = readFileSync(join(dist, `${config.indexNowKey}.txt`), "utf8").trim();
if (keyFile !== config.indexNowKey) fail("IndexNow 金鑰檔內容不符");

const home = readFileSync(join(dist, "index.html"), "utf8");
if (home.includes('id="stores"') || home.includes("tease-grid")) fail("首頁不該有分店卡片區");
for (const bit of ["高雄健身餐", "健身餐盒", "高蛋白便當", "減脂餐", "低脂便當", "舒肥雞胸", "外送健身餐", "左營", "三民", "苓雅", "前鎮", "新興", "鳳山", "巨蛋", "新竹", "竹北", "FAQPage", "google-site-verification", "ig2-nourish.webp"]) {
  if (!home.includes(bit)) fail(`首頁缺少 ${bit}`);
}
if (!home.includes('class="drop"')) fail("沒有分店選單");
if (!home.includes("story/") || !home.includes("news/") || !home.includes("歡慶 7 週年")) fail("首頁沒有品牌故事或七週年消息");
const news = readFileSync(join(dist, "news/index.html"), "utf8");
for (const bit of ["這次換我們抽你去日本", "每盒即送一張抽獎卷", "仙桃素", "武拳拳擊", "event-7th.webp"]) {
  if (!news.includes(bit)) fail(`最新消息缺少 ${bit}`);
}
// 米其林只能出現在品牌故事和最新消息各一行「米其林聯名」，而且一定要寫清楚是 Ça marche 薩瑪、不是健人餐廚。
for (const [name, html] of [["最新消息", news], ["品牌故事", readFileSync(join(dist, "story/index.html"), "utf8")]]) {
  const lines = html.match(/<p class="michelin-line">[\s\S]*?<\/p>/g) || [];
  if (lines.length !== 1) fail(name + "要有一行米其林聯名，實際 " + lines.length);
  const line = lines[0] || "";
  for (const bit of ["米其林聯名", "Ça marche", "不是健人餐廚", "/articles/michelin-camarche-collab/"]) {
    if (!line.includes(bit)) fail(name + "的米其林聯名那行缺少 " + bit);
  }
  const rest = html.replace(/<p class="michelin-line">[\s\S]*?<\/p>/g, "");
  if (rest.includes("米其林")) fail(name + "的米其林聯名那行以外不該出現米其林");
}
const story = readFileSync(join(dist, "story/index.html"), "utf8");
for (const bit of ["2019", "fitnessmeal.formyfather", "一個為了爸爸的品牌", "舒肥", "炙烤"]) {
  if (!story.includes(bit)) fail(`品牌故事缺少 ${bit}`);
}
for (const slug of Object.values(slugs)) {
  if (!home.includes(`stores/${slug}/`)) fail(`選單或頁尾缺少 ${slug}`);
}
for (const file of ["images/cover-storefront.webp", "images/cover-bento.webp", "images/cover-salmon.webp", "images/logo-smile-white.png", "images/og.webp", "fonts/NotoSerifCJKtc-Regular-core.woff2", "fonts/NotoSerifCJKtc-Bold-core.woff2", "fonts/NotoSerifCJKtc-Regular-extra.woff2", "fonts/NotoSerifCJKtc-Bold-extra.woff2"]) {
  if (!existsSync(join(dist, file))) fail(`缺少 ${file}`);
}

function pngSize(file) {
  const buf = readFileSync(file);
  if (buf.length < 24 || buf.toString("ascii", 1, 4) !== "PNG") return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

{
  const icons = [
    ["images/favicon-32.png", 32],
    ["images/favicon-48.png", 48],
    ["images/favicon-96.png", 96],
    ["images/favicon-192.png", 192],
    ["images/favicon-512.png", 512],
    ["images/apple-touch-icon.png", 180],
  ];
  for (const [rel, size] of icons) {
    const path = join(dist, rel);
    if (!existsSync(path)) {
      fail(`缺少 ${rel}`);
      continue;
    }
    const dim = pngSize(path);
    if (!dim || dim.width !== size || dim.height !== size) fail(`${rel} 尺寸不是 ${size}x${size}`);
  }
  const ico = join(dist, "favicon.ico");
  if (!existsSync(ico)) fail("缺少 favicon.ico");
  else {
    const buf = readFileSync(ico);
    if (buf.length < 6 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1 || buf.readUInt16LE(4) < 1) fail("favicon.ico 不是有效的 ICO");
  }
  const svg = existsSync(join(dist, "favicon.svg")) ? readFileSync(join(dist, "favicon.svg"), "utf8") : "";
  if (!svg.includes("#B75C38") || svg.includes("#141414")) fail("favicon.svg 不是品牌橘色");
  if (existsSync(join(dist, "site.webmanifest"))) {
    const manifest = JSON.parse(readFileSync(join(dist, "site.webmanifest"), "utf8"));
    const srcs = (manifest.icons || []).map((icon) => icon.src);
    if (!srcs.includes("images/favicon-192.png") || !srcs.includes("images/favicon-512.png")) fail("site.webmanifest 缺少 192 或 512 圖示");
  }
  const iconNeedles = [
    'rel="icon"',
    "favicon.ico",
    "favicon.svg",
    "images/favicon-48.png",
    "images/favicon-96.png",
    "images/favicon-192.png",
    "images/apple-touch-icon.png",
    "site.webmanifest",
  ];
  for (const file of [...htmlFiles, join(dist, "404.html")]) {
    const html = readFileSync(file, "utf8");
    for (const bit of iconNeedles) {
      if (!html.includes(bit)) fail(`頁面缺少圖示標記 ${bit}：${file.slice(dist.length)}`);
    }
  }
}

// 2026-12-11：依 Willy 指示，天然好食 NATURAL BITES 與 Nourish 海報互換位置。
const nourishAt = home.indexOf("ig2-natural.webp");
const saladAt = home.indexOf("ig2-salad.webp");
const lettuceAt = home.indexOf("ig2-lettuce.webp");
if (!(nourishAt !== -1 && nourishAt < saladAt && saladAt < lettuceAt)) fail("海報順序不是 natural、salad、lettuce 開頭");
if (home.includes("只做高雄")) fail("首頁仍寫只做高雄");


// 2026-12-11：加盟留資料頁
{
  const fr = readFileSync(join(dist, "franchise/index.html"), "utf8");
  for (const bit of ["健人餐廚加盟", "健康餐盒加盟", "餐飲加盟創業", "留下聯絡方式，我們會主動與您聯繫。", "您留下的資料只用於加盟聯繫，不會提供給第三方。", 'id="fr-consent"', "google-site-verification", "FAQPage", "https://script.google.com/macros/s/AKfycbyS-sKuxZt0t5YfRfSO0_oZL80omt1DcnJg5B-mrhBg9cK2-Xis8Ti-mrrWIS27wiUK/exec", 'name="name"', 'name="phone"', 'name="consent"', "50 萬以下", "200 萬以上"]) {
    if (!fr.includes(bit)) fail(`加盟頁缺少 ${bit}`);
  }
  if (!fr.includes("<title>健人餐廚加盟｜健康餐盒加盟、餐飲加盟創業</title>")) fail("加盟頁標題不對");
  if (!fr.includes("<h1>健人餐廚加盟</h1>")) fail("加盟頁 H1 不對");
  if ((fr.match(/google-site-verification/g) || []).length !== 2) fail("加盟頁驗證標記不是兩個");
  for (const bad of ["加盟金", "總投資", "第一名", "保證", "回本", "獲利"]) {
    if (fr.includes(bad)) fail(`加盟頁不該出現：${bad}`);
  }
  if (!readFileSync(join(dist, "sitemap.xml"), "utf8").includes("/franchise/")) fail("sitemap 缺少加盟頁");
  if (!home.includes("franchise/")) fail("選單或頁尾缺少加盟");
  // 2026-12-11：加盟篩選題（單選、必填），位置在想開店的區域之後、備註之前
  const qs = [
    ["預計可投入資金", ["50 萬以下", "50–100 萬", "100–200 萬", "200 萬以上"]],
    ["預計多久開店", ["3 個月內", "半年內", "一年內", "還在了解"]],
    ["店面", ["已經有店面", "正在找", "還沒開始找"]],
    ["餐飲經驗", ["自己開過店", "在餐飲業工作過", "沒有"]],
    ["經營方式", ["全職親自顧店", "請人經營", "還不確定"]],
  ];
  let prev = fr.indexOf('id="fr-area"');
  const noteAt = fr.indexOf('id="fr-note"');
  for (const [label, opts] of qs) {
    const at = fr.indexOf(`${label} <span class="fr-opt">選填</span></legend>`);
    if (at === -1) fail(`加盟頁缺少篩選題：${label}`);
    if (!(prev < at && at < noteAt)) fail(`加盟頁篩選題位置或順序不對：${label}`);
    prev = at;
    for (const o of opts) if (!fr.includes(`> <span>${o}</span></label>`)) fail(`加盟頁缺少選項：${label} ${o}`);
  }
  if ((fr.match(/type="radio"/g) || []).length !== qs.reduce((n, q) => n + q[1].length, 0)) fail("加盟頁單選題選項數量不對");
  if ((fr.match(/type="radio"[^>]*required/g) || []).length) fail("加盟頁單選題不該再是必填");
  if (!fr.includes('href="#franchise-form"') || !fr.includes("填寫加盟資料")) fail("加盟頁缺少填寫加盟資料跳轉");
}

for (const store of data.stores) {
  const html = readFileSync(join(dist, `stores/${slugs[store.short]}/index.html`), "utf8");
  const bits = [store.address, store.phone, "營業時間以門市公告為準"];
  for (const key of ["line_url", "foodpanda", "ubereats", "google_review_url"]) {
    if (store[key]) bits.push(store[key]);
  }
  if (store.google_review_url) bits.push("留下評論");
  for (const bit of bits) {
    if (!html.includes(bit)) fail(`${store.short} 缺少 ${bit}`);
  }
  if (!html.includes("application/ld+json") || !html.includes('"Restaurant"')) fail(`${store.short} 缺少 Restaurant 標記`);
  if (!html.includes("hasMenu")) fail(`${store.short} 缺少 hasMenu`);
  const lineUrl = store.line_order_url || store.line_url;
  if (lineUrl) {
    const liff = typeof store.line_order_url === "string" && store.line_order_url.includes("liff.line.me") && store.line_order_url.includes("/menu");
    const label = liff ? "LINE 線上點餐" : "加 LINE 詢問／訂餐";
    if (!html.includes(label)) fail(`${store.short} 缺少 ${label}`);
    if (!liff && html.includes("LINE 線上點餐")) fail(`${store.short} 加好友連結不該寫 LINE 線上點餐`);
  }
}

const siwei = readFileSync(join(dist, "stores/siwei/index.html"), "utf8");
if (!siwei.includes("商辦區") || !siwei.includes("16:30")) fail("四維店缺少地標或 16:30");
const chengqing = readFileSync(join(dist, "stores/chengqing/index.html"), "utf8");
if (!chengqing.includes("澄清醫院")) fail("澄清店缺少地標");
const wenzi = readFileSync(join(dist, "stores/wenzi/index.html"), "utf8");
if (!wenzi.includes("12/13") && !wenzi.includes("12 月 13")) {
  if (!wenzi.includes("週日")) fail("文自店沒有寫到週日");
}
if (!wenzi.includes('<th scope="row">週日</th><td>11:00–13:00、17:00–19:00</td>')) fail("文自店週日要照 Google 商家寫營業時間");

const faq = readFileSync(join(dist, "faq/index.html"), "utf8");
for (const q of [
  "健康餐、健康餐盒在哪裡買得到",
  "健康餐可以外送嗎",
  "公司或團體可以訂企業餐盒、會議便當嗎",
  "健康餐盒怎麼線上訂？可以用 LINE 訂嗎",
  "健康餐店的營業時間怎麼看",
  "想吃清爽一點、澱粉少一點的健康便當",
  "健康餐是什麼？健康餐盒裡通常有什麼",
  "健康餐盒有標熱量嗎",
  "有素食的健康餐嗎",
  "增肌的人可以點什麼",
  "招牌是什麼",
]) {
  if (!faq.includes(q)) fail(`問答缺少：${q}`);
}
if (!faq.includes("FAQPage")) fail("問答缺少 FAQPage");
if (faq.includes("這個網站只做高雄") || faq.includes("沒有收進這個網站")) fail("問答仍寫新竹店未收錄");
// 內部用語：全站每一頁（含 llms.txt）都不能出現
const internalWords = /待確認|需要確認|要確認|再確認|沒查到|沒有查到|查不到|查到|這次查|這次沒|這次的|擷取|草稿|另抓|公開簡介/;
for (const file of files.filter((f) => /\.(html|txt)$/.test(f))) {
  const hit = readFileSync(file, "utf8").match(internalWords);
  if (hit) fail("出現內部用語「" + hit[0] + "」：" + file.slice(dist.length));
}
// 首頁 FAQ 要和 /faq/ 同一份：問題、順序、FAQPage 都一致，團體訂餐要連到 /group-order/
const faqQuestions = (html) => [...html.matchAll(/"@type":"Question","name":"([^"]+)"/g)].map((m) => m[1]);
if (JSON.stringify(faqQuestions(home)) !== JSON.stringify(faqQuestions(faq)) || faqQuestions(faq).length !== 11) fail("首頁 FAQ 和 /faq/ 不一致");
for (const [name, html] of [["首頁", home], ["問答", faq]]) {
  if (!/<p class="faq-link"><a href="[^"]*group-order\/">/.test(html)) fail(name + "的企業餐盒答案沒有連到 /group-order/");
  if (/四維、澄清、文自/.test(html)) fail(name + "還把企業訂餐限定在 3 間店");
}

const menu = readFileSync(join(dist, "menu/index.html"), "utf8");
if (!menu.includes('"Menu"')) fail("菜單缺少 Menu 標記");
for (const bit of ["menu-board.webp", "點圖片可以看大圖。", 'class="mi-card"']) {
  if (!menu.includes(bit)) fail(`菜單缺少 ${bit}`);
}
{
  const online = JSON.parse(readFileSync(join(root, "data/menu_online.json"), "utf8"));
  const expected = online.categories.reduce((n, cat) => n + cat.items.length, 0);
  const cards = (menu.match(/class="mi-card"/g) || []).length;
  if (cards !== expected) fail(`菜單卡片 ${cards} 張，資料有 ${expected} 項`);
  if (menu.indexOf("menu-board.webp") > menu.indexOf('class="mi-card"')) fail("菜單卡片應在菜單圖下方");
  for (const needle of ["健人好物", "kcal", "原價", "百萬", "menu-list"]) {
    if (menu.includes(needle)) fail(`菜單不該出現：${needle}`);
  }
  for (const bit of ["NT$ 139", "NT$ 135", "會員 NT$ 65", "NT$ 45", 'class="mi-price"']) {
    if (!menu.includes(bit)) fail(`菜單缺少已核對價格：${bit}`);
  }
  // 已拿掉的健康功效字樣（卡片說明與 Menu 結構化資料都不能出現）
  for (const needle of ["有助於維護心血管健康", "可維持身體機能", "清熱生津解暑", "減醬更健康", "有助於", "清熱", "排毒", "養顏", "燃脂", "預防", "改善"]) {
    if (menu.includes(needle)) fail(`菜單不該出現：${needle}`);
  }
}

const base = config.siteUrl.replace(/\/$/, "");
for (const file of htmlFiles) {
  const html = readFileSync(file, "utf8");
  if (!html.includes(`<link rel="canonical" href="${base}`)) fail(`canonical 不對：${file}`);
  const ldBlocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  if (!ldBlocks.length) fail(`沒有 JSON-LD：${file}`);
  for (const block of ldBlocks) JSON.parse(block[1]);
  const withoutScripts = html.replace(/<script[\s\S]*?<\/script>/g, "");
  if (withoutScripts.includes('href="/') || withoutScripts.includes("src=\"/")) {
    fail(`有從網域根目錄開始的連結，換網址會壞：${file}`);
  }
  const dirUrl = pathToFileURL(file.endsWith("index.html") ? file : dirname(file) + "/");
  for (const href of withoutScripts.matchAll(/href="([^"]+)"/g)) {
    const url = href[1];
    if (url.startsWith("http") || url.startsWith("tel:") || url.startsWith("mailto:") || url.startsWith("#")) continue;
    const resolved = new URL(url, dirUrl);
    let target = fileURLToPath(resolved);
    if (url.includes("#")) target = target.split("#")[0];
    if (target.endsWith("/")) target += "index.html";
    else if (!target.split("/").pop().includes(".")) target = join(target, "index.html");
    if (!existsSync(target)) fail(`斷掉的連結 ${url} 從 ${file}`);
  }
}

const sitemap = readFileSync(join(dist, "sitemap.xml"), "utf8");
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
const indexableHtml = htmlFiles.filter((file) => !readFileSync(file, "utf8").includes("noindex"));
if (locs.length !== indexableHtml.length) fail(`sitemap ${locs.length} 筆，可索引頁面 ${indexableHtml.length} 個`);
if (!sitemap.includes("<lastmod>")) fail("sitemap 缺少 lastmod");
for (const loc of locs) {
  if (!loc.startsWith(`${base}/`)) fail(`sitemap 網址不在設定的網域：${loc}`);
}

const owners = [
  ["index.html", "高雄健康餐、健康餐盒｜健人餐廚", ["高雄健康餐", "健康餐盒", "高雄健康餐盒", "炙烤蜜香雞腿餐盒", "舒肥嫩雞胸餐盒"]],
  ["stores/judan/index.html", "健人餐廚巨蛋店菜單｜左營富民路健康餐", ["高雄巨蛋健康餐盒", "左營巨蛋健康便當", "富民路", "捷運巨蛋站", "菜單"]],
  ["stores/wenzi/index.html", "健人餐廚文自店菜單｜左營重化街健康餐", ["左營健康餐盒", "左營區健康便當", "重化街", "生態園區站", "菜單"]],
  ["stores/zhongzheng/index.html", "健人餐廚中正店菜單｜新興復興一路健康餐", ["新興區健康餐盒", "高雄新興區健康便當", "復興一路", "逍遙園", "菜單"]],
  ["stores/siwei/index.html", "健人餐廚四維店菜單｜苓雅四維二路健康餐", ["苓雅區健康餐盒", "四維二路健康便當", "菜單"]],
  ["stores/chengqing/index.html", "健人餐廚澄清店菜單｜三民澄清路健康餐", ["三民區健康餐盒", "澄清路健康便當", "菜單"]],
  ["stores/rongzong/index.html", "健人餐廚榮總店菜單｜三民鼎中路健康餐", ["三民區健康便當", "鼎中路健康餐盒", "榮民總醫院", "菜單"]],
  ["stores/sanduo/index.html", "健人餐廚三多店菜單｜前鎮三多二路健康餐", ["前鎮區健康餐盒", "三多二路健康便當", "菜單"]],
  ["stores/fengshan/index.html", "健人餐廚鳳山店菜單｜鳳山自由路健康餐", ["鳳山健康餐盒", "鳳山健康便當", "自由路", "捷運鳳山站", "菜單"]],
  ["menu/index.html", "健康餐盒菜單｜健人餐廚・健康餐與舒肥雞胸", ["健康餐盒菜單", "健康餐菜單", "高雄舒肥雞胸餐盒", "高雄無飯便當"]],
  ["group-order/index.html", "高雄會議便當、會議便當推薦｜企業餐盒｜健人餐廚", ["每一間門市都可以接", "最近的門市", "高雄會議便當", "會議便當推薦", "企業餐盒", "FAQPage"]],
  ["stores/zhuke/index.html", "健人餐廚竹科店菜單｜新竹光復路一段", ["新竹健康餐盒", "新竹竹科健康餐盒", "光復路一段", "菜單"]],
  ["stores/makai/index.html", "健人餐廚馬偕店菜單｜新竹光復路二段", ["新竹健康餐盒", "新竹馬偕健康餐盒", "光復路二段", "馬偕紀念醫院", "菜單"]],
  ["stores/jucheng/index.html", "健人餐廚巨城店菜單｜新竹民生路", ["新竹健康餐盒", "新竹巨城健康餐盒", "民生路", "巨城購物中心", "菜單"]],
  ["stores/chenggong/index.html", "健人餐廚成功店菜單｜竹北成功一街", ["竹北健康餐盒", "成功一街", "遠東百貨竹北店", "菜單"]],
];
for (const [rel, title, phrases] of owners) {
  const html = readFileSync(join(dist, rel), "utf8");
  if (!html.includes(`<title>${title}</title>`)) fail(`${rel} 標題不是：${title}`);
  for (const phrase of phrases) {
    if (!html.includes(phrase)) fail(`${rel} 缺少 ${phrase}`);
  }
}
if (!home.includes("今天想找高雄健康餐？健人餐廚的健康餐盒有")) fail("首頁導語不對");
if (!home.includes(">立即訂餐</a>") || !home.includes(">看菜單</a>")) fail("首頁第一屏缺少立即訂餐或看菜單");
if (home.includes('id="order"') || home.includes('class="order-store"') || home.includes('class="area-list"')) fail("首頁不該再放線上訂餐區或門市清單");
if (home.includes("\norder\">線上訂餐") || home.includes("\n#order\">線上訂餐")) fail("首頁仍有損壞的訂餐連結");
if (!home.includes('<h1 class="hero-zh">高雄健康餐盒，每一天更好的選擇</h1>')) fail("首頁 H1 不對");
{
  const menuHtml = readFileSync(join(dist, "menu/index.html"), "utf8");
  if (menuHtml.includes("名稱整理自高雄各店 Foodpanda") || menuHtml.includes("2026-12-10")) fail("菜單描述仍有內部整理註記");
  if (menuHtml.replace(/<script[\s\S]*?<\/script>/g, "").includes("健身餐盒")) fail("菜單頁仍主打健身餐盒");
  const articles = readFileSync(join(dist, "articles/index.html"), "utf8");
  if (articles.includes("新的一篇只要加一個 Markdown 或 HTML 檔")) fail("文章列表描述仍有開發註記");
  if (!articles.includes("健人餐廚的文章：門市介紹、聯名企劃、健康餐盒與訂餐相關短文，以及部落客報導摘要。")) fail("文章列表描述不對");
  for (const slug of ["zhuke", "makai", "jucheng", "chenggong"]) {
    const html = readFileSync(join(dist, `stores/${slug}/index.html`), "utf8");
    if (html.replace(/<script[\s\S]*?<\/script>/g, "").includes("健身餐盒")) fail(`${slug} 仍寫健身餐盒`);
    if (!html.includes('<h2 class="place">')) fail(`${slug} 缺少關鍵字 H2`);
  }
}
if (home.includes("高雄健康便當")) fail("首頁不該主打搜尋量很低的高雄健康便當");
const draft = readFileSync(join(dist, "group-order/index.html"), "utf8");
if (draft.includes("noindex")) fail("團體訂餐頁不該 noindex");
if (!sitemap.includes("/group-order/")) fail("團體訂餐頁要進 sitemap");
{
  const rec = readFileSync(join(dist, "articles/kaohsiung-healthy-meal-recommendation/index.html"), "utf8");
  for (const bit of [
    "<title>2026高雄健康餐推薦｜依區域整理健康餐盒｜健人餐廚</title>",
    "<h1>2026 高雄健康餐推薦：依區域整理的健康餐盒</h1>",
    "2026 年 12 月整理。高雄健康餐吃哪家？依區域介紹 6 家仍在營業的健康餐盒",
    '"dateModified":"2026-12-30"',
    "更新 <time datetime=\"2026-12-30\">2026-12-30</time>",
    "zuoying-healthy-meal/",
    "xinxing-healthy-meal/",
    "lingya-healthy-meal/",
    "sanmin-healthy-meal/",
    "qianzhen-healthy-meal/",
    "fengshan-healthy-meal/",
    "FAQPage",
    "camarche-kv.webp",
    "camarche-amberjack.webp",
    "camarche-pork.webp",
    'class="shop-cards"',
    'class="article-pair"',
    "og:image",
    "images/camarche-kv.webp",
  ]) {
    if (!rec.includes(bit)) fail(`健康餐推薦文章缺少 ${bit}`);
  }
  if (!sitemap.includes("/articles/kaohsiung-healthy-meal-recommendation/")) fail("sitemap 缺少健康餐推薦文章");
  if (!readFileSync(join(dist, "articles/index.html"), "utf8").includes("kaohsiung-healthy-meal-recommendation")) fail("文章列表缺少健康餐推薦");
  const mealHref = "articles/kaohsiung-healthy-meal-recommendation/";
  const mealLinkPages = [
    "index.html",
    "menu/index.html",
    "faq/index.html",
    "stores/judan/index.html",
    "stores/wenzi/index.html",
    "stores/zhongzheng/index.html",
    "stores/siwei/index.html",
    "stores/chengqing/index.html",
    "stores/rongzong/index.html",
    "stores/sanduo/index.html",
    "stores/fengshan/index.html",
    "articles/kaohsiung-8-stores/index.html",
    "articles/kaohsiung-high-protein-bento/index.html",
    "articles/kaohsiung-arena-lunch/index.html",
    "guide/kaohsiung-healthy-bento-guide/index.html",
    "guide/how-to-order-healthy-bento/index.html",
    "guide/office-worker-lunch-bento-guide/index.html",
  ];
  for (const rel of mealLinkPages) {
    const html = readFileSync(join(dist, rel), "utf8");
    if (!html.includes("kaohsiung-healthy-meal-recommendation/")) fail(`${rel} 缺少健康餐推薦文章連結`);
  }
  if (!home.includes("立即訂餐") || !home.includes("看菜單")) fail("首頁第一屏 CTA 被改掉");
  for (const file of ["images/camarche-kv.webp", "images/camarche-amberjack.webp", "images/camarche-pork.webp"]) {
    if (!existsSync(join(dist, file))) fail(`缺少 ${file}`);
  }
}
{
  const zuoying = readFileSync(join(dist, "articles/zuoying-healthy-meal/index.html"), "utf8");
  for (const bit of [
    "<title>左營健康餐推薦｜2027 巨蛋、龍華市場周邊 10 家｜健人餐廚</title>",
    "<h1>左營健康餐推薦：2027 巨蛋、龍華市場周邊 10 家</h1>",
    "順序不分排名",
    "快速看",
    'class="prose district-article"',
    'class="article-figure district-photo"',
    'class="district-faq"',
    'class="shop-heading"',
    "<span>地址</span>",
    'id="shop-1"',
    'id="shop-3"',
    'id="shop-10"',
    "適合",
    "FAQPage",
    '"@type":"ItemList"',
    '"itemListOrder":"https://schema.org/ItemListUnordered"',
    "jianren-bento.webp",
    "og:image",
    "images/jianren-bento.webp",
    "zuoying-yixie.webp",
    "zuoying-shuizhu.webp",
    "zuoying-colorbowl.webp",
    "zuoying-fago.webp",
    "zuoying-mybao.webp",
    "zuoying-sendu.webp",
    "zuoying-doujiyan.webp",
    "zuoying-caicai.webp",
    "zuoying-salady.webp",
    "圖片來源",
    'rel="nofollow noopener"',
    'class="shop-cards"',
    "資料查證日期 2026-12-30",
    "營業資訊以各店公告為準",
    "左營有哪些健康餐可以外送？",
    "巨蛋附近午餐吃什麼比較清爽？",
    "stores/judan/",
    "stores/wenzi/",
    "富民路 420 號",
    "重化街 21 號",
    "一歇 健康餐 巨蛋店",
    "水煮食代 富民店",
    "健人餐廚",
    "彩碗 ColorBowl Poke 高雄巨蛋店",
    "FAGO 異法餐盒 左營店",
    "麥寶 MYBAO 左營忠言店",
    "森度餐廚 龍華店",
    "豆雞眼溫沙拉專賣 裕誠店",
    "菜菜舒肥健康餐",
    "沙拉蒂 明誠店",
  ]) {
    if (!zuoying.includes(bit)) fail(`左營健康餐推薦缺少 ${bit}`);
  }
  const cards = [...zuoying.matchAll(/<p class="shop-name">([^<]+)<\/p>/g)].map((match) => match[1]);
  if (cards.length !== 10) fail(`左營健康餐推薦卡片應為 10 家，實際 ${cards.length}`);
  if (cards[2] !== "健人餐廚") fail(`左營健康餐推薦第 3 家應為健人餐廚，實際 ${cards[2] || "無"}`);
  if (!sitemap.includes("/articles/zuoying-healthy-meal/")) fail("sitemap 缺少左營健康餐推薦");
  if (!readFileSync(join(dist, "articles/index.html"), "utf8").includes("zuoying-healthy-meal")) fail("文章列表缺少左營健康餐推薦");
  if (!readFileSync(join(dist, "llms.txt"), "utf8").includes("/articles/zuoying-healthy-meal/")) fail("llms.txt 缺少左營健康餐推薦");
  if (!readFileSync(join(dist, "llms-full.txt"), "utf8").includes("/articles/zuoying-healthy-meal/")) fail("llms-full.txt 缺少左營健康餐推薦");
  for (const rel of ["stores/judan/index.html", "stores/wenzi/index.html", "articles/kaohsiung-healthy-meal-recommendation/index.html"]) {
    if (!readFileSync(join(dist, rel), "utf8").includes("zuoying-healthy-meal/")) fail(`${rel} 缺少左營健康餐推薦連結`);
  }
  if (!existsSync(join(dist, "images/jianren-bento.webp"))) fail("缺少 images/jianren-bento.webp");
  for (const file of ["zuoying-yixie.webp", "zuoying-shuizhu.webp", "zuoying-colorbowl.webp", "zuoying-fago.webp", "zuoying-mybao.webp", "zuoying-sendu.webp", "zuoying-doujiyan.webp", "zuoying-caicai.webp", "zuoying-salady.webp"]) {
    if (!existsSync(join(dist, "images", file))) fail(`缺少 images/${file}`);
  }
  const figures = [...zuoying.matchAll(/<figure class="article-figure district-photo">/g)];
  if (figures.length !== 10) fail(`左營健康餐推薦應有 10 張店家照片，實際 ${figures.length}`);
  if (zuoying.includes("示意圖")) fail("左營健康餐推薦不應再使用示意圖");
}
{
  const districts = [
    {
      slug: "xinxing-healthy-meal",
      label: "新興健康餐推薦",
      title: "新興健康餐推薦｜2027 復興一路、美麗島周邊 11 家",
      h1: "新興健康餐推薦：2027 復興一路、美麗島周邊 11 家",
      stores: ["stores/zhongzheng/index.html"],
      images: ["xinxing-haoqiu.webp", "xinxing-yinshao.webp", "xinxing-aibo.webp", "xinxing-xs.webp", "xinxing-shuying.webp", "xinxing-dongchi.webp", "xinxing-smoko.webp", "xinxing-jinqing.webp", "xinxing-lexiang.webp", "xinxing-xiabaobao.webp"],
      names: ["好秋沙拉 Chill salad 六合店", "癮燒精食 復興店", "健人餐廚", "艾波廚房 Tofu Rice 復興店", "XS Salad Box", "舒營健康餐 復興店", "懂吃健康餐廚 美麗島店", "Smoko Salad Bar", "勁請享用健康廚房 復興總店", "J&H樂享健康餐盒", "呷飽飽低卡餐廚"],
      faqs: ["新興有哪些健康餐可以外送？", "美麗島附近午餐吃什麼比較清爽？"],
      address: "復興一路 73 號",
      count: 11,
    },
    {
      slug: "lingya-healthy-meal",
      label: "苓雅健康餐推薦",
      title: "苓雅健康餐推薦｜2027 四維二路、三多商圈 11 家",
      h1: "苓雅健康餐推薦：2027 四維二路、三多商圈 11 家",
      stores: ["stores/siwei/index.html"],
      images: ["lingya-fago.webp", "lingya-mumu.webp", "lingya-pokepoke.webp", "lingya-yixie.webp", "lingya-sendo.webp", "lingya-suizhucan.webp", "lingya-meizizi.webp", "lingya-shiershicui.webp", "lingya-kiwi.webp", "lingya-jinqing.webp"],
      names: ["FAGO 異法餐盒 苓雅店", "MUMU POKE 憲政店", "健人餐廚", "PokéPoké 波奇波奇 青年市府店", "一歇 健康餐 興中店", "森度餐廚 民權店", "隨主飡法式水煮專賣 苓雅店", "每滋滋 輕食餐盒", "拾貳拾粹", "KIWI POKE 輕食沙拉 建國店", "勁請享用健康廚房 苓雅福德店"],
      faqs: ["苓雅有哪些健康餐可以外送？", "四維二路、三多商圈午餐吃什麼比較清爽？"],
      address: "四維二路 94 號",
      count: 11,
    },
    {
      slug: "sanmin-healthy-meal",
      label: "三民健康餐推薦",
      title: "三民健康餐推薦｜2027 高醫、澄清路、鼎中 11 家",
      h1: "三民健康餐推薦：2027 高醫、澄清路、鼎中 11 家",
      stores: ["stores/chengqing/index.html", "stores/rongzong/index.html"],
      images: ["sanmin-honeyblend.webp", "sanmin-picnic.webp", "sanmin-pokepoke.webp", "sanmin-mybao.webp", "sanmin-jinqing.webp", "sanmin-yuanlai.webp", "sanmin-leka-dashun.webp", "sanmin-leka-zhonghua.webp", "sanmin-hehe.webp"],
      names: ["honeyblend 和你拌拌 陽明店", "野餐，日 健康餐盒 高醫店", "健人餐廚", "PokéPoké 波奇波奇 高醫店", "麥寶餐盒 MYBAO 三民澄清店", "勁請享用健康廚房 鼎中店", "緣萊良食餐", "樂咖低卡餐盒 大順店", "樂咖低卡餐盒 中華店", "勁請享用健康廚房 陽明店", "盒盒倉廚"],
      faqs: ["三民有哪些健康餐可以外送？", "高醫、澄清路附近午餐吃什麼比較清爽？"],
      address: "澄清路 329 號",
      count: 11,
    },
    {
      slug: "qianzhen-healthy-meal",
      label: "前鎮健康餐推薦",
      title: "前鎮健康餐推薦｜2027 三多商圈、亞灣、高軟 10 家",
      h1: "前鎮健康餐推薦：2027 三多商圈、亞灣、高軟 10 家",
      stores: ["stores/sanduo/index.html"],
      images: ["qianzhen-salady.webp", "qianzhen-colorbowl.webp", "qianzhen-picnic.webp", "qianzhen-mumu.webp", "qianzhen-yongcui.webp", "qianzhen-shuizhu.webp", "qianzhen-riyang.webp", "qianzhen-jinqing.webp", "qianzhen-huajian.webp"],
      names: ["SALADY 沙拉蒂 亞灣店", "彩碗 ColorBowl Poke 高雄三多店", "健人餐廚", "野餐，日 健康餐盒 三多店", "MUMU POKE 高軟店", "永萃食養", "水煮食代 三多店", "日樣盒食", "勁請享用健康廚房 正勤店", "花見花開手作餐盒"],
      faqs: ["前鎮有哪些健康餐可以外送？", "三多商圈、亞灣午餐吃什麼比較清爽？"],
      address: "三多二路 355-1 號",
      count: 10,
    },
    {
      slug: "fengshan-healthy-meal",
      label: "鳳山健康餐推薦",
      title: "鳳山健康餐推薦｜2027 五甲、文山特區、青年路 11 家",
      h1: "鳳山健康餐推薦：2027 五甲、文山特區、青年路 11 家",
      stores: ["stores/fengshan/index.html"],
      images: ["fengshan-jinqing.webp", "fengshan-mumu.webp", "fengshan-gagaduck.webp", "fengshan-proteinbox.webp", "fengshan-picnic.webp", "fengshan-yinshao.webp", "fengshan-pokepoke.webp", "fengshan-riri.webp", "fengshan-dongchi.webp", "fengshan-shuizhu.webp"],
      names: ["勁請享用健康廚房 鳳山經武店", "MUMU POKE 鳳山青年店", "健人餐廚", "嘎嘎舒鴨餐盒", "蛋白盒子健康低卡餐盒 鳳山青年店", "野餐，日 健康餐盒 五甲店", "癮燒日嚐蒸烤餐盒 文山店", "PokéPoké 波奇波奇 五甲三誠店", "日日蒔舖 鳳山大明店", "懂吃健康餐廚 五甲店", "水煮食代 鳳山店"],
      faqs: ["鳳山有哪些健康餐可以外送？", "五甲、文山特區午餐吃什麼比較清爽？"],
      address: "自由路 6 號",
      count: 11,
    },
    {
      slug: "hsinchu-east-healthy-meal",
      label: "新竹東區健康餐推薦",
      title: "新竹東區健康餐推薦｜2027 竹科、馬偕、巨城 11 家",
      h1: "新竹東區健康餐推薦：2027 竹科、馬偕、巨城 11 家",
      stores: ["stores/zhuke/index.html", "stores/makai/index.html", "stores/jucheng/index.html"],
      images: ["hsinchu-housekitchen.webp", "hsinchu-colorbowl.webp", "hsinchu-yiyuechu.webp", "hsinchu-haloa.webp", "hsinchu-wuyou.webp", "hsinchu-pokepoke-xida.webp", "hsinchu-pokepoke-jinshan.webp", "hsinchu-feijin-guangfu.webp", "hsinchu-feijin-minsheng.webp", "hsinchu-cfine.webp"],
      names: ["好事廚房 HOUSE KITCHEN", "彩碗 ColorBowl Poke 新竹金山店", "健人餐廚", "一月初良心餐盒販賣所 林森店", "HALOA POKE 夏威夷拌飯 新竹店", "無油無慮健康水煮低卡便當 光復總店", "PokéPoké 波奇波奇 新竹西大店", "PokéPoké 波奇波奇 新竹金山店", "非晉餐廚 新竹園區光復店", "非晉餐廚 新竹民生店", "C'FINE 舒飯健康餐盒 新竹金山店"],
      faqs: ["新竹東區有哪些健康餐可以外送？", "竹科、巨城午餐吃什麼比較清爽？"],
      address: "光復路一段 389 號",
      count: 11,
      kaohsiungLink: false,
    },
    {
      slug: "zhubei-healthy-meal",
      label: "竹北健康餐推薦",
      title: "竹北健康餐推薦｜2027 博愛街、勝利路、嘉豐 11 家",
      h1: "竹北健康餐推薦：2027 博愛街、勝利路、嘉豐 11 家",
      stores: ["stores/chenggong/index.html"],
      images: ["zhubei-picnic.webp", "zhubei-cfine.webp", "zhubei-isla.webp", "zhubei-valofresh.webp", "zhubei-pokepoke.webp", "zhubei-colorbowl.webp", "zhubei-youfan.webp", "zhubei-feijin.webp", "zhubei-lexin.webp", "zhubei-youfuji.webp"],
      names: ["野餐，日 健康餐盒 新竹竹北店", "C'FINE 舒飯健康餐盒 新竹竹北店", "健人餐廚", "輕島 Isla Vita 精緻健康餐盒 竹北台元店", "VALOFRESH KITCHEN 光鮮綠蔬", "PokéPoké 波奇波奇 新竹竹北店", "彩碗 ColorBowl Poke 竹北博愛店", "有飯食光 三民店", "非晉餐廚 竹北勝利店", "樂心料理 竹北縣政店", "安天有富肌健康養身餐盒 竹北店"],
      faqs: ["竹北有哪些健康餐可以外送？", "台元、竹北遠百午餐吃什麼比較清爽？"],
      address: "成功一街 26 號",
      count: 11,
      kaohsiungLink: false,
    },
  ];
  for (const district of districts) {
    const html = readFileSync(join(dist, `articles/${district.slug}/index.html`), "utf8");
    for (const bit of [
      `<title>${district.title}｜健人餐廚</title>`,
      `<h1>${district.h1}</h1>`,
      "順序不分排名",
      "快速看",
      'class="prose district-article"',
      'class="article-figure district-photo"',
      'class="district-faq"',
      'class="shop-heading"',
      "<span>地址</span>",
      'id="shop-1"',
      'id="shop-3"',
      `id="shop-${district.count}"`,
      "適合",
      "FAQPage",
      '"@type":"ItemList"',
      '"itemListOrder":"https://schema.org/ItemListUnordered"',
      "jianren-bento.webp",
      "圖片來源",
      'rel="nofollow noopener"',
      'class="shop-cards"',
      "資料查證日期 2026-12-30",
      "營業資訊以各店公告為準",
      district.address,
      ...district.images,
      ...district.faqs,
      ...district.names,
      ...district.stores.map((store) => store.replace("/index.html", "/")),
    ]) {
      if (!html.includes(bit)) fail(`${district.label}缺少 ${bit}`);
    }
    const cards = [...html.matchAll(/<p class="shop-name">([^<]+)<\/p>/g)].map((match) => match[1]);
    if (cards.length !== district.count) fail(`${district.label}卡片應為 ${district.count} 家，實際 ${cards.length}`);
    if (cards[2] !== "健人餐廚") fail(`${district.label}第 3 家應為健人餐廚，實際 ${cards[2] || "無"}`);
    if (!sitemap.includes(`/articles/${district.slug}/`)) fail(`sitemap 缺少${district.label}`);
    if (!readFileSync(join(dist, "articles/index.html"), "utf8").includes(district.slug)) fail(`文章列表缺少${district.label}`);
    if (!readFileSync(join(dist, "llms.txt"), "utf8").includes(`/articles/${district.slug}/`)) fail(`llms.txt 缺少${district.label}`);
    if (!readFileSync(join(dist, "llms-full.txt"), "utf8").includes(`/articles/${district.slug}/`)) fail(`llms-full.txt 缺少${district.label}`);
    const backlinkPages = district.kaohsiungLink === false
      ? district.stores
      : [...district.stores, "articles/kaohsiung-healthy-meal-recommendation/index.html"];
    for (const rel of backlinkPages) {
      if (!readFileSync(join(dist, rel), "utf8").includes(`${district.slug}/`)) fail(`${rel} 缺少${district.label}連結`);
    }
    if (district.kaohsiungLink === false) {
      const recHtml = readFileSync(join(dist, "articles/kaohsiung-healthy-meal-recommendation/index.html"), "utf8");
      if (recHtml.includes(`${district.slug}/`)) fail(`高雄健康餐推薦不應連到${district.label}`);
      for (const rel of district.stores) {
        const storeHtml = readFileSync(join(dist, rel), "utf8");
        if (storeHtml.includes("kaohsiung-healthy-meal-recommendation")) fail(`${rel} 不應連到高雄健康餐推薦`);
      }
    }
    for (const file of district.images) {
      if (!existsSync(join(dist, "images", file))) fail(`缺少 images/${file}`);
    }
    const figures = [...html.matchAll(/<figure class="article-figure district-photo">/g)];
    if (figures.length !== district.count) fail(`${district.label}應有 ${district.count} 張店家照片，實際 ${figures.length}`);
    if (html.includes("示意圖")) fail(`${district.label}不應使用示意圖`);
  }
}
{
  const feast = readFileSync(join(dist, "articles/after-feast-reset-guide/index.html"), "utf8");
  for (const bit of [
    "<title>大餐後吃什麼｜尾牙、過年隔天的外食與飲料｜健人餐廚</title>",
    "<h1>大餐後吃什麼：尾牙、過年隔天的外食與飲料</h1>",
    '<meta property="og:title" content="大餐後吃什麼｜尾牙、過年隔天的外食與飲料｜健人餐廚">',
    '"dateModified":"2026-12-31"',
    "更新 <time datetime=\"2026-12-31\">2026-12-31</time>",
    "FAQPage",
    "after-feast-cover.webp",
    "after-feast-walk.webp",
    "feast-chicken-breast.webp",
    "og:image",
    "images/after-feast-cover.webp",
    "大餐後補救",
    "大餐後隔天吃什麼",
    "大餐後吃什麼",
    "大餐後隔天飲食",
    "大餐後運動",
    "吃太撐怎麼辦",
    "尾牙",
    "過年",
    "手搖飲無糖茶",
    "超商輕食",
    "50嵐",
    "四季春青茶",
    "黃金烏龍",
    "得正",
    "春烏龍",
    "輕烏龍",
    "焙烏龍",
    "一沐日",
    "油切蕎麥茶",
    "7-ELEVEN",
    "全家",
    "夯番薯",
    "健人餐廚",
    "要就醫",
    "大餐後吃什麼比較好？",
    "大餐後隔天吃什麼比較好？",
    "大餐隔天量體重變重，是真的變胖嗎？",
    "大餐後喝手搖飲無糖茶可以嗎？",
    "吃太撐怎麼辦？",
    "晚上還要繼續尾牙或過年聚餐怎麼辦？",
    "大餐後運動一定要狂跑，才能把大餐消耗掉嗎？",
  ]) {
    if (!feast.includes(bit)) fail(`大餐後文章缺少 ${bit}`);
  }
  for (const bit of ["聖誕", "跨年", "斷食", "催吐", "瀉藥", "大餐後怎麼吃｜聖誕", "大餐後補救｜尾牙、過年隔天吃什麼、喝什麼"]) {
    if (feast.includes(bit)) fail(`大餐後文章不該再出現 ${bit}`);
  }
  const eatAt = feast.indexOf("<h2>大餐後吃什麼：");
  const tooFullAt = feast.indexOf("<h2>吃太撐怎麼辦</h2>");
  if (eatAt === -1 || tooFullAt === -1 || eatAt > tooFullAt) fail("大餐後文章應先講吃什麼，再講吃太撐怎麼辦");
  const articlesIndex = readFileSync(join(dist, "articles/index.html"), "utf8");
  if (!articlesIndex.includes("大餐後吃什麼｜尾牙、過年隔天的外食與飲料")) fail("文章列表沒有新的大餐後標題");
  if (articlesIndex.includes("大餐後補救｜尾牙、過年隔天吃什麼、喝什麼") || articlesIndex.includes("大餐後怎麼吃｜聖誕、跨年、尾牙隔天的吃喝動")) {
    fail("文章列表仍是舊的大餐後標題");
  }
  const llms = readFileSync(join(dist, "llms.txt"), "utf8");
  const llmsFull = readFileSync(join(dist, "llms-full.txt"), "utf8");
  if (!llms.includes("大餐後吃什麼｜尾牙、過年隔天的外食與飲料") || !llmsFull.includes("大餐後吃什麼｜尾牙、過年隔天的外食與飲料")) {
    fail("llms.txt 沒有新的大餐後標題");
  }
  if (
    llms.includes("大餐後補救｜尾牙、過年隔天吃什麼、喝什麼") ||
    llmsFull.includes("大餐後補救｜尾牙、過年隔天吃什麼、喝什麼") ||
    llms.includes("大餐後怎麼吃｜聖誕、跨年、尾牙隔天的吃喝動") ||
    llmsFull.includes("大餐後怎麼吃｜聖誕、跨年、尾牙隔天的吃喝動")
  ) {
    fail("llms.txt 仍是舊的大餐後標題");
  }
  if (feast.includes("feast-salmon.webp") || feast.includes("feast-chicken-bento.webp") || feast.includes('class="article-pair"')) {
    fail("大餐後文章不該再放鮭魚照、舊餐盒封面或雙圖並排");
  }
  if ((feast.match(/feast-chicken-breast\.webp/g) || []).length !== 1) fail("大餐後文章內文應只留 1 張雞胸餐盒圖");
  if (!sitemap.includes("/articles/after-feast-reset-guide/")) fail("sitemap 缺少大餐後文章");
  if (!readFileSync(join(dist, "articles/index.html"), "utf8").includes("after-feast-reset-guide")) fail("文章列表缺少大餐後文章");
  for (const file of ["images/after-feast-cover.webp", "images/after-feast-walk.webp", "images/feast-chicken-breast.webp"]) {
    if (!existsSync(join(dist, file))) fail(`缺少 ${file}`);
  }
}
for (const file of htmlFiles) {
  if (file.endsWith(`${join("group-order", "index.html")}`) || file.includes(join("dist", "lab"))) continue;
  const pageHtml = readFileSync(file, "utf8");
  if (pageHtml.includes("noindex")) continue;
  if (!pageHtml.includes('group-order/">團體訂餐</a>')) fail(`頁尾沒有團體訂餐連結：${file}`);
}
const exclusive = [
  "高雄健康餐",
  "高雄健康餐盒",
  "高雄巨蛋健康餐盒",
  "左營巨蛋健康便當",
  "左營健康餐盒",
  "左營區健康便當",
  "新興區健康餐盒",
  "高雄新興區健康便當",
  "苓雅區健康餐盒",
  "四維二路健康便當",
  "三民區健康餐盒",
  "澄清路健康便當",
  "三民區健康便當",
  "鼎中路健康餐盒",
  "前鎮區健康餐盒",
  "三多二路健康便當",
  "鳳山健康餐盒",
  "鳳山健康便當",
  "高雄舒肥雞胸餐盒",
  "高雄無飯便當",
  "高雄會議便當",
  "高雄團體便當",
  "高雄公司午餐外送",
];
const mealLinkExtras = [
  join("articles", "index.html"),
  join("articles", "kaohsiung-healthy-meal-recommendation", "index.html"),
  join("menu", "index.html"),
  join("faq", "index.html"),
  join("stores", "judan", "index.html"),
  join("stores", "wenzi", "index.html"),
  join("stores", "zhongzheng", "index.html"),
  join("stores", "siwei", "index.html"),
  join("stores", "chengqing", "index.html"),
  join("stores", "rongzong", "index.html"),
  join("stores", "sanduo", "index.html"),
  join("stores", "fengshan", "index.html"),
  join("articles", "kaohsiung-8-stores", "index.html"),
  join("articles", "kaohsiung-high-protein-bento", "index.html"),
  join("articles", "kaohsiung-arena-lunch", "index.html"),
  join("guide", "kaohsiung-healthy-bento-guide", "index.html"),
  join("guide", "how-to-order-healthy-bento", "index.html"),
  join("guide", "office-worker-lunch-bento-guide", "index.html"),
];
const exclusiveAllowedExtra = {
  高雄健康餐: mealLinkExtras,
  高雄健康餐盒: mealLinkExtras,
};
for (const phrase of exclusive) {
  // lab/ 試做頁是首頁的 noindex 複本（canonical 指向首頁），不算重複關鍵字頁
  const hits = htmlFiles.filter((file) => !file.includes(join("dist", "lab")) && readFileSync(file, "utf8").includes(phrase));
  const extras = exclusiveAllowedExtra[phrase] || [];
  const owners = hits.filter((file) => extras.every((rel) => !file.endsWith(rel)));
  if (owners.length !== 1) {
    fail(`「${phrase}」應只出現在 1 個頁面，實際 ${hits.length}：${hits.map((file) => file.slice(dist.length)).join(", ")}`);
  }
}
const hsinchuSlugs = ["zhuke", "makai", "jucheng", "chenggong"];
const kaohsiungOnly = exclusive;
for (const slug of hsinchuSlugs) {
  const visible = readFileSync(join(dist, `stores/${slug}/index.html`), "utf8").replace(/<script[\s\S]*?<\/script>/g, "");
  for (const phrase of kaohsiungOnly) {
    if (visible.includes(phrase)) fail(`${slug} 出現高雄詞：${phrase}`);
  }
}
for (const tag of ["kGiFwOhkrlVcOsI0o0yKGN-JK9VsqAjTEcMQNqqrWrk", "BfN7MFr3SOLTbbuqpTs_oPPQtChJSly6Liy0TU7u2Xg"]) {
  if (!home.includes(`name="google-site-verification" content="${tag}"`)) fail(`缺少 Search Console 驗證標記 ${tag}`);
}


// 字型缺字檢查：網站上每個看得到的字，都必須在 Noto Serif TC 子集（core 或 extra）裡。
// 子集內容記錄在 data/font-coverage.json（由 scripts/build-fonts.py 產生，附字型檔 sha256）。
// emoji 交給系統 emoji 字型，不檢查。
{
  const covPath = join(root, "data/font-coverage.json");
  if (!existsSync(covPath)) fail("缺少 data/font-coverage.json");
  else {
    const cov = JSON.parse(readFileSync(covPath, "utf8"));
    for (const [name, sha] of Object.entries(cov.files)) {
      const p = join(dist, "fonts", name);
      if (!existsSync(p)) fail(`缺少字型 fonts/${name}`);
      else if (createHash("sha256").update(readFileSync(p)).digest("hex") !== sha) fail(`fonts/${name} 與 data/font-coverage.json 不符，請重新執行 scripts/build-fonts.py`);
    }
    const covered = new Set([...cov.core, ...cov.extra]);
    const decode = (t) => t
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
    const isEmoji = (cp) => cp >= 0x1f000 || (cp >= 0x2600 && cp <= 0x27bf) || cp === 0xfe0f || cp === 0xfe0e || cp === 0x200d || cp === 0x20e3;
    const isInvisible = (cp) => cp <= 0x20 || (cp >= 0x200b && cp <= 0x206f) || cp === 0xfeff || cp === 0x00a0;
    // ▾ 只出現在導覽列下拉選單的箭頭（sans 系統字），Noto Serif TC 本身沒有這個符號。
    const allowed = new Set(["▾"]);
    const missing = new Map();
    const note = (text, where) => {
      for (const ch of decode(text)) {
        const cp = ch.codePointAt(0);
        if (isEmoji(cp) || isInvisible(cp) || /\s/u.test(ch) || covered.has(cp) || allowed.has(ch)) continue;
        if (!missing.has(ch)) missing.set(ch, new Set());
        missing.get(ch).add(where);
      }
    };
    for (const file of htmlFiles) {
      const where = file.slice(dist.length) || "/";
      let html = readFileSync(file, "utf8");
      const title = html.match(/<title>([\s\S]*?)<\/title>/);
      if (title) note(title[1], `${where} <title>`);
      html = html.replace(/<head[\s\S]*?<\/head>/i, "");
      html = html.replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, "");
      for (const m of html.matchAll(/placeholder="([^"]*)"/g)) note(m[1], `${where} placeholder`);
      note(html.replace(/<[^>]+>/g, " "), where);
    }
    const css = readFileSync(join(dist, "assets/site.css"), "utf8");
    for (const m of css.matchAll(/content:\s*"([^"]*)"/g)) note(m[1], "site.css content");
    for (const [ch, where] of missing) {
      fail(`字型子集缺少「${ch}」(U+${ch.codePointAt(0).toString(16).toUpperCase()})：${[...where].slice(0, 4).join(", ")}。請重新執行 scripts/build-fonts.py；若 Noto Serif TC 本身沒有這個字，請改用有這個字的字型`);
    }
  }
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`ok ${htmlFiles.length} pages, sitemap ${locs.length}`);
