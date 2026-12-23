/*
 * Moduli di inserimento e modifica (vecchia app: apri/salva, campo, _sez).
 * Un'unica finestra guidata dalla descrizione dei campi di ogni tipo di dato.
 * In modifica si inviano SOLO i campi cambiati (l'API non accetta predefiniti
 * nelle modifiche parziali). La risposta valida è quella del server.
 */
import { ChiSegui, CosaSegui } from './Segue';
import { GuidaQui, TastoAiuto } from './aiuto';
import { Guide } from './Guide';
import { guidaDelModulo } from './guide';
import { Segnala } from './Segnala';
import { ChiediAssistenza } from './Assistenza';
import { inviaFile } from '../invio';
import { PercorsoMedicina } from './PercorsoMedicina';
import { chiedi as chiediConferma } from './Conferma';
import { Guidato, GUIDATI } from './Guidato';
import { PercorsoVisita, RACCONTO } from './PercorsoVisita';
import { Aggiungi } from './Aggiungi';
import { Andata } from './Andata';
import { CambiaEvento, CambiaImpegno, CambiaMedicina, CambiaParametro, PassiPrescrizioni, PrimaDopo } from './CambiaPassi';
import { PassiDocumento } from './DocumentoPassi';
import { PassiApparecchio, PassiDiagnosi, PassiMedico, PassiValore } from './SchedePassi';
import { PassiProfilo } from './ProfiloPassi';
import { Collega } from './Collega';
import { Riunisci } from './Riunisci';
import { Prepararsi } from './Prepararsi';
import { DecidiLegata, GiornoSeduta } from './Rinvio';
import { DoveSiFa, PassiTerapia } from './TerapiaPassi';
import { portaA } from './cose';
import { ContestoRitorno, Indietro, ritornoAperto, type Passo } from './ritorno';
import { useEffect, useMemo, useRef, useState, type ComponentType, type MutableRefObject, type ReactNode } from 'react';
import { normalizzaNome, risolviValore, CATALOGO, type Farmaco } from '@quadro/shared';
import { z } from 'zod';
import { chiama, messaggio, post } from '../api';
import { oggiIso, type Aree } from './comuni';
import { FoglioDose } from './Dose';
import { comeSiPrende, doseIl } from './scorte';
import { type Dati } from './dati';
import { FoglioEmergenza, FoglioVisita } from './Fogli';

/** `dopo`: i moduli da aprire in fila dopo questo (le decisioni di una visita: diagnosi, cure, esami). */
/** `giorno`: aggiunto dal calendario per quel giorno (la data va già scritta dove ha senso) */
/** `tempo`: tornando alla scelta dalla linea, «È già successo» o «C'è da fare» è quello di prima */
export type Richiesta = { /** doc 26: il documento letto con AI, per aprire il racconto già compilato */ lettura?: { letto: import('../lettura/letto').Letto; file: File; /** per le ricette: quale prestazione */ indice?: number };
  cosa: string; id: string | null; dopo?: Richiesta[]; giorno?: string; /** le altre origini, quando nasce da più passi */ anche?: string[]; /** racconta questo impegno: giorno, medico e posto sono già scritti */ impegno?: string; tempo?: 'fatto' | 'dafare' | 'scheda' };
const IdRisposta = z.object({ id: z.string() }).passthrough();

/** `uscita`: un modulo con dati non salvati la riempie, così chiudere da fuori passa da lui e chiede cosa fare. */
export type Props = { richiesta: Richiesta; d: Dati; aree: Aree; personaId: string; chiudi: () => void; cambia: (r: Richiesta) => void; salvato: () => Promise<void>; uscita?: MutableRefObject<(() => void) | null>;
  /** ricarica i dati senza chiudere: per passare a un modulo che segue («Cosa ha prescritto?») */
  ricarica?: () => Promise<void>;
  /** dopo aver creato una cosa nuova, la si apre nel suo pannello (si vede subito dov'è finita) */
  apriDopo?: (tab: string, id: string) => void;
  /** il nome di chi scrive: «con me» si salva con il nome, non con «me» */
  nomeIo?: string;
  /** la scheda aspetta ancora il permesso della persona: solo anagrafica */
  inBozza?: boolean;
  soloLettura?: boolean;
  /** passa a un altro modulo sapendo tornare a questo (o a `da`) con «indietro» */
  passaA?: (r: Richiesta, da?: Richiesta) => void };

/** Cambiare: la stessa forma per ogni cosa; `cosa:domanda` apre quella domanda sola. */
const CAMBIA: Record<string, ComponentType<Props>> = { collega: Collega, eventi: CambiaEvento, agenda: CambiaImpegno, farmaci: CambiaMedicina, condizioni: PassiDiagnosi, medici: PassiMedico, presidi: PassiApparecchio, documento: PassiDocumento, analiti: CambiaParametro, pannelli: CambiaParametro, prescrizioni: PassiPrescrizioni, terapie: PassiTerapia };
/** Inserire: le visite, gli esami e le cose da fare hanno le loro porte in `cose.ts`. */
const NUOVE: Record<string, ComponentType<Props>> = { condizioni: PassiDiagnosi, medici: PassiMedico, presidi: PassiApparecchio, documento: PassiDocumento, valore: PassiValore, profilo: PassiProfilo, scegli: Aggiungi, 'chi-segui': ChiSegui, 'cosa-segui': CosaSegui, guide: Guide, segnala: Segnala, assistenza: ChiediAssistenza, andata: Andata, prepararsi: Prepararsi, primadopo: PrimaDopo, terapie: PassiTerapia, seduta: GiornoSeduta, decidi: DecidiLegata };

export function Modulo(p0: Props) {
  /* anche le porte di prima aprono i percorsi guidati, con le stesse voci del ＋ */
  const richiesta = useMemo<Richiesta>(() => { const r = p0.richiesta, v = r.id === null ? portaA(r.cosa) : null; return v ? { ...r, ...v } : r; }, [p0.richiesta]);
  const uscita = useRef<(() => void) | null>(null);
  /* in fila: salvato questo, si apre il prossimo (le decisioni di una visita), senza riaprire pannelli */
  const coda = richiesta.dopo ?? [];
  const salvato = coda.length && p0.ricarica
    ? async () => { await p0.ricarica!(); p0.cambia({ ...coda[0]!, dopo: coda.slice(1) }); }
    : p0.salvato;
  /* da dove si è venuti: vale solo finché è aperto il modulo a cui si era passati (dopo un salvataggio non si torna) */
  const pila = useRef<{ da: Richiesta; a: Richiesta }[]>([]);
  const passo = useRef<Passo | null>(null);
  const versoPrima = useRef(false);
  const ultima = pila.current.at(-1);
  const haPrima = ultima?.a === p0.richiesta;
  const passaA = (r: Richiesta, da: Richiesta = richiesta) => { pila.current = [...(haPrima ? pila.current : []), { da, a: r }]; p0.cambia(r); };
  const torna = () => { versoPrima.current = false; pila.current = pila.current.slice(0, -1); const sotto = pila.current.at(-1); if (sotto) sotto.a = ultima!.da; p0.cambia(ultima!.da); };
  /* chi esce andando «indietro» torna alla scelta; chi esce con ✕ chiude */
  const chiudi = () => { if (versoPrima.current && haPrima) torna(); else p0.chiudi(); };
  const p = { ...p0, richiesta, chiudi, passaA, uscita, salvato, ...(coda.length ? { apriDopo: undefined } : {}) };
  const lascia = () => (uscita.current ?? chiudi)();
  const esci = () => { versoPrima.current = false; lascia(); };
  const indietro = () => { if (passo.current?.()) return; versoPrima.current = haPrima; lascia(); };
  useEffect(() => { ritornoAperto.current = indietro; return () => { if (ritornoAperto.current === indietro) ritornoAperto.current = null; }; });
  useEffect(() => {
    /* un foglio aperto sopra (una guida, una scelta) ha il suo Esc: chiudere quello non deve chiudere ciò che si sta scrivendo */
    const tasto = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.tf-foglio, .cf-corpo')) esci(); };
    window.addEventListener('keydown', tasto);
    return () => window.removeEventListener('keydown', tasto);
  });
  let corpo: ReactNode;
  /* 0060: una cura nuova comincia da «dove si fa» */
  const [aCasa, setACasa] = useState<Richiesta | null>(null);
  const base = richiesta.cosa.split(':')[0]!, cambio = richiesta.id !== null ? CAMBIA[base] : undefined, Nuova = richiesta.id === null ? NUOVE[base] : undefined;
  if (cambio) { const C = cambio; corpo = <C {...p} />; }
  else if (Nuova) corpo = <Nuova {...p} />;
  else if (richiesta.id === null && RACCONTO.test(richiesta.cosa)) corpo = <PercorsoVisita {...p} />;
  else if (richiesta.id === null && GUIDATI.test(richiesta.cosa)) corpo = <Guidato {...p} />;
  else if (base === 'farmaci' && !richiesta.cosa.startsWith('farmaci:terapia:') && aCasa !== p0.richiesta) corpo = <DoveSiFa chiudi={esci} scegli={(k) => { const v = richiesta.cosa.startsWith('farmaci:da:') ? richiesta.cosa.slice(11) : ''; if (k === 'casa') setACasa(p0.richiesta); else passaA({ cosa: v ? `terapie:da:${v}` : 'terapie', id: null, ...(richiesta.giorno ? { giorno: richiesta.giorno } : {}) }); }} />;
  else if (base === 'farmaci') corpo = <>
    {/* 14/12/2026 (mockup Med0–Med7): una medicina nuova è un percorso a passi, l'unità subito */}
    <Testa tit="Una nuova cura" chiudi={esci} />
    <PercorsoMedicina modo={{ k: 'nuova', origine: richiesta.cosa.startsWith('farmaci:da:') ? richiesta.cosa.slice(11) || null : null, dal: richiesta.giorno }}
      c={{ d: p.d, esegui: async (x) => { await x; } }} personaId={p.personaId} chiudi={p.chiudi} fatto={async () => { await salvato(); }} />
  </>;
  else if (base === 'riunisci') corpo = <Riunisci {...p} />;
  else if (base === 'aree') corpo = <ModuloAree {...p} />;
  else if (base === 'foglio' || base === 'emergenza') corpo = <Foglio {...p} />;
  else corpo = <><Testa tit="Non la trovo" chiudi={esci} /><div className="mbody"><p className="pv-nota">Questa cosa non c’è più, o è stata spostata.</p></div></>;
  return (
    <ContestoRitorno.Provider value={{ passo, indietro, haPrima }}><GuidaQui.Provider value={guidaDelModulo(richiesta.cosa, richiesta.id)}>
    <div className="ov" onClickCapture={(e) => { if (!(e.target as Element).closest('.esci-chiedi, .pv-uscita, [data-indietro]')) versoPrima.current = false; }}
      onClick={(e) => { if (e.target === e.currentTarget) esci(); }} role="dialog" aria-modal="true" data-dove={`modulo:${richiesta.cosa.split(':')[0]}`}>
      <div className="modal" style={{ maxWidth: 680 }}>{corpo}</div>
    </div>
    </GuidaQui.Provider></ContestoRitorno.Provider>
  );
}

function Testa({ tit, chiudi }: { tit: string; chiudi: () => void }) {
  return <div className="mhead"><Indietro /><h2>{tit}</h2><TastoAiuto /><button type="button" className="icon" onClick={chiudi} aria-label="chiudi" title="chiudi">✕</button></div>;
}

export async function carica(percorso: string, file: File) { await inviaFile(percorso, { nome: file.name }, file); }

/* ------------------------------------------------ valori di un referto */

export type RigaValore = { nome: string; valore: string; um: string; min: string; max: string };
export const rigaVuota = (): RigaValore => ({ nome: '', valore: '', um: '', min: '', max: '' });
const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')));

export function ValoriReferto({ d, righe, setRighe }: { d: Dati; righe: RigaValore[]; setRighe: (r: RigaValore[]) => void }) {
  /* l'intervallo si può scrivere come sul referto, in uno dei due campi: «<200», «> 40», «0-116» (prova del 13/12) */
  const intervallo = (x: string): Partial<RigaValore> | null => {
    const n = '([0-9]+(?:[.,][0-9]+)?)';
    let m = x.match(new RegExp(`^\\s*[<≤]=?\\s*${n}\\s*$`)); if (m) return { min: '', max: m[1]! };
    m = x.match(new RegExp(`^\\s*[>≥]=?\\s*${n}\\s*$`)); if (m) return { min: m[1]!, max: '' };
    m = x.match(new RegExp(`^\\s*${n}\\s*[-–]\\s*${n}\\s*$`)); if (m) return { min: m[1]!, max: m[2]! };
    return null;
  };
  const cambia = (i: number, k: keyof RigaValore, x: string) => setRighe(righe.map((r, j) => (j !== i ? r
    : (k === 'min' || k === 'max') && intervallo(x) ? { ...r, ...intervallo(x) } : { ...r, [k]: x })));
  return (
    <>
      <p style={{ fontSize: 12.5, color: 'var(--ink-3)', margin: '0 0 8px' }}>Scrivi nome, valore, unità e intervallo come stampati sul referto (l’intervallo anche così: {'«<200», «0-116»'}). Quadro riconosce l'esame e te lo dice sotto ogni riga.</p>
      <datalist id="parametri">{d.analiti.flatMap((a) => [a.nome, ...a.alias]).map((n) => <option key={n} value={n} />)}</datalist>
      {righe.map((r, i) => (
        <div key={i} className="riga-valore">
          <input list="parametri" placeholder="Parametro" aria-label="Parametro" value={r.nome} onChange={(e) => cambia(i, 'nome', e.target.value)} />
          <input placeholder="Valore" aria-label="Valore" value={r.valore} onChange={(e) => cambia(i, 'valore', e.target.value)} />
          <input placeholder="Unità" aria-label="Unità" value={r.um} onChange={(e) => cambia(i, 'um', e.target.value)} />
          <input placeholder="rif. min" aria-label="Minimo del laboratorio (anche «<200» o «0-116»)" value={r.min} onChange={(e) => cambia(i, 'min', e.target.value)} />
          <input placeholder="rif. max" aria-label="Massimo del laboratorio" value={r.max} onChange={(e) => cambia(i, 'max', e.target.value)} />
          <Riconosciuto d={d} nome={r.nome} um={r.um} scegli={(x) => cambia(i, 'nome', x)} />
        </div>
      ))}
      <button type="button" className="mini" onClick={() => setRighe([...righe, rigaVuota()])}>+ un valore</button>
    </>
  );
}

/** Cosa fara' Quadro con questa riga, detto prima di salvare (stesso risolutore del salvataggio). */
function Riconosciuto({ d, nome, um, scegli }: { d: Dati; nome: string; um: string; scegli: (nome: string) => void }) {
  const e = useMemo(() => nome.trim() ? risolviValore(d.analiti.map((a) => ({ ...a, alias: [...a.alias] })), { nome: nome.trim(), um: um.trim() }) : null, [d.analiti, nome, um]);
  if (!e) return null;
  const nomeDi = (id: string) => d.analiti.find((a) => a.id === id)?.nome ?? '';
  const [cls, testo]: [string, ReactNode] =
    e.tipo === 'trovato' ? ['ok', <>✓ è <b>{nomeDi(e.analita_id)}</b>, già nei suoi valori</>]
    : e.tipo === 'catalogo' ? ['ok', <>＋ nuovo parametro <b>{e.voce.nome}</b>, dal catalogo</>]
    /* 14/12/2026 (prova caregiver B25): i candidati si toccano, invece di indovinare il nome esatto */
    : e.tipo === 'ambiguo' ? ['att', <>? «{nome.trim()}» quale è? {nomiCandidati(d, e.candidati).map((n) => <button key={n} type="button" className="ric-sc" onClick={() => scegli(n)}>{n}</button>)}{!um.trim() && <> · o scrivi l’unità</>}</>]
    : ['', <>＋ nuovo parametro <b>{nome.trim()}</b> (non è nel catalogo)</>];
  return <small className={`ric ${cls}`} style={{ gridColumn: '1 / -1' }}>{testo}</small>;
}

/** I nomi leggibili dei candidati di una riga ambigua (parametri della persona o voci del catalogo). */
function nomiCandidati(d: Dati, candidati: string[]) {
  return [...new Set(candidati.map((c) => c.startsWith('catalogo:') ? CATALOGO.find((v) => v.id === c.slice(9))?.nome ?? '' : d.analiti.find((a) => a.id === c)?.nome ?? '').filter(Boolean))];
}

/** Le righe che non si possono salvare perché il nome vale per più parametri. Da controllare PRIMA di salvare qualsiasi cosa. */
export function valoriAmbigui(d: Dati, righe: RigaValore[]) {
  const analiti = d.analiti.map((a) => ({ id: a.id, nome: a.nome, alias: [...a.alias], loinc: a.loinc, catalogo: a.catalogo, um: a.um }));
  return righe.filter((r) => r.nome.trim() && r.valore.trim() && risolviValore(analiti, { nome: r.nome.trim(), um: r.um.trim() }).tipo === 'ambiguo').map((r) => r.nome.trim());
}
export const testoAmbigui = (nomi: string[]) => `Prima di salvare scegli cosa è ${nomi.map((n) => `«${n}»`).join(', ')}: tocca uno dei nomi proposti sotto la riga. Non ho salvato niente.`;

/**
 * Mappatura deterministica (CLAUDE.md): nome o sinonimo della persona, poi il
 * catalogo (nome + grandezza dell'unita'), con lo stesso risolutore dell'API.
 * Se il catalogo riconosce il valore, il parametro nasce dalla voce (nome,
 * LOINC, unità) e il nome stampato diventa un sinonimo. Con più candidati
 * non si sceglie: si chiede di precisare.
 */
export async function salvaValori(d: Dati, personaId: string, eventoId: string, data: string, area: string, righe: RigaValore[]) {
  const analiti = d.analiti.map((a) => ({ id: a.id, nome: a.nome, alias: [...a.alias], loinc: a.loinc, catalogo: a.catalogo, um: a.um }));
  const misure = [];
  for (const r of righe.filter((x) => x.nome.trim() && x.valore.trim())) {
    const nome = r.nome.trim(), um = r.um.trim();
    const n = num(r.valore);
    const numerico = !(n === null || Number.isNaN(n));
    const e = risolviValore(analiti, { nome, um });
    if (e.tipo === 'ambiguo') throw new Error(`«${nome}» può essere più di un parametro: scrivi l'unita' o il nome esatto`);
    let id: string;
    if (e.tipo === 'trovato') id = e.analita_id;
    else {
      const voce = e.tipo === 'catalogo' ? e.voce : null;
      /* un omonimo di un'altra grandezza esiste già: il nuovo prende l'unita' nel nome */
      const occupato = (x: string) => analiti.some((a) => [a.nome, ...a.alias].some((y) => normalizzaNome(y) === normalizzaNome(x)));
      const nuovoNome = voce ? (occupato(voce.nome) ? `${voce.nome} (${um})` : voce.nome) : occupato(nome) ? `${nome} (${um || 'altro'})` : nome;
      id = (await chiama(IdRisposta, `/api/persone/${personaId}/analiti`, post({ nome: nuovoNome, comune: '', spiega: '', aree: [area], disciplina: '',
        tipo: numerico ? 'numero' : 'testo', um, loinc: null, catalogo: voce && !occupato(voce.nome) ? voce.id : null }))).id;
      const alias: string[] = [];
      if (normalizzaNome(nuovoNome) !== normalizzaNome(nome) && !occupato(nome)) {
        await chiama(z.unknown(), `/api/analiti/${id}/alias`, post({ alias: nome }));
        alias.push(nome);
      }
      analiti.push({ id, nome: nuovoNome, alias, loinc: voce?.loinc[0] ?? null, catalogo: voce && !occupato(voce.nome) ? voce.id : null, um: um || voce?.um || '' });
    }
    misure.push({ analita_id: id, evento_id: eventoId, data, spec: '', valore: numerico ? n : null, testo: numerico ? '' : r.valore.trim(),
      um, min: num(r.min), max: num(r.max), lab: '', nome_referto: nome });
  }
  if (misure.length) await chiama(z.unknown(), `/api/persone/${personaId}/misure`, post({ misure }));
}

function Foglio({ richiesta, d, chiudi, cambia, soloLettura }: Props) {
  const s = richiesta.cosa.startsWith('foglio:') ? d.agenda.find((x) => x.id === richiesta.cosa.slice(7)) : null;
  return (
    <>
      <Testa tit={s ? 'Foglio da portare in visita' : "Foglio d'emergenza"} chiudi={chiudi} />
      <div className="mbody">{s ? <FoglioVisita s={s} d={d} /> : <FoglioEmergenza d={d} />}</div>
      <div className="mfoot">
        <button className="primary" onClick={() => window.print()}>Stampa</button>
        {!soloLettura && (s ? <button className="ghost" onClick={() => cambia({ cosa: `prepararsi:${s.id}`, id: null })}>aggiungi domande</button>
          : <button className="ghost" onClick={() => cambia({ cosa: 'profilo', id: null })}>completa il profilo</button>)}
      </div>
    </>
  );
}

/* ------------------------------------------------- aree e discipline */

function ModuloAree({ d, personaId, chiudi, salvato }: Props) {
  const [aree, setAree] = useState(d.aree.map((a) => ({ ...a })));
  const [disc, setDisc] = useState(d.discipline);
  const [nuova, setNuova] = useState({ nome: '', colore: '#64748b' });
  const [nuovaDisc, setNuovaDisc] = useState<Record<string, string>>({});
  const [errore, setErrore] = useState<string>();
  const [cambiato, setCambiato] = useState(false);
  const P = `/api/persone/${personaId}`;
  const prova = async (f: () => Promise<void>) => { setErrore(undefined); try { await f(); setCambiato(true); } catch (x) { setErrore(messaggio(x)); } };
  const salvaArea = (id: string) => prova(async () => {
    const a = aree.find((x) => x.id === id)!, o = d.aree.find((x) => x.id === id)!;
    const m: Record<string, string> = {};
    (['nome', 'colore', 'gruppo'] as const).forEach((k) => { if (a[k] !== o[k]) m[k] = a[k]; });
    if (Object.keys(m).length) await chiama(z.unknown(), `${P}/aree/${id}`, { method: 'PATCH', body: JSON.stringify(m) });
  });
  const uso = (id: string) => d.eventi.filter((e) => e.aree.includes(id)).length + d.condizioni.filter((c) => c.area === id).length + d.analiti.filter((a) => a.aree.includes(id)).length;
  return (
    <>
      <Testa tit="Aree e discipline" chiudi={() => (cambiato ? void salvato() : chiudi())} />
      <div className="mbody">
        <p style={{ fontSize: 12.5, color: 'var(--ink-3)', margin: '0 0 12px' }}>Le aree raggruppano visite, valori, condizioni e medicine; il colore è quello delle fasce. Rinominarle non scollega nulla.</p>
        {aree.map((a) => (
          <div key={a.id} style={{ borderTop: '1px solid var(--line-soft)', padding: '10px 0' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <input type="color" value={a.colore} aria-label={`Colore di ${a.nome}`} onChange={(e) => setAree(aree.map((x) => (x.id === a.id ? { ...x, colore: e.target.value } : x)))} style={{ width: 44, height: 36, padding: 2, flex: 'none' }} />
              <input value={a.nome} aria-label="Nome dell'area" onChange={(e) => setAree(aree.map((x) => (x.id === a.id ? { ...x, nome: e.target.value } : x)))} style={{ flex: 1, minWidth: 160 }} />
              <select value={a.gruppo} aria-label="Gruppo" onChange={(e) => setAree(aree.map((x) => (x.id === a.id ? { ...x, gruppo: e.target.value as 'corpo' | 'trasversale' } : x)))} style={{ width: 'auto' }}>
                <option value="corpo">parte del corpo</option><option value="trasversale">trasversale</option></select>
              <button type="button" className="mini" onClick={() => void salvaArea(a.id)}>salva</button>
              <small style={{ color: 'var(--ink-3)', width: '100%' }}>{uso(a.id)} voci collegate</small>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 6 }}>
              {disc.filter((x) => x.area_id === a.id).map((x) => (
                <span key={x.nome} className="tag">{x.nome} <button type="button" className="icon" aria-label={`Togli ${x.nome}`}
                  onClick={() => void prova(async () => { await chiama(z.unknown(), `${P}/discipline/${a.id}/${encodeURIComponent(x.nome)}`, { method: 'DELETE' }); setDisc(disc.filter((y) => y !== x)); })}>×</button></span>
              ))}
              <input placeholder="+ disciplina" aria-label={`Nuova disciplina per ${a.nome}`} value={nuovaDisc[a.id] ?? ''} onChange={(e) => setNuovaDisc({ ...nuovaDisc, [a.id]: e.target.value })}
                onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); const nome = (nuovaDisc[a.id] ?? '').trim(); if (!nome) return;
                  void prova(async () => { await chiama(z.unknown(), `${P}/discipline`, post({ area_id: a.id, nome })); setDisc([...disc, { area_id: a.id, nome }]); setNuovaDisc({ ...nuovaDisc, [a.id]: '' }); }); }}
                style={{ width: 160, padding: '4px 10px', fontSize: 12.5 }} />
            </div>
          </div>
        ))}
        <div className="fsez" style={{ marginTop: 12 }}><div className="fsez-h"><b>Nuova area</b></div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input type="color" value={nuova.colore} aria-label="Colore" onChange={(e) => setNuova({ ...nuova, colore: e.target.value })} style={{ width: 44, height: 36, padding: 2 }} />
            <input placeholder="es. Odontoiatria e Bocca" value={nuova.nome} onChange={(e) => setNuova({ ...nuova, nome: e.target.value })} style={{ flex: 1, minWidth: 160 }} />
            <button type="button" className="mini" onClick={() => void prova(async () => {
              const a = (await chiama(z.object({ id: z.string(), nome: z.string(), colore: z.string(), gruppo: z.enum(['corpo', 'trasversale']) }), `${P}/aree`, post(nuova)));
              setAree([...aree, a]); setNuova({ nome: '', colore: '#64748b' });
            })}>aggiungi</button>
          </div>
        </div>
        {errore && <p className="alrt" role="alert" style={{ marginTop: 10 }}>{errore}</p>}
      </div>
      <div className="mfoot"><button className="primary" onClick={() => void salvato()}>Fatto</button></div>
    </>
  );
}

/** «Come si prende» nel modulo completo: il riassunto e le due strade dello stesso pannello. */
export function RigaCome({ f, d, ricarica }: { f: Farmaco; d: Dati; ricarica?: () => Promise<void> }) {
  const [apri, setApri] = useState<null | 'correggi' | 'cambia'>(null);
  const esegui = async (p: Promise<unknown>) => { await p; await ricarica?.(); };
  return <div className="rc-come">
    <b>{[doseIl(f, oggiIso()).dose, comeSiPrende(f, d.farmaci)].filter(Boolean).join(' · ') || '—'}</b>
    {f.orari.length > 0 && <small>⏰ {f.orari.join(' · ')}</small>}
    <span className="rc-az">
      <button type="button" onClick={() => setApri('correggi')}>✎ Correggi<small>era scritto male</small></button>
      <button type="button" onClick={() => setApri('cambia')}>📅 Cambia da un giorno<small>resta nella storia</small></button>
    </span>
    {apri && <FoglioDose f={f} c={{ d, esegui }} correggi={apri === 'correggi'} chiudi={() => setApri(null)} />}
  </div>;
}
