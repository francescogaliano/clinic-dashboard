import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { AnteprimaInvito, Io } from '@quadro/shared';
import { ErroreRichiesta, api, messaggio } from './api';
import * as passkey from './accesso/passkey';
import { Passi, Piede, SITO } from './accesso/Guscio';
import { Attesa } from './accesso/Attesa';

/* Il passo «inserisci il codice» sopravvive a un ricaricamento della pagina (sul telefono succede
   passando all'app della posta e tornando): senza, si richiedeva un codice nuovo e quello appena
   arrivato smetteva di valere. Si ricorda solo l'email, per la durata del codice. */
const CHIAVE = 'quadro-accesso-in-corso';
const DURATA = 10 * 60 * 1000;
/* attesa prima di poter chiedere un altro codice: evita doppi invii, l'API ha i suoi limiti */
const ATTESA = 30;
type InCorso = { email: string; fino: number; gettone?: string | undefined; dal?: string | null | undefined };
function inCorso(): InCorso | null {
  try {
    const v = JSON.parse(localStorage.getItem(CHIAVE) ?? 'null') as InCorso | null;
    return v && v.fino > Date.now() ? v : null;
  } catch { return null; }
}
/** Con l'ingresso in attesa di conferma (0062) si ricorda anche il suo segno: 15 minuti, come sul server. */
function ricorda(email: string | null, attesa?: { gettone: string; dal: string | null }) {
  try {
    if (email) localStorage.setItem(CHIAVE, JSON.stringify({ email, fino: Date.now() + (attesa ? 1.5 : 1) * DURATA, ...attesa }));
    else localStorage.removeItem(CHIAVE);
  } catch { /* senza memoria del browser si resta nella pagina */ }
}

/** La posta web del dominio dell'email, se è una di quelle note: un tocco per andare a leggere il codice. */
function postaDi(email: string): [string, string] | null {
  const d = email.split('@')[1] ?? '';
  if (/^(gmail|googlemail)\.com$/.test(d)) return ['Apri Gmail', 'https://mail.google.com/mail/u/0/#search/from%3Aquadroclinico.it'];
  if (/^(outlook|hotmail|live|msn)\.[a-z.]+$/.test(d)) return ['Apri Outlook', 'https://outlook.live.com/mail/0/'];
  if (/^(icloud|me|mac)\.com$/.test(d)) return ['Apri iCloud Mail', 'https://www.icloud.com/mail'];
  if (/^yahoo\.[a-z.]+$/.test(d)) return ['Apri Yahoo Mail', 'https://mail.yahoo.com'];
  if (/^(libero|inwind|iol|blu)\.it$/.test(d)) return ['Apri Libero Mail', 'https://login.libero.it'];
  return null;
}

/** Ingresso con codice via email: email, poi codice. Registrarsi è entrare la prima volta. */
export function Accesso({ onEntrato, invito, passi, demo, inDemo }: { onEntrato: (io: Io) => void; invito: AnteprimaInvito | null; passi: string[]; demo?: (() => Promise<void>) | undefined; inDemo?: boolean }) {
  const [email, setEmailStato] = useState<string | null>(() => inCorso()?.email ?? null);
  const [attesa, setAttesaStato] = useState(() => { const v = inCorso(); return v?.gettone ? { gettone: v.gettone, dal: v.dal ?? null } : null; });
  const setEmail = (e: string | null) => { ricorda(e); setEmailStato(e); setAttesaStato(null); };
  if (email && attesa) return <Attesa key={attesa.gettone} {...attesa} onEntrato={(io) => { ricorda(null); onEntrato(io); }} ricomincia={() => setEmail(null)} />;
  return email
    ? <Codice email={email} cambia={() => setEmail(null)} aspetta={(a) => { ricorda(email, a); setAttesaStato(a); }} onEntrato={onEntrato} passi={passi} />
    : <Email invito={invito} passi={passi} inviato={(e) => setEmail(e)} onEntrato={onEntrato} demo={demo} inDemo={inDemo} />;
}

function Email({ invito, passi, inviato, onEntrato, demo, inDemo }: { demo?: (() => Promise<void>) | undefined; inDemo?: boolean | undefined; invito: AnteprimaInvito | null; passi: string[]; inviato: (email: string) => void; onEntrato: (io: Io) => void }) {
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);
  const [apro, setApro] = useState(false);
  /* su questo dispositivo la passkey è già attiva: in cima «Entra con Face ID» */
  const qui = passkey.supportata() && Boolean(passkey.idQui());
  const [sblocco, setSblocco] = useState(false);
  /* e in ogni caso il browser la propone dentro il campo email, se la conosce */
  const entrato = useRef(onEntrato);
  entrato.current = onEntrato;
  useEffect(() => {
    let vivo = true;
    passkey.entra(true).then((io) => { if (vivo) entrato.current(io); }).catch((x: unknown) => {
      if (vivo && x instanceof ErroreRichiesta) setErrore(x.message);
    });
    return () => { vivo = false; passkey.annullaAttesa(); };
  }, []);
  async function conSblocco() {
    setSblocco(true); setErrore(undefined);
    try { onEntrato(await passkey.entra()); }
    catch (x) {
      if (x instanceof ErroreRichiesta) setErrore(x.message);
      else if (!passkey.annullato(x)) setErrore(`${passkey.nomeSblocco()} non ha funzionato su questo dispositivo: entra con il codice via email.`);
      setSblocco(false);
    }
  }
  async function chiedi(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const e = String(new FormData(ev.currentTarget).get('email') ?? '').trim().toLowerCase();
    setInvio(true); setErrore(undefined);
    try { await api.chiediCodice(e); inviato(e); } catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
  }
  return (
    <form onSubmit={chiedi} noValidate={false}>
      {invito && (
        <div className="acc-invito" role="note">
          <span className="av" aria-hidden="true">{invito.da.slice(0, 1).toUpperCase()}</span>
          <span><b>{invito.da} ti ha invitato</b> {invito.tua ? <>a tenere in ordine la tua salute: la scheda è tua, e decidi tu chi la vede</> : !invito.persona ? <>nella sua famiglia su Quadro</> : <>{{ lettore: 'a vedere la scheda di', emergenze: 'a vedere, in caso di emergenza, le informazioni di', caregiver: 'ad aiutare a seguire', titolare: 'a seguire', '': 'a vedere le schede di' }[invito.ruolo]} <b>{invito.persona}</b></>}.
            <small>Entra con l'email a cui è arrivato l'invito ({invito.email}).</small></span>
        </div>
      )}
      {qui && !invito ? <>
        <h2 className="tit">Bentornato</h2>
        <p className="acc-sub">Su questo dispositivo puoi entrare con {passkey.nomeSblocco()}: niente codice da aspettare.</p>
        <button type="button" className="acc-cta" onClick={() => void conSblocco()} disabled={sblocco}>{sblocco ? 'Aspetto lo sblocco…' : `Entra con ${passkey.nomeSblocco()}`}</button>
        <p className="acc-oppure">oppure con un codice via email</p>
      </> : <>
        <Passi nomi={passi} ora={0} />
        <h2 className="tit">Entra o crea il tuo account</h2>
        <p className="acc-sub">Ti mandiamo un codice di 6 cifre. Niente password: se è la prima volta, l'account nasce da solo.</p>
      </>}
      <label className="acc-lab" htmlFor="acc-email">La tua email</label>
      {/* «webauthn»: il browser propone qui la passkey, se ne ha una per Quadro */}
      <input id="acc-email" className="acc-campo" name="email" type="email" required autoComplete="email webauthn" inputMode="email" autoFocus={!qui}
        aria-invalid={errore ? true : undefined} aria-describedby={errore ? 'acc-email-err' : undefined} />
      {errore && <p id="acc-email-err" role="alert" className="acc-err">{errore}</p>}
      <button className={qui && !invito ? 'acc-cta2' : 'acc-cta'} disabled={invio}>{invio ? 'Invio il codice…' : qui && !invito ? 'Mandami il codice' : 'Continua'}</button>
      <p className="acc-nota">Continuando accetti i <a href={`${SITO}/privacy`}>termini e l'informativa privacy</a>: te li mostriamo per intero al primo accesso.</p>
      {/* 0064: chi arriva per la prima volta può guardare prima di lasciare l'email */}
      {demo && (!qui || inDemo) && <>
        <p className="acc-oppure">oppure</p>
        <button type="button" className="acc-cta2" disabled={apro} onClick={() => { setApro(true); setErrore(undefined); demo().catch((x) => { setErrore(messaggio(x)); setApro(false); }); }}>{apro ? 'La preparo…' : inDemo ? '‹ Torna alla demo' : 'Guarda prima la demo'}</button>
        {!inDemo && <p className="acc-nota" style={{ textAlign: 'center' }}>Una famiglia inventata, già piena. Senza email.</p>}
      </>}
      <Piede />
    </form>
  );
}

function Codice({ email, cambia, aspetta, onEntrato, passi }: { email: string; cambia: () => void; aspetta: (a: { gettone: string; dal: string | null }) => void; onEntrato: (io: Io) => void; passi: string[] }) {
  const [codice, setCodice] = useState('');
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);
  const [rimandato, setRimandato] = useState(false);
  const [soloInvito, setSoloInvito] = useState(false);
  const [attesa, setAttesa] = useState(ATTESA);
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (attesa <= 0) return;
    const t = setTimeout(() => setAttesa(attesa - 1), 1000);
    return () => clearTimeout(t);
  }, [attesa]);

  async function verifica(c: string) {
    if (invio || c.length !== 6) return;
    setInvio(true); setErrore(undefined);
    try {
      const io = await api.verifica(email, c);
      if ('serve_conferma' in io) { aspetta({ gettone: io.gettone, dal: io.entra_dal }); return; }
      ricorda(null);
      onEntrato(io);
    } catch (x) {
      /* 19 · blocco 9: il codice è giusto, ma senza invito non si crea un account */
      if (/in prova su invito/.test(messaggio(x))) { setSoloInvito(true); setInvio(false); return; }
      setErrore(`${messaggio(x)}. Dopo 5 tentativi sbagliati serve un codice nuovo.`);
      setCodice('');
      campo.current?.focus();
      setInvio(false);
    }
  }
  const scrivi = (v: string) => {
    const c = v.replace(/\D/g, '').slice(0, 6);
    setCodice(c);
    if (errore && c) setErrore(undefined);
    if (c.length === 6) void verifica(c);   // entra da solo appena è completo (anche incollato)
  };
  async function altro() {
    setInvio(true); setErrore(undefined); setRimandato(false);
    try { await api.chiediCodice(email); setRimandato(true); setAttesa(ATTESA); ricorda(email); setCodice(''); }
    catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
  }
  const posta = postaDi(email);
  if (soloInvito) return <div>
    <h2 className="tit">Quadro è in prova su invito</h2>
    <p className="acc-sub">Per ora entra solo chi è stato invitato: da un familiare che usa già Quadro, o da noi.</p>
    <div className="acc-box">
      <b>Come entrare</b>
      <p>Se qualcuno della tua famiglia usa Quadro, chiedigli di invitarti da «Famiglie, persone e inviti», con questa email: <b style={{ display: 'inline', color: 'var(--a-ink)' }}>{email}</b>.</p>
      <p>Se vuoi provarlo dall’inizio, scrivi a <a className="acc-link" href="mailto:supporto@quadroclinico.it">supporto@quadroclinico.it</a>.</p>
    </div>
    <p style={{ marginTop: 14 }}><button type="button" className="acc-link" onClick={cambia}>Usa un’altra email</button></p>
    <Piede />
  </div>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); void verifica(codice); }}>
      <Passi nomi={passi} ora={1} />
      <h2 className="tit">Controlla la posta</h2>
      <p className="acc-sub">Abbiamo scritto a <b style={{ color: 'var(--a-ink)' }}>{email}</b> · <button type="button" className="acc-link" onClick={cambia}>cambia</button><br />Il codice vale 10 minuti.</p>
      <label className="acc-lab" htmlFor="acc-codice">Codice di 6 cifre</label>
      <div className={`acc-cifre${errore ? ' errato' : ''}`}>
        {Array.from({ length: 6 }, (_, i) => <span key={i} className={i === codice.length && !invio ? 'ora' : ''} aria-hidden="true">{codice[i] ?? ''}</span>)}
        <input id="acc-codice" ref={campo} name="codice" value={codice} onChange={(e) => scrivi(e.target.value)} autoComplete="one-time-code"
          inputMode="numeric" pattern="\d{6}" maxLength={6} autoFocus aria-invalid={errore ? true : undefined} aria-describedby="acc-codice-nota" />
      </div>
      <p id="acc-codice-nota" className="acc-nota">{invio ? 'Verifico…' : 'Puoi anche incollarlo: entra da solo appena è completo.'}</p>
      {errore && <p role="alert" className="acc-err">{errore}</p>}
      {posta && <p style={{ margin: '14px 0 0' }}><a className="acc-sec" href={posta[1]} target="_blank" rel="noopener noreferrer">{posta[0]}</a></p>}
      <div className="acc-box">
        <b>Non è arrivato?</b>
        <p>Guarda nello spam o nelle «Promozioni». {attesa > 0
          ? <>Puoi chiederne un altro tra <b style={{ display: 'inline', color: 'var(--a-ink)' }}>0:{String(attesa).padStart(2, '0')}</b>: vale solo l'ultimo.</>
          : <>Vale solo l'ultimo codice ricevuto. <button type="button" className="acc-link" disabled={invio} onClick={altro}>Mandamene un altro</button></>}</p>
        {rimandato && <p className="acc-ok" role="status">Inviato: usa il codice nuovo.</p>}
      </div>
      <Piede />
    </form>
  );
}
