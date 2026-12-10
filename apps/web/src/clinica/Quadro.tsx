/*
 * Il quadro di una persona: testata, ricerca, sezioni. Ricalca la vecchia app
 * (legacy/, funzione render) con i dati presi dall'API.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Persona, Spazio } from '@quadro/shared';
import { api, messaggio } from '../api';
import { anni, mappaAree } from './comuni';
import { azioni, caricaTutto, type Dati } from './dati';
import { caricaDemo, demoDisponibile } from './demo';
import { Panoramica } from './Panoramica';
import { Storia } from './Storia';
import { Esami } from './Esami';
import { Valori } from './Valori';
import { Cure } from './Cure';
import { Agenda } from './Agenda';
import { Documenti } from './Documenti';
import { Ricerca } from './Ricerca';
import { Modulo, type Richiesta } from './Modulo';

const SEZIONI = [['oggi', '🏠 Panoramica'], ['storia', '📋 Storia'], ['esami', '🩻 Esami e visite'], ['valori', '📊 Valori'], ['cure', '💊 Cure'], ['agenda', '📅 Agenda'], ['documenti', '📄 Documenti']] as const;
export type Sezione = (typeof SEZIONI)[number][0];

type Props = { utente: string; spazio: Spazio; persona: Persona; persone: Persona[]; scegliPersona: (id: string) => void; impostazioni: () => void };

export function Quadro({ utente, spazio, persona, persone, scegliPersona, impostazioni }: Props) {
  const [cercaAperta, setCercaAperta] = useState(false);
  const [d, setD] = useState<Dati | null>(null);
  const [errore, setErrore] = useState<string>();
  const [tab, setTab] = useState<Sezione>('oggi');
  const [fuoco, setFuoco] = useState<string | undefined>();
  const [cerca, setCerca] = useState('');
  const [modulo, setModulo] = useState<Richiesta | null>(null);
  const [demo, setDemo] = useState<string | null>(null);
  const [scelta, setScelta] = useState(false);
  const [nomi, setNomi] = useState<Map<string, string>>(new Map());
  useEffect(() => { api.membri(spazio.id).then((m) => setNomi(new Map(m.map((x) => [x.utente_id, x.nome || x.email])))).catch(() => undefined); }, [spazio.id]);
  const puoScrivere = spazio.ruolo !== 'lettore';

  const ricarica = useCallback(async () => {
    try { setD(await caricaTutto(persona.id)); setErrore(undefined); } catch (x) { setErrore(messaggio(x)); }
  }, [persona.id]);
  useEffect(() => { setD(null); void ricarica(); }, [ricarica]);

  const aree = useMemo(() => mappaAree(d?.aree ?? []), [d]);
  const esegui = useCallback(async (p: Promise<unknown>) => {
    try { await p; await ricarica(); } catch (x) { setErrore(messaggio(x)); }
  }, [ricarica]);

  const vai = (t: string, id?: string) => { setCerca(''); setTab(t as Sezione); setFuoco(id); window.scrollTo({ top: 0 }); };
  const nuovo = (cosa: string) => setModulo({ cosa, id: null });
  const modifica = (cosa: string, id: string) => setModulo({ cosa, id });
  const fatto = (id: string) => void esegui(azioni.fatto(id));
  const comuni = d ? { d, aree, vai, nuovo, modifica, esegui, fuoco, puoScrivere, nomi } : null;

  const eta = anni(persona.nato);
  const nomeCompleto = [persona.nome, persona.cognome].filter(Boolean).join(' ');

  return (
    <>
      <header className="a-testa">
        <div className="a-testa-r">
          <button className="a-avatar" onClick={() => d && setModulo({ cosa: 'emergenza', id: null })} title="Scheda e foglio d'emergenza" aria-label="Scheda e foglio d'emergenza">
            {(persona.nome[0] ?? '') + (persona.cognome[0] ?? '')}</button>
          <button className="a-saluto" onClick={() => (persone.length > 1 ? setScelta(!scelta) : d && setModulo({ cosa: 'emergenza', id: null }))}>
            <small>{saluto()} {utente.charAt(0).toUpperCase() + utente.slice(1)}{eta !== null && ` · ${persona.nome}, ${eta} anni`}{persone.length > 1 ? ' · cambia ▾' : ''}</small>
            <b>{nomeCompleto}</b>
          </button>
          <button className="a-tondo" aria-label="Cerca" aria-expanded={cercaAperta || Boolean(cerca)} onClick={() => { setCercaAperta(!cercaAperta); if (cercaAperta) setCerca(''); }}>🔍</button>
          <button className="a-tondo" title="Impostazioni: persone, famiglia, account" aria-label="Impostazioni" onClick={impostazioni}>⚙</button>
        </div>
        {scelta && (
          <div className="hrow" style={{ paddingBottom: 8, flexWrap: 'wrap', gap: 6 }}>
            {persone.map((p) => <button key={p.id} className="tondo" aria-current={p.id === persona.id} onClick={() => { setScelta(false); scegliPersona(p.id); }}
              style={p.id === persona.id ? { background: 'var(--ink)', color: 'var(--paper)' } : undefined}>{p.nome} {p.cognome}</button>)}
          </div>
        )}
        {(cercaAperta || cerca) && (
          <div className="hrow hrow2" style={{ paddingTop: 4 }}>
            <span className="cerca"><input autoFocus value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="Cerca: colesterolo, visita, farmaci…" aria-label="Cerca" /></span>
          </div>
        )}
        <nav role="tablist">
          {SEZIONI.map(([id, eti]) => <button key={id} role="tab" aria-selected={tab === id && !cerca} onClick={() => vai(id)}>{eti}</button>)}
        </nav>
      </header>
      <main>
        {errore && <div className="alrt" role="alert">{errore}</div>}
        {!d && !errore && <p className="empty">Carico il quadro…</p>}
        {comuni && cerca && <Ricerca {...comuni} testo={cerca} />}
        {comuni && !cerca && <>
          {vuoto(comuni.d) && (
            <div className="box" style={{ marginBottom: 18 }}>
              <p style={{ margin: 0 }}>Il quadro di {persona.nome} è ancora vuoto. Comincia dal pulsante <b>＋</b> in basso: una visita, un referto, una medicina o un appuntamento.</p>
              {demoDisponibile() && puoScrivere && (
                <p style={{ marginTop: 10, fontSize: 13, color: 'var(--ink-3)' }}>
                  Ambiente di prova: <button className="mini" disabled={demo !== null} onClick={async () => {
                    try { await caricaDemo(persona.id, setDemo); await ricarica(); } catch (x) { setErrore(messaggio(x)); } finally { setDemo(null); }
                  }}>{demo ? `carico ${demo}…` : 'carica il profilo dimostrativo'}</button> (dati inventati)
                </p>
              )}
            </div>
          )}
          {tab === 'oggi' && <Panoramica {...comuni} fatto={fatto} />}
          {tab === 'storia' && <Storia {...comuni} />}
          {tab === 'esami' && <Esami {...comuni} />}
          {tab === 'valori' && <Valori {...comuni} />}
          {tab === 'cure' && <Cure {...comuni} />}
          {tab === 'agenda' && <Agenda {...comuni} />}
          {tab === 'documenti' && <Documenti {...comuni} />}
        </>}
      </main>
      {puoScrivere && <button id="fab" aria-label="Aggiungi" onClick={() => setModulo({ cosa: 'scegli', id: null })}>＋</button>}
      {modulo && d && <Modulo richiesta={modulo} d={d} aree={aree} personaId={persona.id} chiudi={() => setModulo(null)}
        cambia={setModulo} salvato={async () => { setModulo(null); await ricarica(); }} />}
    </>
  );
}

const vuoto = (d: Dati) => !d.eventi.length && !d.agenda.length && !d.farmaci.length && !d.misure.length && !d.condizioni.length;

export type Comuni = {
  d: Dati; aree: ReturnType<typeof mappaAree>; vai: (tab: string, id?: string) => void; nuovo: (cosa: string) => void;
  modifica: (cosa: string, id: string) => void; esegui: (p: Promise<unknown>) => Promise<void>; fuoco: string | undefined; puoScrivere: boolean;
  /** utente -> nome o email, per «chi ha segnato cosa» */
  nomi: Map<string, string>;
};

function saluto() {
  const h = new Date().getHours();
  return h < 13 ? 'Buongiorno' : h < 18 ? 'Buon pomeriggio' : 'Buonasera';
}
