/*
 * Assistenza su richiesta, lato di chi segue la scheda (0055, mockup AS1–AS2).
 * - Modulo «Chiedi aiuto all'assistenza»: cosa può vedere (un elemento, un percorso, tutta la scheda), per quanto,
 *   se può anche correggere, cosa non va.
 * - Avviso in cima alla scheda, per tutti quelli che la seguono: l'assistenza aperta (con «Chiudi adesso») e le
 *   correzioni fatte dall'assistenza, ognuna con «Annulla».
 */
import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import type { Assistenza, ModificaAssistenza } from '@quadro/shared';
import { chiama, messaggio, post } from '../api';
import type { Props } from './Modulo';
import { Lista, Testata } from './PezziVisita';
import { nomeDi, percorsi } from './Percorsi';
import { corto } from './comuni';
import type { Dati } from './dati';

const quando = (iso: string) => new Date(iso).toLocaleString('it-IT', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Cosa ha aperto l'utente, in parole. */
export function ambitoInParole(a: Pick<Assistenza, 'ambito' | 'oggetto_id'>, d: Dati | null): string {
  if (a.ambito === 'scheda') return 'tutta la scheda';
  if (a.ambito === 'elemento') { const e = d?.eventi.find((x) => x.id === a.oggetto_id); return e ? `«${e.tit}» del ${corto(e.data)}` : 'un elemento'; }
  const p = d ? percorsi(d).find((x) => x.radice.id === a.oggetto_id) : undefined;
  return p && d ? `il percorso «${nomeDi(p, d)}»` : 'un percorso';
}

/* ------------------------------------------------------------------ AS1: il modulo */
export function ChiediAssistenza({ richiesta, d, personaId, chiudi, salvato }: Props) {
  const [, amb0 = '', ogg0 = ''] = richiesta.cosa.split(':');
  const [ambito, setAmbito] = useState(amb0);
  const [oggetto, setOggetto] = useState(ogg0);
  const [durata, setDurata] = useState('24h');
  const [correggere, setCorreggere] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [invio, setInvio] = useState(false);
  const [errore, setErrore] = useState('');
  const ps = percorsi(d).filter((p) => p.membri.length > 1);
  const elencoPercorsi = ps.map((p) => ({ k: p.radice.id, t: nomeDi(p, d), s: `${p.membri.length} passi`, ico: '🛤️' }));
  const recenti = [...d.eventi].sort((a, b) => (a.data < b.data ? 1 : -1)).slice(0, 40).map((e) => ({ k: e.id, t: e.tit || 'Senza titolo', s: corto(e.data), ico: '📌' }));
  const pronto = motivo.trim().length >= 3 && (ambito === 'scheda' || (!!ambito && !!oggetto));
  const manda = async () => {
    setInvio(true); setErrore('');
    try {
      await chiama(z.unknown(), `/api/persone/${personaId}/assistenza`, post({ ambito, oggetto_id: ambito === 'scheda' ? null : oggetto, durata, correggere, motivo }));
      await salvato();
    } catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
  };
  const fino = new Date(Date.now() + (durata === '24h' ? 24 : 168) * 3600_000);
  return <div className="pv">
    <Testata ico="🛟" tit="Chiedi aiuto all’assistenza" sub="decidi tu cosa vede e per quanto" chiudi={chiudi} cima={ambito ? ambitoInParole({ ambito: ambito as Assistenza['ambito'], oggetto_id: oggetto || null }, d) : ''} />
    <div className="mbody pv-corpo">
      <Lista nome="Cosa può vedere l’assistenza" val={ambito} scegli={(k) => { setAmbito(k); if (k !== amb0) setOggetto(''); }} opz={[
        ...(ps.length ? [{ k: 'percorso', t: 'Un percorso', s: 'le sue tappe: visite, esami, terapie', ico: '🛤️' }] : []),
        { k: 'elemento', t: 'Un solo elemento', s: 'una visita, un esame, una nota', ico: '📌' },
        { k: 'scheda', t: 'Tutta la scheda', s: 'visite, esami e tutti i percorsi', ico: '🗂️' },
      ]} />
      {ambito === 'percorso' && <Lista nome="Quale percorso" val={oggetto} scegli={setOggetto} opz={elencoPercorsi} chiude />}
      {ambito === 'elemento' && <Lista nome="Quale elemento" val={oggetto} scegli={setOggetto} opz={recenti} chiude />}
      <Lista nome="Per quanto" val={durata} scegli={setDurata} opz={[
        { k: '24h', t: '24 ore', s: `si chiude ${quando(fino.toISOString())}`, ico: '⏱️' },
        { k: '7g', t: '7 giorni', s: 'per un problema da guardare con calma', ico: '📅' },
      ]} />
      <Lista nome="Cosa può fare" val={correggere ? 'si' : 'no'} scegli={(k) => setCorreggere(k === 'si')} opz={[
        { k: 'no', t: 'Solo vedere', s: 'ti dice cosa fare, tu sistemi', ico: '👁' },
        { k: 'si', t: 'Anche correggere', s: 'titoli, date e «nasce da»; ogni correzione la puoi annullare', ico: '✏️' },
      ]} />
      <label className="sg-eti" htmlFor="as-motivo">Cosa non va</label>
      <textarea id="as-motivo" className="pv-area" rows={4} maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)}
        placeholder="Per esempio: l’ecografia è finita nel percorso sbagliato" style={{ width: '100%', boxSizing: 'border-box' }} />
      <p className="sg-nota">Lo vedranno anche gli altri che seguono questa scheda. Puoi chiudere l’accesso quando vuoi; si chiude comunque da solo alla scadenza. Ogni cosa che l’assistenza vede o cambia va nel registro della scheda.</p>
      {errore && <p className="im-err" role="alert">{errore}</p>}
      <button type="button" className="pv-avanti" disabled={!pronto || invio} onClick={() => void manda()}>{invio ? 'Apro…' : 'Apri all’assistenza'}</button>
    </div>
  </div>;
}

/* ------------------------------------------------------------------ AS2: l'avviso nella scheda */
const Vista = z.object({ aperta: z.unknown().nullable(), ultima_chiusa: z.unknown().nullable(), modifiche: z.array(z.unknown()) });
const NOMI_CAMPO: Record<string, string> = { tit: 'titolo', data: 'data', origine_id: 'nasce da' };

export function AvvisoAssistenza({ personaId, d, puoScrivere, ricarica }: { personaId: string; d: Dati | null; puoScrivere: boolean; ricarica: () => Promise<void> }) {
  const [v, setV] = useState<{ aperta: Assistenza | null; modifiche: ModificaAssistenza[] } | null>(null);
  const [errore, setErrore] = useState('');
  const leggi = useCallback(async () => {
    try { const r = await chiama(Vista, `/api/persone/${personaId}/assistenza`); setV({ aperta: r.aperta as Assistenza | null, modifiche: r.modifiche as ModificaAssistenza[] }); } catch { setV(null); }
  }, [personaId]);
  useEffect(() => { void leggi(); }, [leggi, d]);
  if (!v) return null;
  const mese = Date.now() - 30 * 86400_000;
  const recenti = v.modifiche.filter((m) => !m.annullata && Date.parse(m.fatta) > mese);
  if (!v.aperta && !recenti.length) return null;
  const titolo = (id: string | null) => (id ? d?.eventi.find((e) => e.id === id)?.tit ?? 'un passo' : 'nessuno');
  const valore = (k: string, x: string | null) => (k === 'origine_id' ? titolo(x) : k === 'data' ? corto(x) : x ?? '');
  const fai = async (azione: () => Promise<unknown>) => { setErrore(''); try { await azione(); await leggi(); await ricarica(); } catch (x) { setErrore(messaggio(x)); } };
  return <div className="as-avviso" role="status">
    {v.aperta && <div className="as-riga">
      <span className="as-ico" aria-hidden="true">🛟</span>
      <span className="as-t"><b>L’assistenza può {v.aperta.correggere ? 'vedere e correggere' : 'vedere'} {ambitoInParole(v.aperta, d)}</b>
        <span>fino a {quando(v.aperta.scade)} · aperta da {v.aperta.aperta_da_nome}</span></span>
      <button type="button" className="as-bt" onClick={() => void fai(() => chiama(z.unknown(), `/api/assistenze/${v.aperta!.id}/chiudi`, post()))}>Chiudi adesso</button>
    </div>}
    {recenti.map((m) => { const e = d?.eventi.find((x) => x.id === m.evento_id);
      return <div key={m.id} className="as-riga as-mod">
        <span className="as-ico" aria-hidden="true">✏️</span>
        <span className="as-t"><b>Cambiato dall’assistenza · {e?.tit ?? 'un elemento'}</b>
          <span>{Object.keys(m.dopo).map((k) => `${NOMI_CAMPO[k] ?? k}: da «${valore(k, m.prima[k] ?? null)}» a «${valore(k, m.dopo[k] ?? null)}»`).join(' · ')} · {quando(m.fatta)}</span></span>
        {puoScrivere && <button type="button" className="as-bt" onClick={() => void fai(() => chiama(z.unknown(), `/api/assistenza-modifiche/${m.id}/annulla`, post()))}>↩️ Annulla</button>}
      </div>; })}
    {errore && <p className="im-err" role="alert">{errore}</p>}
  </div>;
}
