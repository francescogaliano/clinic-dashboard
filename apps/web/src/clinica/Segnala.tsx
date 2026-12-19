/*
 * «Segnala un problema» (0054, canvas AD4): arriva al service desk con la schermata e il telefono, senza dati della
 * scheda. Chiede di non scrivere dati sanitari: per farci vedere qualcosa c'è l'assistenza su richiesta.
 */
import { useState } from 'react';
import { z } from 'zod';
import { chiama, messaggio, post } from '../api';
import type { Props } from './Modulo';
import { Lista, Testata } from './PezziVisita';

const TIPI = [
  { k: 'problema', t: 'Qualcosa non funziona', s: 'un errore, un pulsante che non va, una pagina bianca', ico: '🐞' },
  { k: 'domanda', t: 'Non so come si fa', s: 'ti rispondiamo per email', ico: '❓' },
  { k: 'idea', t: 'Un’idea o una cosa che manca', s: 'ci aiuta a decidere cosa fare dopo', ico: '💡' },
  { k: 'diritti', t: 'Una richiesta sui miei dati', s: 'copia, correzione, cancellazione: rispondiamo entro 30 giorni', ico: '⚖️' },
];
const dispositivo = () => { const u = navigator.userAgent; return /iPhone|iPad/.test(u) ? 'iPhone/iPad' : /Android/.test(u) ? 'Android' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : 'altro'; };

export function Segnala({ chiudi, richiesta }: Props) {
  const [tipo, setTipo] = useState('');
  const [testo, setTesto] = useState('');
  const [invio, setInvio] = useState(false);
  const [fatto, setFatto] = useState(false);
  const [errore, setErrore] = useState('');
  const dove = (richiesta.cosa.split(':')[1] ?? location.hash.split('/').slice(0, 2).join('/')).slice(0, 80);
  const manda = async () => {
    setInvio(true); setErrore('');
    try { await chiama(z.object({ id: z.string() }), '/api/segnalazioni', post({ tipo, testo, dove, dispositivo: dispositivo() })); setFatto(true); }
    catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
  };
  return <div className="pv">
    <Testata ico="🛟" tit="Segnala un problema" sub="arriva a chi gestisce Quadro" chiudi={chiudi} cima={tipo} />
    <div className="mbody pv-corpo">
      {fatto ? <>
        <p className="sg-nota" style={{ fontSize: 16, color: 'var(--ink)' }}>✓ Ricevuto. Ti rispondiamo per email{tipo === 'diritti' ? ' entro 30 giorni' : ''}.</p>
        <button type="button" className="pv-avanti" onClick={chiudi}>Chiudi</button>
      </> : <>
        <Lista nome="Che cosa" val={tipo} scegli={setTipo} opz={TIPI} />
        {tipo && <>
          <label className="sg-eti" htmlFor="sg-testo">Raccontacelo</label>
          <textarea id="sg-testo" className="pv-area" rows={5} maxLength={2000} value={testo} onChange={(e) => setTesto(e.target.value)}
            placeholder="Cosa stavi facendo, cosa è successo" style={{ width: '100%', boxSizing: 'border-box' }} />
          <p className="sg-nota">Non scrivere dati sanitari (nomi di malattie, medicine, valori). Se serve che guardiamo una scheda, te lo chiediamo noi e lo apri solo tu, per il tempo che scegli. Insieme al testo arrivano la schermata ({dove || 'Oggi'}) e il tipo di telefono.</p>
          {errore && <p className="im-err" role="alert">{errore}</p>}
          <button type="button" className="pv-avanti" disabled={invio || testo.trim().length < 3} onClick={() => void manda()}>{invio ? 'Mando…' : 'Manda'}</button>
        </>}
      </>}
    </div>
  </div>;
}
