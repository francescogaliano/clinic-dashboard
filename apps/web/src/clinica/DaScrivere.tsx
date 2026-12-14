/*
 * Le cose decise in visita e non ancora scritte (0030, prova caregiver 14/12/2026).
 * Spuntate in «Cosa ha deciso», restano salvate sulla visita: la visita e Oggi le ricordano finché non si scrivono
 * (una medicina, un cambio di dose o una diagnosi nati dalla visita) o non si dice «non serve».
 */
import type { Evento } from '@quadro/shared';
import { azioni, type Dati } from './dati';
import { corto } from './comuni';
import type { Comuni } from './Quadro';

export type DaScrivere = 'cure' | 'diagnosi';

/** Cosa manca ancora, di quello promesso dalla visita. */
export function mancaDaScrivere(e: Evento, d: Dati): DaScrivere[] {
  const voci = e.da_scrivere ? (e.da_scrivere.split(' ') as DaScrivere[]) : [];
  return voci.filter((v) => v === 'cure'
    ? !d.farmaci.some((f) => f.origine_id === e.id || f.fasi.some((x) => x.origine_id === e.id))
    : !d.condizioni.some((c) => c.origine_id === e.id));
}

/** Il valore da salvare togliendo una voce («non serve più»). */
export function senza(e: Evento, v: DaScrivere): Evento['da_scrivere'] {
  return (e.da_scrivere.split(' ').filter((x) => x && x !== v).join(' ') || '') as Evento['da_scrivere'];
}

export const nonServe = (e: Evento, v: DaScrivere) => azioni.modifica('eventi', e.id, { da_scrivere: senza(e, v) });

/** Le visite con qualcosa ancora da scrivere, la più recente prima. */
export const visiteDaCompletare = (d: Dati) => d.eventi.map((e) => ({ e, manca: mancaDaScrivere(e, d) })).filter((x) => x.manca.length);

/** In Oggi: una riga per visita con qualcosa ancora da scrivere. */
export function CarteDaScrivere({ c }: { c: Comuni }) {
  if (!c.puoScrivere) return null;
  const lista = visiteDaCompletare(c.d).slice(0, 3);
  if (!lista.length) return null;
  return <section className="og-dascr" aria-label="Da scrivere dalle visite">
    {lista.map(({ e, manca }) => (
      <div key={e.id} className="og-ds-riga">
        <span className="og-ds-t"><b>{manca.map((m) => (m === 'cure' ? 'Le cure decise' : 'La diagnosi detta')).join(' e ')}</b>
          <small>{e.tit} · {corto(e.data)}</small></span>
        <button type="button" onClick={() => (manca[0] === 'cure' ? c.modifica('prescrizioni', e.id) : c.nuovo(`condizioni:da:${e.id}`))}>Scrivi</button>
      </div>))}
  </section>;
}
