"""Appikoner, startsidans bakgrund och delningsbilden ur originalen i docs/design/original/.

Kör: python3 scripts/make-brand-assets.py  (kräver Pillow med AVIF, t.ex. Pillow 11.3 eller senare)

Byts en bild ut ska filen få ett NYTT namn (öka REV): /icons och /brand cachas av webbläsaren och service workern, och telefonens
hemskärm byter ikon bara när adressen i manifestet ändras.
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC, ICONS, BRAND = ROOT / "docs/design/original", ROOT / "public/icons", ROOT / "public/brand"
REV = "utter-1"
LANCZOS = Image.Resampling.LANCZOS

logo = Image.open(SRC / "logotyp-utter-fisk.webp").convert("RGB")
W = logo.width
BG = (17, 2, 105)  # logotypens egen botten (medianen längs överkanten)

def save(im: Image.Image, name: str, size: int) -> Image.Image:
    out = im.resize((size, size), LANCZOS)
    out.save(ICONS / name, optimize=True)
    return out

# Appikonen: hela originalet, kvadratiskt och heltäckande (iOS och Android rundar hörnen själva).
for s in (180, 192, 512, 1024):
    save(logo, f"{REV}-{s}.png", s)

# Maskable: motivet på 92 % av ytan, så att cirkeln ryms när Android beskär till en rund ikon. Ansiktena ligger långt inom säkerhetszonen.
k = 0.92
m = Image.new("RGB", (1024, 1024), BG)
inner = logo.resize((round(1024 * k),) * 2, LANCZOS)
m.paste(inner, ((1024 - inner.width) // 2,) * 2)
for s in (192, 512):
    save(m, f"{REV}-maskable-{s}.png", s)

# Flikikoner: tätare beskurna kring ansiktena, så att de går att känna igen på 16 och 32 px.
def crop(cx: float, cy: float, half: float) -> Image.Image:
    return logo.crop((round(cx - half), round(cy - half), round(cx + half), round(cy + half)))

favs = {16: crop(600, 600, 440), 32: crop(610, 610, 500), 48: crop(612, 620, 570)}
small = {s: save(im, f"{REV}-{s}.png", s) for s, im in favs.items()}
small[48].save(ROOT / "public/favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)], append_images=[small[16], small[32]])

# Logotypen i appen (laddningsvyn och installationsrutan).
logo.resize((384, 384), LANCZOS).save(BRAND / "logotyp-1.webp", quality=86, method=6)

# Startsidans bakgrund i originalets storlek (862 × 1824), och en liten beskärning för sidhuvuden.
home = Image.open(SRC / "startsida-staende.webp").convert("RGB")
home.save(BRAND / "hem-1.avif", quality=70)
home.save(BRAND / "hem-1.webp", quality=84, method=6)
# Fjällen och skogen (Mina reservat) och delningsbilden: räven, fjällen och fisken.
home.crop((330, 600, 862, 900)).save(BRAND / "fjall-1.webp", quality=84, method=6)
home.crop((0, 640, 862, 1092)).save(BRAND / "delning-1.jpg", quality=86, optimize=True, progressive=True)
