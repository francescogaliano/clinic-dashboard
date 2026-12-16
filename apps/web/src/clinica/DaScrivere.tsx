/*
 * Le cose decise in visita e non ancora scritte (0030, prova caregiver 14/12/2026).
 * Spuntate in «Cosa ha deciso», restano salvate sulla visita: la visita e Oggi le ricordano finché non si scrivono
 * (una medicina, un cambio di dose o una diagnosi nati dalla visita) o non si dice «non serve».
 */
import type { Condizione, Evento, Farmaco } from '@quadro/shared';
import { azioni, type Dati } from './dati';
import { cortoEv } from './comuni';
import type { Comuni } from './Quadro';

export type DaScrivere = 'cure' | 'diagnosi';

/** Cosa manca ancora, di quello promesso dalla visita. */
export function mancaDaScrivere(e: Evento, d: Dati): DaScrivere[] {
  const voci = e.da_scrivere ? (e.da_scrivere.split(' ') as DaScrivere[]) : [];
  return voci.filter((v) => v === 'cure'
    ? !d.farmaci.some((f) => f.origine_id === e.id || f.fasi.some((x) => x.origine_id === e.id))
    : !d.condizioni.some((c) => c.origine_id === e.id));
}

/**
 * 0042: i pezzi del racconto saltati da chi scriveva e che mancano davvero ancora. Se intanto sono stati scritti (il medico, il
 * testo, una cosa nata dalla visita) non si chiedono più, anche senza toccare il segno.
 */
export type Resta = 'chi' | 'percorso' | 'detto' | 'deciso';
export const NOMI_RESTA: Record<Resta, string> = { chi: 'Chi l’ha vista', percorso: 'Dove va nella storia', detto: 'Cosa ha detto', deciso: 'Cosa ha deciso' };
export function restaDaCompletare(e: Evento, d: Dati): Resta[] {
  const nata = (x: { origine_id: string | null; anche_da?: string[] }) => x.origine_id === e.id || Boolean(x.anche_da?.includes(e.id));
  const c = (e.da_completare as readonly string[]).filter((k): k is Resta => k in NOMI_RESTA);
  return c.filter((k) => k === 'chi' ? !e.medico_id && !e.chi.trim() : k === 'percorso' ? !e.origine_id : k === 'detto' ? !e.testo.trim() && !d.documenti.some((x) => x.evento_id === e.id)
    : !d.agenda.some(nata) && !d.nonSiFa.some(nata) && !d.eventi.some(nata) && !d.farmaci.some((f) => nata(f) || f.fasi.some(nata)) && !d.condizioni.some(nata));
}
export const nonMancaPiu = (e: Evento, k: Resta) => azioni.modifica('eventi', e.id, { da_completare: e.da_completare.filter((x) => x !== k) });
/** Una medicina decisa in visita di cui non si è ancora scritto come si prende: mai mostrarla «al bisogno». */
export const senzaCome = (f: Farmaco) => f.da_completare.includes('come') && !f.modo && !f.freq.trim() && !f.orari.length && !f.fasi.length;
/** «sospetto», «da escludere»: un sospetto non si legge mai come una diagnosi. */
export const comeDetta = (c: Pick<Condizione, 'certezza'>) => (c.certezza === 'da_confermare' ? 'sospetto' : c.certezza === 'da_escludere' ? 'da escludere' : '');
export const nomeDiagnosi = (c: Pick<Condizione, 'nome' | 'certezza'>) => (comeDetta(c) ? `${c.nome} (${comeDetta(c)})` : c.nome);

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
  const meta = c.d.eventi.map((e) => ({ e, manca: restaDaCompletare(e, c.d) })).filter((x) => x.manca.length).slice(0, 3);
  const senza = c.d.farmaci.filter((f) => !f.sospeso && senzaCome(f)).slice(0, 3);
  if (!lista.length && !meta.length && !senza.length) return null;
  return <section className="og-dascr" aria-label="Da scrivere dalle visite">
    {lista.map(({ e, manca }) => (
      <div key={e.id} className="og-ds-riga">
        <span className="og-ds-t"><b>{manca.map((m) => (m === 'cure' ? 'Le cure decise' : 'La diagnosi detta')).join(' e ')}</b>
          <small>{e.tit} · {cortoEv(e)}</small></span>
        <button type="button" onClick={() => (manca[0] === 'cure' ? c.modifica('prescrizioni', e.id) : c.nuovo(`condizioni:da:${e.id}`))}>Scrivi</button>
      </div>))}
    {meta.map(({ e, manca }) => (
      <div key={`m${e.id}`} className="og-ds-riga">
        <span className="og-ds-t"><b>Da completare: {manca.map((k) => NOMI_RESTA[k].toLowerCase()).join(', ')}</b><small>{e.tit} · {cortoEv(e)}</small></span>
        <button type="button" onClick={() => c.vai('storia', e.id)}>Apri</button>
      </div>))}
    {senza.map((f) => (
      <div key={f.id} className="og-ds-riga">
        <span className="og-ds-t"><b>{f.nome}: come si prende</b><small>medicina da completare</small></span>
        <button type="button" onClick={() => c.vai('farmaco', f.id)}>Apri</button>
      </div>))}
  </section>;
}
