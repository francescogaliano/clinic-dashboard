/*
 * «Stai entrando da un altro dispositivo?» (0062): chi è già dentro lo vede appena apre o riapre Quadro.
 * Si guarda all'apertura, ogni volta che la pagina torna in primo piano, e per tre minuti ogni 10 secondi:
 * di solito la persona ha l'altro schermo davanti e apre questo apposta.
 */
import { useCallback, useEffect, useState } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import type { IngressoInAttesa } from '@quadro/shared';
import { api, messaggio } from '../api';
import { annullato } from '../accesso/passkey';

const ora = (t: string) => { const d = new Date(t), oggi = d.toDateString() === new Date().toDateString(); return `${oggi ? 'oggi' : d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric' })} alle ${d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`; };

export function AvvisoIngressi() {
  const [lista, setLista] = useState<IngressoInAttesa[]>([]);
  const [visti, setVisti] = useState<string[]>([]);
  const [fatto, setFatto] = useState<'' | 'si' | 'no'>('');
  const [invio, setInvio] = useState(false);
  const [errore, setErrore] = useState('');
  const guarda = useCallback(async () => { try { setLista(await api.ingressi()); } catch { /* un avviso che non si carica non ferma l'app */ } }, []);
  useEffect(() => {
    let fino = 0, t: ReturnType<typeof setInterval> | undefined;
    const sveglia = () => {
      if (document.visibilityState !== 'visible') { clearInterval(t); return; }
      void guarda(); fino = Date.now() + 180_000; clearInterval(t);
      t = setInterval(() => { if (Date.now() > fino) clearInterval(t); else void guarda(); }, 10_000);
    };
    sveglia();
    document.addEventListener('visibilitychange', sveglia);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', sveglia); };
  }, [guarda]);

  const i = lista.find((x) => !visti.includes(x.id));
  if (fatto) return <div className="cs-ov" role="dialog" aria-modal="true" aria-label={fatto === 'si' ? 'Confermato' : 'Bloccato'}><div className="cs-f ing-f">
    <h2 className="cs-tit">{fatto === 'si' ? 'Fatto: l’altro dispositivo sta entrando' : 'Bloccato: non è entrato nessuno'}</h2>
    <p className="cs-sotto">{fatto === 'si' ? 'Guarda l’altro schermo: va avanti da solo.' : 'Chi ci ha provato aveva il codice, quindi legge la tua posta. Cambia subito la password della tua email.'}</p>
    <button type="button" className="cs-cta ing-b" onClick={() => setFatto('')}>Ho capito</button>
  </div></div>;
  if (!i) return null;
  const via = (f: 'si' | 'no') => { setVisti((v) => [...v, i.id]); setFatto(f); void guarda(); };
  const fai = async (f: () => Promise<unknown>, esito: 'si' | 'no') => {
    setInvio(true); setErrore('');
    try { await f(); via(esito); } catch (x) { if (!annullato(x)) setErrore(messaggio(x)); void guarda(); } finally { setInvio(false); }
  };
  const si = async () => {
    const o = await api.opzioniConferma();
    const risposta = await startAuthentication({ optionsJSON: o.opzioni as never });
    await api.confermaIngresso(i.id, { sfida: o.sfida, risposta });
  };
  return <div className="cs-ov" role="dialog" aria-modal="true" aria-label="Stai entrando da un altro dispositivo?"><div className="cs-f ing-f">
    <h2 className="cs-tit">{i.entra_dal ? 'Hai perso il telefono con cui entravi?' : 'Stai entrando da un altro dispositivo?'}</h2>
    <div className="ing-r"><span aria-hidden="true">{/iPhone|iPad|Android/.test(i.dispositivo) ? '📱' : '💻'}</span>
      <span><b>{i.dispositivo === 'Windows' ? 'Computer Windows' : i.dispositivo}</b><small>{ora(i.creato)}, con il codice via email</small></span></div>
    {i.entra_dal && <p className="cs-sotto">Qualcuno ha detto di non avere più questo dispositivo. Se non lo blocchi, potrà entrare {ora(i.entra_dal)}.</p>}
    {errore && <p className="im-err" role="alert">{errore}</p>}
    <button type="button" className="cs-cta ing-b" disabled={invio} onClick={() => void fai(si, 'si')}>Sì, sono io</button>
    <button type="button" className="cs-cta ing-b ing-no" disabled={invio} onClick={() => void fai(() => api.bloccaIngresso(i.id), 'no')}>No, bloccalo</button>
    <button type="button" className="pk-no ing-poi" onClick={() => setVisti((v) => [...v, i.id])}>Decido dopo</button>
  </div></div>;
}
