// 加盟留資料：貼到「健人餐廚 加盟留資料」試算表的 擴充功能 → Apps Script。
// 部署成網頁應用程式（執行身分：我；存取權：所有人），把 /exec 網址填進 build.mjs 的 FRANCHISE_FORM.action。
// 試算表欄位順序：時間、姓名、手機、LINE ID、想開店的區域、
// 預計可投入資金、預計多久開店、店面、餐飲經驗、經營方式、備註、已同意個資聲明。
function doPost(e) {
  var p = e.parameter || {};
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  var phone = String(p.phone || "").replace(/[^0-9]/g, "");
  var required = ["funds", "timing", "premises", "experience", "operation"];
  var answered = required.every(function (key) { return !!p[key]; });
  if (!p.name || !/^09\d{8}$/.test(phone) || !p.consent || !answered) {
    return ContentService.createTextOutput("bad");
  }
  sheet.appendRow([
    new Date(),
    p.name,
    "'" + phone,
    p.line || "",
    p.area || "",
    p.funds,
    p.timing,
    p.premises,
    p.experience,
    p.operation,
    p.note || "",
    p.consent,
  ]);
  return ContentService.createTextOutput("ok");
}
