#!/usr/bin/env python3
"""Riallinea le copie dei documenti che nascono altrove nel repository
(docs/*.md e sito/*.html). Si lancia dalla radice: python3 documentazione/scripts/copie.py
Tiene la tabella in testa del documento e sostituisce solo il testo sotto."""
import re, subprocess, pathlib
R = pathlib.Path(__file__).resolve().parents[2]
D = R / 'documentazione'
DOCS = {
    '02-tecnico/QD-T01-architettura.md': 'docs/ARCHITETTURA.md',
    '02-tecnico/QD-T03-copie-e-ripristino.md': 'docs/RIPRISTINO.md',
    '02-tecnico/QD-T05-promesse-e-prove.md': 'docs/PROMESSE.md',
    '03-rischio/QD-R01-valutazione-d-impatto-dpia.md': 'docs/DPIA.md',
    '01-legale/QD-L08-accessi-amministrativi-e-violazioni.md': 'docs/ACCESSI-AMMINISTRATIVI.md',
    '06-operativo/QD-O03-registro-delle-decisioni.md': 'docs/DECISIONI.md',
}
SITO = {
    '01-legale/QD-L01-termini-d-uso.md': ('sito/termini.html', '1. Chi siamo'),
    '01-legale/QD-L02-informativa-privacy-utenti.md': ('sito/privacy.html', 'Informativa privacy'),
    '01-legale/QD-L10-cookie-e-memoria-del-browser.md': ('sito/cookie.html', '1. Il sito'),
}
SEGNO = '<!-- copia: tutto quello che segue si rigenera da '

def testa(path):
    t = (D / path).read_text()
    i = t.find(SEGNO)
    if i < 0:  # prima volta: la testa finisce dopo la tabella
        m = re.search(r'^\| QD-[^\n]*\n(?:\n>[^\n]*\n)?\n?', t, re.M)
        i = m.end()
    return t[:i].rstrip() + '\n\n'

def html(src, da):
    t = (R / src).read_text()
    j = t.find(da); t = t[j:] if j >= 0 else t
    t = re.sub(r'<(script|style)[\s\S]*?</\1>', '', t)
    md = subprocess.run(['pandoc', '-f', 'html', '-t', 'gfm-raw_html', '--wrap=none'], input=t, capture_output=True, text=True, check=True).stdout
    md = re.sub(r'^Informativa privacy completa.*?\n', '', md)
    md = md.replace('Testo legale\n', '')
    md = re.sub(r'\[Scarica[^\n]*\n', '', md)
    md = re.sub(r'\nQuadro Clinico\n\nNon è un dispositivo medico[\s\S]*$', '', md)
    return re.sub(r'\n{3,}', '\n\n', md)

for dst, src in DOCS.items():
    corpo = re.sub(r'^# .*\n', '', (R / src).read_text(), count=1)
    (D / dst).write_text(testa(dst) + f'{SEGNO}`{src}` -->\n\n' + corpo.strip() + '\n')
for dst, (src, da) in SITO.items():
    (D / dst).write_text(testa(dst) + f'{SEGNO}`{src}` -->\n\n' + html(src, da).strip() + '\n')
print('copie riallineate')
