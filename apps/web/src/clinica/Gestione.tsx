/*
 * Gestione, a pagina intera (non più finestre sopra il quadro): famiglie e gruppi
 * con le loro persone e chi ne fa parte, inviti, richieste d'aiuto, il tuo account,
 * privacy e consensi. Stessa identità dell'accesso (Bitter, Lexend, corallo-rosa).
 *
 * Il modello (0049): una famiglia è un'etichetta che dice chi c'è; ogni scheda ha la sua lista di chi la vede
 * (ChiVede.tsx). La riga di una persona apre la scheda; chi la vede si apre solo dal suo pulsante.
 */
import { pdfDi } from '../documenti';
import { ElencoGuide, GuidaVista, guidaPrima, titoloGuide } from './Guide';
import { scegliTema, temaScelto, type Tema } from '../tema';
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { tuo, type Consenso, type Famiglia, type Io, type PasskeyMia, type PersonaSeguita, type SchedaInFamiglia, type StatoRiserva, type UltimaLettura } from '@quadro/shared';
import { api, chiama, ErroreRichiesta, messaggio, post } from '../api';
import { z } from 'zod';
import { ModuloPersona } from '../accesso/Persona';
import { Conferma, chiedi } from './Conferma';
import { AccettaRichiesta, ChiVede, Invita, SchedaMia, chiLaVede, invitiMiei, nomeDiChi, schedeDi, tinta } from './ChiVede';
import { ProvaInventata, togliFamigliaProva } from './FamigliaProva';
import * as passkey from '../accesso/passkey';
import '../accesso/accesso.css';
import { Avatar } from './Chi';
import { anni, corto, giornoDi } from './comuni';
import { PermessoScheda } from './Permesso';
import { useScarica } from './Scarica';
import { Tacche } from './Tacche';
import { altroCodice, FoglioCodice, primoCodice } from '../accesso/Riserva';
import { ChiHaVisto } from './ChiHaVisto';
import { CancellaAccount, ConfermaChiSei, RichiesteGestione } from './Decisioni';
import { demoDisponibile } from './demo';
import { VOCI_SEGUE } from './fenotipi';
import { FENOTIPI, type Fenotipo } from '@quadro/shared';

/* nome intero nella colonna dello schermo largo, nome corto nella barra in basso del telefono */
const SEZIONI = [
  ['famiglie', '👥', 'Famiglie e persone', 'Famiglie'],
  ['inviti', '✉️', 'Inviti', 'Inviti'],
  ['richieste', '🙋', 'Richieste', 'Richieste'],
  ['account', '👤', 'Il tuo account', 'Account'],
  ['privacy', '🔒', 'Privacy e consensi', 'Privacy'],
] as const;
export type SezioneGestione = string;   // 'famiglie' | 'inviti' | 'invita:<famiglia>[:<persona>[:lei]]' | 'nuova-persona[:<famiglia>]' | 'chi-vede:<persona>[:<utente>]' | 'nuovo-gruppo' | …

type Props = {
  io: Io; sezione: SezioneGestione; cambia: (s: SezioneGestione) => void; chiudi: () => void;
  seguite: PersonaSeguita[]; persona: PersonaSeguita; scegli: (id: string) => void;
  ricaricaSeguite: () => Promise<void>; esci: () => void; apriScheda: (personaId: string) => void; ioCambiato: (io: Io) => void;
};

const nomeDi = (p: { nome: string; cognome: string }) => `${p.nome} ${p.cognome}`.trim();
const giorni = (iso: string) => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86400000));

export function Gestione(p: Props) {
  const [famiglie, setFamiglie] = useState<Famiglia[] | null>(null);
  const [errore, setErrore] = useState<string>();
  const [avviso, setAvviso] = useState<string>();
  const ricarica = useCallback(async () => {
    try { setFamiglie(await api.famiglie()); setErrore(undefined); } catch (x) { setErrore(messaggio(x)); }
  }, []);
  useEffect(() => { void ricarica(); }, [ricarica]);
  /** dopo ogni modifica: rileggere i gruppi e l'elenco delle persone dell'app */
  const fatto = useCallback(async (testo?: string) => {
    await Promise.all([ricarica(), p.ricaricaSeguite()]);
    setAvviso(testo);
  }, [ricarica, p]);
  const esegui = async (azione: () => Promise<unknown>, testo?: string) => {
    setErrore(undefined); setAvviso(undefined);
    try { await azione(); await fatto(testo); } catch (x) { setErrore(messaggio(x)); }
  };
  useEffect(() => { window.scrollTo({ top: 0 }); }, [p.sezione]);

  const [sez, arg, arg2, arg3] = p.sezione.split(':') as [string, string | undefined, string | undefined, string | undefined];
  const inviti = invitiMiei(famiglie ?? []).length;
  const richieste = schedeDi(famiglie ?? []).reduce((k, x) => k + x.richieste.length, 0);
  const conti: Record<string, number> = { inviti, richieste };
  const attiva = sez === 'permesso' || sez === 'registro' ? 'privacy' : sez === 'guide' || sez === 'prove' ? 'account' : sez === 'accetta' ? 'richieste' : sez === 'scheda-mia' ? 'account' : sez === 'invita' && !arg2 ? 'inviti' : ['invita', 'nuova-persona', 'nuovo-gruppo', 'chi-vede', 'aggiungi'].includes(sez) ? 'famiglie' : sez;
  const c: Comune = { ...p, famiglie: (famiglie ?? []).filter((f) => !f.prova), esegui, fatto, setErrore };

  let corpo: ReactNode;
  if (!famiglie) corpo = <p className="acc-sub">{errore ? '' : 'Carico…'}</p>;
  else if (sez === 'famiglie') corpo = <Famiglie c={c} />;
  else if (sez === 'aggiungi') corpo = <Aggiungi c={c} />;
  else if (sez === 'inviti') corpo = <Inviti c={c} />;
  else if (sez === 'chi-vede') corpo = <><Famiglie c={c} /><ChiVede key={p.sezione} c={c} id={arg ?? ''} sotto={arg2} apriScheda={c.apriScheda} /></>;
  else if (sez === 'invita') corpo = <>{arg2 ? <Famiglie c={c} /> : <Inviti c={c} />}<Invita key={arg3 ?? ''} c={c} famiglia={arg} scheda={arg2} lei={arg3 === 'lei'} /></>;
  else if (sez === 'accetta') corpo = <><Richieste c={c} /><AccettaRichiesta c={c} id={arg ?? ''} /></>;
  else if (sez === 'scheda-mia') corpo = <><Account c={c} /><SchedaMia chiudi={() => p.cambia('account')} fatto={async (id) => { await fatto('La scheda è tua: decidi tu chi la vede'); p.cambia(`chi-vede:${id}`); }} /></>;
  else if (sez === 'richieste') corpo = <Richieste c={c} />;
  else if (sez === 'account') corpo = <Account c={c} />;
  else if (sez === 'privacy') corpo = <Privacy c={c} />;
  else if (sez === 'guide') { const dove = arg ?? '', x = titoloGuide(dove), vai = (v: string) => p.cambia(v ? `guide:${v}` : 'guide');
    corpo = dove ? <><Titolo t={x.t} indietro={() => vai(guidaPrima(dove))} sub={x.s} /><GuidaVista dove={dove} vai={vai} /></>
      : <><Titolo t="Come si fa" indietro={() => p.cambia('account')} sub="Brevi guide, con le schermate e cosa toccare." /><ElencoGuide apri={vai} /></>; }
  else if (sez === 'permesso') { const per = p.seguite.find((x) => x.id === arg);
    corpo = per ? <><Titolo t={`Il permesso di ${per.nome}`} indietro={() => p.cambia('privacy')} sub="La prova del consenso della persona: come l’ha dato, chi può vedere la scheda, i documenti." />
      <PermessoScheda persona={per} io={p.io} fatto={() => fatto()} togli={() => p.cambia(`chi-vede:${per.id}`)} /></> : <Privacy c={c} />; }
  else if (sez === 'registro') { const per = p.seguite.find((x) => x.id === arg);
    corpo = per ? <><Titolo t={`Chi ha visto cosa · ${per.nome}`} indietro={() => p.cambia('privacy')} sub="Ogni lettura e ogni modifica della scheda, con chi e quando." /><ChiHaVisto personaId={per.id} /></> : <Privacy c={c} />; }
  else if (sez === 'prove' && demoDisponibile()) corpo = <ProveSviluppo c={c} />;
  else if (sez === 'nuovo-gruppo') corpo = <NuovoGruppo c={c} />;
  else if (sez === 'nuova-persona') corpo = <NuovaPersonaPagina c={c} famiglia={arg} />;
  else corpo = <Famiglie c={c} />;

  return (
    <div className="acc ges">
      <aside className="ges-nav">
        <div className="ges-nav-alto">
          <span className="acc-logo"><i>Q</i><b>Quadro Clinico</b></span>
          <button type="button" className="ges-torna" onClick={p.chiudi}><span className="ges-torna-lungo">← torna al quadro di </span><span className="ges-torna-corto">‹ Quadro di </span>{p.persona.nome}</button>
        </div>
        <button type="button" className="ges-me" onClick={() => p.cambia('account')}>
          <span className="av" style={{ background: '#8C2F5C' }} aria-hidden="true">{(p.io.nome || p.io.email)[0]!.toUpperCase()}</span>
          <span><b>{p.io.nome || p.io.email.split('@')[0]}</b><small>{p.io.email}</small></span>
        </button>
        <nav className="ges-voci" aria-label="Gestione">
          {SEZIONI.map(([id, ico, eti, corto]) => (
            <button type="button" key={id} aria-current={attiva === id ? 'page' : undefined} onClick={() => { setAvviso(undefined); setErrore(undefined); p.cambia(id); }}>
              <span className="ges-voce"><span className="ges-voce-ico" aria-hidden="true">{ico}</span><span className="ges-voce-lungo">{eti}</span><span className="ges-voce-corto">{corto}</span></span>
              {conti[id] ? <small aria-label={`${conti[id]} da guardare`}>{conti[id]}</small> : null}
            </button>
          ))}
        </nav>
      </aside>
      <main className="ges-main">
        {avviso && <p className="ges-ok" role="status">✓ {avviso}</p>}
        {errore && <p role="alert" className="acc-err">{errore}</p>}
        {corpo}
      </main>
      <Conferma />
    </div>
  );
}

type Comune = Props & {
  famiglie: Famiglia[]; esegui: (a: () => Promise<unknown>, testo?: string) => Promise<void>;
  fatto: (testo?: string) => Promise<void>; setErrore: (e?: string) => void;
};

function Titolo({ t, sub, indietro }: { t: string; sub?: ReactNode; indietro?: () => void }) {
  return <>
    {indietro && <button type="button" className="ges-indietro" onClick={indietro}>‹ indietro</button>}
    <h1 className="tit">{t}</h1>
    {sub && <p className="acc-sub">{sub}</p>}
  </>;
}
function Bottone({ children, primario, ...r }: { children: ReactNode; primario?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`ges-bt${primario ? ' p' : ''}`} {...r}>{children}</button>;
}

/* ================================================================ famiglie */

/** I volti di chi vede una scheda, e la frase che li dice. Tocca: «chi vede questa scheda». */
function ChiGuarda({ c, x, verbo }: { c: Comune; x: SchedaInFamiglia; verbo?: boolean }) {
  const v = chiLaVede(x, c.io.id);
  return <button type="button" className={`pf-chi${v.tono === 'eme' ? ' eme' : ''}`} aria-label={`Chi vede la scheda di ${x.nome}: ${v.t}. Apri gli accessi`} onClick={() => c.cambia(`chi-vede:${x.id}`)}>
    <span className="pf-facce" aria-hidden="true">{v.facce.length ? v.facce.map((a) => <i key={a.utente_id} style={{ background: tinta(a.utente_id, c.io.id) }}>{nomeDiChi(a)[0]!.toUpperCase()}</i>)
      : v.tono === 'eme' ? <b>{v.ico}</b> : <i style={{ background: tinta(c.io.id, c.io.id) }}>{(c.io.nome || c.io.email)[0]!.toUpperCase()}</i>}</span>
    <span>{v.t}</span>{verbo === false ? <span className="pf-v" aria-hidden="true">›</span> : <em>{x.mio === 'titolare' ? 'cambia' : 'vedi'}</em>}</button>;
}

function Famiglie({ c }: { c: Comune }) {
  return <>
    <div className="pf-testa"><h1 className="tit">Famiglie</h1><button type="button" className="pf-link" onClick={() => c.cambia('aggiungi')}>＋ Aggiungi</button></div>
    {c.famiglie.length === 0 && <><p className="acc-sub" style={{ margin: '10px 0 18px' }}>Qui trovi le persone che segui e chi ti aiuta. Comincia aggiungendo qualcuno.</p>
      <button type="button" className="acc-cta" onClick={() => c.cambia('nuova-persona')}>Aggiungi una persona</button></>}
    {c.famiglie.map((f) => <Gruppo key={f.id || 'fuori'} c={c} f={f} />)}
    {c.seguite.some((x) => x.prova) && <section className="pf-blocco" aria-label="Famiglia inventata">
      <div className="pf-testa"><h2 className="tit">Famiglia inventata</h2></div>
      <p className="pf-s">Ada e Leo non esistono: servono per provare. Si toglie da sola dopo 14 giorni.</p>
      <div className="pf-due"><button type="button" className="acc-cta2" onClick={() => { const a = c.seguite.find((x) => x.prova)!; c.scegli(a.id); c.chiudi(); }}>Apri</button>
        <button type="button" className="acc-cta2" onClick={() => void togliFamigliaProva().then(async (si) => { if (!si) return; const v = c.seguite.find((x) => !x.prova); if (c.persona.prova && v) c.scegli(v.id); await c.fatto('Famiglia inventata tolta'); }).catch((x) => c.setErrore(messaggio(x)))}>Togli</button></div>
    </section>}
  </>;
}

/** «Aggiungi»: una scelta sola per volta, dalla più comune. */
function Aggiungi({ c }: { c: Comune }) {
  const mia = c.famiglie.flatMap((f) => f.persone).some((x) => x.mia || x.relazione === 'io');
  return <>
    <Titolo t="Cosa vuoi aggiungere?" indietro={() => c.cambia('famiglie')} />
    <div className="pf-righe">
      <Voce ico="🧓" t="Una persona da seguire" s="un familiare, un amico" apri={() => c.cambia('nuova-persona')} />
      {!mia && <Voce ico="🙂" t="La tua scheda" s="per tenere in ordine la tua salute: scegli «Sono io»" apri={() => c.cambia('nuova-persona')} />}
      {!mia && <Voce ico="🙋" t="Qualcuno ti segue già su Quadro?" s="trova la tua scheda e decidi tu chi la vede" apri={() => c.cambia('scheda-mia')} />}
      <Voce ico="👥" t="Una famiglia" s="per tenere insieme più schede" apri={() => c.cambia('nuovo-gruppo')} />
    </div>
    {!c.seguite.some((x) => x.prova) && <div style={{ marginTop: 22 }}><ProvaInventata apri={async (id) => { await c.fatto(); c.scegli(id); c.chiudi(); }} /></div>}
  </>;
}

function Gruppo({ c, f }: { c: Comune; f: Famiglia }) {
  const [rinomina, setRinomina] = useState<string | null>(null);
  const [scelto, setScelto] = useState<string | null>(null);
  async function salvaNome(ev: FormEvent) {
    ev.preventDefault();
    if (rinomina === null) return;
    await c.esegui(() => api.rinominaFamiglia(f.id, rinomina), 'Nome cambiato');
    setRinomina(null);
  }
  const insieme = (id: string) => f.persone.filter((x) => x.accessi.some((a) => a.utente_id === id)).map((x) => (x.di_utente === id ? 'la sua scheda' : x.mia ? 'la tua' : x.nome));
  const m = f.membri.find((x) => x.utente_id === scelto), inv = f.inviti.find((x) => x.id === scelto);
  const tocca = (id: string) => setScelto((s) => (s === id ? null : id));
  const sonoIo = m?.utente_id === c.io.id, con = m && !sonoIo ? insieme(m.utente_id) : [];
  return (
    <section className="pf-blocco" aria-label={f.nome}>
      {rinomina === null ? <div className="pf-testa"><h2 className="tit">{f.nome}</h2>{f.id && <button type="button" className="pf-link grigio" onClick={() => setRinomina(f.nome)}>Rinomina</button>}</div> : (
        <form onSubmit={salvaNome} className="ges-rinomina">
          <label className="acc-lab" htmlFor={`rin-${f.id}`}>Nome della famiglia</label>
          <input id={`rin-${f.id}`} className="acc-campo" value={rinomina} onChange={(e) => setRinomina(e.target.value)} maxLength={80} required autoFocus />
          <div className="ges-azioni"><button className="ges-bt p">Salva</button><Bottone onClick={() => setRinomina(null)}>Annulla</Bottone></div>
        </form>)}
      {!f.id && <p className="pf-s">Non stanno in nessuna delle tue famiglie.</p>}

      {f.persone.length === 0 ? <p className="pf-s" style={{ marginTop: 10 }}>Qui non vedi nessuna scheda. Se ce ne sono, chi le segue può dartene l’accesso. <button type="button" className="pf-link" onClick={() => c.cambia(`nuova-persona:${f.id}`)}>Aggiungi una persona</button></p>
        : <div className="pf-linea">
          {f.persone.map((x) => {
            const eta = anni(x.nato);
            return <div key={x.id} className="pf-pers">
              {/* la riga apre la scheda, sempre; i permessi stanno solo nella riga dei volti */}
              <button type="button" className="pf-apre" aria-label={`Apri la scheda di ${nomeDi(x)}`} onClick={() => { c.scegli(x.id); c.chiudi(); }}>
                <Avatar id={x.id} nome={x.nome} grande />
                <span className="pf-t"><b className="tit">{nomeDi(x)}</b>
                  <span>{[x.mia ? 'sei tu' : tuo(x.relazione), eta !== null ? `${eta} anni` : ''].filter(Boolean).join(', ') || 'chi è per te: non indicato'}</span>
                  {x.famiglie.length > 1 && <span>anche in {c.famiglie.filter((g) => g.id !== f.id && x.famiglie.includes(g.id)).map((g) => g.nome).join(', ')}</span>}
                  {x.sospesa && <span className="sos-riga-fam">🔒 sospesa dal {corto(x.sospesa.dal.slice(0, 10))}, segnalazione in corso</span>}
                </span><span className="pf-v" aria-hidden="true">›</span></button>
              {!x.sospesa && <ChiGuarda c={c} x={x} />}
              {x.richieste.length > 0 && <button type="button" className="pf-chi req" onClick={() => c.cambia('richieste')}><span className="pf-facce" aria-hidden="true"><b>🙋</b></span><span>{x.richieste.length === 1 ? 'una richiesta da vedere' : `${x.richieste.length} richieste da vedere`}</span><em>apri</em></button>}
            </div>;
          })}
        </div>}

      {f.id && <div className="pf-membri">
        <p className="pf-e">Chi c’è in famiglia</p>
        <div className="pf-volti">
          {f.membri.map((y) => <button key={y.utente_id} type="button" aria-expanded={scelto === y.utente_id} onClick={() => tocca(y.utente_id)}>
            <span className="av" style={{ background: tinta(y.utente_id, c.io.id) }} aria-hidden="true">{nomeDiChi(y)[0]!.toUpperCase()}</span><span>{y.utente_id === c.io.id ? 'Tu' : nomeDiChi(y).split(' ')[0]}</span></button>)}
          {f.inviti.map((i) => <button key={i.id} type="button" className="attesa" aria-expanded={scelto === i.id} aria-label={`${i.email}, invitato`} onClick={() => tocca(i.id)}>
            <span className="av" aria-hidden="true">{i.email[0]!.toUpperCase()}</span><span>invitato</span></button>)}
          {f.invito_io && <button type="button" className="piu" onClick={() => c.cambia(`invita:${f.id}`)}><span className="av" aria-hidden="true">＋</span><span>Invita</span></button>}
        </div>
        {m && <div className="pf-det"><b>{nomeDiChi(m)}{sonoIo ? ' (tu)' : ''}</b>
          <p className="pf-s">{[m.email, sonoIo ? '' : con.length ? `vede ${con.join(', ')}` : f.persone.length > 0 && f.persone.every((x) => x.mio !== 'emergenze') ? 'non vede nessuna delle schede che vedi tu' : ''].filter(Boolean).join(': ')}</p>
          {(sonoIo || f.invito_io) && <button type="button" className="pf-link male" onClick={() => void chiedi(sonoIo ? `Uscire da «${f.nome}»?` : `Togliere ${nomeDiChi(m)} da «${f.nome}»?`,
            `È solo l’elenco di chi c’è: ${sonoIo ? 'le schede che vedi continui a vederle' : 'le schede che vede continua a vederle. Per toglierne una, tocca «cambia» sotto la scheda'}.`, { si: sonoIo ? 'Esci' : 'Togli', rosso: true })
            .then((si) => { if (si) void c.esegui(() => api.togliDallaFamiglia(f.id, m.utente_id), sonoIo ? `Sei uscito da «${f.nome}»` : `${nomeDiChi(m)} non è più in famiglia`); })}>{sonoIo ? 'Esci dalla famiglia' : 'Togli dalla famiglia'}</button>}</div>}
        {inv && <div className="pf-det"><Invitato c={c} i={{ ...inv, famiglia: '' }} /></div>}
      </div>}
    </section>
  );
}

/* ================================================================== inviti */

/** Un invito che aspetta: chi, cosa vedrà, quanti giorni restano (in tacche). */
function Invitato({ c, i }: { c: Comune; i: ReturnType<typeof invitiMiei>[number] }) {
  const restano = Math.min(7, giorni(i.scade)), sue = i.schede.map((id) => schedeDi(c.famiglie).find((x) => x.id === id)).filter((x): x is SchedaInFamiglia => Boolean(x));
  return <div className="pf-inv">
    <span className="av pf-vuoto" aria-hidden="true">{i.email[0]!.toUpperCase()}</span>
    <div>
      <b>{i.email}</b>
      <p className="pf-s">{i.famiglia ? `entra in ${i.famiglia}` : `invitato il ${corto(giornoDi(i.creato))}`}</p>
      <p className="pf-vedra">{sue.length ? <><span className="pf-s">Vedrà</span>{sue.map((x) => <span key={x.id}><Avatar id={x.id} nome={x.nome} />{x.nome}</span>)}</> : <span className="pf-s">Nessuna scheda, per ora</span>}</p>
      <Tacche n={restano} da={7 - restano} di={7} tono="oro" dice={`Restano ${restano} giorni su 7`} />
      <div className="pf-testa"><span className="pf-s">{restano === 1 ? 'scade domani' : restano ? `scade tra ${restano} giorni` : 'scade oggi'}</span>
        <button type="button" className="pf-link male" onClick={() => void c.esegui(() => api.revocaInvito(i.id), 'Invito annullato')}>Annulla</button></div>
    </div>
  </div>;
}

function Inviti({ c }: { c: Comune }) {
  const posso = c.famiglie.some((f) => f.invito_io) || schedeDi(c.famiglie).some((x) => x.far_entrare === 'si');
  const aperti = invitiMiei(c.famiglie);
  return <>
    <Titolo t="Inviti" sub="Chi inviti entra solo con quell’email, e vede solo le schede che scegli." />
    {posso ? <button type="button" className="acc-cta" onClick={() => c.cambia('invita')}>Invita qualcuno</button>
      : <p className="acc-sub">Per invitare devi essere delegato di almeno una scheda.</p>}
    <div className="pf-elenco">
      {aperti.length === 0 ? <p className="pf-s">Nessun invito in attesa.</p> : aperti.map((i) => <Invitato key={i.id} c={c} i={i} />)}
    </div>
  </>;
}

/* =============================================================== richieste */

const Freccia = () => <svg aria-hidden="true" width="58" height="16" viewBox="0 0 58 16" fill="none" stroke="var(--a-accento)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8h50M46 2l7 6-7 6" /></svg>;
function Richieste({ c }: { c: Comune }) {
  const tutte = schedeDi(c.famiglie).flatMap((x) => x.richieste.map((r) => ({ ...r, x })));
  const riga = (r: (typeof tutte)[number]) => {
    const lui = r.x.sesso === 'F' ? 'lei' : 'lui', sua = r.x.mia ? 'la tua scheda' : `la scheda di ${r.x.nome}`;
    return <section key={r.id} className="pf-req" aria-label={`Richiesta di ${nomeDiChi(r)}`}>
      <div className="pf-verso"><span className="av" style={{ background: '#6B4FA0' }} aria-hidden="true">{nomeDiChi(r)[0]!.toUpperCase()}</span>{r.e_lei ? <span className="pf-ug" aria-hidden="true">=</span> : <Freccia />}<Avatar id={r.x.id} nome={r.x.nome} grande /></div>
      <h2 className="tit">{r.e_lei ? `${nomeDiChi(r)} dice di essere ${nomeDi(r.x)}` : r.proposta_da ? `${r.proposta_da} propone di far vedere ${sua} a ${nomeDiChi(r)}` : `${nomeDiChi(r)} vorrebbe vedere ${sua}`}</h2>
      <p className="pf-s">{r.email}, dal {corto(giornoDi(r.creato))}. {r.e_lei ? `Conferma solo se sei sicuro che l’indirizzo è suo: da quel momento decide ${lui} chi vede la scheda, anche su di te.`
        : r.proposta_da ? 'Finché non decidi non vede niente.' : `Ha aggiunto ${r.persona}, con lo stesso codice fiscale. Finché non decidi non vede niente e non sa niente.`}</p>
      <div className="pf-due largo">{r.e_lei ? <button type="button" className="acc-cta" onClick={() => void chiedi(`È ${r.x.nome}?`, `${r.email} diventa titolare della scheda di ${r.x.nome}: la vede tutta e decide chi la vede. Tu resti, finché lo vuole.`, { si: `Sì, è ${r.x.nome}` })
        .then((si) => { if (si) void c.esegui(() => api.accettaRichiesta(r.id), `${r.x.nome} ora decide sulla sua scheda`); })}>È {lui}</button>
        : <button type="button" className="acc-cta" onClick={() => c.cambia(`accetta:${r.id}`)}>Scegli cosa può fare</button>}
        <button type="button" className="acc-cta2" onClick={() => void c.esegui(() => api.ignoraRichiesta(r.id), 'Richiesta ignorata')}>{r.e_lei ? 'Non è' : 'Ignora'}</button></div>
    </section>;
  };
  return <>
    <Titolo t="Richieste" />
    {tutte.length === 0 && <p className="acc-sub">Nessuno chiede di entrare nelle schede che segui.</p>}
    {[...tutte.filter((r) => r.e_lei), ...tutte.filter((r) => !r.e_lei)].map(riga)}
    <RichiesteGestione esci={() => c.cambia('famiglie')} />
  </>;
}

/* ================================================================= account */

/** Una riga che porta altrove: icona, nome, una spiegazione. */
function Voce({ ico, t, s, apri, dx }: { ico: ReactNode; t: string; s?: string; apri?: () => void; dx?: ReactNode }) {
  const d = <><span className="pf-ico" aria-hidden="true">{ico}</span><span className="pf-t"><b>{t}</b>{s && <span>{s}</span>}</span>{dx ?? (apri && <span className="pf-v" aria-hidden="true">›</span>)}</>;
  return apri ? <button type="button" className="pf-voce" onClick={apri}>{d}</button> : <div className="pf-voce">{d}</div>;
}

/** Chiaro o scuro: la scelta vale su questo dispositivo. */
function Aspetto() {
  const [t, setT] = useState<Tema>(temaScelto);
  return <Voce ico={t === 'scuro' ? '🌙' : '☀️'} t="Aspetto" dx={<span className="pf-seg" role="group" aria-label="Aspetto">
    {(['chiaro', 'scuro'] as const).map((k) => <button key={k} type="button" aria-pressed={t === k} onClick={() => { scegliTema(k); setT(k); }}>{k === 'chiaro' ? 'Chiaro' : 'Scuro'}</button>)}</span>} />;
}

function Account({ c }: { c: Comune }) {
  const [nome, setNome] = useState<string | null>(null);
  const [amm, setAmm] = useState(false);
  useEffect(() => { void fetch('/api/ammessi/io', { credentials: 'same-origin' }).then((r) => r.json()).then((x: { amministratore?: boolean }) => setAmm(Boolean(x.amministratore))).catch(() => undefined); }, []);
  const profilo = c.famiglie.flatMap((f) => f.persone).find((x) => x.mia || x.relazione === 'io');
  async function salva(ev: FormEvent) {
    ev.preventDefault();
    if (nome === null) return;
    try { c.ioCambiato(await api.mioNome(nome.trim())); setNome(null); await c.fatto('Nome salvato'); } catch (x) { c.setErrore(messaggio(x)); }
  }
  return <>
    {nome === null ? <div className="pf-io">
      <span className="av" style={{ background: '#8C2F5C' }} aria-hidden="true">{(c.io.nome || c.io.email)[0]!.toUpperCase()}</span>
      <span className="pf-t"><h1 className="tit">{c.io.nome || 'Il tuo account'}</h1><span>{c.io.email}</span></span>
      <button type="button" className="pf-link" onClick={() => setNome(c.io.nome)}>Modifica</button>
    </div> : <form onSubmit={salva} className="ges-rinomina">
      <label className="acc-lab" htmlFor="acc-nome">Come ti chiami</label>
      <input id="acc-nome" className="acc-campo" value={nome} onChange={(e) => setNome(e.target.value)} required maxLength={80} autoComplete="name" autoFocus />
      <div className="ges-azioni"><button className="ges-bt p">Salva</button><Bottone onClick={() => setNome(null)}>Annulla</Bottone></div>
    </form>}

    <Dispositivi c={c} />

    <h2 className="tit pf-h">La tua salute</h2>
    <div className="pf-righe">
      {profilo ? <Voce ico="🙂" t={nomeDi(profilo)} s="la tua scheda" apri={() => { c.scegli(profilo.id); c.chiudi(); }} /> : <>
        <Voce ico="🙂" t="Tieni in ordine anche la tua salute" s="aggiungi te stesso, scegliendo «Sono io»" apri={() => c.cambia('nuova-persona')} />
        <Voce ico="🙋" t="Qualcuno ti segue già su Quadro?" s="trova la tua scheda e decidi tu chi la vede" apri={() => c.cambia('scheda-mia')} /></>}
    </div>

    <h2 className="tit pf-h">L’app</h2>
    <div className="pf-righe">
      <Aspetto />
      <Voce ico="❓" t="Come si fa" s="brevi guide, con le schermate" apri={() => c.cambia('guide')} />
      {amm && <Voce ico="🛡️" t="Pannello di Quadro" s="uso, utenti, service desk, sistema" apri={() => { location.replace('/?pannello#/pannello'); /* ricarica: l'app non riscrive l'indirizzo */ }} />}
      {demoDisponibile() && <Voce ico="🧪" t="Solo per provare" s="profili inventati, registrazione da capo; non c’è in produzione" apri={() => c.cambia('prove')} />}
      <Voce ico="🚪" t="Esci" s="anche per entrare con un’altra email" apri={c.esci} />
    </div>
    <CancellaAccount />
  </>;
}

/** 19 · blocco 9: solo per chi amministra Quadro. Chi entra nella prova: si aggiunge un'email e parte l'invito. */
export function Ammessi() {
  const Riga = z.object({ email: z.string(), aggiunto: z.string(), usato: z.string().nullable() });
  const [lista, setLista] = useState<z.infer<typeof Riga>[] | null>(null);
  const [email, setEmail] = useState('');
  const [errore, setErrore] = useState('');
  const [ok, setOk] = useState('');
  const carica = useCallback(async () => { try { setLista(await chiama(z.array(Riga), '/api/ammessi')); } catch { setLista(null); } }, []);
  useEffect(() => { void carica(); }, [carica]);
  if (!lista) return null;   // chi non amministra non vede niente
  const fai = async (f: () => Promise<unknown>, testo: string) => { setErrore(''); setOk(''); try { await f(); setOk(testo); setEmail(''); await carica(); } catch (x) { setErrore(messaggio(x)); } };
  return <>
    <p className="ges-sez">Chi entra nella prova</p>
    <p className="ges-nota">Quadro è su invito: entra chi è invitato in una famiglia o chi aggiungi qui. Aggiungendo un’email parte un invito, senza dati di nessuno.</p>
    <form className="ges-rinomina" onSubmit={(e) => { e.preventDefault(); void fai(() => chiama(z.unknown(), '/api/ammessi', post({ email })), `Invito mandato a ${email.trim().toLowerCase()}`); }}>
      <label className="acc-lab" htmlFor="amm-email">Email da invitare</label>
      <input id="amm-email" className="acc-campo" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nome@esempio.it" required />
      <div className="ges-azioni"><button className="ges-bt p">Invita alla prova</button></div>
    </form>
    {ok && <p className="ges-ok" role="status">✓ {ok}</p>}
    {errore && <p className="acc-err" role="alert">{errore}</p>}
    <div className="ges-righe">
      {lista.length === 0 && <p className="ges-vuoto">Nessuno, per ora.</p>}
      {lista.map((x) => <div key={x.email} className="ges-riga"><span className="ges-ico" aria-hidden="true">{x.usato ? '✅' : '✉️'}</span>
        <span className="ges-t"><b>{x.email}</b><span>{x.usato ? `entrato il ${corto(giornoDi(x.usato))}` : `invitato il ${corto(giornoDi(x.aggiunto))} · non ancora entrato`}</span></span>
        {!x.usato && <span className="ges-dx"><button type="button" className="ges-togli" onClick={() => void fai(() => chiama(z.unknown(), '/api/ammessi/togli', post({ email: x.email })), 'Invito tolto')}>togli</button></span>}
      </div>)}
    </div>
  </>;
}

/** Termini §4.5 (mockup Sos1, Sos4): solo per chi amministra Quadro. Si trova la scheda dal codice fiscale della
 *  segnalazione, senza vederne nome né dati; si sospende, si riattiva o si cancella con il riferimento della richiesta. */
const MOTIVI_SOSP = [
  ['consenso_negato', '✋', 'La persona dice di non aver dato il permesso', ''],
  ['conflitto', '⚖️', 'Conflitto fra familiari', ''],
  ['rappresentante', '🏛️', 'Dubbio sul rappresentante legale', 'nomina scaduta o senza poteri sulla salute'],
] as const;
/** «Con un documento»: visto il documento fuori dall'app, la scheda passa al suo titolare. Serve un account già aperto. */
function Riconosci({ personaId, fai }: { personaId: string; fai: (f: () => Promise<unknown>, testo: string) => Promise<void> }) {
  const [email, setEmail] = useState(''), [rif, setRif] = useState('');
  return <form onSubmit={(e) => { e.preventDefault(); void fai(() => chiama(z.unknown(), '/api/amministrazione/riconosci', post({ persona_id: personaId, email, riferimento: rif })), 'La scheda è passata al suo titolare: i delegati sono avvisati'); }}>
    <p className="ges-sez">La persona ha dimostrato che è la sua scheda</p>
    <p className="ges-nota">Solo dopo aver visto un documento. Da quel momento decide lei chi la vede.</p>
    <label className="acc-lab" htmlFor="ric-email">Email del suo account</label>
    <input id="ric-email" className="acc-campo" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
    <label className="acc-lab" htmlFor="ric-rif">Riferimento della richiesta</label>
    <input id="ric-rif" className="acc-campo" value={rif} onChange={(e) => setRif(e.target.value)} placeholder="carta d’identità vista il 18/12" required minLength={3} maxLength={200} />
    <div className="ges-azioni"><button className="ges-bt">È la sua scheda</button></div>
  </form>;
}
/** Una nomina finita, o un rappresentante tolto dalla scheda: visto l'atto, smette di decidere chi entra. */
function TogliRappresentante({ personaId, fai }: { personaId: string; fai: (f: () => Promise<unknown>, testo: string) => Promise<void> }) {
  const [email, setEmail] = useState(''), [rif, setRif] = useState('');
  return <form onSubmit={(e) => { e.preventDefault(); void fai(() => chiama(z.unknown(), '/api/amministrazione/rappresentanti/togli', post({ persona_id: personaId, email, riferimento: rif })), 'Non la rappresenta più: i delegati sono avvisati'); }}>
    <p className="ges-sez">Chi la rappresentava per legge non la rappresenta più</p>
    <p className="ges-nota">Solo dopo aver visto l’atto. Deve restarne almeno un altro.</p>
    <label className="acc-lab" htmlFor="rap-email">Email del rappresentante da togliere</label>
    <input id="rap-email" className="acc-campo" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
    <label className="acc-lab" htmlFor="rap-rif">Riferimento dell’atto</label>
    <input id="rap-rif" className="acc-campo" value={rif} onChange={(e) => setRif(e.target.value)} placeholder="decreto di revoca visto il 18/12" required minLength={3} maxLength={200} />
    <div className="ges-azioni"><button className="ges-bt">Non la rappresenta più</button></div>
  </form>;
}
const METODO: Record<string, string> = { account: 'con una spunta', firma_grafica: 'firmato col dito', modulo_caricato: 'con modulo caricato', otp_email: 'confermato via email', dimostrativo: 'dimostrativo' };
export function Sospensioni() {
  const Aperta = z.object({ id: z.string(), persona_id: z.string(), motivo: z.string(), riferimento: z.string(), dal: z.string() });
  const Trovata = z.object({ persona_id: z.string(), creato: z.string(), stato: z.string(), responsabili: z.number(), consenso: z.string().nullable(), sospesa_dal: z.string().nullable() });
  const [aperte, setAperte] = useState<z.infer<typeof Aperta>[] | null>(null);
  const [cf, setCf] = useState('');
  const [trovate, setTrovate] = useState<z.infer<typeof Trovata>[] | null>(null);
  const [scelta, setScelta] = useState<string | null>(null);
  const [motivo, setMotivo] = useState<string | null>(null);
  const [rif, setRif] = useState('');
  const [chiudi, setChiudi] = useState<{ id: string; rif: string } | null>(null);
  const [errore, setErrore] = useState('');
  const [ok, setOk] = useState('');
  const carica = useCallback(async () => { try { setAperte(await chiama(z.array(Aperta), '/api/amministrazione/sospensioni')); } catch { setAperte(null); } }, []);
  useEffect(() => { void carica(); }, [carica]);
  if (!aperte) return null;   // chi non amministra non vede niente
  const fai = async (f: () => Promise<unknown>, testo: string) => {
    setErrore(''); setOk('');
    try { await f(); setOk(testo); setTrovate(null); setScelta(null); setMotivo(null); setRif(''); setCf(''); setChiudi(null); await carica(); } catch (x) { setErrore(messaggio(x)); }
  };
  const giorni = (d: string) => Math.max(0, Math.floor((Date.now() - Date.parse(d)) / 86_400_000));
  return <>
    <p className="ges-sez">Schede sospese</p>
    <div className="ges-righe">
      {aperte.length === 0 && <p className="ges-vuoto">Nessuna, per ora.</p>}
      {aperte.map((x) => <div key={x.id} className="ges-riga" style={{ flexWrap: 'wrap' }}>
        <span className="ges-ico" aria-hidden="true">🔒</span>
        <span className="ges-t"><b>Sospesa da {giorni(x.dal)} giorni</b><span>{MOTIVI_SOSP.find((m) => m[0] === x.motivo)?.[2]} · {x.riferimento}</span></span>
        {chiudi?.id === x.id ? <form style={{ width: '100%' }} onSubmit={(e) => { e.preventDefault(); void fai(() => chiama(z.unknown(), `/api/amministrazione/sospensioni/${x.id}/cancella`, post({ riferimento: chiudi.rif })), 'Scheda cancellata'); }}>
          <label className="acc-lab" htmlFor={`rif-${x.id}`}>Riferimento della richiesta di cancellazione</label>
          <input id={`rif-${x.id}`} className="acc-campo" value={chiudi.rif} onChange={(e) => setChiudi({ id: x.id, rif: e.target.value })} placeholder="Modulo C firmato, 15/12" required minLength={3} />
          <div className="ges-azioni"><button className="ges-bt" type="button" onClick={() => setChiudi(null)}>Annulla</button><button className="ges-bt p">Cancella la scheda</button></div>
        </form> : <span className="ges-azioni ges-dx">
          <button type="button" className="ges-bt p" onClick={() => void fai(() => chiama(z.unknown(), `/api/amministrazione/sospensioni/${x.id}/riattiva`, post({})), 'Scheda riattivata: i delegati sono avvisati')}>Riattiva</button>
          <button type="button" className="ges-bt" onClick={() => setChiudi({ id: x.id, rif: '' })}>Cancella…</button>
        </span>}
      </div>)}
    </div>
    <p className="ges-sez">Sospendi una scheda</p>
    <p className="ges-nota">Dal codice fiscale della segnalazione. Non vedi nome, documenti né dati: solo quanto serve a capire che è quella giusta. La ricerca va nel registro.</p>
    <form className="ges-rinomina" onSubmit={(e) => { e.preventDefault(); setErrore(''); setOk(''); chiama(z.array(Trovata), '/api/amministrazione/schede/cerca', post({ codice_fiscale: cf })).then((r) => { setTrovate(r); setScelta(r.length === 1 ? r[0]!.persona_id : null); }).catch((x) => setErrore(messaggio(x))); }}>
      <label className="acc-lab" htmlFor="sos-cf">Codice fiscale</label>
      <input id="sos-cf" className="acc-campo" value={cf} onChange={(e) => setCf(e.target.value.toUpperCase())} maxLength={16} autoCapitalize="characters" required />
      <div className="ges-azioni"><button className="ges-bt">Cerca</button></div>
    </form>
    {trovate && <div className="ges-righe">
      {trovate.length === 0 && <p className="ges-vuoto">Nessuna scheda con questo codice fiscale.</p>}
      {trovate.map((t) => <button key={t.persona_id} type="button" className="ges-riga" aria-pressed={scelta === t.persona_id} disabled={Boolean(t.sospesa_dal)} onClick={() => setScelta(t.persona_id)}>
        <span className="ges-ico" aria-hidden="true">{scelta === t.persona_id ? '✅' : '📁'}</span>
        <span className="ges-t"><b>Una scheda{t.sospesa_dal ? ' · già sospesa' : ''}</b><span>con {t.responsabili} {t.responsabili === 1 ? 'delegato' : 'delegati'} · creata il {corto(giornoDi(t.creato))} · {t.consenso ? `permesso ${METODO[t.consenso] ?? t.consenso}` : 'senza permesso registrato'}</span></span>
      </button>)}
    </div>}
    {scelta && <Riconosci personaId={scelta} fai={fai} />}
    {scelta && <TogliRappresentante personaId={scelta} fai={fai} />}
    {scelta && <form onSubmit={(e) => { e.preventDefault(); if (motivo) void fai(() => chiama(z.unknown(), '/api/amministrazione/sospensioni', post({ persona_id: scelta, motivo, riferimento: rif })), 'Scheda sospesa: i delegati ricevono subito l’avviso'); }}>
      <p className="ges-sez">Perché</p>
      <div className="ges-righe">
        {MOTIVI_SOSP.map(([id, ico, t, sotto]) => <button key={id} type="button" className="ges-riga" aria-pressed={motivo === id} onClick={() => setMotivo(id)}>
          <span className="ges-ico" aria-hidden="true">{motivo === id ? '✅' : ico}</span><span className="ges-t"><b>{t}</b>{sotto && <span>{sotto}</span>}</span>
        </button>)}
      </div>
      <label className="acc-lab" htmlFor="sos-rif">Riferimento della segnalazione</label>
      <input id="sos-rif" className="acc-campo" value={rif} onChange={(e) => setRif(e.target.value)} placeholder="email del 14/12 a supporto@" required minLength={3} maxLength={200} />
      <div className="ges-azioni"><button className="ges-bt p" disabled={!motivo}>Sospendi</button></div>
    </form>}
    {ok && <p className="ges-ok" role="status">✓ {ok}</p>}
    {errore && <p className="acc-err" role="alert">{errore}</p>}
  </>;
}

/** Vale già per confermare le azioni importanti? Una aggiunta a chi ne ha un'altra aspetta 7 giorni (chi amministra: a pannello aperto). */
const vale = (p: PasskeyMia) => Boolean(p.conferma_dal && Date.parse(p.conferma_dal) <= Date.now());
const quandoVale = (p: PasskeyMia) => (p.conferma_dal ? `Per confermare le azioni importanti vale dal ${corto(giornoDi(p.conferma_dal))}` : 'Non apre il pannello: toglila e aggiungila con il pannello aperto');
/** Face ID, Touch ID, impronte: i dispositivi da cui si entra senza codice. */
function Dispositivi({ c }: { c: Comune }) {
  const [lista, setLista] = useState<PasskeyMia[] | null>(null);
  const [rinomina, setRinomina] = useState<{ id: string; nome: string } | null>(null);
  const [invio, setInvio] = useState(false);
  const [daTogliere, setDaTogliere] = useState<PasskeyMia | null>(null);
  const sblocco = passkey.nomeSblocco();
  const qui = passkey.idQui();
  const ricarica = useCallback(async () => { try { setLista(await api.passkey()); } catch (x) { c.setErrore(messaggio(x)); } }, [c]);
  useEffect(() => { void ricarica(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const attivaQui = lista !== null && passkey.supportata() && !lista.some((p) => p.id === qui);
  const ico = (n: string) => (/iPhone|Android|iPad/i.test(n) ? '📱' : /Mac|Windows|Linux|Chromebook/i.test(n) ? '💻' : '🔑');

  async function attiva() {
    setInvio(true); c.setErrore(undefined);
    try { const p = await passkey.attiva(); await ricarica(); const k = await primoCodice(); if (k) setCodice(k); await c.fatto(vale(p) ? `${sblocco} attivo su «${p.nome}»` : `${sblocco} attivo su «${p.nome}» per entrare. ${quandoVale(p)}`); }
    catch (x) { if (!passkey.annullato(x)) c.setErrore(x instanceof Error && 'stato' in x ? x.message : `Non sono riuscito ad attivare ${sblocco} su questo dispositivo.`); }
    finally { setInvio(false); }
  }
  async function salvaNome(ev: FormEvent) {
    ev.preventDefault();
    if (!rinomina) return;
    try { await api.rinominaPasskey(rinomina.id, rinomina.nome); setRinomina(null); await ricarica(); } catch (x) { c.setErrore(messaggio(x)); }
  }
  async function togli(p: PasskeyMia) {
    if (!(await chiedi(`Togliere «${p.nome}»?`, 'Da lì si entrerà di nuovo con il codice via email.', { si: 'Togli', rosso: true }))) return;
    try { await tolta(p); }
    catch (x) { if (x instanceof ErroreRichiesta && x.stato === 403) setDaTogliere(p); else c.setErrore(messaggio(x)); }
  }
  /** Una passkey di più di 7 giorni si toglie confermando con una passkey: chi ha rubato solo l'email non ci riesce. */
  async function tolta(p: PasskeyMia, prova?: unknown) {
    await api.togliPasskey(p.id, prova);
    if (p.id === qui) passkey.dimenticaQui();
    setDaTogliere(null);
    await ricarica(); await c.fatto(`«${p.nome}» tolto`);
  }
  const [aperto, setAperto] = useState<string | null>(null);
  const [riserva, setRiserva] = useState<StatoRiserva | null>(null);
  const [codice, setCodice] = useState<string | null>(null);
  const leggiRiserva = useCallback(async () => { try { setRiserva(await api.riserva()); } catch { /* la riga non si mostra */ } }, []);
  useEffect(() => { void leggiRiserva(); }, [leggiRiserva, lista]);
  async function nuovoCodice() {
    const c_e = Boolean(riserva?.creato);
    if (!(await chiedi(c_e ? 'Rifare il codice di riserva?' : 'Creare il codice di riserva?',
      (c_e ? 'Quello che hai salvato smette di valere subito. Rifallo solo se l’hai perso o se qualcuno l’ha visto.\n\n' : 'Serve a rientrare subito se perdi il telefono. Senza, dovresti aspettare 3 giorni.\n\n')
      + `Ti chiediamo ${sblocco}, poi il codice compare una volta sola: tieni pronto il posto dove salvarlo.`,
      { si: c_e ? 'Rifai il codice' : 'Crea il codice', rosso: c_e }))) return;
    try { setCodice(await altroCodice()); } catch (x) { if (!passkey.annullato(x)) c.setErrore(messaggio(x)); }
  }
  const conPasskey = Boolean(lista?.length);
  return <>
    {codice && <FoglioCodice codice={codice} fatto={() => { setCodice(null); void leggiRiserva(); }} />}
    <h2 className="tit pf-h">Come entri</h2>
    <div className="pf-porte">
      {lista?.map((p) => rinomina?.id === p.id ? (
        <form key={p.id} onSubmit={salvaNome} className="ges-rinomina" style={{ padding: '12px 0' }}>
          <label className="acc-lab" htmlFor={`pk-${p.id}`}>Nome del dispositivo</label>
          <input id={`pk-${p.id}`} className="acc-campo" value={rinomina.nome} onChange={(e) => setRinomina({ ...rinomina, nome: e.target.value })} maxLength={60} required autoFocus />
          <div className="ges-azioni"><button className="ges-bt p">Salva</button><Bottone onClick={() => setRinomina(null)}>Annulla</Bottone></div>
        </form>
      ) : <div key={p.id} className="pf-porta">
        <button type="button" className="pf-voce" aria-expanded={aperto === p.id} onClick={() => setAperto((a) => (a === p.id ? null : p.id))}>
          <span className="pf-tondo" aria-hidden="true">{ico(p.nome)}</span>
          <span className="pf-t"><b>{p.nome}</b><span>{[p.id === qui ? 'questo dispositivo' : '', p.ultimo_uso ? `usato il ${corto(giornoDi(p.ultimo_uso))}` : `attivo dal ${corto(giornoDi(p.creata))}`].filter(Boolean).join(', ')}</span>
            {!vale(p) && <span>{quandoVale(p)}</span>}</span>
          <span className="pf-v" aria-hidden="true">{aperto === p.id ? '⌃' : '⌄'}</span></button>
        {aperto === p.id && <div className="pf-sotto">
          <p className="pf-s">Attivato il {corto(giornoDi(p.creata))}{p.sincronizzata ? ', vale anche sui tuoi altri dispositivi con lo stesso account' : ''}.</p>
          <button type="button" className="pf-link" onClick={() => setRinomina({ id: p.id, nome: p.nome })}>Cambia nome</button><button type="button" className="pf-link male" onClick={() => void togli(p)}>Togli</button></div>}
      </div>)}
      {attivaQui && <div className="pf-porta spenta"><button type="button" className="pf-voce" disabled={invio} onClick={() => void attiva()}><span className="pf-tondo" aria-hidden="true">🔐</span>
        <span className="pf-t"><b>{invio ? 'Aspetto lo sblocco…' : `Attiva ${sblocco} su questo dispositivo`}</b><span>entri con un tocco, e chi legge la tua posta no</span></span><span className="pf-v" aria-hidden="true">›</span></button></div>}
      <div className="pf-porta"><div className="pf-voce"><span className="pf-tondo" aria-hidden="true">✉️</span>
        <span className="pf-t"><b>Codice via email</b><span>{(riserva ? riserva.ha_passkey : conPasskey) ? 'da un dispositivo nuovo serve anche la tua conferma' : 'un codice nuovo ogni volta, valido 10 minuti'}</span></span></div></div>
      {riserva?.ha_passkey && <div className={`pf-porta${riserva.creato ? '' : ' spenta'}`}><button type="button" className="pf-voce" onClick={() => void nuovoCodice()}><span className="pf-tondo" aria-hidden="true">🗝️</span>
        <span className="pf-t"><b>Codice di riserva</b><span>{riserva.creato ? `creato il ${corto(giornoDi(riserva.creato))}. Se l’hai perso, fanne un altro` : 'non ce l’hai: serve se perdi il telefono'}</span></span>
        <em className={riserva.creato ? 'quieto' : undefined}>{riserva.creato ? 'rifai' : 'crea'}</em></button></div>}
    </div>
    {daTogliere && <div style={{ marginTop: 12 }}><p className="pf-s">Per togliere «{daTogliere.nome}» conferma che sei tu, con una passkey che usi già. Se le hai perse tutte, attivane una nuova qui: dopo 7 giorni potrai togliere quella vecchia.</p>
      <ConfermaChiSei perche="passkey" etichetta="Togli" pronto={(p) => tolta(daTogliere, p)} />
      <Bottone onClick={() => setDaTogliere(null)}>Annulla</Bottone></div>}
    <p className="pf-s" style={{ marginTop: 12 }}>Ogni volta che aggiungi o togli un dispositivo ti arriva un’email.</p>
  </>;
}

/* ================================================================= privacy */

const NOMI_CONSENSO: Record<string, string> = { termini: "Termini d'uso", privacy: 'Informativa privacy', dati_salute: 'Dati di salute di una persona', ai_estrazione: 'Trascrizione dei referti con AI', rappresentanza: 'Rappresentanza legale' };
const quandoLetta = (t: string) => `${corto(giornoDi(t)) === corto(giornoDi(new Date().toISOString())) ? 'oggi' : `il ${corto(giornoDi(t))}`} alle ${new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`;
function Privacy({ c }: { c: Comune }) {
  const [consensi, setConsensi] = useState<Consenso[] | null>(null);
  const [letture, setLetture] = useState<Map<string, UltimaLettura> | null>(null);
  const [mostra, setMostra] = useState(false);
  const zip = useScarica(c.seguite);
  useEffect(() => { api.consensi().then(setConsensi).catch(() => setConsensi([])); api.ultimeLetture().then((l) => setLetture(new Map(l.map((x) => [x.persona_id, x])))).catch(() => undefined); }, []);
  const schede = useMemo(() => new Map(c.famiglie.flatMap((f) => f.persone).map((x) => [x.id, x])), [c.famiglie]);
  const riga = (ico: string, t: string, apri: () => void, fermo = false) => <button type="button" className="pf-chi" disabled={fermo} onClick={apri}><span className="pf-facce" aria-hidden="true"><b>{ico}</b></span><span>{t}</span><span className="pf-v" aria-hidden="true">›</span></button>;
  return <>
    <Titolo t="Privacy" sub="I dati restano in Europa. Ogni lettura resta scritta." />
    {zip.stato && <p className="ges-ok" role="status">{zip.stato}</p>}
    {zip.errore && <p className="acc-err" role="alert">{zip.errore}</p>}
    <div className="pf-elenco">
      {c.seguite.filter((x) => x.ruolo === 'titolare').map((x) => {
        const s = schede.get(x.id), l = letture?.get(x.id), manca = x.stato === 'bozza' || x.consenso_da_completare;
        return <section key={x.id} className="pf-priv" aria-label={nomeDi(x)}>
          <div className="pf-apre"><Avatar id={x.id} nome={x.nome} grande />
            <span className="pf-t"><b className="tit">{nomeDi(x)}</b><span className={manca ? 'pf-manca' : 'pf-ok'}>{x.stato === 'bozza' ? 'manca il permesso: scheda in bozza' : x.consenso_da_completare ? 'permesso da completare' : `✓ permesso dato${s?.permesso_dal ? ` il ${corto(giornoDi(s.permesso_dal))}` : ''}`}</span></span>
            <button type="button" className="pf-link" onClick={() => c.cambia(`permesso:${x.id}`)}>{manca ? 'Chiedilo' : 'Vedi'}</button></div>
          {s && !s.sospesa && <ChiGuarda c={c} x={s} verbo={false} />}
          {riga('👁', l ? `ultimo a guardare: ${l.chi}, ${quandoLetta(l.quando)}` : letture ? 'nessun altro l’ha guardata' : 'chi ha visto cosa', () => c.cambia(`registro:${x.id}`))}
          {!x.sospesa && riga('⬇️', 'scarica questa scheda', () => void zip.una(x), zip.invio)}
        </section>;
      })}
    </div>
    <h2 className="tit pf-h">I tuoi dati</h2>
    <div className="pf-righe">
      <Voce ico="⬇️" t="Scarica tutto" s={`il tuo account${zip.mie.length ? ` e ${zip.mie.length === 1 ? 'la scheda' : `le ${zip.mie.length} schede`} di cui sei delegato` : ''}`} apri={() => { if (!zip.invio) void zip.tutto(); }} />
      <Voce ico="📄" t="Consensi che hai dato" s="termini, informativa e permessi, con la data" apri={() => setMostra((m) => !m)} dx={<span className="pf-v" aria-hidden="true">{mostra ? '⌃' : '⌄'}</span>} />
      {mostra && <div className="pf-sotto">{consensi === null ? <p className="pf-s">Carico…</p> : consensi.map((k) => {
        const per = k.persona_id ? schede.get(k.persona_id)?.nome : null;
        return <p key={k.id}><b>{NOMI_CONSENSO[k.tipo] ?? k.tipo}{per ? `, ${per}` : ''}</b><br /><span className="pf-s">dato il {corto(giornoDi(k.dato))}, versione {k.versione_documento}</span>{pdfDi(k.tipo, k.versione_documento) && <><br /><a href={pdfDi(k.tipo, k.versione_documento)!} target="_blank" rel="noopener">Scarica il testo (PDF) ↗</a></>}</p>;
      })}</div>}
    </div>
    <p className="pf-s" style={{ marginTop: 16 }}>Lo scarico è un file ZIP che si apre ovunque, con i documenti originali. Resta scritto in «chi ha visto cosa» e gli altri delegati ricevono un avviso.</p>
  </>;
}

/* =========================================================== nuove cose */

function NuovoGruppo({ c }: { c: Comune }) {
  const [nome, setNome] = useState('');
  const [invio, setInvio] = useState(false);
  async function crea(ev: FormEvent) {
    ev.preventDefault();
    setInvio(true);
    try { const s = await api.creaFamiglia(nome.trim()); await c.fatto(`Famiglia «${s.nome}» creata`); c.cambia(`nuova-persona:${s.id}`); }
    catch (x) { c.setErrore(messaggio(x)); setInvio(false); }
  }
  return (
    <form onSubmit={crea} className="ges-modulo">
      <Titolo t="Nuova famiglia" indietro={() => c.cambia('famiglie')}
        sub="Per tenere in ordine le schede: la famiglia d'origine con i genitori, la tua con tua moglie e i figli, un amico. È un'etichetta: chi è in famiglia vede solo le schede a cui ha accesso." />
      <label className="acc-lab" htmlFor="ng-nome">Nome</label>
      <input id="ng-nome" className="acc-campo" value={nome} onChange={(e) => setNome(e.target.value)} required maxLength={80} placeholder="es. Casa nostra, Famiglia Bianchi, Amici" autoFocus />
      <button className="acc-cta" style={{ marginTop: 20 }} disabled={invio || !nome.trim()}>{invio ? 'Creo…' : 'Crea e aggiungi una persona'}</button>
    </form>
  );
}

function NuovaPersonaPagina({ c, famiglia }: { c: Comune; famiglia?: string | undefined }) {
  const gruppi = c.famiglie.filter((f) => f.id).map((f) => ({ id: f.id, nome: f.nome }));
  return (
    <div className="ges-modulo">
      <Titolo t="Segui un’altra persona" indietro={() => c.cambia('famiglie')}
        sub="Un familiare, un amico o te stesso. La scheda la vedi solo tu, finché non fai entrare qualcuno." />
      <ModuloPersona gruppi={gruppi} {...(famiglia ? { gruppo: famiglia } : {})} etichetta={(n) => `Aggiungi ${n}`}
        dopo={async (nuova) => { await c.fatto(`${nuova.nome} aggiunto`); c.scegli(nuova.id); c.cambia(`chi-vede:${nuova.id}`); }} />
    </div>
  );
}


/* ------------------------------------------------------------------ solo su dev e staging (20/12/2026) */
const Creati = z.object({ persone: z.array(z.object({ id: z.string(), nome: z.string(), voci: z.array(z.string()) })) });
function ProveSviluppo({ c }: { c: Comune }) {
  const [scelti, setScelti] = useState<Fenotipo[]>([]);
  const [chiediSegue, setChiediSegue] = useState(false);
  const [invio, setInvio] = useState(false);
  const cambia = (f: Fenotipo) => setScelti((s) => (s.includes(f) ? s.filter((x) => x !== f) : [...s, f]));
  const crea = async () => {
    setInvio(true); c.setErrore(undefined);
    try {
      const r = await chiama(Creati, '/api/sviluppo/profili', post({ fenotipi: FENOTIPI.filter((f) => scelti.includes(f)), chiedi_segue: chiediSegue }));
      await c.fatto(`Create: ${r.persone.map((p) => p.nome).join(', ')}`);
      setScelti([]);
      if (r.persone[0]) { c.scegli(r.persone[0].id); c.chiudi(); }
    } catch (x) { c.setErrore(messaggio(x)); } finally { setInvio(false); }
  };
  const ricomincia = async () => {
    if (!await chiedi('Ricominciare come utente nuovo?', `L’account ${c.io.email} e tutte le sue famiglie si cancellano subito, senza i 7 giorni. Poi rientri con la stessa email e rifai registrazione e accoglienza.`, { si: 'Cancella e ricomincia', rosso: true })) return;
    try { await chiama(z.unknown(), '/api/sviluppo/ricomincia', post()); location.replace('/'); } catch (x) { c.setErrore(messaggio(x)); }
  };
  return <>
    <Titolo t="Solo per provare" indietro={() => c.cambia('account')} sub="Su dev e staging, mai in produzione. Tutto inventato." />
    <p className="ges-sez">Profili inventati per «Chi segui»</p>
    <div className="ges-righe">
      {FENOTIPI.map((f) => { const v = VOCI_SEGUE[f]; const on = scelti.includes(f);
        return <button key={f} type="button" className="ges-riga" aria-pressed={on} onClick={() => cambia(f)} style={{ boxShadow: on ? `inset 3px 0 0 ${v.col}` : undefined }}>
          <span className="ges-ico" aria-hidden="true">{v.ico}</span>
          <span className="ges-t"><b>{v.t}</b><span>{{ anziano: 'Ada, 78 anni', oncologico: 'Marta, 58 anni', cicli: 'Marta, con le sedute ogni 21 giorni', bambino: 'Leo, 6 anni', disabilita: 'Tommaso, 24 anni', cronico: 'Paolo, 52 anni' }[f]}</span></span>
          <span className={`ges-stato${on ? ' on' : ''}`}>{on ? '✓ scelto' : ''}</span></button>; })}
      <button type="button" className="ges-riga" aria-pressed={chiediSegue} onClick={() => setChiediSegue((x) => !x)}>
        <span className="ges-ico" aria-hidden="true">❓</span>
        <span className="ges-t"><b>Fai comparire la domanda «Chi segui?»</b><span>{chiediSegue ? 'sì: le voci le scegli tu, come un utente nuovo' : 'no: le voci sono già scelte'}</span></span>
        <span className={`ges-stato${chiediSegue ? ' on' : ''}`}>{chiediSegue ? 'sì' : 'no'}</span></button>
    </div>
    <div className="ges-azioni" style={{ marginTop: 12 }}>
      <button type="button" className="ges-bt p" disabled={!scelti.length || invio} onClick={() => void crea()}>{invio ? 'Creo…' : scelti.length ? `Crea una famiglia di prova (${scelti.length})` : 'Scegli almeno una voce'}</button>
    </div>
    <p className="acc-nota">Nasce una famiglia nuova, «Prova: …», con le schede già attive: il permesso della persona è segnato come «dimostrativo». Si tolgono come le altre famiglie.</p>

    <p className="ges-sez">Registrazione da capo</p>
    <div className="ges-righe">
      <button type="button" className="ges-riga" onClick={() => void ricomincia()}><span className="ges-ico" aria-hidden="true">🔁</span>
        <span className="ges-t"><b>Ricomincia come utente nuovo</b><span>cancella subito questo account; poi rientri dalla prima schermata</span></span><span aria-hidden="true">›</span></button>
    </div>
    <p className="acc-nota">Per avere più account usa la tua email con il «+»: nome+1@…, nome+2@… I codici arrivano tutti nella stessa casella. L’account di chi amministra non si cancella da qui.</p>
  </>;
}
