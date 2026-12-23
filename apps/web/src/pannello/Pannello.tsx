/*
 * Il pannello dell'amministratore (19/12/2026, canvas AD0-AD5), su #/pannello. Si apre con la passkey; se è persa con un
 * codice di recupero o con la chiave d'emergenza. Panoramica, Utenti, Service desk e Sistema.
 * Solo account, conteggi e stato: mai le schede né dati sanitari (regola 9).
 */
import { useCallback, useEffect, useState } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { z } from 'zod';
import { chiama, ErroreRichiesta, messaggio, post } from '../api';
import { Ammessi, Sospensioni } from '../clinica/Gestione';
import { Conferma, chiedi as conferma } from '../clinica/Conferma';

const Stato = z.object({ aperto: z.boolean(), modo: z.string().nullable(), codici_rimasti: z.number(), passkey: z.number(), emergenza_impostata: z.boolean() });
const PassiDemo = z.object({ aperta: z.number(), registrati: z.number(), account: z.number() });
const Panoramica = z.object({
  uso: z.object({ attivi: z.number(), attivi_prima: z.number(), utenti: z.number(), nuovi: z.number(), nuovi_senza_scheda: z.number(), schede: z.number(),
    partono: z.number().nullable(), partono_su: z.number(), tornano: z.number().nullable(), tornano_su: z.number() }),
  demo: z.object({ sette: PassiDemo, trenta: PassiDemo, giorni: z.array(PassiDemo.extend({ giorno: z.string() })), da: z.array(PassiDemo.extend({ da: z.string() })) }),
  funzioni: z.object({ dosi: z.number(), eventi: z.number(), documenti: z.number(), letture_ai: z.number() }),
  servizio: z.object({ versione: z.string(), ambiente: z.string(), ultima_copia: z.string().nullable(), ultima_prova_ripristino: z.string().nullable(), errori_ieri: z.number(), accessi_negati_24h: z.number() }),
});
const Opz = z.object({ sfida: z.string(), opzioni: z.record(z.string(), z.unknown()) });
const Ok = z.unknown();
type Vista = 'panoramica' | 'utenti' | 'desk' | 'sistema';
const quando = (s: string | null) => (s ? new Date(s).toLocaleString('it-IT', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'mai');
const giorniDa = (s: string | null) => (s ? Math.floor((Date.now() - Date.parse(s)) / 86_400_000) : Infinity);

function Kpi({ t, v, s, d, col }: { t: string; v: string | number; s?: string; d?: number; col?: string }) {
  return <div className="amm-kpi"><span><b>{t}</b>{s && <small>{s}</small>}</span><em style={col ? { color: col } : undefined}>{v}</em>
    <i className={d === undefined ? '' : d > 0 ? 'su' : d < 0 ? 'giu' : ''}>{d === undefined ? '' : d > 0 ? `+${d}` : d < 0 ? `−${-d}` : '='}</i></div>;
}
function Riga({ ico, t, s, col }: { ico: string; t: string; s: string; col?: string }) {
  return <div className="amm-riga"><span className="amm-ico" style={col ? { borderColor: col } : undefined} aria-hidden="true">{ico}</span><span><b>{t}</b><small>{s}</small></span></div>;
}

/** Entrata: passkey; se persa, codice di recupero; in ultima istanza la chiave d'emergenza. */
function Entrata({ stato, aperto }: { stato: z.infer<typeof Stato>; aperto: () => void }) {
  const [modo, setModo] = useState<'passkey' | 'codice' | 'emergenza'>(stato.passkey ? 'passkey' : 'codice');
  const [testo, setTesto] = useState('');
  const [errore, setErrore] = useState('');
  const [invio, setInvio] = useState(false);
  const prova = async (f: () => Promise<unknown>) => {
    setErrore(''); setInvio(true);
    try { await f(); aperto(); } catch (x) { setErrore(x instanceof Error && x.name === 'NotAllowedError' ? 'Annullato' : messaggio(x)); } finally { setInvio(false); }
  };
  return <div className="amm-entrata">
    <h1>Pannello di Quadro</h1>
    <p className="amm-nota">Solo per chi amministra. Si chiude dopo 30 minuti senza usarlo; ogni ingresso va nel registro.</p>
    {modo === 'passkey' && <button type="button" className="amm-cta" disabled={invio} onClick={() => void prova(async () => {
      const o = await chiama(Opz, '/api/pannello/apri/opzioni', post());
      await chiama(Ok, '/api/pannello/apri', post({ passkey: { sfida: o.sfida, risposta: await startAuthentication({ optionsJSON: o.opzioni as never }) } }));
    })}>{invio ? 'Attendo…' : '🔐 Conferma con la passkey'}</button>}
    {modo !== 'passkey' && <>
      <label className="amm-eti" htmlFor="amm-k">{modo === 'codice' ? 'Un codice di recupero (quelli stampati)' : 'La chiave d’emergenza (dai segreti del Worker)'}</label>
      <input id="amm-k" className="amm-campo" value={testo} onChange={(e) => setTesto(e.target.value)} autoComplete="off" spellCheck={false}
        placeholder={modo === 'codice' ? 'XXXX-XXXX-XXXX' : ''} type={modo === 'emergenza' ? 'password' : 'text'} />
      <button type="button" className="amm-cta" disabled={invio || !testo.trim()} onClick={() => void prova(() => chiama(Ok, '/api/pannello/apri', post(modo === 'codice' ? { codice: testo } : { emergenza: testo })))}>{invio ? 'Attendo…' : 'Apri il pannello'}</button>
      <p className="amm-nota">Ti arriva un’email ogni volta che il pannello si apre senza passkey.</p>
    </>}
    {errore && <p className="im-err" role="alert">{errore}</p>}
    <div className="amm-altri">
      {modo !== 'passkey' && stato.passkey > 0 && <button type="button" onClick={() => setModo('passkey')}>Usa la passkey</button>}
      {modo !== 'codice' && <button type="button" onClick={() => { setModo('codice'); setTesto(''); }}>Ho perso la passkey: codice di recupero</button>}
      {modo !== 'emergenza' && stato.emergenza_impostata && <button type="button" onClick={() => { setModo('emergenza'); setTesto(''); }}>Ho perso anche i codici: chiave d’emergenza</button>}
    </div>
  </div>;
}

/** Quante demo, e quante arrivano fino all'account (0066). */
const ETICHETTE: Record<string, string> = { link: 'link senza etichetta', ingresso: 'dalla pagina di ingresso', sito: 'dal sito' };
function Demo({ d }: { d: z.infer<typeof Panoramica>['demo'] }) {
  const quota = (n: number, su: number) => (su ? ` · ${Math.round((100 * n) / su)}%` : '');
  const resto = (x: { registrati: number; account: number }) => `${x.registrati} «Registrati» · ${x.account} account`;
  return <>
    <p className="amm-sez">Demo · ultimi 30 giorni</p>
    <div className="amm-box">
      <Kpi t="Demo aperte" s={`${d.sette.aperta} negli ultimi 7 giorni`} v={d.trenta.aperta} />
      <Kpi t="Toccano «Registrati»" s={`su ${d.trenta.aperta} demo aperte${quota(d.trenta.registrati, d.trenta.aperta)}`} v={d.trenta.registrati} />
      <Kpi t="Creano l’account" s={`su ${d.trenta.aperta} demo aperte${quota(d.trenta.account, d.trenta.aperta)}`} v={d.trenta.account} />
    </div>
    {d.da.length > 0 && <><p className="amm-sez">Demo · da dove arrivano</p>
      <div className="amm-box">{d.da.map((x) => <Kpi key={x.da} t={ETICHETTE[x.da] ?? x.da} s={resto(x)} v={x.aperta} />)}</div></>}
    {d.giorni.length > 0 && <><p className="amm-sez">Demo · giorno per giorno</p>
      <div className="amm-box">{d.giorni.map((x) => <Kpi key={x.giorno} t={new Date(x.giorno + 'T12:00:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })} s={resto(x)} v={x.aperta} />)}</div></>}
    <p className="amm-nota">Per sapere da dove arrivano, aggiungi un nome al link: app.quadroclinico.it/demo?da=instagram. Lettere minuscole, numeri e trattini.</p>
  </>;
}

function VistaPanoramica() {
  const [p, setP] = useState<z.infer<typeof Panoramica> | null>(null);
  const [errore, setErrore] = useState('');
  useEffect(() => { chiama(Panoramica, '/api/pannello/panoramica').then(setP, (x) => setErrore(messaggio(x))); }, []);
  if (!p) return <p className="amm-nota">{errore || 'Carico…'}</p>;
  const { uso, funzioni: f, servizio: s } = p;
  const pr = giorniDa(s.ultima_prova_ripristino), cp = giorniDa(s.ultima_copia);
  return <>
    <p className="amm-sez">Uso · ultimi 7 giorni</p>
    <div className="amm-box">
      <Kpi t="Utenti attivi" s={`entrati almeno una volta · su ${uso.utenti} iscritti`} v={uso.attivi} d={uso.attivi - uso.attivi_prima} />
      <Kpi t="Schede seguite" s="con qualcosa scritto negli ultimi 30 giorni" v={uso.schede} />
      <Kpi t="Nuove registrazioni" s={uso.nuovi_senza_scheda ? `${uso.nuovi_senza_scheda} ancora senza scheda` : 'tutte con una scheda'} v={uso.nuovi} />
      <Kpi t="Partono davvero" s={`scrivono qualcosa nei primi 7 giorni · su ${uso.partono_su}`} v={uso.partono === null ? '—' : `${uso.partono}%`} />
      <Kpi t="Tornano" s={`ancora attivi dopo 2 settimane · su ${uso.tornano_su}`} v={uso.tornano === null ? '—' : `${uso.tornano}%`} />
    </div>
    <Demo d={p.demo} />
    <p className="amm-sez">Cosa usano · 7 giorni</p>
    <div className="amm-box">
      <Kpi t="Dosi segnate" v={f.dosi} col="var(--terapia)" />
      <Kpi t="Visite, esami e altro scritti" v={f.eventi} col="var(--visita)" />
      <Kpi t="Documenti caricati" v={f.documenti} col="var(--esame)" />
      <Kpi t="Letture con l’AI" v={f.letture_ai} col="var(--imaging)" />
    </div>
    <p className="amm-sez">Il servizio · {s.ambiente} {s.versione}</p>
    <div className="amm-box">
      <Riga ico={cp <= 1 ? '✅' : '⚠️'} col={cp <= 1 ? 'var(--esame)' : 'var(--terapia)'} t="Ultima copia" s={s.ultima_copia ? quando(s.ultima_copia) : 'nessuna copia trovata'} />
      <Riga ico={pr <= 31 ? '✅' : '⚠️'} col={pr <= 31 ? 'var(--esame)' : 'var(--terapia)'} t="Prova di ripristino" s={s.ultima_prova_ripristino ? `l’ultima annotata qui: ${quando(s.ultima_prova_ripristino)}` : 'mai annotata qui: si segna da «Sistema»'} />
      <Riga ico={s.errori_ieri ? '🧩' : '✅'} t="Errori ieri" s={s.errori_ieri ? `${s.errori_ieri}: il dettaglio è nell’email del mattino` : 'nessuno'} />
      <Riga ico={s.accessi_negati_24h >= 30 ? '🚨' : '🚪'} t="Accessi rifiutati · 24 ore" s={String(s.accessi_negati_24h)} />
    </div>
    <p className="amm-nota">Solo conteggi: niente schede, niente dati sanitari. Le famiglie inventate non contano.</p>
  </>;
}

function VistaSistema({ stato, ricarica }: { stato: z.infer<typeof Stato>; ricarica: () => void }) {
  const [codici, setCodici] = useState<string[] | null>(null);
  const [fatto, setFatto] = useState('');
  const [errore, setErrore] = useState('');
  const nuovi = async () => {
    const n = stato.codici_rimasti;
    if (!(await conferma(n ? 'Rifare i codici di recupero?' : 'Generare i codici di recupero?',
      (n ? `${n === 1 ? 'Il codice che ti resta smette' : `I ${n} codici che ti restano smettono`} di valere subito. Se li hai stampati, quel foglio è da buttare.\n\nFallo solo se li hai persi, li hai quasi finiti o qualcuno li ha visti.\n\n`
        : 'Servono ad aprire questo pannello se perdi la passkey. Sono 10 e ognuno vale una volta sola.\n\n')
      + 'I codici nuovi si vedono una volta sola, appena confermi: tieni pronta la stampante o un foglio.',
      { si: n ? 'Rifai i codici' : 'Genera i codici', rosso: Boolean(n) }))) return;
    try { setCodici((await chiama(z.object({ codici: z.array(z.string()) }), '/api/pannello/codici', post())).codici); ricarica(); } catch (x) { setErrore(messaggio(x)); }
  };
  return <>
    <p className="amm-sez">Se perdi la passkey</p>
    <div className="amm-box">
      <Riga ico="🔐" t="Passkey su questo account" s={stato.passkey ? `${stato.passkey} · meglio averne due (telefono e computer, o una chiavetta)` : 'nessuna che apra il pannello: aggiungila da «Il tuo account» mentre il pannello è aperto'} col={stato.passkey >= 2 ? 'var(--esame)' : 'var(--terapia)'} />
      <Riga ico="🧾" t="Codici di recupero" s={stato.codici_rimasti ? `${stato.codici_rimasti} ancora validi su 10` : 'nessuno: generali e stampali'} col={stato.codici_rimasti ? 'var(--esame)' : 'var(--terapia)'} />
      <Riga ico="🗝️" t="Chiave d’emergenza" s={stato.emergenza_impostata ? 'impostata nei segreti del Worker: toglila se non serve più' : 'non impostata (normale): si mette a mano solo se servono passkey e codici persi'} />
    </div>
    {codici ? <div className="amm-codici" role="status">
      <p><b>Ecco i tuoi 10 codici.</b> Si vedono solo adesso: stampali o scrivili e tienili lontano dal telefono. Ognuno vale una volta.</p>
      <ol>{codici.map((k) => <li key={k}>{k}</li>)}</ol>
      <button type="button" className="amm-cta" onClick={() => window.print()}>Stampa</button>
    </div> : stato.codici_rimasti ? <button type="button" className="amm-quieto" onClick={() => void nuovi()}>Li hai persi? Rifai i codici</button>
      : <button type="button" className="amm-cta" onClick={() => void nuovi()}>Genera i codici di recupero</button>}
    <p className="amm-sez">Copie</p>
    <div className="amm-box">
      <Riga ico="🧪" t="Prova di ripristino del mese" s="si fa dal tuo computer (docs/RIPRISTINO.md); poi segnala qui" />
    </div>
    <button type="button" className="amm-cta chiaro" onClick={() => void chiama(Ok, '/api/pannello/ripristino-provato', post({ nota: '' })).then(() => setFatto('Annotata: la Panoramica la conta da adesso'), (x) => setErrore(messaggio(x)))}>Ho fatto la prova di ripristino</button>
    {fatto && <p className="amm-ok" role="status">✓ {fatto}</p>}
    {errore && <p className="im-err" role="alert">{errore}</p>}
  </>;
}


/* ---- Utenti (canvas AD2-AD3) */
const UtenteRiga = z.object({ id: z.string(), email: z.string(), nome: z.string(), stato: z.string(), creato: z.string(), ultimo: z.string().nullable(), schede: z.number(), passkey: z.number() });
const Utenti = z.object({ conti: z.record(z.string(), z.number().nullable()), utenti: z.array(UtenteRiga) });
const Dettaglio = z.object({ id: z.string(), email: z.string(), nome: z.string(), stato: z.string(), creato: z.string(), sessioni_aperte: z.number(), ultimo: z.string().nullable(), passkey: z.number(),
  ruoli: z.array(z.object({ ruolo: z.string(), solo_emergenze: z.number(), n: z.number() })), consensi: z.array(z.object({ tipo: z.string(), versione: z.string(), quando: z.string() })), sei_tu: z.boolean() });
const RUOLI: Record<string, string> = { titolare: 'delegato', caregiver: 'aiuta', lettore: 'guarda' };

function VistaUtenti() {
  const [filtro, setFiltro] = useState('tutti');
  const [q, setQ] = useState('');
  const [u, setU] = useState<z.infer<typeof Utenti> | null>(null);
  const [aperto, setAperto] = useState<string | null>(null);
  const [errore, setErrore] = useState('');
  const carica = useCallback(() => { chiama(Utenti, `/api/pannello/utenti?filtro=${filtro}&q=${encodeURIComponent(q.length >= 3 ? q : '')}`).then((r) => { setErrore(''); setU(r); }, (x) => setErrore(messaggio(x))); }, [filtro, q]);
  useEffect(() => { const t = setTimeout(carica, 250); return () => clearTimeout(t); }, [carica]);
  if (aperto) return <UnUtente id={aperto} indietro={() => { setAperto(null); carica(); }} />;
  return <>
    <input className="amm-campo amm-cerca" placeholder="🔍 Cerca per email o nome (almeno 3 lettere)" value={q} onChange={(e) => setQ(e.target.value)} />
    <div className="amm-filtri">{(['tutti', 'attivi', 'fermi', 'sospesi'] as const).map((f) =>
      <button key={f} type="button" aria-current={filtro === f ? 'true' : undefined} onClick={() => setFiltro(f)}>{f[0]!.toUpperCase() + f.slice(1)} {u?.conti[f] ?? ''}</button>)}</div>
    {errore && <p className="im-err" role="alert">{errore}</p>}
    {!errore && <div className="amm-box">{u?.utenti.map((x) => (
      <button key={x.id} type="button" className="amm-riga amm-tocca" onClick={() => setAperto(x.id)}>
        <span className="amm-ico" aria-hidden="true">{(x.nome || x.email)[0]!.toUpperCase()}</span>
        <span><b>{x.email}{x.stato === 'sospeso' ? ' · sospeso' : ''}</b><small>dal {quando(x.creato).split(',')[0]} · {x.ultimo ? `ultimo accesso ${quando(x.ultimo)}` : 'mai rientrato'} · {x.schede} {x.schede === 1 ? 'scheda' : 'schede'}{x.passkey ? ' · passkey' : ''}</small></span>
      </button>))}
      {u && !u.utenti.length && <p className="amm-nota" style={{ padding: 12 }}>Nessuno.</p>}
    </div>}
    <p className="amm-nota">Le email si vedono intere solo aprendo l’account, e l’apertura va nel registro.</p>
  </>;
}

function UnUtente({ id, indietro }: { id: string; indietro: () => void }) {
  const [d, setD] = useState<z.infer<typeof Dettaglio> | null>(null);
  const [esito, setEsito] = useState('');
  const [errore, setErrore] = useState('');
  const carica = useCallback(() => { chiama(Dettaglio, `/api/pannello/utenti/${id}`).then(setD, (x) => setErrore(messaggio(x))); }, [id]);
  useEffect(carica, [carica]);
  const fai = async (url: string, corpo: unknown, ok: string, domanda?: [titolo: string, testo: string, si: string]) => {
    if (domanda && !(await conferma(domanda[0], domanda[1], { si: domanda[2], rosso: true }))) return;
    setErrore(''); chiama(Ok, url, post(corpo)).then(() => { setEsito(ok); carica(); }, (x) => setErrore(messaggio(x)));
  };
  if (!d) return <p className="amm-nota">{errore || 'Carico…'}</p>;
  return <>
    <button type="button" className="amm-indietro" onClick={indietro}>‹ Utenti</button>
    <h2 className="amm-tit">{d.email}</h2>
    <div className="amm-box">
      <Riga ico="👤" t={d.nome || 'Senza nome'} s={`iscritto il ${quando(d.creato).split(',')[0]} · ${d.stato}`} />
      <Riga ico="🔐" t="Accesso" s={`${d.passkey ? `${d.passkey} passkey` : 'solo codice via email'} · ${d.sessioni_aperte} sessioni aperte · ultimo ${quando(d.ultimo)}`} />
      <Riga ico="🗂️" t="Schede" s={d.ruoli.length ? d.ruoli.map((r) => `${r.n} da ${r.solo_emergenze ? 'solo emergenze' : RUOLI[r.ruolo] ?? r.ruolo}`).join(' · ') : 'nessuna'} />
      <Riga ico="📜" t="Consensi" s={d.consensi.map((k) => `${k.tipo} ${k.versione}`).join(' · ') || 'nessuno'} />
    </div>
    <p className="amm-sez">Azioni</p>
    <div className="amm-box">
      {d.stato === 'attivo' && <button type="button" className="amm-riga amm-tocca" onClick={() => void fai(`/api/pannello/utenti/${id}/come-entrare`, {}, 'Email mandata')}><span className="amm-ico" aria-hidden="true">✉️</span><span><b>Mandagli come entrare</b><small>se il codice non arriva o non sa come fare</small></span></button>}
      <button type="button" className="amm-riga amm-tocca" onClick={() => void fai(`/api/pannello/utenti/${id}/sessioni-chiudi`, {}, 'Sessioni chiuse', ['Chiudere tutte le sessioni?', 'Dovrà rientrare su ogni dispositivo.', 'Chiudi le sessioni'])}><span className="amm-ico" aria-hidden="true">🚪</span><span><b>Chiudi tutte le sessioni</b><small>deve rientrare su ogni dispositivo</small></span></button>
      {!d.sei_tu && (d.stato === 'attivo'
        ? <button type="button" className="amm-riga amm-tocca" onClick={() => void fai(`/api/pannello/utenti/${id}/stato`, { stato: 'sospeso' }, 'Account sospeso', ['Sospendere l’account?', 'Non potrà entrare finché non lo riattivi.', 'Sospendi'])}><span className="amm-ico" style={{ borderColor: 'var(--terapia)' }} aria-hidden="true">⏸</span><span><b>Sospendi l’account</b><small>non entra finché non lo riattivi; le sue schede restano</small></span></button>
        : <button type="button" className="amm-riga amm-tocca" onClick={() => void fai(`/api/pannello/utenti/${id}/stato`, { stato: 'attivo' }, 'Account riattivato')}><span className="amm-ico" aria-hidden="true">▶️</span><span><b>Riattiva l’account</b><small>può entrare di nuovo</small></span></button>)}
    </div>
    {esito && <p className="amm-ok" role="status">✓ {esito}</p>}
    {errore && <p className="im-err" role="alert">{errore}</p>}
    <p className="amm-nota">Esportazione e cancellazione dell’account le fa l’utente dal suo account («Scarica tutto» in Privacy, «Cancella il mio account»), con la sua conferma: se lo chiede a te, mandagli la risposta pronta dal service desk. Qui non vedi le schede né dati sanitari.</p>
  </>;
}

/* ---- Service desk (canvas AD4) */
const Seg = z.object({ id: z.string(), creato: z.string(), email: z.string(), fonte: z.string(), tipo: z.string(), testo: z.string(), dove: z.string(), dispositivo: z.string(),
  stato: z.string(), scadenza: z.string().nullable(), risposta: z.string(), risposto: z.string().nullable(), chiusa: z.string().nullable() });
const TIPO: Record<string, [string, string]> = { diritti: ['⚖️', 'Richiesta sui dati'], problema: ['🐞', 'Problema'], idea: ['💡', 'Idea'], domanda: ['❓', 'Domanda'] };
const STATO: Record<string, string> = { nuova: 'nuova', in_corso: 'in corso', in_attesa: 'risposta mandata', chiusa: 'chiusa' };
const PRONTE: [string, string][] = [
  ['Come invitare un familiare', 'Per far entrare un familiare: tocca il nome in alto, poi «Chi vede la scheda» e «Invita qualcun altro». Scrivi la sua email e scegli cosa può fare: gli arriva un’email con il link. Trovi i passi con le immagini in «Il tuo account» → «Come si fa».'],
  ['Il codice non arriva', 'Il codice arriva in un minuto all’indirizzo con cui sei registrato: controlla anche la posta indesiderata e che l’indirizzo sia scritto giusto. Se ancora non arriva, rispondi a questa email e lo verifichiamo.'],
  ['Scaricare i propri dati', 'Puoi scaricare tutti i tuoi dati quando vuoi da «Il tuo account» → «Privacy» → «Scarica tutto»: è un file con tutto quello che hai inserito.'],
  ['Cancellare l’account', 'Puoi cancellare l’account da «Il tuo account» → «Cancella il mio account»: prima ti mostriamo cosa succede, poi hai 7 giorni per ripensarci. Se preferisci, rispondi a questa email confermando e lo facciamo noi.'],
];

function VistaDesk() {
  const [inAssistenza, setInAssistenza] = useState<string | null>(null);
  const [chiuse, setChiuse] = useState(false);
  const [l, setL] = useState<z.infer<typeof Seg>[] | null>(null);
  const [aperta, setAperta] = useState<string | null>(null);
  const [risp, setRisp] = useState('');
  const [errore, setErrore] = useState('');
  const carica = useCallback(() => { chiama(z.array(Seg), `/api/pannello/segnalazioni${chiuse ? '?stato=chiuse' : ''}`).then(setL, (x) => setErrore(messaggio(x))); }, [chiuse]);
  useEffect(carica, [carica]);
  const s = l?.find((x) => x.id === aperta);
  const cambia = (corpo: unknown) => chiama(Seg, `/api/pannello/segnalazioni/${aperta}`, { method: 'PATCH', body: JSON.stringify(corpo) }).then(() => { setRisp(''); carica(); }, (x) => setErrore(messaggio(x)));
  if (s) return <>
    <button type="button" className="amm-indietro" onClick={() => { setAperta(null); setErrore(''); }}>‹ Service desk</button>
    <h2 className="amm-tit">{TIPO[s.tipo]?.[0]} {TIPO[s.tipo]?.[1]}</h2>
    <div className="amm-box">
      <Riga ico="✉️" t={s.email} s={`${s.fonte === 'app' ? 'dall’app' : 'email al supporto'} · ${quando(s.creato)}${s.dispositivo ? ` · ${s.dispositivo}` : ''}${s.dove ? ` · ${s.dove}` : ''}`} />
      {s.scadenza && <Riga ico="⏳" col="var(--male, #c0392b)" t={`Rispondere entro il ${new Date(s.scadenza).toLocaleDateString('it-IT')}`} s="richiesta sui diritti: 30 giorni (art. 12 GDPR)" />}
    </div>
    <p className="amm-testo">{s.testo}</p>
    {s.risposta && <><p className="amm-sez">Risposta {s.risposto ? `mandata il ${quando(s.risposto)}` : 'in bozza'}</p><p className="amm-testo">{s.risposta}</p></>}
    {s.stato !== 'chiusa' && <>
      <p className="amm-sez">Rispondi</p>
      <div className="amm-pronte">{PRONTE.map(([t, x]) => <button key={t} type="button" onClick={() => setRisp(x)}>{t}</button>)}</div>
      <textarea className="amm-campo amm-area" rows={6} value={risp} onChange={(e) => setRisp(e.target.value)} placeholder="La risposta arriva per email a chi ha scritto" />
      <button type="button" className="amm-cta" disabled={!risp.trim()} onClick={() => void cambia({ risposta: risp, invia: true })}>Manda la risposta</button>
      <div className="amm-altri">
        {s.stato === 'nuova' && <button type="button" onClick={() => void cambia({ stato: 'in_corso' })}>Segna «in corso»</button>}
        <button type="button" onClick={() => void cambia({ stato: 'chiusa' })}>Chiudi</button>
      </div>
    </>}
    {errore && <p className="im-err" role="alert">{errore}</p>}
  </>;
  if (inAssistenza) return <InAssistenza id={inAssistenza} esci={() => setInAssistenza(null)} />;
  return <>
    <AssistenzeAperte entra={setInAssistenza} />
    <Ripristini />
    <div className="acc-modulo"><Sospensioni /><Ammessi /></div>
    <p className="amm-sez">Segnalazioni</p>
    <div className="amm-filtri"><button type="button" aria-current={!chiuse ? 'true' : undefined} onClick={() => setChiuse(false)}>Aperte {chiuse ? '' : l?.length ?? ''}</button><button type="button" aria-current={chiuse ? 'true' : undefined} onClick={() => setChiuse(true)}>Chiuse</button></div>
    {errore && <p className="im-err" role="alert">{errore}</p>}
    <div className="amm-box">{l?.map((x) => {
      const gg = x.scadenza ? Math.ceil((Date.parse(x.scadenza) - Date.now()) / 86_400_000) : null;
      return <button key={x.id} type="button" className="amm-riga amm-tocca" onClick={() => setAperta(x.id)}>
        <span className="amm-ico" style={x.tipo === 'diritti' ? { borderColor: 'var(--male, #c0392b)' } : undefined} aria-hidden="true">{TIPO[x.tipo]?.[0]}</span>
        <span><b>«{x.testo.slice(0, 60)}{x.testo.length > 60 ? '…' : ''}»</b><small>{x.email} · {x.fonte === 'app' ? 'dall’app' : 'email'} · {quando(x.creato)} · {STATO[x.stato]}{gg !== null ? ` · scade fra ${gg} gg` : ''}</small></span>
      </button>; })}
      {l && !l.length && <p className="amm-nota" style={{ padding: 12 }}>{chiuse ? 'Nessuna chiusa.' : 'Niente da fare.'}</p>}
    </div>
    <AnnotaEmail fatto={carica} />
  </>;
}

function AnnotaEmail({ fatto }: { fatto: () => void }) {
  const [aperto, setAperto] = useState(false);
  const [email, setEmail] = useState(''); const [tipo, setTipo] = useState('domanda'); const [testo, setTesto] = useState('');
  const [errore, setErrore] = useState('');
  if (!aperto) return <button type="button" className="amm-cta chiaro" onClick={() => setAperto(true)}>✉️ Annota un’email arrivata al supporto</button>;
  return <div className="amm-annota">
    <input className="amm-campo" type="email" placeholder="email di chi ha scritto" value={email} onChange={(e) => setEmail(e.target.value)} />
    <select className="amm-campo" value={tipo} onChange={(e) => setTipo(e.target.value)}>{Object.entries(TIPO).map(([k, [, t]]) => <option key={k} value={k}>{t}</option>)}</select>
    <textarea className="amm-campo amm-area" rows={4} placeholder="cosa chiede, in breve (niente dati sanitari)" value={testo} onChange={(e) => setTesto(e.target.value)} />
    <button type="button" className="amm-cta" onClick={() => chiama(Ok, '/api/pannello/segnalazioni', post({ email, tipo, testo })).then(() => { setAperto(false); setEmail(''); setTesto(''); fatto(); }, (x) => setErrore(messaggio(x)))}>Annota</button>
    {errore && <p className="im-err" role="alert">{errore}</p>}
  </div>;
}

export default function Pannello({ onChiudi }: { onChiudi: () => void }) {
  const [stato, setStato] = useState<z.infer<typeof Stato> | null>(null);
  const [vista, setVista] = useState<Vista>('panoramica');
  const [errore, setErrore] = useState('');
  const carica = useCallback(() => {
    chiama(Stato, '/api/pannello/stato').then(setStato, (x) => setErrore(x instanceof ErroreRichiesta && x.stato === 404 ? 'Questa pagina non esiste.' : messaggio(x)));
  }, []);
  useEffect(carica, [carica]);
  const chiudi = async () => { await chiama(Ok, '/api/pannello/chiudi', post()).catch(() => undefined); onChiudi(); };
  return <div className="amm"><Conferma />
    <div className="amm-testa"><b>🛡️ Pannello</b><button type="button" onClick={() => void (stato?.aperto ? chiudi() : onChiudi())}>{stato?.aperto ? 'Chiudi ed esci' : '‹ Torna a Quadro'}</button></div>
    {errore && <p className="amm-nota" role="alert">{errore}</p>}
    {stato && !stato.aperto && <Entrata stato={stato} aperto={carica} />}
    {stato?.aperto && <>
      {stato.modo !== 'passkey' && <p className="amm-avviso">Aperto {stato.modo === 'emergenza' ? 'con la chiave d’emergenza' : 'con un codice di recupero'}: aggiungi una passkey nuova e genera codici nuovi{stato.modo === 'emergenza' ? ', poi togli la chiave dai segreti del Worker' : ''}.</p>}
      <nav className="amm-schede" aria-label="Viste del pannello">
        {([['panoramica', 'Panoramica'], ['utenti', 'Utenti'], ['desk', 'Service desk'], ['sistema', 'Sistema']] as const).map(([k, t]) =>
          <button key={k} type="button" aria-current={vista === k ? 'page' : undefined} onClick={() => setVista(k)}>{t}</button>)}
      </nav>
      {vista === 'panoramica' && <VistaPanoramica />}
      {vista === 'sistema' && <VistaSistema stato={stato} ricarica={carica} />}
      {vista === 'utenti' && <VistaUtenti />}
      {vista === 'desk' && <VistaDesk />}
    </>}
  </div>;
}

/* ------------------------------------------------------------------ assistenza su richiesta (0055, AS3–AS4) */
const AssRiga = z.object({ id: z.string(), ambito: z.string(), correggere: z.boolean(), motivo: z.string(), creata: z.string(), scade: z.string(), chi: z.string() });
const AMBITO: Record<string, string> = { elemento: 'un elemento', percorso: 'un percorso', scheda: 'tutta la scheda' };
const fraOre = (s: string) => { const h = Math.max(0, Math.round((Date.parse(s) - Date.now()) / 3600_000)); return h < 48 ? `${h} h` : `${Math.round(h / 24)} giorni`; };

function AssistenzeAperte({ entra }: { entra: (id: string) => void }) {
  const [l, setL] = useState<z.infer<typeof AssRiga>[] | null>(null);
  const [scelta, setScelta] = useState<string | null>(null);
  useEffect(() => { chiama(z.array(AssRiga), '/api/pannello/assistenze').then(setL, () => setL([])); }, []);
  if (!l?.length) return null;
  const a = l.find((x) => x.id === scelta);
  return <>
    <p className="amm-sez">Assistenza aperta · {l.length}</p>
    <div className="amm-box">{l.map((x) => <button key={x.id} type="button" className="amm-riga amm-tocca" aria-expanded={scelta === x.id} onClick={() => setScelta(scelta === x.id ? null : x.id)}>
      <span className="amm-ico" aria-hidden="true">🛟</span>
      <span><b>{x.chi} · {AMBITO[x.ambito]}</b><small>«{x.motivo.slice(0, 70)}{x.motivo.length > 70 ? '…' : ''}» · scade fra {fraOre(x.scade)}</small></span>
    </button>)}</div>
    {a && <div className="amm-box">
      <Riga ico="🙋" t="Chi chiede" s={a.chi} />
      <Riga ico="👁" t="Cosa vedi" s={AMBITO[a.ambito]!} />
      <Riga ico="✏️" t="Puoi" s={a.correggere ? 'vedere e correggere titoli, date e «nasce da»' : 'solo vedere'} />
      <Riga ico="⏳" t="Scade" s={quando(a.scade)} />
      <p className="amm-testo">{a.motivo}</p>
      <button type="button" className="amm-cta" onClick={() => entra(a.id)}>Entra in assistenza</button>
      <p className="amm-nota">Il nome della persona seguita lo vedi solo entrando, e solo dentro quello che è stato aperto. Ogni lettura e ogni correzione va nel registro della scheda.</p>
    </div>}
  </>;
}

const EvAss = z.object({ id: z.string(), data: z.string(), tipo: z.string(), tit: z.string(), origine_id: z.string().nullable() });
const Dentro = z.object({ assistenza: AssRiga, persona: z.string(), eventi: z.array(EvAss), modifiche: z.array(z.object({ id: z.string(), evento_id: z.string() }).passthrough()) });
const ICO_EV: Record<string, string> = { visita: '🩺', esame: '🩸', imaging: '📡', terapia: '💉', nota: '📝' };

function InAssistenza({ id, esci }: { id: string; esci: () => void }) {
  const [x, setX] = useState<z.infer<typeof Dentro> | null>(null);
  const [errore, setErrore] = useState('');
  const [modifica, setModifica] = useState<string | null>(null);
  const [campi, setCampi] = useState<{ tit: string; data: string; origine_id: string }>({ tit: '', data: '', origine_id: '' });
  const [nota, setNota] = useState('');
  const carica = useCallback(() => { chiama(Dentro, `/api/pannello/assistenze/${id}`).then(setX, (e) => setErrore(messaggio(e))); }, [id]);
  useEffect(carica, [carica]);
  if (!x) return <>{errore ? <><p className="im-err" role="alert">{errore}</p><button type="button" className="amm-indietro" onClick={esci}>‹ Service desk</button></> : <p className="amm-nota">Carico…</p>}</>;
  const per = new Map(x.eventi.map((e) => [e.id, e]));
  const salva = async (ev: z.infer<typeof EvAss>) => {
    const corpo: Record<string, string | null> = {};
    if (campi.tit !== ev.tit) corpo.tit = campi.tit;
    if (campi.data !== ev.data) corpo.data = campi.data;
    if ((campi.origine_id || null) !== ev.origine_id) corpo.origine_id = campi.origine_id || null;
    if (!Object.keys(corpo).length) { setModifica(null); return; }
    setErrore('');
    try { await chiama(z.unknown(), `/api/pannello/assistenze/${id}/eventi/${ev.id}`, { method: 'PATCH', body: JSON.stringify(corpo) }); setModifica(null); carica(); } catch (e) { setErrore(messaggio(e)); }
  };
  const chiudi = async () => {
    try { await chiama(z.unknown(), `/api/pannello/assistenze/${id}/chiudi`, post({ nota })); esci(); } catch (e) { setErrore(messaggio(e)); }
  };
  return <>
    <div className="amm-avviso" role="status">🛟 Sei in assistenza per {x.assistenza.chi} · {x.persona} · fino a {quando(x.assistenza.scade)}
      <button type="button" className="amm-esci" onClick={esci}>Esci</button></div>
    <p className="amm-testo">«{x.assistenza.motivo}»</p>
    <p className="amm-sez">{AMBITO[x.assistenza.ambito]} · {x.eventi.length} elementi{x.assistenza.correggere ? '' : ' · solo vedere'}</p>
    <div className="amm-box">{x.eventi.map((ev) => {
      const corretto = x.modifiche.some((m) => m.evento_id === ev.id);
      if (modifica === ev.id) return <div key={ev.id} className="amm-riga" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
        <label className="amm-nota" htmlFor="as-tit">Titolo</label>
        <input id="as-tit" className="amm-campo" value={campi.tit} maxLength={200} onChange={(e) => setCampi({ ...campi, tit: e.target.value })} />
        <label className="amm-nota" htmlFor="as-data">Data</label>
        <input id="as-data" className="amm-campo" type="date" value={campi.data} onChange={(e) => setCampi({ ...campi, data: e.target.value })} />
        <label className="amm-nota" htmlFor="as-orig">Nasce da</label>
        <select id="as-orig" className="amm-campo" value={campi.origine_id} onChange={(e) => setCampi({ ...campi, origine_id: e.target.value })}>
          <option value="">— nessun passo (apre un percorso)</option>
          {x.eventi.filter((o) => o.id !== ev.id && o.data <= (campi.data || ev.data)).map((o) => <option key={o.id} value={o.id}>{o.tit} · {o.data.split('-').reverse().join('/')}</option>)}
        </select>
        <div className="amm-altri"><button type="button" onClick={() => void salva(ev)}>Salva la correzione</button><button type="button" onClick={() => setModifica(null)}>Annulla</button></div>
      </div>;
      return <div key={ev.id} className="amm-riga">
        <span className="amm-ico" aria-hidden="true">{ICO_EV[ev.tipo] ?? '📌'}</span>
        <span><b>{ev.tit || 'Senza titolo'}</b><small>{ev.data.split('-').reverse().join('/')}{ev.origine_id ? ` · nasce da «${per.get(ev.origine_id)?.tit ?? 'un passo fuori'}»` : ''}{corretto ? ' · corretto da te' : ''}</small></span>
        {x.assistenza.correggere && <button type="button" className="amm-mini" onClick={() => { setModifica(ev.id); setCampi({ tit: ev.tit, data: ev.data, origine_id: ev.origine_id ?? '' }); }}>correggi</button>}
      </div>; })}</div>
    <p className="amm-nota">Fuori da qui non vedi niente: né le altre parti della scheda, né i documenti, né le medicine. Per altro serve un nuovo accesso dell’utente.</p>
    {errore && <p className="im-err" role="alert">{errore}</p>}
    <p className="amm-sez">Chiudi il ticket</p>
    <textarea className="amm-campo amm-area" rows={3} maxLength={500} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Una riga per l’utente: cosa hai fatto (arriva per email)" />
    <button type="button" className="amm-cta" onClick={() => void chiudi()}>Chiudi il ticket e l’accesso</button>
  </>;
}

/* ------------------------------------------------------------------ ripristino di una scheda (0057, AS5) */
const Rip = z.object({ id: z.string(), giorno: z.string(), motivo: z.string(), stato: z.string(), chiesto: z.string(), chiuso: z.string().nullable(), chi: z.string(),
  riepilogo: z.record(z.string(), z.record(z.string(), z.number())).nullable(), comando: z.string() });
const NOMI_T: Record<string, string> = { eventi: 'passi', allegati: 'documenti', farmaci: 'medicine', scadenze: 'cose da fare', misure: 'valori', problemi: 'diagnosi' };
const STATI: Record<string, string> = { chiesto: 'da preparare', pronto: 'pronto, aspetta la conferma dell’utente', fatto: 'fatto', annullato: 'annullato', fallito: 'non riuscito' };
const conta = (r: Record<string, number> | undefined) => (r && Object.keys(r).length ? Object.entries(r).map(([t, n]) => `${n} ${NOMI_T[t] ?? t}`).join(', ') : 'niente');

function Ripristini() {
  const [l, setL] = useState<z.infer<typeof Rip>[] | null>(null);
  const [scelta, setScelta] = useState<string | null>(null);
  const [errore, setErrore] = useState('');
  const [copiato, setCopiato] = useState(false);
  const carica = useCallback(() => { chiama(z.array(Rip), '/api/pannello/ripristini').then(setL, () => setL([])); }, []);
  useEffect(carica, [carica]);
  if (!l?.length) return null;
  const a = l.find((x) => x.id === scelta);
  const caricaFile = async (f: File | undefined) => {
    if (!f || !a) return;
    setErrore('');
    try { await chiama(z.unknown(), `/api/pannello/ripristini/${a.id}/foto`, { method: 'POST', body: await f.text() }); carica(); } catch (x) { setErrore(messaggio(x)); }
  };
  return <>
    <p className="amm-sez">Ripristini · {l.filter((x) => x.stato === 'chiesto').length} da preparare</p>
    <div className="amm-box">{l.map((x) => <button key={x.id} type="button" className="amm-riga amm-tocca" aria-expanded={scelta === x.id} onClick={() => setScelta(scelta === x.id ? null : x.id)}>
      <span className="amm-ico" aria-hidden="true">🗂️</span>
      <span><b>{x.chi} · com’era il {x.giorno.split('-').reverse().join('/')}</b><small>{STATI[x.stato] ?? x.stato} · «{x.motivo.slice(0, 60)}{x.motivo.length > 60 ? '…' : ''}»</small></span>
    </button>)}</div>
    {a && <div className="amm-box">
      <p className="amm-testo">«{a.motivo}»</p>
      {a.stato === 'chiesto' && <>
        <p className="amm-nota"><b>1.</b> Sul tuo computer, nella cartella del progetto, con la chiave privata delle copie:</p>
        <pre className="amm-cmd">{a.comando}</pre>
        <button type="button" className="amm-mini" onClick={() => { void navigator.clipboard?.writeText(a.comando); setCopiato(true); }}>{copiato ? '✓ copiato' : 'Copia il comando'}</button>
        <p className="amm-nota"><b>2.</b> Carica qui il file che scrive (<code>ripristino-{a.id}.json</code>), poi cancellalo dal computer.</p>
        <label className="amm-cta" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center' }}>Carica il file preparato<input type="file" accept="application/json,.json" hidden onChange={(e) => void caricaFile(e.target.files?.[0])} /></label>
        <p className="amm-nota">Qui vedi solo quante cose cambiano, mai quali. Annota il ripristino in ACCESSI-AMMINISTRATIVI (motivo: richiesta dell’utente).</p>
      </>}
      {a.riepilogo && <>
        <Riga ico="↩️" t="Tornano" s={conta(a.riepilogo.torna)} />
        <Riga ico="🔁" t="Tornano com’erano" s={conta(a.riepilogo.cambia)} />
        <Riga ico="🗑️" t="Spariscono (nel cestino 30 giorni)" s={conta(a.riepilogo.sparisce)} />
        {a.stato === 'pronto' && <p className="amm-nota">L’utente ha ricevuto un’email: vede l’elenco nella scheda e conferma lui.</p>}
      </>}
      {errore && <p className="im-err" role="alert">{errore}</p>}
    </div>}
  </>;
}
