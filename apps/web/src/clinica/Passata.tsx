/*
 * «È passata?» (13/12/2026, mockup Epi3). Per una diagnosi attiva che non sta in un percorso:
 *   - con delle cure: quando l'ultima finisce;
 *   - senza cure: dopo 30 giorni senza niente di nuovo.
 * «Non ancora» rimanda di una settimana; «Ne parlo col medico» la mette fra le domande (rimanda di 30 giorni).
 * Solo il calendario delle cose scritte: nessuna scadenza clinica (regola 5).
 */
import { useState } from 'react';
import type { Condizione } from '@quadro/shared';
import { corto, gg, oggiIso } from './comuni';
import { azioni, type Dati } from './dati';
import { diagnosiFuori } from './Cammino';
import type { Comuni } from './Quadro';

export const GIORNI_SENZA_NOVITA = 30;
const piu = (n: number) => { const t = new Date(`${oggiIso()}T12:00:00`); t.setDate(t.getDate() + n); return t.toLocaleDateString('sv-SE'); };

/** Le diagnosi a cui chiedere «È passata?» oggi, con il perché. */
export function daChiederePassata(d: Dati): { c: Condizione; perche: string }[] {
  const oggi = oggiIso();
  return diagnosiFuori(d).filter((c) => !c.chiedi_dal || c.chiedi_dal <= oggi).flatMap((c) => {
    const ids = new Set([...c.referti, ...(c.origine_id ? [c.origine_id] : [])]);
    const cure = d.farmaci.filter((f) => f.condizione_id === c.id || (f.origine_id && ids.has(f.origine_id)));
    if (cure.length) {
      const aperte = cure.filter((f) => !f.sospeso && (!f.fine || f.fine > oggi));
      if (aperte.length) return [];
      const fine = cure.map((f) => f.sospeso?.data ?? f.fine ?? '').sort().at(-1) ?? '';
      return [{ c, perche: fine === oggi ? `oggi finiscono ${cure.map((f) => f.nome).join(' e ')}` : `${cure.map((f) => f.nome).join(' e ')} ${cure.length > 1 ? 'sono finite' : 'è finita'}${fine ? ` il ${corto(fine)}` : ''}` }];
    }
    const ultima = [c.dal, ...d.eventi.filter((e) => ids.has(e.id)).map((e) => e.data)].filter(Boolean).sort().at(-1);
    if (!ultima || -gg(ultima) < GIORNI_SENZA_NOVITA) return [];
    return [{ c, perche: `niente di nuovo dal ${corto(ultima)}` }];
  });
}

/** La carta in Oggi: una domanda, tre risposte. */
export function CartePassata({ c }: { c: Comuni }) {
  const [fatte, setFatte] = useState<string[]>([]);
  if (!c.puoScrivere) return null;
  const lista = daChiederePassata(c.d).filter((x) => !fatte.includes(x.c.id));
  if (!lista.length) return null;
  const via = (id: string) => setFatte((l) => [...l, id]);
  return <>{lista.map(({ c: x, perche }) => (
    <section key={x.id} className="og-passata" aria-label={`${x.nome}: è passata?`}>
      <div className="og-pa-testa"><span className="og-pa-ico" aria-hidden="true">⚕</span>
        <span><b>{x.nome.charAt(0).toUpperCase() + x.nome.slice(1)}: è passata?</b><small>{perche}</small></span></div>
      <div className="og-pa-scelte">
        <button type="button" onClick={() => { via(x.id); void c.esegui(azioni.modifica('condizioni', x.id, { stato: 'risolto' })); }}><b>Sì, è passata</b><small>va fra le diagnosi passate</small></button>
        <button type="button" onClick={() => { via(x.id); void c.esegui(azioni.modifica('condizioni', x.id, { chiedi_dal: piu(7) })); }}><b>Non ancora</b><small>te lo richiedo fra una settimana</small></button>
        <button type="button" onClick={() => { via(x.id); void c.esegui(azioni.modifica('condizioni', x.id, { chiedi_dal: piu(30), note: [x.note, 'Da chiedere al medico: è passata?'].filter(Boolean).join('\n') })); }}><b>Ne parlo col medico</b><small>resta in corso: la domanda va nelle note</small></button>
      </div>
    </section>))}</>;
}
