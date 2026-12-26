#!/usr/bin/env python3
"""Skär ut fiskarna ur Pers fiskark (fiske steg 3) och lägger in dem som artens sidobild.

Arket: genomskinlig bakgrund, två rader, huvudet åt vänster. Överst från vänster abborre, gädda, mört, braxen; nederst gös, öring, lax.
Fiskarna hittas som sammanhängande ytor (fenor som ligger lite isär räknas till sin fisk), sorteras rad för rad och beskärs tätt.
Användning: python3 -I scripts/import-fish-sheet.py <ark.png|webp> public/animals
Skriver <utkatalog>/<art>/side.webp (höjd högst 600 px) och uppdaterar manifestet (alla vyer och poser = sidobilden, placeholder false).
Kräver Pillow.
"""
import json, os, sys
from PIL import Image, ImageFilter

ORDER = [["perch", "pike", "roach", "bream"], ["zander", "brown_trout", "salmon"]]
LICENSE = "Levererad av Per 2026-12-26 (AI-genererad, ChatGPT). Licensvillkor för kommersiellt bruk ska dokumenteras här."

def blobs(mask):
    """Sammanhängande ytor i en svartvit mask (255 = fisk), som avgränsande rutor, största först."""
    w, h = mask.size; px = mask.load(); seen = bytearray(w * h); out = []
    for y0 in range(h):
        for x0 in range(w):
            if px[x0, y0] == 0 or seen[y0 * w + x0]: continue
            stack = [(x0, y0)]; seen[y0 * w + x0] = 1; x1 = x2 = x0; y1 = y2 = y0; n = 0
            while stack:
                x, y = stack.pop(); n += 1
                x1, x2, y1, y2 = min(x1, x), max(x2, x), min(y1, y), max(y2, y)
                for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                    if 0 <= nx < w and 0 <= ny < h and px[nx, ny] and not seen[ny * w + nx]:
                        seen[ny * w + nx] = 1; stack.append((nx, ny))
            out.append((n, (x1, y1, x2 + 1, y2 + 1)))
    return [b for _, b in sorted(out, reverse=True)]

def main():
    src, out = sys.argv[1], sys.argv[2]
    im = Image.open(src).convert("RGBA")
    # Liten skala för att hitta fiskarna; fenor som ligger nära kroppen slås ihop med en utvidgning.
    s = 4
    small = im.getchannel("A").resize((im.width // s, im.height // s)).point(lambda v: 255 if v > 24 else 0)
    small = small.filter(ImageFilter.MaxFilter(3))
    found = blobs(small)[:7]
    if len(found) != 7: raise SystemExit(f"hittade {len(found)} fiskar, väntade 7")
    boxes = [(b[0] * s, b[1] * s, b[2] * s, b[3] * s) for b in found]
    mid = im.height / 2
    rows = [sorted([b for b in boxes if (b[1] + b[3]) / 2 < mid]), sorted([b for b in boxes if (b[1] + b[3]) / 2 >= mid])]
    if [len(r) for r in rows] != [4, 3]: raise SystemExit(f"raderna har {[len(r) for r in rows]} fiskar, väntade [4, 3]")
    path = os.path.join(out, "manifest.json")
    raw = open(path, encoding="utf-8").read(); m = json.loads(raw)
    for names, row in zip(ORDER, rows):
        for sp, (x1, y1, x2, y2) in zip(names, row):
            cell = im.crop((max(0, x1 - 8), max(0, y1 - 8), min(im.width, x2 + 8), min(im.height, y2 + 8)))
            box = cell.getchannel("A").point(lambda v: 255 if v > 16 else 0).getbbox()
            fish = cell.crop(box)
            if fish.height > 600: fish = fish.resize((round(fish.width * 600 / fish.height), 600), Image.LANCZOS)
            os.makedirs(os.path.join(out, sp), exist_ok=True)
            fish.save(os.path.join(out, sp, "side.webp"), "WEBP", quality=88, method=6)
            img = {"src": f"/animals/{sp}/side.webp", "aspect": round(fish.width / fish.height, 3)}
            pose = {"calm": img, "alert": img, "rest": img}
            m["species"][sp] = {"views": {"side": pose, "quarter": pose, "front": pose, "back": pose}, "license": LICENSE, "placeholder": False}
            print(sp, fish.size, img["aspect"])
    open(path, "w", encoding="utf-8").write(json.dumps(m, ensure_ascii=False, indent=1) + "\n")

if __name__ == "__main__":
    main()
