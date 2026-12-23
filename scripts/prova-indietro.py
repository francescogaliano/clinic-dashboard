"""
Il tasto «indietro» e la pagina ricaricata, nell'app vera in locale con persone inventate (come guide-schermate.py).
Indietro torna di UN passo e non butta fuori; ricaricando si resta dove si era.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from guide_base import App, B, sync_playwright
from guide_persone import prepara

no = []
def ok(che, si, extra=''):
    print('✓' if si else '✗', che, '' if si else extra)
    if not si: no.append(che)

with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--disable-background-networking', '--lang=it-IT'])
    a = App(br, 'laura@esempio.it', 'Laura'); prepara(a)
    def testo(): return a.a.locator('body').inner_text()
    def ora(): return a.a.evaluate("(document.querySelector('.pn.on .pn-testa')||{}).innerText || '' ")
    def tit(): return a.a.evaluate("[...document.querySelectorAll('h1,h2')].filter(e=>e.offsetParent).map(e=>e.innerText.replace(/\\n/g,' ')).join(' | ')")
    def back(): a.a.go_back(); a.w(700)
    def ric(): a.a.reload(); a.a.locator('#fab, .hchi, .ges-torna').first.wait_for(timeout=12000); a.w(1300)
    def scheda(): return a.a.evaluate("document.querySelector('.barra-sotto [aria-current=page]')?.innerText||''")

    # account
    a.casa('Ada'); a.scheda('Percorsi'); a.S('css:.hme'); a.w(400); t0 = tit(); ric(); ok('profilo ricaricato: resta', tit() == t0, tit())
    a.S('Privacy'); a.w(500); t1 = tit(); ric(); ok('Privacy ricaricata: resta', tit() == t1 and t1 != t0, tit())
    back(); ok('indietro da Privacy: il profilo', tit() == t0, tit())
    a.S('~Come si fa'); a.S('~Aggiungere una medicina'); a.S('A cicli'); t2 = tit(); ric(); ok('guida ricaricata: resta', tit() == t2 and a.a.locator('.gu-passi').count() == 1, tit())
    back(); ok('indietro dalla guida: i casi', a.a.locator('.gu-passi').count() == 0 and 'In che caso' in testo() or 'IN CHE CASO' in testo())
    back(); ok('poi l’elenco', 'Cambiare una medicina' in testo())
    back(); ok('poi il profilo', tit() == t0, tit())
    back(); ok('poi l’app, dove si era', 'Percorsi' in scheda(), scheda())
    a.S('css:.hme'); a.w(400); a.S('Privacy'); a.S('Account'); a.S('css:.ges-torna'); a.w(700); ok('«torna al quadro» esce in un colpo', 'Percorsi' in scheda(), tit())
    # famiglie: finestre a passi
    a.S('css:.hchi'); a.S('~Chi vede la scheda'); a.w(500); t3 = tit(); a.S('~Invita qualcun altro'); a.S('Un familiare o un amico'); a.w(300); a.campi()[0].fill('x@esempio.it'); a.av(); t4 = tit()
    back(); ok('invito: un passo indietro, con ciò che era scritto', a.campi()[0].input_value() == 'x@esempio.it', tit())
    back(); ok('invito: torna a «Chi stai invitando»', 'Chi stai invitando' in tit(), tit())
    back(); ok('invito: torna a chi vede', tit() == t3, tit())
    ric(); ok('chi vede ricaricato: resta', tit() == t3, tit())
    back(); ok('poi l’app', 'Percorsi' in scheda() and a.a.locator('.cv-ov').count() == 0, tit())
    # pannelli e moduli
    a.scheda('Oggi'); a.S('Quadro clinico'); a.S('Colesterolo alto'); t5 = ora(); ric(); ok('scheda ricaricata: resta', ora() == t5, ora())
    back(); ok('indietro: il quadro clinico', 'Quadro clinico' in ora(), ora())
    back(); ok('indietro: la pagina', a.a.locator('.pn.on').count() == 0 and 'Oggi' in scheda())
    a.S('css:#fab'); a.S('C’è da fare'); a.S('Una visita'); a.campi()[0].fill('Prova'); a.av(); t6 = tit(); back(); ok('modulo: un passo indietro', a.campi() and a.campi()[0].input_value() == 'Prova', tit())
    ric(); ok('modulo ricaricato: si riapre', a.a.locator('.modal').count() == 1, tit())
    a.casa('Ada'); a.S('css:.hchi'); a.S('~Come si fa'); a.S('~Aggiungere una medicina'); a.S('A cicli'); ric(); ok('guida dal menu ricaricata: resta', a.a.locator('.gu-passi').count() == 1, tit())
    back(); back(); ok('indietro due volte: l’elenco', 'Cambiare una medicina' in testo(), tit())
    back(); ok('poi l’app', a.a.locator('.modal').count() == 0)
    # «?» sopra una scheda
    a.scheda('Cure'); a.S(a.a.locator('button', has_text='Ramipril').filter(has_text='ogni giorno').last); a.S('css:.pn-testa .pv-aiuto'); back(); ok('indietro chiude solo il «?»', a.a.locator('.tf-foglio').count() == 0 and 'Ramipril' in ora(), ora())
    back(); ok('poi la scheda', a.a.locator('.pn.on').count() == 0 and 'Cure' in scheda())
    # persona nuova e permesso
    a.S('css:.hchi'); a.S('~Segui un’altra persona'); a.w(400); a.S('~Per un familiare che decide da sé'); ric(); ok('nuova persona ricaricata: resta', 'Segui un’altra persona' in tit(), tit())
    a.S('~Per un familiare che decide da sé'); a.a.locator('#np-nome').fill('Franco'); a.a.locator('#np-cognome').fill('Esempio'); a.a.get_by_text('Non ha un codice fiscale italiano').click(); a.a.locator('#np-nato').fill('1950-05-20'); a.a.get_by_role('button', name='Mio padre').click(); a.a.locator('.acc-spunta input').check(); a.S('css:.acc-cta'); a.w(1800)
    ok('dopo «Aggiungi» si è nella sua scheda', 'Chiedi il permesso' in testo(), tit())
    a.S('Chiedi il permesso'); a.w(500); a.av(); t7 = tit(); back(); ok('permesso: un passo indietro', 'Chi decide' in tit() and tit() != t7, tit())
    ric(); ok('permesso ricaricato: resta', 'Chi decide' in tit(), tit())
    back(); ok('permesso: poi la scheda', a.a.locator('.cs-ov').count() == 0 and 'Chiedi il permesso' in testo(), tit())
    br.close()
print(f'\n{len(no)} non vanno'); sys.exit(1 if no else 0)
