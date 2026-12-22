/*
 * Ripristino di una sola scheda, lato di chi segue la scheda (0057, mockup AS5).
 * - Dal cestino: «Riporta la scheda com'era un giorno» (ultimi 30 giorni), con una riga su cosa è successo.
 * - In cima alla scheda: la richiesta in corso; quando è pronta, cosa torna, cosa sparisce (nel cestino 30 giorni)
 *   e cosa torna com'era, con «Conferma» e «Annulla». Finché non si conferma non cambia niente.
 */
import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import { chiama, messaggio, post } from '../api';
import { corto, oggiIso } from './comuni';
import { chiedi } from './Conferma';

const Voce = z.object({ tipo: z.string(), titolo: z.string() });
const Stato = z.object({ ripristino: z.object({
  id: z.string(), giorno: z.string(), motivo: z.string(), stato: z.string(), chiesto: z.string(), chiuso: z.string().nullable(), nota: z.string().nullable(), chi: z.string(), impronta: z.string().optional(),
  torna: z.array(Voce).optional(), sparisce: z.array(Voce).optional(), cambia: z.array(Voce).optional(),
}).nullable() });
const ICO: Record<string, string> = { eventi: '📌', allegati: '📄', farmaci: '💊', scadenze: '📅', misure: '🔢', problemi: '🏷️' };

/** Il modulo nel cestino. */
export function ChiediRipristino({ personaId, fatto }: { personaId: string; fatto: () => Promise<void> }) {
  const [aperto, setAperto] = useState(false);
  const oggi = oggiIso();
  const minimo = new Date(Date.parse(oggi) - 29 * 86_400_000).toISOString().slice(0, 10);
  const ieri = new Date(Date.parse(oggi) - 86_400_000).toISOString().slice(0, 10);
  const [giorno, setGiorno] = useState(ieri);
  const [motivo, setMotivo] = useState('');
  const [errore, setErrore] = useState('');
  if (!aperto) return <button type="button" className="tf-link" onClick={() => setAperto(true)}>Non lo trovi? Riporta la scheda com’era un giorno degli ultimi 30 ›</button>;
  const manda = async () => {
    setErrore('');
    try { await chiama(z.unknown(), `/api/persone/${personaId}/ripristino`, post({ giorno, motivo })); setAperto(false); await fatto(); } catch (x) { setErrore(messaggio(x)); }
  };
  return <div className="rp-chiedi">
    <p className="cs-nota"><b>Riporta la scheda com’era</b> · l’assistenza prepara la copia di quel giorno; prima di cambiare qualcosa vedi tu cosa torna e cosa sparisce, e decidi tu.</p>
    <label className="gd-campo"><span>Com’era il</span><input type="date" min={minimo} max={ieri} value={giorno} onChange={(e) => setGiorno(e.target.value)} /></label>
    <label className="gd-campo"><span>Cosa è successo</span><textarea rows={3} maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="per esempio: ho cancellato per sbaglio le visite di novembre" /></label>
    {errore && <p className="im-err" role="alert">{errore}</p>}
    <button type="button" className="cs-cta" disabled={motivo.trim().length < 3} onClick={() => void manda()}>Chiedi il ripristino</button>
  </div>;
}

/** L'avviso in cima alla scheda. */
export function AvvisoRipristino({ personaId, puoScrivere, ricarica, d }: { personaId: string; puoScrivere: boolean; ricarica: () => Promise<void>; d: unknown }) {
  const [r, setR] = useState<z.infer<typeof Stato>['ripristino']>(null);
  const [errore, setErrore] = useState('');
  const leggi = useCallback(async () => { try { setR((await chiama(Stato, `/api/persone/${personaId}/ripristino`)).ripristino); } catch { setR(null); } }, [personaId]);
  useEffect(() => { void leggi(); }, [leggi, d]);
  if (!r) return null;
  const recente = r.chiuso && Date.now() - Date.parse(r.chiuso) < 3 * 86_400_000;
  if (!['chiesto', 'pronto'].includes(r.stato) && !(recente && ['fatto', 'fallito'].includes(r.stato))) return null;
  const fai = async (azione: () => Promise<unknown>) => { setErrore(''); try { await azione(); await leggi(); await ricarica(); } catch (x) { await leggi(); setErrore(messaggio(x)); } };
  const elenco = (l: z.infer<typeof Voce>[] | undefined, testa: string) => l?.length ? <><p className="as-sez">{testa} · {l.length}</p>
    {l.slice(0, 8).map((v, i) => <div key={i} className="as-riga as-mod"><span className="as-ico" aria-hidden="true">{ICO[v.tipo] ?? '•'}</span><span className="as-t"><b>{v.titolo || 'senza titolo'}</b></span></div>)}
    {l.length > 8 && <p className="as-sez">e altre {l.length - 8}</p>}</> : null;
  return <div className="as-avviso" role="status">
    {r.stato === 'chiesto' && <div className="as-riga"><span className="as-ico" aria-hidden="true">🗂️</span>
      <span className="as-t"><b>Ripristino chiesto: la scheda com’era il {corto(r.giorno)}</b><span>l’assistenza prepara la copia; poi vedi cosa cambia e decidi tu</span></span>
      {puoScrivere && <button type="button" className="as-bt" onClick={() => void fai(() => chiama(z.unknown(), `/api/ripristini/${r.id}/annulla`, post()))}>Annulla</button>}</div>}
    {r.stato === 'pronto' && <>
      <div className="as-riga"><span className="as-ico" aria-hidden="true">🗂️</span>
        <span className="as-t"><b>Il ripristino è pronto: com’era il {corto(r.giorno)}</b><span>finché non confermi non cambia niente; ciò che sparisce resta nel cestino 30 giorni</span></span></div>
      {elenco(r.torna, 'Tornano')}{elenco(r.cambia, 'Tornano com’erano')}{elenco(r.sparisce, 'Spariscono (aggiunte dopo)')}
      {!r.torna?.length && !r.cambia?.length && !r.sparisce?.length && <p className="as-sez">Quel giorno la scheda era uguale a adesso: non cambierebbe niente.</p>}
      {puoScrivere && <div className="as-riga"><button type="button" className="as-bt" style={{ flex: 1, background: 'var(--ink)', color: 'var(--bg)' }} onClick={() => void (async () => {
        if (await chiedi('Riportare la scheda com’era?', `Com’era il ${corto(r.giorno)}. Quello che sparisce resta nel cestino per 30 giorni.`, { si: 'Conferma' })) await fai(() => chiama(z.unknown(), `/api/ripristini/${r.id}/conferma`, post({ impronta: r.impronta ?? '' })));
      })()}>Conferma il ripristino</button>
        <button type="button" className="as-bt" onClick={() => void fai(() => chiama(z.unknown(), `/api/ripristini/${r.id}/annulla`, post()))}>Annulla</button></div>}
    </>}
    {r.stato === 'fatto' && <div className="as-riga"><span className="as-ico" aria-hidden="true">✅</span><span className="as-t"><b>Scheda riportata com’era il {corto(r.giorno)}</b><span>quello che c’era dopo è nel cestino, per 30 giorni</span></span></div>}
    {r.stato === 'fallito' && <div className="as-riga"><span className="as-ico" aria-hidden="true">⚠️</span><span className="as-t"><b>Il ripristino non è riuscito</b><span>{r.nota ?? 'niente è stato cambiato'}</span></span></div>}
    {errore && <p className="im-err" role="alert">{errore}</p>}
  </div>;
}
