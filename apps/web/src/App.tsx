import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CONSENSI_ACCOUNT, VERSIONI_DOCUMENTI, type Io, type Persona, type Spazio } from '@quadro/shared';
import { api, messaggio } from './api';
import { Accesso } from './Accesso';
import { Consensi } from './Consensi';
import { Famiglia } from './Famiglia';
import { Persone } from './Persone';
import { Quadro } from './clinica/Quadro';

type Vista = 'persone' | 'famiglia' | 'account';
type Fase =
  | { tipo: 'carico' }
  | { tipo: 'fuori' }
  | { tipo: 'consensi'; io: Io; mancanti: (typeof CONSENSI_ACCOUNT)[number][] }
  | { tipo: 'dentro'; io: Io };

/* Un link d'invito ha la forma /invito#<token>: il token resta nel browser. */
function tokenInvito(): string | null {
  return location.pathname === '/invito' && location.hash.length > 20 ? location.hash.slice(1) : null;
}

export function App() {
  const [fase, setFase] = useState<Fase>({ tipo: 'carico' });
  const [invito, setInvito] = useState<string | null>(tokenInvito);
  const [avviso, setAvviso] = useState<string>();

  const dopoAccesso = useCallback(async (io: Io) => {
    const validi = await api.consensi();
    const mancanti = CONSENSI_ACCOUNT.filter(
      (t) => !validi.some((c) => c.tipo === t && c.versione_documento === VERSIONI_DOCUMENTI[t] && !c.spazio_id && !c.persona_id),
    );
    setFase(mancanti.length ? { tipo: 'consensi', io, mancanti } : { tipo: 'dentro', io });
  }, []);

  useEffect(() => {
    api.io().then(dopoAccesso).catch(() => setFase({ tipo: 'fuori' }));
  }, [dopoAccesso]);

  /* Appena dentro, se si arrivava da un link d'invito, lo si accetta. */
  useEffect(() => {
    if (fase.tipo !== 'dentro' || !invito) return;
    const t = invito;
    setInvito(null);
    history.replaceState(null, '', '/');
    api.accettaInvito(t)
      .then(() => setAvviso('Invito accettato: ora fai parte dello spazio.'))
      .catch((x) => setAvviso(messaggio(x)));
  }, [fase, invito]);

  const email = fase.tipo === 'dentro' || fase.tipo === 'consensi' ? fase.io.email : null;

  if (fase.tipo === 'dentro') {
    return <Dentro io={fase.io} avviso={avviso} onEsci={async () => { await api.esci().catch(() => undefined); setFase({ tipo: 'fuori' }); }} />;
  }

  return (
    <div className="pagina">
      <header className="testata">
        <h1>Quadro</h1>
        <div className="statusline">
          {email ? `${email} · ` : ''}{new Date().toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: 'numeric' })}
        </div>
      </header>

      {fase.tipo === 'carico' && <p className="nota">Un momento…</p>}
      {fase.tipo === 'fuori' && (
        <>
          {invito && <p className="nota">Ti hanno invitato in uno spazio. Entra con l'indirizzo a cui è arrivato l'invito.</p>}
          <Accesso onEntrato={(io) => void dopoAccesso(io)} />
        </>
      )}
      {fase.tipo === 'consensi' && <Consensi mancanti={fase.mancanti} onFatto={() => setFase({ tipo: 'dentro', io: fase.io })} />}
    </div>
  );
}

function Dentro({ io, avviso, onEsci }: { io: Io; avviso?: string | undefined; onEsci: () => void }) {
  const [spazi, setSpazi] = useState<Spazio[] | null>(null);
  const [scelto, setScelto] = useState<string | null>(null);
  const [vista, setVista] = useState<Vista>('persone');
  const [errore, setErrore] = useState<string>();
  const [impostazioni, setImpostazioni] = useState(false);
  const [persone, setPersone] = useState<Persona[] | null>(null);
  const [personaId, setPersonaId] = useState<string | null>(null);
  const [giro, setGiro] = useState(0);

  const ricarica = useCallback(async () => {
    try {
      const s = await api.spazi();
      setSpazi(s);
      setScelto((attuale) => (attuale && s.some((x) => x.id === attuale) ? attuale : s[0]?.id ?? null));
    } catch (x) {
      setErrore(messaggio(x));
    }
  }, []);
  useEffect(() => { void ricarica(); }, [ricarica, avviso]);

  async function crea(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    try {
      const s = await api.creaSpazio(String(new FormData(ev.currentTarget).get('nome') ?? ''));
      setScelto(s.id);
      await ricarica();
    } catch (x) {
      setErrore(messaggio(x));
    }
  }

  const spazio = spazi?.find((s) => s.id === scelto) ?? null;

  useEffect(() => {
    if (!spazio) { setPersone(null); return; }
    api.persone(spazio.id).then((p) => {
      setPersone(p);
      setPersonaId((attuale) => (attuale && p.some((x) => x.id === attuale) ? attuale : p[0]?.id ?? null));
    }).catch((x) => setErrore(messaggio(x)));
  }, [spazio, impostazioni, giro]);

  const persona = persone?.find((p) => p.id === personaId) ?? null;
  if (spazio && persone && persona && !impostazioni) {
    return <Quadro key={persona.id} spazio={spazio} persona={persona} persone={persone} scegliPersona={setPersonaId} impostazioni={() => setImpostazioni(true)} />;
  }

  return (
    <div className="pagina">
      <header className="testata">
        <h1>Quadro</h1>
        <div className="statusline">{io.email}</div>
      </header>
      {persona && <button className="secondario" onClick={() => setImpostazioni(false)} style={{ marginBottom: 12 }}>← Torna al quadro di {persona.nome}</button>}
      {avviso && <p className="conferma" role="status">{avviso}</p>}
      {spazi && spazi.length > 1 && (
        <label className="campo">
          Spazio
          <select value={scelto ?? ''} onChange={(e) => setScelto(e.target.value)}
            style={{ display: 'block', width: '100%', marginTop: 6, padding: 12, minHeight: 44, font: '16px var(--sans)', background: 'var(--campo)', color: 'var(--testo)', border: '1px solid var(--linea)', borderRadius: 6 }}>
            {spazi.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
          </select>
        </label>
      )}

      <nav className="viste" aria-label="Viste">
        {([['persone', 'Persone'], ['famiglia', 'Famiglia'], ['account', 'Account']] as const).map(([v, nome]) => (
          <button key={v} aria-current={vista === v ? 'page' : undefined} onClick={() => setVista(v)}>{nome}</button>
        ))}
      </nav>

      {spazi === null && !errore && <p className="nota">Carico…</p>}

      {spazi?.length === 0 && vista !== 'account' && (
        <form onSubmit={crea} className="apparizione">
          <h2>Crea il tuo spazio</h2>
          <p className="nota">
            Uno spazio raccoglie le persone che segui e chi ti aiuta: per esempio «Famiglia» o «Papà».
            Potrai invitare altri familiari, ognuno con il suo ruolo.
          </p>
          <label className="campo">Nome dello spazio<input name="nome" required maxLength={80} /></label>
          <button className="primario">Crea lo spazio</button>
        </form>
      )}

      {spazio && vista === 'persone' && <Persone key={spazio.id} spazio={spazio} onAggiunta={(id) => { setPersonaId(id); setGiro((n) => n + 1); setImpostazioni(false); }} onEliminata={() => { setPersonaId(null); setGiro((n) => n + 1); }} />}
      {spazio && vista === 'famiglia' && <Famiglia key={spazio.id} spazio={spazio} io={io} onUscito={() => { setScelto(null); void ricarica(); }} />}
      {vista === 'account' && (
        <section className="apparizione">
          <h2>Il tuo account</h2>
          <ul className="righe">
            <li className="riga"><div className="etichetta">Email</div><div>{io.email}</div></li>
            <li className="riga"><div className="etichetta">Spazi</div><div>{spazi?.map((s) => `${s.nome} (${s.ruolo})`).join(', ') || 'nessuno'}</div></li>
          </ul>
          <button className="secondario" onClick={onEsci}>Esci</button>
        </section>
      )}
      {errore && <p role="alert" className="errore">{errore}</p>}
    </div>
  );
}
