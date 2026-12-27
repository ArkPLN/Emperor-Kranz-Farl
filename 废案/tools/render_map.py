#!/usr/bin/env python3
"""把舆图 PDF 渲染为网页使用的 JPEG。

用法:
    python tools/render_map.py              # 自动寻找项目根目录下的 PDF
    python tools/render_map.py 新地图.pdf    # 指定 PDF

输出:
    assets/map.jpg          高清版（长边约 5500px），放大后依旧清晰
    assets/map-preview.jpg  缩略版（长边约 1200px），首屏立即显示

依赖:
    pip install pypdfium2 pillow
"""

from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
HI_LONG_EDGE = 5500
LO_LONG_EDGE = 1200


def main() -> int:
    try:
        import pypdfium2 as pdfium
    except ImportError:
        print("缺少依赖 pypdfium2，请先执行: pip install pypdfium2 pillow")
        return 1

    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if args:
        src = Path(args[0]).expanduser().resolve()
    else:
        pdfs = sorted(ROOT.glob("*.pdf"))
        if not pdfs:
            print("根目录下没有找到 PDF，请把舆图 PDF 放到项目根目录，或直接传入路径。")
            return 1
        src = pdfs[0]

    if not src.exists():
        print(f"找不到文件: {src}")
        return 1

    ASSETS.mkdir(exist_ok=True)
    doc = pdfium.PdfDocument(str(src))
    page = doc[0]

    # 按“长边像素”换算渲染倍率，换图后无需改代码
    width_pt, height_pt = page.get_size()
    long_edge_pt = max(width_pt, height_pt) or 1

    hi = page.render(scale=HI_LONG_EDGE / long_edge_pt).to_pil()
    hi.save(ASSETS / "map.jpg", quality=84, optimize=True, progressive=True, subsampling=1)

    lo = page.render(scale=LO_LONG_EDGE / long_edge_pt).to_pil()
    lo.save(ASSETS / "map-preview.jpg", quality=72, optimize=True, progressive=True, subsampling=2)

    for name in ("map.jpg", "map-preview.jpg"):
        path = ASSETS / name
        print(f"{path.relative_to(ROOT)}  {path.stat().st_size / 1024 / 1024:.2f} MB")

    print(f"完成：{hi.width}×{hi.height} / {lo.width}×{lo.height}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
