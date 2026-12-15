/*
 * Termini §8: una modifica dei testi legali si annuncia nell'app almeno 15 giorni prima che valga
 * (PROSSIME_VERSIONI in packages/shared). Dal giorno in cui vale, la versione nuova va riaccettata all'ingresso.
 */
import { PROSSIME_VERSIONI, oggiRoma } from '@quadro/shared';
import { DOCUMENTI } from '../documenti';

const data = (g: string) => new Date(g + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });

export function AvvisoTesti() {
  const oggi = oggiRoma();
  const voci = (['termini', 'privacy'] as const).flatMap((t) => {
    const f = PROSSIME_VERSIONI[t];
    return f && oggi >= f.annunciata && oggi < f.dal ? [{ t, ...f }] : [];
  });
  if (!voci.length) return null;
  return <>{voci.map((v) => (
    <div key={v.t} className="cs-avviso" role="status">
      <b>📄 Dal {data(v.dal)} cambiano {v.t === 'termini' ? 'i termini d’uso' : 'l’informativa privacy'}</b>
      <span>{v.cosa}. Te lo diciamo prima, come promesso: da quel giorno ti chiederemo di accettare la nuova versione. Se non ti va bene, puoi scaricare i dati e chiudere l’account.</span>
      <a href={DOCUMENTI[v.t].url} target="_blank" rel="noopener">Leggi la nuova versione ↗</a>
    </div>
  ))}</>;
}
