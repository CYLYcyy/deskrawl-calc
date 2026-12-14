"""把海报烤成模糊+降饱和版（手册02 §0.5.2 的 backdrop-filter: blur(20px) saturate(.8)）。

WPF 没有 backdrop-filter：它模糊的是元素背后的合成结果，WPF 元素读不到下层像素。
但背景只有一张静态海报，所以把「模糊 + 降饱和」在构建期烤进图片，运行时只是换一张图，
面板再用 .15/.12 半透明填充压上去——与 web 运行时模糊同一套参数。

用法：  python tools/bake-poster-blur.py
产物：  assets/poster-rooftop-blur.jpg（入库的设计资产，不是每次构建都重生成）
"""
from pathlib import Path

from PIL import Image, ImageEnhance, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "poster-rooftop.jpg"
DST = ROOT / "assets" / "poster-rooftop-blur.jpg"

BLUR_RADIUS = 20      # px @ 1920 宽（web 的 20px；2x 屏按比例放大由图像缩放自动完成）
SATURATION = 0.8      # web 的 saturate(.8)
TARGET_WIDTH = 1920
JPEG_QUALITY = 88


def main() -> None:
    im = Image.open(SRC).convert("RGB")
    w = TARGET_WIDTH
    im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    im = im.filter(ImageFilter.GaussianBlur(radius=BLUR_RADIUS))
    im = ImageEnhance.Color(im).enhance(SATURATION)
    im.save(DST, quality=JPEG_QUALITY, optimize=True)
    print(f"wrote {DST.relative_to(ROOT)}  {im.size[0]}x{im.size[1]}  {DST.stat().st_size} bytes")


if __name__ == "__main__":
    main()
