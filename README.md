# 健人餐廚

高雄 8 間店的靜態官網。頁面由 `data/stores.json` 產生，不手改 HTML。

```bash
node build.mjs
node scripts/check.mjs
```

預覽：`python3 -m http.server -d dist 8000`，打開 <http://127.0.0.1:8000/>。

正式網址寫在 `site.config.json` 的 `siteUrl`。頁內連結是相對路徑，換自訂網域時只要改這個網址再重新建置。GitHub 專案站維持：

`https://bosswilly1013-hub.github.io/jianren-kitchen`

## 換照片

現在沒有放上實拍，畫面上是深紅色塊加店名或品名。要換成照片，放進下面的檔名，支援 jpg、jpeg、webp、png，然後重新建置。換一張圖只改那一個檔。

- 首頁大圖：`images/hero.jpg`
- 分店：`images/stores/judan.jpg`（巨蛋）、`zhongzheng`（中正）、`siwei`（四維）、`chengqing`（澄清）、`wenzi`（文自）、`rongzong`（榮總）、`sanduo`（三多）、`fengshan`（鳳山）
- 餐點：`images/menu/` 加上品名，例如 `images/menu/炙烤蜜香雞腿餐盒.jpg`

替代文字用店名或品名，不用另改頁面。

## 價格

`site.config.json` 的 `showPrices` 預設 `false`，頁面不出現金額。改成 `true` 之後，只會顯示 Foodpanda 原價（新台幣）。Uber Eats 的價格不同，而且巨蛋店只抓到部分品項，所以沒有一起列。

## 加一篇文章

在 `content/articles/` 新增一個 `.md` 或 `.html`。推上 `main` 之後會進文章列表、sitemap 和 llms.txt。

```md
---
title: 標題
description: 一兩句說明
date: 2026-12-17
slug: english-slug
---

## 小標

內文。站內連結寫 [巨蛋店](/stores/judan/)。

文章裡的圖寫成獨立一行 `![替代文字](/images/檔名.webp)`，下一行若不是完整句子，會當成圖說。兩張並排用 `:::pair` 包起來。封面寫在開頭的 `cover:`。
```

各區健康餐推薦可以沿用同一套版型。開頭資料加 `layout: district`，建置時會套用 `district-article`、`shop-cards`、`district-photo`、`quick-look`、`shop-heading`、`district-faq`。樣式在 `assets/site.css`：照片統一 4:3、`object-fit: cover`，卡片間距一致，配色用官網的 `--terra`、`--cream`、`--ink`。內文仍寫「順序不分排名」、`## 快速看` 用 `1. [店名](#shop-1)` 這種清單、總覽用 `- 店名｜地址 — 特色｜適合誰`、每家一個 `## 1. 店名` 小標，後面放「怎麼挑」和 `## 常見問題`。圖說寫在照片下一行，出處用「圖片來源：」。

## 部署

`.github/workflows/pages.yml` 會在推上 `main` 時建置、跑檢查、用 GitHub Pages 發布，並在發布後把 sitemap 網址送給 IndexNow（`api.indexnow.org`）。

倉庫的 Pages 來源要設成 GitHub Actions。專案站的 `robots.txt` 和 `llms.txt` 在 `/jianren-kitchen/` 底下；搜尋引擎要等自訂網域掛到網域根目錄，才會把 `robots.txt` 當成整個網域的規則。

## 資料範圍

只用 2026-12-10 整理的公開資料。營業時間不確定的地方，頁面上照 Google 地圖那一週來寫，並註明「營業時間以門市公告為準」。

沒有放進頁面的內部紀錄：榮總店商家後台曾顯示已停權、巨蛋店須驗證、三多店不在 2026-09-29 的後台清單。公開地圖上看得到的店仍照地址電話列出。
