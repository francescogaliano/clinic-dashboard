import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Invito, InvitoCreato, Io, Membro, Ruolo, Spazio } from '@quadro/shared';
import { api, messaggio } from './api';

const RUOLI: Record<Ruolo, { nome: string; cosa: string }> = {
  titolare: { nome: 'Titolare', cosa: 'Gestisce lo spazio, i membri e i consensi.' },
  caregiver: { nome: 'Caregiver', cosa: 'Legge e aggiunge informazioni.' },
  lettore: { nome: 'Lettore', cosa: 'Può solo leggere. Adatto a un medico o a un familiare.' },
};

/** Chi fa parte dello spazio, inviti aperti, nuovo invito. */
export function Famiglia({ spazio, io, onUscito }: { spazio: Spazio; io: Io; onUscito: () => void }) {
  const [membri, setMembri] = useState<Membro[]>([]);
  const [inviti, setInviti] = useState<Invito[]>([]);
  const [creato, setCreato] = useState<InvitoCreato | null>(null);
  const [ruolo, setRuolo] = useState<'caregiver' | 'lettore'>('caregiver');
  const [errore, setErrore] = useState<string>();
  const [copiato, setCopiato] = useState(false);
  const titolare = spazio.ruolo === 'titolare';

  const ricarica = useCallback(async () => {
    try {
      setMembri(await api.membri(spazio.id));
      if (titolare) setInviti(await api.inviti(spazio.id));
    } catch (x) {
      setErrore(messaggio(x));
    }
  }, [spazio.id, titolare]);
  useEffect(() => { void ricarica(); }, [ricarica]);

  async function invita(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = ev.currentTarget;
    setErrore(undefined);
    setCopiato(false);
    try {
      setCreato(await api.invita(spazio.id, { email: String(new FormData(form).get('email') ?? ''), ruolo }));
      form.reset();
      await ricarica();
    } catch (x) {
      setErrore(messaggio(x));
    }
  }

  async function togli(m: Membro) {
    const io_stesso = m.utente_id === io.id;
    if (!confirm(io_stesso ? 'Vuoi uscire da questo spazio?' : `Togliere ${m.email} dallo spazio?`)) return;
    try {
      await api.togliMembro(spazio.id, m.utente_id);
      if (io_stesso) onUscito();
      else await ricarica();
    } catch (x) {
      setErrore(messaggio(x));
    }
  }

  return (
    <section className="apparizione">
      <h2>Chi fa parte di «{spazio.nome}»</h2>
      <ul className="righe">
        {membri.map((m) => (
          <li key={m.utente_id} className={`riga ruolo-${m.ruolo}`}>
            <div className="riga-azione">
              <div>
                <div className="titolo">{m.email}{m.utente_id === io.id && ' (tu)'}</div>
                <div className="sotto"><span className="etichetta">{RUOLI[m.ruolo].nome}</span> · {RUOLI[m.ruolo].cosa}</div>
              </div>
              {/* il titolare non esce da solo: lo spazio resterebbe senza titolare */}
              {((titolare && m.utente_id !== io.id) || (!titolare && m.utente_id === io.id)) && (
                <button className="testuale pericolo" onClick={() => togli(m)}>{m.utente_id === io.id ? 'Esci' : 'Togli'}</button>
              )}
            </div>
          </li>
        ))}
      </ul>

      {titolare && inviti.length > 0 && (
        <>
          <h2>Inviti in attesa</h2>
          <ul className="righe">
            {inviti.map((i) => (
              <li key={i.id} className={`riga ruolo-${i.ruolo}`}>
                <div className="riga-azione">
                  <div>
                    <div className="titolo">{i.email}</div>
                    <div className="sotto"><span className="etichetta">{RUOLI[i.ruolo].nome}</span> · scade il {new Date(i.scade).toLocaleDateString('it-IT')}</div>
                  </div>
                  <button className="testuale pericolo" onClick={async () => { await api.revocaInvito(spazio.id, i.id).catch(() => undefined); await ricarica(); }}>Annulla</button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {titolare && (
        <form onSubmit={invita}>
          <h2>Invita qualcuno</h2>
          <p className="nota">Riceverà un link valido 7 giorni. Potrà entrare solo con l'indirizzo che scrivi qui.</p>
          <label className="campo">Email<input name="email" type="email" required autoComplete="off" /></label>
          <div role="radiogroup" style={{ marginTop: 14 }}>
            {(['caregiver', 'lettore'] as const).map((r) => (
              <label key={r} className="scelta">
                <input type="radio" name="ruolo" checked={ruolo === r} onChange={() => setRuolo(r)} />
                <span>{RUOLI[r].nome}<span className="sotto">{RUOLI[r].cosa}</span></span>
              </label>
            ))}
          </div>
          <button className="primario">Invia l'invito</button>
        </form>
      )}

      {creato && (
        <div className="apparizione" style={{ marginTop: 16 }}>
          <p className="conferma">Invito creato. Se l'email non arriva, puoi mandare tu questo link:</p>
          <p className="mono">{creato.link}</p>
          <button className="secondario" onClick={async () => { await navigator.clipboard.writeText(creato.link).catch(() => undefined); setCopiato(true); }}>
            {copiato ? 'Copiato' : 'Copia il link'}
          </button>
        </div>
      )}
      {errore && <p role="alert" className="errore">{errore}</p>}
    </section>
  );
}
