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
type Letto = { tipo_doc?: string; tipo_evento?: string; data?: string; disciplina?: string; struttura?: string; medico?: string; conclusione?: string;
  valori?: Riga[]; diagnosi?: { nome: string; certezza?: string }[]; farmaci?: { nome: string; dose?: string }[]; controlli?: { tipo: string; entro?: string | null }[];
  nre?: string; priorita?: string; esenzione?: string; quesito?: string; prestazioni?: { codice: string; descrizione?: string }[] };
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
  const [r, setR] = useState<{ letto: Letto; secondi: number; modo: string } | null>(null);
  const testo = doc.fonte === 'pdf_testo' ? doc.righe.map((x) => x.testo).join('\n') : '';
  const chi = persona.nome || 'la persona';

  const leggi = async () => {
    setStato('leggo'); setErrore('');
    try {
      const corpo = testo ? { testo } : { immagini: pagineCoperte(doc, pagine, persona) };
      const x = await fetch(`/api/persone/${persona.id}/lettura-ai`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
      const j = await x.json() as { letto?: Letto; secondi?: number; modo?: string; errore?: string; serve_consenso?: boolean };
      if (j.serve_consenso) { setStato('consenso'); return; }
      if (!x.ok || !j.letto) throw new Error(j.errore ?? `Errore ${x.status}`);
      setR({ letto: j.letto, secondi: j.secondi ?? 0, modo: j.modo ?? '' }); setStato('fatto');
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
  /* per i PDF con testo: un numero che non si ritrova nel foglio va guardato */
  const nelTesto = (v: Riga) => !testo || v.valore == null || [num(v.valore), String(v.valore)].some((s) => testo.includes(s));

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
      {l && <>
        <p className="pl-avviso pl-confronto-via">{(l.valori ?? []).length} valori letti dall'AI, {valoriRegole} dalle regole · {r!.secondi} s</p>
        {[['Tipo', [l.tipo_doc, l.tipo_evento].filter(Boolean).join(' · ')], ['Data', l.data], ['Dove', [l.struttura, l.disciplina].filter(Boolean).join(' · ')], ['Chi firma', l.medico],
          ['NRE', l.nre], ['Priorità', l.priorita], ['Esenzione', l.esenzione], ['Quesito', l.quesito]].filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="pl-ai-campo"><small>{k}</small><span>{v}</span></div>
        ))}
        {(l.valori ?? []).map((v, i) => {
          const e = normalizza({ nome: v.stampa, um: v.um ?? '' }, { fuzzy: true, sogliaFuzzy: 0.81, margine: 0 });
          const voce = e.stato === 'EXACT_MATCH' && e.voce ? VOCE.get(e.voce)?.it : null;
          return (
            <div key={i} className="pl-ai-valore">
              <span className="pl-cresce"><b>{voce ? '✓ ' : ''}{v.stampa}</b><small>{voce && voce.toLowerCase() !== v.stampa.toLowerCase() ? `è ${voce} · ` : ''}{rif(v) ? `rif. ${rif(v)}` : 'senza intervallo'}</small>
                {!nelTesto(v) && <small className="pl-giallo">⚠ non ritrovo «{num(v.valore)}» nel testo del foglio: guardalo</small>}</span>
              <b className="pl-ai-numero">{v.valore != null ? num(v.valore) : v.testo}</b><small className="pl-ai-um">{v.um}</small>
            </div>
          );
        })}
        {l.conclusione && <div className="pl-ai-campo pl-ai-lungo"><small>Conclusione</small><span>{l.conclusione}</span></div>}
        {(l.diagnosi ?? []).map((d, i) => <div key={'d' + i} className="pl-ai-campo"><small>Diagnosi</small><span>{d.nome}{d.certezza === 'sospetto' ? ' (sospetta)' : ''}</span></div>)}
        {(l.farmaci ?? []).map((f, i) => <div key={'f' + i} className="pl-ai-campo"><small>Medicina</small><span>{f.nome} {f.dose ?? ''}</span></div>)}
        {(l.controlli ?? []).map((x, i) => <div key={'c' + i} className="pl-ai-campo"><small>Da fare</small><span>{x.tipo}{x.entro ? ` entro ${x.entro}` : ''}</span></div>)}
        {(l.prestazioni ?? []).map((x, i) => <div key={'p' + i} className="pl-ai-campo"><small>Prestazione</small><span>{x.codice} {x.descrizione ?? ''}</span></div>)}
        <div className="pl-confronto-via pl-ai-piede">
          <button className="pl-link" onClick={() => void leggi()}>Rileggi</button>
          <button className="pl-link" onClick={() => void togliConsenso()}>Togli il permesso di {chi}</button>
        </div>
      </>}
    </section>
  );
}
