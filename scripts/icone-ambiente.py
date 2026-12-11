"""Icone di dev e staging: quelle dell'app con un nastro nell'angolo (bozza B scelta da Francesco).

Le icone di produzione non si toccano. Il Worker di dev e di staging serve queste al posto di quelle
(vedi apps/api/src/ambiente.ts), cosi' sul telefono le app installate non si confondono.
Uso: python3 scripts/icone-ambiente.py  (scrive in apps/web/public/ambiente/<dev|staging>/)
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

RADICE = Path(__file__).resolve().parent.parent
PUBBLICO = RADICE / 'apps/web/public'
FONT = '/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf'
AMBIENTI = {'dev': ('DEV', (245, 183, 49), (20, 24, 23)), 'staging': ('STAGING', (96, 165, 250), (12, 20, 33))}
FILE = ['apple-touch-icon', 'favicon-32', 'favicon-48', 'icona-192', 'icona-512']


def nastro(src: Image.Image, testo: str, fondo, inchiostro) -> Image.Image:
    lato = 512
    im = src.convert('RGBA').resize((lato, lato), Image.LANCZOS)
    alto = 96
    banda = Image.new('RGBA', (760, alto), fondo + (255,))
    d = ImageDraw.Draw(banda)
    dim = 60 if len(testo) <= 3 else 40
    d.text((380, alto // 2 + 2), testo, font=ImageFont.truetype(FONT, dim), fill=inchiostro + (255,), anchor='mm')
    banda = banda.rotate(45, expand=True, resample=Image.BICUBIC)
    strato = Image.new('RGBA', im.size, (0, 0, 0, 0))
    strato.paste(banda, (lato - banda.width // 2 - 100, lato - banda.height // 2 - 100), banda)
    return Image.alpha_composite(im, strato)


for amb, (testo, fondo, inchiostro) in AMBIENTI.items():
    cartella = PUBBLICO / 'ambiente' / amb
    cartella.mkdir(parents=True, exist_ok=True)
    grande = nastro(Image.open(PUBBLICO / 'icona-512.png'), testo, fondo, inchiostro)
    for f in FILE:
        lato = Image.open(PUBBLICO / f'{f}.png').size[0]
        # sotto i 64 px la scritta non si legge: resta il nastro colorato
        base = grande if lato >= 64 else nastro(Image.open(PUBBLICO / 'icona-512.png'), '', fondo, inchiostro)
        base.resize((lato, lato), Image.LANCZOS).convert('RGB').save(cartella / f'{f}.png', optimize=True)
    print(amb, 'ok')
