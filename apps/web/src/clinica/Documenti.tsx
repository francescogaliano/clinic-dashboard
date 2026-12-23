/*
 * Documenti: tutti i file della persona, ritrovabili per titolo, tipo, anno,
 * chi li ha emessi, e quelli con scadenza (vecchia app: vistaDocumenti,
 * _sezioneDocValidi). Ogni documento rimanda alla visita o all'impegno a cui
 * appartiene. Si aprono e si scaricano solo da /api/allegati/<id>.
 */
import { FILE_OK, inviaFile } from '../invio';
import { RecuperaDrive } from './Importa';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { chiedi } from './Conferma';
import { Documento as DocumentoS } from '@quadro/shared';
import { chiama } from '../api';
import { TIPI_DOCUMENTO, type Documento, type TipoDocumento, sembraNomeFile, formatoFile } from '@quadro/shared';
import { TIPI_EVENTO, corto, gg, giornoDi, delEv } from './comuni';
import type { Comuni } from './Quadro';
import { FoglioBasso, Tendina, useTelefono } from './Telefono';
import { Lista } from './PezziVisita';

export const ICONA_DOC: Record<TipoDocumento, string> = {
  referto: '📄', lettera_dimissione: '🏥', impegnativa: '📝', ricetta: '💊', certificato: '📑', esenzione: '🪪',
  piano_terapeutico: '📋', invalidita: '♿', consenso: '✍️', fattura: '🧾', documento_identita: '🪪', altro: '📎',
};
/* colore per famiglia di documento: lo stesso ovunque (riga, filtri, legenda). Porta significato, non decora. */
export const FAMIGLIE_DOC: { nome: string; colore: string; tipi: TipoDocumento[] }[] = [
  { nome: 'clinici', colore: 'var(--esame)', tipi: ['referto', 'lettera_dimissione'] },
  { nome: 'prescrizioni', colore: 'var(--terapia)', tipi: ['impegnativa', 'ricetta', 'piano_terapeutico'] },
  { nome: 'pratiche', colore: 'var(--imaging)', tipi: ['certificato', 'esenzione', 'invalidita', 'consenso'] },
  { nome: 'altro', colore: 'var(--nota)', tipi: ['fattura', 'documento_identita', 'altro'] },
];
export const coloreDoc = (t: string) => FAMIGLIE_DOC.find((f) => f.tipi.includes(t as TipoDocumento))?.colore ?? 'var(--nota)';
export const quandoDoc = (d: Documento) => d.data_doc ?? (d.caricato ? giornoDi(d.caricato) : undefined) ?? '';
const peso = (b: number | null) => (b === null ? '' : b > 1_048_576 ? `${(b / 1_048_576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** Stato della scadenza: un fatto di calendario, non un giudizio clinico. */
export function scadenza(d: Documento): { testo: string; colore: string } | null {
  if (!d.valido_fino) return null;
  const n = gg(d.valido_fino);
  if (n < 0) return { testo: `scaduto il ${corto(d.valido_fino)}`, colore: 'var(--male)' };
  if (n <= 60) return { testo: `scade il ${corto(d.valido_fino)} (fra ${n} giorni)`, colore: 'var(--terapia)' };
  return { testo: `valido fino al ${corto(d.valido_fino)}`, colore: 'var(--ink-3)' };
}


/** Il titolo da mostrare: quello scritto dall'utente; mai il nome del file. Senza titolo valido: categoria (e a cosa appartiene). */
export function titoloDoc(a: { etichetta: string; tipo_doc: string; nome_file: string }, contesto?: string): string {
  if (a.etichetta.trim() && !sembraNomeFile(a.etichetta, a.nome_file)) return a.etichetta;
  return TIPI_DOCUMENTO[a.tipo_doc as TipoDocumento] + (contesto ? ` · ${contesto}` : '');
}
/** Etichetta del formato accanto al titolo (PDF, JPG, DOCX…). */
export function Formato({ a }: { a: { nome_file: string; mime: string } }) {
  const f = formatoFile(a.nome_file, a.mime);
  return f ? <span className="fmt" title={`file ${f}`}>{f}</span> : null;
}
/** Un documento come link se il file c'è; altrimenti testo, con il motivo (niente link che non portano da nessuna parte). */
export function LinkDoc({ a, contesto, className }: { a: { id: string; etichetta: string; tipo_doc: string; nome_file: string; mime: string; disponibile: boolean }; contesto?: string; className?: string }) {
  const t = titoloDoc(a, contesto);
  return a.disponibile
    ? <a className={className} href={`/api/allegati/${a.id}?vedi=1`} target="_blank" rel="noopener">📎 {t} <Formato a={a} /></a>
    : <span className={className} title="file non ancora caricato" style={{ color: 'var(--ink-3)', textDecoration: 'none', cursor: 'default' }}>📎 {t} <small>(file non caricato)</small></span>;
}

/**
 * Un documento dentro un pannello (17/12/2026): toccando la riga si apre il file, «modifica» apre tutto quello che si può
 * cambiare: nome, tipo, data, a cosa appartiene, il file stesso. Lo stesso foglio dell'Archivio.
 */
export function DocInScheda({ a, c, apriModifica }: { a: { id: string; etichetta: string; tipo_doc: string; nome_file: string; mime: string; disponibile: boolean }; c: Comuni; apriModifica?: (id: string) => void }) {
  const [foglio, setFoglio] = useState(false);
  const doc = c.d.documenti.find((x) => x.id === a.id);
  const tipo = a.tipo_doc as TipoDocumento;
  const dentro = <><i aria-hidden="true">{ICONA_DOC[tipo] ?? '📎'}</i>
    <span><b>{titoloDoc(a)} <Formato a={a} /></b><span className="im-s">{[a.etichetta.trim() && !sembraNomeFile(a.etichetta, a.nome_file) ? TIPI_DOCUMENTO[tipo] : '', doc && corto(quandoDoc(doc)), !a.disponibile && 'file non ancora caricato'].filter(Boolean).join(' · ')}</span></span></>;
  return (
    <div className="im-r-due doc-sc">
      {a.disponibile ? <a className="im-r" href={`/api/allegati/${a.id}?vedi=1`} target="_blank" rel="noopener">{dentro}<span /></a> : <div className="im-r">{dentro}<span /></div>}
      {doc && c.puoScrivere && <button type="button" className="doc-mod" aria-label={`Modifica «${titoloDoc(a)}»`} onClick={() => (apriModifica ? apriModifica(a.id) : setFoglio(true))}>modifica</button>}
      {foglio && doc && <FoglioDoc doc={doc} c={c} chiudi={() => setFoglio(false)} inScheda />}
    </div>
  );
}

export function RigaDocumento({ doc, c }: { doc: Documento; c: Comuni }) {
  const { d, modifica, vai, puoScrivere } = c;
  const [foglio, setFoglio] = useState(false);
  const ev = doc.evento_id ? d.eventi.find((e) => e.id === doc.evento_id) : null;
  const imp = doc.scadenza_id ? d.agenda.find((s) => s.id === doc.scadenza_id) : null;
  const medico = doc.medico_id ? d.medici.find((m) => m.id === doc.medico_id)?.nome : '';
  const sc = scadenza(doc);
  const titolo = titoloDoc(doc, ev?.tit ?? imp?.tit);
  const daRinominare = !doc.etichetta.trim() || sembraNomeFile(doc.etichetta, doc.nome_file);
  return (
    <div className="r riga-doc" style={{ padding: '10px 14px', alignItems: 'flex-start', borderLeft: `4px solid ${coloreDoc(doc.tipo_doc)}` }}>
      <span style={{ fontSize: 19, lineHeight: 1.2, flexShrink: 0 }} title={TIPI_DOCUMENTO[doc.tipo_doc]}>{ICONA_DOC[doc.tipo_doc]}</span>
      <span className="w" style={{ fontSize: 12, minWidth: 74 }}>{corto(quandoDoc(doc))}</span>
      <span className="m" style={{ minWidth: 0 }}>
        <b>{titolo} <Formato a={doc} /></b>
        {daRinominare && puoScrivere && <small><button className="icon" style={{ fontSize: 12, color: 'var(--visita)', padding: 0 }} onClick={() => modifica('documento', doc.id)}>✎ dagli un titolo</button></small>}
        <small>{[TIPI_DOCUMENTO[doc.tipo_doc], doc.emesso_da, medico].filter(Boolean).join(' · ')}</small>
        {sc && <small style={{ color: sc.colore, fontWeight: 600 }}>{sc.testo}</small>}
        {(ev || imp) && <small><button className="link-int" title={ev ? 'apre la visita nella Storia' : "apre l'impegno nell'Agenda"}
          onClick={() => (ev ? vai('storia', ev.id) : vai('agenda', imp!.id))}><span aria-hidden="true">↪</span> {ev ? `${TIPI_EVENTO[ev.tipo]?.eti ?? 'Evento'} «${ev.tit}» ${delEv(ev)}` : `Impegno «${imp!.tit}»`}</button></small>}
        {doc.note && <small>{doc.note}</small>}
        {doc.byte !== null && <small style={{ color: 'var(--ink-3)' }}>{peso(doc.byte)}</small>}
      </span>
      <span className="doc-az" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 0 }}>
        {doc.disponibile ? <>
          <a className="mini" href={`/api/allegati/${doc.id}?vedi=1`} target="_blank" rel="noopener">apri</a>
          <a className="mini" href={`/api/allegati/${doc.id}`}>scarica</a>
        </> : <span className="z">solo il nome (file non caricato)</span>}
        {puoScrivere && <button className="icon" onClick={() => modifica('documento', doc.id)} title="modifica">✏</button>}
        <button className="icon" onClick={() => setFoglio(true)} title="altro: versioni, sostituisci il file, elimina" aria-label={`Altro su «${titolo}»`}>⋯</button>
        {foglio && <FoglioDoc doc={doc} c={c} chiudi={() => setFoglio(false)} />}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------ telefono
   Una riga per documento: titolo (o «Senza titolo · scrivilo tu»), tipo, data, formato e peso,
   a cosa appartiene. Apri, scarica, rinomina e il resto stanno nel foglio che si apre toccandola. */
function RigaDocTelefono({ doc, c, apri }: { doc: Documento; c: Comuni; apri: () => void }) {
  const { d } = c;
  const ev = doc.evento_id ? d.eventi.find((e) => e.id === doc.evento_id) : null;
  const imp = doc.scadenza_id ? d.agenda.find((s) => s.id === doc.scadenza_id) : null;
  const sc = scadenza(doc);
  const senza = !doc.etichetta.trim() || sembraNomeFile(doc.etichetta, doc.nome_file);
  const fmt = formatoFile(doc.nome_file, doc.mime);
  return (
    <button type="button" className="tf-riga" style={{ ['--c' as string]: coloreDoc(doc.tipo_doc) }} onClick={apri}>
      <span className="tf-ico" aria-hidden="true">{ICONA_DOC[doc.tipo_doc]}</span>
      <span className="tf-t">
        {senza ? <b className="tf-senza">Senza titolo · scrivilo tu</b> : <b>{doc.etichetta}</b>}
        <small>{[TIPI_DOCUMENTO[doc.tipo_doc], corto(quandoDoc(doc)), [fmt, peso(doc.byte)].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}{!doc.disponibile && ' · file non caricato'}</small>
        {doc.versione > 1 && <em className="tf-collegato">versione {doc.versione}</em>}
        {(ev || imp) && <em className="tf-collegato">↳ {ev ? `${ev.tit || TIPI_EVENTO[ev.tipo]?.eti} del ${corto(ev.data).slice(0, 5)}` : `${imp!.tit} (impegno)`}</em>}
        {sc && <em style={{ color: sc.colore, fontWeight: 600 }}>{sc.testo}</em>}
      </span>
      <span className="tf-vai" aria-hidden="true">›</span>
    </button>
  );
}

export function FoglioDoc({ doc, c, chiudi, inScheda }: { doc: Documento; c: Comuni; chiudi: () => void; /** aperto dalla cosa a cui appartiene: niente rimando a lei */ inScheda?: boolean }) {
  const { d, modifica, vai, puoScrivere } = c;
  const ev = doc.evento_id ? d.eventi.find((e) => e.id === doc.evento_id) : null;
  const imp = doc.scadenza_id ? d.agenda.find((s) => s.id === doc.scadenza_id) : null;
  const medico = doc.medico_id ? d.medici.find((m) => m.id === doc.medico_id)?.nome : '';
  const titolo = titoloDoc(doc, ev?.tit ?? imp?.tit);
  const dettagli = [TIPI_DOCUMENTO[doc.tipo_doc], corto(quandoDoc(doc)), doc.emesso_da, medico, peso(doc.byte)].filter(Boolean).join(' · ');
  return (
    <FoglioBasso titolo={titolo} chiudi={chiudi}>
      <p className="tf-foglio-sotto">{dettagli}</p>
      {doc.valido_fino && <p className="dv-valido">valido fino al {corto(doc.valido_fino)}</p>}
      {doc.note && <p className="tf-foglio-sotto">{doc.note}</p>}
      {doc.disponibile ? <>
        <a className="tf-az" href={`/api/allegati/${doc.id}?vedi=1`} target="_blank" rel="noopener"><span aria-hidden="true">👁</span>Apri</a>
        <a className="tf-az" href={`/api/allegati/${doc.id}`}><span aria-hidden="true">⬇️</span>Scarica</a>
      </> : <p className="tf-foglio-sotto">Il file non è ancora stato caricato: c'è solo il nome.</p>}
      {(ev || imp) && !inScheda && <button type="button" className="tf-az" onClick={() => { chiudi(); ev ? vai('storia', ev.id) : vai('agenda', imp!.id); }}>
        <span aria-hidden="true">↪</span>{ev ? `${TIPI_EVENTO[ev.tipo]?.eti ?? 'Evento'} «${ev.tit}» ${delEv(ev)}` : `Impegno «${imp!.tit}»`}</button>}
      {puoScrivere && <button type="button" className="tf-az dv-nuova" onClick={() => { chiudi(); modifica('documento', doc.id); }}><span aria-hidden="true">✎</span><span className="dv-t"><b>Cambia nome, tipo o data</b><small>anche a cosa appartiene, chi l’ha fatto e le note</small></span></button>}
      <Versioni doc={doc} c={c} chiudi={chiudi} />
      {puoScrivere && <button type="button" className="tf-az rosso" onClick={() => void chiedi('Eliminare questo documento?', doc.versione > 1 ? `Con tutte le sue ${doc.versione} versioni. Lo trovi per 30 giorni in «Tolti di recente», poi i file si cancellano davvero.` : 'Lo trovi per 30 giorni in «Tolti di recente», poi il file si cancella davvero.', { si: 'Elimina', rosso: true })
        .then((ok) => { if (ok) { chiudi(); void c.esegui(chiama(z.unknown(), `/api/allegati/${doc.id}?tutte=1`, { method: 'DELETE' })); } })}><span aria-hidden="true">🗑️</span>Elimina il documento</button>}
    </FoglioBasso>
  );
}

/* ------------------------------------------------------------ versioni (0041, mockup Ver0-Ver4)
   Quando arriva il rinnovo, la versione nuova prende il posto di questa: nell'elenco, nel collegamento e nella
   scadenza. Le precedenti restano qui sotto, ognuna con il suo file e la sua «valida fino al». */
/** `stesso`: il documento è quello, era sbagliato solo il file: data, scadenza e note restano. */
async function caricaVersione(doc: Documento, file: File, validoFino: string | null, stesso: boolean) {
  await inviaFile(`/api/allegati/${doc.id}/versione`, { nome: file.name, valido_fino: (stesso ? doc.valido_fino : validoFino) ?? '', ...(stesso ? { data_doc: doc.data_doc ?? '', note: doc.note } : {}) }, file);
}

function Versioni({ doc, c, chiudi }: { doc: Documento; c: Comuni; chiudi: () => void }) {
  const [prima, setPrima] = useState<Documento[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [fino, setFino] = useState('');
  const [senza, setSenza] = useState(false);
  const [perche, setPerche] = useState<'' | 'rinnovo' | 'sbagliato'>('');
  const [errore, setErrore] = useState('');
  const [togli, setTogli] = useState(false);
  const [lavoro, setLavoro] = useState(false);
  useEffect(() => {
    if (doc.versione <= 1) { setPrima([]); return; }
    let vivo = true;
    chiama(DocumentoS.array(), `/api/allegati/${doc.id}/versioni`).then((x) => { if (vivo) setPrima(x); }).catch(() => undefined);
    return () => { vivo = false; };
  }, [doc.id, doc.versione]);
  const salva = async () => {
    if (!file) return;
    setLavoro(true); setErrore('');
    try { await c.esegui(caricaVersione(doc, file, senza || !fino ? null : fino, perche === 'sbagliato')); chiudi(); }
    catch (x) { setErrore(x instanceof Error ? x.message : 'Caricamento non riuscito'); setLavoro(false); }
  };
  const toglila = async () => {
    setLavoro(true);
    try { await c.esegui(fetch(`/api/allegati/${doc.id}`, { method: 'DELETE', credentials: 'same-origin' }).then((r) => { if (!r.ok) throw new Error('Non riuscito'); })); chiudi(); }
    catch { setErrore('Non sono riuscito a togliere questa versione'); setLavoro(false); }
  };
  return <>
    {c.puoScrivere && doc.disponibile && !file && (
      <label className="tf-az dv-nuova"><span aria-hidden="true">⟳</span>
        <span className="dv-t"><b>Sostituisci il file</b><small>un rinnovo, o un file sbagliato: il nuovo prende il posto di questo</small></span>
        <input type="file" accept={FILE_OK} hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f); setFino(''); setSenza(false); setPerche(''); } e.target.value = ''; }} />
      </label>
    )}
    {file && (
      <div className="dv-passo">
        <p className="dv-dom">Perché lo cambi?</p>
        <p className="dv-sotto">Il file nuovo: {file.name}</p>
        <Lista nome="Perché lo cambi" chiude val={perche} scegli={(k) => setPerche(k as 'rinnovo')} opz={[
          { k: 'rinnovo', t: 'È un rinnovo', s: 'un documento nuovo al posto di questo', ico: '⟳' }, { k: 'sbagliato', t: 'Avevo messo il file sbagliato', s: 'nome, data, scadenza e note restano', ico: '✎' }]} />
        {perche === 'rinnovo' && <><p className="dv-dom">Fino a quando vale la nuova?</p>
        <p className="dv-sotto">È la data scritta sul documento. Se non c’è, lascia vuoto.</p>
        {!senza && <input className="acc-campo" type="date" value={fino} onChange={(e) => setFino(e.target.value)} aria-label="Valida fino al" />}
        <label className="dv-senza"><input type="checkbox" checked={senza} onChange={(e) => setSenza(e.target.checked)} /> Non ha una scadenza</label></>}
        {perche && <p className="dv-cosa">{perche === 'sbagliato' ? 'Il file nuovo prende il posto di questo, che resta sotto «Versioni».' : `La nuova prende il posto di questa, che resta sotto «Versioni»${doc.valido_fino ? `, valida fino al ${corto(doc.valido_fino)}. L’avviso di scadenza guarderà la nuova` : ''}.`}</p>}
        {errore && <p className="err">{errore}</p>}
        <div className="dv-azioni">
          {perche && <button type="button" className="ges-bt p" disabled={lavoro} onClick={() => void salva()}>{lavoro ? 'Carico…' : perche === 'sbagliato' ? 'Metti il file giusto' : 'Salva la versione nuova'}</button>}
          <button type="button" className="ges-bt" disabled={lavoro} onClick={() => setFile(null)}>Annulla</button>
        </div>
      </div>
    )}
    {doc.versione > 1 && (
      <section className="dv-versioni">
        <p className="tf-lab">Versioni · {prima.length + 1}</p>
        <div className="dv-riga on"><span className="dv-n">{doc.versione}</span><span className="dv-t"><b>In uso · versione {doc.versione}</b>
          <small>{[doc.caricato ? `caricata il ${corto(giornoDi(doc.caricato))}` : '', doc.valido_fino ? `valida fino al ${corto(doc.valido_fino)}` : 'senza scadenza'].filter(Boolean).join(' · ')}</small></span></div>
        {prima.map((v) => (
          <a key={v.id} className="dv-riga" href={`/api/allegati/${v.id}?vedi=1`} target="_blank" rel="noopener">
            <span className="dv-n">{v.versione}</span>
            <span className="dv-t"><b>Versione precedente</b><small>{[v.caricato ? `caricata il ${corto(giornoDi(v.caricato))}` : '', v.valido_fino ? `valida fino al ${corto(v.valido_fino)}` : ''].filter(Boolean).join(' · ')}</small></span>
            <span aria-hidden="true">↗</span>
          </a>
        ))}
        {c.puoScrivere && (togli
          ? <div className="dv-azioni"><button type="button" className="ges-bt" disabled={lavoro} onClick={() => void toglila()}>Sì, togli la versione {doc.versione}</button><button type="button" className="ges-bt" onClick={() => setTogli(false)}>No</button></div>
          : <button type="button" className="tf-link dv-togli" onClick={() => setTogli(true)}>Togli questa versione: torna in uso quella di prima (resta 30 giorni in «Tolti di recente»)</button>)}
        {errore && !file && <p className="err">{errore}</p>}
      </section>
    )}
  </>;
}

function DocumentiTelefono(c: Comuni) {
  const { d, nuovo, fuoco, puoScrivere } = c;
  const [testo, setTesto] = useState('');
  const [tipo, setTipo] = useState<TipoDocumento | ''>('');
  const [anno, setAnno] = useState('');
  const [aperto, setAperto] = useState<string | null>(fuoco ?? null);
  useEffect(() => { if (fuoco) { setTesto(''); setAperto(fuoco); } }, [fuoco]);
  const q = testo.toLowerCase().trim();
  const ev = new Map(d.eventi.map((e) => [e.id, e.tit]));
  const imp = new Map(d.agenda.map((s) => [s.id, s.tit]));
  const filtrati = d.documenti.filter((x) => (!tipo || x.tipo_doc === tipo) && (!anno || quandoDoc(x).startsWith(anno))
    && (!q || [x.etichetta, x.emesso_da, x.note, x.nome_file, TIPI_DOCUMENTO[x.tipo_doc], ev.get(x.evento_id ?? ''), imp.get(x.scadenza_id ?? '')].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => (quandoDoc(a) < quandoDoc(b) ? 1 : -1));
  const tipiPresenti = (Object.keys(TIPI_DOCUMENTO) as TipoDocumento[]).filter((t) => d.documenti.some((x) => x.tipo_doc === t));
  const anni = [...new Set(d.documenti.map((x) => quandoDoc(x).slice(0, 4)).filter(Boolean))].sort().reverse();
  const conScadenza = d.documenti.filter((x) => x.valido_fino && gg(x.valido_fino) <= 60).sort((a, b) => (a.valido_fino! < b.valido_fino! ? -1 : 1));
  const perAnno = new Map<string, Documento[]>();
  filtrati.forEach((x) => { const a = quandoDoc(x).slice(0, 4) || '—'; perAnno.set(a, [...(perAnno.get(a) ?? []), x]); });
  const docAperto = aperto ? d.documenti.find((x) => x.id === aperto) : null;
  return (
    <div className="tf">
      {puoScrivere && d.documenti.some((x) => !x.disponibile) && <RecuperaDrive personaId={d.profilo.id} fatto={() => c.esegui(Promise.resolve())} />}
      {d.documenti.length === 0 ? <>
        <p className="empty">Nessun documento. Carica referti, impegnative, certificati, esenzioni, la tessera sanitaria: ognuno con tipo, data e chi l'ha emesso, così si ritrova quando serve.</p>
        {puoScrivere && <button type="button" className="mini" onClick={() => nuovo('documento')}>＋ carica un documento</button>}
      </> : <>
        <input className="tf-cerca" type="search" value={testo} onChange={(e) => setTesto(e.target.value)} placeholder="🔍 Cerca: ecografia, esenzione, San Marco…" aria-label="Cerca nei documenti" />
        <div className="tf-flt">
          <Tendina eti="Tipo" valore={tipo} testo={tipo ? TIPI_DOCUMENTO[tipo] : 'tutti'} opzioni={[['', 'tutti'], ...tipiPresenti.map((t) => [t, TIPI_DOCUMENTO[t]] as [string, string])]} scegli={(v) => setTipo(v as TipoDocumento | '')} />
          <Tendina eti="Anno" valore={anno} testo={anno || 'tutti'} opzioni={[['', 'tutti'], ...anni.map((a) => [a, a] as [string, string])]} scegli={setAnno} />
          {puoScrivere && <button type="button" className="tf-link" onClick={() => nuovo('documento')}>＋ carica</button>}
        </div>
        {conScadenza.length > 0 && !tipo && !anno && !q && <section>
          <div className="tf-sez"><span className="tf-lab" style={{ color: 'var(--terapia)' }}>In scadenza o scaduti · {conScadenza.length}</span></div>
          {conScadenza.map((x) => <RigaDocTelefono key={'s' + x.id} doc={x} c={c} apri={() => setAperto(x.id)} />)}
        </section>}
        {!filtrati.length && <p className="empty">Nessun documento con questi filtri.</p>}
        {[...perAnno.entries()].map(([a, lista], i) => (
          <section key={a}>
            <div className="tf-sez"><span className="tf-lab">{a} · {lista.length}</span>{i === 0 && <span className="tf-lab">{filtrati.length === d.documenti.length ? `${d.documenti.length} in tutto` : `${filtrati.length} di ${d.documenti.length}`}</span>}</div>
            {lista.map((x) => <RigaDocTelefono key={x.id} doc={x} c={c} apri={() => setAperto(x.id)} />)}
          </section>
        ))}
      </>}
      {docAperto && <FoglioDoc doc={docAperto} c={c} chiudi={() => setAperto(null)} />}
    </div>
  );
}

export function Documenti(c: Comuni) {
  const telefono = useTelefono();
  return telefono ? <DocumentiTelefono {...c} /> : <DocumentiLarga {...c} />;
}

function DocumentiLarga(c: Comuni) {
  const { d, nuovo, fuoco, puoScrivere } = c;
  const [testo, setTesto] = useState('');
  const [tipo, setTipo] = useState<TipoDocumento | ''>('');
  const [anno, setAnno] = useState('');
  useEffect(() => { if (fuoco) setTesto(''); }, [fuoco]);

  const q = testo.toLowerCase().trim();
  const ev = new Map(d.eventi.map((e) => [e.id, e.tit]));
  const imp = new Map(d.agenda.map((s) => [s.id, s.tit]));
  const filtrati = d.documenti.filter((x) =>
    (!tipo || x.tipo_doc === tipo) && (!anno || quandoDoc(x).startsWith(anno))
    && (!q || [x.etichetta, x.emesso_da, x.note, x.nome_file, TIPI_DOCUMENTO[x.tipo_doc], ev.get(x.evento_id ?? ''), imp.get(x.scadenza_id ?? '')].join(' ').toLowerCase().includes(q)));
  const tipiPresenti = (Object.keys(TIPI_DOCUMENTO) as TipoDocumento[]).filter((t) => d.documenti.some((x) => x.tipo_doc === t));
  const anni = [...new Set(d.documenti.map((x) => quandoDoc(x).slice(0, 4)).filter(Boolean))].sort().reverse();
  const conScadenza = d.documenti.filter((x) => x.valido_fino && gg(x.valido_fino) <= 60).sort((a, b) => (a.valido_fino! < b.valido_fino! ? -1 : 1));
  const perAnno = new Map<string, Documento[]>();
  filtrati.forEach((x) => { const a = quandoDoc(x).slice(0, 4) || '—'; perAnno.set(a, [...(perAnno.get(a) ?? []), x]); });

  return (
    <>
      <p className="lead" style={{ marginTop: 0 }}>{d.documenti.length} documenti{puoScrivere && <button className="act" onClick={() => nuovo('documento')}>+ carica documento</button>}</p>

      {puoScrivere && d.documenti.some((x) => !x.disponibile) && <RecuperaDrive personaId={d.profilo.id} fatto={() => c.esegui(Promise.resolve())} />}

      {conScadenza.length > 0 && <>
        <p style={{ fontSize: 11, fontWeight: 700, color: 'var(--terapia)', textTransform: 'uppercase', letterSpacing: '.06em', margin: '6px 0 6px' }}>In scadenza o scaduti</p>
        <div className="box" style={{ padding: 0, overflow: 'hidden', marginBottom: 14 }}><div className="righe" style={{ padding: 0 }}>
          {conScadenza.map((x) => <RigaDocumento key={x.id} doc={x} c={c} />)}
        </div></div>
      </>}

      {d.documenti.length === 0 ? (
        <p className="empty">Nessun documento. Carica referti, impegnative, certificati, esenzioni, la tessera sanitaria: ognuno con tipo, data e chi l'ha emesso, così si ritrova quando serve.</p>
      ) : <>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
          <input type="search" value={testo} onChange={(e) => setTesto(e.target.value)} placeholder="🔍  Cerca: ecografia, esenzione, San Marco…" aria-label="Cerca nei documenti" style={{ flex: 1, minWidth: 180, fontSize: 13 }} />
          <select value={anno} onChange={(e) => setAnno(e.target.value)} aria-label="Anno" style={{ width: 'auto', fontSize: 13 }}>
            <option value="">tutti gli anni</option>{anni.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
        <div className="filters">
          <button className="chip" aria-pressed={!tipo} onClick={() => setTipo('')}>Tutti</button>
          {tipiPresenti.map((t) => <button key={t} className="chip" aria-pressed={tipo === t} onClick={() => setTipo(tipo === t ? '' : t)}
            style={{ borderLeft: `3px solid ${coloreDoc(t)}` }}>{ICONA_DOC[t]} {TIPI_DOCUMENTO[t]}</button>)}
        </div>
        <p className="legenda-doc">{FAMIGLIE_DOC.map((f) => <span key={f.nome}><i style={{ background: f.colore }} />{f.nome}</span>)}</p>
        {!filtrati.length && <p className="empty">Nessun documento con questi filtri.</p>}
        {[...perAnno.entries()].map(([a, lista]) => (
          <div key={a}>
            <p style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '.06em', margin: '16px 0 6px' }}>{a} · {lista.length}</p>
            <div className="box" style={{ padding: 0, overflow: 'hidden' }}><div className="righe" style={{ padding: 0 }}>
              {lista.map((x) => <RigaDocumento key={x.id} doc={x} c={c} />)}
            </div></div>
          </div>
        ))}
      </>}
    </>
  );
}
