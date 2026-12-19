/*
 * Il pannello dell'amministratore (19/12/2026, canvas AD0-AD5), su #/pannello. Si apre con la passkey; se è persa con un
 * codice di recupero o con la chiave d'emergenza. Panoramica, Utenti, Service desk e Sistema.
 * Solo account, conteggi e stato: mai le schede né dati sanitari (regola 9).
 */
import { useCallback, useEffect, useState } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { z } from 'zod';
import { chiama, ErroreRichiesta, messaggio, post } from '../api';

const Stato = z.object({ aperto: z.boolean(), modo: z.string().nullable(), codici_rimasti: z.number(), passkey: z.number(), emergenza_impostata: z.boolean() });
const Panoramica = z.object({
  uso: z.object({ attivi: z.number(), attivi_prima: z.number(), utenti: z.number(), nuovi: z.number(), nuovi_senza_scheda: z.number(), schede: z.number(),
    partono: z.number().nullable(), partono_su: z.number(), tornano: z.number().nullable(), tornano_su: z.number() }),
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
    if (stato.codici_rimasti && !confirm('I codici che hai adesso smetteranno di valere. Continuo?')) return;
    try { setCodici((await chiama(z.object({ codici: z.array(z.string()) }), '/api/pannello/codici', post())).codici); ricarica(); } catch (x) { setErrore(messaggio(x)); }
  };
  return <>
    <p className="amm-sez">Se perdi la passkey</p>
    <div className="amm-box">
      <Riga ico="🔐" t="Passkey su questo account" s={stato.passkey ? `${stato.passkey} · meglio averne due (telefono e computer, o una chiavetta)` : 'nessuna: aggiungila da «Il tuo account»'} col={stato.passkey >= 2 ? 'var(--esame)' : 'var(--terapia)'} />
      <Riga ico="🧾" t="Codici di recupero" s={stato.codici_rimasti ? `${stato.codici_rimasti} ancora validi su 10` : 'nessuno: generali e stampali'} col={stato.codici_rimasti ? 'var(--esame)' : 'var(--terapia)'} />
      <Riga ico="🗝️" t="Chiave d’emergenza" s={stato.emergenza_impostata ? 'impostata nei segreti del Worker: toglila se non serve più' : 'non impostata (normale): si mette a mano solo se servono passkey e codici persi'} />
    </div>
    {codici ? <div className="amm-codici" role="status">
      <p><b>Ecco i tuoi 10 codici.</b> Si vedono solo adesso: stampali o scrivili e tienili lontano dal telefono. Ognuno vale una volta.</p>
      <ol>{codici.map((k) => <li key={k}>{k}</li>)}</ol>
      <button type="button" className="amm-cta" onClick={() => window.print()}>Stampa</button>
    </div> : <button type="button" className="amm-cta" onClick={() => void nuovi()}>{stato.codici_rimasti ? 'Genera codici nuovi' : 'Genera i codici di recupero'}</button>}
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
  const carica = useCallback(() => { chiama(Utenti, `/api/pannello/utenti?filtro=${filtro}&q=${encodeURIComponent(q.length >= 3 ? q : '')}`).then(setU, (x) => setErrore(messaggio(x))); }, [filtro, q]);
  useEffect(() => { const t = setTimeout(carica, 250); return () => clearTimeout(t); }, [carica]);
  if (aperto) return <UnUtente id={aperto} indietro={() => { setAperto(null); carica(); }} />;
  return <>
    <input className="amm-campo amm-cerca" placeholder="🔍 Cerca per email o nome (almeno 3 lettere)" value={q} onChange={(e) => setQ(e.target.value)} />
    <div className="amm-filtri">{(['tutti', 'attivi', 'fermi', 'sospesi'] as const).map((f) =>
      <button key={f} type="button" aria-current={filtro === f ? 'true' : undefined} onClick={() => setFiltro(f)}>{f[0]!.toUpperCase() + f.slice(1)} {u?.conti[f] ?? ''}</button>)}</div>
    {errore && <p className="im-err" role="alert">{errore}</p>}
    <div className="amm-box">{u?.utenti.map((x) => (
      <button key={x.id} type="button" className="amm-riga amm-tocca" onClick={() => setAperto(x.id)}>
        <span className="amm-ico" aria-hidden="true">{(x.nome || x.email)[0]!.toUpperCase()}</span>
        <span><b>{x.email}{x.stato === 'sospeso' ? ' · sospeso' : ''}</b><small>dal {quando(x.creato).split(',')[0]} · {x.ultimo ? `ultimo accesso ${quando(x.ultimo)}` : 'mai rientrato'} · {x.schede} {x.schede === 1 ? 'scheda' : 'schede'}{x.passkey ? ' · passkey' : ''}</small></span>
      </button>))}
      {u && !u.utenti.length && <p className="amm-nota" style={{ padding: 12 }}>Nessuno.</p>}
    </div>
    <p className="amm-nota">Le email si vedono intere solo aprendo l’account, e l’apertura va nel registro.</p>
  </>;
}

function UnUtente({ id, indietro }: { id: string; indietro: () => void }) {
  const [d, setD] = useState<z.infer<typeof Dettaglio> | null>(null);
  const [esito, setEsito] = useState('');
  const [errore, setErrore] = useState('');
  const carica = useCallback(() => { chiama(Dettaglio, `/api/pannello/utenti/${id}`).then(setD, (x) => setErrore(messaggio(x))); }, [id]);
  useEffect(carica, [carica]);
  const fai = (url: string, corpo: unknown, ok: string, chiedi?: string) => {
    if (chiedi && !confirm(chiedi)) return;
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
      {d.stato === 'attivo' && <button type="button" className="amm-riga amm-tocca" onClick={() => fai(`/api/pannello/utenti/${id}/come-entrare`, {}, 'Email mandata')}><span className="amm-ico" aria-hidden="true">✉️</span><span><b>Mandagli come entrare</b><small>se il codice non arriva o non sa come fare</small></span></button>}
      <button type="button" className="amm-riga amm-tocca" onClick={() => fai(`/api/pannello/utenti/${id}/sessioni-chiudi`, {}, 'Sessioni chiuse', 'Dovrà rientrare su ogni dispositivo. Continuo?')}><span className="amm-ico" aria-hidden="true">🚪</span><span><b>Chiudi tutte le sessioni</b><small>deve rientrare su ogni dispositivo</small></span></button>
      {!d.sei_tu && (d.stato === 'attivo'
        ? <button type="button" className="amm-riga amm-tocca" onClick={() => fai(`/api/pannello/utenti/${id}/stato`, { stato: 'sospeso' }, 'Account sospeso', 'Non potrà entrare finché non lo riattivi. Continuo?')}><span className="amm-ico" style={{ borderColor: 'var(--terapia)' }} aria-hidden="true">⏸</span><span><b>Sospendi l’account</b><small>non entra finché non lo riattivi; le sue schede restano</small></span></button>
        : <button type="button" className="amm-riga amm-tocca" onClick={() => fai(`/api/pannello/utenti/${id}/stato`, { stato: 'attivo' }, 'Account riattivato')}><span className="amm-ico" aria-hidden="true">▶️</span><span><b>Riattiva l’account</b><small>può entrare di nuovo</small></span></button>)}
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
  ['Scaricare i propri dati', 'Puoi scaricare tutti i tuoi dati quando vuoi da «Il tuo account» → «Privacy» → «Scarica i tuoi dati» → «Scarica tutto»: è un file con tutto quello che hai inserito.'],
  ['Cancellare l’account', 'Puoi cancellare l’account da «Il tuo account» → «Cancella il mio account»: prima ti mostriamo cosa succede, poi hai 7 giorni per ripensarci. Se preferisci, rispondi a questa email confermando e lo facciamo noi.'],
];

function VistaDesk() {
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
  return <>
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
  return <div className="amm">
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
