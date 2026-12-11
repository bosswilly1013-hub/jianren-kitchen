import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const config = JSON.parse(readFileSync(join(root, "site.config.json"), "utf8"));
const sitemapPath = process.argv[2] || join(root, "dist/sitemap.xml");
const sitemap = readFileSync(sitemapPath, "utf8");
const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
const site = config.siteUrl.replace(/\/$/, "");
const host = new URL(site).host;
const key = config.indexNowKey;
const keyLocation = `${site}/${key}.txt`;

if (!urlList.length) {
  console.error("sitemap 沒有網址");
  process.exit(1);
}

const payload = { host, key, keyLocation, urlList };

if (process.env.INDEXNOW_DRY_RUN === "1") {
  console.log(JSON.stringify(payload, null, 2));
  process.exit(0);
}

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function ping() {
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    let keyResponse;
    try {
      keyResponse = await fetch(keyLocation);
    } catch (error) {
      // e.g. custom domain DNS not resolving yet; retry instead of crashing the deploy job.
      console.warn(`key file 連不上（${error.cause?.code || error.message}），第 ${attempt} 次`);
      await sleep(20000);
      continue;
    }
    const keyBody = (await keyResponse.text()).trim();
    if (!keyResponse.ok || keyBody !== key) {
      console.warn(`key file 還沒準備好（${keyResponse.status}），第 ${attempt} 次`);
      await sleep(20000);
      continue;
    }
    const response = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify(payload),
    });
    const text = await response.text();
    if (response.ok || response.status === 202) {
      console.log(`IndexNow ${response.status} ${urlList.length} urls`);
      return;
    }
    console.warn(`IndexNow ${response.status} 第 ${attempt} 次：${text.slice(0, 300)}`);
    await sleep(20000);
  }
  process.exit(1);
}

await ping();
