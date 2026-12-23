import { lazy, Suspense, useCallback, useEffect, useState, type FormEvent } from 'react';
import { CancellaIMieiDati, DecidiRappresentante } from './clinica/Decisioni';
import { CONSENSI_ACCOUNT, PersonaSeguita, oggiRoma, versioneInVigore, type AnteprimaInvito, type Io } from '@quadro/shared';
import { api, chiama, messaggio } from './api';
import { Accesso } from './Accesso';
import { Guscio, Passi, Piede } from './accesso/Guscio';
import { SchedaMia } from './clinica/ChiVede';
import { accountNuovo, apriDemo, buttaDemo, cePrima, sospendiDemo, vuoleRegistrarsi } from './demo';
import { ProvaInventata, RiquadroDemo } from './clinica/FamigliaProva';
import { ModuloPersona } from './accesso/Persona';
import { DOCUMENTI, pdfDi } from './documenti';
import { Quadro } from './clinica/Quadro';
import * as passkey from './accesso/passkey';
import { MostraCodice, primoCodice } from './accesso/Riserva';
import { AvvisoIngressi } from './clinica/AvvisoIngressi';

/** Il testo che si accetta oggi, non quello annunciato per dopo. */
const testo = (t: 'termini' | 'privacy') => pdfDi(t, versioneInVigore(t, oggiRoma())) ?? DOCUMENTI[t].url;

const ULTIMA = 'quadro-persona-aperta';

/* «Prova lettura» (sperimentale, sola lettura): solo da #/prova-lettura, caricata a parte (docs/17-LETTURA-DOCUMENTI.md) */
const ProvaLettura = lazy(() => import('./lettura/ProvaLettura'));
/* Il pannello dell'amministratore: solo da #/pannello, caricato a parte; il server decide chi lo vede (404 agli altri) */
const Pannello = lazy(() => import('./pannello/Pannello'));
function useHash(h: string) {
  const [si, setSi] = useState(() => location.hash === h);
  useEffect(() => {
    const f = () => setSi(location.hash === h);
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, [h]);
  return si;
}
function useProvaLettura() {
  const [si, setSi] = useState(() => location.hash === '#/prova-lettura');
  useEffect(() => {
    const f = () => setSi(location.hash === '#/prova-lettura');
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return si;
}

type Mancante = (typeof CONSENSI_ACCOUNT)[number];
type Fase =
  | { tipo: 'carico' }
  /* `demo`: ha toccato «Registrati» dalla demo, che resta lì finché non entra */
  | { tipo: 'fuori'; demo?: boolean }
  /* primo accesso (o documenti aggiornati, o nome mai detto): «Tu» */
  | { tipo: 'tu'; io: Io; mancanti: Mancante[] }
  | { tipo: 'dentro'; io: Io }
  /* appena entrati con il codice, una volta: «La prossima volta entra con Face ID» */
  | { tipo: 'passkey'; io: Io };

/* Un link d'invito ha la forma /invito#<token>: il token resta nel browser. */
function tokenInvito(): string | null {
  return location.pathname === '/invito' && location.hash.length > 20 ? location.hash.slice(1) : null;
}

/* i passi del primo accesso; chi arriva da un invito non deve scegliere chi seguire */
const PASSI = ['Email', 'Codice', 'Tu', 'Chi segui'];
const PASSI_INVITO = ['Email', 'Codice', 'Tu'];

/* La persona assistita che vuole cancellare i suoi dati (doc 19, blocco 2 bis; Del12): pagina pubblica, senza accesso */
export function App() {
  if (location.pathname === '/cancella-i-miei-dati') return <CancellaIMieiDati />;
  if (location.pathname === '/decidi' && location.hash.length > 20) return <DecidiRappresentante />;
  return <AppConAccesso />;
}

function AppConAccesso() {
  const [fase, setFase] = useState<Fase>({ tipo: 'carico' });
  const [invito, setInvito] = useState<string | null>(tokenInvito);
  const [anteprima, setAnteprima] = useState<AnteprimaInvito | null>(null);
  const [avviso, setAvviso] = useState<string>();

  const [proporre, setProporre] = useState(false);
  /** dopo il codice (non riaprendo una sessione): proporre Face ID, se il dispositivo lo sa fare */
  const entraOProponi = useCallback((io: Io, proponi: boolean) => setFase(proponi ? { tipo: 'passkey', io } : { tipo: 'dentro', io }), []);
  const dopoAccesso = useCallback(async (ioDa: Io, conCodice = false) => {
    void buttaDemo();
    const io = ioDa.maggiorenne === undefined ? await api.io() : ioDa;
    const validi = await api.consensi();
    const mancanti = CONSENSI_ACCOUNT.filter(
      (t) => !validi.some((c) => c.tipo === t && c.versione_documento === versioneInVigore(t, oggiRoma()) && !c.spazio_id && !c.persona_id),
    );
    const proponi = conCodice && await passkey.daProporre();
    setProporre(proponi);
    if (mancanti.length || !io.nome || !io.maggiorenne) setFase({ tipo: 'tu', io, mancanti });
    else entraOProponi(io, proponi);
  }, [entraOProponi]);

  useEffect(() => {
    /* app.quadroclinico.it/demo: l'indirizzo da condividere, apre la demo senza passaggi (anche a chi ha un account, che resta com'è) */
    if (location.pathname === '/demo') { apriDemo().then((io) => setFase({ tipo: 'dentro', io })).catch(() => setFase({ tipo: 'fuori' })); return; }
    api.io().then((io) => dopoAccesso(io)).catch(async () => {
      /* nessun account aperto: se c'è una demo di oggi si riprende da lì */
      if (!tokenInvito() && await cePrima()) try { setFase({ tipo: 'dentro', io: await apriDemo() }); return; } catch { /* si entra dalla porta */ }
      setFase({ tipo: 'fuori' });
    });
  }, [dopoAccesso]);

  /* chi apre un link d'invito vede subito chi lo invita (solo nomi) */
  useEffect(() => {
    if (!invito) return;
    api.anteprimaInvito(invito).then(setAnteprima).catch(() => setAnteprima(null));
  }, [invito]);

  /* Appena dentro, se si arrivava da un link d'invito, lo si accetta. */
  useEffect(() => {
    if (fase.tipo !== 'dentro' || !invito) return;
    const t = invito;
    setInvito(null);
    history.replaceState(null, '', '/');
    api.accettaInvito(t)
      .then((r) => setAvviso(r.avviso ? r.avviso : anteprima?.tua && r.persone.length ? 'Questa è la tua scheda: decidi tu chi la vede.' : r.persone.length && anteprima?.persona ? `Invito accettato: ora vedi anche ${anteprima.persona}.` : r.persone.length ? 'Invito accettato.' : 'Sei in famiglia. Per vedere una scheda serve che qualcuno ti dia l’accesso: intanto puoi aprire la tua.'))
      .catch((x) => setAvviso(messaggio(x)));
  }, [fase, invito, anteprima]);

  if (fase.tipo === 'dentro' && fase.io.ospite) {
    const registrati = () => {
      sospendiDemo();
      if (location.pathname === '/demo') history.replaceState(null, '', '/');
      /* chi era già entrato torna alle sue schede, gli altri alla porta */
      api.io().then((io) => dopoAccesso(io)).catch(() => { vuoleRegistrarsi(); setFase({ tipo: 'fuori', demo: true }); });
    };
    return <><Dentro io={fase.io} invitato={false} onIo={() => undefined} onEsci={registrati} />
      <RiquadroDemo registrati={registrati} /></>;
  }
  if (fase.tipo === 'dentro') {
    return <><AvvisoIngressi /><Dentro io={fase.io} avviso={avviso} invitato={Boolean(invito)} onIo={(io) => setFase({ tipo: 'dentro', io })}
      onEsci={async () => { await api.esci().catch(() => undefined); setFase({ tipo: 'fuori' }); }} /></>;
  }
  const passi = invito ? PASSI_INVITO : PASSI;
  return (
    <Guscio>
      {fase.tipo === 'carico' && <p className="acc-sub" aria-live="polite">Un momento…</p>}
      {fase.tipo === 'fuori' && <Accesso invito={anteprima} passi={passi} inDemo={Boolean(fase.demo)}
        demo={invito ? undefined : async () => { setFase({ tipo: 'dentro', io: await apriDemo() }); }} onEntrato={(io) => void dopoAccesso(io, !passkey.idQui())} />}
      {fase.tipo === 'tu' && <Tu io={fase.io} mancanti={fase.mancanti} passi={passi} onFatto={(io) => { if (!fase.io.maggiorenne) accountNuovo(); entraOProponi(io, proporre); }} />}
      {fase.tipo === 'passkey' && <ProponiPasskey avanti={() => setFase({ tipo: 'dentro', io: fase.io })} />}
    </Guscio>
  );
}

/** Una volta, dopo il codice: attivare Face ID / impronta su questo dispositivo. */
function ProponiPasskey({ avanti }: { avanti: () => void }) {
  const sblocco = passkey.nomeSblocco();
  const [invio, setInvio] = useState(false);
  const [errore, setErrore] = useState<string>();
  const [codice, setCodice] = useState<string | null>(null);
  async function attiva() {
    setInvio(true); setErrore(undefined);
    try { await passkey.attiva(); const k = await primoCodice(); if (k) setCodice(k); else avanti(); }
    catch (x) {
      if (!passkey.annullato(x)) setErrore(x instanceof Error && 'stato' in x ? (x as Error).message : `Non sono riuscito ad attivare ${sblocco}: puoi riprovare da «Il tuo account».`);
      setInvio(false);
    }
  }
  if (codice) return <MostraCodice codice={codice} fatto={avanti} />;
  return (
    <section>
      <div className="acc-fid" aria-hidden="true">🙂</div>
      <h2 className="tit">Chiudi la porta con {sblocco}</h2>
      <p className="acc-sub">Chi leggesse la tua email non potrà entrare da un altro dispositivo. E tu entri con un tocco. Vale per questo dispositivo{sblocco === 'Face ID' || sblocco === 'Touch ID' ? ' e per quelli Apple con il tuo stesso account' : ''}.</p>
      <div className="acc-punti">
        <div><i aria-hidden="true">🔒</i><span>Il tuo volto o l'impronta non escono dal dispositivo: a Quadro arriva solo una firma che dimostra che sei tu.</span></div>
        <div><i aria-hidden="true">✉️</i><span>Da un dispositivo nuovo il codice via email non basterà più: confermi da qui. Se perdi il telefono, rientri con un codice di riserva che ti diamo adesso.</span></div>
        <div><i aria-hidden="true">🗂</i><span>Puoi toglierlo quando vuoi da «Il tuo account».</span></div>
      </div>
      {errore && <p role="alert" className="acc-err">{errore}</p>}
      <button type="button" className="acc-cta" onClick={() => void attiva()} disabled={invio}>{invio ? 'Aspetto lo sblocco…' : `Attiva ${sblocco}`}</button>
      <button type="button" className="acc-link" style={{ display: 'block', margin: '18px auto 0', textDecoration: 'none' }} onClick={() => { passkey.nonOra(); avanti(); }}>Non ora</button>
    </section>
  );
}

/**
 * «Tu»: solo la prima volta (o quando i documenti cambiano versione): il proprio
 * nome, così chi aiuta sa chi ha aggiunto cosa, e i documenti da accettare.
 */
function Tu({ io, mancanti, passi, onFatto }: { io: Io; mancanti: Mancante[]; passi: string[]; onFatto: (io: Io) => void }) {
  const [nome, setNome] = useState(io.nome);
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);
  const nuovo = !io.nome;
  const soloEta = !nuovo && mancanti.length === 0;
  async function avanti(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setInvio(true); setErrore(undefined);
    try {
      const aggiornato = nome.trim() !== io.nome ? await api.mioNome(nome.trim()) : io;
      for (const t of mancanti) await api.accetta(t, versioneInVigore(t, oggiRoma()));
      if (!io.maggiorenne) await api.maggiorenne();
      onFatto({ ...aggiornato, maggiorenne: true });
    } catch (x) { setErrore(messaggio(x)); setInvio(false); }
  }
  return (
    <form onSubmit={avanti}>
      <Passi nomi={passi} ora={2} />
      <h2 className="tit">{nuovo ? 'Benvenuto in Quadro' : 'Prima di continuare'}</h2>
      <p className="acc-sub">{nuovo ? 'Solo la prima volta: il tuo nome, così chi ti aiuta sa chi ha aggiunto cosa.' : soloEta ? 'Una sola volta: ci serve una conferma che prima non chiedevamo.' : 'Abbiamo aggiornato alcuni documenti: leggili per continuare.'}</p>
      {!soloEta && <>
        <label className="acc-lab" htmlFor="tu-nome">Come ti chiami</label>
        <input id="tu-nome" className="acc-campo" value={nome} onChange={(e) => setNome(e.target.value)} required maxLength={80} autoComplete="name" autoFocus={nuovo} />
      </>}
      {mancanti.length > 0 && <>
        <span className="acc-lab" style={{ marginTop: 20 }}>Prima di cominciare</span>
        <div className="acc-box" style={{ marginTop: 0, padding: '0 16px' }}>
          {mancanti.map((t) => (
            <details key={t} className="acc-doc">
              <summary><span>{t === 'termini' ? '📄' : '🔒'} {DOCUMENTI[t].titolo}</span><span>leggi</span></summary>
              {DOCUMENTI[t].testo.map((p) => <p key={p}>{p}</p>)}
              <p><a href={testo(t)} target="_blank" rel="noopener">Leggi il testo completo (PDF) ↗</a></p>
              <p style={{ fontSize: 12, color: 'var(--a-ink3)' }}>Versione {versioneInVigore(t, oggiRoma())}</p>
            </details>
          ))}
        </div>
        <p className="acc-nota">In breve: i dati sono tuoi, restano in Europa e li vede solo chi inviti. Quadro non dà pareri medici. Puoi cancellare tutto quando vuoi.</p>
        <label className="acc-spunta"><input type="checkbox" required />
          {/* i termini si accettano; l'informativa è un'informazione: si conferma solo di averla letta */}
          <span>{mancanti.includes('termini') && <>Ho letto e accetto i <a href={testo('termini')} target="_blank" rel="noopener">termini d’uso</a>. </>}
            {mancanti.includes('privacy') && <>Ho letto l’<a href={testo('privacy')} target="_blank" rel="noopener">informativa privacy</a>.</>}</span></label>
      </>}
      {!io.maggiorenne && <>
        <label className="acc-spunta"><input type="checkbox" required />
          <span>Ho almeno 18 anni.</span></label>
        <p className="acc-nota" style={{ marginTop: 4, paddingLeft: 34 }}>Quadro serve a gestire la salute di una persona: per farlo devi essere maggiorenne.</p>
      </>}
      {errore && <p role="alert" className="acc-err">{errore}</p>}
      <button className="acc-cta" disabled={invio}>{invio ? 'Salvo…' : nuovo && mancanti.length ? 'Crea il mio account' : 'Continua'}</button>
      <Piede />
    </form>
  );
}

function Dentro({ io, avviso, invitato, onEsci, onIo }: { io: Io; avviso?: string | undefined; invitato: boolean; onEsci: () => void; onIo: (io: Io) => void }) {
  const [seguite, setSeguite] = useState<PersonaSeguita[] | null>(null);
  const [personaId, setPersonaId] = useState<string | null>(() => { try { return localStorage.getItem(ULTIMA); } catch { return null; } });
  const [errore, setErrore] = useState<string>();
  const [mia, setMia] = useState(false);

  const ricarica = useCallback(async () => {
    try { setSeguite(PersonaSeguita.array().parse(await chiama(PersonaSeguita.array(), '/api/persone'))); } catch (x) { setErrore(messaggio(x)); }
  }, []);
  useEffect(() => { void ricarica(); }, [ricarica, avviso]);
  const scegli = (id: string) => { setPersonaId(id); try { localStorage.setItem(ULTIMA, id); } catch { /* resta solo in memoria */ } };

  const persona = seguite?.find((p) => p.id === personaId) ?? seguite?.[0] ?? null;
  const provaLettura = useProvaLettura();
  const pannello = useHash('#/pannello');
  if (pannello) {
    return <Suspense fallback={<p className="acc-sub" aria-live="polite" style={{ padding: 16 }}>Un momento…</p>}>
      <Pannello onChiudi={() => { location.replace('/'); }} />
    </Suspense>;
  }
  if (seguite && persona && provaLettura) {
    return <Suspense fallback={<p className="acc-sub" aria-live="polite" style={{ padding: 16 }}>Un momento…</p>}>
      <ProvaLettura persona={persona} onChiudi={() => { location.hash = ''; }} />
    </Suspense>;
  }
  if (seguite && persona) {
    return <>
      {avviso && <p className="conferma" role="status" style={{ margin: '8px 16px' }}>{avviso}</p>}
      <Quadro key={persona.id} io={io} seguite={seguite} persona={persona} scegliPersona={scegli} ricaricaSeguite={ricarica} esci={onEsci} ioCambiato={onIo} />
    </>;
  }

  /* nessuna persona ancora: «Di chi ti occupi?» (con un invito in arrivo si aspetta che venga accettato) */
  return (
    <Guscio>
      {(seguite === null || invitato) && !errore && <p className="acc-sub" aria-live="polite">Un momento…</p>}
      {seguite?.length === 0 && !invitato && (
        <section>
          <Passi nomi={PASSI} ora={3} />
          <h2 className="tit">Di chi ti occupi?</h2>
          <p className="acc-sub">La persona di cui vuoi tenere in ordine la storia clinica: un genitore, un figlio, te stesso. Potrai aggiungerne altre, e far entrare chi ti aiuta, scheda per scheda.
            Se qualcuno ti ha mandato un invito, apri il suo link.</p>
          {avviso && <p className="acc-err" role="status">{avviso}</p>}
          <ProvaInventata apri={async (id) => { await ricarica(); scegli(id); }} />
          <ModuloPersona dopo={async (p) => { await ricarica(); scegli(p.id); }} />
          <p className="acc-nota" style={{ textAlign: 'center', marginTop: 14 }}><button type="button" className="acc-link" onClick={() => setMia(true)}>Qualcuno ti segue già su Quadro? Trova la tua scheda</button></p>
          {mia && <SchedaMia chiudi={() => setMia(false)} fatto={async (id) => { await ricarica(); scegli(id); }} />}
          <p className="acc-nota" style={{ textAlign: 'center', marginTop: 14 }}>Hai già la sua storia nella vecchia app? Potrai importarla subito dopo.</p>
          <p className="acc-piede"><span>{io.email}</span><button className="acc-link" onClick={onEsci}>Esci</button></p>
        </section>
      )}
      {errore && <p role="alert" className="acc-err">{errore}</p>}
    </Guscio>
  );
}
