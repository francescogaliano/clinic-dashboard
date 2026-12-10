/*
 * Il quadro di una persona: testata, ricerca, sezioni. Ricalca la vecchia app
 * (legacy/, funzione render) con i dati presi dall'API.
 */
import { ImportaVecchiaApp } from './Importa';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Persona, Spazio } from '@quadro/shared';
import { api, messaggio } from '../api';
import { anni, mappaAree } from './comuni';
import { azioni, caricaTutto, type Dati } from './dati';
import { caricaDemo, demoDisponibile } from './demo';
import { Panoramica } from './Panoramica';
import { Storia } from './Storia';
import { Valori } from './Valori';
import { Cure } from './Cure';
import { Agenda } from './Agenda';
import { Ricerca } from './Ricerca';
import { Modulo, type Richiesta } from './Modulo';

/* Cinque sezioni, sempre visibili (sul telefono in una barra in basso). Visite, esami e documenti
   stanno dentro la Storia: una cosa, un posto solo. */
const SEZIONI = [['oggi', '🏠', 'Oggi'], ['agenda', '📅', 'Agenda'], ['storia', '📋', 'Storia'], ['valori', '📊', 'Valori'], ['cure', '💊', 'Cure']] as const;
export type Sezione = (typeof SEZIONI)[number][0];

type Props = { spazio: Spazio; persona: Persona; persone: Persona[]; scegliPersona: (id: string) => void; impostazioni: () => void };

export function Quadro({ spazio, persona, persone, scegliPersona, impostazioni }: Props) {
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

  /* Tasto indietro del telefono e del browser: ogni sezione e ogni finestra aperta sono un passo
     nella cronologia, cosi' «indietro» chiude la finestra o torna alla sezione di prima. */
  useEffect(() => {
    const iniziale = (location.hash.slice(1) || 'oggi') as Sezione;
    if (SEZIONI.some(([id]) => id === iniziale)) setTab(iniziale);
    history.replaceState({ tab: iniziale }, '', `#${iniziale}`);
    const indietro = (e: PopStateEvent) => {
      const st = (e.state ?? {}) as { tab?: Sezione; modulo?: boolean };
      setModulo(null);
      if (!st.modulo) { setTab(st.tab ?? 'oggi'); setFuoco(undefined); }
    };
    window.addEventListener('popstate', indietro);
    return () => window.removeEventListener('popstate', indietro);
  }, []);
  const vai = (t: string, id?: string) => {
    // le vecchie sezioni vivono ora dentro la Storia
    let sez = t as Sezione, f = id;
    if (t === 'esami') { sez = 'storia'; f = id ?? 'vista:esami'; }
    if (t === 'documenti') { sez = 'storia'; f = id ? `doc:${id}` : 'vista:documenti'; }
    setCerca(''); setTab(sez); setFuoco(f); window.scrollTo({ top: 0 });
    history.pushState({ tab: sez }, '', `#${sez}`);
  };
  const apri = (r: Richiesta) => {
    if (!(history.state as { modulo?: boolean } | null)?.modulo) history.pushState({ tab, modulo: true }, '', location.hash);
    setModulo(r);
  };
  const chiudiModulo = () => { if ((history.state as { modulo?: boolean } | null)?.modulo) history.back(); else setModulo(null); };
  const nuovo = (cosa: string) => apri({ cosa, id: null });
  const modifica = (cosa: string, id: string) => apri({ cosa, id });
  const fatto = (id: string) => void esegui(azioni.fatto(id));
  const comuni = d ? { d, aree, vai, nuovo, modifica, esegui, fuoco, puoScrivere, nomi } : null;

  const eta = anni(persona.nato);
  const nomeCompleto = [persona.nome, persona.cognome].filter(Boolean).join(' ');

  return (
    <>
      <header>
        <div className="hrow hrow1">
          <h1>🩺<span className="htxt"> Quadro</span></h1>
          <div className="hpaz">
            <button className="hpaz-nome" onClick={() => d && apri({ cosa: 'emergenza', id: null })} title="Scheda e foglio d'emergenza"
              style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
              👤 {nomeCompleto}{eta !== null && <span style={{ color: 'var(--ink-3)', fontWeight: 400 }}> · {eta} anni</span>}</button>
            {persone.length > 1 && <button className="tondo hcambia" title="Cambia persona" aria-label="Cambia persona" onClick={() => setScelta(!scelta)} style={{ fontSize: 15, padding: '2px 7px', color: 'var(--ink-3)' }}>⇄</button>}
          </div>
          <button className="tondo" title="Impostazioni: persone, famiglia, account" aria-label="Impostazioni" onClick={impostazioni}>⚙</button>
        </div>
        {scelta && (
          <div className="hrow" style={{ paddingBottom: 8, flexWrap: 'wrap', gap: 6 }}>
            {persone.map((p) => <button key={p.id} className="tondo" aria-current={p.id === persona.id} onClick={() => { setScelta(false); scegliPersona(p.id); }}
              style={p.id === persona.id ? { background: 'var(--ink)', color: 'var(--paper)' } : undefined}>{p.nome} {p.cognome}</button>)}
          </div>
        )}
        <div className="hrow hrow2">
          <span className="cerca"><input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="🔍 Cerca: colesterolo, visita, farmaci…" aria-label="Cerca" /></span>
          {puoScrivere && <button className="add" onClick={() => apri({ cosa: 'scegli', id: null })} title="Aggiungi referto, evento o farmaco">＋ Aggiungi</button>}
        </div>
        <nav role="tablist" className="sezioni-alto">
          {SEZIONI.map(([id, ico, eti]) => <button key={id} role="tab" aria-selected={tab === id && !cerca} onClick={() => vai(id)}>{ico} {eti}</button>)}
        </nav>
      </header>
      <main>
        {errore && <div className="alrt" role="alert">{errore}</div>}
        {!d && !errore && <p className="empty">Carico il quadro…</p>}
        {comuni && cerca && <Ricerca {...comuni} testo={cerca} />}
        {comuni && !cerca && <>
          {vuoto(comuni.d) && (
            <div className="box" style={{ marginBottom: 18 }}>
              <p style={{ margin: 0 }}>Il quadro di {persona.nome} è ancora vuoto. Comincia da <b>＋ Aggiungi</b>: una visita, un referto, una medicina o un appuntamento.</p>
              {spazio.ruolo === 'titolare' && <div style={{ marginTop: 10 }}><ImportaVecchiaApp personaId={persona.id} nome={persona.nome} fatto={ricarica} /></div>}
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
          {tab === 'valori' && <Valori {...comuni} />}
          {tab === 'cure' && <Cure {...comuni} />}
          {tab === 'agenda' && <Agenda {...comuni} />}
        </>}
      </main>
      <nav className="barra-sotto" aria-label="Sezioni">
        {SEZIONI.map(([id, ico, eti]) => (
          <button key={id} aria-current={tab === id && !cerca ? 'page' : undefined} onClick={() => vai(id)}><span aria-hidden="true">{ico}</span>{eti}</button>
        ))}
      </nav>
      {puoScrivere && <button id="fab" aria-label="Aggiungi" onClick={() => apri({ cosa: 'scegli', id: null })}>＋</button>}
      {modulo && d && <Modulo richiesta={modulo} d={d} aree={aree} personaId={persona.id} chiudi={chiudiModulo}
        cambia={setModulo} salvato={async () => { chiudiModulo(); await ricarica(); }} />}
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
