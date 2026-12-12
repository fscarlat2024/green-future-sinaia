"""Face versiuni WebP mai mici pentru pozele din src/assets/img (incremental: sare peste ce exista deja).
Pentru fiecare poza X.jpg/.png: X-480.webp, X-800.webp, X-1280.webp (doar cele mai mici decat originalul) si X.webp (marime originala, max 1920).
Scrie src/_data/imgsizes.json: { "/assets/img/...jpg": [480, 800, 1280, <latime webp mare>] } folosit la build pentru srcset."""
import json, os, sys
try:
    from PIL import Image, ImageOps
except ImportError:  # pe serverul de build nu e PIL: pozele WebP sunt deja in git
    print("PIL lipseste, sar peste WebP (fisierele existente raman)")
    sys.exit(0)
ROOT = os.path.join(os.path.dirname(__file__), "..", "src")
IMG = os.path.join(ROOT, "assets", "img")
SKIP_DIRS = {"brand", "qr"}
WIDTHS = [480, 800, 1280]
out = {}
made = 0
for dp, dn, fn in os.walk(IMG):
    if set(os.path.relpath(dp, IMG).replace("\\", "/").split("/")) & SKIP_DIRS:
        continue
    for f in fn:
        base, ext = os.path.splitext(f)
        if ext.lower() not in (".jpg", ".jpeg", ".png") or base.endswith(tuple(f"-{w}" for w in WIDTHS)):
            continue
        src = os.path.join(dp, f)
        url = "/" + os.path.relpath(src, ROOT).replace("\\", "/")
        try:
            im = Image.open(src)
            im = ImageOps.exif_transpose(im)
        except Exception as e:
            print("sar", url, e); continue
        if im.mode not in ("RGB", "RGBA"):
            im = im.convert("RGBA" if "A" in im.getbands() else "RGB")
        w, h = im.size
        sizes = []
        for tw in WIDTHS + [min(w, 1920)]:
            if tw > w or tw in sizes:
                continue
            name = f"{base}-{tw}.webp" if tw in WIDTHS and tw != min(w, 1920) else f"{base}.webp"
            dst = os.path.join(dp, name)
            if not os.path.exists(dst) or os.path.getmtime(dst) < os.path.getmtime(src):
                r = im if tw == w else im.resize((tw, round(h * tw / w)), Image.LANCZOS)
                r.save(dst, "WEBP", quality=76 if tw < 1000 else 80, method=6)
                made += 1
            sizes.append(tw)
        out[url] = sizes
json.dump(dict(sorted(out.items())), open(os.path.join(ROOT, "_data", "imgsizes.json"), "w"), indent=0)
print(f"poze: {len(out)}, fisiere webp noi: {made}")
