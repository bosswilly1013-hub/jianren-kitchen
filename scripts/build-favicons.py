#!/usr/bin/env python3
"""從品牌橘色笑臉標誌產出網站圖示。需要 Pillow 與 potrace。"""

from __future__ import annotations

import io
import re
import struct
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "brand" / "logo-smile-mark-terra.png"
TERRA = (183, 92, 56, 255)  # #B75C38，與 logo-smile-mark-terra.png、site.css --terra 相同
WHITE = (255, 255, 255, 255)
# 大圖示沿用舊版約 5/32 留白；16/32 要把笑臉放大，小尺寸才看得清楚。
PAD_RATIO = 5 / 32
SMALL_PAD = {16: 1 / 16, 32: 3 / 32}
MASTER = 1024


def load_white_mark() -> Image.Image:
    src = Image.open(SRC).convert("RGBA")
    pixels = src.load()
    width, height = src.size
    xs, ys = [], []
    for y in range(height):
        for x in range(width):
            if pixels[x, y][3] > 16:
                xs.append(x)
                ys.append(y)
    cropped = src.crop((min(xs), min(ys), max(xs) + 1, max(ys) + 1))
    out = Image.new("RGBA", cropped.size, (0, 0, 0, 0))
    src_px = cropped.load()
    dst_px = out.load()
    for y in range(cropped.size[1]):
        for x in range(cropped.size[0]):
            alpha = src_px[x, y][3]
            if alpha:
                dst_px[x, y] = (255, 255, 255, alpha)
    return out


def pad_ratio(size: int) -> float:
    return SMALL_PAD.get(size, PAD_RATIO)


def compose(size: int, mark: Image.Image) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), TERRA)
    inner = max(1, round(size * (1 - 2 * pad_ratio(size))))
    fitted = mark.copy()
    fitted.thumbnail((inner, inner), Image.Resampling.LANCZOS)
    x = (size - fitted.size[0]) // 2
    y = (size - fitted.size[1]) // 2
    canvas.alpha_composite(fitted, (x, y))
    return canvas.convert("RGB")


def write_png(image: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, format="PNG", optimize=True)


def write_ico(images: list[Image.Image], path: Path) -> None:
    # 各尺寸各自繪製，避免 Pillow 只拿最大張再縮小，16px 笑臉會糊掉。
    payloads = []
    for image in images:
        buffer = io.BytesIO()
        image.save(buffer, format="PNG", optimize=True)
        payloads.append(buffer.getvalue())
    offset = 6 + 16 * len(payloads)
    entries = []
    for image, payload in zip(images, payloads):
        width, height = image.size
        entries.append(
            struct.pack(
                "<BBBBHHII",
                0 if width >= 256 else width,
                0 if height >= 256 else height,
                0,
                0,
                1,
                32,
                len(payload),
                offset,
            )
        )
        offset += len(payload)
    path.write_bytes(struct.pack("<HHH", 0, 1, len(payloads)) + b"".join(entries) + b"".join(payloads))


def write_svg(mark: Image.Image, path: Path) -> None:
    stamp = 512
    inner = round(stamp * (1 - 2 * PAD_RATIO))
    fitted = mark.copy()
    fitted.thumbnail((inner, inner), Image.Resampling.LANCZOS)
    canvas = Image.new("L", (stamp, stamp), 255)
    ink = Image.new("L", fitted.size, 0)
    alpha = fitted.getchannel("A")
    canvas.paste(ink, ((stamp - fitted.size[0]) // 2, (stamp - fitted.size[1]) // 2), alpha)

    with tempfile.TemporaryDirectory() as tmp:
        bitmap = Path(tmp) / "smile.pbm"
        traced = Path(tmp) / "smile.svg"
        canvas.point(lambda value: 0 if value < 128 else 255, mode="1").save(bitmap)
        subprocess.run(
            ["potrace", "-s", "-o", str(traced), "--flat", str(bitmap)],
            check=True,
        )
        raw = traced.read_text(encoding="utf-8")

    paths = re.findall(r'<path[^>]*\sd="([^"]+)"', raw)
    if not paths:
        raise SystemExit("potrace 沒有產出笑臉路徑")
    transform = re.search(r'<g transform="([^"]+)"', raw)
    group_open = f'<g transform="{transform.group(1)}" fill="#FFFFFF" stroke="none">' if transform else '<g fill="#FFFFFF" stroke="none">'
    path_xml = "\n    ".join(f'<path d="{d}"/>' for d in paths)
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {stamp} {stamp}" role="img" aria-label="健人餐廚">
  <rect width="{stamp}" height="{stamp}" fill="#B75C38"/>
  {group_open}
    {path_xml}
  </g>
</svg>
'''
    path.write_text(svg, encoding="utf-8")


def main() -> None:
    mark = load_white_mark()
    master = compose(MASTER, mark)
    outputs = {
        ROOT / "brand" / "favicon-32.png": 32,
        ROOT / "brand" / "favicon-48.png": 48,
        ROOT / "brand" / "favicon-96.png": 96,
        ROOT / "brand" / "favicon-192.png": 192,
        ROOT / "brand" / "favicon-512.png": 512,
        ROOT / "brand" / "apple-touch-icon.png": 180,
    }
    for path, size in outputs.items():
        source = master if size >= 48 else compose(size, mark)
        image = source if source.size == (size, size) else source.resize((size, size), Image.Resampling.LANCZOS)
        write_png(image, path)

    ico_sizes = [(16, 16), (32, 32), (48, 48)]
    ico_images = [
        compose(16, mark),
        compose(32, mark),
        master.resize((48, 48), Image.Resampling.LANCZOS),
    ]
    ico_path = ROOT / "brand" / "favicon.ico"
    write_ico(ico_images, ico_path)

    write_svg(mark, ROOT / "assets" / "favicon.svg")
    print("wrote favicon assets")


if __name__ == "__main__":
    main()
