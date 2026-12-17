/*
 * «È passata?» (13/12/2026, mockup Epi3). Per una diagnosi attiva che non sta in un percorso:
 *   - con delle cure: quando l'ultima finisce;
 *   - senza cure: mai (14/12/2026: il silenzio non dice che è passata).
 * Una carta sola in Oggi. «Non ancora» rimanda di 30 giorni; «Ne parlo col medico» la mette fra le domande (rimanda di 30 giorni).
 * Solo il calendario delle cose scritte: nessuna scadenza clinica (regola 5).
 */
import { useState } from 'react';
import type { Condizione } from '@quadro/shared';
import { corto, oggiIso } from './comuni';
import { azioni, type Dati } from './dati';
import { diagnosiFuori } from './Cammino';
import type { Comuni } from './Quadro';

const piu = (n: number) => { const t = new Date(`${oggiIso()}T12:00:00`); t.setDate(t.getDate() + n); return t.toLocaleDateString('sv-SE'); };

/**
 * Le diagnosi a cui chiedere «È passata?» oggi, con il perché.
 * 14/12/2026: SOLO quando le sue cure sono finite tutte. Il silenzio non vuol dire niente (pressione alta, colesterolo,
 * una carenza seguita negli anni restano anche senza novità): niente più domanda dopo 30 giorni senza novità.
 */
export function daChiederePassata(d: Dati): { c: Condizione; perche: string; fine: string }[] {
  const oggi = oggiIso();
  return diagnosiFuori(d).filter((c) => !c.chiedi_dal || c.chiedi_dal <= oggi).flatMap((c) => {
    const ids = new Set([...c.referti, ...(c.origine_id ? [c.origine_id] : [])]);
    const cure = d.farmaci.filter((f) => f.condizione_id === c.id || (f.origine_id && ids.has(f.origine_id)));
    if (!cure.length || cure.some((f) => !f.sospeso && (!f.fine || f.fine > oggi))) return [];
    const fine = cure.map((f) => f.sospeso?.data ?? f.fine ?? '').sort().at(-1) ?? '';
    return [{ c, fine, perche: `${cure.map((f) => f.nome).join(' e ')}: ${cure.length > 1 ? 'cure finite' : 'cura finita'}${fine ? ` il ${corto(fine)}` : ''}` }];
  });
}

/** La carta in Oggi: una domanda, tre risposte. */
export function CartePassata({ c }: { c: Comuni }) {
  const [fatte, setFatte] = useState<string[]>([]);
  if (!c.puoScrivere) return null;
  const lista = daChiederePassata(c.d).filter((x) => !fatte.includes(x.c.id));
  if (!lista.length) return null;
  const via = (id: string) => setFatte((l) => [...l, id]);
  /* una carta sola, piccola: una scelta chiara e due link discreti (preferenza di Francesco) */
  const { c: x, perche, fine } = lista[0]!;
  return <section className="og-passata" aria-label={`${x.nome}: è passata?`}>
    <div className="og-pa-testa"><span className="og-pa-ico" aria-hidden="true">⚕</span>
      <span><b>{x.nome.charAt(0).toUpperCase() + x.nome.slice(1)}: è passata?</b><small>{perche}{lista.length > 1 ? ` · e altre ${lista.length - 1}` : ''}</small></span></div>
    <div className="og-pa-azioni">
      <button type="button" className="og-pa-si" onClick={() => { via(x.id); void c.esegui(azioni.modifica('condizioni', x.id, { stato: 'risolto', ...(fine && fine <= oggiIso() ? { risolta_il: fine } : {}) })); }}>Sì, è passata</button>
      <button type="button" className="tf-link" onClick={() => { via(x.id); void c.esegui(azioni.modifica('condizioni', x.id, { chiedi_dal: piu(30) })); }}>non ancora</button>
      <button type="button" className="tf-link" onClick={() => { via(x.id); void c.esegui(azioni.modifica('condizioni', x.id, { chiedi_dal: piu(30), note: [x.note, 'Da chiedere al medico: è passata?'].filter(Boolean).join('\n') })); }}>ne parlo col medico</button>
    </div>
  </section>;
}
