/*
 * Doc 26 · «Leggi con AI» nella Prova lettura, per ora solo per l'amministratore. Il telefono manda il testo del PDF
 * (il server toglie nome, codice fiscale e data di nascita) oppure, per le scansioni, le pagine con le righe del nome
 * coperte; Claude Haiku su Amazon Bedrock (Region UE, conservazione zero) trascrive; il risultato si guarda accanto al
 * foglio e NON si salva. Serve il permesso della persona (consenso `ai_estrazione`).
 * Regola 5: niente giudizi sui valori, si mostra solo cio' che e' stampato.
 */
import { useEffect, useState } from 'react';
import { normalizza, VOCE } from '@quadro/shared/normalizzazione';
import type { DocumentoLetto } from '@quadro/shared/lettura';

type Riga = { stampa: string; valore?: number | null; testo?: string; um?: string; min?: number | null; max?: number | null };
type Letto = {
  documento: { tipo?: string; data?: string; struttura?: string; disciplina?: string; medico_firma?: string; altri_medici?: { nome: string; ruolo?: string }[] };
  visita?: { motivo?: string; storia?: string; esame_obiettivo?: string; conclusione?: string; indicazioni?: string[] };
  diagnosi: { nome: string; certezza?: string; gia_nota?: boolean }[];
  medicine: { nome: string; dose?: string; forma?: string; schema?: string; momenti?: string[]; al_bisogno?: boolean; durata?: string; azione?: string; prima?: string }[];
  da_fare: { tipo: string; cosa: string; parametri?: string[]; disciplina?: string; quando_testo?: string; entro?: string | null; preparazione?: string; note?: string }[];
  valori: Riga[];
  ricetta?: { nre?: string; priorita?: string; esenzione?: string; quesito?: string; prestazioni?: { codice?: string; descrizione?: string }[] };
};
type Avviso = { campo: string; messaggio: string; tolto: boolean };
type Persona = { id: string; nome: string; cognome: string };

const num = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','));
const rif = (v: Riga) => (v.min != null && v.max != null ? `${num(v.min)}–${num(v.max)}` : v.max != null ? `fino a ${num(v.max)}` : v.min != null ? `da ${num(v.min)}` : '');

/** Le pagine di una scansione, rimpicciolite, con nero sopra le righe che contengono il nome o un codice fiscale. */
function pagineCoperte(doc: DocumentoLetto, pagine: HTMLCanvasElement[], p: Persona): string[] {
  const parole = `${p.nome} ${p.cognome}`.toLowerCase().split(/[\s'’-]+/).filter((x) => x.length > 2);
  const daCoprire = (t: string) => /\b[a-z]{6}\d{2}[a-z]\d{2}[a-z]\d{3}[a-z]\b/i.test(t) || parole.some((x) => t.toLowerCase().includes(x));
  return pagine.slice(0, 4).map((c, i) => {
    const scala = Math.min(1, 1600 / c.width);
    const out = document.createElement('canvas');
    out.width = Math.round(c.width * scala); out.height = Math.round(c.height * scala);
    const g = out.getContext('2d')!;
    g.drawImage(c, 0, 0, out.width, out.height);
    g.fillStyle = '#000';
    for (const r of doc.righe.filter((r) => r.pagina === i + 1 && daCoprire(r.testo))) {
      g.fillRect(0, (r.y - r.h * 0.9) * out.height, out.width, r.h * 2.2 * out.height);
    }
    return out.toDataURL('image/jpeg', 0.8).split(',')[1]!;
  });
}

export default function LetturaAi({ doc, pagine, persona, valoriRegole }: { doc: DocumentoLetto; pagine: HTMLCanvasElement[]; persona: Persona; valoriRegole: number }) {
  const [amm, setAmm] = useState(false);
  useEffect(() => { void fetch('/api/ammessi/io').then((r) => (r.ok ? r.json() : null)).then((x: { amministratore?: boolean } | null) => setAmm(Boolean(x?.amministratore))).catch(() => undefined); }, []);
  return amm ? <Lettore doc={doc} pagine={pagine} persona={persona} valoriRegole={valoriRegole} /> : null;
}

function Lettore({ doc, pagine, persona, valoriRegole }: { doc: DocumentoLetto; pagine: HTMLCanvasElement[]; persona: Persona; valoriRegole: number }) {
  const [stato, setStato] = useState<'fermo' | 'leggo' | 'consenso' | 'fatto' | 'errore'>('fermo');
  const [errore, setErrore] = useState('');
  const [r, setR] = useState<{ letto: Letto; avvisi: Avviso[]; secondi: number; modo: string } | null>(null);
  const testo = doc.fonte === 'pdf_testo' ? doc.righe.map((x) => x.testo).join('\n') : '';
  const chi = persona.nome || 'la persona';

  const leggi = async () => {
    setStato('leggo'); setErrore('');
    try {
      const corpo = testo ? { testo } : { immagini: pagineCoperte(doc, pagine, persona), testo_ocr: doc.righe.map((x) => x.testo).join('\n') };
      const x = await fetch(`/api/persone/${persona.id}/lettura-ai`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
      const j = await x.json() as { letto?: Letto; avvisi?: Avviso[]; secondi?: number; modo?: string; errore?: string; serve_consenso?: boolean };
      if (j.serve_consenso) { setStato('consenso'); return; }
      if (!x.ok || !j.letto) throw new Error(j.errore ?? `Errore ${x.status}`);
      setR({ letto: j.letto, avvisi: j.avvisi ?? [], secondi: j.secondi ?? 0, modo: j.modo ?? '' }); setStato('fatto');
    } catch (e) { setErrore(e instanceof Error ? e.message : String(e)); setStato('errore'); }
  };
  const registraConsenso = async () => {
    const x = await fetch(`/api/persone/${persona.id}/consenso-ai`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (x.ok) await leggi(); else { setErrore('Non sono riuscito a registrare il permesso'); setStato('errore'); }
  };
  const togliConsenso = async () => {
    await fetch(`/api/persone/${persona.id}/consenso-ai`, { method: 'DELETE' });
    setR(null); setStato('fermo');
  };

  const l = r?.letto;

  return (
    <section className="pl-parte pl-p-viola">
      <div className="pl-parte-testa"><span className="pl-quadratino" aria-hidden="true">✨</span><b>Lettura con AI · solo per te</b></div>
      {stato !== 'fatto' && <div className="pl-confronto-via">
        <p className="pl-avviso">{testo
          ? 'Mando il testo del foglio senza nome, codice fiscale e data di nascita'
          : 'Mando le pagine con le righe del nome coperte'} a Claude Haiku, su server Amazon in Europa che non conservano niente. Il risultato lo vedi qui e non si salva.</p>
        {stato === 'consenso' ? <>
          <p className="pl-avviso"><b>Serve il permesso di {chi}</b> alla trascrizione con AI (informativa privacy, «La trascrizione con l'intelligenza artificiale»). Si toglie quando vuoi.</p>
          <button className="pl-azione pl-confronta" onClick={() => void registraConsenso()}>{chi} me l'ha dato: registralo e leggi</button>
        </> : stato === 'leggo' ? <p className="pl-avviso">⏳ Leggo il foglio… di solito 10-30 secondi</p>
          : <button className="pl-azione pl-confronta" onClick={() => void leggi()}>✨ Leggi con AI</button>}
        {errore && <p className="pl-avviso pl-rosso">{errore}</p>}
      </div>}
      {l && <Percorso l={l} avvisi={r!.avvisi} secondi={r!.secondi} valoriRegole={valoriRegole} />}
      {l && <div className="pl-confronto-via pl-ai-piede">
        <button className="pl-link" onClick={() => void leggi()}>Rileggi</button>
        <button className="pl-link" onClick={() => void togliConsenso()}>Togli il permesso di {chi}</button>
      </div>}
    </section>
  );
}

/* ------------------------------------------------ i passi che il percorso guidato creerebbe */

const TIPI_DOC: Record<string, string> = { visita: '🩺 Visita', esami: '🧪 Esami di laboratorio', imaging: '🩻 Immagini', dimissione: '🏥 Dimissione',
  pronto_soccorso: '🚑 Pronto soccorso', ricetta: '🧾 Ricetta', impegnativa: '🧾 Impegnativa', certificato: '📄 Certificato', altro: '📄 Documento' };
const TIPI_FARE: Record<string, string> = { esami_sangue: '🩸', esami_urine: '🧪', altro_esame: '🔬', imaging: '🩻', visita: '🩺', controllo: '🔁', procedura: '🏥', altro: '📌' };
const AZIONI: Record<string, string> = { inizia: 'nuova', continua: 'continua', cambia: 'cambia', sospende: 'da smettere' };
const dataIt = (d?: string | null) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

function Percorso({ l, avvisi, secondi, valoriRegole }: { l: Letto; avvisi: Avviso[]; secondi: number; valoriRegole: number }) {
  const av = (prefisso: string) => avvisi.filter((a) => a.campo === prefisso || a.campo.startsWith(prefisso + '.') || a.campo.startsWith(prefisso + '['));
  const Av = ({ k }: { k: string }) => <>{av(k).map((a, i) => <small key={i} className={a.tolto ? 'pl-rosso' : 'pl-giallo'}>{a.tolto ? '✂︎' : '⚠'} {a.messaggio}</small>)}</>;
  const d = l.documento, v = l.visita ?? {};
  const Gruppo = ({ ico, titolo, n, children }: { ico: string; titolo: string; n?: number; children: React.ReactNode }) => (
    <div className="pl-ai-gruppo"><div className="pl-ai-gtesta"><span aria-hidden="true">{ico}</span><b>{titolo}</b>{n != null && <span className="pl-conta">{n}</span>}</div>{children}</div>
  );
  const Campo = ({ k, v, av: a }: { k: string; v?: string | null; av?: string }) => (v ? <div className="pl-ai-campo"><small>{k}</small><span>{v}{a && <Av k={a} />}</span></div> : null);
  return <>
    <p className="pl-avviso pl-confronto-via">Letto in {secondi} s · {l.valori.length} valori (le regole ne trovavano {valoriRegole}){avvisi.length ? ` · ${avvisi.length} controlli da guardare` : ''}</p>

    <Gruppo ico={(TIPI_DOC[d.tipo ?? ''] ?? '📄 Documento').split(' ')[0]!} titolo={(TIPI_DOC[d.tipo ?? ''] ?? '📄 Documento').split(' ').slice(1).join(' ')}>
      <Campo k="Data" v={dataIt(d.data) || d.data} av="documento.data" />
      <Campo k="Dove" v={[d.struttura, d.disciplina].filter(Boolean).join(' · ')} />
      <Campo k="Chi firma" v={d.medico_firma} av="documento.medico_firma" />
      {(d.altri_medici ?? []).map((m, i) => <Campo key={i} k="Citato" v={`${m.nome}${m.ruolo ? ` · ${m.ruolo}` : ''}`} />)}
      {!d.medico_firma && <Av k="documento.medico_firma" />}
    </Gruppo>

    {(v.motivo || v.storia || v.esame_obiettivo || v.conclusione) && <Gruppo ico="💬" titolo="Cosa dice il medico">
      <Campo k="Motivo" v={v.motivo} />
      <Campo k="Storia" v={v.storia} />
      <Campo k="Esame obiettivo" v={v.esame_obiettivo} />
      <Campo k="Conclusione" v={v.conclusione} />
    </Gruppo>}

    {l.diagnosi.length > 0 && <Gruppo ico="🩺" titolo="Diagnosi" n={l.diagnosi.length}>
      {l.diagnosi.map((x, i) => <div key={i} className="pl-ai-riga"><span className="pl-cresce"><b>{x.nome}</b>
        <small>{x.certezza === 'sospetta' ? 'sospetta' : x.certezza === 'esclusa' ? 'esclusa' : 'scritta come certa'} · {x.gia_nota ? 'già nota' : 'nuova in questo documento'}</small><Av k={`diagnosi[${i}]`} /></span></div>)}
    </Gruppo>}

    {l.medicine.length > 0 && <Gruppo ico="💊" titolo="Medicine" n={l.medicine.length}>
      {l.medicine.map((x, i) => <div key={i} className="pl-ai-riga"><span className="pl-cresce"><b>{x.nome} {x.dose ?? ''}</b>
        <small>{[x.schema, x.al_bisogno ? 'al bisogno' : '', x.durata, x.forma].filter(Boolean).join(' · ') || 'schema non scritto'}</small>
        {x.prima && <small>prima: {x.prima}</small>}<Av k={`medicine[${i}]`} /></span>
        {x.azione && AZIONI[x.azione] && <span className={`pl-ai-etichetta pl-ai-${x.azione}`}>{AZIONI[x.azione]}</span>}</div>)}
    </Gruppo>}

    {l.da_fare.length > 0 && <Gruppo ico="📋" titolo="Da fare" n={l.da_fare.length}>
      {l.da_fare.map((x, i) => <div key={i} className="pl-ai-riga"><span aria-hidden="true" className="pl-ai-ico">{TIPI_FARE[x.tipo] ?? '📌'}</span><span className="pl-cresce"><b>{x.cosa}</b>
        <small>{[x.disciplina, x.entro ? `entro il ${dataIt(x.entro)}` : '', x.quando_testo ? `«${x.quando_testo}»` : ''].filter(Boolean).join(' · ') || 'senza tempi scritti'}</small>
        {(x.parametri ?? []).length > 0 && <span className="pl-ai-parametri">{x.parametri!.join(' · ')}</span>}
        {x.preparazione && <small>🍽️ {x.preparazione}</small>}{x.note && <small>📝 {x.note}</small>}<Av k={`da_fare[${i}]`} /></span></div>)}
    </Gruppo>}

    {(v.indicazioni ?? []).length > 0 && <Gruppo ico="🧭" titolo="Indicazioni" n={v.indicazioni!.length}>
      {v.indicazioni!.map((x, i) => <div key={i} className="pl-ai-riga"><span className="pl-cresce">{x}</span></div>)}
    </Gruppo>}

    {l.valori.length > 0 && <Gruppo ico="📊" titolo="Valori · come stampati" n={l.valori.length}>
      {l.valori.map((x, i) => {
        const e = normalizza({ nome: x.stampa, um: x.um ?? '' }, { fuzzy: true, sogliaFuzzy: 0.81, margine: 0 });
        const voce = e.stato === 'EXACT_MATCH' && e.voce ? VOCE.get(e.voce)?.it : null;
        return <div key={i} className="pl-ai-valore"><span className="pl-cresce"><b>{voce ? '✓ ' : ''}{x.stampa}</b>
          <small>{voce && voce.toLowerCase() !== x.stampa.toLowerCase() ? `è ${voce} · ` : ''}{rif(x) ? `rif. ${rif(x)}` : 'senza intervallo'}</small><Av k={`valori[${i}]`} /></span>
          <b className="pl-ai-numero">{x.valore != null ? num(x.valore) : x.testo}</b><small className="pl-ai-um">{x.um}</small></div>;
      })}
    </Gruppo>}

    {l.ricetta && (l.ricetta.nre || l.ricetta.prestazioni?.length || l.ricetta.quesito || av('ricetta').length > 0) && <Gruppo ico="🧾" titolo="Ricetta">
      <Campo k="NRE" v={l.ricetta.nre} />{!l.ricetta.nre && <div className="pl-ai-campo"><small>NRE</small><span>—<Av k="ricetta.nre" /></span></div>}
      <Campo k="Priorità" v={l.ricetta.priorita} />
      <Campo k="Esenzione" v={l.ricetta.esenzione} />
      <Campo k="Quesito" v={l.ricetta.quesito} />
      {(l.ricetta.prestazioni ?? []).map((p, i) => <Campo key={i} k={p.codice || 'Prestazione'} v={p.descrizione} />)}
    </Gruppo>}
  </>;
}
