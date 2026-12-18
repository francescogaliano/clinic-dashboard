/*
 * Doc 33 · «Confronto dei nomi»: solo per l'amministratore, nella Prova lettura. Per ogni valore letto dal referto
 * mostra che cosa propongono le regole di oggi e i due modelli di embedding. Sola lettura: non salva niente,
 * il referto resta nel telefono; dei modelli si scaricano solo i pesi, da Hugging Face, dopo il pulsante.
 * Soglie del banco (doc 33, secondo giro, configurazione D): fuzzy 0,81 per tutti, semantico 0,91 il biomedico e 0,86 Gemma 2.
 */
import { useEffect, useState } from 'react';
import { normalizza, preparaSemantico, VOCE, type Esito, type IndiceSemantico, type Semantico } from '@quadro/shared/normalizzazione';
import type { ValoreProposto } from '@quadro/shared/lettura';
import { biomedico, gemma2, type Avanzamento } from './modelli';

const B = { fuzzy: true, sogliaFuzzy: 0.81, margine: 0 } as const;
type Chiave = 'biomed' | 'gemma2';
const MODELLI: Record<Chiave, { nome: string; ico: string; peso: string; soglia: number; carica: (a: Avanzamento) => ReturnType<typeof biomedico>; indice: () => Promise<IndiceSemantico> }> = {
  biomed: { nome: 'Biomedico', ico: '🧬', peso: '310 MB', soglia: 0.91, carica: biomedico, indice: async () => (await import('./indici/biomed.json')).default as IndiceSemantico },
  gemma2: { nome: 'Gemma 2', ico: '🔤', peso: '346 MB', soglia: 0.86, carica: gemma2, indice: async () => (await import('./indici/gemma2.json')).default as IndiceSemantico },
};
const SEGNO: Record<string, [string, string]> = { EXACT_MATCH: ['✓', 'ok'], SUGGESTED_MATCH: ['?', 'forse'], AMBIGUOUS: ['⇄', 'scegli'], UNKNOWN: ['—', 'nuovo'] };
const nome = (e: Esito) => (e.voce ? VOCE.get(e.voce)?.it ?? e.voce : e.stato === 'AMBIGUOUS' ? `fra ${e.candidati.slice(0, 2).map((c) => VOCE.get(c.voce)?.it).join(' e ')}` : 'non riconosciuto');
const mb = (x: number) => Math.round(x / 1e6);

/** Solo per chi amministra: per tutti gli altri la sezione non c'è. */
export default function ConfrontoNomi({ valori }: { valori: ValoreProposto[] }) {
  const [amm, setAmm] = useState(false);
  useEffect(() => { void fetch('/api/ammessi/io').then((r) => (r.ok ? r.json() : null)).then((x: { amministratore?: boolean } | null) => setAmm(Boolean(x?.amministratore))).catch(() => undefined); }, []);
  return amm && valori.length ? <Confronto valori={valori} /> : null;
}

function Confronto({ valori }: { valori: ValoreProposto[] }) {
  const [scelti, setScelti] = useState<Chiave[]>(['biomed']);
  const [stato, setStato] = useState<'fermo' | 'carico' | 'pronto' | 'errore'>('fermo');
  const [avanti, setAvanti] = useState('');
  const [errore, setErrore] = useState('');
  const [sem, setSem] = useState<Partial<Record<Chiave, { s: Semantico; ms: number }>>>({});
  const ing = valori.map((v) => ({ nome: v.nome_referto, um: v.um, sezione: v.sezione }));

  const via = async () => {
    setStato('carico'); setErrore('');
    const fatti: typeof sem = {}, errori: string[] = [];
    /* un modello alla volta: se uno non si scarica, l'altro si confronta lo stesso */
    for (const k of scelti) {
      const m = MODELLI[k];
      try {
        const incorpora = await m.carica((parte, f, t) => setAvanti(`${parte}: ${mb(f)}${t ? ` di ${mb(t)}` : ''} MB`));
        setAvanti(`${m.nome}: calcolo i ${ing.length} nomi…`);
        const t0 = performance.now();
        fatti[k] = { s: await preparaSemantico(await m.indice(), incorpora, ing, 5, true), ms: Math.round(performance.now() - t0) };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        errori.push(`${m.nome}: ${/fetch|network|load failed/i.test(msg) ? 'il download da Hugging Face si è interrotto (rete o blocco della rete aziendale). Riprova, meglio col wifi di casa' : msg}`);
      }
    }
    setErrore(errori.join(' · '));
    setSem(fatti);
    setStato(Object.keys(fatti).length ? 'pronto' : 'errore');
  };
  const pronti = scelti.filter((k) => sem[k]);

  return (
    <section className="pl-parte pl-p-blu">
      <div className="pl-parte-testa"><span className="pl-quadratino" aria-hidden="true">🧪</span><b>Confronto dei nomi · solo per te</b></div>
      {stato !== 'pronto' && <div className="pl-confronto-via">
        <p className="pl-avviso">Per ogni valore letto: le regole di oggi e i modelli. Il referto resta nel telefono; dei modelli si scaricano solo i pesi, da Hugging Face, una volta.</p>
        {(Object.keys(MODELLI) as Chiave[]).map((k) => (
          <label key={k} className="pl-voce-riga pl-scelta">
            <input type="checkbox" checked={scelti.includes(k)} disabled={stato === 'carico'} onChange={() => setScelti((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]))} />
            <span aria-hidden="true">{MODELLI[k].ico}</span><span className="pl-cresce"><b>{MODELLI[k].nome}</b><small>{MODELLI[k].peso} da scaricare{k === 'biomed' ? ' · licenza HAI-DEF' : ''}</small></span>
          </label>
        ))}
        {stato === 'carico' ? <p className="pl-avviso">⏳ {avanti || 'Preparo…'}</p>
          : <button className="pl-azione pl-confronta" disabled={!scelti.length} onClick={() => void via()}>Scarica e confronta</button>}
        {errore && <p className="pl-avviso pl-rosso">{errore}</p>}
      </div>}
      {stato === 'pronto' && <>
        {errore && <p className="pl-avviso pl-confronto-via pl-rosso">{errore}</p>}
        <p className="pl-avviso pl-confronto-via">{pronti.map((k) => `${MODELLI[k].nome}: ${sem[k]!.ms} ms per ${ing.length} nomi`).join(' · ')}</p>
        {ing.map((x, i) => {
          const righe: [string, string, Esito][] = [['📏', 'Regole', normalizza(x, B)], ...pronti.map((k) => [MODELLI[k].ico, MODELLI[k].nome, normalizza(x, { ...B, semantico: sem[k]!.s, sogliaSemantica: MODELLI[k].soglia, margineSemantico: 0 })] as [string, string, Esito])];
          const diversi = new Set(righe.map((r) => `${r[2].stato}:${r[2].voce}`)).size > 1;
          return (
            <div key={i} className={`pl-confronto ${diversi ? 'diverso' : ''}`}>
              <b className="pl-c-nome">{x.nome}<small>{[x.um, x.sezione].filter(Boolean).join(' · ')}</small></b>
              {righe.map(([ico, chi, e]) => {
                const [s, cl] = SEGNO[e.stato]!, primo = e.candidati[0];
                return <span key={chi} className="pl-c-riga"><span aria-hidden="true">{ico}</span><small>{chi}</small><b className={cl}>{s}</b><span>{nome(e)}</span>{primo && e.stato !== 'UNKNOWN' && <small className="pl-c-p">{primo.tramite} {primo.punteggio.toFixed(2)}</small>}</span>;
              })}
            </div>
          );
        })}
      </>}
    </section>
  );
}
