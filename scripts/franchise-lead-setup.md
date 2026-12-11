# 加盟留資料表單：接到 Google 試算表

試算表：「健人餐廚 加盟留資料」，欄位：時間、姓名、手機、LINE ID、想開店的區域、備註、已同意個資聲明。

## 做法 A：Google 表單（最簡單）
1. 用 Willy 的 Google 帳號建一份表單，題目依序：姓名（簡答）、手機（簡答）、LINE ID（簡答）、想開店的區域（簡答）、備註（段落）、已同意個資聲明（簡答）。
2. 回覆 → 連結到試算表「健人餐廚 加盟留資料」。
3. 「⋮ → 取得預先填入的連結」，每題填一個字，取得連結，從網址取出每題的 `entry.數字`。
4. build.mjs 的 `FRANCHISE_FORM`：`action` 填 `https://docs.google.com/forms/d/e/<表單ID>/formResponse`，`fields` 換成各題的 entry 代號。

## 做法 B：Apps Script
1. 開試算表 → 擴充功能 → Apps Script，貼上 `scripts/franchise-lead.gs`。
2. 部署 → 新增部署作業 → 網頁應用程式，執行身分「我」，存取權「所有人」，授權。
3. 把 `/exec` 網址填進 `FRANCHISE_FORM.action`，`fields` 維持預設。

網址只是公開的接收口，不是金鑰，可以放進 repo。
