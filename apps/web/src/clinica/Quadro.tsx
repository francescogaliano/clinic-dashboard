/*
 * Il quadro di una persona: testata, ricerca, sezioni. Ricalca la vecchia app
 * (legacy/, funzione render) con i dati presi dall'API.
 */
import { guidaDelPannello } from './guide';
import { BarraAnnulla, CronologiaPagina } from './Cronologia';
import { AvvisoTesti } from './AvvisoTesti';
import { InvitoPasskey } from './InvitoPasskey';
import { SchedaSospesa } from './Sospesa';
import { Conferma } from './Conferma';
import { impostaDati } from './annulla';
import { ImportaVecchiaApp } from './Importa';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { bozzaDaLettura, eRicetta, moduloPer, prendiDaLettura, prestazioni, tipoPrestazione } from './daLettura';
import { tuo, type Io, type PersonaSeguita } from '@quadro/shared';
import { Avatar, Chi, COSE_CHI } from './Chi';
import { Gestione } from './Gestione';
import { Scambia } from './Scambia';
import { api, chiama, messaggio } from '../api';
import { z } from 'zod';
import { mappaAree, cortoEv, daFissare } from './comuni';
import { passiPieni, ritornoAperto } from './ritorno';
import { caricaTutto, type Dati } from './dati';
import { caricaDemo, demoDisponibile } from './demo';
import { Oggi } from './Oggi';
import { CondizionePagina, QuadroPagina, RiepilogoPagina, bandaCondizione } from './QuadroClinico';
import { Storia } from './Storia';
import { Valori } from './Valori';
import { Cure } from './Cure';
import { bandaTerapia, TerapiaPagina } from './Terapia';
import { sedutaDi } from './terapie';
import { Ricerca } from './Ricerca';
import { Modulo, type Richiesta } from './Modulo';
import { Pannello, chiaveVoce, type Banda, type Voce } from './Pannello';
import { SchedaImpegno, bandaImpegno } from './Impegno';
import { SchedaEvento, bandaEvento } from './Evento';
import { DiarioPagina } from './Diario';
import { FarmacoPagina, bandaFarmaco } from './Cure';
import { CollegaPercorso, PercorsoPagina, passiDi } from './Cammino';
import { percorsi } from './Percorsi';
import { ValorePagina, serie } from './Valori';
import { TIPI_EVENTO, corto } from './comuni';
import { NoteSviluppo, noteDisponibili } from './NoteSviluppo';
import { AvvisoPermesso, Permesso } from './Permesso';
import { AvvisoAssistenza } from './Assistenza';
import { AvvisoRipristino } from './Ripristino';
import { SoloEmergenze } from './ChiVede';
import { AvvisoRichiesta } from './Decisioni';
import { FasciaProva } from './FamigliaProva';

/* Cinque sezioni, sempre visibili (sul telefono in una barra in basso). «Percorsi» tiene insieme cio'
   che succede e cosa viene dopo (percorsi, mappa, agenda, cronologia); «Archivio» cio' che si conserva
   (visite ed esami, documenti). */
const SEZIONI = [['oggi', '🏠', 'Oggi'], ['percorsi', '🧭', 'Percorsi'], ['archivio', '🗂', 'Archivio'], ['valori', '📊', 'Valori'], ['cure', '💊', 'Cure']] as const;
/* indirizzi di prima (#agenda, #storia…) e nomi interni che portano dentro le due sezioni nuove */
const VECCHIE: Record<string, [Sezione, string]> = {
  agenda: ['percorsi', 'vista:agenda'], storia: ['percorsi', 'vista:cronologia'], esami: ['archivio', 'vista:esami'], documenti: ['archivio', 'vista:documenti'],
};
/* pannello: c'è un pannello di dettaglio aperto (una sola voce di cronologia, qualunque cosa mostri) */
/* 23/12/2026: la voce ricorda anche COSA è aperto, così ricaricando la pagina si resta dove si era. Solo nomi interni e
   identificativi, in questo browser (history.state): mai ciò che si sta scrivendo. */
type Stato = { tab?: Sezione; fuoco?: string | undefined; modulo?: boolean; pannello?: boolean; permesso?: boolean;
  /** di quale persona: cambiando persona non si riapre niente */ persona?: string;
  /** la sezione di account e famiglie, quante se ne sono aperte prima, e quella prima */ gestione?: string; prof?: number; prima?: string | undefined;
  pila?: Voce[]; richiesta?: Pick<Richiesta, 'cosa' | 'id' | 'tempo' | 'giorno'> | undefined; y?: number };
export type Sezione = (typeof SEZIONI)[number][0];

type Props = { io: Io; seguite: PersonaSeguita[]; persona: PersonaSeguita; scegliPersona: (id: string) => void; ricaricaSeguite: () => Promise<void>; esci: () => void; ioCambiato: (io: Io) => void };

/* cambiando persona il quadro si rimonta: cio' che va aperto subito dopo (la scheda, la gestione) passa da qui */
let dopoCambio: string | null = null;

export function Quadro({ io, seguite, persona, scegliPersona, ricaricaSeguite, esci, ioCambiato }: Props) {
  const spazio = { id: persona.spazio_id, ruolo: persona.ruolo };
  const [d, setD] = useState<Dati | null>(null);
  const [errore, setErrore] = useState<string>();
  const [tab, setTab] = useState<Sezione>('oggi');
  const [fuoco, setFuoco] = useState<string | undefined>();
  const [cerca, setCerca] = useState('');
  const [modulo, setModulo] = useState<Richiesta | null>(null);
  const chiudeDaSe = useRef(false);
  const [demo, setDemo] = useState<string | null>(null);
  const [scambia, setScambia] = useState(false);
  const nomi = useMemo(() => new Map([[io.id, io.nome || io.email], ...persona.aiutanti.map((x) => [x.utente_id, x.nome || x.email] as [string, string])]), [io, persona.aiutanti]);
  /* 0035: in bozza (manca il permesso della persona) non si scrivono dati sanitari: il ＋ è spento e dice perché */
  const inBozza = persona.stato === 'bozza';
  const puoScrivere = spazio.ruolo !== 'lettore' && !inBozza && !persona.sospesa && !persona.emergenze;
  /* 0055: «Chiedi aiuto all'assistenza» c'è solo dove l'assistenza è accesa (in produzione dal 2/1/2027, con i testi che la descrivono) */
  const [assistenzaAttiva, setAssistenzaAttiva] = useState(false);
  useEffect(() => { chiama(z.object({ attiva: z.boolean() }), '/api/assistenza/attiva').then((r) => setAssistenzaAttiva(r.attiva), () => setAssistenzaAttiva(false)); }, []);
  const [permesso, setPermesso] = useState(false);
  /* la cronologia passa tutta da qui: `ultimo` è la voce in cui siamo, per rimetterla quando «indietro» resta dentro */
  const ultimo = useRef<Stato>({});
  const spingi = (st: Stato, h = location.hash) => { ultimo.current = { ...st, persona: persona.id }; history.pushState(ultimo.current, '', h); };
  const sostituisci = (st: Stato, h = location.hash) => { ultimo.current = { ...st, persona: persona.id }; history.replaceState(ultimo.current, '', h); };
  /* il ＋ si toglie di mezzo scorrendo in giù (copriva i pulsanti a destra) e torna appena si risale */
  const [fabVia, setFabVia] = useState(false);
  useEffect(() => {
    let prima = window.scrollY;
    const su = () => { const y = window.scrollY; if (Math.abs(y - prima) > 8) { setFabVia(y > prima && y > 120); prima = y; } };
    window.addEventListener('scroll', su, { passive: true });
    return () => window.removeEventListener('scroll', su);
  }, []);

  const ricarica = useCallback(async () => {
    try { setD(await caricaTutto(persona.id)); setErrore(undefined); } catch (x) { setErrore(messaggio(x)); }
  }, [persona.id]);
  useEffect(() => { setD(null); if (!persona.sospesa && !persona.emergenze) void ricarica(); }, [ricarica, persona.sospesa, persona.emergenze]);

  const aree = useMemo(() => mappaAree(d?.aree ?? []), [d]);
  useEffect(() => { impostaDati(d); }, [d]);
  /* doc 26: arrivando dalla Prova lettura con un documento letto con AI, si apre il racconto già compilato */
  useEffect(() => {
    if (!d) return;
    const x = prendiDaLettura(persona.id);
    if (!x) return;
    if (eRicetta(x.letto)) {
      /* ogni prestazione della ricetta, una dopo l'altra: si salva una e si apre la successiva */
      const coda = prestazioni(x.letto).map((p, i) => ({ cosa: tipoPrestazione(p) === 'visita' ? 'da-visita' : 'da-esame', id: null, lettura: { letto: x.letto, file: x.file, indice: i } }));
      if (coda.length) setModulo({ ...coda[0]!, dopo: coda.slice(1) });
      return;
    }
    const cosa = moduloPer(x.letto, bozzaDaLettura(x.letto, d).genere);
    if (cosa) setModulo({ cosa, id: null, tempo: 'fatto', lettura: { letto: x.letto, file: x.file } });
  }, [d, persona.id]);
  const esegui = useCallback(async (p: Promise<unknown>) => {
    try { await p; await ricarica(); } catch (x) {
      const m = messaggio(x);
      setErrore(/^non trovat/i.test(m.trim()) ? 'Non si trova più: forse nel frattempo è stato eliminato.' : m);
    }
  }, [ricarica]);

  /* Tasto indietro del telefono e del browser: ogni sezione e ogni finestra aperta sono un passo
     nella cronologia, così «indietro» chiude la finestra o torna alla sezione di prima. */
  useEffect(() => {
    const dalHash = (): [Sezione, string | undefined] => {
      const h = location.hash.slice(1) || 'oggi';
      return VECCHIE[h] ?? [SEZIONI.some(([id]) => id === h) ? (h as Sezione) : 'oggi', undefined];
    };
    const [iniziale, f] = dalHash();
    /* pagina ricaricata: si riapre ciò che era aperto (la sezione, la scheda, l'account, il modulo) */
    const era = history.state as Stato | null;
    if (era?.persona === persona.id && era.tab === iniziale) {
      ultimo.current = era; setTab(iniziale); setFuoco(era.fuoco ?? f);
      if (era.pila?.length) { pilaRif.current = era.pila; setPila(era.pila); }
      if (era.gestione) setModulo({ cosa: `gestione:${era.gestione}`, id: null }); else if (era.richiesta) setModulo(era.richiesta);
      if (era.permesso && inBozza) setPermesso(true);
    } else { setTab(iniziale); setFuoco(f); sostituisci({ tab: iniziale, fuoco: f }, `#${iniziale}`); }
    /* ogni passo della cronologia ricorda sezione, punto (fuoco) e ciò che è aperto sopra;
       i moduli invece non si riaprono tornando avanti o indietro */
    const indietro = (e: PopStateEvent) => {
      const st = (e.state ?? {}) as Stato, prima = ultimo.current;
      /* «indietro» che resta dentro: la voce appena lasciata si rimette */
      const rimetti = (x: Stato = prima) => spingi(x, `#${x.tab ?? 'oggi'}`);
      /* la chiusura del pannello l'abbiamo chiesta noi (con history.back) */
      if (saltaPop.current) { saltaPop.current = false; ultimo.current = st; return; }
      const daSe = chiudeDaSe.current; chiudeDaSe.current = false;
      /* indirizzo cambiato a mano (#cure, un collegamento): nessuno stato salvato, vale l'indirizzo;
         finestre e pannelli aperti si chiudono */
      if (!e.state) {
        const [t, f2] = dalHash();
        setModulo(null); setPermesso(false); if (pilaRif.current.length) chiudiSubito();
        setTab(t); setFuoco(f2); sostituisci({ tab: t, fuoco: f2 }, `#${t}`); return;
      }
      /* un foglio aperto sopra: «indietro» chiude solo il foglio (e se c'è scritto qualcosa, prima chiede) */
      if (document.querySelector('.tf-foglio')) { rimetti(); window.dispatchEvent(new Event('foglio-indietro')); return; }
      /* un modulo aperto: il «indietro» del telefono torna alla domanda di prima, non butta via ciò che si è scritto.
         Se invece è il modulo che si chiude (salvato, ✕), si prosegue */
      if (!daSe && ritornoAperto.current) { rimetti(); ritornoAperto.current(); return; }
      /* il permesso e le finestre delle famiglie: prima il loro passo prima */
      const pieno = passiPieni.at(-1);
      if (!daSe && pieno) {
        versoSez.current = null; const si = pieno(), sez = versoSez.current as string | null; versoSez.current = undefined;
        if (sez !== null) { /* il passo prima è un'altra sezione */
          if (st.gestione) sostituisci({ ...st, gestione: sez }); else rimetti({ ...prima, gestione: sez });
          setModulo({ cosa: `gestione:${sez}`, id: null }); return;
        }
        if (si) { rimetti(); return; }
      }
      ultimo.current = st;
      setPermesso(false);
      if (st.gestione) { setModulo({ cosa: `gestione:${st.gestione}`, id: null }); const y = st.y ?? 0; setTimeout(() => window.scrollTo({ top: y }), 60); return; }
      setModulo(null);
      if (pilaRif.current.length) {
        // si torna al pannello da un modulo aperto sopra: il pannello resta com'è
        if (st.pannello) return;
        // si lascia la voce del pannello: un passo indietro dentro, se c'è, e la voce si rimette
        if (pilaRif.current.length > 1) { passoIndietro(); spingi({ ...st, pannello: true }); return; }
        chiudiSubito();
        return;
      }
      if (st.pannello && st.pila?.length && st.persona === persona.id) { pilaRif.current = st.pila; setPila(st.pila); }
      if (!st.modulo) { setTab(st.tab ?? 'oggi'); setFuoco(st.fuoco); }
    };
    window.addEventListener('popstate', indietro);
    return () => window.removeEventListener('popstate', indietro);
  }, []);
  useEffect(() => {
    if (!dopoCambio) return;
    const cosa = dopoCambio; dopoCambio = null;
    spingi({ tab: 'oggi', modulo: true });
    setModulo({ cosa, id: null });
  }, []);
  /* ---- il pannello dei dettagli: pila «indietro» e pila «avanti», azzerate alla chiusura */
  const [pila, setPila] = useState<Voce[]>([]);
  const [avantiP, setAvantiP] = useState<Voce[]>([]);
  const pilaRif = useRef<Voce[]>([]); pilaRif.current = pila;
  const avantiRif = useRef<Voce[]>([]); avantiRif.current = avantiP;
  const saltaPop = useRef(false);
  /** durante «indietro»: null = si ascolta se il passo prima porta a un'altra sezione della gestione */
  const versoSez = useRef<string | null | undefined>(undefined);
  /* la voce della cronologia dice cosa è aperto adesso (senza i documenti letti con AI, che restano solo in memoria) */
  useEffect(() => {
    const st = history.state as Stato | null;
    if (st?.persona !== persona.id || st.gestione || !(st.modulo || st.pannello)) return;
    const m = modulo && !modulo.lettura && !modulo.dopo && !modulo.cosa.startsWith('gestione:') ? modulo : null;
    sostituisci({ ...st, pila, richiesta: st.modulo && m ? { cosa: m.cosa, id: m.id, ...(m.tempo ? { tempo: m.tempo } : {}), ...(m.giorno ? { giorno: m.giorno } : {}) } : undefined });
  }, [modulo, pila, persona.id]);
  const yPagina = useRef(0);
  const voce = pila.at(-1) ?? null;
  function apriVoce(v: Voce) {
    const ora = pilaRif.current;
    if (!ora.length) {
      yPagina.current = window.scrollY;
      spingi({ ...((history.state ?? {}) as Stato), modulo: false, pannello: true, richiesta: undefined });
      pilaRif.current = [v]; setPila([v]);
    } else if (chiaveVoce(ora.at(-1)!) !== chiaveVoce(v)) { pilaRif.current = [...ora, v]; setPila(pilaRif.current); }
    avantiRif.current = []; setAvantiP([]);
  }
  function passoIndietro() {
    const ora = pilaRif.current; if (ora.length < 2) return;
    avantiRif.current = [ora.at(-1)!, ...avantiRif.current]; setAvantiP(avantiRif.current);
    pilaRif.current = ora.slice(0, -1); setPila(pilaRif.current);
  }
  function passoAvanti() {
    const [v, ...resto] = avantiRif.current; if (!v) return;
    avantiRif.current = resto; setAvantiP(resto);
    pilaRif.current = [...pilaRif.current, v]; setPila(pilaRif.current);
  }
  /* chiude senza toccare la cronologia; la pagina sotto torna esattamente dov'era */
  function chiudiSubito() {
    pilaRif.current = []; avantiRif.current = []; setPila([]); setAvantiP([]);
    const y = yPagina.current;
    const rimetti = () => window.scrollTo({ top: y });
    rimetti(); requestAnimationFrame(rimetti); setTimeout(rimetti, 60);
  }
  /* ×, velo, Esc, trascinamento: consuma la voce di cronologia aggiunta all'apertura */
  function chiudiPannello() {
    if (!pilaRif.current.length) return;
    if ((history.state as Stato | null)?.pannello) { saltaPop.current = true; history.back(); }
    chiudiSubito();
  }

  /* appena creata una cosa nuova, quando i dati ricaricati la contengono, si apre il suo pannello */
  const [daAprire, setDaAprire] = useState<{ t: string; id: string } | null>(null);
  useEffect(() => {
    if (!daAprire || !d) return;
    if (d.agenda.some((x) => x.id === daAprire.id) || d.eventi.some((x) => x.id === daAprire.id) || d.condizioni.some((x) => x.id === daAprire.id) || d.terapie.some((x) => x.id === daAprire.id)) { const x = daAprire; setDaAprire(null); vai(x.t, x.id); }
  });
  const vai = (t: string, id?: string) => {
    // un dettaglio preciso si apre nel pannello, da ovunque (anche da un altro pannello)
    if (id && d && t === 'storia' && d.eventi.some((e) => e.id === id)) { apriVoce({ cosa: 'evento', id }); return; }
    if (id && d && t === 'agenda' && trovaImpegno(d, id)) { apriVoce({ cosa: 'impegno', id }); return; }
    if (id && t === 'percorso') { apriVoce({ cosa: 'percorso', id }); return; }
    if (id && t === 'valore') { apriVoce({ cosa: 'valore', id }); return; }
    if (t === 'diario') { apriVoce({ cosa: 'diario', id: id ?? 'sciolto' }); return; }
    if (t === 'quadro') { apriVoce({ cosa: 'quadro', id: 'tutto' }); return; }
    if (t === 'riepilogo') { apriVoce({ cosa: 'riepilogo', id: 'tutto' }); return; }
    if (t === 'cronologia') { apriVoce({ cosa: 'cronologia', id: 'tutto' }); return; }
    if (id && t === 'terapia') { apriVoce({ cosa: 'terapia', id }); return; }
    if (id && t === 'condizione') { apriVoce({ cosa: 'condizione', id }); return; }
    // un farmaco preciso si apre nel pannello (da ovunque: diario, percorso, calendario, cure)
    if (id && (t === 'farmaco' || t === 'cure') && d?.farmaci.some((f) => f.id === id)) { apriVoce({ cosa: 'farmaco', id }); return; }
    if (t === 'percorsi' && id?.startsWith('percorso:')) { apriVoce({ cosa: 'percorso', id: id.slice(9) }); return; }
    if (t === 'percorsi' && id?.startsWith('collega:')) { apriVoce({ cosa: 'collega', id: id.slice(8) }); return; }
    let sez = t as Sezione, f = id;
    if (t === 'documenti') { sez = 'archivio'; f = id ? `doc:${id}` : 'vista:documenti'; }
    else if (VECCHIE[t]) { sez = VECCHIE[t]![0]; f = id ?? VECCHIE[t]![1]; }
    setCerca(''); setModulo(null); setTab(sez); setFuoco(f);
    /* si va altrove da un pannello: si chiude, e la sua voce di cronologia diventa la sezione nuova */
    if (pilaRif.current.length) { pilaRif.current = []; avantiRif.current = []; setPila([]); setAvantiP([]); sostituisci({ tab: sez, fuoco: f }, `#${sez}`); }
    else spingi({ tab: sez, fuoco: f }, `#${sez}`);
    window.scrollTo({ top: 0 });
  };
  /* un modulo è un passo nella cronologia; un modulo aperto sopra un modulo no: si sostituisce */
  const apri = (r0: Richiesta) => {
    /* 0060: il giorno di una seduta si cambia dal rinvio, da qualunque «quando» si arrivi */
    const sed = d && (r0.id && r0.cosa.startsWith('agenda:quando') ? sedutaDi(d, { scadenza: r0.id }) : /^andata:[^:]+:rimandata$/.test(r0.cosa) ? sedutaDi(d, { scadenza: r0.cosa.split(':')[1]! }) : null);
    const r: Richiesta = sed ? { cosa: `seduta:${sed.s.id}`, id: null } : r0;
    if (r.cosa === 'evento' && r.id) { apriVoce({ cosa: 'evento', id: r.id }); return; }
    if (r.cosa === 'impegno' && r.id) { apriVoce({ cosa: 'impegno', id: r.id }); return; }
    if (r.cosa.startsWith('gestione:')) { gestisci(r.cosa.slice(9)); return; }
    const st = history.state as Stato | null;
    if (!st?.modulo) spingi({ tab, fuoco, modulo: true });
    setModulo(r);
  };
  /* account, famiglie, guide: ogni sezione è un passo. Tornare a quella prima non ne aggiunge un altro */
  const gestisci = (sez: string) => {
    if (versoSez.current !== undefined) { versoSez.current = sez; return; }
    const st = (history.state ?? {}) as Stato;
    if (st.gestione === sez) return;
    if (st.gestione && st.prima === sez) { chiudeDaSe.current = true; history.back(); return; }
    if (st.gestione) { sostituisci({ ...st, y: window.scrollY }); spingi({ tab, fuoco, modulo: true, gestione: sez, prof: (st.prof ?? 1) + 1, prima: st.gestione }); }
    else if (st.modulo) sostituisci({ tab, fuoco, modulo: true, gestione: sez, prof: 1 });
    else spingi({ tab, fuoco, modulo: true, gestione: sez, prof: 1 });
    setModulo({ cosa: `gestione:${sez}`, id: null });
  };
  const chiudiGestione = () => { const st = history.state as Stato | null; if (st?.gestione) { chiudeDaSe.current = true; history.go(-(st.prof ?? 1)); } else setModulo(null); };
  const apriPermesso = () => { spingi({ tab, fuoco, permesso: true }); setPermesso(true); };
  const chiudiPermesso = () => { if ((history.state as Stato | null)?.permesso) { chiudeDaSe.current = true; history.back(); } setPermesso(false); };
  const chiudiModulo = () => { if ((history.state as Stato | null)?.modulo) { chiudeDaSe.current = true; history.back(); } else setModulo(null); };
  const nuovo = (cosa: string) => apri({ cosa, id: null });
  const modifica = (cosa: string, id: string) => apri({ cosa, id });
  /* «Segna fatto» da Oggi: dopo, si apre subito la scheda di ciò che è stato fatto (la visita o l'esame
     registrati), con la barra «Annulla» e la prima cosa che manca: la cosa non sparisce da sotto il dito. */
  const fatto = (id: string) => nuovo(`andata:${id}`);
  const aggiungiIl = (giorno: string) => apri({ cosa: 'scegli', id: null, giorno });
  const comuni = d ? { d, aree, vai, nuovo, modifica, esegui, fuoco, puoScrivere, nomi, aggiungiIl, personaId: persona.id } : null;

  const nomeCompleto = [persona.nome, persona.cognome].filter(Boolean).join(' ');
  const foglioChi = modulo && (COSE_CHI as readonly string[]).includes(modulo.cosa);
  /* la scheda di un'altra persona: si passa a lei e la scheda si apre appena il suo quadro è pronto */
  const apriScheda = (id: string) => {
    if (id === persona.id) { setModulo({ cosa: 'scheda', id: null }); return; }
    dopoCambio = 'scheda'; scegliPersona(id);
  };

  /* famiglie, persone, inviti, account: pagina intera al posto del quadro («indietro» ci riporta) */
  if (modulo?.cosa.startsWith('gestione:')) {
    return <Gestione io={io} sezione={modulo.cosa.slice('gestione:'.length)} cambia={gestisci} chiudi={chiudiGestione}
      seguite={seguite} persona={persona} scegli={scegliPersona} ricaricaSeguite={ricaricaSeguite} esci={esci} apriScheda={apriScheda} ioCambiato={ioCambiato} />;
  }

  return (
    <>
      <header>
        {persona.prova && !io.ospite && <FasciaProva haVere={seguite.some((x) => !x.prova)} comincia={() => apri({ cosa: 'gestione:nuova-persona', id: null })} errore={setErrore}
          tolta={async () => { const vera = seguite.find((x) => !x.prova); if (vera) scegliPersona(vera.id); await ricaricaSeguite(); }} />}
        <div className="hrow hrow1">
          {/* il nome apre il cambio di persona (per famiglia); l'iniziale apre il tuo account */}
          <button className="hchi" onClick={() => setScambia(!scambia)} aria-expanded={scambia} aria-haspopup="true" aria-label={`${nomeCompleto}: cambia persona`}>
            <Avatar id={persona.id} nome={persona.nome} />
            <span className="hchi-nome">{nomeCompleto}{persona.relazione && <small className="hchi-rel">{tuo(persona.relazione)}</small>}</span><span className="hchi-giu" aria-hidden="true">▾</span>
          </button>
          {!io.ospite && <button className="hme" onClick={() => apri({ cosa: 'gestione:account', id: null })} aria-label="Il tuo account" title={io.email}>{(io.nome || io.email)[0]!.toUpperCase()}</button>}
          {scambia && <Scambia io={io} seguite={seguite} persona={persona} chiudi={() => setScambia(false)}
            scegli={(id) => { setScambia(false); if (id !== persona.id) scegliPersona(id); }}
            gestisci={(sez) => { setScambia(false); apri({ cosa: `gestione:${sez}`, id: null }); }}
            scheda={() => { setScambia(false); apri({ cosa: 'scheda', id: null }); }} emergenza={() => { setScambia(false); apri({ cosa: 'emergenza', id: null }); }} esci={esci}
            cosaSegui={() => { setScambia(false); apri({ cosa: 'cosa-segui', id: null }); }} guide={() => { setScambia(false); apri({ cosa: 'guide', id: null }); }}
            segnala={() => { setScambia(false); apri({ cosa: `segnala:${location.hash.split('/').slice(0, 2).join('/')}`, id: null }); }}
            assistenza={puoScrivere && assistenzaAttiva ? () => { setScambia(false); apri({ cosa: 'assistenza', id: null }); } : undefined} />}
        </div>
        {!persona.sospesa && !persona.emergenze && <><div className="hrow hrow2">
          <span className="cerca"><input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="🔍 Cerca: colesterolo, visita, farmaci…" aria-label="Cerca" /></span>
          {puoScrivere && <button className="add" onClick={() => apri({ cosa: 'scegli', id: null })} title="Aggiungi referto, evento o farmaco">＋ Aggiungi</button>}
          {inBozza && spazio.ruolo !== 'lettore' && <button className="add" disabled title="Prima serve il permesso della persona">＋ Aggiungi</button>}
        </div>
        <nav role="tablist" className="sezioni-alto">
          {SEZIONI.map(([id, ico, eti]) => <button key={id} role="tab" aria-selected={tab === id && !cerca} onClick={() => vai(id)}>{ico} {eti}</button>)}
        </nav></>}
      </header>
      {persona.sospesa ? <main><SchedaSospesa persona={persona} /></main> : persona.emergenze ? <main><SoloEmergenze persona={persona} /></main> : <main>
        <AvvisoTesti />
        {!io.ospite && <InvitoPasskey seguite={seguite} />}
        <AvvisoPermesso persona={persona} apri={apriPermesso} fatto={async () => { await ricaricaSeguite(); await ricarica(); }} />
        <AvvisoRipristino key={`rp-${persona.id}`} personaId={persona.id} d={d} puoScrivere={puoScrivere} ricarica={ricarica} />
        <AvvisoAssistenza key={`as-${persona.id}`} personaId={persona.id} d={d} puoScrivere={puoScrivere} ricarica={ricarica} />
        <AvvisoRichiesta key={persona.id} personaId={persona.id} vedi={() => apri({ cosa: 'gestione:richieste', id: null })} />
        {permesso && <Permesso persona={persona} io={io} chiudi={chiudiPermesso} fatto={async () => { await ricaricaSeguite(); }} />}
        {errore && <div className="alrt alrt-chiudi" role="alert"><span>{errore}</span><button type="button" className="icon" aria-label="chiudi l'avviso" onClick={() => setErrore(undefined)}>✕</button></div>}
        {!d && !errore && <p className="empty">Carico il quadro…</p>}
        {comuni && cerca && <Ricerca {...comuni} testo={cerca} />}
        {comuni && !cerca && <>
          {vuoto(comuni.d) && (
            <div className="box" style={{ marginBottom: 18 }}>
              <p style={{ margin: 0 }}>Il quadro di {persona.nome} è ancora vuoto. Comincia dal <b>＋</b>: una visita, un referto, una medicina o un appuntamento.</p>
              {spazio.ruolo === 'titolare' && <div style={{ marginTop: 10 }}><ImportaVecchiaApp personaId={persona.id} nome={persona.nome} fatto={ricarica} /></div>}
              {demoDisponibile() && spazio.ruolo !== 'lettore' && (
                <p style={{ marginTop: 10, fontSize: 13, color: 'var(--ink-3)' }}>
                  Ambiente di prova: <button className="mini" disabled={demo !== null} onClick={async () => {
                    try { await caricaDemo(persona.id, setDemo); await ricaricaSeguite(); await ricarica(); } catch (x) { setErrore(messaggio(x)); } finally { setDemo(null); }
                  }}>{demo ? `carico ${demo}…` : 'carica il profilo dimostrativo'}</button> (dati inventati)
                </p>
              )}
            </div>
          )}
          {tab === 'oggi' && <Oggi {...comuni} fatto={fatto} />}
          {tab === 'percorsi' && <Storia key="percorsi" {...comuni} gruppo="percorsi" />}
          {tab === 'archivio' && <Storia key="archivio" {...comuni} gruppo="archivio" />}
          {tab === 'valori' && <Valori {...comuni} />}
          {tab === 'cure' && <Cure {...comuni} />}
        </>}
      </main>}
      {noteDisponibili() && !io.ospite && <NoteSviluppo />}
      {!persona.sospesa && !persona.emergenze && <nav className="barra-sotto" aria-label="Sezioni">
        {SEZIONI.map(([id, ico, eti]) => (
          <button key={id} aria-current={tab === id && !cerca ? 'page' : undefined} onClick={() => vai(id)}><span aria-hidden="true">{ico}</span>{eti}</button>
        ))}
      </nav>}
      {puoScrivere && <BarraAnnulla ricarica={ricarica} vai={(t) => vai(t)} />}
      <Conferma />
      {puoScrivere && <button id="fab" className={fabVia ? 'via' : undefined} aria-label="Aggiungi" onClick={() => apri({ cosa: 'scegli', id: null })}>＋</button>}
      {foglioChi && <Chi seguita={persona} io={io} d={d} chiudi={chiudiModulo} cronologia={() => { chiudiModulo(); vai('cronologia'); }}
        apriModulo={(c) => { if (c.startsWith('gestione:')) gestisci(c.slice(9)); else setModulo({ cosa: c, id: null }); }} ricaricaSeguite={ricaricaSeguite} ricaricaQuadro={ricarica} />}
      {comuni && (() => { const t = testaVoce(voce, comuni); return (
        <Pannello voce={voce} titolo={t.titolo} sotto={t.sotto} banda={t.banda} puoIndietro={pila.length > 1} puoAvanti={avantiP.length > 0}
          indietro={passoIndietro} avanti={passoAvanti} chiudi={chiudiPannello} coperto={Boolean(modulo) || Boolean(foglioChi)}
          guida={voce ? guidaDelPannello(voce.cosa, voce.cosa === 'evento' ? comuni.d.eventi.find((x) => x.id === voce.id)?.tipo : '') : ''}>
          {voce && <ContenutoVoce v={voce} c={comuni} chiudi={pila.length > 1 ? passoIndietro : chiudiPannello} />}
        </Pannello>); })()}
      {modulo && d && !foglioChi && <Modulo richiesta={modulo} d={d} aree={aree} personaId={persona.id} chiudi={chiudiModulo}
        nomeIo={io.nome} inBozza={inBozza} soloLettura={spazio.ruolo === 'lettore'} cambia={setModulo} salvato={async () => { chiudiModulo(); await ricarica(); }} ricarica={ricarica}
        apriDopo={(tab, id) => setDaAprire({ t: tab, id })} />}
    </>
  );
}

/* testata del pannello: che cosa c'è dentro (il titolo grande resta nel contenuto) */
function testaVoce(v: Voce | null, c: Comuni): { titolo: string; sotto?: string; banda?: Banda } {
  const d = c.d;
  if (!v) return { titolo: '' };
  if (v.cosa === 'impegno') { const s = trovaImpegno(d, v.id); if (s) return bandaImpegno(s, c); }
  if (v.cosa === 'evento') { const e = d.eventi.find((x) => x.id === v.id); return e ? bandaEvento(e, c) : { titolo: 'Non c’è più' }; }
  if (v.cosa === 'impegno') { const s = trovaImpegno(d, v.id); return { titolo: s ? `${TIPI_EVENTO[s.tipo]?.eti ?? 'Impegno'} · ${s.non_si_fa ? 'non si farà' : s.fatto ? 'fatto' : s.data ? cortoEv(s) : daFissare(s)}` : 'Impegno' }; }
  const nomeP = d.nomiPercorso.get(v.id) ?? d.eventi.find((x) => x.id === v.id)?.tit ?? '';
  if (v.cosa === 'percorso') {
    const p = percorsi(d).find((x) => x.radice.id === v.id);
    if (!p) return { titolo: 'Percorso' };
    const { eventi, aperti } = passiDi(p, d);
    const n = eventi.length + aperti.length;
    return { titolo: nomeP, sotto: `Percorso · ${n} ${n === 1 ? 'passo' : 'passi'} · dal ${corto(p.dal)}${aperti.length ? ` · ${aperti.length} da fare` : ''}` };
  }
  if (v.cosa === 'collega') return { titolo: 'Collega a un altro percorso', sotto: nomeP };
  if (v.cosa === 'quadro') { const n = d.condizioni.filter((p) => p.stato !== 'risolto').length; return { titolo: 'Quadro clinico', sotto: `${n} diagnosi in corso` }; }
  if (v.cosa === 'riepilogo') return { titolo: 'Riepilogo per il medico' };
  if (v.cosa === 'cronologia') return { titolo: 'Cosa è cambiato', sotto: 'Cronologia' };
  if (v.cosa === 'condizione') { const p = d.condizioni.find((x) => x.id === v.id); return p ? bandaCondizione(p, c) : { titolo: 'Diagnosi' }; }
  if (v.cosa === 'diario') return { titolo: 'Diario', sotto: 'le cose a sé, per mese' };
  if (v.cosa === 'terapia') { const t = d.terapie.find((x) => x.id === v.id); return t ? bandaTerapia(t, c) : { titolo: 'Terapia' }; }
  if (v.cosa === 'farmaco') { const f = d.farmaci.find((x) => x.id === v.id); return f ? bandaFarmaco(f, c) : { titolo: 'Farmaco' }; }
  /* un valore: verde degli esami, icona e area a parte; il nome comune in grande */
  const sv = serie(d.analiti, d.misure).find((x) => x.chiave === v.id);
  if (!sv) return { titolo: 'Valore' };
  const ar = sv.a.aree[0];
  return { titolo: sv.a.comune || sv.a.nome, sotto: `Valore · ${sv.misure.length} ${sv.misure.length === 1 ? 'misura' : 'misure'} · ultima ${corto(sv.misure.at(-1)!.data)}`,
    banda: { colore: 'var(--esame)', icona: '📊', ...(ar ? { area: `${c.aree.icona(ar)} ${c.aree.nome(ar).split(',')[0]!}` } : {}) } };
}

/** La cosa aperta non c'è più (eliminata): il pannello si chiude da solo invece di restare vuoto. */
function ViaChiude({ chiudi }: { chiudi: () => void }) {
  useEffect(() => { const t = setTimeout(chiudi, 900); return () => clearTimeout(t); }, [chiudi]);
  return <p className="empty">Non c'è più: chiudo.</p>;
}

function ContenutoVoce({ v, c, chiudi }: { v: Voce; c: Comuni; chiudi: () => void }) {
  const via = <ViaChiude chiudi={chiudi} />;
  if (v.cosa === 'evento') { const e = c.d.eventi.find((x) => x.id === v.id); return e ? <SchedaEvento e={e} c={c} /> : via; }
  if (v.cosa === 'impegno') { const s = trovaImpegno(c.d, v.id); return s ? <SchedaImpegno s={s} c={c} chiudiFoglio={chiudi} /> : via; }
  if (v.cosa === 'percorso') return <PercorsoPagina c={c} radice={v.id} chiudi={chiudi} nelPannello />;
  if (v.cosa === 'collega') return <CollegaPercorso c={c} radice={v.id} chiudi={chiudi} />;
  if (v.cosa === 'diario') return <DiarioPagina c={c} />;
  if (v.cosa === 'quadro') return <QuadroPagina c={c} />;
  if (v.cosa === 'riepilogo') return <RiepilogoPagina c={c} />;
  if (v.cosa === 'cronologia') return <CronologiaPagina c={c} />;
  if (v.cosa === 'condizione') { const p = c.d.condizioni.find((x) => x.id === v.id); return p ? <CondizionePagina p={p} c={c} /> : via; }
  if (v.cosa === 'terapia') { const t = c.d.terapie.find((x) => x.id === v.id); return t ? <TerapiaPagina t={t} c={c} chiudi={chiudi} /> : via; }
  if (v.cosa === 'farmaco') { const f = c.d.farmaci.find((x) => x.id === v.id); return f ? <FarmacoPagina f={f} c={c} /> : via; }
  const s = serie(c.d.analiti, c.d.misure).find((x) => x.chiave === v.id);
  return s ? <ValorePagina s={s} c={c} chiudi={chiudi} nelPannello /> : via;
}

const vuoto = (d: Dati) => !d.eventi.length && !d.agenda.length && !d.farmaci.length && !d.misure.length && !d.condizioni.length && !d.terapie.length;

/** un impegno aperto, fatto o chiuso come «non si farà» */
const trovaImpegno = (d: Dati, id: string) => d.agenda.find((x) => x.id === id) ?? d.nonSiFa.find((x) => x.id === id);

export type Comuni = {
  d: Dati; aree: ReturnType<typeof mappaAree>; vai: (tab: string, id?: string) => void; nuovo: (cosa: string) => void;
  modifica: (cosa: string, id: string) => void; esegui: (p: Promise<unknown>) => Promise<void>; personaId: string; fuoco: string | undefined; puoScrivere: boolean;
  /** utente -> nome o email, per «chi ha segnato cosa» */
  nomi: Map<string, string>;
  /** dal calendario: «Aggiungi» per un giorno preciso, con l'elenco completo e la data già scritta */
  aggiungiIl?: (giorno: string) => void;
};
