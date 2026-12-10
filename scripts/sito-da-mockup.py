#!/usr/bin/env python3
"""
Converte i mockup del sito (file .dc.html del canvas di design) in pagine HTML statiche in sito/.

Uso: python3 scripts/sito-da-mockup.py <cartella con i .dc.html>

Cosa fa:
- tiene solo il contenuto della pagina (niente runtime del canvas);
- indirizzi puliti (/come-funziona, ...) al posto dei nomi dei file del canvas;
- l'icona e i caratteri vengono serviti dal sito stesso (niente Google Fonts: nessun dato ai terzi);
- toglie i segnaposto non ancora decisi (prezzo, dati legali), che non devono comparire in pubblico.
Le pagine si possono poi ritoccare a mano in sito/: rilanciare lo script le sovrascrive.
"""
import re
import sys
from pathlib import Path

SORGENTE = Path(sys.argv[1])
DEST = Path(__file__).resolve().parent.parent / 'sito'

PAGINE = {
    'Main.dc.html': ('index.html', '/', 'Quadro Clinico — La salute di chi ami, in un posto solo',
                     'Referti, esami, medicine, appuntamenti e scadenze di un familiare: in ordine, sempre con te, condivisi con chi ti aiuta.'),
    'ComeFunziona.dc.html': ('come-funziona.html', '/come-funziona', 'Come funziona — Quadro Clinico',
                             'Quattro passi per mettere in ordine la storia clinica di un familiare: email, persona seguita, documenti, inviti.'),
    'Contenuti.dc.html': ('cosa-contiene.html', '/cosa-contiene', 'Cosa contiene — Quadro Clinico',
                          'Oggi, Storia, Valori, Cure, Agenda e Documenti: le sezioni di Quadro Clinico.'),
    'Privacy.dc.html': ('privacy.html', '/privacy', 'Privacy e sicurezza — Quadro Clinico',
                        'Dove stanno i dati, chi li vede e cosa puoi fare tu, in parole semplici.'),
    'Domande.dc.html': ('domande.html', '/domande', 'Domande frequenti — Quadro Clinico',
                        'Le risposte alle domande più comuni su Quadro Clinico.'),
}
ICONA_BLOB = '/_blob/e827d2c88df5ce485a79d6b244c85ad1'

CARATTERI = '''@font-face{font-family:Fraunces;font-style:normal;font-weight:400;font-display:swap;src:url(/caratteri/fraunces-latin-400-normal.woff2) format('woff2')}
@font-face{font-family:Fraunces;font-style:normal;font-weight:600;font-display:swap;src:url(/caratteri/fraunces-latin-600-normal.woff2) format('woff2')}
@font-face{font-family:Fraunces;font-style:normal;font-weight:700;font-display:swap;src:url(/caratteri/fraunces-latin-700-normal.woff2) format('woff2')}
@font-face{font-family:Inter;font-style:normal;font-weight:400;font-display:swap;src:url(/caratteri/inter-latin-400-normal.woff2) format('woff2')}
@font-face{font-family:Inter;font-style:normal;font-weight:500;font-display:swap;src:url(/caratteri/inter-latin-500-normal.woff2) format('woff2')}
@font-face{font-family:Inter;font-style:normal;font-weight:600;font-display:swap;src:url(/caratteri/inter-latin-600-normal.woff2) format('woff2')}
@font-face{font-family:Inter;font-style:normal;font-weight:700;font-display:swap;src:url(/caratteri/inter-latin-700-normal.woff2) format('woff2')}
@font-face{font-family:'IBM Plex Mono';font-style:normal;font-weight:500;font-display:swap;src:url(/caratteri/ibm-plex-mono-latin-500-normal.woff2) format('woff2')}'''

# Segnaposto da non pubblicare: (testo da togliere o sostituire, sostituto)
PULIZIA = [
    # piè di pagina: dati legali non ancora decisi, termini non ancora scritti
    (re.compile(r'<div style="flex: 1 1 200px">\s*<p style="margin: 0">\[TITOLARE DEL TRATTAMENTO\]</p>\s*<p style="margin: 0">\[P\.IVA / DATI LEGALI\]</p>\s*</div>\s*'), ''),
    (re.compile(r'<a href="/domande" style="color: #F4B08F">Termini di servizio</a>\s*'), ''),
    # domande: prezzo non deciso, esportazione completa non ancora disponibile
    (re.compile(r'<details style="border-top: 1px solid #DDD6CE">\s*<summary[^>]*>Quanto costa\?.*?</details>\s*', re.S), ''),
    (re.compile(r' \[ESPORTAZIONE COMPLETA DEI DATI: DA CONFERMARE\]'), ''),
    # privacy: documenti legali non ancora pubblicati
    (re.compile(r'<p style="margin: 0; padding: 10px 0; border-top: 1px solid #E9CFC1"><a href="#">Informativa privacy completa</a> <span[^>]*>\[da pubblicare\]</span></p>\s*'
                r'<p style="margin: 0; padding: 10px 0; border-top: 1px solid #E9CFC1"><a href="#">Termini di servizio</a> <span[^>]*>\[da pubblicare\]</span></p>'),
     '<p style="margin: 0; padding: 10px 0; border-top: 1px solid #E9CFC1">Informativa privacy completa e termini di servizio: in preparazione</p>'),
]


def converti(nome: str) -> None:
    file_out, percorso, titolo, descrizione = PAGINE[nome]
    s = (SORGENTE / nome).read_text(encoding='utf-8')
    stile = re.search(r'<helmet>.*?<style>(.*?)</style>.*?</helmet>', s, re.S).group(1).strip()
    corpo = re.search(r'</helmet>(.*?)</x-dc>', s, re.S).group(1).strip()
    for vecchio, (_, nuovo, _, _) in PAGINE.items():
        corpo = corpo.replace(f'href="{vecchio}#', f'href="{nuovo}#').replace(f'href="{vecchio}"', f'href="{nuovo}"')
    corpo = corpo.replace(ICONA_BLOB, '/icona.png')
    for regola, sostituto in PULIZIA:
        corpo = regola.sub(sostituto, corpo)
    resto = re.findall(r'\[[A-ZÀ-Ü][^\]]*\]', corpo)
    if resto:
        raise SystemExit(f'{nome}: segnaposto ancora presenti: {resto}')
    if '.dc.html' in corpo or '/_blob/' in corpo:
        raise SystemExit(f'{nome}: riferimenti al canvas rimasti')
    pagina = f'''<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{titolo}</title>
<meta name="description" content="{descrizione}">
<!-- Non indicizzare finché informativa e termini non sono pubblicati -->
<meta name="robots" content="noindex, nofollow">
<link rel="canonical" href="https://www.quadroclinico.it{percorso}">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="icon" type="image/png" sizes="48x48" href="/favicon-48.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#121716">
<meta property="og:type" content="website">
<meta property="og:title" content="{titolo}">
<meta property="og:description" content="{descrizione}">
<meta property="og:url" content="https://www.quadroclinico.it{percorso}">
<meta property="og:image" content="https://www.quadroclinico.it/anteprima.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<style>
{CARATTERI}
{stile}
img{{max-width:100%}}
@media (max-width: 640px){{h1{{font-size:44px !important}}h2{{font-size:32px !important}}}}
@media (prefers-reduced-motion: reduce){{*{{scroll-behavior:auto !important}}}}
html{{scroll-behavior:smooth}}
</style>
</head>
<body>
{corpo}
</body>
</html>
'''
    (DEST / file_out).write_text(pagina, encoding='utf-8')
    print(f'{nome} -> sito/{file_out} ({len(pagina)} caratteri)')


if __name__ == '__main__':
    for n in PAGINE:
        converti(n)
