/*
 * «Conferma che sei tu» (0062): il codice è giusto, ma l'account ha una passkey e questo dispositivo è nuovo.
 * Dal telefono si prova con Face ID qui; dal computer, o se qui non va, si conferma dal telefono che si usa già:
 * questa pagina chiede ogni pochi secondi com'è andata. Chi non ha più quel telefono usa il codice di riserva (0063);
 * chi ha perso anche quello aspetta 3 giorni.
 * Mai un quadratino da inquadrare: da un telefono non si può inquadrare il telefono stesso.
 */
import { useEffect, useRef, useState } from 'react';
import type { Io } from '@quadro/shared';
import { ErroreRichiesta, api, messaggio } from '../api';
import * as passkey from './passkey';
import { MostraCodice } from './Riserva';

const OGNI = 3000;
const telefono = () => /iPhone|iPad|Android/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const giornoEOra = (t: string) => { const d = new Date(t); return `${d.toLocaleDateString('it-IT', { weekday: 'long' })} alle ${d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`; };
const giorno = (t: string) => { const s = new Date(t).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }); return s[0]!.toUpperCase() + s.slice(1); };

export function Attesa({ gettone, dal, onEntrato, ricomincia }: { gettone: string; dal: string | null; onEntrato: (io: Io) => void; ricomincia: () => void }) {
  const [vista, setVista] = useState<'qui' | 'altro' | 'riserva' | 'nuovo' | 'perso' | 'bloccato' | 'scaduto'>(dal ? 'perso' : telefono() && passkey.supportata() ? 'qui' : 'altro');
  const [quando, setQuando] = useState(dal);
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);
  const [codice, setCodice] = useState('');
  const [dentro, setDentro] = useState<{ io: Io; codice: string } | null>(null);
  const entrato = useRef(onEntrato); entrato.current = onEntrato;
  const finito = vista === 'bloccato' || vista === 'scaduto' || vista === 'nuovo';
  useEffect(() => {
    if (finito) return;
    let vivo = true, t: ReturnType<typeof setTimeout>;
    const guarda = async () => {
      try {
        const s = await api.statoIngresso(gettone);
        if (!vivo) return;
        if (s.stato === 'entrato') { entrato.current(s.io); return; }
        if (s.stato !== 'attesa') { setVista(s.stato); return; }
      } catch { /* senza rete si riprova al giro dopo */ }
      if (vivo) t = setTimeout(() => void guarda(), OGNI);
    };
    t = setTimeout(() => void guarda(), OGNI);
    return () => { vivo = false; clearTimeout(t); };
  }, [gettone, finito]);

  const sblocco = passkey.nomeSblocco();
  async function conSblocco() {
    setInvio(true); setErrore(undefined);
    try { onEntrato(await passkey.entra()); }
    catch (x) { setErrore(x instanceof ErroreRichiesta ? x.message : `Qui ${sblocco} non ha funzionato: conferma dal telefono che usi già.`); setInvio(false); }
  }
  async function aspetta() {
    setInvio(true); setErrore(undefined);
    try { const s = await api.aspettaIngresso(gettone); if (s.stato === 'attesa' && s.entra_dal) { setQuando(s.entra_dal); setVista('perso'); } }
    catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
  }
  async function conRiserva() {
    setInvio(true); setErrore(undefined);
    try { setDentro(await api.usaRiserva(gettone, codice)); setVista('nuovo'); }
    catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
  }
  const err = errore && <p role="alert" className="acc-err">{errore}</p>;
  const link = (t: string, f: () => void) => <p className="acc-att-altro"><button type="button" className="acc-link" disabled={invio} onClick={f}>{t}</button></p>;

  if (vista === 'nuovo' && dentro) return <MostraCodice dopo codice={dentro.codice} fatto={() => onEntrato(dentro.io)} />;
  if (vista === 'riserva') return <form onSubmit={(e) => { e.preventDefault(); void conRiserva(); }}>
    <h2 className="tit">Il codice di riserva</h2>
    <p className="acc-sub">È quello che hai salvato quando hai attivato {sblocco}: quattro gruppi di quattro segni.</p>
    <label className="acc-lab" htmlFor="acc-riserva">Codice di riserva</label>
    <input id="acc-riserva" className="acc-campo ris-campo" value={codice} onChange={(e) => setCodice(e.target.value.toUpperCase())} autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
      placeholder="XXXX-XXXX-XXXX-XXXX" maxLength={24} autoFocus required aria-invalid={errore ? true : undefined} />
    {err}
    <button className="acc-cta" disabled={invio || codice.replace(/[^A-Z0-9]/g, '').length < 16}>{invio ? 'Controllo…' : 'Entra'}</button>
    {link('Non ho neanche questo', () => { setErrore(undefined); if (quando) setVista('perso'); else void aspetta(); })}
  </form>;
  if (vista === 'bloccato') return <section>
    <h2 className="tit">Questo ingresso è stato bloccato</h2>
    <p className="acc-sub">Lo ha fermato chi è già dentro questo account. Se sei stato tu per sbaglio, ricomincia.</p>
    <button type="button" className="acc-cta" onClick={ricomincia}>Ricomincia</button>
  </section>;
  if (vista === 'scaduto') return <section>
    <h2 className="tit">È passato troppo tempo</h2>
    <p className="acc-sub">Per sicurezza la conferma vale 15 minuti. Chiedi un codice nuovo.</p>
    <button type="button" className="acc-cta" onClick={ricomincia}>Ricomincia</button>
  </section>;
  if (vista === 'perso' && quando) return <section>
    <h2 className="tit">Entri {giornoEOra(quando)}</h2>
    <p className="acc-sub">Aspettiamo 3 giorni così, se qualcuno si finge te, fai in tempo ad accorgertene.</p>
    <ol className="acc-att">
      <li><b>Adesso</b><span>Abbiamo avvisato la tua email e i dispositivi dove sei dentro</span></li>
      <li><b>Ogni giorno</b><span>Un promemoria, con come bloccare</span></li>
      <li><b>{giorno(quando)}</b><span>Torna qui, entra con un codice nuovo e riattiva {sblocco}</span></li>
    </ol>
    <button type="button" className="acc-cta2" onClick={() => setVista(telefono() && passkey.supportata() ? 'qui' : 'altro')}>Ho ritrovato il telefono</button>
    {link('Ho ritrovato il codice di riserva', () => { setErrore(undefined); setVista('riserva'); })}
  </section>;
  if (vista === 'qui') return <section>
    <h2 className="tit">Conferma che sei tu</h2>
    <p className="acc-sub">È la prima volta che entri da questo telefono. Il codice è giusto: manca solo {sblocco}.</p>
    <button type="button" className="acc-cta" disabled={invio} onClick={() => void conSblocco()}>{invio ? 'Aspetto lo sblocco…' : `Conferma con ${sblocco}`}</button>
    {err}
    {link(`Qui ${sblocco} non funziona`, () => { setErrore(undefined); setVista('altro'); })}
  </section>;
  return <section>
    <h2 className="tit">Conferma che sei tu</h2>
    <p className="acc-sub">È la prima volta che entri da {telefono() ? 'questo telefono' : 'questo computer'}. Confermalo da dove sei già dentro.</p>
    <ol className="acc-att">
      <li><span><b>1.</b> Apri Quadro sul telefono che usi già</span></li>
      <li><span><b>2.</b> Tocca «Sì, sono io»</span></li>
    </ol>
    <p className="acc-nota" role="status">Questa pagina va avanti da sola.</p>
    {err}
    {link('Non ho più quel telefono', () => { setErrore(undefined); setVista('riserva'); })}
  </section>;
}
