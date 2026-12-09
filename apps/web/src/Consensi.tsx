import { useState, type FormEvent } from 'react';
import { CONSENSI_ACCOUNT, VERSIONI_DOCUMENTI } from '@quadro/shared';
import { api, messaggio } from './api';
import { DOCUMENTI } from './documenti';

/** Primo accesso: termini e informativa, da leggere (riga che si apre) e accettare. */
export function Consensi({ mancanti, onFatto }: { mancanti: readonly (typeof CONSENSI_ACCOUNT)[number][]; onFatto: () => void }) {
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);

  async function accetta(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setInvio(true);
    try {
      for (const t of mancanti) await api.accetta(t, VERSIONI_DOCUMENTI[t]);
      onFatto();
    } catch (x) {
      setErrore(messaggio(x));
    } finally {
      setInvio(false);
    }
  }

  return (
    <form onSubmit={accetta} className="apparizione">
      <h2>Prima di cominciare</h2>
      <p className="bozza">Testi provvisori, in attesa della versione definitiva scritta con un legale.</p>
      <ul className="righe">
        {mancanti.map((t) => (
          <li key={t} style={{ listStyle: 'none' }}>
            <details className="riga">
              <summary>
                <span className="titolo">{DOCUMENTI[t].titolo}</span>
                <span className="etichetta" style={{ marginLeft: 8 }}>{VERSIONI_DOCUMENTI[t]}</span>
              </summary>
              {DOCUMENTI[t].testo.map((p) => <p key={p} className="nota">{p}</p>)}
            </details>
          </li>
        ))}
      </ul>
      <label className="scelta" style={{ marginTop: 16 }}>
        <input type="checkbox" required />
        <span>Ho letto e accetto {mancanti.map((t) => DOCUMENTI[t].titolo.toLowerCase()).join(' e ')}.</span>
      </label>
      <button className="primario" disabled={invio}>{invio ? 'Salvo…' : 'Accetto e continuo'}</button>
      {errore && <p role="alert" className="errore">{errore}</p>}
    </form>
  );
}
