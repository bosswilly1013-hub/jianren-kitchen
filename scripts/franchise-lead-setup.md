# 加盟留資料表單：接到 Google 試算表

試算表：「健人餐廚 加盟留資料」（https://docs.google.com/spreadsheets/d/1aPSKqgbQGt167KGuyfHKxxMQzmPfgrlzWNTA6F8fN6I/edit）

欄位順序（12 欄）：
時間、姓名、手機、LINE ID、想開店的區域、預計可投入資金、預計多久開店、店面、餐飲經驗、經營方式、備註、已同意個資聲明。

## 做法 A：Google 表單
1. 用 Willy 的 Google 帳號建一份表單，11 題依序：
   1. 姓名（簡答）
   2. 手機（簡答）
   3. LINE ID（簡答）
   4. 想開店的區域（簡答）
   5. 預計可投入資金（簡答）
   6. 預計多久開店（簡答）
   7. 店面（簡答）
   8. 餐飲經驗（簡答）
   9. 經營方式（簡答）
   10. 備註（段落）
   11. 已同意個資聲明（簡答）
   網站送來的時間不會進表單，所以這裡是 11 題；要保留時間，就在表單裡開「收集時間戳記」，或之後在試算表加一欄。
   5 到 9 題請用簡答，不要用選擇題：選擇題選項文字要跟網站一模一樣才會收下，用簡答最穩。
2. 回覆 → 連結到試算表「健人餐廚 加盟留資料」，再把欄位調成上面的順序（表單回覆預設第一欄是「時間戳記」）。
3. 「⋮ → 取得預先填入的連結」，每題填一個字，取得連結，從網址取出每題的 `entry.數字`。
4. build.mjs 的 `FRANCHISE_FORM`：`action` 填 `https://docs.google.com/forms/d/e/<表單ID>/formResponse`，`fields` 的 name、phone、line、area、funds、timing、premises、experience、operation、note、consent 換成各題的 entry 代號。

## 做法 B：Apps Script
1. 開試算表 → 擴充功能 → Apps Script，貼上 `scripts/franchise-lead.gs`。
2. 部署 → 新增部署作業 → 網頁應用程式，執行身分「我」，存取權「所有人」，授權。
3. 把 `/exec` 網址填進 `FRANCHISE_FORM.action`，`fields` 維持預設。

網址只是公開的接收口，不是金鑰，可以放進 repo。
