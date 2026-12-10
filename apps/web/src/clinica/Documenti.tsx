/*
 * Documenti: tutti i file della persona, ritrovabili per titolo, tipo, anno,
 * chi li ha emessi, e quelli con scadenza (vecchia app: vistaDocumenti,
 * _sezioneDocValidi). Ogni documento rimanda alla visita o all'impegno a cui
 * appartiene. Si aprono e si scaricano solo da /api/allegati/<id>.
 */
import { RecuperaDrive } from './Importa';
import { useEffect, useState } from 'react';
import { TIPI_DOCUMENTO, type Documento, type TipoDocumento, sembraNomeFile, formatoFile } from '@quadro/shared';
import { TIPI_EVENTO, corto, gg } from './comuni';
import type { Comuni } from './Quadro';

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
export const quandoDoc = (d: Documento) => d.data_doc ?? d.caricato?.slice(0, 10) ?? '';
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
export function titoloDoc(a: { etichetta: string; tipo_doc: string }, contesto?: string): string {
  if (a.etichetta.trim() && !sembraNomeFile(a.etichetta)) return a.etichetta;
  return TIPI_DOCUMENTO[a.tipo_doc as TipoDocumento] + (contesto ? ` · ${contesto}` : '');
}
/** Etichetta del formato accanto al titolo (PDF, JPG, DOCX…). */
export function Formato({ a }: { a: { nome_file: string; mime: string } }) {
  const f = formatoFile(a.nome_file, a.mime);
  return f ? <span className="fmt" title={`file ${f}`}>{f}</span> : null;
}
/** Un documento come link se il file c'e'; altrimenti testo, con il motivo (niente link che non portano da nessuna parte). */
export function LinkDoc({ a, contesto, className }: { a: { id: string; etichetta: string; tipo_doc: string; nome_file: string; mime: string; disponibile: boolean }; contesto?: string; className?: string }) {
  const t = titoloDoc(a, contesto);
  return a.disponibile
    ? <a className={className} href={`/api/allegati/${a.id}?vedi=1`} target="_blank" rel="noopener">📎 {t} <Formato a={a} /></a>
    : <span className={className} title="file non ancora caricato" style={{ color: 'var(--ink-3)', textDecoration: 'none', cursor: 'default' }}>📎 {t} <small>(file non caricato)</small></span>;
}

export function RigaDocumento({ doc, c }: { doc: Documento; c: Comuni }) {
  const { d, modifica, vai, puoScrivere } = c;
  const ev = doc.evento_id ? d.eventi.find((e) => e.id === doc.evento_id) : null;
  const imp = doc.scadenza_id ? d.agenda.find((s) => s.id === doc.scadenza_id) : null;
  const medico = doc.medico_id ? d.medici.find((m) => m.id === doc.medico_id)?.nome : '';
  const sc = scadenza(doc);
  const titolo = titoloDoc(doc, ev?.tit ?? imp?.tit);
  const daRinominare = !doc.etichetta.trim() || sembraNomeFile(doc.etichetta);
  return (
    <div className="r riga-doc" style={{ padding: '10px 14px', alignItems: 'flex-start', borderLeft: `4px solid ${coloreDoc(doc.tipo_doc)}` }}>
      <span style={{ fontSize: 19, lineHeight: 1.2, flexShrink: 0 }} title={TIPI_DOCUMENTO[doc.tipo_doc]}>{ICONA_DOC[doc.tipo_doc]}</span>
      <span className="w" style={{ fontSize: 12, minWidth: 74 }}>{corto(quandoDoc(doc))}</span>
      <span className="m" style={{ minWidth: 0 }}>
        <b>{titolo} <Formato a={doc} /></b>
        {daRinominare && puoScrivere && <small><button className="icon" style={{ fontSize: 12, color: 'var(--acc)', padding: 0 }} onClick={() => modifica('documento', doc.id)}>✎ dagli un titolo</button></small>}
        <small>{[TIPI_DOCUMENTO[doc.tipo_doc], doc.emesso_da, medico].filter(Boolean).join(' · ')}</small>
        {sc && <small style={{ color: sc.colore, fontWeight: 600 }}>{sc.testo}</small>}
        {(ev || imp) && <small><button className="link-int" title={ev ? 'apre la visita nella Storia' : "apre l'impegno nell'Agenda"}
          onClick={() => (ev ? vai('storia', ev.id) : vai('agenda', imp!.id))}><span aria-hidden="true">↪</span> {ev ? `${TIPI_EVENTO[ev.tipo]?.eti ?? 'Evento'} «${ev.tit}» del ${corto(ev.data)}` : `Impegno «${imp!.tit}»`}</button></small>}
        {doc.note && <small>{doc.note}</small>}
        {doc.byte !== null && <small style={{ color: 'var(--ink-3)' }}>{peso(doc.byte)}</small>}
      </span>
      <span className="doc-az" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 0 }}>
        {doc.disponibile ? <>
          <a className="mini" href={`/api/allegati/${doc.id}?vedi=1`} target="_blank" rel="noopener">apri</a>
          <a className="mini" href={`/api/allegati/${doc.id}`}>scarica</a>
        </> : <span className="z">solo il nome (file non caricato)</span>}
        {puoScrivere && <button className="icon" onClick={() => modifica('documento', doc.id)} title="modifica">✏</button>}
      </span>
    </div>
  );
}

export function Documenti(c: Comuni) {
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
