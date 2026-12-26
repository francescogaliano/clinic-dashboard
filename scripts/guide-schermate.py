"""
I passi delle guide «Come si fa», con le schermate vere (scure e chiare) e il riquadro rosso su cosa toccare.

Ogni caso è UN percorso solo, dall'inizio alla fine: ogni passo parte dalla schermata lasciata da quello prima, perché è
questo programma a farli, uno dopo l'altro, nell'app vera. I testi stanno qui, accanto al gesto: se un passo dice «Voce»,
si tocca proprio quella, altrimenti il programma si ferma. Niente tocchi nascosti fra un passo e l'altro.
Scrive apps/web/src/clinica/guide-passi.json (i passi) e apps/web/public/guide/<tema>/<impronta>.webp (le schermate).
Titoli, casi, ricerca e scorciatoie stanno in apps/web/src/clinica/guide.ts.

  1. API:  cd apps/api, HOST_PUBBLICO=localhost:5173, il server di prova in test/ (database vuoto)
  2. web:  cd apps/web && npx vite --port 5173
  3. python3 scripts/guide-schermate.py [guida | guida/caso ...]      senza nomi: tutte, e toglie le schermate che non servono più
"""
import json, os, re, sys, traceback
from datetime import date, timedelta
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from guide_base import App, B, OUT, POSTA, sync_playwright
from guide_persone import prepara

PASSI = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'apps', 'web', 'src', 'clinica', 'guide-passi.json')
G: dict = {}
def guida(dove, chi='Ada'):
    def d(f): G[dove] = (f, chi); return f
    return d
def fra(n): return (date.today() + timedelta(days=n)).isoformat()
PDF = dict(mimeType='application/pdf', buffer=b'%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF')
RIGA = 'css:.pv-corpo .pv-r'
def riga(t): return f'css:.pv-corpo .pv-r:has-text("{t}")'
def menu_sotto(t): return f'css:nav button:has-text("{t}")'

# ------------------------------------------------------------------ inizi e fini in comune
def piu(a): a.T('Tocca il ＋ in basso a destra', 'c’è in ogni schermata', 'css:#fab')
def successo(a): piu(a); a.T('Tocca «È già successo»')
def dafare(a): piu(a); a.T('Tocca «C’è da fare»')
def perscheda(a): piu(a); a.T('Tocca «Qualcosa per la sua scheda»')
def nome(a): a.T('Tocca il nome in alto', 'si apre il menu della persona', 'css:.hchi')
def sotto(a, t): a.T(f'Tocca «{t}» in basso', '', menu_sotto(t))
def account(a): a.T('Tocca il cerchio in alto a destra', 'con la tua iniziale: è il tuo account', 'css:.hme'); a.w(400)
def in_oggi(a, che, t, s='', k=0): a.T(t, s, a.a.locator('.og-fermata', has_text=che).nth(k))
def salva(a, x='css:.pv-avanti', t='Ricontrolla e salva', s='prima di qui non si salva niente'): a.V(t, s, x)
def salta(a, t, s='', x=None): a.VA(t, s, x)
def carica_file(a, nome_, k='first'):
    getattr(a.a.locator('input[type=file]'), k).set_input_files(dict(name=nome_, **PDF)); a.w(900)


# ================================================================== per cominciare
def nuova(a, chi, t, chi_e, nome_, cosa=None, nato='1950-05-20', nomina=False):
    nome(a); a.T('Tocca «Segui un’altra persona»'); a.w(300); a.T(f'Scegli «{chi}»')
    x = a.a.locator('#np-nome'); x.fill(nome_); a.a.locator('#np-cognome').fill('Esempio'); a.a.get_by_text('Non ha un codice fiscale italiano').click(); a.a.locator('#np-nato').fill(nato); a.w(200)
    if cosa: a.a.get_by_role('button', name=cosa).click()
    a.V(t, 'nome, cognome, codice fiscale' + (', e chi è per te' if cosa else ''), x, 'scrivi qui')
    if nomina: a.T('Più in basso, tocca cosa sei', '', 'Amministratore di sostegno'); e = a.a.locator('#np-estremi'); e.fill('Tribunale di prova, n. 12 del 2024'); a.V('Scrivi gli estremi della nomina', 'tribunale, numero e anno', e, 'scrivi qui')
    if chi == 'Per me': a.T('Tocca «Avanti»', '', 'css:.acc-cta'); a.w(1500); return
    a.a.locator('.acc-spunta input').check(); a.w(200); a.T('Metti la spunta e tocca «Aggiungi»', chi_e, 'css:.acc-cta'); a.w(1500)
    a.T('Tocca «Chiedi il permesso»', 'finché non c’è, la scheda contiene solo i dati anagrafici'); a.w(500)

@guida('persona/io')
def _(a):
    nuova(a, 'Per me', 'Scrivi i tuoi dati', '', 'Laura'); c = a.a.locator('.cs-check input'); a.V('Leggi cosa conserva Quadro', 'dove, e chi lo vede', '~Ultimo passo', 'leggi qui', False)
    c.check(); a.w(200); a.V('In fondo metti la spunta e tocca «Attiva la mia scheda»', 'da qui la scheda è attiva', '~Attiva la mia scheda')
def dase(a, n='Franco', nato='1950-05-20'): nuova(a, 'Per un familiare che decide da sé', 'Scrivi i suoi dati', '', n, 'Mio padre', nato); a.VA('Lascia scelto che decide da sé', '', '~, da sé')
@guida('persona/email')
def _(a):
    dase(a); a.TA('Scegli «Con un codice sulla sua email»', 'il codice arriva a lui, non a te'); a.T('Passagli il telefono: legge e tocca «Ho letto: avanti»', 'con calma, le lettere si ingrandiscono con Aa+')
    e = a.a.locator('.cs-campo').first; e.fill('franco@esempio.it'); a.w(200); a.T('Scrivi la sua email e tocca «Mandami il codice»', '', '~Manda'); a.w(700)
    c = a.a.locator('.cs-codice'); c.fill(a.codice('franco@esempio.it')); a.w(200); a.V('Scrive le 6 cifre, poi «Do il permesso»', 'la scheda si attiva subito', '~Do il permesso')
@guida('persona/firma')
def _(a):
    dase(a, 'Bruno', '1948-03-02'); a.TA('Scegli «Firmando col dito»', 'sul tuo telefono, con te accanto'); a.T('Passagli il telefono: legge e tocca «Ho letto: avanti»'); a.VA('Scegliete chi può vedere la scheda', 'chi è spuntato la vede')
    b = a.a.locator('.cs-firma canvas').bounding_box(); a.a.mouse.move(b['x'] + 40, b['y'] + 60); a.a.mouse.down(); [a.a.mouse.move(b['x'] + 40 + i * 9, b['y'] + 60 + (18 if i % 2 else -18)) for i in range(20)]; a.a.mouse.up()
    a.V('Firma col dito nel riquadro', 'se viene male, «cancella» e rifà', a.a.locator('.cs-firma canvas'), 'firma qui'); a.V('Sotto, fotografa la sua carta d’identità', 'poi la spunta e «Salva il permesso»', '~Fotografa la carta')
@guida('persona/modulo')
def _(a):
    dase(a, 'Carlo', '1951-09-14'); a.TA('Scegli «Con il modulo firmato»'); a.V('Tocca «Scarica e stampa»', 'il nome è già scritto. Lui firma a penna'); a.V('Quando torna firmato, «Fotografa o carica»', 'poi la spunta e «Salva il permesso»')
@guida('persona/figlio')
def _(a):
    nuova(a, 'Per mio figlio minorenne', 'Scrivi i suoi dati', 'dichiari di essere il genitore', 'Nina', 'Mia figlia', '2018-04-10'); a.VA('Lascia scelto «Un rappresentante legale»', 'sei tu', '~Un rappresentante legale')
    a.V('Metti la spunta «Sono il genitore»', 'non serve la nomina di un giudice'); a.V('Tocca «Scarica e stampa»', 'è il modulo da firmare'); a.V('Firmalo, poi «Fotografa o carica»', 'e in fondo «Salva il permesso»')
@guida('persona/tutore')
def _(a):
    nuova(a, 'Per chi rappresento legalmente', 'Scrivi i suoi dati', '', 'Pia', 'Mia madre', '1946-02-10', True); a.VA('Lascia scelto «Un rappresentante legale»', 'sei tu', '~Un rappresentante legale')
    a.V('Tocca «Scarica e stampa»', 'è il modulo da firmare'); a.V('Firmalo, poi «Fotografa o carica»'); a.V('Aggiungi «La copia del provvedimento»', 'poi la spunta e «Salva il permesso»')

for k, v, s_ in [('anziana', 'Una persona anziana', 'il verde vuol dire accesa'), ('tumore', 'In cura per un tumore', 'se la terapia è a cicli, accendi anche quella'), ('bambino', 'Un bambino o una bambina', ''), ('disabilita', 'Disabilità o bisogni complessi', ''),
                 ('cronico', 'Una malattia che dura nel tempo', ''), ('cicli', 'Terapie a cicli', '')]:
    def segui(a, v=v, s_=s_): nome(a); a.T('Tocca «Cosa segui»'); a.V(f'Accendi «{v}»', s_)
    G[f'segui/{k}'] = (segui, 'Leo' if k == 'anziana' else 'Ada')
@guida('segui/cambiare')
def _(a): nome(a); a.T('Tocca «Cosa segui»'); a.V('Tocca quella accesa per spegnerla', 'e accendi quelle che servono, anche più di una', 'Una persona anziana')

@guida('oggi/leggere')
def _(a): a.V('In alto, cosa è in ritardo, cosa è oggi, cosa arriva', '', a.a.get_by_text('in ritardo', exact=True).first.locator('xpath=../..'), 'guarda qui', False); in_oggi(a, 'visita', 'Tocca una cosa sulla linea', 'sotto compare la sua scheda'); a.V('Da qui la segni fatta o la apri', '', 'Segna fatto', 'le azioni')
@guida('oggi/veloce')
def _(a):
    f = a.a.locator('.og-fermata', has_text='visita').first; a.V('Tieni premuto su una cosa della linea', 'un secondo', f, 'tieni premuto'); a.lungo(f); a.V('Scegli cosa fare', 'cambiare giorno, collegare, dire com’è andata', '~Com’è andata?', 'le azioni')
@guida('oggi/calendario')
def _(a): a.T('Tocca «Apri il calendario»'); a.V('Tocca un giorno per vedere cosa c’è', '', 'css:.mese-c.piena')
@guida('ai')
def _(a): piu(a); a.T('Tocca «Da un documento, con l’AI»', 'è la prima voce'); a.V('Per ora trovi questo avviso', 'intanto carica il documento e scrivi a mano', '~Non è ancora attiva', 'guarda qui', False)


# ================================================================== visite ed esami
def dopo_quando(a, testo='Vista stabile, occhiali da cambiare.'):
    a.TA('Chi l’ha fatta', 'uno dei tuoi medici, uno nuovo, o «Non lo so»', 'Non lo so'); a.VA('Dove va nella storia', 'Quadro propone il posto. Se va bene, avanti', 'css:.pv-frase')
    a.CA('Cosa ha detto', 'a parole tue. Si può saltare', testo); a.VA('Cosa ha deciso', 'medicine, esami, controlli: poi te li chiede uno per uno', RIGA)
    while 'Ricontrolla' not in str(a.titolo()): a.VA(a.titolo()[0].replace('\n', ' '), 'se non serve, salta')
    salva(a)
def visita_inizio(a, che='Visita dall’oculista'): successo(a); a.T('Tocca «Una visita»'); a.CA('Scrivi che visita era', 'oppure sceglila fra quelle sotto', che)
@guida('visita/ambulatorio')
def _(a): visita_inizio(a); a.TA('Quando', 'oggi, ieri o un altro giorno', 'Ieri'); dopo_quando(a)
@guida('visita/mese')
def _(a): visita_inizio(a); a.T('Tocca «Non ricordo il giorno»'); a.TA('Scegli il mese', 'per uno più lontano, «Più indietro»', '~novembre 2026'); dopo_quando(a)
@guida('visita/telefono')
def _(a): successo(a); a.T('Tocca «Ho sentito il medico»'); a.TA('Come l’hai sentito', 'telefono, messaggio, email, video', 'Al telefono'); a.TA('Quando', 'oggi, ieri o un altro giorno', 'Oggi'); a.vai_in_fondo()
@guida('visita/ospedale')
def _(a): successo(a); a.T('Tocca «Pronto soccorso»', 'o «Ricovero», o «Un intervento»: sono lì sotto'); a.CA('Scrivi per cosa', '', 'Caduta in casa'); a.TA('Quando', '', 'Ieri'); a.vai_in_fondo()

def dafare_inizio(a): dafare(a); a.T('Tocca «Una visita»'); a.CA('Scrivi che visita è', 'oppure sceglila fra quelle sotto', 'Visita dal dermatologo')
@guida('visitadafare/fissata')
def _(a): dafare_inizio(a); a.T('Tocca «È già fissata»'); a.CA('Scrivi il giorno e l’ora', '', [fra(30), '10:30']); a.vai_in_fondo()
@guida('visitadafare/prenotare')
def _(a): dafare_inizio(a); a.T('Tocca «Da prenotare»'); a.TA('Entro quando', 'un mese, tre, sei, o la data che vuoi', '~Entro 3 mesi'); a.vai_in_fondo()
@guida('visitadafare/nonso')
def _(a): dafare_inizio(a); a.TA('Tocca «Non si sa ancora»'); a.vai_in_fondo()
@guida('visitadafare/prenotata')
def _(a): in_oggi(a, 'visita', 'In Oggi, tocca la visita da prenotare', 'quella con il cerchio tratteggiato', 1); a.T('Tocca «Ho prenotato»'); a.CA('Scrivi il giorno e l’ora, poi Salva', '', [fra(40), '09:30'], avanti=False)

def esame_inizio(a, v, che): dafare(a); a.T(f'Tocca «{v}»'); a.CA('Scrivi quale', 'come sulla ricetta, anche più di uno', che)
@guida('esame/analisi')
def _(a): esame_inizio(a, 'Analisi', 'Emocromo'); a.T('Tocca «Da prenotare»', 'o «È già fissata», se hai il giorno'); a.VA('Entro quando', 'se c’è la ricetta, «Lo dice la ricetta» calcola il termine', '~Lo dice la ricetta'); a.vai_in_fondo()
@guida('esame/strumentale')
def _(a): esame_inizio(a, 'Un esame strumentale', 'Ecografia all’addome'); a.T('Tocca «Da prenotare»', 'o «È già fissata», se hai il giorno'); a.VA('Entro quando', 'se c’è la ricetta, «Lo dice la ricetta» calcola il termine', '~Lo dice la ricetta'); a.vai_in_fondo()
def apri_visita(a): in_oggi(a, 'visita', 'In Oggi, tocca la visita'); a.T('Tocca «Apri ›»'); a.T('In fondo, tocca «Apri e cambia»')
@guida('esame/porta')
def _(a): apri_visita(a); a.T('Tocca «Una cosa da fare prima»'); a.V('Scegli «Un esame»', 'poi le stesse domande di un esame da fare. Resta legato alla visita')

def segna(a): in_oggi(a, 'esame', 'In Oggi, tocca la visita o l’esame'); a.T('Tocca «Segna fatto»')
@guida('andata/fatta')
def _(a): segna(a); a.T('Tocca «Fatto oggi»', 'o un altro giorno, dalle voci sotto'); a.V('C’è già il referto?', 'se sì lo metti adesso, se no te lo segna fra le cose che mancano', '~Sì, lo metto adesso', 'scegli')
@guida('andata/rimandata')
def _(a): segna(a); a.T('Tocca «È rimandato»'); a.dice(300); a.V('Hai già il giorno nuovo?', 'se no, torna fra le cose da prenotare', '~Ho già il giorno nuovo', 'scegli')
@guida('andata/mai')
def _(a): segna(a); a.T('Tocca «Non si farà più»'); a.V('Scegli il motivo, poi salva', 'si può sempre rimettere da fare', RIGA, 'scegli')
@guida('andata/sbaglio')
def _(a): apri_visita(a); a.V('In fondo, tocca «Elimina»', 'per 30 giorni si può rimettere')

def archivio(a, t, x): sotto(a, 'Archivio'); a.T(t, '', '~' + x)
def esito(a): archivio(a, 'Tocca l’esame', 'Radiografia del polso destro'); a.T('Tocca «esito»', 'è fra le cose che mancano', '~esito ›')
@guida('esito/referto')
def _(a): esito(a); a.T('Tocca «È arrivato: carico il referto»'); a.V('Fotografalo o scegli il file', 'foto, PDF o Word. È già legato all’esame', '~Fotografa o scegli') ; carica_file(a, 'referto-radiografia.pdf', 'last'); a.V('Controlla e tocca «Avanti»', 'poi il nome e la data, e salvi', a.avanti())
@guida('esito/parole')
def _(a): esito(a); a.T('Tocca «La conclusione, a parole»'); a.dice(300); a.CA('Scrivila com’è in fondo al referto', '', 'Frattura consolidata.', avanti='mostra')
@guida('esito/portale')
def _(a): esito(a); a.V('Tocca «Arrivato, niente da caricare»')
@guida('esito/mai')
def _(a): esito(a); a.V('Tocca «Non arriverà»', 'Quadro smette di chiedertelo')
def valori_ref(a):
    archivio(a, 'Tocca l’esame', 'Prelievo di controllo'); a.T('Tocca «＋ Valore»', '', '~＋ Valore'); c = a.campi(); a.CA('Nome, numero e unità', 'copiali come sono stampati', ['Emoglobina', '13,2', 'g/dL'], avanti=False); a.V('Un altro? «+ un valore»', 'quando hai finito, salva', '~+ un valore')
G['esito/valori'] = (valori_ref, 'Ada'); G['valore/referto'] = (valori_ref, 'Ada')
@guida('esito/nuovo')
def _(a): successo(a); a.T('Tocca «Analisi»', 'o «Un esame strumentale»'); a.CA('Scrivi quale', '', 'Emocromo'); a.TA('Quando è stato fatto', 'il giorno dell’esame, non quello del referto', 'Ieri'); a.vai_in_fondo()

def prepara_(a): apri_visita(a); a.T('Tocca «Prepararsi»')
@guida('prepararsi/portare')
def _(a): prepara_(a); a.T('Tocca «Da portare»'); a.dice(200); salva(a, a.av_c(), 'Scegli dall’archivio o scrivi, poi conferma', 'e in fondo «Salva»')
@guida('prepararsi/domande')
def _(a): prepara_(a); a.T('Tocca «Da chiedere»'); a.CA('Scrivi le domande', 'poi conferma, e in fondo «Salva»', 'Serve cambiare la dose?', avanti=False)
@guida('prepararsi/accompagna')
def _(a): prepara_(a); a.T('Tocca «Chi accompagna»'); a.dice(200); a.V('Scegli chi va', 'poi conferma, e in fondo «Salva»', RIGA, 'scegli')
@guida('prepararsi/digiuno')
def _(a): prepara_(a); a.T('Tocca «Preparazione»'); a.dice(200); a.V('Copiala dal foglio del centro', 'poi conferma, e in fondo «Salva»', RIGA, 'scegli')
@guida('prepararsi/foglio')
def _(a): apri_visita(a); a.T('Tocca «Il foglio da portare»'); a.V('Tocca «Stampa»', 'o salvalo come PDF')
@guida('prepararsi/riepilogo')
def _(a): in_oggi(a, 'visita', 'In Oggi, tocca la visita'); a.T('Tocca «Riepilogo per il medico»'); a.V('Mostralo, oppure «Stampa»', 'o «Condividi»')


# ================================================================== medicine e cure
def cura(a):
    piu(a); a.T('Tocca «Una medicina o una medicazione»'); a.T('Tocca «A casa»', 'per quelle fatte in ospedale c’è un’altra guida')
    a.CA('Scrivi il nome', 'com’è scritto sulla scatola', 'Medicina di prova compresse'); a.VA('In cosa si conta', 'compresse, gocce, pomata: spesso è già scelto', 'Compresse')
def fine_cura(a, orari=True):
    if orari: a.VA('Quando nella giornata, e quanta', 'mattina, pranzo, sera, o un orario preciso', 'Mattina')
    while a.a.get_by_text('Salva la cura').count() == 0 or not a.el('Salva la cura').is_visible():
        t = a.titolo()[0] if a.titolo() else ''; x = a.strato().inner_text()
        if re.search('quando la prende|Da quando|quando\\?', x) and any(y.is_visible() for y in a.a.get_by_text('Da oggi', exact=True).all()): a.VA('Da quando', 'e fino a quando, se c’è una fine', 'Da oggi')
        elif 'visita' in x and a.a.locator('.modal button:has-text("visita")').count(): a.VA('Chi l’ha decisa', 'la visita, se è in Quadro. Si può saltare', 'css:.modal button:has-text("visita")', 'scegli')
        else: a.VA('Quante ne restano', 'se lo scrivi, ti avvisa prima che finiscano. Si può saltare')
    a.V('Ricontrolla e tocca «Salva la cura»')
@guida('medicina/giorno')
def _(a): cura(a); a.TA('Scegli «Ogni giorno»'); fine_cura(a)
@guida('medicina/giorni')
def _(a): cura(a); a.T('Scegli «Alcuni giorni della settimana»'); a.S('Lun'); a.TA('Tocca i giorni', 'quelli accesi sono i giorni in cui si prende', 'Gio', 'uno o più'); fine_cura(a)
@guida('medicina/settimana')
def _(a): cura(a); a.T('Scegli «Ogni settimana»'); a.TA('Tocca il giorno', '', 'Mer'); fine_cura(a)
@guida('medicina/tot')
def _(a): cura(a); a.T('Scegli «Ogni tot giorni»'); a.CA('Scrivi ogni quanti giorni', '', '3'); fine_cura(a)
@guida('medicina/cicli')
def _(a): cura(a); a.T('Scegli «A cicli»'); a.CA('Scrivi quanti giorni sì e quanti no', 'per esempio 21 sì e 7 no', ['21', '7']); fine_cura(a)
@guida('medicina/mese')
def _(a): cura(a); a.T('Scegli «Ogni mese»'); a.CA('Scrivi il giorno del mese', '', '15'); fine_cura(a)
@guida('medicina/legata')
def _(a): cura(a); a.T('Scegli «Legata a un’altra cura»'); a.T('A quale', '', 'Ramipril'); a.TA('Quanti giorni dopo', '', '2 giorni dopo'); fine_cura(a)
@guida('medicina/volta')
def _(a): cura(a); a.TA('Scegli «Una volta sola»', 'il giorno lo scegli fra poco'); fine_cura(a)
@guida('medicina/bisogno')
def _(a): cura(a); a.T('Scegli «Solo al bisogno»'); a.T('Quando serve', 'con le parole del medico', 'ha dolore'); a.TA('Quante al massimo', 'come ha detto il medico, o «non è scritto»', '2 al giorno'); fine_cura(a, False)

def apri_cura(a):
    sotto(a, 'Cure'); a.T('Tocca la medicina', '', a.a.locator('button', has_text='Ramipril').filter(has_text='ogni giorno').last)
AV = 'css:.tf-ov .ds-salva, .tf-ov .pv-avanti'
@guida('cambiamedicina/dose')
def _(a):
    apri_cura(a); a.T('Tocca «Cambia la dose»'); a.TA('Scegli «La dose»'); a.VA('In cosa si conta', 'di solito resta la stessa: vai avanti', '~quella di adesso'); p1 = 'css:.tf-ov button:text-is("+")'; [a.S(p1) for _ in range(4)]
    a.VA('Metti la quantità nuova', 'con − e +', p1, 'più o meno'); a.VA('Da quando vale', 'anche da un giorno futuro', 'Da domani', 'scegli'); a.V('Ricontrolla e salva', 'vedi il prima e il dopo', AV)
@guida('cambiamedicina/ritmo')
def _(a):
    apri_cura(a); a.T('Tocca «Cambia la dose»', 'è la stessa voce anche per i giorni e gli orari'); a.TA('Scegli «Il ritmo o gli orari»'); a.VA('In cosa si conta', 'di solito resta la stessa: vai avanti', '~quella di adesso'); a.VA('Per cambiare i giorni, «cambia il ritmo»', 'se cambia solo l’ora, vai avanti'); a.TA('Tocca il momento nuovo', 'tocca anche quello vecchio, per toglierlo', 'Sera')
    while not (a.a.get_by_text('Da domani', exact=True).count() and a.el('Da domani').is_visible()): a.VA('Quanta ogni volta', 'se non cambia, avanti')
    a.VA('Da quando vale', '', 'Da domani', 'scegli'); a.V('Ricontrolla e salva', '', AV)
@guida('cambiamedicina/smette')
def _(a): apri_cura(a); a.T('Tocca «Ha smesso di prenderla»'); a.V('Il giorno e il motivo, poi «Sospendi»', 'resta nella storia e si può riprendere')
@guida('cambiamedicina/errore')
def _(a): apri_cura(a); a.T('In fondo, tocca «Apri e cambia»'); a.V('Tocca la riga sbagliata e correggi', 'nome, dose, giorno di inizio, quante ne restano', 'Come si prende')
@guida('dose')
def _(a):
    a.T('In Oggi, tocca «Medicine di oggi»', 'dice quante ne mancano', 'css:#og-medicine'); a.T('Tocca la medicina presa', 'il cerchio diventa verde', a.a.locator('button').filter(has_text='Atorvastatina').filter(has_text='1 compressa').last)
    a.T('Hai sbagliato? Tocca «Annulla»', 'compare in basso, subito dopo')

def terapia(a, g='Chemioterapia'): piu(a); a.T('Tocca «Una medicina o una medicazione»'); a.T('Tocca «In ospedale, a cicli»'); a.TA('Che terapia è', '', g)
def fine_terapia(a):
    a.CA('I farmaci, ricopiati dalla lettera', 'si può saltare', 'Come scritto nella lettera del reparto'); a.VA('Chi l’ha decisa e dove si fa', 'anche chi accompagna', RIGA, 'scegli'); a.VA('Cosa fare prima di ogni seduta', 'per esempio gli esami del sangue', '~Esami del sangue', 'scegli'); a.V('Ricontrolla e salva', 'le date sono una previsione: vale quella dell’ospedale', 'css:.pv-avanti')
@guida('ospedale/uno', 'Marta')
def _(a): terapia(a); a.T('Scegli «Un giorno ogni tanto»'); a.CA('Ogni quanti giorni, quanti cicli, da quando', 'copiali dalla lettera', ['21', '4', fra(20)]); fine_terapia(a)
@guida('ospedale/piu', 'Marta')
def _(a): terapia(a); a.T('Scegli «Più giorni in ogni ciclo»'); a.CA('Quanto dura il ciclo, e in quali giorni', 'per esempio 21 giorni, nei giorni 1 e 8. Poi quanti cicli e da quando', ['21', '1, 8', '4', fra(20)]); fine_terapia(a)
@guida('ospedale/feriali', 'Marta')
def _(a): terapia(a, 'Radioterapia'); a.T('Scegli «Tutti i giorni feriali»'); a.CA('Quante sedute, e da quando', '', ['25', fra(20)]); fine_terapia(a)
@guida('ospedale/volta', 'Marta')
def _(a): terapia(a); a.T('Scegli «Lo decidono di volta in volta»'); a.CA('Scrivi il primo giorno', 'gli altri quando li sai', [None, fra(20)]); fine_terapia(a)
def rinvia(a): sotto(a, 'Cure'); a.T('Tocca la terapia', '', 'Chemioterapia'); a.T('Tocca «È rinviata»')
def dopo_rinvio(a):
    a.TA('Cosa fanno i cicli dopo', 'si spostano, restano, o non lo sai', RIGA, 'scegli')
    a.T('Esami, medicine, chi accompagna: toccali uno per uno', 'niente si sposta da solo', '~Esami del sangue'); a.TA('Scegli cosa succede', 'se non lo sai, «Non lo so, lo chiedo»', RIGA, 'scegli'); a.dice(200); a.V('Fai lo stesso con gli altri, poi vai avanti e salva', '', a.av_c())
@guida('rinvio/so', 'Marta')
def _(a): rinvia(a); a.T('Tocca «So il nuovo giorno»'); a.CA('Scrivi il giorno', '', fra(16)); dopo_rinvio(a)
@guida('rinvio/nonso', 'Marta')
def _(a): rinvia(a); a.TA('Tocca «Non lo so ancora»', 'resta «da fissare» finché l’ospedale lo dice'); dopo_rinvio(a)

def sintomo(a, quando='Quando'): successo(a); a.T('Tocca «Un sintomo o un episodio»', 'è in fondo all’elenco'); a.CA('Scrivi cosa è successo', 'con parole tue', 'Mal di testa forte'); a.T(quando, '', 'Oggi')
def fine_sintomo(a, vera=False):
    a.VA('Di quale diagnosi, se lo sai', 'va nel suo diario, da mostrare al medico. Si può saltare', RIGA); a.V('Ricontrolla e salva', '', 'Salva')
@guida('sintomo/finito')
def _(a): sintomo(a); a.TA('Quanto è durato', '', 'Qualche ora'); a.TA('Cosa hai fatto', 'una medicina, un rimedio, il medico, o niente', 'Niente'); fine_sintomo(a)
@guida('sintomo/medicina')
def _(a): sintomo(a); a.TA('Quanto è durato', '', 'Qualche ora'); a.T('Tocca «Una medicina o una medicazione»'); a.TA('Scegli quale', 'per una che non c’è, l’ultima voce', 'Ramipril'); fine_sintomo(a)
@guida('sintomo/corso')
def _(a): sintomo(a, 'Quando è cominciato'); a.TA('Tocca «È ancora in corso»'); a.TA('Cosa hai fatto', '', 'Niente'); fine_sintomo(a); a.S('Salva'); a.w(900)
@guida('sintomo/come')
def _(a): archivio(a, 'Tocca il sintomo', 'Mal di testa forte'); a.T('Tocca «Aggiorna come va»'); a.V('Scegli: meglio, uguale, peggio', 'e in fondo salva', '~Meglio', 'scegli')
@guida('sintomo/chiudi')
def _(a): archivio(a, 'Tocca il sintomo', 'Mal di testa forte'); a.T('Tocca «È finito»'); a.dice(300); a.V('Controlla il giorno, poi salva', 'resta nel diario', a.a.locator('.tf-foglio button, .modal button').last)


# ================================================================== percorsi
def percorso(a, t='Tocca il nome del percorso', n='Cuore e pressione'): sotto(a, 'Percorsi'); a.T(t, '', n)
@guida('percorsi')
def _(a): sotto(a, 'Percorsi'); a.T('Tocca il nome di un percorso', 'ogni linea è una storia: la visita, gli esami che ha chiesto, la visita dopo', 'Cuore e pressione'); a.T('Ogni riga è un passo: toccane uno', 'vanno dal primo a oggi', '~Esami del sangue'); a.V('Da qui lo apri, o lo sposti', '', '~collega, sposta o stacca', 'le azioni')
def collega(a): archivio(a, 'Tocca la visita o l’esame', 'Ecografia del cuore'); a.T('Tocca «collega, sposta o stacca»')
CONF = 'com’era sopra, come diventa sotto'
def fino_conferma(a):
    for _ in range(4):
        t = a.avanti().inner_text().strip()
        if not re.match('Avanti|Salta|Va bene', t): break
        a.VA('Il passo dopo è già giusto: vai avanti' if _ == 0 else 'Vai avanti', 'se vuoi, qui aggiungi o togli')
    a.V(f'Guarda come diventa, poi «{t}»', CONF, a.avanti())
@guida('cambiapercorso/collegare')
def _(a): collega(a); a.T('Scegli «Collegarlo»'); a.TA('Cosa c’è prima', 'anche più di uno, anche di un altro percorso', '~Esami del sangue'); fino_conferma(a)
@guida('cambiapercorso/spostare')
def _(a): collega(a); a.T('Scegli «Spostarlo»'); a.T('Apri l’altro percorso', '', 'Polso destro'); a.TA('Tocca il passo che viene prima', '', '~Visita dall’ortopedico'); fino_conferma(a)
@guida('cambiapercorso/staccare')
def _(a): collega(a); a.T('Scegli «Staccarlo»'); a.VA('Con il segno, ciò da cui si stacca', 'togli il segno a ciò a cui deve restare attaccato', a.strato().locator('button', has_text='Prima visita dal cardiologo').last); fino_conferma(a)
def altro(a): percorso(a, 'Tocca uno dei due'); a.T('In fondo, «Collega a un altro percorso»'); a.T('Scegli l’altro', '', 'Polso destro')
@guida('cambiapercorso/unire')
def _(a): altro(a); a.TA('Scegli «Sono lo stesso percorso»'); a.V('Scegli il nome, poi «Unisci i due percorsi»', 'per 30 giorni si può separare di nuovo')
@guida('cambiapercorso/comune')
def _(a): altro(a); a.TA('Scegli «Restano due, ma hanno un passo in comune»', '', '~Restano due'); a.V('Tocca il passo in comune', '', 'css:.tf-riga:not(.cp-nuovo) >> nth=-1', 'scegli')
@guida('cambiapercorso/riaprire')
def _(a): sotto(a, 'Percorsi'); a.T('Più in basso, tocca «Chiusi»', '', '~Chiusi ·'); a.T('Tocca il percorso', '', 'Polso destro'); a.T('In fondo, «Riapri il percorso»'); a.w(900)
@guida('cambiapercorso/chiudere')
def _(a): percorso(a, 'Tocca il percorso', 'Polso destro'); a.T('In fondo, «Il percorso è concluso»', 'la voce c’è quando non restano cose da fare'); a.w(800)
@guida('doppione')
def _(a): archivio(a, 'Tocca una delle due', 'Esami del sangue'); a.T('In fondo, tocca «Altro»'); a.T('Tocca «È un doppione»'); a.V('Scegli l’altra, poi unisci', 'documenti e valori finiscono insieme', '~Prelievo di controllo')


# ================================================================== documenti e valori
def carica(a, f):
    perscheda(a); a.T('Tocca «Un documento»'); a.V('Tocca «Fotografa o scegli un file»', 'foto, PDF o Word'); carica_file(a, f); a.VA('Eccolo: vai avanti', 'puoi aggiungere altre pagine', f)
def fine_documento(a, n):
    a.CA('Come lo chiami', 'e la data, se serve', n)
    while not (a.a.get_by_text('Carica', exact=True).count() and a.el('Carica').is_visible()): a.VA(a.titolo()[0].replace('\n', ' '), 'se non serve, salta')
    a.V('Ricontrolla e tocca «Carica»')
@guida('documento/referto')
def _(a): carica(a, 'referto-cuore.pdf'); a.VA('Che documento è', 'spesso è già scelto', RIGA + '.on'); a.TA('Di quale visita o esame', 'così lo ritrovi lì', RIGA); fine_documento(a, 'Referto del cardiologo'); a.S('Carica'); a.w(1200)
@guida('documento/ricetta')
def _(a): carica(a, 'impegnativa.pdf'); a.VA('Che documento è', 'spesso è già scelto', RIGA + '.on'); a.TA('Per quale esame o visita', 'quelli da fare vengono prima', '~Prelievo di controllo'); fine_documento(a, 'Impegnativa per il prelievo')
@guida('documento/tessera')
def _(a):
    carica(a, 'tessera.pdf'); a.TA('Che documento è', '', 'Esenzione'); a.TA('Tocca «A niente: sta da solo»'); c = a.campi(); c[0].fill('Esenzione per reddito'); c[-1].fill(fra(300)); a.w(200); a.VA('Il nome, e fino a quando vale', 'nell’elenco vedi quando sta per scadere', c[-1], 'scrivi qui')
    while not (a.a.get_by_text('Carica', exact=True).count() and a.el('Carica').is_visible()): a.VA(a.titolo()[0].replace('\n', ' '), 'se non serve, salta')
    a.V('Ricontrolla e tocca «Carica»')
def documento_(a): sotto(a, 'Archivio'); a.T('In alto, tocca «Documenti»', '', 'css:button:has-text("Documenti")'); a.T('Tocca il documento', '', '~Referto del cardiologo')
@guida('cambiadocumento/nome')
def _(a): documento_(a); a.T('Tocca «Cambia nome, tipo o data»'); a.T('Tocca «I suoi dati»', 'per il tipo, «Che cos’è»'); a.CA('Cambia il nome o la data, poi conferma', '', 'Referto del cardiologo, dicembre', avanti=False)
@guida('cambiadocumento/diche')
def _(a): documento_(a); a.T('Tocca «Cambia nome, tipo o data»'); a.T('Tocca «Di che cosa»'); a.V('Scegli la visita o l’esame giusto, poi conferma', '', RIGA, 'scegli')
@guida('cambiadocumento/file')
def _(a): documento_(a); a.V('Tocca «Sostituisci il file» e scegli quello nuovo'); carica_file(a, 'referto-nuovo.pdf', 'last'); a.V('Di’ perché lo cambi', 'con «È un rinnovo» il vecchio resta fra le versioni', '~È un rinnovo', 'scegli')
@guida('cambiadocumento/elimina')
def _(a): documento_(a); a.V('Tocca «Elimina il documento»', 'per 30 giorni si può rimettere')
@guida('valore/uno')
def _(a): perscheda(a); a.T('Tocca «Un valore»'); a.TA('Cosa hai misurato', '', 'La pressione'); a.CA('Scrivi i numeri', 'come sul display', ['130', '80']); a.TA('Quando', '', 'Adesso'); a.VA('Dove, se vuoi', '', 'A casa', 'scegli'); salva(a)
@guida('valore/correggere')
def _(a):
    sotto(a, 'Valori'); a.T('Tocca il valore', '', 'Glicemia'); a.T('Tocca la misura', '', a.strato().locator('button', has_text=(date.today() - timedelta(days=44)).strftime('%d/%m/%Y')).last); a.T('Tocca il numero sbagliato', '', a.strato().locator('button', has_text='Glicemia').last); a.V('Correggi, poi «Salva la correzione»', 'da qui si può anche togliere')
@guida('diagnosi/nuova')
def _(a):
    perscheda(a); a.T('Tocca «Una diagnosi già nota»'); a.campi()[0].fill('Artrosi del ginocchio'); a.w(300); a.V('Scrivi il nome', 'con le parole del medico', a.campi()[0], 'scrivi qui'); a.TA('Come l’ha detta il medico', 'sicura, un sospetto, o da escludere', 'Sicura')
    a.VA('In quale visita', 'si può saltare', RIGA, 'scegli')
    while 'parte del corpo' not in str(a.titolo()): a.VA(a.titolo()[0].replace('\n', ' '), 'se non lo sai, salta')
    a.TA('Che parte del corpo', '', riga('Ossa')); a.TA('Com’è adesso', '', 'In corso')
    while 'icontrolla' not in str(a.titolo()) and not any(y.is_visible() for y in a.a.get_by_text('Salva', exact=True).all()): a.VA(a.titolo()[0].replace('\n', ' '), 'se non serve, salta')
    a.V('Ricontrolla e salva', '', 'Salva')
def quadro(a): a.T('In Oggi, tocca «Quadro clinico»'); a.T('Tocca la diagnosi', '', 'Colesterolo alto')
@guida('diagnosi/medicine')
def _(a): quadro(a); a.T('Tocca «Collega una cura»'); a.dice(400); a.V('Scegli la medicina', '', '~Ramipril', 'scegli')
@guida('diagnosi/referti')
def _(a): quadro(a); a.T('Tocca «Collega un referto»', 'vale per visite ed esami'); a.dice(400); a.V('Scegli la visita o l’esame', '', '~Prelievo di controllo', 'scegli')
@guida('diagnosi/passata')
def _(a): quadro(a); a.T('In fondo, «Apri e cambia»'); a.T('Tocca «Com’è adesso»'); a.T('Scegli «Passata»'); a.TA('Quando è passata', 'anche più o meno', 'Adesso'); a.V('Ricontrolla e salva', '', a.avanti())


# ================================================================== con la famiglia
def chivede(a): nome(a); a.T('Tocca «Chi vede la scheda»')
def invita(a): chivede(a); a.T('Tocca «Invita qualcun altro»')
def invito(a, puo, s):
    a.CA('Scrivi la sua email', 'entra con un codice, senza password', 'sorella@esempio.it'); a.VA('Quali schede vede', 'le altre non sa che ci sono', RIGA, 'scegli'); a.TA(f'Scegli «{puo}»', s)
    while 'Manda' not in a.avanti().inner_text():
        t = a.titolo()[0].replace('\n', ' '); t = 'Chi è per questa persona' if t.startswith('Chi è ') else t; a.VA(t, 'se non serve, vai avanti', RIGA, 'scegli') if a.strato().locator('.pv-corpo .pv-r').count() else a.VA(t, 'se vuoi, poi vai avanti')
    a.V('Tocca «Manda l’invito»', 'vale 7 giorni', 'css:.pv-avanti')
@guida('famiglia/amico')
def _(a): invita(a); a.T('Tocca «Un familiare o un amico»'); invito(a, 'Aiuta', 'legge e scrive. Oppure «Guarda»: legge soltanto')
@guida('famiglia/medico')
def _(a): invita(a); a.T('Tocca «Un medico o chi la cura»'); invito(a, 'Guarda', 'legge e non cambia niente')
@guida('famiglia/emergenze')
def _(a): invita(a); a.T('Tocca «Un familiare o un amico»'); invito(a, 'Solo le emergenze', 'vede allergie, medicine di adesso e chi chiamare')
@guida('famiglia/lei')
def _(a): invita(a); a.T('Tocca l’ultima riga, con il suo nome', '', '~Ada stessa'); a.CA('Scrivi la sua email', 'da quando entra, decide lei chi vede la scheda', 'ada@esempio.it'); a.vai_in_fondo('Manda')
@guida('famiglia/rappresentante')
def _(a): invita(a); a.T('Tocca «Il suo rappresentante legale»'); a.V('Se oggi decide da sé, leggi qui', 'serve l’atto del giudice: scrivici e la cambiamo insieme', '~scrivici da', 'leggi qui', False)
def anna(a):
    if any('Anna' in str(x) for x in a.r.get(B + '/api/persone').json()): return
    ada = [x for x in a.r.get(B + '/api/persone').json() if x['nome'] == 'Ada'][0]; fam = a.r.get(B + '/api/famiglie').json()[0]['id']
    a.manda('/api/inviti', email='anna@esempio.it', famiglia_id=fam, schede=[dict(persona_id=ada['id'], livello='caregiver')])
    m = [x for x in a.r.get(POSTA).json() if x['a'] == 'anna@esempio.it'][-1]['testo']; an = App(a.c.browser, 'anna@esempio.it', 'Anna'); an.manda('/api/inviti/accetta', token=re.search(r'invito#([\w-]{20,})', m)[1])
def fine(a): a.V(f'Tocca «{a.avanti().inner_text().strip()}»', '', a.avanti())
@guida('accessi/puo')
def _(a): anna(a); a.inizia(a.dove); chivede(a); a.T('Tocca la persona', '', '~aiuta · dal'); a.T('Scegli cosa può fare', '«Delegato» decide come te: può far entrare e togliere altri', '~Guarda', 'scegli'); fine(a)
@guida('accessi/togliere')
def _(a): anna(a); a.inizia(a.dove); chivede(a); a.T('Tocca la persona', '', '~aiuta · dal'); a.T('Scegli «Non la vede»'); fine(a)
@guida('accessi/uscire')
def _(a): chivede(a); a.T('Tocca la riga con scritto «Tu»', '', '~delegato: dai e togli'); a.T('Scegli «Non la vedo più»'); fine(a)
@guida('accessi/guardato')
def _(a): anna(a); a.inizia(a.dove); account(a); a.T('Tocca «Privacy» in basso', '', menu_sotto('Privacy')); a.w(500); a.V('Tocca la riga con l’occhio', 'sotto ogni scheda', a.a.locator('button:has-text("👁")').first)
@guida('emergenza/stampare')
def _(a): nome(a); a.T('Tocca «Foglio d’emergenza»'); a.w(500); a.V('È già pronto: tocca «Stampa»', 'tienilo in borsa, o in cucina')
@guida('emergenza/completare')
def _(a): nome(a); a.T('Tocca «Foglio d’emergenza»'); a.w(500); a.T('Tocca «completa il profilo»'); a.V('Tocca ciò che manca', 'allergie e gruppo sanguigno, chi chiamare, medico di base', '~Allergie e gruppo')


# ================================================================== account e sicurezza
@guida('dati/scheda')
def _(a): account(a); a.T('Tocca «Privacy» in basso', '', menu_sotto('Privacy')); a.w(500); a.V('Tocca «scarica questa scheda»', 'è un file ZIP con i documenti originali')
@guida('dati/tutto')
def _(a): account(a); a.T('Tocca «Privacy» in basso', '', menu_sotto('Privacy')); a.w(500); a.V('Più in basso, tocca «Scarica tutto»')
@guida('dati/elimina')
def _(a): nome(a); a.T('Tocca «Scheda di Ada»', 'al posto di Ada c’è il nome della persona'); a.V('In fondo, tocca «Chiedi…»', 'ci sono 7 giorni per ripensarci', '~Chiedi…')
@guida('dati/account')
def _(a): account(a); a.T('In fondo, «Cancella il mio account»'); a.w(500); a.V('Leggi cosa succede a ogni scheda', 'hai 7 giorni per annullare', '~cosa succede', 'leggi qui', False)
@guida('cestino/cosa')
def _(a):
    a.S(a.a.locator('.og-fermata', has_text='promemoria').first); a.S('Apri ›'); a.S('Apri e cambia'); a.S('Elimina'); a.S('css:.cf-si'); a.w(700); a.inizia(a.dove)
    nome(a); a.T('Tocca «Scheda di Ada»', 'al posto di Ada c’è il nome della persona'); a.T('Più in basso, tocca «Tolti di recente»'); a.w(500); a.V('Tocca «Rimetti»', 'torna al suo posto, con i collegamenti', a.strato().locator('button', has_text=re.compile('[Rr]imett')).first)
@guida('cestino/giorno')
def _(a): nome(a); a.T('Tocca «Scheda di Ada»', 'al posto di Ada c’è il nome della persona'); a.T('Più in basso, tocca «Tolti di recente»'); a.w(500); a.T('Tocca «Riporta la scheda»'); a.dice(400); a.V('Scegli il giorno', 'prima di cambiare vedi cosa torna com’era', a.a.locator('.tf-foglio input, .modal input, input[type=date], .tf-foglio button').first, 'scegli')
@guida('aiuto/segnala')
def _(a): nome(a); a.T('Tocca «Segnala un problema»'); a.T('Scegli di cosa si tratta', '', '~Qualcosa non funziona'); a.CA('Racconta, poi manda', 'senza nomi di malattie, medicine o valori', 'Il pulsante non risponde', avanti=False)
@guida('aiuto/assistenza')
def _(a): nome(a); a.T('Tocca «Chiedi aiuto all’assistenza»'); a.T('Scegli cosa può vedere', '', '~Tutta la scheda'); a.T('Scegli per quanto', 'poi si chiude da solo', '~24 ore'); a.V('Scrivi cosa non va, poi «Apri all’assistenza»', 'puoi chiudere quando vuoi')

@guida('dispositivo/attiva')
def _(a):
    account(a); a.T('Tocca «Attiva Face ID su questo dispositivo»', 'o l’impronta'); a.w(1300); a.riserva = re.search(r'(\w{4}-){3}\w{4}', a.a.locator('body').inner_text())[0]
    a.V('Copia o stampa il codice di riserva', 'mettilo dove tieni i documenti', '~Stampa'); a.T('Poi tocca «L’ho salvato»', 'se lo perdi, da qui se ne fa un altro'); a.w(600)
def nuovo(a):
    n = App(a.c.browser, 'laura@esempio.it', '', nuovo=False); n.dove, n.passi, n.strada = a.dove, a.passi, 'nuovo'; n.a.goto(B); n.w(2500)
    e = n.a.locator('input[type=email]').first; e.fill('laura@esempio.it'); n.w(200); n.V('Sul dispositivo nuovo, scrivi la tua email', 'poi tocca il bottone sotto', e, 'scrivi qui'); n.a.keyboard.press('Enter'); n.w(1500)
    c = n.a.locator('input').first; n.V('Scrivi il codice arrivato per email', '', c, 'scrivi qui'); c.fill(n.codice()); n.w(2600); n.T('Se Face ID non parte, tocca «Qui Face ID non funziona»', 'il nome cambia da telefono a telefono'); n.w(600); return n
@guida('dispositivo/conferma')
def _(a):
    n = nuovo(a); n.V('Lascia aperta questa pagina', 'e prendi il telefono di sempre', '~Apri Quadro sul telefono', 'guarda qui', False)
    p = a.passi; a.casa(); a.passi = p; a.strada += '|vecchio'; a.V('Sul telefono di sempre apri Quadro e tocca «Sì, sono io»', 'l’altro va avanti da solo. Se non sei tu, «No, bloccalo»')
@guida('dispositivo/riserva')
def _(a): n = nuovo(a); n.T('Tocca «Non ho più quel telefono»'); n.w(500); n.V('Scrivi il codice di riserva', 'entri subito', n.campi()[0], 'scrivi qui')
@guida('dispositivo/tutto')
def _(a): n = nuovo(a); n.T('Tocca «Non ho più quel telefono»'); n.w(500); n.T('Tocca «Non ho neanche questo»'); n.w(400); n.V('Torna fra tre giorni', 'l’attesa ti protegge, se qualcuno si finge te', '~Torna qui', 'guarda qui', False)

ORDINE_ULTIME = ['persona/', 'dispositivo/']     # cambiano l'account e aggiungono persone: per ultime


if __name__ == '__main__':
    quali = [x for x in sys.argv[1:] if not x.startswith('-')]
    scelte = [k for k in G if not quali or k in quali or k.split('/')[0] in quali]
    if quali and not scelte: sys.exit(f'non esistono: {quali}')
    scelte.sort(key=lambda k: next((i + 1 for i, u in enumerate(ORDINE_ULTIME) if k.startswith(u)), 0))
    try: tutti = json.load(open(PASSI))
    except FileNotFoundError: tutti = {}
    errori = []
    with sync_playwright() as p:
        br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--disable-background-networking', '--lang=it-IT'], env={**os.environ, 'LANG': 'it_IT.UTF-8', 'LANGUAGE': 'it'})
        a = App(br, 'laura@esempio.it', 'Laura'); prepara(a)
        for k in scelte:
            f, chi = G[k]
            try:
                a.inizia(k, chi); f(a); tutti[k] = a.passi; [print('   ', x['t'], '⟂', x.get('tit', ''), '/', x.get('sez', '')) for x in a.passi]; print('·', k, len(a.passi), flush=True)
            except Exception as e:
                errori.append(k); riga_ = [r for r in traceback.extract_tb(e.__traceback__) if 'guide-schermate' in r.filename][-1]
                print(f'✗ {k}, riga {riga_.lineno}, dopo «{a.passi[-1]["t"] if a.passi else "—"}»: {str(e).splitlines()[0][:230]}', flush=True)
                try: a.dice(500)
                except Exception: pass
        br.close()
    if not quali: tutti = {k: v for k, v in tutti.items() if k in G}
    [x.pop('sez', None) for v in tutti.values() for x in v]
    json.dump(dict(sorted(tutti.items(), key=lambda x: list(G).index(x[0]) if x[0] in G else 999)), open(PASSI, 'w'), ensure_ascii=False, indent=1)
    if not quali and not errori:
        usate = {x['img'] for v in tutti.values() for x in v}
        for tema in ('scuro', 'chiaro'):
            for f in os.listdir(os.path.join(OUT, tema)):
                if f[:-5] not in usate: os.remove(os.path.join(OUT, tema, f))
    print(len(errori), 'da sistemare', errori); sys.exit(1 if errori else 0)
