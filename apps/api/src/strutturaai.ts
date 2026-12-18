/*
 * Doc 26 · cosa chiediamo a Claude quando legge un documento: la stessa forma del percorso guidato di Quadro
 * (il documento, la visita, le diagnosi, le medicine, le cose da fare con i loro dettagli, i valori, la ricetta).
 * Poi i CONTROLLI DETERMINISTICI: quello che non torna con il foglio si toglie o si segnala, mai si indovina.
 * Regola 5: si trascrive soltanto. Niente giudizi sui valori, niente diagnosi dedotte.
 */

export const ISTRUZIONI_QUADRO = `Sei un trascrittore di documenti sanitari italiani per Quadro, l'archivio con cui una famiglia segue la salute
di una persona. Dal documento ricavi TUTTO ciò che serve per registrarlo, nella struttura dello strumento «quadro».

Regole generali
- Trascrivi solo ciò che è scritto. Non interpretare, non giudicare i valori, non dedurre diagnosi. Se un dato non c'è, lascialo vuoto.
- I dati del paziente sono stati tolti: «[PAZIENTE]», «[CODICE FISCALE]», «[DATA DI NASCITA]» non vanno MAI messi in nessun campo.
- Un codice fiscale (16 caratteri come RSSMRA50A01H501X) non va mai messo in nessun campo: né come NRE né come altro.
- Le date in formato AAAA-MM-GG.

documento
- tipo: visita (anche controllo ambulatoriale, consulenza, televisita) | esami (analisi di laboratorio) | imaging (ecografia, RX, TAC, RM, ECG, holter, ecocardio…) |
  dimissione | pronto_soccorso | ricetta | impegnativa | certificato | altro
- data: la data della visita o dell'esame (per le analisi la data del prelievo); per ricette e impegnative la data di emissione
- struttura: l'ente o lo studio che ha emesso il documento, come scritto nell'intestazione
- disciplina: la specialità (Cardiologia, Neurologia, Laboratorio…)
- medico_firma: nome e cognome del medico che FIRMA o redige il documento, senza «Dott.»/«Dr.»; si trova vicino a «Il medico», «Firma»,
  «Dott.», alla fine del documento o nell'intestazione «Medico:». Non è il paziente, non è la struttura, non è un medico solo citato.
- altri_medici: medici nominati che non firmano (es. il curante, chi ha inviato il paziente), con il ruolo se scritto

visita (solo per visite, dimissioni, pronto soccorso)
- motivo: il motivo della visita o il quesito, come scritto
- storia: la parte di anamnesi / storia clinica, riassunta senza aggiungere niente (frasi del documento)
- esame_obiettivo: l'esame obiettivo, come scritto
- conclusione: la conclusione, il giudizio o la diagnosi di dimissione, parola per parola
- indicazioni: ogni consiglio non farmacologico (dieta, attività, controllare la pressione a casa…), una frase per voce

diagnosi: quelle SCRITTE dal medico. certezza: certa | sospetta | esclusa. gia_nota: true se il documento la presenta come già nota
(in anamnesi, «nota», «in trattamento per»), false se nasce in questo documento.

medicine: OGNI farmaco nominato in terapia, una voce per farmaco.
- nome come scritto (commerciale o principio attivo); principio: il principio attivo in italiano se lo sai con certezza (ASA → acido acetilsalicilico, Cardioaspirin → acido acetilsalicilico), altrimenti vuoto; dose (es. «5 mg», «1 cp»), forma (compresse, gocce, cerotto, pomata, fiala…)
- schema: quando si prende, come scritto («1 cp al mattino», «8 gocce la sera», «ogni 12 ore»); momenti: mattina | pranzo | sera | notte se si ricavano
- al_bisogno: true se «al bisogno», «se dolore»
- durata: come scritta («per 10 giorni», «per 3 mesi», «a vita»)
- azione: inizia (nuova) | continua | cambia (dose o schema diversi da prima) | sospende | non_indicato
- prima: per «cambia», lo schema di prima se scritto

da_fare: OGNI esame, visita, controllo, terapia o procedura prescritta o consigliata per il futuro. Una voce per prestazione.
- tipo: esami_sangue | esami_urine | altro_esame | imaging | visita | controllo | procedura | altro
- cosa: la prestazione come scritta («Ecocardiogramma», «Visita neurologica di controllo»)
- parametri: per esami del sangue o delle urine, l'ELENCO COMPLETO dei parametri richiesti, uno per voce, come scritti
  («emocromo», «creatinina», «TSH», «HbA1c»…). Mai «esami del sangue» generico se i parametri sono scritti.
- disciplina: la specialità per visite e controlli
- quando_testo: il tempo come scritto («tra 3 mesi», «entro 15 giorni», «a giugno», «prima della prossima visita»)
- entro: la data AAAA-MM-GG SOLO se scritta, oppure se si ricava dal tempo scritto e dalla data del documento («tra 3 mesi»)
- preparazione: digiuno, sospensioni, cosa portare, come scritto
- note: ogni altro dettaglio utile scritto (dove farlo, con impegnativa, urgente, «portare in visione»)
- frase: la frase del documento da cui viene questa voce, parola per parola

valori: SOLO risultati misurati (analisi, pressione, peso, saturazione…), una riga per risultato stampato; nome come stampato in «stampa»,
numero in «valore» (punto decimale) oppure testo in «testo» («Negativo», «<0,5»); unità come stampata; intervallo in min/max.
La pressione «135/85» sono due righe: «PA massima» 135 e «PA minima» 85, mmHg. Le frasi descrittive non sono valori.

ricetta (solo ricette e impegnative): nre (codice di 15 caratteri come 1200A4012345678, MAI il codice fiscale), priorita (U, B, D, P),
esenzione, quesito, prestazioni con codice e descrizione.

rettifica: true se il documento dichiara di sostituire o correggere un referto precedente.`;

const testo = { type: 'string' } as const;
const elenco = (props: Record<string, unknown>, required: string[] = []) => ({ type: 'array', items: { type: 'object', properties: props, required } });

export const STRUMENTO_QUADRO = {
  name: 'quadro', description: 'Il documento trascritto nella struttura di Quadro',
  inputSchema: { json: {
    type: 'object',
    properties: {
      documento: { type: 'object', properties: {
        tipo: testo, data: testo, struttura: testo, disciplina: testo, medico_firma: testo,
        altri_medici: elenco({ nome: testo, ruolo: testo }, ['nome']),
      }, required: ['tipo', 'data'] },
      visita: { type: 'object', properties: { motivo: testo, storia: testo, esame_obiettivo: testo, conclusione: testo, indicazioni: { type: 'array', items: testo } } },
      diagnosi: elenco({ nome: testo, certezza: testo, gia_nota: { type: 'boolean' } }, ['nome']),
      medicine: elenco({ nome: testo, principio: testo, dose: testo, forma: testo, schema: testo, momenti: { type: 'array', items: testo }, al_bisogno: { type: 'boolean' },
        durata: testo, azione: testo, prima: testo }, ['nome']),
      da_fare: elenco({ tipo: testo, cosa: testo, parametri: { type: 'array', items: testo }, disciplina: testo, quando_testo: testo,
        entro: { type: ['string', 'null'] }, preparazione: testo, note: testo, frase: testo }, ['tipo', 'cosa']),
      valori: elenco({ stampa: testo, valore: { type: ['number', 'null'] }, testo, um: testo, min: { type: ['number', 'null'] }, max: { type: ['number', 'null'] } }, ['stampa']),
      ricetta: { type: 'object', properties: { nre: testo, priorita: testo, esenzione: testo, quesito: testo,
        prestazioni: elenco({ codice: testo, descrizione: testo }) } },
      rettifica: { type: 'boolean' },
    },
    required: ['documento', 'diagnosi', 'medicine', 'da_fare', 'valori'],
  } },
};

export type LettoQuadro = {
  documento: { tipo?: string; data?: string; struttura?: string; disciplina?: string; medico_firma?: string; altri_medici?: { nome: string; ruolo?: string }[] };
  visita?: { motivo?: string; storia?: string; esame_obiettivo?: string; conclusione?: string; indicazioni?: string[] };
  diagnosi: { nome: string; certezza?: string; gia_nota?: boolean }[];
  medicine: { nome: string; principio?: string; dose?: string; forma?: string; schema?: string; momenti?: string[]; al_bisogno?: boolean; durata?: string; azione?: string; prima?: string }[];
  da_fare: { tipo: string; cosa: string; parametri?: string[]; disciplina?: string; quando_testo?: string; entro?: string | null; preparazione?: string; note?: string; frase?: string }[];
  valori: { stampa: string; valore?: number | null; testo?: string; um?: string; min?: number | null; max?: number | null }[];
  ricetta?: { nre?: string; priorita?: string; esenzione?: string; quesito?: string; prestazioni?: { codice?: string; descrizione?: string }[] };
  rettifica?: boolean;
};

/** Un avviso su un campo: `tolto` se il valore è stato cancellato, altrimenti è «da guardare». */
export type Avviso = { campo: string; messaggio: string; tolto: boolean };

const CF = /\b[A-Z]{6}\s?\d{2}\s?[A-Z]\s?\d{2}\s?[A-Z]\s?\d{3}\s?[A-Z]\b/i;
const SEGNAPOSTO = /\[(?:PAZIENTE|CODICE FISCALE|DATA DI NASCITA)\]/i;
const NRE = /^\d{4}[A-Z]\d{10}$/;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const sempl = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * I controlli sulla risposta, senza modello: cosa si toglie (codici fiscali, segnaposto, NRE non validi, date impossibili)
 * e cosa si segnala (chi firma non ritrovato, numeri e date che nel testo non ci sono). `sorgente` è il testo mandato
 * (vuoto per le scansioni: lì si controlla solo la forma).
 */
export function controlla(l: LettoQuadro, sorgente: string): { letto: LettoQuadro; avvisi: Avviso[] } {
  const avvisi: Avviso[] = [];
  const s = sempl(sorgente);
  const nelTesto = (x: string) => !sorgente || s.includes(sempl(x));
  const numNelTesto = (n: number) => !sorgente || [String(n), String(n).replace('.', ',')].some((x) => sorgente.includes(x));

  /* 1. nessun campo di testo può contenere un codice fiscale o un segnaposto del paziente: si toglie */
  const pulisci = (v: unknown, campo: string): unknown => {
    if (typeof v === 'string') {
      if (CF.test(v) || SEGNAPOSTO.test(v)) { avvisi.push({ campo, messaggio: 'conteneva dati del paziente: tolto', tolto: true }); return ''; }
      return v;
    }
    if (Array.isArray(v)) return v.map((x, i) => pulisci(x, `${campo}[${i}]`)).filter((x) => x !== '');
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pulisci(x, campo ? `${campo}.${k}` : k)]));
    return v;
  };
  const letto = pulisci(l, '') as LettoQuadro;
  letto.documento ??= {}; letto.diagnosi ??= []; letto.medicine ??= []; letto.da_fare ??= []; letto.valori ??= [];

  /* 2. NRE: solo sulle ricette e solo con la sua forma */
  if (letto.ricetta?.nre) {
    const nre = letto.ricetta.nre.replace(/\s/g, '').toUpperCase();
    const eRicetta = ['ricetta', 'impegnativa'].includes(letto.documento.tipo ?? '');
    if (!NRE.test(nre) || !eRicetta) { avvisi.push({ campo: 'ricetta.nre', messaggio: !eRicetta ? 'un NRE si trova solo su ricette e impegnative: tolto' : `«${letto.ricetta.nre}» non ha la forma di un NRE: tolto`, tolto: true }); letto.ricetta.nre = ''; }
    else letto.ricetta.nre = nre;
  }

  /* 3. date: forma giusta, altrimenti via; per i PDF con testo la data del documento deve esserci */
  const dataOk = (d: string | null | undefined, campo: string) => {
    if (!d) return d;
    if (!DATA.test(d) || Number.isNaN(Date.parse(d))) { avvisi.push({ campo, messaggio: `«${d}» non è una data: tolta`, tolto: true }); return ''; }
    return d;
  };
  letto.documento.data = dataOk(letto.documento.data, 'documento.data') ?? '';
  if (letto.documento.data && sorgente) {
    const [a, m, g] = letto.documento.data.split('-');
    const forme = [`${g}/${m}/${a}`, `${g}-${m}-${a}`, `${g}.${m}.${a}`, `${Number(g)}/${Number(m)}/${a}`, `${g}/${m}/${a!.slice(2)}`, letto.documento.data];
    if (!forme.some((x) => sorgente.includes(x))) avvisi.push({ campo: 'documento.data', messaggio: 'non ritrovo questa data nel foglio: guardala', tolto: false });
  }
  letto.da_fare = letto.da_fare.map((x, i) => ({ ...x, entro: dataOk(x.entro, `da_fare[${i}].entro`) || null }));

  /* 4. chi firma: deve comparire nel foglio */
  const firma = letto.documento.medico_firma;
  if (firma && sorgente && !firma.split(/\s+/).filter((p) => p.length > 2).some((p) => nelTesto(p))) {
    avvisi.push({ campo: 'documento.medico_firma', messaggio: `non ritrovo «${firma}» nel foglio: guardalo`, tolto: false });
  }

  /* 5. ogni numero letto deve esserci nel foglio */
  letto.valori.forEach((v, i) => {
    if (v.valore != null && !numNelTesto(v.valore)) avvisi.push({ campo: `valori[${i}]`, messaggio: `non ritrovo «${String(v.valore).replace('.', ',')}» nel foglio: guardalo`, tolto: false });
  });
  return { letto, avvisi };
}
