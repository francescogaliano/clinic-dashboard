"""
Le schermate delle guide «Come si fa» (apps/web/src/clinica/guide.ts), scure e chiare: apps/web/public/guide/<tema>/<nome>.webp.
Ogni funzione FA davvero i passi della guida: se una voce cambia nome o sparisce, qui si ferma e lo dice.
Le prime righe di ogni guida non salvano niente quando si può: le persone inventate restano come sono per le guide dopo.
  1. API:  cd apps/api, HOST_PUBBLICO=localhost:5173, il server di prova in test/ (database vuoto)
  2. web:  cd apps/web && npx vite --port 5173
  3. python3 scripts/guide-schermate.py [guida ...]      senza nomi: tutte, e segnala le schermate che nessuna guida usa
"""
import os, re, sys, traceback
from datetime import date, timedelta
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from guide_base import App, B, OUT, POSTA, sync_playwright
from guide_persone import prepara

G: dict = {}
def guida(f): G[f.__name__] = f; return f
def fra(n): return (date.today() + timedelta(days=n)).isoformat()
PDF = dict(mimeType='application/pdf', buffer=b'%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF')
RIGA = 'css:.pv-corpo .pv-r'


# ------------------------------------------------------------------ pezzi in comune
def piu(a, chi='Ada'): a.casa(chi); a.P('piu', 'css:#fab', 'tocca ＋')
def successo(a, chi='Ada'): piu(a, chi); a.P('gia-successo', 'È già successo')
def dafare(a, chi='Ada'): piu(a, chi); a.P('da-fare', 'C’è da fare')
def perscheda(a, chi='Ada'): piu(a, chi); a.P('per-la-scheda', 'Qualcosa per la sua scheda')
def menu(a, chi='Ada'): a.casa(chi); a.P('nome', 'css:.hchi', 'tocca il nome')
def in_oggi(a, testo, foto, k=0, chi='Ada'):
    a.casa(chi); f = a.a.locator('.og-fermata', has_text=testo).nth(k); a.F(foto, f, 'tocca la cosa'); a.S(f)
def archivio(a, testo, foto='archivio-cosa', chi='Ada'):
    a.casa(chi); a.P('archivio', 'css:nav button:has-text("Archivio")', 'tocca Archivio'); a.F(foto, '~' + testo, 'tocca la cosa'); a.S('~' + testo)
def percorso(a, nome='Cuore e pressione', chi='Ada'):
    a.casa(chi); a.P('percorsi', 'css:nav button:has-text("Percorsi")', 'tocca Percorsi'); a.F('percorsi-nome', nome, 'tocca il nome'); a.S(nome)


# ------------------------------------------------------------------ medicine e cure
def cura(a):
    piu(a); a.P('medicina', 'Una medicina o una medicazione'); a.P('medicina-casa', 'A casa')
    a.scrivi('Medicina di prova compresse', nome='medicina-nome', testo='il nome, come sulla scatola'); a.av()
    a.F('medicina-unita', 'Compresse', 'compresse, gocce, pomata…'); a.av()

@guida
def medicina(a):
    def ritmo(r, k): cura(a); a.P(f'medicina-{k}', r)
    ritmo('Ogni giorno', 'giorno'); a.av()
    a.F('medicina-orari', 'Mattina', 'quando, e sotto quanta'); a.av()
    a.F('medicina-daquando', 'Da oggi', 'da quando, e fino a quando'); a.av()
    a.F('medicina-perche', 'css:.modal button:has-text("visita")', 'la visita che l’ha decisa'); a.av()
    a.F('medicina-salva', 'Salva la cura', 'ricontrolla e salva')
    ritmo('Alcuni giorni della settimana', 'giorni'); a.S('Lun'); a.S('Gio'); a.F('medicina-giorni-2', 'Gio', 'tocca i giorni')
    ritmo('Ogni settimana', 'settimana'); a.S('Mer'); a.F('medicina-settimana-2', 'Mer', 'tocca il giorno')
    ritmo('Ogni tot giorni', 'tot'); a.scrivi('3', nome='medicina-tot-2', testo='ogni quanti giorni')
    ritmo('A cicli', 'cicli'); a.scrivi('21'); a.scrivi('7', 1); a.F('medicina-cicli-2', a.campi()[0], 'giorni sì, poi giorni no')
    ritmo('Ogni mese', 'mese'); a.scrivi('15', nome='medicina-mese-2', testo='il giorno del mese')
    ritmo('Legata a un’altra cura', 'legata'); a.P('medicina-legata-2', 'Ramipril', 'a quale cura'); a.F('medicina-legata-3', '2 giorni dopo', 'quanti giorni dopo')
    ritmo('Una volta sola', 'volta'); a.av(); a.av(); a.F('medicina-volta-2', 'Da oggi', 'il giorno') if any('quando' in t for t in a.titolo()) else None
    ritmo('Solo al bisogno', 'bisogno'); a.S('ha dolore'); a.F('medicina-bisogno-2', 'ha dolore', 'quando serve'); a.S('2 al giorno'); a.F('medicina-bisogno-3', '2 al giorno', 'quante al massimo')

def apri_cura(a):
    a.casa('Ada'); a.P('cure', 'css:nav button:has-text("Cure")', 'tocca Cure'); r = a.a.locator('button', has_text='Ramipril').filter(has_text='ogni giorno').last
    a.F('cure-medicina', r, 'tocca la medicina'); a.S(r)

@guida
def cambiamedicina(a):
    avanti = 'css:.tf-ov .ds-salva, .tf-ov .pv-avanti'
    apri_cura(a); a.P('cambia-1', '~Cambia la dose'); a.P('cambia-dose', 'La dose'); a.av()
    piu1 = 'css:.tf-ov button:text-is("+")'; a.F('cambia-dose-2', piu1, 'più o meno'); [a.S(piu1) for _ in range(4)]; a.av()
    a.F('cambia-dalgiorno', 'Da domani', 'da quando vale'); a.av(); a.F('cambia-salva', avanti, 'ricontrolla e salva')
    apri_cura(a); a.S('~Cambia la dose'); a.P('cambia-ritmo', 'Il ritmo o gli orari'); a.av(); a.F('cambia-ritmo-2', '~cambia il ritmo', 'cambia il ritmo'); a.av(); a.F('cambia-ritmo-3', 'Sera', 'o solo gli orari')
    apri_cura(a); a.P('cambia-smette', '~Ha smesso di prenderla'); a.F('cambia-smette-2', 'Sospendi', 'il giorno, poi Sospendi')
    apri_cura(a); a.P('cambia-errore', '~Apri e cambia'); a.F('cambia-errore-2', 'Come si prende', 'tocca la riga sbagliata')

@guida
def dose(a):
    a.casa('Ada'); a.P('dose-1', 'css:#og-medicine', 'tocca qui')
    r = a.a.locator('button').filter(has_text='Atorvastatina').filter(has_text='1 compressa').last
    a.F('dose-2', r, 'tocca la medicina presa'); a.S(r); a.F('dose-3', '~Annulla', 'sbagliato? annulla'); a.S('~Annulla')

def terapia(a, g='Chemioterapia'):
    piu(a, 'Marta'); a.S('Una medicina o una medicazione'); a.P('ospedale-dove', 'In ospedale, a cicli')
    a.F('ospedale-genere', 'Chemioterapia', 'che terapia è'); a.S(g); a.av()

@guida
def ospedale(a):
    terapia(a); a.P('ospedale-uno', 'Un giorno ogni tanto'); c = a.campi(); c[0].fill('21'); c[1].fill('4'); c[2].fill(fra(20)); a.w(300)
    a.F('ospedale-uno-2', c[0], 'ogni quanti giorni'); a.av()
    a.scrivi('Come scritto nella lettera del reparto', nome='ospedale-farmaci', testo='ricopiati dalla lettera'); a.av()
    a.F('ospedale-chi', RIGA, 'la visita, il medico, chi accompagna'); a.av()
    a.F('ospedale-sedute', '~Esami del sangue', 'cosa fare prima di ogni seduta'); a.av(); a.F('ospedale-salva', 'css:.pv-avanti', 'ricontrolla e salva')
    terapia(a); a.P('ospedale-piu', 'Più giorni in ogni ciclo'); c = a.campi(); c[0].fill('21'); c[1].fill('1, 8'); c[2].fill('4'); c[3].fill(fra(20)); a.w(300); a.F('ospedale-piu-2', c[1], 'i giorni del ciclo')
    terapia(a, 'Radioterapia'); a.P('ospedale-feriali', 'Tutti i giorni feriali'); c = a.campi(); c[0].fill('25'); c[1].fill(fra(20)); a.w(300); a.F('ospedale-feriali-2', c[0], 'quante sedute')
    terapia(a); a.P('ospedale-volta', 'Lo decidono di volta in volta'); c = a.campi(); c[1].fill(fra(20)); a.w(200); a.F('ospedale-volta-2', c[1], 'il primo giorno')

@guida
def rinvio(a):
    def apri(): a.casa('Marta'); a.scheda('Cure'); a.P('rinvio-1', 'Chemioterapia', 'tocca la terapia'); a.P('rinvio-2', '~È rinviata')
    apri(); a.P('rinvio-so', 'So il nuovo giorno'); a.campi()[0].fill(fra(16)); a.w(300); a.F('rinvio-so-2', a.campi()[0], 'il giorno nuovo'); a.av()
    a.P('rinvio-dopo', 'Si contano dal nuovo giorno', 'cosa fanno i cicli dopo'); a.av()
    a.P('rinvio-legate', '~Esami del sangue', 'tocca e decidi'); a.F('rinvio-legate-2', '~Stessa distanza', 'cosa succede agli esami')
    apri(); a.P('rinvio-nonso', 'Non lo so ancora'); a.F('rinvio-nonso-2', 'css:.pv-avanti', 'resta «da fissare»')

@guida
def sintomo(a):
    successo(a); a.P('sintomo-1', 'Un sintomo o un episodio'); a.scrivi('Mal di testa forte', nome='sintomo-2', testo='cosa è successo'); a.av()
    a.P('sintomo-3', 'Oggi', 'quando'); a.F('sintomo-durata', 'Qualche ora', 'quanto è durato'); a.P('sintomo-corso', 'È ancora in corso', 'se non è finito'); a.av()
    a.P('sintomo-fatto', 'Una medicina o una medicazione', 'cosa hai fatto'); a.F('sintomo-quale', 'Ramipril', 'una delle sue, o un’altra'); a.av()
    a.F('sintomo-diagnosi', RIGA, 'se lo sai'); a.av(); a.F('sintomo-salva', 'Salva', 'ricontrolla e salva'); a.S('Salva'); a.w(900)
    archivio(a, 'Mal di testa forte', 'sintomo-apri'); a.F('sintomo-finito', '~È finito', 'quando passa'); a.P('sintomo-agg', '~Aggiorna come va'); a.F('sintomo-agg-2', '~Meglio', 'come va adesso')


# ------------------------------------------------------------------ visite ed esami
@guida
def visita(a):
    successo(a); a.P('visita-1', 'Una visita'); a.F('visita-2', a.campi()[0], 'scrivi che visita, o scegli sotto'); a.S('Visita dall’oculista'); a.av()
    a.F('visita-mese', 'Non ricordo il giorno', 'basta il mese'); a.P('visita-3', 'Ieri', 'quando'); a.av()
    a.F('visita-4', RIGA, 'il medico, o «Non lo so»'); a.S('Non lo so'); a.fino('Dove va nella storia'); a.F('visita-5', 'css:.pv-frase', 'dove la mette Quadro', tutto=False); a.av()
    a.scrivi('Vista stabile, occhiali da cambiare.', nome='visita-6', testo='a parole, come te lo ricordi'); a.av()
    a.F('visita-7', RIGA, 'cosa ha deciso'); a.fino('Ricontrolla'); a.F('visita-8', 'css:.pv-avanti', 'controlla e salva')
    successo(a); a.P('visita-tel', 'Ho sentito il medico'); a.F('visita-tel-2', 'Al telefono', 'come l’hai sentito')
    successo(a); a.P('visita-ps', 'Pronto soccorso', 'pronto soccorso, ricovero…'); a.scrivi('Caduta in casa', nome='visita-ps-2', testo='per cosa')

@guida
def dafarevisita(a):
    def inizio(): dafare(a); a.P('dafare-1', 'Una visita'); a.campi()[0].fill('Visita dal dermatologo'); a.w(300); a.F('dafare-2', a.campi()[0], 'che visita, o scegli sotto'); a.av()
    inizio(); a.P('dafare-fissata', 'È già fissata'); c = a.campi(); c[0].fill(fra(30)); c[1].fill('10:30'); a.w(300); a.F('dafare-fissata-2', a.campi()[0], 'il giorno, poi l’ora'); a.av()
    a.F('dafare-chi', RIGA, 'il medico, poi dove'); a.av(); a.F('dafare-nasce', RIGA, 'la visita che l’ha chiesta'); a.av()
    a.F('dafare-porta', RIGA + ':has-text("L’elenco delle medicine")', 'cosa portare'); a.av(); a.F('dafare-salva', 'Salva', 'ricontrolla e salva')
    inizio(); a.P('dafare-prenotare', 'Da prenotare'); a.F('dafare-entro', '~Entro 3 mesi', 'entro quando')
    inizio(); a.P('dafare-nonso', 'Non si sa ancora')
    in_oggi(a, 'visita', 'oggi-prenota', 1); a.P('prenotato', '~Ho prenotato', 'quando hai il giorno'); c = a.campi(); c[0].fill(fra(40)); a.w(200); a.F('prenotato-2', c[0], 'il giorno e l’ora')

@guida
def esame(a):
    def inizio(v, k, che): dafare(a); a.P(f'esame-{k}', v); a.campi()[0].fill(che); a.w(300); a.F(f'esame-{k}-2', a.campi()[0], 'quale esame'); a.av()
    inizio('Analisi', 'analisi', 'Emocromo'); a.P('esame-quando', 'Da prenotare', 'fissato o da prenotare'); a.F('esame-priorita', '~Lo dice la ricetta', 'la lettera sulla ricetta'); a.av(); a.av()
    a.P('esame-chiesto', RIGA, 'la visita che l’ha chiesto'); a.av(); a.F('esame-ricetta', '~Sì, c’è l’impegnativa', 'c’è la ricetta?'); a.F('esame-digiuno', '~A digiuno', 'come prepararsi'); a.av(); a.F('esame-salva', 'Salva', 'ricontrolla e salva')
    inizio('Un esame strumentale', 'strum', 'Ecografia all’addome')
    in_oggi(a, 'visita', 'oggi-visita'); a.P('apri', 'Apri ›'); a.P('apri-cambia', 'Apri e cambia'); a.F('esame-prima', '~Una cosa da fare prima', 'l’esame da portare')

@guida
def comeandata(a):
    in_oggi(a, 'esame', 'oggi-esame'); a.P('andata-1', 'Segna fatto'); a.F('andata-non', 'Non si farà più', 'non si fa più'); a.F('andata-rimandata', 'È rimandato', 'ha cambiato giorno')
    a.P('andata-fatto', 'Fatto oggi', 'è stato fatto'); a.F('andata-fatto-2', '~Sì, lo metto adesso', 'il referto, se c’è già')
    in_oggi(a, 'esame', 'oggi-esame'); a.S('Segna fatto'); a.S('È rimandato'); a.F('andata-rimandata-2', '~Ho già il giorno nuovo', 'il giorno nuovo, o da fissare')
    in_oggi(a, 'esame', 'oggi-esame'); a.S('Segna fatto'); a.S('Non si farà più'); a.F('andata-non-2', RIGA, 'il motivo')
    in_oggi(a, 'visita', 'oggi-visita'); a.S('Apri ›'); a.S('Apri e cambia'); a.F('andata-elimina', 'Elimina', 'solo se è un errore')

@guida
def esito(a):
    x = 'Radiografia del polso destro'
    archivio(a, x, 'esito-cosa'); a.P('esito-1', '~esito ›', 'tocca «esito»'); a.F('esito-carico', '~È arrivato: carico il referto'); a.F('esito-parole', '~La conclusione, a parole', 'com’è scritta'); a.F('esito-portale', '~Arrivato, niente da caricare', 'letto altrove'); a.F('esito-mai', 'Non arriverà', 'non arriva più')
    a.S('~È arrivato: carico il referto'); a.a.locator('input[type=file]').last.set_input_files(dict(name='referto-radiografia.pdf', **PDF)); a.w(900); a.F('esito-file', '~referto-radiografia', 'il file scelto')
    successo(a); a.P('esito-nuovo', 'Analisi'); a.scrivi('Emocromo', nome='esito-nuovo-2', testo='quale esame'); a.av()
    a.P('esito-nuovo-3', 'Ieri', 'il giorno dell’esame'); a.fino('Il referto e i valori'); a.F('esito-nuovo-4', '~Fotografa o carica il referto', 'foto, PDF, o i valori'); a.fino('Ricontrolla'); a.F('esito-nuovo-5', 'Salva', 'ricontrolla e salva')
    archivio(a, 'Prelievo di controllo', 'esito-analisi'); a.P('esito-valori', '~＋ Valore', 'i valori del referto'); c = a.campi(); c[0].fill('Emoglobina'); c[1].fill('13,2'); c[2].fill('g/dL'); a.w(300); a.F('esito-valori-2', c[0], 'nome, numero e unità'); a.F('esito-valori-3', '~+ un valore', 'un altro')

@guida
def prepararsi(a):
    in_oggi(a, 'visita', 'oggi-visita'); a.F('prepara-riepilogo', '~Riepilogo per il medico', 'da mostrare al medico'); a.S('Apri ›'); a.S('Apri e cambia'); a.F('prepara-foglio', '~Il foglio da portare', 'da stampare')
    a.P('prepara-1', 'Prepararsi'); a.F('prepara-porta', 'Da portare', 'cosa portare'); a.F('prepara-chiede', 'Da chiedere', 'le domande'); a.F('prepara-chi', 'Chi accompagna', 'chi va'); a.F('prepara-digiuno', 'Preparazione', 'digiuno, medicine da sospendere')
    in_oggi(a, 'visita', 'oggi-visita'); a.S('Apri ›'); a.S('Apri e cambia'); a.S('~Il foglio da portare'); a.F('prepara-foglio-2', '~Stampa', 'stampa o salva')
    in_oggi(a, 'visita', 'oggi-visita'); a.S('~Riepilogo per il medico'); a.F('prepara-riepilogo-2', '~Stampa', 'stampa o condividi')


# ------------------------------------------------------------------ percorsi
@guida
def percorsi(a):
    a.casa('Ada'); a.scheda('Percorsi'); a.F('percorsi-senza', '~collega ›', 'collegala')
    percorso(a); a.F('percorsi-passo', '~Esami del sangue', 'tocca un passo'); a.F('percorsi-dopo', '~Prossimo passo', 'cosa viene dopo'); a.S('~Esami del sangue'); a.F('percorsi-passo-2', '~collega, sposta o stacca', 'da qui si sposta')

@guida
def cambiapercorso(a):
    def apri(): archivio(a, 'Ecografia del cuore'); a.P('collega-1', '~collega, sposta o stacca')
    apri(); a.P('collega-collega', 'Collegarlo'); a.P('collega-collega-2', '~Esami del sangue', 'cosa c’è prima'); a.av(); a.F('collega-dopo', '~Controllo dal cardiologo', 'cosa c’è dopo', k=1); a.av(); a.F('collega-salva', '~Conferma e salva', 'com’era, come diventa')
    apri(); a.P('collega-sposta', 'Spostarlo'); a.P('collega-sposta-2', 'Polso destro', 'l’altro percorso'); a.F('collega-sposta-3', '~Visita dall’ortopedico', 'il passo che viene prima')
    apri(); a.P('collega-stacca', 'Staccarlo'); a.F('collega-stacca-2', a.strato().locator('button', has_text='Prima visita dal cardiologo').last, 'togli il segno')
    percorso(a); a.P('unire-1', '~Collega a un altro percorso'); a.P('unire-2', 'Polso destro', 'con quale'); a.F('unire-due', '~Restano due', 'un passo in comune'); a.P('unire-uno', 'Sono lo stesso percorso', 'diventano uno'); a.S('~Avanti ›'); a.F('unire-salva', a.strato().locator('button').filter(has_text=re.compile('Unisci|unisci|Conferma')).last, 'guarda, poi conferma')
    a.casa('Ada'); a.scheda('Percorsi'); a.P('riapri-1', '~Chiusi ·', 'i percorsi chiusi'); a.S('Polso destro'); a.P('riapri-2', '~Riapri il percorso'); a.w(900)
    percorso(a, 'Polso destro'); a.P('concludi', '~Il percorso è concluso')

@guida
def doppione(a):
    archivio(a, 'Esami del sangue', 'doppione-cosa'); a.P('doppione-1', 'Altro'); a.P('doppione-2', '~doppione', 'è scritta due volte'); a.F('doppione-3', '~Prelievo di controllo', 'quale tenere insieme')


# ------------------------------------------------------------------ documenti e valori
def carica(a, nome):
    perscheda(a); a.P('documento-1', 'Un documento'); a.F('documento-2', 'Fotografa o scegli un file', 'una foto o un PDF')
    a.a.locator('.modal input[type=file]').first.set_input_files(dict(name=nome, **PDF)); a.w(900); a.av()

@guida
def documento(a):
    carica(a, 'referto-cuore.pdf'); a.F('documento-referto', RIGA + '.on', 'che documento è'); a.av(); a.P('documento-diche', RIGA, 'di quale visita o esame'); a.av()
    a.scrivi('Referto del cardiologo', nome='documento-nome', testo='come lo chiami'); a.av(); a.av(); a.av(); a.P('documento-salva', 'Carica', 'ricontrolla e carica'); a.w(1200)
    carica(a, 'impegnativa.pdf'); a.F('documento-ricetta', RIGA + '.on', 'impegnativa o ricetta'); a.av(); a.F('documento-ricetta-2', '~Prelievo di controllo', 'l’esame o la visita da fare')
    carica(a, 'tessera.pdf'); a.P('documento-tessera', 'Esenzione', 'tessera o esenzione'); a.av(); a.P('documento-solo', '~A niente: sta da solo'); a.av(); c = a.campi(); c[-1].fill(fra(300)); a.w(200); a.F('documento-scade', c[-1], 'fino a quando vale')

@guida
def cambiadocumento(a):
    a.casa('Ada'); a.scheda('Archivio'); a.P('documenti', 'css:button:has-text("Documenti")', 'tocca Documenti'); a.P('documenti-1', '~Referto del cardiologo', 'tocca il documento')
    a.F('documenti-nome', '~Cambia nome, tipo o data'); a.F('documenti-file', 'Sostituisci il file', 'un file nuovo'); a.F('documenti-elimina', '~Elimina il documento')
    a.S('~Cambia nome, tipo o data'); a.F('documenti-nome-2', '~I suoi dati', 'il nome e la data'); a.F('documenti-diche', '~Di che cosa', 'a cosa appartiene')
    a.casa('Ada'); a.scheda('Archivio'); a.S('css:button:has-text("Documenti")'); a.S('~Referto del cardiologo'); i = a.a.locator('input[type=file]')
    if i.count(): i.last.set_input_files(dict(name='referto-nuovo.pdf', **PDF)); a.w(900)
    else: a.S('Sostituisci il file')
    a.F('documenti-file-2', '~È un rinnovo', 'perché lo cambi')

@guida
def valore(a):
    perscheda(a); a.P('valore-1', 'Un valore'); a.P('valore-2', 'La pressione', 'cosa hai misurato'); a.av(); c = a.campi(); c[0].fill('130'); c[1].fill('80'); a.w(200); a.F('valore-3', c[0], 'i numeri, come sul display'); a.av(); a.P('valore-4', 'Adesso', 'quando'); a.av(); a.F('valore-5', 'A casa', 'dove'); a.av(); a.F('valore-6', 'css:.pv-avanti', 'ricontrolla e salva')
    a.casa('Ada'); a.P('valori', 'css:nav button:has-text("Valori")', 'tocca Valori'); a.P('valore-corr-1', 'Glicemia', 'tocca il valore'); m = a.strato().locator('button', has_text='09/11/2026').last; a.F('valore-corr-2', m, 'tocca la misura'); a.S(m)
    r = a.strato().locator('button', has_text='Glicemia').last; a.F('valore-corr-3', r, 'tocca il numero sbagliato'); a.S(r); a.F('valore-corr-4', '~Salva la correzione', 'correggi, poi salva')

@guida
def diagnosi(a):
    perscheda(a); a.P('diagnosi-1', 'Una diagnosi già nota'); a.scrivi('Artrosi del ginocchio', nome='diagnosi-2', testo='con le parole del medico'); a.P('diagnosi-3', 'Sicura', 'come l’ha detta'); a.av(); a.F('diagnosi-visita', RIGA, 'la visita, se c’è'); a.fino('Che parte del corpo'); a.P('diagnosi-corpo', RIGA + ':has-text("Ossa")', 'la parte del corpo'); a.av(); a.F('diagnosi-adesso', 'In corso', 'com’è adesso'); a.av(); a.av(); a.F('diagnosi-salva', 'Salva', 'ricontrolla e salva')
    a.casa('Ada'); a.P('quadro', 'Quadro clinico'); a.P('quadro-1', 'Colesterolo alto', 'tocca la diagnosi'); a.F('quadro-cura', '~Collega una cura', 'le sue medicine'); a.F('quadro-referto', '~Collega un referto', 'le sue visite e i suoi esami'); a.P('quadro-2', 'Apri e cambia'); a.P('quadro-3', 'Com’è adesso'); a.F('quadro-passata', 'Passata', 'è passata')


# ------------------------------------------------------------------ per cominciare
@guida
def segui(a):
    menu(a); a.P('segui-1', '~Cosa segui')
    for k, v in dict(cronico='Una malattia che dura nel tempo', tumore='In cura per un tumore', bambino='Un bambino o una bambina', disabilita='Disabilità o bisogni complessi', cicli='Terapie a cicli').items(): a.F(f'segui-{k}', v, 'accendila')
    a.F('segui-anziana', 'Una persona anziana', 'accendila o spegnila'); a.F('segui-proponi', '~Proponimi qualcosa', 'le proposte')
    successo(a); a.F('segui-prima', '~Prima, per chi segui', 'quello che ti serve viene prima', tutto=False)

@guida
def oggi(a):
    a.casa('Ada'); a.F('oggi-numeri', '~in ritardo', 'in ritardo, oggi, più avanti', tutto=False); a.F('oggi-cal', '~Apri il calendario', 'il mese intero'); in_oggi(a, 'visita', 'oggi-visita'); a.F('oggi-scheda', 'Segna fatto', 'cosa puoi fare')
    f = a.a.locator('.og-fermata', has_text='visita').first; a.F('oggi-lungo', f, 'tieni premuto'); a.lungo(f); a.F('oggi-lungo-2', '~Com’è andata?', 'le azioni veloci')

@guida
def ai(a): piu(a); a.P('ai-1', '~Da un documento, con l’AI'); a.F('ai-2', '~Non è ancora attiva', 'arriva più avanti', tutto=False)


# ------------------------------------------------------------------ con la famiglia, account
@guida
def famiglia(a):
    menu(a); a.P('chivede', '~Chi vede la scheda'); a.P('famiglia-1', '~Invita qualcun altro')
    a.F('famiglia-medico', '~Un medico o chi la cura'); a.F('famiglia-rapp', '~Il suo rappresentante'); a.F('famiglia-lei', '~Ada stessa', 'la persona stessa')
    a.P('famiglia-amico', 'Un familiare o un amico'); a.w(300); c = a.campi()[0]; c.fill('sorella@esempio.it'); a.w(200); a.F('famiglia-email', c, 'la sua email'); a.av()
    a.F('famiglia-schede', RIGA, 'quali schede vede'); a.av(); a.F('famiglia-emergenze', '~Solo le emergenze', 'vede solo il foglio'); a.P('famiglia-puo', 'Aiuta', 'cosa può fare'); a.av(); a.F('famiglia-anche', RIGA, 'entra anche in famiglia?'); a.av(); a.F('famiglia-invia', 'css:.pv-avanti', 'poi l’invito parte')
    menu(a); a.S('~Chi vede la scheda'); a.S('~Invita qualcun altro'); a.S('~Il suo rappresentante'); a.F('famiglia-rapp-2', '~scrivici da', 'leggi qui', tutto=False)

@guida
def accessi(a):
    ada = [x for x in a.r.get(B + '/api/persone').json() if x['nome'] == 'Ada'][0]; fam = a.r.get(B + '/api/famiglie').json()[0]['id']
    a.manda('/api/inviti', email='anna@esempio.it', famiglia_id=fam, schede=[dict(persona_id=ada['id'], livello='caregiver')])
    m = [x for x in a.r.get(POSTA).json() if x['a'] == 'anna@esempio.it'][-1]['testo']; an = App(a.c.browser, 'anna@esempio.it', 'Anna'); an.manda('/api/inviti/accetta', token=re.search(r'invito#([\w-]{20,})', m)[1])
    menu(a); a.S('~Chi vede la scheda'); a.F('accessi-tu', '~delegato: dai e togli', 'tocca te'); a.P('accessi-1', '~aiuta · dal', 'tocca la persona'); a.F('accessi-puo', '~Guarda', 'cosa può fare'); a.F('accessi-delegato', '~Delegato', 'decide come te'); a.F('accessi-togli', '~Non la vede', 'non la vede più')
    menu(a); a.S('~Chi vede la scheda'); a.S('~delegato: dai e togli'); a.F('accessi-esci', '~Non la vedo più', 'esci tu')
    a.casa('Ada'); a.P('account', 'css:.hme', 'il tuo account'); a.w(500); a.P('privacy', 'Privacy'); a.w(500); a.F('accessi-chi', 'css:main button:has-text("👁")' if a.a.locator('main button:has-text("👁")').count() else '~l’ha guardata', 'chi l’ha guardata')

@guida
def emergenza(a):
    menu(a); a.P('emergenza-1', '~Foglio d’emergenza'); a.w(600); a.F('emergenza-stampa', '~Stampa', 'stampa o salva'); a.P('emergenza-completa', '~completa il profilo', 'aggiungi quello che manca'); a.F('emergenza-allergie', '~Allergie e gruppo', 'allergie e gruppo'); a.F('emergenza-chi', '~Chi chiamare', 'chi chiamare')

@guida
def cestino(a):
    a.casa('Ada'); a.S(a.a.locator('.og-fermata', has_text='promemoria').first); a.S('Apri ›'); a.S('Apri e cambia'); a.S('Elimina'); a.S('css:.cf-si'); a.w(700)
    menu(a); a.P('scheda-di', '~Scheda di Ada'); a.P('cestino-1', '~Tolti di recente'); a.w(500); a.F('cestino-2', a.strato().locator('button', has_text=re.compile('[Rr]imett')).first, 'torna al suo posto'); a.F('cestino-indietro', '~Riporta la scheda', 'com’era un giorno')

@guida
def aiuto(a):
    menu(a); a.P('aiuto-segnala', '~Segnala un problema'); a.P('aiuto-segnala-2', '~Qualcosa non funziona', 'che problema è'); a.F('aiuto-segnala-3', a.campi()[0], 'racconta, senza dati di salute')
    menu(a); a.P('aiuto-assist', '~Chiedi aiuto all’assistenza'); a.F('aiuto-assist-2', '~Un percorso', 'cosa può vedere'); a.F('aiuto-assist-3', '~24 ore', 'per quanto'); a.F('aiuto-assist-4', '~Apri all’assistenza', 'poi apri')

@guida
def dati(a):
    a.casa('Ada'); a.S('css:.hme'); a.w(500); a.F('dati-chiudi', '~Cancella il mio account'); a.S('~Cancella il mio account'); a.w(600); a.F('dati-chiudi-2', '~cosa succede', 'leggi cosa succede', tutto=False); a.S('Privacy'); a.w(500); a.F('dati-scheda', '~scarica questa scheda'); a.F('dati-tutto', '~Scarica tutto')
    menu(a); a.S('~Scheda di Ada'); a.F('dati-elimina', '~Chiedi…', 'chiedi di eliminarla')

@guida
def dispositivo(a):
    a.casa('Ada'); a.S('css:.hme'); a.w(500); a.P('dispositivo-1', '~Attiva Face ID', 'una volta sola'); a.w(1300); a.F('dispositivo-codice', '~Stampa', 'copialo o stampalo'); riserva = re.search(r'(\w{4}-){3}\w{4}', a.a.locator('body').inner_text())[0]; a.S('~L’ho salvato'); a.w(700)
    a.F('dispositivo-rifai', '~rifai', 'se l’hai perso')
    def nuovo():
        n = App(a.c.browser, 'laura@esempio.it', '', nuovo=False); n.a.goto(B); n.w(2500); e = n.a.locator('input[type=email]').first; e.fill('laura@esempio.it'); n.F('entra-email', e, 'la tua email'); n.a.keyboard.press('Enter'); n.w(1500)
        c = n.a.locator('input').first; n.F('entra-codice', c, 'il codice arrivato per email'); c.fill(n.codice()); n.w(2600); n.P('entra-qui', '~Qui Face ID non funziona', 'se qui non funziona'); n.w(600); return n
    n = nuovo(); n.F('entra-aspetta', '~Apri Quadro sul telefono', 'vai sull’altro telefono', tutto=False); a.casa(); a.F('entra-si', '~Sì, sono io', 'confermi tu'); a.F('entra-no', '~No, bloccalo', 'se non sei tu')
    n.P('entra-perso', '~Non ho più quel telefono'); n.w(500); n.F('entra-riserva', n.campi()[0] if n.campi() else '~codice di riserva', 'il codice di riserva'); n.F('entra-tutto', '~Non ho neanche questo', 'se hai perso tutto'); n.S('~Non ho neanche questo'); n.w(400); n.F('entra-tutto-2', '~Torna qui', 'dopo tre giorni', tutto=False)
    a.S('~Sì, sono io'); a.w(1500)


# ------------------------------------------------------------------ per ultima: aggiunge persone
def nuova(a, chi, k): menu(a); a.P('persona-1', '~Segui un’altra persona'); a.P(f'persona-{k}', '~' + chi, 'per chi è la scheda')
def compila(a, nome, k, cosa=None, nato='1950-05-20'):
    x = a.a.locator('#np-nome'); x.fill(nome); a.a.locator('#np-cognome').fill('Esempio'); a.a.get_by_text('Non ha un codice fiscale italiano').click(); a.a.locator('#np-nato').fill(nato); a.w(200)
    if cosa: a.a.get_by_role('button', name=cosa).click()
    a.F(f'persona-{k}-dati', x, 'nome, cognome, codice fiscale')
    if k == 'rapp': a.S('Amministratore di sostegno'); e = a.a.locator('#np-estremi'); e.fill('Tribunale di prova, n. 12 del 2024'); a.F('persona-rapp-nomina', e, 'la nomina del giudice')
    a.a.locator('.acc-spunta input').check(); a.w(200); a.F(f'persona-{k}-ok', 'css:.acc-cta', 'la spunta, poi Aggiungi'); a.S('css:.acc-cta'); a.w(1800); a.P(f'permesso-{k}', 'Chiedi il permesso'); a.w(600)

@guida
def persona(a):
    nuova(a, 'Per me', 'io'); compila(a, 'Laura', 'io'); a.F('permesso-leggi', '~Ho letto: avanti', 'leggi con calma'); a.av(); a.F('permesso-io-codice', '~Mandami il codice', 'arriva alla tua email'); a.av(); a.w(500); c = a.a.locator('.cs-codice'); c.fill(a.codice()); a.w(200); a.F('permesso-codice', c, 'le 6 cifre'); a.F('permesso-do', '~Do il permesso', 'conferma')
    nuova(a, 'Per un familiare che decide da sé', 'dase'); compila(a, 'Franco', 'dase', 'Mio padre'); a.F('permesso-chi', '~, da sé', 'chi decide'); a.av()
    a.F('permesso-firma', '~Firmando col dito'); a.F('permesso-modulo', '~Con il modulo firmato'); a.F('permesso-email', '~Con un codice sulla sua email'); a.av(); a.av(); e = a.a.locator('.cs-campo'); e.fill('franco@esempio.it'); a.w(200); a.F('permesso-email-2', e, 'la sua email')
    a.casa('Franco'); a.S('Chiedi il permesso'); a.w(500); a.av(); a.S('~Firmando col dito'); a.av(); a.av(); a.av(); a.w(300); b = a.a.locator('.cs-firma canvas').bounding_box(); a.a.mouse.move(b['x'] + 40, b['y'] + 60); a.a.mouse.down(); [a.a.mouse.move(b['x'] + 40 + i * 9, b['y'] + 60 + (18 if i % 2 else -18)) for i in range(20)]; a.a.mouse.up(); a.F('permesso-firma-2', a.a.locator('.cs-firma canvas'), 'firma qui, col dito', tutto=False); a.F('permesso-firma-3', '~Fotografa la carta', 'poi la carta d’identità')
    a.casa('Franco'); a.S('Chiedi il permesso'); a.w(500); a.av(); a.S('~Con il modulo firmato'); a.av(); a.F('permesso-modulo-2', '~Scarica e stampa', 'stampalo e fallo firmare'); a.F('permesso-modulo-3', '~Fotografa o carica', 'poi la foto')
    nuova(a, 'Per mio figlio minorenne', 'figlio'); compila(a, 'Nina', 'figlio', 'Mia figlia', '2018-04-10'); a.P('permesso-rapp-chi', '~Un rappresentante legale', 'decidi tu'); a.av(); a.F('permesso-genitore', '~Sono il genitore', 'non serve la nomina')
    nuova(a, 'Per chi rappresento legalmente', 'rapp'); compila(a, 'Pia', 'rapp', 'Mia madre', '1946-02-10'); a.S('~Un rappresentante legale'); a.av(); a.F('permesso-nomina', '~La copia del provvedimento', 'la copia della nomina')


if __name__ == '__main__':
    quali = [x for x in sys.argv[1:] if not x.startswith('-')]
    sbagliate = [q for q in quali if q not in G]
    if sbagliate: sys.exit(f'guide che non esistono: {sbagliate}. Ci sono: {", ".join(G)}')
    with sync_playwright() as p:
        br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--disable-background-networking', '--lang=it-IT'], env={**os.environ, 'LANG': 'it_IT.UTF-8', 'LANGUAGE': 'it'})
        a = App(br, 'laura@esempio.it', 'Laura'); prepara(a)
        errori = 0
        for k, f in G.items():
            if quali and k not in quali: continue
            App.giro = k; prima = len(App.fatte)
            try: f(a)
            except Exception as e:
                errori += 1; riga = [r for r in traceback.extract_tb(e.__traceback__) if 'guide-schermate' in r.filename][-1]
                print(f'✗ {k}, riga {riga.lineno}, dopo «{list(App.fatte)[-1]}»: {str(e).splitlines()[0][:200]}')
                try: a.dice(500)
                except Exception: pass
            print(k, len(App.fatte) - prima, 'schermate', flush=True)
        br.close()
    if not quali and not errori:
        for tema in ('scuro', 'chiaro'):
            for f in sorted(os.listdir(os.path.join(OUT, tema))):
                if f[:-5] not in App.fatte: print('non più scattata:', tema, f)
    sys.exit(1 if errori else 0)
