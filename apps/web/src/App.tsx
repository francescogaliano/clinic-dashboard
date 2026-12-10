import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CONSENSI_ACCOUNT, PersonaSeguita, VERSIONI_DOCUMENTI, type Io } from '@quadro/shared';
import { api, chiama, messaggio } from './api';
import { Accesso } from './Accesso';
import { Consensi } from './Consensi';
import { Quadro } from './clinica/Quadro';
import { NuovaPersona } from './clinica/Chi';

const ULTIMA = 'quadro-persona-aperta';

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
      .then(() => setAvviso('Invito accettato: ora segui anche questa persona.'))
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
  const [seguite, setSeguite] = useState<PersonaSeguita[] | null>(null);
  const [personaId, setPersonaId] = useState<string | null>(() => { try { return localStorage.getItem(ULTIMA); } catch { return null; } });
  const [errore, setErrore] = useState<string>();

  const ricarica = useCallback(async () => {
    try { setSeguite(PersonaSeguita.array().parse(await chiama(PersonaSeguita.array(), '/api/persone'))); } catch (x) { setErrore(messaggio(x)); }
  }, []);
  useEffect(() => { void ricarica(); }, [ricarica, avviso]);
  const scegli = (id: string) => { setPersonaId(id); try { localStorage.setItem(ULTIMA, id); } catch { /* resta solo in memoria */ } };

  const persona = seguite?.find((p) => p.id === personaId) ?? seguite?.[0] ?? null;
  if (seguite && persona) {
    return <>
      {avviso && <p className="conferma" role="status" style={{ margin: '8px 16px' }}>{avviso}</p>}
      <Quadro key={persona.id} io={io} seguite={seguite} persona={persona} scegliPersona={scegli} ricaricaSeguite={ricarica} esci={onEsci} />
    </>;
  }

  return (
    <div className="pagina">
      <header className="testata">
        <h1>Quadro</h1>
        <div className="statusline">{io.email}</div>
      </header>
      {avviso && <p className="conferma" role="status">{avviso}</p>}
      {seguite === null && !errore && <p className="nota">Carico…</p>}
      {seguite?.length === 0 && (
        <section className="apparizione">
          <h2>Chi vuoi seguire?</h2>
          <p className="nota">Aggiungi la persona di cui vuoi tenere in ordine la storia clinica: tu stesso, un genitore, un figlio.
            Dopo potrai invitare chi ti aiuta. Se qualcuno ti ha mandato un invito, apri il suo link.</p>
          <NuovaPersona dopo={async (p) => { await ricarica(); scegli(p.id); }} />
          <button className="testuale" onClick={onEsci} style={{ marginTop: 18 }}>Esci</button>
        </section>
      )}
      {errore && <p role="alert" className="errore">{errore}</p>}
    </div>
  );
}
