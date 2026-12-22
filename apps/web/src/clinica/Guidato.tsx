/*
 * I moduli guidati del ＋ (mockup approvato il 12/12/2026: «A con la guida di B», canvas «Quadro: il
 * foglio del passo sul binario», righe «Inserimento»). In alto si scrive cos'è; sotto c'è la scheda con
 * le 5 W, la stessa di Oggi; si apre da solo il foglio della prima domanda vuota (Salta, Avanti,
 * «Basta così»). Le righe si toccano in qualunque ordine. Ogni lista finisce con «Altro…».
 * Primo blocco: visita ed esame da fare, sentire il medico, visita ed esame fatti. La modifica di una
 * cosa già salvata resta nel modulo generico.
 * Regola 5: si scrive ciò che è stampato o detto (priorità della ricetta compresa), nessun giudizio.
 */
import { CureUsate } from './CureUsate';
import { campiDaLettura, campiDaRicetta, eRicetta, righeDaLettura } from './daLettura';
import { chiudi as chiudiUsate, nomiUsate, usateVuote, type Usate } from './usate';
import { useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { z } from 'zod';
import { NOMI_DURATA } from '@quadro/shared';
/** 0056: la scelta «Quanto è durato» (il testo mostrato) → il valore salvato */
const DURATA_DA_NOME: Record<string, string> = Object.fromEntries(Object.entries(NOMI_DURATA).filter(([k]) => k).map(([k, v]) => [v, k]));
import { NOMI_MODALITA, giorniPriorita, type Priorita, type VoceCartellina } from '@quadro/shared';
import { chiama, messaggio, post } from '../api';
import { conHttps, mese, TIPI_EVENTO, corto, oggiIso, cortoEv, delEv, ilEv, daFissare } from './comuni';
import { azioni } from './dati';
import { inBreve, scriviOggetti } from './cartellina';
import { SceltaCartellina } from './Prepararsi';
import { Indietro, usePasso } from './ritorno';
import { Barra, Cerca, Frase, Linea, Lista, NelPercorso, Riga, ScegliMese, Sezione, Testata, type Fermata } from './PezziVisita';
import { COSE } from './cose';
import { I } from './Oggi';
import { carica, rigaVuota, salvaValori, testoAmbigui, valoriAmbigui, ValoriReferto, type Props, type RigaValore } from './Modulo';
import { cerca, giaVisto, type Prestazione } from './prestazioni';
import { daChiedere } from './legamiCondizione';
import { autonomia, residuo } from './scorte';
import { FoglioFaParte, applicaParte, opzioniParte, postoIn, testoParte } from './FaParte';
import { CorpoScopo, campiScopo, dopoScopo, scopoValido, scopoVuoto, testoScopo, type StatoScopo } from './Scopo';
import { nomeDi, percorsi, percorsoDi } from './Percorsi';

export const GUIDATI = /^(da-visita|da-esame|sentire|promemoria|visita|sentito|esame|imaging|nota|visita-da:.+|esame-da:.+|imaging-da:.+|sentire-da:.+|visita-fatta-da:.+|promemoria-da:.+|imaging-da:|(esame|imaging|nota)-fatto-da:.+|dafare-[a-z_]+(:.+)?)$/;
const Id = z.object({ id: z.string() }).passthrough();

type Genere = 'da-visita' | 'da-esame' | 'sentire' | 'promemoria' | 'visita' | 'sentito' | 'esame' | 'imaging' | 'nota';
type S = {
  tit: string; tipo: string;
  ricetta: string; nre: string; priorita: string; nre_scade: string;
  quando: string; data: string; ora: string; entroK: string; entro: string;
  dove: string; indirizzo: string; telefono: string; canale: string; codice: string;
  medico: string; accompagna: string;
  cartellina: VoceCartellina[]; portaOgg: { t: string; preso: boolean }[]; prep: string[]; prepAltro: string;
  domande: string; aperte: string[]; origine: string; anche: string[]; aspetta: string[]; note: string; modalita: string;
  programmati: string[]; giorno: string; dataF: string; oraF: string; testo: string; nonAncora: boolean;
  decisioni: string[]; mesi: string; appunti: string; diagnosi: string[];
  /* esami: «A cosa serve?» (13/12/2026) */
  sc: StatoScopo;
  /* esame e visita chiesti dal medico: si salvano subito con la visita, così non si perdono */
  esameTit: string; esameEntro: string; visitaTit: string; visitaEntro: string;
  /* lo stesso medico ha già un percorso: lo si continua ('' = sì, proposto) o no; il controllo nuovo sostituisce quello in agenda? */
  percorso: string; sostituisce: string;
  /* secondo blocco: promemoria (cosa, medicina, documento), sintomo (durata, cosa è stato fatto), risposte alle domande aperte */
  ricorda: string; farmaco: string; documento: string; durata: string; fatto: string[]; usate: Usate; rimedio: string; link: string; risposte: Record<string, string>;
  /* 16/12/2026: un passo in mezzo alla linea: chi ha chiesto ciò che veniva dopo */
  poi: Record<string, string>;
};
const VUOTO: S = {
  tit: '', tipo: 'visita', ricetta: '', nre: '', priorita: '', nre_scade: '', quando: '', data: '', ora: '', entroK: '', entro: '',
  dove: '', indirizzo: '', telefono: '', canale: '', codice: '', medico: '', accompagna: '',
  cartellina: [], portaOgg: [], prep: [], prepAltro: '', domande: '', aperte: [], origine: '', anche: [], aspetta: [], note: '', modalita: '',
  programmati: [], giorno: '', dataF: '', oraF: '', testo: '', nonAncora: false, decisioni: [], mesi: '', appunti: '', diagnosi: [], sc: { scopo: '', segue: [], nome: '', certezza: '', area: '', motivo: '', disturbo: '' }, esameTit: '', esameEntro: '', visitaTit: '', visitaEntro: '', percorso: '', sostituisce: '',
  ricorda: '', farmaco: '', documento: '', durata: '', fatto: [], usate: usateVuote(), rimedio: '', link: '', risposte: {}, poi: {},
};

const piu = (giorni: number, da = oggiIso()) => { const t = new Date(`${da}T12:00:00`); t.setDate(t.getDate() + giorni); return t.toISOString().slice(0, 10); };
/** «Controllo dal cardiologo» resta così; «Visita cardiologica» diventa «Controllo: Visita cardiologica» (mai «Controllo: Controllo…») */
export const titoloControllo = (tit: string) => { const t = tit.trim(); return /^controll/i.test(t) ? t : t ? `Controllo: ${t}` : 'Controllo'; };
/** Come si è sentito il medico, se il titolo lo dice («Telefonata…», «Email…»); altrimenti al telefono. */
const modoDalTitolo = (t: string) => (/mail/i.test(t) ? 'email' : /messagg|whatsapp|sms/i.test(t) ? 'messaggio' : /video/i.test(t) ? 'video' : 'telefono');
const piuMesi = (m: number, da = oggiIso()) => { const t = new Date(`${da}T12:00:00`); t.setMonth(t.getMonth() + m); return t.toISOString().slice(0, 10); };
const lungo = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'long' });

/* ---------------------------------------------------------------- le scelte */
/** ico: l'icona della voce; gruppo: l'etichetta del gruppo (le voci di un gruppo stanno insieme, nell'ordine dato) — 14/12/2026 */
type Opz = { k: string; t: string; s?: string | undefined; ico?: string; gruppo?: string };
/** Un valore scritto a mano in una scelta fra cose che esistono: si crea davvero solo al salvataggio. */
export const NUOVO = 'nuovo:';
export const nomeNuovo = (k: string) => (k.startsWith(NUOVO) ? k.slice(NUOVO.length) : '');
export function Scelte({ opz, val, multi, scegli, nome, nuovo }: { opz: Opz[]; val: string | string[]; multi?: boolean; scegli: (k: string) => void; nome: string;
  /** 13/12/2026: mai una scelta chiusa su ciò che c'è già. «＋ …» apre un campo e il nome nuovo si aggiunge salvando. */
  nuovo?: { eti: string; ph: string; nota?: string } }) {
  const nelPercorso = useContext(NelPercorso);
  const on = (k: string) => (Array.isArray(val) ? val.includes(k) : val === k);
  const [scrivi, setScrivi] = useState(false);
  const [testo, setTesto] = useState('');
  const sospesi = (Array.isArray(val) ? val : [val]).filter((k) => k.startsWith(NUOVO) && !opz.some((o) => o.k === k))
    .map((k) => ({ k, t: nomeNuovo(k), s: nuovo?.nota ?? 'nuovo: si aggiunge salvando' }));
  const aggiungi = () => { const t = testo.trim(); if (!t) return; const gia = opz.find((o) => o.t.trim().toLowerCase() === t.toLowerCase());
    scegli(gia ? gia.k : NUOVO + t); setTesto(''); setScrivi(false); };
  if (nelPercorso) return (
    <Lista nome={nome} val={val} {...(multi ? { multi } : { chiude: true })} scegli={scegli} opz={[...opz, ...sospesi].map((o) => ({ ...o, ico: ('ico' in o && o.ico) || icoDi(nome, o.k) }))}
      piede={nuovo && (scrivi ? <div className="gd-nuovo"><input autoFocus value={testo} placeholder={nuovo.ph} aria-label={nuovo.eti} onChange={(e) => setTesto(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); aggiungi(); } }} />
          <button type="button" disabled={!testo.trim()} onClick={aggiungi}>Aggiungi</button></div>
        : <button type="button" className="pv-r piana pv-agg" onClick={() => setScrivi(true)}><span className="pv-ico nuda" aria-hidden="true">＋</span><span className="pv-t"><b>{nuovo.eti}</b></span></button>)} />);
  const voce = (o: Opz) => (
    <button key={o.k} type="button" role={multi ? 'checkbox' : 'radio'} aria-checked={on(o.k)} className={on(o.k) ? 'on' : undefined} onClick={() => scegli(o.k)}>
      {o.ico && <span className="gd-l-ico" aria-hidden="true">{o.ico}</span>}
      <span className="gd-l-t"><b>{o.t}</b>{o.s && <small>{o.s}</small>}</span>
      <i className={multi ? 'q' : 'c'} aria-hidden="true">{on(o.k) ? '✓' : ''}</i>
    </button>);
  /* a gruppi: un'etichetta e una lista per gruppo, nell'ordine in cui arrivano */
  if (opz.some((o) => o.gruppo)) {
    const gruppi = [...new Set(opz.map((o) => o.gruppo ?? ''))];
    return <div className="gd-gruppi" role={multi ? 'group' : 'radiogroup'} aria-label={nome}>
      {gruppi.map((g) => <div key={g}>{g && <p className="gd-gruppo">{g}</p>}<div className="gd-lista">{opz.filter((o) => (o.gruppo ?? '') === g).map(voce)}</div></div>)}
    </div>;
  }
  return (
    <div className="gd-lista" role={multi ? 'group' : 'radiogroup'} aria-label={nome}>
      {[...opz, ...sospesi].map(voce)}
      {nuovo && (scrivi ? <div className="gd-nuovo"><input autoFocus value={testo} placeholder={nuovo.ph} aria-label={nuovo.eti} onChange={(e) => setTesto(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); aggiungi(); } }} />
          <button type="button" disabled={!testo.trim()} onClick={aggiungi}>Aggiungi</button></div>
        : <button type="button" className="gd-agg" onClick={() => setScrivi(true)}><span className="gd-l-t"><b>＋ {nuovo.eti}</b></span></button>)}
    </div>
  );
}
/** L'icona di una scelta scritta senza: prima per domanda e voce, poi per voce, poi per domanda. */
const ICONE: Record<string, string> = {
  si: '✅', no: '➖', oggi: '📍', ieri: '⏪', adesso: '⏱️', altro: '📅', mese: '🗓️', sett: '7️⃣', data: '📅', 1: '1️⃣', 2: '2️⃣', 3: '3️⃣', 6: '6️⃣', 12: '📅', prio: '📋', fissata: '📍', entro: '⏳', nonso: '🤷', non_so: '🤷', x: '🤷', se: '•',
  privato: '💶', pubblico: '🏥', nonserve: '🚫', telefono: '📞', messaggio: '💬', email: '✉️', video: '🎥', U: '🔴', B: '🟠', D: '🟡', P: '🟢', ricetta: '📋', referto: '📄', documento: '🪪', prenotare: '📞', medicina: '💊', medico: '📞', niente: '➖',
  finisce: '💊', scade: '🪪', segue: '🏷️', capire: '❔', questa: '🧪', prima: '↳', nonso2: '🤷', 'A digiuno': '🍽️', 'Vescica piena': '💧', 'Preparazione intestinale': '🧴', 'Sospendere una medicina': '⏸', 'Portare la richiesta': '📋',
  'Impegnativa': '📋', 'Esami precedenti': '🧪', 'Elenco delle cure': '💊', 'Riepilogo per il medico': '📝', 'Tessera sanitaria': '🪪', 'Ticket da pagare': '💶',
  'Meno di un’ora': '⏱️', 'Qualche ora': '🕐', 'Tutto il giorno': '🌞', 'Più giorni': '↔️', 'È ancora in corso': '▶️',
  'Cosa|altro': '✎', 'Referto|no': '⏳', 'Entro quando|mese': '1️⃣', 'Entro quando|oggi': '📍', 'Nasce da|inizio': '▶️',
};
const ICONE_DOMANDA: Record<string, string> = { Medico: '👨‍⚕️', Dove: '🏥', 'Quale medicina': '💊', Medicina: '💊', Documento: '🪪', Diagnosi: '🏷️', 'Diagnosi vicine': '🏷️', 'Altre diagnosi': '🏷️', Disturbo: '⚡', 'Domande aperte': '❓', 'Nasce da': '↳', 'Era in programma': '📅' };
export const icoDi = (nome: string, k: string) => ICONE[`${nome}|${k}`] ?? ICONE[k] ?? ICONE_DOMANDA[nome] ?? '•';
const tog = (a: string[], k: string) => (a.includes(k) ? a.filter((x) => x !== k) : [...a, k]);
/**
 * Un campo da scrivere. Mentre ci si scrive mostra esattamente quello che si batte (23/12/2026): molte domande propongono un
 * valore quando il campo è vuoto, o lo svuotano quando coincide con una voce dell'elenco, e così cancellando il testo tornava
 * da solo e «12,5» si fermava a «1». Uscendo dal campo, o toccando una voce dell'elenco, torna a mostrare il valore vero.
 */
export function Testo({ eti, val, metti, lungo: l, tipo, ph }: { eti: string; val: string; metti: (x: string) => void; lungo?: boolean; tipo?: string; ph?: string }) {
  const [batte, setBatte] = useState<string | null>(null);
  const prima = useRef(val), mio = useRef(false);
  useEffect(() => { if (prima.current !== val) { if (!mio.current) setBatte(null); prima.current = val; } mio.current = false; });
  const comune = { value: batte ?? val, placeholder: ph, onBlur: () => setBatte(null), onChange: (e: { target: { value: string } }) => { mio.current = true; setBatte(e.target.value); metti(e.target.value); } };
  return (
    <label className="gd-campo"><span>{eti}</span>
      {l ? <textarea rows={3} {...comune} /> : <input type={tipo ?? 'text'} {...comune} />}
    </label>
  );
}

type Passo = { k: string; w: string; ico: keyof typeof I; domanda: string; vuoto: string; val: string | null; corpo: ReactNode; se?: boolean };

export function Guidato({ richiesta, d, aree: mAree, personaId, chiudi, salvato, uscita, cambia, ricarica, apriDopo }: Props) {
  /* -------------------------------------------------- da dove si parte */
  const cosa = richiesta.cosa;
  /* 16/12/2026: «visita-fatta-da:ID» = una visita già fatta che nasce da quel passo (il ＋ in fondo alle Linee) */
  const genere: Genere = cosa.startsWith('visita-fatta-da:') ? 'visita' : cosa.startsWith('visita-da:') ? 'da-visita' : /^(esame|imaging)-da:/.test(cosa) ? 'da-esame' : cosa.startsWith('sentire-da:') ? 'sentire' : cosa.startsWith('promemoria-da:') ? 'promemoria' : cosa.startsWith('dafare-') ? 'da-visita' : /^(esame|imaging|nota)-fatto-da:/.test(cosa) ? (cosa.split('-')[0] as Genere) : (cosa as Genere);
  /* una cosa da fare che non è una visita né un esame: intervento, ricovero, vaccino… (stesse domande) */
  const variante = cosa.startsWith('dafare-') ? cosa.slice(7).split(':')[0]! : '';
  const daEvento = /-da:|^dafare-/.test(cosa) ? d.eventi.find((e) => e.id === cosa.split(':')[1]) ?? null : null;
  const fatto = ['visita', 'sentito', 'esame', 'imaging', 'nota'].includes(genere);
  const imp = richiesta.impegno ? d.agenda.find((x) => x.id === richiesta.impegno) ?? null : null;
  const partenza = useMemo<S>(() => ({
    ...VUOTO,
    tipo: variante ? ({ fisioterapia: 'terapia', vaccino: 'vaccino', certificato: 'certificato' } as Record<string, string>)[variante] ?? 'altro' : genere === 'sentire' ? 'sentire' : genere === 'promemoria' ? 'altro' : genere === 'imaging' || cosa.startsWith('imaging-da:') ? 'imaging' : genere === 'nota' ? 'nota' : genere.endsWith('esame') ? 'esame' : 'visita',
    origine: daEvento?.id ?? '', anche: richiesta.anche ?? [],
    medico: ((genere === 'da-visita' && !variante) || genere === 'sentire') && daEvento?.medico_id ? daEvento.medico_id : '',
    modalita: genere === 'sentire' ? 'telefono' : '', /* «ho sentito il medico»: si chiede come, niente «per email» già scelto (A2) */
    tit: genere === 'sentito' ? '' : genere === 'da-visita' && daEvento && !variante ? titoloControllo(daEvento.tit) : '',
    ...(imp ? { tit: imp.tit, programmati: [imp.id], dove: imp.dove, medico: imp.medico_id ?? '', accompagna: imp.accompagna, canale: imp.canale, indirizzo: imp.indirizzo, telefono: imp.telefono, codice: imp.codice, oraF: imp.data === richiesta.giorno ? imp.ora : '' } : {}),
    /* dal calendario: la data del giorno scelto, dove ha senso */
    ...(richiesta.giorno ? (fatto
      ? (richiesta.giorno === oggiIso() ? { giorno: 'oggi' } : { giorno: 'altro', dataF: richiesta.giorno })
      : genere === 'da-visita' || genere === 'da-esame' || genere === 'sentire' ? { quando: 'fissata', data: richiesta.giorno }
      : { entroK: 'data', entro: richiesta.giorno }) : {}),
  }), [genere, daEvento, fatto, richiesta.giorno, variante]);
  /* doc 26: un esame o un'immagine letti con AI partono già compilati (data, dove, conclusione, valori, file) */
  const letto = richiesta.lettura && (genere === 'esame' || genere === 'imaging') ? richiesta.lettura : null;
  /* una ricetta letta con AI: ogni prestazione è una cosa da fare, con NRE, priorità e data entro cui farla */
  const daRicetta = richiesta.lettura && (genere === 'da-esame' || genere === 'da-visita') && eRicetta(richiesta.lettura.letto) ? richiesta.lettura : null;
  const [s, setS] = useState<S>(() => (letto ? { ...partenza, ...campiDaLettura(letto.letto, d) } : daRicetta ? { ...partenza, ...campiDaRicetta(daRicetta.letto, daRicetta.indice ?? 0) } : partenza));
  const metti = (x: Partial<S>) => { setErrore(undefined); setS((v) => ({ ...v, ...x })); };
  const [righe, setRighe] = useState<RigaValore[]>(() => (letto && letto.letto.valori.length ? righeDaLettura(letto.letto) : [rigaVuota()]));
  const [file, setFile] = useState<File | null>(letto?.file ?? null);
  const [aperto, setAperto] = useState<string | null>(null);
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);
  const [chiedi, setChiedi] = useState(false);
  /* riprovando dopo un errore non si rifà ciò che è già entrato: niente doppioni */
  const entrati = useRef(new Map<string, unknown>());
  async function una<T>(k: string, fai: () => Promise<T>): Promise<T> { if (entrati.current.has(k)) return entrati.current.get(k) as T; const r = await fai(); entrati.current.set(k, r); return r; }
  /* il percorso a passi: per tutto, salvo «visita» e «sentito» che hanno il loro (PercorsoVisita) */
  const guidata = genere !== 'visita' && genere !== 'sentito';
  const [fase, setFase] = useState(imp ? 4 : 0); /* da un impegno: cosa, quando, chi e percorso ci sono già, si parte dal referto */
  const [daRiepilogo, setDaRiepilogo] = useState(false);
  const [recapiti, setRecapiti] = useState(false);
  /* le domande già passate (Avanti o Salta): la guida non le ripropone */
  const [visti, setVisti] = useState<string[]>([]);
  const titRef = useRef<HTMLInputElement>(null);
  /* quando una scelta apre un riquadro sotto (quale esame, tra quanto il controllo), lo si porta in vista: sul telefono resterebbe fuori schermo */
  const decPrima = useRef<string[]>([]);
  useEffect(() => {
    const nuova = s.decisioni.find((k) => !decPrima.current.includes(k));
    decPrima.current = s.decisioni;
    if (nuova && ['esame', 'visita', 'controllo'].includes(nuova)) setTimeout(() => document.querySelector(`.gd-dec[data-k="${nuova}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
  }, [s.decisioni]);
  useEffect(() => { titRef.current?.focus(); }, []);
  const sporco = JSON.stringify(s) !== JSON.stringify(partenza) || file !== null || righe.some((r) => r.nome.trim());
  const esci = () => (sporco ? setChiedi(true) : chiudi());
  useEffect(() => { if (uscita) uscita.current = esci; return () => { if (uscita) uscita.current = null; }; });

  /* -------------------------------------------------- dai dati della persona */
  const oggi = oggiIso();
  const medici = d.medici;
  const nomeMedico = (id: string) => medici.find((m) => m.id === id)?.nome ?? '';
  const luoghi = useMemo(() => {
    const visti = new Map<string, string>();
    for (const x of [...d.agenda.map((a) => ({ dove: a.dove, data: a.data ?? a.entro ?? '' })), ...d.eventi.map((e) => ({ dove: e.dove, data: e.data }))].sort((a, b) => b.data.localeCompare(a.data))) {
      const n = x.dove.trim(); if (n && !n.startsWith('al ') && !n.startsWith('per ') && !visti.has(n.toLowerCase())) visti.set(n.toLowerCase(), n);
    }
    return [...visti.values()].slice(0, 5);
  }, [d]);
  const gia: Prestazione[] = useMemo(() => {
    const t = (tipo: string) => tipo as Prestazione['tipo'];
    const giusti = (tipo: string) => ['visita', 'esame', 'imaging'].includes(tipo);
    /* solo visite, esami e immagini (non le note), e non i «sentito il medico» */
    return [...d.eventi.filter((e) => giusti(e.tipo) && (!e.modalita || e.modalita === 'presenza')).map((e) => ({ nome: e.tit, tipo: t(e.tipo), data: e.data })),
      ...d.agenda.filter((a) => giusti(a.tipo)).map((a) => ({ nome: a.tit, tipo: t(a.tipo), data: a.data ?? a.entro ?? '' }))]
      .filter((x) => x.nome.trim()).sort((a, b) => b.data.localeCompare(a.data)).map(({ nome, tipo }) => ({ nome, tipo }));
  }, [d]);
  const tipiCerca: Prestazione['tipo'][] = genere.endsWith('visita') ? ['visita'] : genere.endsWith('esame') ? ['esame', 'imaging'] : genere === 'imaging' ? ['imaging'] : [];
  const [suggOn, setSuggOn] = useState(false);
  const suggerimenti = tipiCerca.length && suggOn ? cerca(s.tit, gia, tipiCerca).filter((p) => p.nome !== s.tit) : [];
  const aperte = daChiedere(d.farmaci);
  /* gli impegni che questa cosa fatta può chiudere: stesso genere, non fatti, i più vicini a oggi */
  const candidati = fatto && genere !== 'nota' ? d.agenda.filter((a) => !a.fatto && (genere === 'visita' ? ['visita'].includes(a.tipo) : genere === 'sentito' ? ['sentire', 'visita'].includes(a.tipo) : ['esame', 'imaging'].includes(a.tipo)))
    .sort((a, b) => Math.abs(+new Date(a.data ?? a.entro ?? '2100-01-01') - Date.now()) - Math.abs(+new Date(b.data ?? b.entro ?? '2100-01-01') - Date.now())).slice(0, 4) : [];
  const recenti = d.eventi.filter((e) => e.data <= oggi && ['visita', 'esame', 'imaging'].includes(e.tipo)).sort((a, b) => b.data.localeCompare(a.data)).slice(0, 4);
  const attive = d.condizioni.filter((p) => p.stato !== 'risolto');
  /* lo stesso medico ha già visite o esami: la nuova continua il suo percorso (prova del 13/12: due percorsi del cuore) */
  const dataFatto = s.giorno === 'oggi' || s.giorno === 'adesso' ? oggi : s.giorno === 'ieri' ? piu(-1) : s.giorno === 'mese' ? (s.dataF.endsWith('-01') ? s.dataF : '') : s.dataF;
  /* 14/12/2026 (prova caregiver A1, A3, A27): si guarda il medico PRIMA del giorno della cosa che si inserisce (una cosa del 2023
     non continua un passo del 2026); e se il medico segue più percorsi, non se ne sceglie uno da soli: si chiede. */
  const rifMedico = dataFatto || oggi;
  const delMedico = (genere === 'visita' || genere === 'sentito') && s.medico
    ? d.eventi.filter((e) => e.medico_id === s.medico && e.data <= rifMedico && ['visita', 'esame', 'imaging'].includes(e.tipo)).sort((a, b) => b.data.localeCompare(a.data)) : [];
  const ultimoDelMedico = delMedico[0];
  const piuPercorsiMedico = useMemo(() => { const di = percorsoDi(percorsi(d)); return new Set(delMedico.map((e) => di.get(e.id)?.radice.id ?? e.id)).size > 1; }, [d, delMedico.map((e) => e.id).join()]);
  const percorsoMedico = useMemo(() => (ultimoDelMedico ? percorsoDi(percorsi(d)).get(ultimoDelMedico.id) : undefined), [d, ultimoDelMedico]);
  const nomePercorsoMedico = percorsoMedico ? nomeDi(percorsoMedico, d) : ultimoDelMedico?.tit ?? '';
  const chiudeImpegno = s.programmati.some((id) => d.agenda.find((a) => a.id === id)?.origine_id);
  /* «Fa parte di…» (13/12/2026): s.percorso = '' (proposto: continua il percorso del medico), «p:<passo>», «c:<diagnosi>»,
     «nuovo:<nome>» (diagnosi nuova) o «se» (una cosa a sé) */
  const parte = s.percorso === 'no' ? 'se' : s.percorso === 'si' ? '' : s.percorso;
  const continua = Boolean(ultimoDelMedico) && !piuPercorsiMedico && !chiudeImpegno && parte === '';
  const dopoPasso = parte.startsWith('p:') ? parte.slice(2) : continua && ultimoDelMedico ? ultimoDelMedico.id : null;
  const passoDopo = dopoPasso ? d.eventi.find((e) => e.id === dopoPasso) : undefined;
  const [altraParte, setAltraParte] = useState(false);
  /* un controllo già in agenda dallo stesso medico (o dallo stesso percorso): quello nuovo lo sostituisce? */
  const controlloGia = (genere === 'visita' || genere === 'sentito') ? d.agenda.find((a) => !a.fatto && a.tipo === 'visita' && !s.programmati.includes(a.id)
    && ((s.medico && a.medico_id === s.medico) || (percorsoMedico && a.origine_id && percorsoMedico.membri.some((m) => m.ev.id === a.origine_id)))) : undefined;
  /* 14/12/2026 (prova caregiver A26): un controllo già PRENOTATO (con data) non si sostituisce mai da solo: lo si chiede.
     Uno solo «da prenotare» si sostituisce, salvo «no». */
  const sostituisce = Boolean(controlloGia) && s.decisioni.includes('controllo') && (s.sostituisce === 'si' || (s.sostituisce === '' && !controlloGia?.data));

  /* -------------------------------------------------- le date */
  const prioVera = ['U', 'B', 'D', 'P'].includes(s.priorita) ? s.priorita : '';
  const entroCalcolato = (k: string) => k === 'prio' && prioVera ? piu(giorniPriorita(prioVera as Priorita, s.tipo)) : k === 'sett' ? piu(7) : k === '1' ? piuMesi(1) : k === '3' ? piuMesi(3) : k === '6' ? piuMesi(6) : '';

  /* -------------------------------------------------- i passi */
  const P: Record<string, Passo> = {};
  /* 21/12/2026 (Francesco): per una visita prima «pubblico o privato», e la ricetta solo se è pubblica. «Non serve» = pubblico ad accesso diretto:
     quali siano lo decide la regione, quindi lo dice chi scrive, non l'app. */
  const visitaDaFare = genere === 'da-visita' && s.tipo === 'visita';
  const conCanale = (k: string): Partial<S> => ({ canale: k, ricetta: k === 'privato' ? 'privato' : s.ricetta === 'privato' || (!k && visitaDaFare) ? '' : s.ricetta });
  P.ricetta = { k: 'ricetta', w: visitaDaFare ? 'Pubblico o privato' : 'Ricetta', ico: 'serve', domanda: visitaDaFare ? 'Pubblico o privato?' : 'C’è una ricetta?', vuoto: visitaDaFare ? 'E la ricetta, se serve' : 'Impegnativa, priorità', se: true,
    val: s.ricetta === 'nonserve' ? 'Servizio sanitario, senza ricetta' : visitaDaFare && s.canale === 'pubblico' && !s.ricetta ? 'Servizio sanitario' : s.ricetta === 'si' ? ['Impegnativa', prioVera && `priorità ${prioVera}`, s.nre && `NRE ${s.nre}`].filter(Boolean).join(' · ') : s.ricetta === 'privato' ? 'Privato: non serve' : s.ricetta === 'no' ? 'Non ancora' : null,
    corpo: <>
      {visitaDaFare && <Scelte nome="Pubblico o privato" val={s.canale} scegli={(k) => metti(conCanale(s.canale === k ? '' : k))} opz={[{ k: 'pubblico', t: 'Servizio sanitario', s: 'con il ticket o esente' }, { k: 'privato', t: 'Privato', s: 'la ricetta non serve' }]} />}
      {visitaDaFare && s.canale === 'pubblico' && <p className="pv-domanda"><b>C’è una ricetta?</b></p>}
      {(!visitaDaFare || s.canale === 'pubblico') && <Scelte nome="Ricetta" val={s.ricetta} scegli={(k) => metti({ ricetta: k, canale: k === 'privato' ? 'privato' : 'pubblico' })}
        opz={[{ k: 'si', t: 'Sì, c’è l’impegnativa', s: 'del medico di base o dello specialista' }, { k: 'no', t: 'Non ancora', s: 'va chiesta al medico' }, { k: 'nonserve', t: 'Non serve', s: 'pubblico, ad accesso diretto' }, ...(visitaDaFare ? [] : [{ k: 'privato', t: 'Privato: non serve' }])]} />}
      {s.ricetta === 'si' && <>
        <p className="gd-sotto">La priorità è la lettera stampata vicino al codice NRE: decide entro quando va fatta.</p>
        <Scelte nome="Priorità" val={s.priorita} scegli={(k) => { const vera = k !== 'x'; metti({ priorita: k, ...(s.quando === '' || s.entroK === 'prio' ? { quando: vera ? 'entro' : s.quando, entroK: vera ? 'prio' : '' } : {}) }); }}
          opz={[{ k: 'B', t: 'B · breve', s: `entro 10 giorni · ${lungo(piu(10))}` }, { k: 'D', t: 'D · differibile', s: `entro ${s.tipo === 'visita' ? 30 : 60} giorni` }, { k: 'P', t: 'P · programmata', s: 'entro 120 giorni' }, { k: 'U', t: 'U · urgente', s: 'entro 72 ore' }, { k: 'x', t: 'Non c’è scritto' }]} />
        <div className="gd-due"><Testo eti="Codice NRE" val={s.nre} metti={(x) => metti({ nre: x })} /><Testo eti="Vale fino al" tipo="date" val={s.nre_scade} metti={(x) => metti({ nre_scade: x })} /></div>
      </>}
    </> };
  P.quando = { k: 'quando', w: 'Quando', ico: 'quando', domanda: 'Quando?', vuoto: 'Tocca per scegliere',
    val: s.quando === 'fissata' && s.data ? `${lungo(s.data)}${s.ora ? `, ${s.ora}` : ''}` : s.quando === 'entro' && (s.entro || entroCalcolato(s.entroK)) ? `${genere === 'sentire' ? 'Entro' : 'Da prenotare entro'} ${lungo(s.entro || entroCalcolato(s.entroK))}` : s.quando === 'nonso' ? 'Non si sa ancora' : null,
    corpo: <>
      <Scelte nome="Quando" val={s.quando} scegli={(k) => metti({ quando: k })} opz={genere === 'sentire' ? [{ k: 'fissata', t: 'So già il giorno', s: 'e l’ora, se c’è' }, { k: 'entro', t: 'Entro una certa data', s: 'quando capita, ma non dopo' }, { k: 'nonso', t: 'Non lo so ancora', s: 'resta fra le cose da fare' }] : [{ k: 'fissata', t: genere === 'da-esame' ? 'È già fissato' : 'È già fissata', s: 'giorno e ora' }, { k: 'entro', t: 'Da prenotare', s: 'entro quando va fatta' }, { k: 'nonso', t: 'Non si sa ancora', s: 'lo decide il medico, o lo saprai dopo' }]} />
      {s.quando === 'fissata' && <div className="gd-due"><Testo eti="Giorno" tipo="date" val={s.data} metti={(x) => metti({ data: x })} /><Testo eti="Ora" tipo="time" val={s.ora} metti={(x) => metti({ ora: x })} /></div>}
      {s.quando === 'entro' && <>
        <Scelte nome="Entro quando" val={s.entroK} scegli={(k) => metti({ entroK: k, entro: k === 'data' ? s.entro : '' })} opz={[
          ...(prioVera ? [{ k: 'prio', t: `Dalla priorità ${prioVera} della ricetta`, s: entroCalcolato('prio') && lungo(entroCalcolato('prio')) }] : []),
          ...(guidata && !prioVera && genere !== 'sentire' ? [{ k: 'prio', t: 'Lo dice la ricetta', s: 'la lettera della priorità' }] : []),
          ...(genere === 'sentire' ? [{ k: 'sett', t: 'Entro una settimana', s: lungo(piu(7)) }] : []),
          { k: '1', t: 'Entro 1 mese', s: lungo(piuMesi(1)) }, { k: '3', t: 'Entro 3 mesi', s: lungo(piuMesi(3)) }, { k: '6', t: 'Entro 6 mesi', s: lungo(piuMesi(6)) }, { k: 'data', t: 'Entro un’altra data' }]} />
        {guidata && s.entroK === 'prio' && <><p className="pv-domanda"><b>Che lettera c’è sulla ricetta?</b></p><Scelte nome="Priorità" val={prioVera} scegli={(k) => metti({ priorita: k, ricetta: 'si', canale: 'pubblico' })}
          opz={[{ k: 'U', t: 'U · urgente', s: 'entro 72 ore' }, { k: 'B', t: 'B · breve', s: 'entro 10 giorni' }, { k: 'D', t: 'D · differibile', s: `entro ${s.tipo === 'visita' ? 30 : 60} giorni` }, { k: 'P', t: 'P · programmata', s: 'entro 120 giorni' }]} /></>}
        {s.entroK === 'data' && <Testo eti="Entro il" tipo="date" val={s.entro} metti={(x) => metti({ entro: x })} />}
      </>}
    </> };
  P.dove = { k: 'dove', w: 'Dove', ico: 'dove', domanda: 'Dove?', vuoto: 'Se lo sai', se: true,
    /* il canale da solo (messo dalla ricetta) non conta come risposta: la domanda è dove */
    val: s.dove.trim() ? [s.dove.trim(), s.canale === 'privato' ? 'privato' : s.canale === 'pubblico' ? 'servizio sanitario' : ''].filter(Boolean).join(' · ') : null,
    corpo: <>
      {luoghi.length > 0 && <Scelte nome="Dove" val={s.dove} scegli={(k) => metti({ dove: s.dove === k ? '' : k })} opz={luoghi.map((l) => ({ k: l, t: l }))} />}
      <Testo eti={luoghi.length ? 'Altro…' : 'Il nome del posto'} val={luoghi.includes(s.dove) ? '' : s.dove} metti={(x) => metti({ dove: x })} ph="ospedale, poliambulatorio, studio" />
      {guidata && !recapiti ? <Sezione><Riga ico="📍" sopra="Recapiti e prenotazione · se li hai" t={[s.canale === 'pubblico' ? 'servizio sanitario' : s.canale, s.indirizzo, s.telefono, s.codice && `codice ${s.codice}`].filter(Boolean).join(' · ') || 'Indirizzo, telefono, codice, pubblico o privato'} az={s.canale || s.indirizzo || s.telefono || s.codice ? 'cambia' : 'aggiungi'} apri={() => setRecapiti(true)} /></Sezione> : <>
      <Scelte nome="Pubblico o privato" val={s.canale} scegli={(k) => metti(conCanale(s.canale === k ? '' : k))} opz={[{ k: 'pubblico', t: 'Servizio sanitario', s: 'con il ticket o esente' }, { k: 'privato', t: 'Privato' }]} />
      <div className="gd-due"><Testo eti="Telefono" val={s.telefono} metti={(x) => metti({ telefono: x })} /><Testo eti="Codice prenotazione" val={s.codice} metti={(x) => metti({ codice: x })} /></div>
      <Testo eti="Indirizzo" val={s.indirizzo} metti={(x) => metti({ indirizzo: x })} ph="via e città" /></>}
    </> };
  P.chi = { k: 'chi', w: 'Chi', ico: 'chi', domanda: genere === 'sentire' ? 'Chi senti?' : 'Chi?', vuoto: genere === 'sentire' ? 'Tocca per scegliere' : 'Il medico, chi accompagna', se: genere !== 'sentire',
    val: [s.medico && (nomeNuovo(s.medico) || nomeMedico(s.medico)), s.accompagna && `accompagna ${s.accompagna}`].filter(Boolean).join(' · ') || null,
    corpo: <>
      <Scelte nome="Medico" val={s.medico} scegli={(k) => metti({ medico: s.medico === k ? '' : k })} nuovo={{ eti: 'Un altro medico', ph: 'per esempio Dott.ssa Bianchi', nota: 'nuovo: entra nella rubrica salvando' }}
        opz={medici.map((m) => ({ k: m.id, t: m.nome, s: [m.specialita, genere === 'sentire' ? m.tel || m.cell || m.email : ''].filter(Boolean).join(' · ') }))} />
      {genere !== 'sentire' && <Testo eti="Chi accompagna" val={s.accompagna} metti={(x) => metti({ accompagna: x })} ph="per esempio Francesca, passa alle 7:45" />}
    </> };
  /* 0043: cosa portare si sceglie dall'archivio, come in «Prepararsi» */
  const perCosa = { id: null, tipo: genere === 'sentire' ? 'sentire' : s.tipo, tit: s.tit, origine_id: s.origine || null, medico_id: s.medico && !nomeNuovo(s.medico) ? s.medico : null, canale: s.canale as '' | 'pubblico' | 'privato', senzaRicetta: s.ricetta === 'nonserve' };
  const portaVal = inBreve({ cartellina: s.cartellina, porta: scriviOggetti(s.portaOgg) }, d);
  const portaCorpo = <SceltaCartellina x={perCosa} d={d} voci={s.cartellina} ogg={s.portaOgg} metti={(cartellina, portaOgg) => metti({ cartellina, portaOgg })} />;
  P.serve = { k: 'serve', w: 'Cosa portare', ico: 'serve', domanda: genere === 'sentire' ? 'Cosa tieni sottomano?' : 'Cosa porti?', vuoto: 'Cosa portare', se: true, val: portaVal || null, corpo: portaCorpo };
  const PREP: Opz[] = [{ k: 'A digiuno', t: 'A digiuno' }, { k: 'Vescica piena', t: 'Vescica piena' }, { k: 'Preparazione intestinale', t: 'Preparazione intestinale' },
    { k: 'Sospendere una medicina', t: 'Sospendere una medicina', s: 'scrivi quale e da quando, sotto' }, { k: 'Vestiti comodi', t: 'Vestiti comodi, niente metalli' }];
  P.prep = { k: 'prep', w: 'Preparazione', ico: 'serve', domanda: 'Che preparazione serve?', vuoto: 'Digiuno, acqua…', se: true,
    val: [...s.prep, s.prepAltro].filter(Boolean).join(' · ') || null,
    corpo: <><Scelte multi nome="Preparazione" val={s.prep} scegli={(k) => metti({ prep: tog(s.prep, k) })} opz={PREP} />
      <Testo eti="Altro…" val={s.prepAltro} metti={(x) => metti({ prepAltro: x })} ph="come scritto dal medico o dal centro" /></> };
  const domandeVal = [...s.aperte.map((id) => `A cosa serve ${d.farmaci.find((f) => f.id === id)?.nome ?? ''}?`), s.domande.trim()].filter(Boolean);
  P.domande = { k: 'domande', w: genere === 'sentire' ? 'Cosa chiedere' : 'Domande', ico: 'perche', domanda: genere === 'sentire' ? 'Cosa chiedere?' : 'Domande da fare al medico', vuoto: 'Se ce ne sono', se: genere !== 'sentire',
    val: domandeVal.join(' · ') || null,
    corpo: <>{aperte.length > 0 && <><p className="gd-sotto">Domande aperte («Non lo so»): toccale per aggiungerle</p>
      <Scelte multi nome="Domande aperte" val={s.aperte} scegli={(k) => metti({ aperte: tog(s.aperte, k) })} opz={aperte.map((f) => ({ k: f.id, t: `A cosa serve ${f.nome}?` }))} /></>}
      <Testo lungo eti={aperte.length ? 'Altro…' : 'Con parole tue'} val={s.domande} metti={(x) => metti({ domande: x })} /></> };
  P.perche = { k: 'perche', w: fatto ? 'Chi l’aveva chiesto' : 'Perché', ico: 'perche', domanda: fatto ? 'Chi l’aveva chiesto?' : 'Da dove nasce?', vuoto: 'Se nasce da una visita o un esame', se: true,
    val: s.anche.length + s.aspetta.length + (s.origine ? 1 : 0) > 1 ? `Dopo ${s.anche.length + s.aspetta.length + (s.origine ? 1 : 0)} passi insieme` : s.aspetta.length ? `Dopo «${d.agenda.find((x) => x.id === s.aspetta[0])?.tit ?? ''}», ancora da fare` : s.origine ? (() => { const e = d.eventi.find((x) => x.id === s.origine); return e ? `Chiesto da «${e.tit || TIPI_EVENTO[e.tipo]?.eti}», ${cortoEv(e)}` : null; })() : s.note || null,
    corpo: <><Scelte nome="Nasce da" val={s.origine} scegli={(k) => metti({ origine: s.origine === k ? '' : k })}
      opz={[...(daEvento && !recenti.includes(daEvento) ? [daEvento] : []), ...recenti].map((e) => ({ k: e.id, t: e.tit || TIPI_EVENTO[e.tipo]?.eti || 'Passo', s: `${TIPI_EVENTO[e.tipo]?.eti ?? ''} · ${cortoEv(e)}` }))} />
      {/* 16/12: per una cosa già fatta si chiedeva ma non si salvava da nessuna parte */}
      {!fatto && <Testo lungo eti="Altro… (perché, con parole tue)" val={s.note} metti={(x) => metti({ note: x })} />}</> };
  /* aggiunto dopo una fermata: ciò che nasceva da lei e viene dopo potrebbe nascere da questo. Si chiede, non si indovina */
  const veniva = fatto && daEvento && s.origine === daEvento.id && dataFatto ? d.eventi.filter((e) => e.origine_id === daEvento.id && !e.percorso_suo && e.data >= dataFatto).sort((a, b) => a.data.localeCompare(b.data)) : [];
  P.poi = { k: 'poi', w: 'Cosa è venuto dopo', ico: 'perche', domanda: 'Chi ha chiesto quello che viene dopo?', vuoto: veniva.map((e) => `«${e.tit}»`).join(', '), se: true,
    val: veniva.length && veniva.every((e) => s.poi[e.id]) ? veniva.map((e) => `«${e.tit}»: ${s.poi[e.id] === 'questa' ? 'questo esame' : s.poi[e.id] === 'prima' ? 'come prima' : 'non lo so'}`).join(' · ') : null,
    corpo: <>{veniva.map((e) => <div key={e.id}>{guidata ? <p className="pv-domanda">Dopo c’è «{e.tit}», {delEv(e)}. <b>Chi l’ha chiesto?</b></p> : <p className="gd-sotto">«{e.tit}», {cortoEv(e)}: chi l’ha chiesto?</p>}
      <Scelte nome={e.tit} val={s.poi[e.id] ?? ''} scegli={(k) => metti({ poi: { ...s.poi, [e.id]: k } })} opz={[{ k: 'questa', t: 'Questo esame', s: 'si mette in mezzo' }, { k: 'prima', t: `«${daEvento?.tit}» del ${corto(daEvento?.data)}`, s: 'resta dov’è adesso' }, { k: 'nonso', t: 'Non lo so', s: 'resta dov’è adesso' }]} /></div>)}</> };
  P.come = { k: 'come', w: 'Come', ico: 'dove', domanda: 'Come lo senti?', vuoto: 'Telefono, messaggio, email',
    val: s.modalita ? NOMI_MODALITA[s.modalita as keyof typeof NOMI_MODALITA] : null,
    corpo: <Scelte nome="Come" val={s.modalita} scegli={(k) => metti({ modalita: k })} opz={[{ k: 'telefono', t: 'Al telefono' }, { k: 'messaggio', t: 'Con un messaggio' }, { k: 'email', t: 'Per email' }, { k: 'video', t: 'In video' }]} /> };
  P.percorso = { k: 'percorso', w: 'Fa parte di', ico: 'perche', domanda: 'Fa parte di…?', vuoto: 'Un percorso, una diagnosi, o una cosa a sé', se: true,
    val: continua ? `Continua «${nomePercorsoMedico}»` : testoParte(parte, d, dataFatto || oggi),
    corpo: <>{ultimoDelMedico && <p className="gd-sotto">{nomeMedico(s.medico)} segue già «{nomePercorsoMedico}»: ultima volta {ilEv(ultimoDelMedico)}.</p>}
      <Scelte nome="Fa parte di" val={continua ? `p:${ultimoDelMedico!.id}` : parte} scegli={(k) => metti({ percorso: k === parte ? 'se' : k })}
        nuovo={{ eti: 'Una diagnosi nuova', ph: 'con le parole del medico, per esempio «sinusite»', nota: 'diagnosi nuova: nasce salvando' }}
        opz={[...(ultimoDelMedico ? [{ k: `p:${ultimoDelMedico.id}`, t: `Continua «${nomePercorsoMedico}»`, s: `viene dopo «${ultimoDelMedico.tit || TIPI_EVENTO[ultimoDelMedico.tipo]?.eti}» ${delEv(ultimoDelMedico)}` }] : []),
          ...opzioniParte(d, mAree, { data: dataFatto || oggi, aree: [], medico_id: s.medico && !nomeNuovo(s.medico) ? s.medico : null })
            .filter((o) => !(ultimoDelMedico && percorsoMedico && o.k.startsWith('p:') && percorsoMedico.membri.some((m) => m.ev.id === o.k.slice(2)))),
          ...(parte && !parte.startsWith(NUOVO) && parte !== 'se' && !opzioniParte(d, mAree, { data: dataFatto || oggi, aree: [], medico_id: s.medico || null }).some((o) => o.k === parte) && !(ultimoDelMedico && parte === `p:${ultimoDelMedico.id}`)
            ? [{ k: parte, t: testoParte(parte, d, dataFatto || oggi) ?? '' }] : []),
          { k: 'se', t: 'Una cosa a sé', s: 'va nel diario: si collega quando vuoi' }]} />
      <button type="button" className="tf-link gd-altro" onClick={() => setAltraParte(true)}>Un altro percorso o un’altra diagnosi…</button>
      {altraParte && <FoglioFaParte d={d} aree={mAree} ctx={{ data: dataFatto || oggi, aree: [], medico_id: s.medico || null }} val={parte} titolo="Fa parte di…"
        chiudi={() => setAltraParte(false)} scegli={(k) => { metti({ percorso: k || 'se' }); setAltraParte(false); }} />}</> };
  /* ---- già fatto */
  P.programmato = { k: 'programmato', w: 'Era in programma', ico: 'perche', domanda: 'Era in programma?', vuoto: 'Tocca per scegliere',
    val: s.programmati.length ? `${s.programmati.map((id) => d.agenda.find((a) => a.id === id)?.tit).filter(Boolean).join(' · ')} · si segna fatto` : visti.includes('programmato') ? 'No, è una cosa nuova' : null,
    corpo: <><Scelte multi nome="Era in programma" val={s.programmati} scegli={(k) => {
      const prog = tog(s.programmati, k); const a = d.agenda.find((x) => x.id === prog[0]);
      metti({ programmati: prog, ...(a && !s.tit ? { tit: a.tit } : {}), ...(a?.medico_id && !s.medico ? { medico: a.medico_id } : {}), ...(a?.dove && !s.dove ? { dove: a.dove } : {}) });
    }} opz={candidati.map((a) => ({ k: a.id, t: a.tit, s: a.data ? `fissato ${lungo(a.data)}` : a.entro ? `da fare entro ${lungo(a.entro)}` : daFissare(a) }))} />
      <p className="gd-sotto">{genere === 'visita' ? 'Una visita' : genere === 'sentito' ? 'Una telefonata' : 'Un esame'} può chiuderne più d’uno. Se non c’era in programma, passa avanti.</p></> };
  P.giorno = { k: 'giorno', w: 'Quando', ico: 'quando', domanda: genere === 'esame' || genere === 'imaging' ? 'Quando è stato fatto?' : genere === 'sentito' ? 'Quando l’hai sentito?' : 'Quando è stata fatta?', vuoto: 'Tocca per scegliere',
    val: dataFatto ? `${s.giorno === 'mese' ? `A ${mese(dataFatto)}` : dataFatto === oggi ? 'Oggi' : lungo(dataFatto)}${s.oraF ? `, ${s.oraF}` : ''}` : null,
    corpo: <><Scelte nome="Quando" val={s.giorno} scegli={(k) => metti({ giorno: k })} opz={[{ k: 'oggi', t: 'Oggi' }, { k: 'ieri', t: 'Ieri' }, { k: 'altro', t: 'Un altro giorno', s: guidata ? 'dal calendario' : undefined }, ...(guidata ? [{ k: 'mese', t: 'Non ricordo il giorno', s: 'scegli solo il mese' }] : [])]} />
      {(genere === 'esame' || genere === 'imaging') && <p className="gd-sotto">Il giorno in cui è stato fatto, non quello in cui è arrivato l’esito.</p>}
      {s.giorno === 'mese' && <ScegliMese val={dataFatto.slice(0, 7)} oggi={oggi} metti={(x) => metti({ dataF: x ? `${x}-01` : '' })} />}
      <div className="gd-due">{s.giorno === 'altro' && <Testo eti="Giorno" tipo="date" val={s.dataF} metti={(x) => metti({ dataF: x })} />}{s.giorno !== 'mese' && <Testo eti="Ora (se la sai)" tipo="time" val={s.oraF} metti={(x) => metti({ oraF: x })} />}</div></> };
  /* risposte alle domande aperte, quando si è sentito il medico o si è stati in visita */
  const risposte = aperte.length > 0 && (genere === 'visita' || genere === 'sentito') ? <>
    <p className="gd-sotto">Domande aperte: ti ha risposto?</p>
    {aperte.map((f) => <div key={f.id} className="gd-risp"><b>A cosa serve {f.nome}?</b>
      <Scelte nome={`Risposta per ${f.nome}`} val={s.risposte[f.id] ?? ''} scegli={(k) => metti({ risposte: { ...s.risposte, [f.id]: s.risposte[f.id] === k ? '' : k } })}
        opz={[...attive.map((p) => ({ k: p.id, t: `Per ${p.nome.toLowerCase()}` })), { k: 'no', t: 'Non me l’ha detto', s: 'la domanda resta aperta' }]} /></div>)}
  </> : null;
  P.detto = { k: 'detto', w: genere === 'esame' || genere === 'imaging' ? 'Il referto' : 'Cosa ha detto', ico: 'serve', domanda: genere === 'esame' ? 'Il referto e i valori' : genere === 'imaging' ? 'Il referto' : 'Cosa ha detto il medico?', vuoto: genere === 'esame' ? 'Foto o PDF, i valori' : genere === 'imaging' ? 'Foto o PDF, la conclusione' : genere === 'sentito' ? 'Con parole tue, o la foto del messaggio' : 'Foto del referto o parole tue', se: true,
    val: [file && `📎 ${file.name}`, s.nonAncora && 'Referto da ritirare', s.link.trim() && 'immagini: indicato dove', s.testo.trim() && `«${s.testo.trim().slice(0, 40)}${s.testo.trim().length > 40 ? '…' : ''}»`, righe.filter((r) => r.nome.trim() && r.valore.trim()).length ? `${righe.filter((r) => r.nome.trim() && r.valore.trim()).length} valori` : ''].filter(Boolean).join(' · ') || null,
    corpo: <>
      <label className="gd-file"><input type="file" accept="application/pdf,image/*" capture="environment" onChange={(e) => { setFile(e.target.files?.[0] ?? null); metti({ nonAncora: false }); }} />
        <span className="gd-file-i" aria-hidden="true">📷</span><span><b>{file ? file.name : 'Fotografa o carica il referto'}</b><small>foto o PDF: lo ritrovi nell’archivio</small></span></label>
      {(genere === 'esame' || genere === 'imaging') && !file && <Scelte multi nome="Referto" val={s.nonAncora ? ['no'] : []} scegli={() => metti({ nonAncora: !s.nonAncora })} opz={[{ k: 'no', t: 'Non ce l’ho ancora', s: 'diventa un promemoria «referto da ritirare»' }]} />}
      {genere === 'esame' ? <><p className="gd-sotto">I valori, come stampati (se vuoi, anche dopo)</p><ValoriReferto d={d} righe={righe} setRighe={setRighe} /></>
        : genere === 'imaging' ? <><Testo lungo eti="La conclusione, come è scritta" val={s.testo} metti={(x) => metti({ testo: x })} />
          <Testo eti="Il CD o il link delle immagini" val={s.link} metti={(x) => metti({ link: x })} ph="dove sono, o l’indirizzo per vederle" /></>
        : <Testo lungo eti="Con parole tue" val={s.testo} metti={(x) => metti({ testo: x })} />}
      {risposte}
    </> };
  const ENTRO_DEC: Opz[] = [{ k: '1', t: 'Entro 1 mese', s: lungo(piuMesi(1)) }, { k: '2', t: 'Entro 2 mesi', s: lungo(piuMesi(2)) }, { k: '3', t: 'Entro 3 mesi', s: lungo(piuMesi(3)) }, { k: '6', t: 'Entro 6 mesi', s: lungo(piuMesi(6)) }];
  const DECISIONI: Opz[] = [{ k: 'diagnosi', t: 'Ha indicato una diagnosi' }, { k: 'cure', t: 'Ha prescritto o cambiato una cura', s: 'nuova, dose diversa, sospesa' },
    { k: 'esame', t: 'Ha chiesto un esame' }, { k: 'visita', t: 'Ha chiesto un’altra visita' }, { k: 'controllo', t: 'Un controllo tra…' }, { k: 'niente', t: 'Niente di nuovo' }];
  P.deciso = { k: 'deciso', w: 'Cosa ha deciso', ico: 'perche', domanda: 'Cosa ha deciso?', vuoto: 'Diagnosi, cure, esami, controlli', se: true,
    val: s.decisioni.map((k) => (k === 'controllo' && s.mesi ? `Controllo tra ${s.mesi} ${s.mesi === '1' ? 'mese' : 'mesi'}` : k === 'esame' && s.esameTit.trim() ? `Esame: ${s.esameTit.trim()}` : k === 'visita' && s.visitaTit.trim() ? `Visita: ${s.visitaTit.trim()}` : DECISIONI.find((x) => x.k === k)?.t)).filter(Boolean).join(' · ') || null,
    corpo: <><Scelte multi nome="Cosa ha deciso" val={s.decisioni} scegli={(k) => {
      const dec = k === 'niente' ? ['niente'] : tog(s.decisioni.filter((x) => x !== 'niente'), k);
      /* il controllo ha sempre una durata: 6 mesi finché non se ne sceglie un'altra */
      metti({ decisioni: dec, ...(k === 'controllo' && dec.includes('controllo') && !s.mesi ? { mesi: '6' } : {}) });
    }} opz={DECISIONI} />
      {s.decisioni.includes('esame') && <div className="gd-dec" data-k="esame">
        <Testo eti="Quale esame?" val={s.esameTit} metti={(x) => metti({ esameTit: x })} ph="per esempio esami del sangue: colesterolo e reni" />
        <Scelte nome="Entro quando l'esame" val={s.esameEntro} scegli={(k) => metti({ esameEntro: s.esameEntro === k ? '' : k })} opz={ENTRO_DEC} /></div>}
      {s.decisioni.includes('visita') && <div className="gd-dec" data-k="visita">
        <Testo eti="Quale visita?" val={s.visitaTit} metti={(x) => metti({ visitaTit: x })} ph="per esempio visita oculistica" />
        <Scelte nome="Entro quando la visita" val={s.visitaEntro} scegli={(k) => metti({ visitaEntro: s.visitaEntro === k ? '' : k })} opz={ENTRO_DEC} /></div>}
      {s.decisioni.includes('controllo') && <div className="gd-dec" data-k="controllo"><p className="gd-sotto">Il controllo, tra quanto</p>
        <Scelte nome="Tra quanto" val={s.mesi} scegli={(k) => metti({ mesi: k })} opz={['1', '3', '6', '12'].map((m) => ({ k: m, t: `Tra ${m} ${m === '1' ? 'mese' : 'mesi'}`, s: `entro ${lungo(piuMesi(Number(m)))}` }))} />
        {controlloGia && <><p className="gd-sotto"><b>C’è già un controllo in agenda:</b> «{controlloGia.tit}» {controlloGia.data ? `fissato ${ilEv(controlloGia)}` : controlloGia.entro ? `da prenotare entro il ${corto(controlloGia.entro)}` : 'da prenotare'}. Quello nuovo lo sostituisce?</p>
          <Scelte nome="Sostituisce" val={s.sostituisce || (controlloGia.data ? '' : 'si')} scegli={(k) => metti({ sostituisce: k })} opz={[
            { k: 'si', t: 'Sì, sostituiscilo', s: 'il vecchio si chiude come «non serve più» (non si cancella)' }, { k: 'no', t: 'No, sono due controlli diversi', s: 'restano tutti e due' }]} /></>}
        {/* 13/12/2026: appunti tuoi per il controllo, solo se vuoi (mockup Sem4); l'app non genera domande */}
        <Testo lungo eti="Appunti per il prossimo controllo (se vuoi)" val={s.appunti} metti={(x) => metti({ appunti: x })} ph="per esempio: chiedere del test di memoria" /></div>}
      <p className="gd-sotto">Esami, visite e controlli si salvano con la visita, da prenotare. Diagnosi e cure si scrivono subito dopo.</p></> };
  /* ---- secondo blocco */
  const RICORDA: Opz[] = [{ k: 'ricetta', t: 'Una ricetta da rinnovare', s: 'di una medicina' }, { k: 'referto', t: 'Ritirare un referto' },
    { k: 'documento', t: 'Rinnovare un documento in scadenza', s: 'esenzione, certificato, tessera…' }, { k: 'prenotare', t: 'Prenotare qualcosa' }, { k: 'altro', t: 'Altro…', s: guidata ? 'lo scrivi tu, qui sotto' : 'lo scrivi in alto' }];
  const inCorso = d.farmaci.filter((f) => !f.sospeso);
  const autDi = (id: string) => { const f = d.farmaci.find((x) => x.id === id); return f ? autonomia(f, d.dosi) : null; };
  const docScadenza = d.documenti.filter((x) => x.valido_fino).sort((a, b) => String(a.valido_fino).localeCompare(String(b.valido_fino)));
  const titDa = (k: string, f = s.farmaco, doc = s.documento) => k === 'ricetta' && f ? `Ricetta: ${d.farmaci.find((x) => x.id === f)?.nome ?? nomeNuovo(f)}`
    : k === 'documento' && doc ? `Rinnovare: ${docScadenza.find((x) => x.id === doc)?.etichetta || 'documento'}` : k === 'referto' ? 'Ritirare il referto' : '';
  P.ricorda = { k: 'ricorda', w: 'Cosa', ico: 'perche', domanda: 'Cosa devi ricordare?', vuoto: 'Tocca per scegliere',
    val: s.ricorda ? [RICORDA.find((x) => x.k === s.ricorda)?.t, s.farmaco && (d.farmaci.find((x) => x.id === s.farmaco)?.nome ?? nomeNuovo(s.farmaco))].filter(Boolean).join(' · ') : null,
    corpo: <>
      <Scelte nome="Cosa" val={s.ricorda} scegli={(k) => metti({ ricorda: k, ...(!s.tit.trim() || s.tit === titDa(s.ricorda) ? { tit: titDa(k) } : {}) })} opz={RICORDA} />
      {s.ricorda === 'ricetta' && <><p className="gd-sotto">Di quale medicina</p>
        <Scelte nome="Medicina" val={s.farmaco} scegli={(k) => metti({ farmaco: k, ...(!s.tit.trim() || s.tit === titDa('ricetta') ? { tit: titDa('ricetta', k) } : {}) })}
          nuovo={{ eti: 'Un’altra medicina', ph: 'il nome sulla scatola', nota: 'nuova: entra nelle cure salvando' }}
          opz={inCorso.map((f) => { const a = autonomia(f, d.dosi), r = residuo(f, d.dosi); return { k: f.id, t: f.nome, s: a !== null ? `bastano ancora ${a} giorni · fino al ${lungo(piu(a))}` : r !== null ? `ne restano ${r} ${f.unita || 'dosi'} (al bisogno: i giorni non si possono contare)` : 'la scorta non è contata' }; })} /></>}
      {s.ricorda === 'documento' && <><p className="gd-sotto">Quale documento</p>
        {docScadenza.length ? <Scelte nome="Documento" val={s.documento} scegli={(k) => metti({ documento: k, ...(!s.tit.trim() || s.tit === titDa('documento') ? { tit: titDa('documento', s.farmaco, k) } : {}) })}
          opz={docScadenza.map((x) => ({ k: x.id, t: x.etichetta || x.tipo_doc, s: `vale fino al ${lungo(String(x.valido_fino))}` }))} />
          : <p className="gd-sotto">Nessun documento con una scadenza nell’archivio: scrivi in alto quale.</p>}</>}
    </> };
  const finisce = s.farmaco ? autDi(s.farmaco) : null;
  const scade = s.documento ? docScadenza.find((x) => x.id === s.documento)?.valido_fino ?? null : null;
  P.entroR = { k: 'entroR', w: 'Entro quando', ico: 'quando', domanda: 'Entro quando?', vuoto: 'Tocca per scegliere',
    val: s.entro ? lungo(s.entro) : null,
    corpo: <><Scelte nome="Entro quando" val={s.entroK} scegli={(k) => metti({ entroK: k, entro:
      k === 'finisce' && finisce !== null ? piu(Math.max(0, finisce - 7)) : k === 'scade' && scade ? piu(-30, String(scade)) : k === 'sett' ? piu(7) : k === 'mese' ? piuMesi(1) : '' })}
      opz={[...(finisce !== null ? [{ k: 'finisce', t: 'Prima che finisca la medicina', s: `una settimana prima: ${lungo(piu(Math.max(0, finisce - 7)))}` }] : []),
        ...(scade ? [{ k: 'scade', t: 'Prima che scada il documento', s: `un mese prima: ${lungo(piu(-30, String(scade)))}` }] : []),
        { k: 'sett', t: 'Entro una settimana', s: lungo(piu(7)) }, { k: 'mese', t: 'Entro un mese', s: lungo(piuMesi(1)) }, { k: 'data', t: 'Entro un’altra data' }]} />
      {s.entroK === 'data' && <Testo eti="Entro il" tipo="date" val={s.entro} metti={(x) => metti({ entro: x })} />}</> };
  P.chiR = { k: 'chiR', w: 'Chi se ne occupa', ico: 'chi', domanda: 'Chi se ne occupa?', vuoto: 'Se lo sai', se: true,
    val: s.accompagna.trim() || null,
    corpo: <Testo eti="Chi" val={s.accompagna} metti={(x) => metti({ accompagna: x })} ph="per esempio Francesca, o io" /> };
  /* sintomo o episodio */
  P.quandoN = { k: 'quandoN', w: 'Quando', ico: 'quando', domanda: 'Quando è successo?', vuoto: 'Tocca per scegliere',
    val: dataFatto ? `${s.giorno === 'mese' ? `A ${mese(dataFatto)}` : dataFatto === oggi ? 'Oggi' : lungo(dataFatto)}${s.oraF ? `, ${s.oraF}` : ''}` : null,
    corpo: <><Scelte nome="Quando" val={s.giorno} scegli={(k) => metti({ giorno: k, ...(k === 'adesso' ? { oraF: new Date().toTimeString().slice(0, 5) } : {}) })}
      opz={[{ k: 'adesso', t: 'Adesso' }, { k: 'oggi', t: 'Oggi' }, { k: 'ieri', t: 'Ieri' }, { k: 'altro', t: 'Un altro giorno', s: guidata ? 'dal calendario' : undefined }, ...(guidata ? [{ k: 'mese', t: 'Non ricordo il giorno', s: 'scegli solo il mese' }] : [])]} />
      {s.giorno === 'mese' && <ScegliMese val={dataFatto.slice(0, 7)} oggi={oggi} metti={(x) => metti({ dataF: x ? `${x}-01` : '' })} />}
      <div className="gd-due">{s.giorno === 'altro' && <Testo eti="Giorno" tipo="date" val={s.dataF} metti={(x) => metti({ dataF: x })} />}{s.giorno !== 'mese' && <Testo eti="Ora (se la sai)" tipo="time" val={s.oraF} metti={(x) => metti({ oraF: x })} />}</div></> };
  const DURATA: Opz[] = [{ k: 'Meno di un’ora', t: 'Meno di un’ora' }, { k: 'Qualche ora', t: 'Qualche ora' }, { k: 'Tutto il giorno', t: 'Tutto il giorno' }, { k: 'Più giorni', t: 'Più giorni' }, { k: 'È ancora in corso', t: 'È ancora in corso' }];
  P.durata = { k: 'durata', w: 'Quanto è durato', ico: 'quando', domanda: 'Quanto è durato?', vuoto: 'Se lo sai', se: true,
    val: s.durata || null, corpo: <Scelte nome="Durata" val={s.durata} scegli={(k) => metti({ durata: s.durata === k ? '' : k })} opz={DURATA} /> };
  P.fattoN = { k: 'fattoN', w: 'Cosa è stato fatto', ico: 'serve', domanda: 'Cosa è stato fatto?', vuoto: 'Una medicina, il medico…', se: true,
    val: s.fatto.map((k) => (k === 'medicina' ? nomiUsate(s.usate, d.farmaci).join(', ') || 'Una medicina' : k === 'rimedio' ? s.rimedio.trim() || 'Un rimedio' : ({ medico: 'Sentito il medico', niente: 'Niente' } as Record<string, string>)[k])).filter(Boolean).join(' · ') || null,
    corpo: <><Scelte multi nome="Cosa è stato fatto" val={s.fatto} scegli={(k) => metti({ fatto: k === 'niente' ? ['niente'] : tog(s.fatto.filter((x) => x !== 'niente'), k) })}
      opz={[{ k: 'medicina', t: 'Una medicina o una medicazione', s: 'compresse, gocce, pomata, garza, cerotto…' }, { k: 'rimedio', t: 'Un rimedio senza medicine', s: 'ghiaccio, impacco, riposo, massaggio', ico: '🧊' }, { k: 'medico', t: 'Sentito il medico', s: 'dopo il salvataggio lo registri' }, { k: 'niente', t: 'Niente' }]} />
      {s.fatto.includes('medicina') && <CureUsate farmaci={d.farmaci} val={s.usate} metti={(usate) => metti({ usate })} />}
      {s.fatto.includes('rimedio') && <Testo eti="Quale rimedio" val={s.rimedio} metti={(x) => metti({ rimedio: x })} ph="per esempio ghiaccio per 10 minuti" />}
      <Testo lungo eti="Con parole tue" val={s.testo} metti={(x) => metti({ testo: x })} ph="cosa è successo, come è andata" /></> };
  P.diagnosiN = { k: 'diagnosiN', w: 'Di quale diagnosi', ico: 'chi', domanda: 'Di quale diagnosi?', vuoto: 'Se lo sai', se: true,
    val: s.diagnosi.length ? attive.find((p) => p.id === s.diagnosi[0])?.nome ?? nomeNuovo(s.diagnosi[0]!) : null,
    corpo: <><Scelte nome="Diagnosi" val={s.diagnosi[0] ?? ''} scegli={(k) => metti({ diagnosi: s.diagnosi[0] === k ? [] : [k] })} opz={attive.map((p) => ({ k: p.id, t: p.nome }))}
      nuovo={{ eti: 'Un’altra diagnosi', ph: 'con le parole del medico', nota: 'nuova: si aggiunge salvando' }} />
      <p className="gd-sotto">Va nel suo diario: lo ritrovi aprendo la diagnosi, da mostrare al medico.</p></> };
  P.diagnosi = { k: 'diagnosi', w: 'Di quali diagnosi è', ico: 'chi', domanda: 'Di quali diagnosi è?', vuoto: 'Se lo sai', se: true,
    val: s.diagnosi.map((id) => attive.find((p) => p.id === id)?.nome ?? nomeNuovo(id)).filter(Boolean).join(' · ') || null,
    corpo: <><Scelte multi nome="Diagnosi" val={s.diagnosi} scegli={(k) => metti({ diagnosi: tog(s.diagnosi, k) })} opz={attive.map((p) => ({ k: p.id, t: p.nome }))}
      nuovo={{ eti: 'Un’altra diagnosi', ph: 'con le parole del medico, o «da capire»', nota: 'nuova: si aggiunge salvando' }} />
      <p className="gd-sotto">Un esame può valere per più diagnosi. Puoi farlo anche dopo, dalla scheda dell’esame.</p></> };

  P.scopo = { k: 'scopo', w: 'A cosa serve', ico: 'perche', domanda: 'A cosa serve?', vuoto: 'Una diagnosi, qualcosa di nuovo, da capire…', se: true,
    val: testoScopo(s.sc, d),
    corpo: <CorpoScopo d={d} aree={mAree} st={s.sc} metti={(v) => metti({ sc: { ...s.sc, ...v } })}
      x={{ aree: d.eventi.find((e) => e.id === s.origine)?.aree ?? [], medico_id: s.medico && !nomeNuovo(s.medico) ? s.medico : null, origine_id: s.origine || null }} /> };

  const ordine: string[] = genere === 'da-visita' ? ['ricetta', 'quando', 'dove', 'chi', 'serve', 'domande', 'perche']
    : genere === 'da-esame' ? ['ricetta', 'quando', 'dove', 'prep', 'chi', 'perche']
    : genere === 'sentire' ? ['chi', 'come', 'domande', 'quando']
    : genere === 'promemoria' ? ['ricorda', 'entroR', 'chiR']
    : genere === 'visita' ? [...(candidati.length ? ['programmato'] : []), 'giorno', 'chi', ...(!chiudeImpegno ? ['percorso'] : []), 'dove', 'detto', 'deciso']
    : genere === 'sentito' ? [...(candidati.length ? ['programmato'] : []), 'chi', ...(!chiudeImpegno ? ['percorso'] : []), 'come', 'giorno', 'detto', 'deciso']
    : genere === 'nota' ? ['quandoN', 'durata', 'fattoN', 'diagnosiN']
    : [...(candidati.length ? ['programmato'] : []), 'giorno', 'dove', 'detto', ...(!chiudeImpegno && recenti.length ? ['perche'] : []), ...(veniva.length && !chiudeImpegno ? ['poi'] : []), 'scopo'];
  const passi = ordine.map((k) => P[k]!);
  /* ---- il percorso a passi: le stesse domande, raggruppate (16/12/2026, PV14–14c per le cose da fare) */
  type Gruppo = { k: string; nome: string; tit: string; ico: string; ps: string[] };
  const NOME_VAR: Record<string, string> = { ricovero: 'Un ricovero', intervento: 'Un intervento', fisioterapia: 'La fisioterapia', vaccino: 'Un vaccino', certificato: 'Un certificato', altro: 'Una cosa' };
  const G = (k: string, nome: string, tit: string, icoG: string, ps: string[]): Gruppo => ({ k, nome, tit, ico: icoG, ps: ps.filter((x) => P[x]) });
  const percorsoG = G('percorso', 'Percorso', 'Dove va nella storia?', '🚇', ['perche', ...(veniva.length && !chiudeImpegno ? ['poi'] : [])]);
  const gruppi: Gruppo[] = [
    G('cosa', 'Cosa', fatto ? 'Racconta cosa è successo' : genere === 'sentire' ? 'Per cosa lo senti?' : 'Cosa c’è da fare?', '', [...(genere === 'promemoria' ? ['ricorda'] : []), ...(fatto && candidati.length ? ['programmato'] : [])]),
    ...(genere === 'da-visita' ? [G('quando', 'Quando', 'Quando?', '📅', ['quando']), G('chi', 'Chi e dove', 'Chi, e dove?', '🩺', ['chi', 'dove']), percorsoG, G('serve', 'Cosa serve', 'Cosa serve?', '🎒', ['ricetta', 'serve', 'domande'])]
      : genere === 'da-esame' ? [G('quando', 'Quando', 'Quando?', '📅', ['quando']), G('chi', 'Chi e dove', 'Dove, e con chi?', '🏥', ['dove', 'chi']), percorsoG, G('serve', 'Cosa serve', 'Cosa serve?', '🎒', ['ricetta', 'prep', 'serve'])]
      : genere === 'sentire' ? [G('chi', 'Chi e come', 'Chi senti, e come?', '📞', ['chi', 'come']), G('quando', 'Quando', 'Quando lo senti?', '📅', ['quando']), percorsoG, G('domande', 'Cosa chiedere', 'Cosa chiedere?', '❓', ['domande', 'serve'])]
      : genere === 'promemoria' ? [G('quando', 'Quando', 'Entro quando?', '📅', ['entroR']), G('chi', 'Chi', 'Chi se ne occupa?', '🙋', ['chiR'])]
      : genere === 'nota' ? [G('quando', 'Quando', 'Quando è successo?', '📅', ['quandoN', 'durata']), G('fatto', 'Cosa si è fatto', 'Cosa è stato fatto?', '💊', ['fattoN']), G('diagnosi', 'Diagnosi', 'Di quale diagnosi?', '🏷️', ['diagnosiN'])]
      : [G('quando', 'Quando', 'Quando è stato fatto?', '📅', ['giorno']), G('chi', 'Chi e dove', 'Dove, e con chi?', '🏥', ['dove', 'chi']), percorsoG, G('detto', 'Il referto', genere === 'esame' ? 'Il referto e i valori' : 'Il referto', '📄', ['detto']), G('scopo', 'A cosa serve', 'A cosa serve?', '❔', ['scopo'])]),
    G('riepilogo', 'Riepilogo', 'Ricontrolla e salva', '🗺️', []),
  ];
  const vaiFase = (i: number) => { setErrore(undefined); setFase(i); };
  const vaiA = (k: string | null) => { if (!guidata) { setAperto(k); return; } const i = k ? gruppi.findIndex((g) => g.ps.includes(k)) : 0; setDaRiepilogo(false); setFase(Math.max(0, i)); };
  const prossimo = (dopo: string | null) => {
    const i = dopo ? ordine.indexOf(dopo) : -1;
    return ordine.slice(i + 1).find((k) => !P[k]!.val && !visti.includes(k)) ?? null;
  };
  const avanti = (da: string) => { setVisti((v) => [...v, da]); setAperto(prossimo(da)); };
  /* la domanda di prima; dalla prima si torna alla scheda */
  const dietro = () => { const i = aperto ? ordine.indexOf(aperto) : 0; setAperto(i > 0 ? ordine[i - 1]! : null); };
  usePasso(() => { if (chiedi) { setChiedi(false); return true; } if (guidata) { if (daRiepilogo) { setDaRiepilogo(false); vaiFase(gruppi.length - 1); return true; } if (fase > 0) { vaiFase(fase - 1); return true; } return false; } if (aperto) { dietro(); return true; } return false; });
  const inizia = () => { if (s.tit.trim()) { setSuggOn(false); setAperto(prossimo(null)); } };

  /* -------------------------------------------------- titolo, colore, salvataggio */
  const tipoEv = s.tipo;
  const col = genere === 'sentire' ? 'var(--visita)' : TIPI_EVENTO[tipoEv]?.colore ?? 'var(--visita)';
  const ico = genere === 'sentire' ? '📞' : genere === 'sentito' ? '✉️' : genere === 'promemoria' ? '📌' : genere === 'da-visita' ? '📅' : TIPI_EVENTO[tipoEv]?.icona ?? '🏥';
  const titolo = ({ 'da-visita': 'Una visita da fare', 'da-esame': 'Un esame da fare', sentire: 'Sentire il medico', promemoria: 'Un promemoria', visita: 'Una visita fatta', sentito: 'Ho sentito il medico',
    esame: tipoEv === 'imaging' ? 'Un esame per immagini fatto' : 'Un esame fatto', imaging: 'Un esame per immagini fatto', nota: 'Un sintomo o un episodio' } as Record<Genere, string>)[genere];
  const cosaPh = ({ 'da-visita': 'Che visita è?', 'da-esame': 'Che esame è?', sentire: 'Per cosa lo senti?', promemoria: 'Cosa devi ricordare?', visita: 'Che visita è stata?', sentito: 'Chi hai sentito, e per cosa?',
    esame: 'Che esame è stato?', imaging: 'Che esame è stato?', nota: 'Cosa è successo?' } as Record<Genere, string>)[genere];
  const riassunto = [s.tit.trim(), fatto ? (dataFatto ? (s.giorno === 'mese' ? `a ${mese(dataFatto)}` : dataFatto === oggi ? 'oggi' : lungo(dataFatto)) : '') : genere === 'promemoria' ? P.entroR.val : P.quando.val].filter(Boolean).join(' · ');

  async function salva() {
    if (!s.tit.trim()) { setErrore(`Scrivi in alto ${cosaPh.toLowerCase().replace('?', '')}.`); vaiA(null); titRef.current?.focus(); return; }
    if (fatto && !dataFatto) { setErrore('Manca il giorno in cui è stata fatta.'); vaiA(genere === 'nota' ? 'quandoN' : 'giorno'); return; }
    if (fatto && dataFatto > oggi) { setErrore('Una cosa già fatta non può avere una data futura.'); vaiA(genere === 'nota' ? 'quandoN' : 'giorno'); return; }
    if (!fatto && s.quando === 'fissata' && !s.data) { setErrore('Manca il giorno dell’appuntamento.'); vaiA('quando'); return; }
    if (ordine.includes('scopo') && scopoValido(s.sc)) { setErrore(scopoValido(s.sc)); vaiA('scopo'); return; }
    if (valoriAmbigui(d, righe).length) { setErrore(testoAmbigui(valoriAmbigui(d, righe))); vaiA('detto'); return; }
    setInvio(true); setErrore(undefined);
    const st = s;
    try {
      /* i nomi scritti a mano nelle scelte («＋ un altro…») diventano schede vere, poi il resto si salva come sempre */
      const crea = async (cosa: string, corpo: Record<string, unknown>) => (await chiama(Id, `/api/persone/${personaId}/${cosa}`, post(corpo))).id;
      const risolto: Partial<typeof st> = {};
      if (nomeNuovo(st.medico)) { risolto.medico = await crea('medici', { nome: nomeNuovo(st.medico) }); metti({ medico: risolto.medico }); }
      /* 0056: le cose usate per un sintomo si collegano DOPO aver salvato il sintomo (vedi sotto): quelle nuove entrano
         nelle cure da lì, al bisogno e nate dal sintomo, ognuna con la sua dose */
      if (genere === 'nota' && st.fatto.includes('medicina')) risolto.usate = chiudiUsate(st.usate, d.farmaci);
      if (nomeNuovo(st.farmaco)) { risolto.farmaco = await crea('farmaci', { nome: nomeNuovo(st.farmaco), dal: oggi }); metti({ farmaco: risolto.farmaco }); }
      if (st.diagnosi.some((k) => nomeNuovo(k))) {
        const ids: string[] = [];
        /* l'area serve: quella del passo da cui nasce, altrimenti «generale» (si cambia dalla diagnosi) */
        const prima = (st.origine ? d.eventi.find((e) => e.id === st.origine)?.aree : null)?.[0] ?? d.aree.find((a) => a.id === 'generale')?.id ?? d.aree[0]?.id ?? 'generale';
        for (const k of st.diagnosi) { ids.push(nomeNuovo(k) ? await crea('condizioni', { nome: nomeNuovo(k), area: prima, dal: dataFatto || '' }) : k); metti({ diagnosi: [...ids, ...st.diagnosi.slice(ids.length)] }); }
        risolto.diagnosi = ids;
      }
      const s = { ...st, ...risolto };
      /* aspetta solo cose ancora da fare: nasce da chi le ha chieste */
      const daAspetta = d.agenda.find((a) => s.aspetta.includes(a.id) && a.origine_id)?.origine_id ?? null;
      const daEv = s.origine || daAspetta, origineEv = daEv ? d.eventi.find((e) => e.id === daEv) : null;
      const prog = s.programmati.map((id) => d.agenda.find((a) => a.id === id)).filter((a): a is NonNullable<typeof a> => Boolean(a));
      const aree = origineEv?.aree ?? prog[0]?.aree ?? [];
      let id: string;
      const coda: { cosa: string; id: string | null }[] = [];
      if (!fatto) {
        const entro = s.quando === 'entro' ? (s.entroK === 'data' ? s.entro : entroCalcolato(s.entroK)) || null : genere === 'promemoria' ? s.entro || null : null;
        const corpo = {
          tit: s.tit.trim(), tipo: genere === 'sentire' ? 'sentire' : s.tipo, genere: variante === 'altro' ? '' : variante, data: s.quando === 'fissata' ? s.data || null : null, ora: s.quando === 'fissata' ? s.ora : '', entro,
          dove: genere === 'sentire' ? NOMI_MODALITA[s.modalita as keyof typeof NOMI_MODALITA] ?? '' : s.dove.trim(), indirizzo: s.indirizzo.trim(), telefono: s.telefono.trim(), codice: s.codice.trim(),
          canale: s.canale, priorita: s.ricetta === 'si' ? prioVera : '', nre: s.ricetta === 'si' ? s.nre.trim() : '', nre_scade: s.ricetta === 'si' && s.nre_scade ? s.nre_scade : null,
          ricetta: ({ si: 'c_e', no: 'manca', nonserve: 'non_serve' } as Record<string, string>)[s.ricetta] ?? '',
          medico_id: s.medico || null, accompagna: s.accompagna.trim(),
          cartellina: s.cartellina, porta: scriviOggetti(s.portaOgg),
          preparazione: [...s.prep, s.prepAltro.trim()].filter(Boolean).join('\n'),
          domande: domandeVal.join('\n'), note: s.note.trim(), origine_id: s.origine || daAspetta, anche_da: s.anche, aspetta: s.aspetta, aree,
        };
        id = (await una('cosa', () => chiama(Id, `/api/persone/${personaId}/agenda`, post(corpo)))).id;
        if (file) await una('file', () => carica(`/api/agenda/${id}/allegati`, file));
        if (genere === 'promemoria' && s.ricorda === 'ricetta' && s.farmaco) await una('medicina', () => azioni.collegaA(personaId, { tipo: 'impegno', id }, { tipo: 'medicina', id: s.farmaco }));
      } else {
        const corpo = {
          tipo: s.tipo, data: dataFatto, data_precisa: s.giorno === 'mese' ? 'mese' : 'giorno', ora: s.giorno === 'mese' ? '' : s.oraF, tit: s.tit.trim(), dove: s.dove.trim(), medico_id: s.medico || null,
          /* 0042: si chiedevano anche per una cosa già fatta, ma non si salvavano */
          accompagna: s.accompagna.trim(), canale: s.canale, indirizzo: s.indirizzo.trim(), telefono: s.telefono.trim(), codice: s.codice.trim(),
          testo: s.testo.trim(),
          /* 0056: campi veri, non righe nel testo */
          durata: genere === 'nota' ? DURATA_DA_NOME[s.durata] ?? '' : '', rimedio: genere === 'nota' && s.fatto.includes('rimedio') ? s.rimedio.trim().replace(/\.$/, '') : '', link_immagini: genere === 'imaging' ? conHttps(s.link) : '',
          modalita: genere === 'visita' ? 'presenza' : genere === 'sentito' ? s.modalita || modoDalTitolo(s.tit) : '', aree: aree.length ? aree : passoDopo?.aree.length ? passoDopo.aree : s.diagnosi[0] && genere === 'nota' ? [attive.find((p) => p.id === s.diagnosi[0])?.area ?? ''].filter(Boolean) : [],
          origine_id: prog[0]?.origine_id ?? (s.origine || null), ...(!prog[0]?.origine_id && !s.origine && dopoPasso ? postoIn(d, dopoPasso, dataFatto) : {}), ...(s.origine && s.anche.length ? { anche_da: s.anche } : {}),
          ...(ordine.includes('scopo') ? campiScopo(s.sc) : {}),
          /* 0030: cure e diagnosi spuntate restano salvate sulla visita finché non si scrivono (prova caregiver 14/12) */
          da_scrivere: [s.decisioni.includes('cure') && 'cure', s.decisioni.includes('diagnosi') && 'diagnosi'].filter(Boolean).join(' '),
        };
        /* senza un'area dal percorso, l'esame prende quella delle diagnosi che segue, o della diagnosi nuova */
        if (ordine.includes('scopo') && !corpo.aree.length) corpo.aree = [...new Set(s.sc.scopo === 'segue' ? s.sc.segue.map((k) => d.condizioni.find((p) => p.id === k)?.area).filter((a): a is string => Boolean(a))
          : s.sc.scopo === 'nuovo' && s.sc.area ? [s.sc.area] : [])];
        id = (await una('cosa', () => chiama(Id, `/api/persone/${personaId}/eventi`, post(corpo)))).id;
        for (const a of prog) await una(`fatto${a.id}`, () => azioni.fatto(a.id, id));
        if (ordine.includes('poi')) for (const e of veniva) if (s.poi[e.id] === 'questa') await una(`poi${e.id}`, () => azioni.modifica('eventi', e.id, { origine_id: id }));
        if (file) await una('file', () => carica(`/api/eventi/${id}/allegati`, file));
        if (righe.some((r) => r.nome.trim() && r.valore.trim())) await una('valori', () => salvaValori(d, personaId, id, dataFatto, aree[0] ?? 'generale', righe));
        for (const p of s.diagnosi) await una(`diagnosi${p}`, () => azioni.collegaReferto(p, id));
        /* «Fa parte di…»: diagnosi (anche risolta: torna), diagnosi nuova, o percorso chiuso che riprende */
        if (ordine.includes('percorso') && parte && !(prog[0]?.origine_id ?? s.origine)) await applicaParte(continua && ultimoDelMedico ? `p:${ultimoDelMedico.id}` : parte, { id, data: dataFatto, aree: corpo.aree }, personaId, d, false);
        if (ordine.includes('scopo')) { await una('scopo', () => dopoScopo(s.sc, id, personaId, d, dataFatto, corpo.aree)); metti({ sc: scopoVuoto() }); }
        if (s.nonAncora) await una('ritirare', () => chiama(Id, `/api/persone/${personaId}/agenda`, post({ tit: `Ritirare il referto: ${s.tit.trim()}`, tipo: 'altro', entro: piu(14), dove: s.dove.trim(), origine_id: id, aree })));
        if (s.decisioni.includes('controllo') && sostituisce && controlloGia) await azioni.nonSiFa(controlloGia.id, 'non_serve', `sostituito dal controllo deciso il ${corto(dataFatto)}`);
        if (s.decisioni.includes('controllo')) await chiama(Id, `/api/persone/${personaId}/agenda`, post({ tit: `${titoloControllo(s.tit)} (dopo la visita del ${corto(dataFatto)})`, tipo: 'visita', entro: piuMesi(Number(s.mesi || '6'), dataFatto), medico_id: s.medico || null, origine_id: id, aree, note: s.appunti.trim() }));
        /* esame e visita chiesti: salvati subito, da prenotare, già collegati a questa visita */
        if (s.decisioni.includes('esame')) await chiama(Id, `/api/persone/${personaId}/agenda`, post({ tit: s.esameTit.trim() || `Esame chiesto: ${s.tit.trim()}`, tipo: 'esame', entro: s.esameEntro ? piuMesi(Number(s.esameEntro), dataFatto) : null, origine_id: id, aree }));
        if (s.decisioni.includes('visita')) await chiama(Id, `/api/persone/${personaId}/agenda`, post({ tit: s.visitaTit.trim() || `Visita chiesta: ${s.tit.trim()}`, tipo: 'visita', entro: s.visitaEntro ? piuMesi(Number(s.visitaEntro), dataFatto) : null, origine_id: id, aree }));
        if (s.decisioni.includes('diagnosi')) coda.push({ cosa: `condizioni:da:${id}`, id: null });
        if (s.decisioni.includes('cure')) coda.push({ cosa: 'prescrizioni', id });
        for (const [f, r] of Object.entries(s.risposte)) if (r && r !== 'no') await azioni.curaPer(f, r);
        /* 0056: ogni medicina usata è legata al sintomo con la sua dose; quelle nuove entrano nelle cure, al bisogno */
        if (genere === 'nota' && s.fatto.includes('medicina')) {
          const dose = (nome: string) => (s.usate.dosi?.[nome.toLowerCase()] ?? '').trim();
          for (const f of s.usate.gia) await una(`usa:${f}`, () => chiama(z.unknown(), `/api/eventi/${id}/medicine`, post({ farmaco_id: f, nuova: null, dose: dose(d.farmaci.find((x) => x.id === f)?.nome ?? ''), dal: dataFatto })));
          for (const n of s.usate.nuove) await una(`usa:n:${n.nome}`, () => chiama(z.unknown(), `/api/eventi/${id}/medicine`, post({ farmaco_id: null, nuova: { nome: n.nome, unita: n.unita }, dose: dose(n.nome), dal: dataFatto })));
        }
        if (genere === 'nota' && s.fatto.includes('medico')) coda.push({ cosa: 'sentito', id: null });
      }
      if (coda.length && ricarica) { await ricarica(); cambia({ ...coda[0]!, dopo: [...coda.slice(1), ...(richiesta.dopo ?? [])] }); return; }
      await salvato();
      apriDopo?.(fatto ? 'storia' : 'agenda', id);
    } catch (x) { setErrore(`${entrati.current.has('cosa') ? 'È salvato, ma un pezzo no. Riprova: non si crea due volte. ' : ''}${x instanceof TypeError || !entrati.current.has('cosa') ? messaggio(x) : (x as Error).message}`); } finally { setInvio(false); }
  }

  if (guidata) {
    const g = gruppi[Math.min(fase, gruppi.length - 1)]!;
    const ultimo = g.k === 'riepilogo';
    const icona = variante ? COSE.find((c) => c.k === variante)?.ico ?? ico : genere === 'nota' ? '⚡' : ico;
    const nomeCosa = variante ? `${NOME_VAR[variante] ?? 'Una cosa'} da fare` : titolo;
    const daDove = daEvento ? `dopo «${daEvento.tit}» ${delEv(daEvento)}` : nomeCosa;
    const haRisposta = g.k === 'cosa' || ultimo || g.ps.some((k) => P[k]!.val) || (g.k === 'detto' && file !== null);
    const obbligo = g.k === 'cosa' || (fatto && g.k === 'quando');
    const sugg = tipiCerca.length && !variante ? cerca(s.tit, gia, tipiCerca, 6).filter((p) => p.nome !== s.tit) : [];
    const controlla = () => g.k === 'cosa' && !s.tit.trim() ? 'Scrivi che cosa è.' : g.k === 'quando' && fatto && !dataFatto ? 'Serve il giorno, o almeno il mese: senza, non si sa dove metterlo nella storia.'
      : g.k === 'quando' && fatto && dataFatto > oggi ? 'È una cosa già successa: la data non può essere nel futuro.' : g.k === 'quando' && s.quando === 'fissata' && !s.data ? 'Scegli il giorno.'
      : g.k === 'scopo' ? scopoValido(s.sc) : g.k === 'detto' && valoriAmbigui(d, righe).length ? testoAmbigui(valoriAmbigui(d, righe)) : '';
    const oltre = () => { const e = controlla(); if (e) { setErrore(e); return; } setVisti((v) => [...v, ...g.ps]); if (daRiepilogo) { setDaRiepilogo(false); vaiFase(gruppi.length - 1); } else if (ultimo) void salva(); else vaiFase(fase + 1); };
    const frase = [s.tit.trim(), s.medico && `con ${nomeNuovo(s.medico) || nomeMedico(s.medico)}`, fatto ? riassunto.split(' · ')[1] ?? '' : (genere === 'promemoria' ? P.entroR!.val : P.quando!.val)?.replace(/^./, (l) => l.toLowerCase()), s.dove.trim()].filter(Boolean).join(', ');
    /* da dove nasce: le fermate del percorso scelto si toccano, le altre si cercano */
    const fino = fatto ? dataFatto || oggi : oggi;
    const di = percorsoDi(percorsi(d));
    const perE = s.origine ? di.get(s.origine) : daEvento ? di.get(daEvento.id) : undefined;
    const accese = new Set([s.origine, ...s.anche, ...s.aspetta].filter(Boolean)), piu = accese.size > 1;
    /* accendere un esame spegne la visita che l'ha chiesto: ci si arriva da lì */
    const toccaF = (k: string) => { const a = d.agenda.find((x) => x.id === k), padre = (a ?? d.eventi.find((x) => x.id === k))?.origine_id, e0 = [s.origine, ...s.anche].filter((x) => x && (accese.has(k) || x !== padre)), e = a ? e0 : tog(e0, k); metti({ origine: e[0] ?? '', anche: e.slice(1), aspetta: a ? tog(s.aspetta, k) : s.aspetta, poi: {} }); };
    const passiPrima = d.eventi.filter((e) => e.data <= fino && e.tipo !== 'nota').sort((a, b) => b.data.localeCompare(a.data));
    const ids = new Set(perE?.membri.map((m) => m.ev.id) ?? []), questa: Fermata = { k: 'questa', t: s.tit.trim() || nomeCosa, s: fatto ? P[genere === 'nota' ? 'quandoN' : 'giorno']!.val ?? '' : 'da fare', liv: piu ? 0 : 1, stato: 'questa', ico: icona, nota: piu ? `viene dopo ${accese.size} passi insieme` : undefined };
    const visti = (perE ? [...new Map(perE.membri.map((m) => [m.ev.id, m.ev])).values()].filter((e) => e.data <= fino || accese.has(e.id)).sort((a, b) => a.data.localeCompare(b.data)).slice(-6) : []);
    const ultimaA = [...visti].reverse().find((e) => accese.has(e.id))?.id;
    const linea: Fermata[] = visti.flatMap((e) => [{ k: e.id, t: e.tit, s: cortoEv(e), liv: e.tipo !== 'visita' && e.origine_id && ids.has(e.origine_id) ? 1 : 0, stato: 'fatto' as const, ico: TIPI_EVENTO[e.tipo]?.icona, col: TIPI_EVENTO[e.tipo]?.colore, accesa: accese.has(e.id) }, ...(!piu && e.id === ultimaA ? [questa] : [])]);
    if (!fatto) for (const a of d.agenda.filter((a) => !a.fatto && a.origine_id && ids.has(a.origine_id) && a.tipo !== 'visita')) linea.push({ k: a.id, t: a.tit, s: `da fare${a.entro ? ` entro il ${corto(a.entro)}` : ''}`, liv: 1, stato: 'fatto', futuro: true, ico: TIPI_EVENTO[a.tipo]?.icona, col: TIPI_EVENTO[a.tipo]?.colore, accesa: accese.has(a.id) });
    if (piu) linea.push(questa);
    const nasce = <>
      {perE && <Linea eti={`${nomeDi(perE, d)} · tocca le fermate, anche più di una`} filoOn={piu} fermate={linea} tocca={toccaF} />}
      <Cerca ph="Cerca fra i passi" eti={perE ? 'Da un altro passo' : 'Da quale passo nasce'} mostra={passiPrima.length > 4}>{(q) => <Lista nome="Nasce da" multi val={[s.origine, ...s.anche].filter(Boolean)} scegli={toccaF}
        opz={passiPrima.filter((e) => !linea.some((f) => f.k === e.id) && (!q || `${e.tit} ${e.dove}`.toLowerCase().includes(q))).slice(0, q ? 12 : 4).map((e) => ({ k: e.id, t: e.tit || TIPI_EVENTO[e.tipo]?.eti || 'Passo', s: [cortoEv(e), (() => { const p = di.get(e.id); return p && nomeDi(p, d) !== e.tit ? nomeDi(p, d) : ''; })()].filter(Boolean).join(' · '), ico: TIPI_EVENTO[e.tipo]?.icona ?? '•' }))} />}</Cerca>
      <Lista nome="Oppure" eti="Oppure" val={accese.size ? '' : 'inizio'} scegli={() => metti({ origine: '', anche: [], aspetta: [], poi: {} })} opz={[{ k: 'inizio', t: 'Da niente', s: 'è l’inizio, o non si sa: si collega quando vuoi', ico: '▶️' }]} />
      {!fatto && <Testo lungo eti="Perché, con parole tue · se vuoi" val={s.note} metti={(x) => metti({ note: x })} />}</>;
    const corpoDi = (k: string) => k === 'perche' ? (chiudeImpegno ? <p className="pv-nota">Era già in agenda: nasce da dove nasceva l’impegno che chiude.</p> : nasce) : P[k]!.corpo;
    const righeRiep = gruppi.slice(1, -1).flatMap((x) => x.ps.map((k) => ({ k, g: x })));
    return <NelPercorso.Provider value>
      <div className="pv">
        <Testata ico={chiedi ? '⏸' : g.k === 'cosa' ? icona : g.ico} col={col} tit={chiedi ? 'Vuoi finire dopo?' : g.tit} sub={chiedi ? 'stai uscendo a metà' : g.k === 'cosa' ? daDove : s.tit.trim()} indietro={fase > 0 || chiedi || daRiepilogo} chiudi={esci} cima={`${fase}${chiedi}`} />
        {chiedi ? <div className="mbody pv-corpo"><div className="pv-uscita"><Lista nome="Uscire" val="" scegli={(k) => { if (k === 'butta') chiudi(); else { setChiedi(false); if (k === 'salva') void salva(); } }} opz={[
          { k: 'salva', t: 'Salva quello che c’è', s: !s.tit.trim() ? 'prima ti chiedo che cosa è' : fatto && !dataFatto ? 'prima ti chiedo solo il giorno' : 'il resto lo aggiungi quando vuoi', ico: '💾' }, { k: 'continua', t: 'Continua adesso', s: 'torni dove eri', ico: '▶️' }, { k: 'butta', t: 'Butta tutto', s: 'non resta niente', ico: '🗑️' }]} /></div></div>
        : <div className="mbody pv-corpo">
          <Barra nomi={gruppi.map((x) => x.nome)} n={fase} aggiunto={-1} />
          <Frase t={frase} />
          {g.k === 'cosa' && <>
            {g.ps.map((k) => <div key={k} className="pv-blocco">{k === 'programmato' && <p className="pv-domanda"><b>Era già in agenda?</b> Se sì, toccala: si segna fatta.</p>}{P[k]!.corpo}</div>)}
            <Testo eti={cosaPh.replace(/\?$/, ' · scrivi o scegli')} val={s.tit} metti={(x) => { setErrore(undefined); metti({ tit: x }); }} ph={variante === 'vaccino' ? 'per esempio: vaccino contro l’influenza' : variante === 'intervento' ? 'per esempio: cataratta, occhio destro' : genere === 'nota' ? 'per esempio: mal di testa forte' : genere.endsWith('esame') ? 'per esempio: esami del sangue' : 'con parole tue'} />
            {sugg.length > 0 && <Lista nome="Suggeriti" val="" scegli={(k) => { const p = sugg.find((x) => x.nome === k); metti({ tit: k, ...(genere.endsWith('esame') && p ? { tipo: p.tipo } : {}) }); }} opz={sugg.map((p) => ({ k: p.nome, t: p.nome, s: giaVisto(d, p.nome), ico: p.tipo === 'visita' ? '🩺' : p.tipo === 'imaging' ? '📡' : '🧪' }))} />}</>}
          {g.k !== 'cosa' && !ultimo && g.ps.map((k) => <div key={k} className="pv-blocco">{g.ps.length > 1 && k !== 'perche' && k !== 'poi' && <p className="pv-domanda"><b>{P[k]!.domanda}</b></p>}{corpoDi(k)}</div>)}
          {ultimo && <>
            {perE && <Linea eti={`${nomeDi(perE, d)} · come diventa`} filoOn={piu} fermate={linea} />}
            <Sezione eti="Quello che hai scritto"><Riga ico={icona} sopra="Cosa" t={s.tit.trim() || '—'} az="cambia" apri={() => { setDaRiepilogo(true); vaiFase(0); }} />
              {righeRiep.map(({ k, g: x }) => <Riga key={k} ico={x.ico} sopra={P[k]!.w} t={P[k]!.val ?? 'non scritto'} az={P[k]!.val ? 'cambia' : 'aggiungi'} apri={() => { setDaRiepilogo(true); vaiFase(gruppi.indexOf(x)); }} />)}</Sezione>
            <p className="pv-nota">{fatto ? 'Quello che manca si aggiunge quando vuoi, aprendolo.' : 'Compare in agenda e in Oggi. Quello che manca si aggiunge quando vuoi.'}</p></>}
        </div>}
        {!chiedi && <div className="mfoot pv-piede">{errore && <p className="pv-err" role="alert">{errore}</p>}
          <button type="button" className={`pv-avanti${haRisposta || obbligo ? '' : ' salta'}`} disabled={invio} onClick={oltre}>{invio ? 'Salvo…' : daRiepilogo ? 'Fatto' : ultimo ? 'Salva' : haRisposta || obbligo ? 'Avanti' : 'Salta, lo scrivo dopo'}</button>
          <div className="pv-sotto">{fase > 0 && !daRiepilogo ? <button type="button" onClick={() => vaiFase(fase - 1)}>‹ indietro</button> : <span>{daRiepilogo ? 'torna al riepilogo' : ''}</span>}
            {!ultimo && !daRiepilogo && fase > 0 ? <button type="button" disabled={invio} onClick={() => { const e = controlla(); if (e) setErrore(e); else void salva(); }}>Basta così: salvo quello che c’è</button> : !ultimo && !daRiepilogo && <span>poi: {gruppi[fase + 1]!.nome.toLowerCase()}</span>}</div></div>}
      </div>
    </NelPercorso.Provider>;
  }

  const passoAperto = aperto ? P[aperto] : null;
  const n = passoAperto ? ordine.indexOf(passoAperto.k) + 1 : 0;
  return (
    <div className="gd">
      <div className="mhead gd-testa">
        <Indietro />
        <span className={`gd-pal${fatto ? '' : ' tratt'}`} style={{ ['--c' as string]: col } as CSSProperties} aria-hidden="true">{ico}</span>
        <h2>{titolo}</h2>
        <button type="button" className="icon" onClick={esci} aria-label="chiudi">✕</button>
      </div>
      <div className="mbody gd-corpo">
        <div className="gd-tit">
          <input ref={titRef} value={s.tit} placeholder={cosaPh} aria-label={cosaPh}
            onChange={(e) => { metti({ tit: e.target.value }); setSuggOn(true); }} onFocus={() => setSuggOn(true)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); inizia(); } }} />
          {s.tit.trim() && !aperto && <button type="button" className="gd-via" onClick={inizia}>Avanti ›</button>}
        </div>
        {suggerimenti.length > 0 && (
          <div className="gd-lista gd-sugg">{suggerimenti.map((p) => (
            <button key={p.nome} type="button" onClick={() => { metti({ tit: p.nome, ...(genere.endsWith('esame') ? { tipo: p.tipo } : {}) }); setSuggOn(false); }}>
              <span className="gd-l-t"><b>{p.nome}</b><small>{TIPI_EVENTO[p.tipo]?.eti}{gia.some((g) => g.nome === p.nome) ? ' · già usato' : ''}</small></span>
            </button>))}</div>)}
        <section className="gd-scheda" aria-label="La scheda">
          {passi.map((p) => (
            <button key={p.k} type="button" className={`og-w gd-riga${aperto === p.k ? ' on' : ''}`} onClick={() => setAperto(aperto === p.k ? null : p.k)}>
              <span className="og-w-ico" aria-hidden="true">{I[p.ico]}</span>
              <span className="og-w-t"><small>{p.w}</small><span className={p.val ? undefined : 'gd-vuoto'}>{p.val ?? p.vuoto}</span></span>
              <span className="gd-freccia" aria-hidden="true">›</span>
            </button>))}
        </section>
        {errore && <p className="alrt" role="alert">{errore}</p>}
      </div>
      {chiedi ? (
        <div className="mfoot esci-chiedi" role="alertdialog" aria-label="Non hai salvato">
          <p><b>Non è ancora salvato.</b> Cosa vuoi fare?</p>
          <button type="button" className="primary" disabled={invio} onClick={() => { setChiedi(false); void salva(); }}>Salva</button>
          <button type="button" className="ghost" onClick={() => setChiedi(false)}>Continua a scrivere</button>
          <button type="button" className="danger" onClick={chiudi}>Esci senza salvare</button>
        </div>
      ) : (
        <div className="mfoot gd-piede">
          <button type="button" className="primary" disabled={invio || !s.tit.trim()} onClick={() => void salva()}>{invio ? 'Salvo…' : 'Salva'}</button>
          {riassunto && <small>{riassunto}</small>}
        </div>
      )}
      {passoAperto && (
        <div className="gd-foglio" role="dialog" aria-label={passoAperto.domanda}>
          <div className="tf-maniglia" aria-hidden="true" />
          <div className="gd-f-testa"><button type="button" className="icon m-indietro" onClick={dietro} aria-label="alla domanda di prima" title="indietro">‹</button><h3>{passoAperto.domanda}</h3><small>{n} di {ordine.length}{passoAperto.se ? ' · se lo sai' : ''}</small>
            <button type="button" className="icon" onClick={() => setAperto(null)} aria-label="chiudi la domanda">✕</button></div>
          <div className="gd-f-corpo">{passoAperto.corpo}</div>
          <div className="gd-f-az">
            <button type="button" className="og-sec" onClick={() => avanti(passoAperto.k)}>Salta</button>
            <button type="button" className="og-prim" onClick={() => avanti(passoAperto.k)}>Avanti</button>
          </div>
          <button type="button" className="tf-link gd-basta" disabled={invio} onClick={() => { setAperto(null); void salva(); }}>Basta così: salvo quello che c’è</button>
        </div>)}
    </div>
  );
}
