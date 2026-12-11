#!/usr/bin/env python3
"""重新產生網站用的 Noto Serif TC 子集字型（woff2）。

來源：brand/fonts-src/NotoSerifCJKtc-{Regular,Bold}.otf（完整的 Noto Serif CJK TC，
不放進 repo；也可以用系統的 /usr/share/fonts/opentype/noto/NotoSerifCJK-{Regular,Bold}.ttc）。
需要 fontTools 與 brotli：pip install fonttools brotli

輸出到 brand/fonts/：
  NotoSerifCJKtc-{Regular,Bold}-core.woff2   網站目前用到的所有字 + 標點 + 全形符號（每頁都會載入）
  NotoSerifCJKtc-{Regular,Bold}-extra.woff2  Big5 常用字（5401 字）裡 core 沒有的字；
                                             只有頁面用到這些字時瀏覽器才會下載（unicode-range）
  data/font-coverage.json                              兩個檔案的 sha256 與包含的字碼，scripts/check.mjs 用它檢查缺字

用法：先 node build.mjs，再 python3 scripts/build-fonts.py，最後把產生的 CSS 區塊寫回 assets/site.css。
"""
import glob, hashlib, json, os, re, sys
from html.parser import HTMLParser
from fontTools.ttLib import TTFont, TTCollection
from fontTools import subset

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
dist = os.path.join(root, "dist")
out = os.path.join(root, "brand", "fonts")

def source(weight):
    p = os.path.join(root, "brand", "fonts-src", f"NotoSerifCJKtc-{weight}.otf")
    if os.path.exists(p):
        return TTFont(p)
    ttc = TTCollection(f"/usr/share/fonts/opentype/noto/NotoSerifCJK-{weight}.ttc")
    for f in ttc.fonts:
        if f["name"].getDebugName(1) == "Noto Serif CJK TC":
            return f
    sys.exit("找不到 Noto Serif CJK TC 來源字型")

class Text(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.skip = 0
        self.chars = set()
    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "noscript", "template"):
            self.skip += 1
        for k, v in attrs:
            if k == "placeholder" and v:
                self.chars |= set(v)
    def handle_endtag(self, tag):
        if tag in ("script", "style", "noscript", "template") and self.skip:
            self.skip -= 1
    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)
    def handle_data(self, d):
        if not self.skip:
            self.chars |= set(d)

def site_chars():
    chars = set()
    for p in glob.glob(os.path.join(dist, "**", "*.html"), recursive=True):
        t = Text(); t.feed(open(p, encoding="utf8").read()); chars |= t.chars
    css = open(os.path.join(root, "assets", "site.css"), encoding="utf8").read()
    for m in re.finditer(r'content:\s*"([^"]*)"', css):
        chars |= set(m.group(1))
    return {c for c in chars if not c.isspace()}

def is_emoji(c):
    o = ord(c)
    return o >= 0x1F000 or 0x2600 <= o <= 0x27BF or o in (0xFE0F, 0xFE0E, 0x200D, 0x20E3)

def is_invisible(c):
    o = ord(c)
    return o < 0x20 or 0x200B <= o <= 0x206F or o == 0xFEFF

def big5(a, b):
    s = set()
    for hi in range(a, b):
        for lo in list(range(0x40, 0x7F)) + list(range(0xA1, 0xFF)):
            try:
                s.add(bytes([hi, lo]).decode("big5"))
            except UnicodeDecodeError:
                pass
    return s

def ranges(cps):
    cps = sorted(cps); out = []; s = p = cps[0]
    for c in cps[1:]:
        if c == p + 1:
            p = c; continue
        out.append((s, p)); s = p = c
    out.append((s, p))
    return ", ".join(f"U+{a:X}" if a == b else f"U+{a:X}-{b:X}" for a, b in out)

def make_subset(font, cps, path):
    opt = subset.Options()
    opt.flavor = "woff2"
    opt.layout_features = ["*"]
    opt.hinting = False
    sub = subset.Subsetter(opt)
    sub.populate(unicodes=sorted(cps))
    sub.subset(font)
    font.flavor = "woff2"
    subset.save_font(font, path, opt)

full = {w: source(w) for w in ("Regular", "Bold")}
sources = {w: full[w] for w in full}
avail = set(full["Regular"].getBestCmap()) & set(full["Bold"].getBestCmap())

site = site_chars()
symbols = big5(0xA1, 0xA4)
symbols |= {chr(c) for c in range(0x20, 0x7F)}
symbols |= {chr(c) for c in range(0x2000, 0x2070)}
symbols |= {chr(c) for c in range(0x3000, 0x3040)}
symbols |= {chr(c) for c in range(0xFF00, 0xFFF0)}
symbols = {c for c in symbols if ord(c) in avail and not c.isspace()}
symbols.add(" ")  # 空白也放進子集，免得空白改用系統字的寬度

core_chars = {c for c in site | symbols if not is_emoji(c) and not is_invisible(c)}
# 字型本身沒有的符號（例如導覽列的 ▾）不放進子集；若它出現在 serif 文字裡，scripts/check.mjs 會擋下來。
not_in_family = sorted(c for c in core_chars if ord(c) not in avail)
if not_in_family:
    print("Noto Serif TC 本身沒有，略過：" + "".join(not_in_family))
core_chars = {c for c in core_chars if ord(c) in avail}
common = {c for c in big5(0xA4, 0xC7) if 0x4E00 <= ord(c) <= 0x9FFF and ord(c) in avail}
core = {ord(c) for c in core_chars}
extra = {ord(c) for c in common} - core

coverage = {"files": {}, "core": sorted(core), "extra": sorted(extra)}
for w in ("Regular", "Bold"):
    for part, cps in (("core", core), ("extra", extra)):
        name = f"NotoSerifCJKtc-{w}-{part}.woff2"
        path = os.path.join(out, name)
        from copy import deepcopy
        make_subset(deepcopy(sources[w]), cps, path)
        got = set(TTFont(path).getBestCmap())
        assert cps <= got, (name, len(cps - got))
        coverage["files"][name] = hashlib.sha256(open(path, "rb").read()).hexdigest()
        print(name, os.path.getsize(path), "bytes", len(got), "chars")
json.dump(coverage, open(os.path.join(root, "data", "font-coverage.json"), "w"), separators=(",", ":"))

faces = []
for w, weight in (("Regular", 400), ("Bold", 700)):
    for part, cps in (("core", core), ("extra", extra)):
        faces.append(
            '@font-face {\n'
            '  font-family: "Noto Serif TC";\n'
            f'  src: url("../fonts/NotoSerifCJKtc-{w}-{part}.woff2") format("woff2");\n'
            f'  font-weight: {weight};\n'
            '  font-style: normal;\n'
            '  font-display: swap;\n'
            f'  unicode-range: {ranges(cps)};\n'
            '}'
        )
block = "/* fonts:start 由 scripts/build-fonts.py 產生，請勿手改 */\n" + "\n".join(faces) + "\n/* fonts:end */"
open(os.path.join(root, "scripts", "font-face.css.txt"), "w").write(block + "\n")
print("site chars", len(site), "core", len(core), "extra", len(extra))
print("CSS 區塊已寫到 scripts/font-face.css.txt")
