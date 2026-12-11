import sys
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    for v in sys.argv[1:]:
        for name,w,sc in (("desktop",1280,1),("mobile",390,2)):
            ctx=b.new_context(viewport={"width":w,"height":1000},device_scale_factor=sc)
            pg=ctx.new_page(); errs=[]
            pg.on("console",lambda m: errs.append(m.text) if m.type=="error" else None)
            pg.goto(f"file:///workspace/jk6/preview-ig-v{v}/index.html"); pg.wait_for_load_state("load")
            pg.evaluate("window.scrollTo(0,document.body.scrollHeight)"); pg.wait_for_timeout(800); pg.evaluate("window.scrollTo(0,0)"); pg.wait_for_timeout(300)
            a=pg.query_selector(".home-intro").bounding_box(); c=pg.query_selector(".ig-board").bounding_box()
            top=a["y"]-12; bot=c["y"]+c["height"]+12
            pg.screenshot(path=f"/workspace/cover-previews/ig-v{v}-{name}.png",full_page=True,clip={"x":0,"y":top,"width":w,"height":bot-top})
            print(v,name,int(bot-top),errs)
            ctx.close()
    b.close()
