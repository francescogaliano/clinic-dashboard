/*
 * Il quadro di una persona: testata, ricerca, sezioni. Ricalca la vecchia app
 * (legacy/, funzione render) con i dati presi dall'API.
 */
import { ImportaVecchiaApp } from './Importa';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { tuo, type Io, type PersonaSeguita } from '@quadro/shared';
import { Avatar, Chi, COSE_CHI } from './Chi';
import { Gestione } from './Gestione';
import { Scambia } from './Scambia';
import { api, messaggio } from '../api';
import { mappaAree } from './comuni';
import { azioni, caricaTutto, type Dati } from './dati';
import { caricaDemo, demoDisponibile } from './demo';
import { Panoramica } from './Panoramica';
import { DettaglioEvento, Storia } from './Storia';
import { Valori } from './Valori';
import { Cure } from './Cure';
import { DettaglioImpegno } from './Agenda';
import { Ricerca } from './Ricerca';
import { Modulo, type Richiesta } from './Modulo';

/* Cinque sezioni, sempre visibili (sul telefono in una barra in basso). «Percorsi» tiene insieme cio'
   che succede e cosa viene dopo (percorsi, mappa, agenda, cronologia); «Archivio» cio' che si conserva
   (visite ed esami, documenti). */
const SEZIONI = [['oggi', '🏠', 'Oggi'], ['percorsi', '🧭', 'Percorsi'], ['archivio', '🗂', 'Archivio'], ['valori', '📊', 'Valori'], ['cure', '💊', 'Cure']] as const;
/* indirizzi di prima (#agenda, #storia…) e nomi interni che portano dentro le due sezioni nuove */
const VECCHIE: Record<string, [Sezione, string]> = {
  agenda: ['percorsi', 'vista:agenda'], storia: ['percorsi', 'vista:cronologia'], esami: ['archivio', 'vista:esami'], documenti: ['archivio', 'vista:documenti'],
};
type Stato = { tab?: Sezione; fuoco?: string; modulo?: Richiesta | boolean };
const dettaglio = (r: unknown): r is Richiesta => typeof r === 'object' && r !== null && ['evento', 'impegno'].includes((r as Richiesta).cosa);
export type Sezione = (typeof SEZIONI)[number][0];

type Props = { io: Io; seguite: PersonaSeguita[]; persona: PersonaSeguita; scegliPersona: (id: string) => void; ricaricaSeguite: () => Promise<void>; esci: () => void; ioCambiato: (io: Io) => void };

/* cambiando persona il quadro si rimonta: cio' che va aperto subito dopo (la scheda, la gestione) passa da qui */
let dopoCambio: string | null = null;

export function Quadro({ io, seguite, persona, scegliPersona, ricaricaSeguite, esci, ioCambiato }: Props) {
  const spazio = { id: persona.spazio_id, ruolo: persona.ruolo };
  const [d, setD] = useState<Dati | null>(null);
  const [errore, setErrore] = useState<string>();
  const [tab, setTab] = useState<Sezione>('oggi');
  const [fuoco, setFuoco] = useState<string | undefined>();
  const [cerca, setCerca] = useState('');
  const [modulo, setModulo] = useState<Richiesta | null>(null);
  const [demo, setDemo] = useState<string | null>(null);
  const [scambia, setScambia] = useState(false);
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
    const h = location.hash.slice(1) || 'oggi';
    const [iniziale, f] = VECCHIE[h] ?? [SEZIONI.some(([id]) => id === h) ? (h as Sezione) : 'oggi', undefined];
    setTab(iniziale); setFuoco(f);
    history.replaceState({ tab: iniziale, fuoco: f }, '', `#${iniziale}`);
    /* ogni passo della cronologia ricorda sezione, punto (fuoco) e pagina di dettaglio aperta;
       i moduli invece non si riaprono tornando avanti o indietro */
    const indietro = (e: PopStateEvent) => {
      const st = (e.state ?? {}) as Stato;
      setModulo(dettaglio(st.modulo) ? st.modulo : null);
      if (!st.modulo || dettaglio(st.modulo)) { setTab(st.tab ?? 'oggi'); setFuoco(st.fuoco); }
    };
    window.addEventListener('popstate', indietro);
    return () => window.removeEventListener('popstate', indietro);
  }, []);
  useEffect(() => {
    if (!dopoCambio) return;
    const cosa = dopoCambio; dopoCambio = null;
    history.pushState({ tab: 'oggi', modulo: true }, '', location.hash);
    setModulo({ cosa, id: null });
  }, []);
  const vai = (t: string, id?: string) => {
    // un evento o un impegno preciso si apre come pagina di dettaglio, da ovunque
    if (id && d && t === 'storia' && d.eventi.some((e) => e.id === id)) { apri({ cosa: 'evento', id }); return; }
    if (id && d && t === 'agenda' && d.agenda.some((s) => s.id === id)) { apri({ cosa: 'impegno', id }); return; }
    let sez = t as Sezione, f = id;
    if (t === 'percorso') { sez = 'percorsi'; f = `percorso:${id}`; }
    else if (t === 'documenti') { sez = 'archivio'; f = id ? `doc:${id}` : 'vista:documenti'; }
    else if (VECCHIE[t]) { sez = VECCHIE[t]![0]; f = id ?? VECCHIE[t]![1]; }
    setCerca(''); setModulo(null); setTab(sez); setFuoco(f); window.scrollTo({ top: 0 });
    history.pushState({ tab: sez, fuoco: f } satisfies Stato, '', `#${sez}`);
  };
  /* una pagina di dettaglio e' un passo nella cronologia (anche aprendone un'altra da li');
     un modulo aperto sopra un modulo no: si sostituisce */
  const apri = (r: Richiesta) => {
    const st = history.state as Stato | null;
    if (!st?.modulo || dettaglio(st.modulo) || dettaglio(r)) history.pushState({ tab, fuoco, modulo: dettaglio(r) ? r : true } satisfies Stato, '', location.hash);
    setModulo(r);
    // una pagina di dettaglio prende il posto anche dei risultati della ricerca
    if (dettaglio(r)) { setCerca(''); window.scrollTo({ top: 0 }); }
  };
  const chiudiModulo = () => { if ((history.state as Stato | null)?.modulo) history.back(); else setModulo(null); };
  /* le schede di dettaglio si chiudono anche con Esc (i moduli lo gestiscono da se': chiedono se salvare) */
  useEffect(() => {
    if (modulo?.cosa !== 'evento' && modulo?.cosa !== 'impegno') return;
    const tasto = (e: KeyboardEvent) => { if (e.key === 'Escape') chiudiModulo(); };
    window.addEventListener('keydown', tasto);
    return () => window.removeEventListener('keydown', tasto);
  });
  const nuovo = (cosa: string) => apri({ cosa, id: null });
  const modifica = (cosa: string, id: string) => apri({ cosa, id });
  const fatto = (id: string) => void esegui(azioni.fatto(id));
  const comuni = d ? { d, aree, vai, nuovo, modifica, esegui, fuoco, puoScrivere, nomi } : null;

  const nomeCompleto = [persona.nome, persona.cognome].filter(Boolean).join(' ');
  /* la pagina di dettaglio resta sotto un modulo aperto da li' (es. «modifica»): si torna a lei */
  const [pagina, setPagina] = useState<Richiesta | null>(null);
  useEffect(() => { if (dettaglio(modulo)) setPagina(modulo); else if (!modulo) setPagina(null); }, [modulo]);
  const foglioChi = modulo && (COSE_CHI as readonly string[]).includes(modulo.cosa);
  /* la scheda di un'altra persona: si passa a lei e la scheda si apre appena il suo quadro e' pronto */
  const apriScheda = (id: string) => {
    if (id === persona.id) { setModulo({ cosa: 'scheda', id: null }); return; }
    dopoCambio = 'scheda'; scegliPersona(id);
  };

  /* famiglie, persone, inviti, account: pagina intera al posto del quadro («indietro» ci riporta) */
  if (modulo?.cosa.startsWith('gestione:')) {
    return <Gestione io={io} sezione={modulo.cosa.slice('gestione:'.length)} cambia={(sez) => setModulo({ cosa: `gestione:${sez}`, id: null })} chiudi={chiudiModulo}
      seguite={seguite} persona={persona} scegli={scegliPersona} ricaricaSeguite={ricaricaSeguite} esci={esci} apriScheda={apriScheda} ioCambiato={ioCambiato} />;
  }

  return (
    <>
      <header>
        <div className="hrow hrow1">
          {/* il nome apre il cambio di persona (per famiglia); l'iniziale apre il tuo account */}
          <button className="hchi" onClick={() => setScambia(!scambia)} aria-expanded={scambia} aria-haspopup="true" aria-label={`${nomeCompleto}: cambia persona`}>
            <Avatar id={persona.id} nome={persona.nome} />
            <span className="hchi-nome">{nomeCompleto}{persona.relazione && <small className="hchi-rel">{tuo(persona.relazione)}</small>}</span><span className="hchi-giu" aria-hidden="true">▾</span>
          </button>
          <button className="hme" onClick={() => apri({ cosa: 'gestione:account', id: null })} aria-label="Il tuo account" title={io.email}>{(io.nome || io.email)[0]!.toUpperCase()}</button>
          {scambia && <Scambia io={io} seguite={seguite} persona={persona} chiudi={() => setScambia(false)}
            scegli={(id) => { setScambia(false); if (id !== persona.id) scegliPersona(id); }}
            gestisci={(sez) => { setScambia(false); apri({ cosa: `gestione:${sez}`, id: null }); }}
            scheda={() => { setScambia(false); apri({ cosa: 'scheda', id: null }); }} esci={esci} />}
        </div>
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
        {comuni && !cerca && pagina && (
          <div className="pagina-dett">
            <button type="button" className="tf-link pagina-indietro" onClick={chiudiModulo}>‹ indietro</button>
            {pagina.cosa === 'evento'
              ? (() => { const e = comuni.d.eventi.find((x) => x.id === pagina.id); return e ? <DettaglioEvento e={e} c={comuni} chiudi={chiudiModulo} /> : <p className="empty">Non c'e' piu'.</p>; })()
              : (() => { const s = comuni.d.agenda.find((x) => x.id === pagina.id); return s ? <DettaglioImpegno s={s} c={comuni} chiudiFoglio={chiudiModulo} /> : <p className="empty">Non c'e' piu'.</p>; })()}
          </div>
        )}
        {comuni && !cerca && !pagina && <>
          {vuoto(comuni.d) && (
            <div className="box" style={{ marginBottom: 18 }}>
              <p style={{ margin: 0 }}>Il quadro di {persona.nome} è ancora vuoto. Comincia dal <b>＋</b>: una visita, un referto, una medicina o un appuntamento.</p>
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
          {tab === 'percorsi' && <Storia key="percorsi" {...comuni} gruppo="percorsi" />}
          {tab === 'archivio' && <Storia key="archivio" {...comuni} gruppo="archivio" />}
          {tab === 'valori' && <Valori {...comuni} />}
          {tab === 'cure' && <Cure {...comuni} />}
        </>}
      </main>
      <nav className="barra-sotto" aria-label="Sezioni">
        {SEZIONI.map(([id, ico, eti]) => (
          <button key={id} aria-current={tab === id && !cerca ? 'page' : undefined} onClick={() => vai(id)}><span aria-hidden="true">{ico}</span>{eti}</button>
        ))}
      </nav>
      {puoScrivere && <button id="fab" aria-label="Aggiungi" onClick={() => apri({ cosa: 'scegli', id: null })}>＋</button>}
      {foglioChi && <Chi seguita={persona} d={d} chiudi={chiudiModulo}
        apriModulo={(c) => setModulo({ cosa: c, id: null })} ricaricaSeguite={ricaricaSeguite} ricaricaQuadro={ricarica} />}
      {modulo && d && !foglioChi && modulo.cosa !== 'evento' && modulo.cosa !== 'impegno' && <Modulo richiesta={modulo} d={d} aree={aree} personaId={persona.id} chiudi={chiudiModulo}
        cambia={setModulo} salvato={async () => { chiudiModulo(); await ricarica(); }} ricarica={ricarica} />}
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
