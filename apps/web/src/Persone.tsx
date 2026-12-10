import { useEffect, useState, type FormEvent } from 'react';
import { BASI_GIURIDICHE, VERSIONI_DOCUMENTI, type BaseGiuridica, type Persona, type Spazio } from '@quadro/shared';
import { z } from 'zod';
import { api, chiama, messaggio } from './api';
import { DICHIARAZIONI } from './documenti';

const ETICHETTA_BASE: Record<BaseGiuridica, string> = {
  se_stesso: 'sé stesso',
  consenso_interessato: 'con consenso',
  rappresentante_legale: 'rappresentanza legale',
};

/** Le persone seguite nello spazio, e il modulo per aggiungerne una. */
export function Persone({ spazio, onAggiunta, onEliminata }: { spazio: Spazio; onAggiunta?: (id: string) => void; onEliminata?: (id: string) => void }) {
  const [persone, setPersone] = useState<Persona[] | null>(null);
  const [errore, setErrore] = useState<string>();
  const [base, setBase] = useState<BaseGiuridica | null>(null);
  const [aperto, setAperto] = useState(false);
  const [invio, setInvio] = useState(false);
  const puoScrivere = spazio.ruolo !== 'lettore';

  useEffect(() => {
    api.persone(spazio.id).then(setPersone).catch((x) => setErrore(messaggio(x)));
  }, [spazio.id]);

  async function aggiungi(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (!base) return;
    const f = new FormData(ev.currentTarget);
    const tipo = base === 'rappresentante_legale' ? 'rappresentanza' : 'dati_salute';
    setInvio(true);
    setErrore(undefined);
    try {
      const nuova = await api.creaPersona(spazio.id, {
        nome: String(f.get('nome') ?? ''),
        cognome: String(f.get('cognome') ?? ''),
        nato: String(f.get('nato') ?? '') || null,
        base_giuridica: base,
        versione_documento: VERSIONI_DOCUMENTI[tipo],
        estremi: String(f.get('estremi') ?? ''),
      });
      setPersone((p) => [...(p ?? []), nuova]);
      onAggiunta?.(nuova.id);
      setAperto(false);
      setBase(null);
    } catch (x) {
      setErrore(messaggio(x));
    } finally {
      setInvio(false);
    }
  }

  async function elimina(p: Persona) {
    const scritto = window.prompt(`Eliminare ${p.nome} ${p.cognome}? Spariscono per sempre visite, valori, medicine, agenda e documenti.\n\nPer confermare scrivi il nome: ${p.nome}`);
    if (scritto === null) return;
    try {
      await chiama(z.unknown(), `/api/persone/${p.id}?conferma=${encodeURIComponent(scritto)}`, { method: 'DELETE' });
      setPersone((l) => (l ?? []).filter((x) => x.id !== p.id));
      onEliminata?.(p.id);
    } catch (x) { setErrore(messaggio(x)); }
  }

  return (
    <section className="apparizione">
      <h2>Persone seguite</h2>
      {persone === null && !errore && <p className="nota">Carico…</p>}
      {persone?.length === 0 && (
        <p className="nota">Nessuna persona ancora. Aggiungi la persona di cui vuoi tenere in ordine la storia clinica.</p>
      )}
      {persone && persone.length > 0 && (
        <ul className="righe">
          {persone.map((p) => (
            <li key={p.id} className="riga">
              <div className="titolo">{p.nome} {p.cognome}</div>
              <div className="sotto">
                {p.nato ? `nata/o il ${p.nato.split('-').reverse().join('/')}` : 'data di nascita non indicata'}
                {p.base_giuridica && <span className="etichetta" style={{ marginLeft: 10 }}>{ETICHETTA_BASE[p.base_giuridica]}</span>}
              </div>
              {spazio.ruolo === 'titolare' && (
                <button className="secondario" style={{ marginTop: 8, color: 'var(--errore, #B24A30)' }} onClick={() => void elimina(p)}>Elimina {p.nome} e tutti i suoi dati</button>
              )}
            </li>
          ))}
        </ul>
      )}

      {puoScrivere && !aperto && (
        <button className="secondario" onClick={() => setAperto(true)}>+ Aggiungi una persona</button>
      )}

      {aperto && (
        <form onSubmit={aggiungi} className="apparizione">
          <h2>Nuova persona</h2>
          <label className="campo">Nome<input name="nome" required maxLength={80} autoComplete="off" /></label>
          <label className="campo">Cognome<input name="cognome" maxLength={80} autoComplete="off" /></label>
          <label className="campo">Data di nascita<input name="nato" type="date" /></label>

          <p className="etichetta" style={{ marginTop: 22 }}>Chi è per te</p>
          <div role="radiogroup">
            {BASI_GIURIDICHE.map((b) => (
              <label key={b} className="scelta">
                <input type="radio" name="base" value={b} required checked={base === b} onChange={() => setBase(b)} />
                <span>{DICHIARAZIONI[b].titolo}<span className="sotto">{DICHIARAZIONI[b].sotto}</span></span>
              </label>
            ))}
          </div>

          {base === 'rappresentante_legale' && (
            <label className="campo">
              Estremi della nomina
              <input name="estremi" required minLength={5} maxLength={500} placeholder="Es. decreto del giudice tutelare, tribunale, numero e data" />
            </label>
          )}
          {base && (
            <label className="scelta" style={{ marginTop: 16 }}>
              <input type="checkbox" required />
              <span>{DICHIARAZIONI[base].dichiarazione}</span>
            </label>
          )}

          <button className="primario" disabled={invio || !base}>{invio ? 'Salvo…' : 'Aggiungi'}</button>
          <button type="button" className="testuale" onClick={() => { setAperto(false); setBase(null); }}>Annulla</button>
        </form>
      )}
      {errore && <p role="alert" className="errore">{errore}</p>}
    </section>
  );
}
