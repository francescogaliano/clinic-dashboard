/*
 * Termini §8: una modifica dei testi legali si annuncia nell'app almeno 15 giorni prima che valga
 * (PROSSIME_VERSIONI in packages/shared). Dal giorno in cui vale, la versione nuova va riaccettata all'ingresso.
 */
import { useState } from 'react';
import { PROSSIME_VERSIONI, oggiRoma } from '@quadro/shared';
import { DOCUMENTI } from '../documenti';

const data = (g: string) => new Date(g + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });

/** «dall’8 gennaio», «dall’11 gennaio», «dal 2 gennaio» */
const dal = (g: string) => (/^(8|11) /.test(data(g)) ? 'Dall’' : 'Dal ') + data(g);

const VISTO = 'quadro-testi-visti';
export function AvvisoTesti() {
  const oggi = oggiRoma();
  const voci = (['termini', 'privacy'] as const).flatMap((t) => {
    const f = PROSSIME_VERSIONI[t];
    return f && oggi >= f.annunciata && oggi < f.dal ? [{ t, ...f }] : [];
  });
  const chiave = voci.map((v) => `${v.t}:${v.versione}`).join(',');
  /* «Ho letto» lo toglie su questo dispositivo: dal giorno in cui vale si accetta comunque all'ingresso */
  const [visto, setVisto] = useState(() => { try { return localStorage.getItem(VISTO) ?? ''; } catch { return ''; } });
  if (!voci.length || visto === chiave) return null;
  const insieme = voci.length > 1 && voci.every((v) => v.dal === voci[0]!.dal);
  const gruppi = insieme ? [voci] : voci.map((v) => [v]);
  return <>{gruppi.map((g) => (
    <div key={g[0]!.t} className="cs-avviso" role="status">
      <b>📄 {dal(g[0]!.dal)} {insieme ? 'cambiano termini e privacy' : g[0]!.t === 'termini' ? 'cambiano i termini d’uso' : 'cambia l’informativa privacy'}</b>
      <span>I dati di salute restano tuoi: non li vendiamo e non li usiamo per la pubblicità. Questo non cambia.</span>
      <details className="at-det"><summary>Cosa cambia, in breve</summary><ul className="at-novita">{[...g].reverse().flatMap((v) => v.cosa).map((x) => <li key={x}>{x}</li>)}</ul></details>
      <span>Quel giorno, entrando, ti chiederemo {g.length > 1 ? 'di accettare i termini e di confermare che hai letto l’informativa' : g[0]!.t === 'termini' ? 'di accettarli' : 'di confermare che l’hai letta'}. Se non sei d’accordo, puoi scaricare i dati e chiudere l’account.</span>
      <span>{g.map((v) => <a key={v.t} style={{ marginRight: 16 }} href={DOCUMENTI[v.t].url} target="_blank" rel="noopener">Leggi {v.t === 'termini' ? 'i termini' : 'l’informativa'} ↗</a>)}</span>
      <button type="button" className="tf-link" style={{ alignSelf: 'flex-start', minHeight: 44 }} onClick={() => { try { localStorage.setItem(VISTO, chiave); } catch { /* resta visibile */ } setVisto(chiave); }}>Ho letto</button>
    </div>
  ))}</>;
}
