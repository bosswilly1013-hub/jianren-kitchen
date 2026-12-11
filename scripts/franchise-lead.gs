// 加盟留資料：貼到「健人餐廚 加盟留資料」試算表的 擴充功能 → Apps Script。
// 部署成網頁應用程式（執行身分：我；存取權：所有人），把 /exec 網址填進 build.mjs 的 FRANCHISE_FORM.action。
function doPost(e) {
  var p = e.parameter || {};
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  var phone = String(p.phone || "").replace(/[^0-9]/g, "");
  if (!p.name || !/^09\d{8}$/.test(phone) || !p.consent) {
    return ContentService.createTextOutput("bad");
  }
  sheet.appendRow([new Date(), p.name, "'" + phone, p.line || "", p.area || "", p.note || "", p.consent]);
  return ContentService.createTextOutput("ok");
}
