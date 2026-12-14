/*
 * Conferme dell'app al posto della finestra del browser (prova del 13/12: «Elimina» chiedeva con una
 * finestra nativa, fuori stile e senza spiegazione). `chiedi(...)` restituisce una promessa: true se si
 * conferma. Un solo foglio alla volta, montato una volta in Quadro.
 */
import { useSyncExternalStore } from 'react';
import { FoglioBasso } from './Telefono';

type Domanda = { titolo: string; testo: string; si: string; rosso?: boolean; alternativa?: [string, () => void]; risolvi: (ok: boolean) => void };
let ora: Domanda | null = null;
const ascolta = new Set<() => void>();
const avvisa = () => ascolta.forEach((f) => f());

export function chiedi(titolo: string, testo: string, opz: { si?: string; rosso?: boolean; alternativa?: [string, () => void] } = {}): Promise<boolean> {
  ora?.risolvi(false);
  return new Promise((risolvi) => { ora = { titolo, testo, si: opz.si ?? 'Sì', rosso: opz.rosso, alternativa: opz.alternativa, risolvi }; avvisa(); });
}
const chiudi = (ok: boolean) => { const d = ora; ora = null; avvisa(); d?.risolvi(ok); };

export function Conferma() {
  const d = useSyncExternalStore((f) => { ascolta.add(f); return () => { ascolta.delete(f); }; }, () => ora);
  if (!d) return null;
  return (
    <FoglioBasso titolo={d.titolo} chiudi={() => chiudi(false)}>
      <div className="cf-corpo">
        <p style={{ whiteSpace: 'pre-line' }}>{d.testo}</p>
        {d.alternativa && <button type="button" className="cf-alt" onClick={() => { chiudi(false); d.alternativa![1](); }}>{d.alternativa[0]}</button>}
        <div className="cf-az">
          <button type="button" className="cf-no" onClick={() => chiudi(false)}>Annulla</button>
          <button type="button" className={`cf-si${d.rosso ? ' rosso' : ''}`} onClick={() => chiudi(true)}>{d.si}</button>
        </div>
      </div>
    </FoglioBasso>
  );
}
