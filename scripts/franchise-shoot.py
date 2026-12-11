import subprocess, time, sys
from playwright.sync_api import sync_playwright
srv = subprocess.Popen(["python3","-m","http.server","8812","-d","dist"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
time.sleep(1)
out="/workspace/cover-previews/"
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    for name,w,h in [("mobile",390,844),("desktop",1280,900)]:
      pg=b.new_page(viewport={"width":w,"height":h})
      errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
      pg.goto("http://localhost:8812/franchise/"); pg.wait_for_timeout(800)
      pg.screenshot(path=f"{out}franchise-{name}.png",full_page=True)
      # empty submit -> errors
      pg.click("#franchise-form button[type=submit]"); pg.wait_for_timeout(200)
      pg.evaluate("document.activeElement.blur(); window.scrollTo(0,0)"); pg.wait_for_timeout(200)
      pg.screenshot(path=f"{out}franchise-{name}-errors.png",full_page=True)
      # bad phone
      pg.fill("#fr-name","測試"); pg.fill("#fr-phone","12345"); pg.click("#franchise-form button[type=submit]")
      print(name,"phone err:",pg.inner_text('[data-for="fr-phone"]'),"| consent err:",pg.inner_text('[data-for="fr-consent"]'))
      print(name,"q errs:",[pg.inner_text(f'[data-for="fr-{q}"]') for q in ["funds","timing","premises","experience","operation"]])
      for q in ["funds","timing","premises","experience","operation"]:
          pg.locator(f"#fr-{q} .fr-opt-item").first.click()
      print(name,"after pick:",[pg.inner_text(f'[data-for="fr-{q}"]') for q in ["funds","timing","premises","experience","operation"]])
      # valid but no endpoint
      pg.fill("#fr-phone","0912-345-678"); pg.check("#fr-consent"); pg.click("#franchise-form button[type=submit]")
      print(name,"no endpoint msg:",pg.inner_text("#fr-fail"))
      # demo
      pg.goto("http://localhost:8812/franchise/?demo=1")
      pg.fill("#fr-name","測試"); pg.fill("#fr-phone","0912345678"); pg.check("#fr-consent")
      for q in ["funds","timing","premises","experience","operation"]:
          pg.locator(f"#fr-{q} .fr-opt-item").nth(1).click()
      pg.click("#franchise-form button[type=submit]")
      pg.wait_for_timeout(200)
      print(name,"thanks visible:",pg.is_visible("#fr-thanks"),"form visible:",pg.is_visible("#franchise-form"))
      pg.screenshot(path=f"{out}franchise-{name}-thanks.png",full_page=False)
      print(name,"js errors:",errs)
    b.close()
finally:
  srv.kill()
