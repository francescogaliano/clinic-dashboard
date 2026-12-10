/*
 * «Di chi ti occupi?»: la persona da seguire, riconosciuta dal codice fiscale.
 * Dal codice vengono data di nascita e sesso (non si riscrivono); senza codice
 * italiano servono cognome e data di nascita. Lo stesso modulo serve al primo
 * accesso e nel foglio «Chi segui».
 */
import { useState, type FormEvent } from 'react';
import { VERSIONI_DOCUMENTI, cfTornaConNome, leggiCodiceFiscale, type BaseGiuridica, type Persona } from '@quadro/shared';
import { z } from 'zod';
import { chiama, messaggio, post } from '../api';
import { DICHIARAZIONI } from '../documenti';
import './accesso.css';

type Relazione = 'genitore' | 'me' | 'figlio' | 'altra';
const RELAZIONI: [Relazione, string, string][] = [
  ['genitore', '👴 Un genitore', "papa', mamma"],
  ['me', '🙂 Me stesso', 'la mia salute'],
  ['figlio', '🧒 Un figlio', 'minorenne o no'],
  ['altra', "🤝 Un'altra persona", 'nonno, partner, amico'],
];
const ESTREMI_GENITORE = 'Genitore di un minore (responsabilita\' genitoriale)';

function anni(nato: string): number {
  const [a, m, g] = nato.split('-').map(Number) as [number, number, number];
  const o = new Date();
  return o.getFullYear() - a - (o.getMonth() + 1 < m || (o.getMonth() + 1 === m && o.getDate() < g) ? 1 : 0);
}
const dataIt = (d: string) => d.split('-').reverse().join('/');

export function ModuloPersona({ dopo, etichetta }: { dopo: (p: Persona) => Promise<void>; etichetta?: (nome: string) => string }) {
  const [rel, setRel] = useState<Relazione | null>(null);
  const [nome, setNome] = useState('');
  const [cognome, setCognome] = useState('');
  const [cf, setCf] = useState('');
  const [senzaCf, setSenzaCf] = useState(false);
  const [nato, setNato] = useState('');
  const [rappresento, setRappresento] = useState(false);
  const [estremi, setEstremi] = useState('');
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);

  const letto = !senzaCf && cf.replace(/\s/g, '').length >= 16 ? leggiCodiceFiscale(cf) : null;
  const cfSbagliato = !senzaCf && cf.replace(/\s/g, '').length >= 16 && !letto;
  const nonTorna = letto && nome.trim() && cognome.trim() && !cfTornaConNome(letto.cf, nome, cognome);
  const nascita = letto?.nato ?? (senzaCf ? nato : '');
  const minore = rel === 'figlio' && nascita !== '' && anni(nascita) < 18;
  const base: BaseGiuridica = rel === 'me' ? 'se_stesso' : minore || rappresento ? 'rappresentante_legale' : 'consenso_interessato';
  const pronto = rel !== null && nome.trim() && (senzaCf ? cognome.trim() && nato : letto) && (base !== 'rappresentante_legale' || minore || estremi.trim().length >= 5);

  async function salva(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (!pronto) return;
    const tipo = base === 'rappresentante_legale' ? 'rappresentanza' : 'dati_salute';
    setInvio(true); setErrore(undefined);
    try {
      const p = await chiama(z.object({ id: z.string(), spazio_id: z.string(), nome: z.string(), cognome: z.string(), nato: z.string().nullable(), base_giuridica: z.any() }),
        '/api/persone', post({
          nome: nome.trim(), cognome: cognome.trim(), base_giuridica: base, versione_documento: VERSIONI_DOCUMENTI[tipo],
          estremi: minore ? ESTREMI_GENITORE : base === 'rappresentante_legale' ? estremi.trim() : '',
          ...(senzaCf ? { senza_cf: true, nato } : { codice_fiscale: letto!.cf }),
        }));
      await dopo(p as Persona);
    } catch (x) { setErrore(messaggio(x)); setInvio(false); }
  }

  return (
    <form onSubmit={salva} className="acc-modulo">
      <div className="acc-scelte" role="group" aria-label="Di chi ti occupi">
        {RELAZIONI.map(([k, eti, sub]) => (
          <button type="button" key={k} aria-pressed={rel === k} onClick={() => setRel(k)}>{eti}<small>{sub}</small></button>
        ))}
      </div>

      {rel && <>
        <div className="acc-griglia" style={{ marginTop: 18 }}>
          <div><label className="acc-lab" htmlFor="np-nome">Nome</label>
            <input id="np-nome" className="acc-campo" value={nome} onChange={(e) => setNome(e.target.value)} required maxLength={80} autoComplete={rel === 'me' ? 'given-name' : 'off'} /></div>
          <div><label className="acc-lab" htmlFor="np-cognome">Cognome</label>
            <input id="np-cognome" className="acc-campo" value={cognome} onChange={(e) => setCognome(e.target.value)} required={senzaCf} maxLength={80} autoComplete={rel === 'me' ? 'family-name' : 'off'} /></div>
        </div>

        {!senzaCf ? (
          <div style={{ marginTop: 14 }}>
            <label className="acc-lab" htmlFor="np-cf">Codice fiscale</label>
            <input id="np-cf" className="acc-campo" value={cf} onChange={(e) => setCf(e.target.value.toUpperCase())} maxLength={20} autoComplete="off" autoCapitalize="characters"
              spellCheck={false} style={{ fontFamily: "'IBM Plex Mono', ui-monospace, monospace", letterSpacing: '.06em' }}
              aria-invalid={cfSbagliato ? true : undefined} aria-describedby="np-cf-nota" placeholder="16 lettere e cifre" />
            <div id="np-cf-nota" aria-live="polite">
              {letto && <p className="acc-letto">✓ {letto.sesso === 'F' ? 'Nata' : 'Nato'} il {dataIt(letto.nato)}{rel === 'figlio' && minore ? ' · minorenne' : ''}</p>}
              {cfSbagliato && <p className="acc-err" style={{ marginTop: 6 }}>Questo codice non torna: controlla lettere e cifre.</p>}
              {nonTorna && <p className="acc-avviso">Nome e cognome non tornano con il codice: controllali (con nomi doppi o stranieri puo' succedere anche se e' giusto).</p>}
            </div>
            <button type="button" className="acc-link" style={{ marginTop: 8, fontSize: 13.5 }} onClick={() => setSenzaCf(true)}>Non ha un codice fiscale italiano</button>
          </div>
        ) : (
          <div style={{ marginTop: 14 }}>
            <label className="acc-lab" htmlFor="np-nato">Data di nascita</label>
            <input id="np-nato" className="acc-campo" type="date" value={nato} onChange={(e) => setNato(e.target.value)} required />
            <button type="button" className="acc-link" style={{ marginTop: 8, fontSize: 13.5 }} onClick={() => { setSenzaCf(false); setNato(''); }}>Ha il codice fiscale</button>
          </div>
        )}
        <p className="acc-nota">Serve a riconoscerla ed evitare doppioni. Se e' gia' seguita da qualcun altro su Quadro, gli faremo sapere che vuoi dare una mano, con il tuo nome e la tua email: decidera' lui se invitarti. Tu non vedrai niente finche' non ti invita.</p>

        {rel !== 'me' && !minore && (
          <div style={{ marginTop: 18 }}>
            <span className="acc-lab">Puoi occupartene perche'</span>
            <div className="acc-box" style={{ marginTop: 0, padding: '2px 14px' }} role="radiogroup">
              <label className="acc-radio"><input type="radio" name="np-base" checked={!rappresento} onChange={() => setRappresento(false)} />
                <span>Mi ha dato il suo consenso<small>{DICHIARAZIONI.consenso_interessato.sotto}</small></span></label>
              <label className="acc-radio"><input type="radio" name="np-base" checked={rappresento} onChange={() => setRappresento(true)} />
                <span>Sono il suo tutore o amministratore di sostegno<small>serve indicare gli estremi della nomina</small></span></label>
            </div>
            {rappresento && <>
              <label className="acc-lab" htmlFor="np-estremi" style={{ marginTop: 12 }}>Estremi della nomina</label>
              <input id="np-estremi" className="acc-campo" value={estremi} onChange={(e) => setEstremi(e.target.value)} minLength={5} maxLength={500} required
                placeholder="es. decreto del giudice tutelare, tribunale, numero e data" />
            </>}
          </div>
        )}

        <label className="acc-spunta"><input type="checkbox" required />
          <span>{minore ? 'Dichiaro di essere il genitore o chi ha la responsabilita\' del minore, e di agire nel suo interesse.' : DICHIARAZIONI[base].dichiarazione}</span></label>
        {errore && <p role="alert" className="acc-err">{errore}</p>}
        <button className="acc-cta" disabled={invio || !pronto}>{invio ? 'Salvo…' : (etichetta ?? ((n) => `Inizia con ${n}`))(nome.trim() || 'questa persona')}</button>
      </>}
    </form>
  );
}
