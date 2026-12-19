/*
 * Il pannello dell'amministratore (19/12/2026, canvas AD0-AD5), su #/pannello. Si apre con la passkey; se è persa con un
 * codice di recupero o con la chiave d'emergenza. Panoramica e Sistema sono pronte; Utenti e Service desk arrivano dopo.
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
  return <div className="pn-kpi"><span><b>{t}</b>{s && <small>{s}</small>}</span><em style={col ? { color: col } : undefined}>{v}</em>
    <i className={d === undefined ? '' : d > 0 ? 'su' : d < 0 ? 'giu' : ''}>{d === undefined ? '' : d > 0 ? `+${d}` : d < 0 ? `−${-d}` : '='}</i></div>;
}
function Riga({ ico, t, s, col }: { ico: string; t: string; s: string; col?: string }) {
  return <div className="pn-riga"><span className="pn-ico" style={col ? { borderColor: col } : undefined} aria-hidden="true">{ico}</span><span><b>{t}</b><small>{s}</small></span></div>;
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
  return <div className="pn-entrata">
    <h1>Pannello di Quadro</h1>
    <p className="pn-nota">Solo per chi amministra. Si chiude dopo 30 minuti senza usarlo; ogni ingresso va nel registro.</p>
    {modo === 'passkey' && <button type="button" className="pn-cta" disabled={invio} onClick={() => void prova(async () => {
      const o = await chiama(Opz, '/api/pannello/apri/opzioni', post());
      await chiama(Ok, '/api/pannello/apri', post({ passkey: { sfida: o.sfida, risposta: await startAuthentication({ optionsJSON: o.opzioni as never }) } }));
    })}>{invio ? 'Attendo…' : '🔐 Conferma con la passkey'}</button>}
    {modo !== 'passkey' && <>
      <label className="pn-eti" htmlFor="pn-k">{modo === 'codice' ? 'Un codice di recupero (quelli stampati)' : 'La chiave d’emergenza (dai segreti del Worker)'}</label>
      <input id="pn-k" className="pn-campo" value={testo} onChange={(e) => setTesto(e.target.value)} autoComplete="off" spellCheck={false}
        placeholder={modo === 'codice' ? 'XXXX-XXXX-XXXX' : ''} type={modo === 'emergenza' ? 'password' : 'text'} />
      <button type="button" className="pn-cta" disabled={invio || !testo.trim()} onClick={() => void prova(() => chiama(Ok, '/api/pannello/apri', post(modo === 'codice' ? { codice: testo } : { emergenza: testo })))}>{invio ? 'Attendo…' : 'Apri il pannello'}</button>
      <p className="pn-nota">Ti arriva un’email ogni volta che il pannello si apre senza passkey.</p>
    </>}
    {errore && <p className="im-err" role="alert">{errore}</p>}
    <div className="pn-altri">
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
  if (!p) return <p className="pn-nota">{errore || 'Carico…'}</p>;
  const { uso, funzioni: f, servizio: s } = p;
  const pr = giorniDa(s.ultima_prova_ripristino), cp = giorniDa(s.ultima_copia);
  return <>
    <p className="pn-sez">Uso · ultimi 7 giorni</p>
    <div className="pn-box">
      <Kpi t="Utenti attivi" s={`entrati almeno una volta · su ${uso.utenti} iscritti`} v={uso.attivi} d={uso.attivi - uso.attivi_prima} />
      <Kpi t="Schede seguite" s="con qualcosa scritto negli ultimi 30 giorni" v={uso.schede} />
      <Kpi t="Nuove registrazioni" s={uso.nuovi_senza_scheda ? `${uso.nuovi_senza_scheda} ancora senza scheda` : 'tutte con una scheda'} v={uso.nuovi} />
      <Kpi t="Partono davvero" s={`scrivono qualcosa nei primi 7 giorni · su ${uso.partono_su}`} v={uso.partono === null ? '—' : `${uso.partono}%`} />
      <Kpi t="Tornano" s={`ancora attivi dopo 2 settimane · su ${uso.tornano_su}`} v={uso.tornano === null ? '—' : `${uso.tornano}%`} />
    </div>
    <p className="pn-sez">Cosa usano · 7 giorni</p>
    <div className="pn-box">
      <Kpi t="Dosi segnate" v={f.dosi} col="var(--terapia)" />
      <Kpi t="Visite, esami e altro scritti" v={f.eventi} col="var(--visita)" />
      <Kpi t="Documenti caricati" v={f.documenti} col="var(--esame)" />
      <Kpi t="Letture con l’AI" v={f.letture_ai} col="var(--imaging)" />
    </div>
    <p className="pn-sez">Il servizio · {s.ambiente} {s.versione}</p>
    <div className="pn-box">
      <Riga ico={cp <= 1 ? '✅' : '⚠️'} col={cp <= 1 ? 'var(--esame)' : 'var(--terapia)'} t="Ultima copia" s={s.ultima_copia ? quando(s.ultima_copia) : 'nessuna copia trovata'} />
      <Riga ico={pr <= 31 ? '✅' : '⚠️'} col={pr <= 31 ? 'var(--esame)' : 'var(--terapia)'} t="Prova di ripristino" s={s.ultima_prova_ripristino ? `l’ultima annotata qui: ${quando(s.ultima_prova_ripristino)}` : 'mai annotata qui: si segna da «Sistema»'} />
      <Riga ico={s.errori_ieri ? '🧩' : '✅'} t="Errori ieri" s={s.errori_ieri ? `${s.errori_ieri}: il dettaglio è nell’email del mattino` : 'nessuno'} />
      <Riga ico={s.accessi_negati_24h >= 30 ? '🚨' : '🚪'} t="Accessi rifiutati · 24 ore" s={String(s.accessi_negati_24h)} />
    </div>
    <p className="pn-nota">Solo conteggi: niente schede, niente dati sanitari. Le famiglie inventate non contano.</p>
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
    <p className="pn-sez">Se perdi la passkey</p>
    <div className="pn-box">
      <Riga ico="🔐" t="Passkey su questo account" s={stato.passkey ? `${stato.passkey} · meglio averne due (telefono e computer, o una chiavetta)` : 'nessuna: aggiungila da «Il tuo account»'} col={stato.passkey >= 2 ? 'var(--esame)' : 'var(--terapia)'} />
      <Riga ico="🧾" t="Codici di recupero" s={stato.codici_rimasti ? `${stato.codici_rimasti} ancora validi su 10` : 'nessuno: generali e stampali'} col={stato.codici_rimasti ? 'var(--esame)' : 'var(--terapia)'} />
      <Riga ico="🗝️" t="Chiave d’emergenza" s={stato.emergenza_impostata ? 'impostata nei segreti del Worker: toglila se non serve più' : 'non impostata (normale): si mette a mano solo se servono passkey e codici persi'} />
    </div>
    {codici ? <div className="pn-codici" role="status">
      <p><b>Ecco i tuoi 10 codici.</b> Si vedono solo adesso: stampali o scrivili e tienili lontano dal telefono. Ognuno vale una volta.</p>
      <ol>{codici.map((k) => <li key={k}>{k}</li>)}</ol>
      <button type="button" className="pn-cta" onClick={() => window.print()}>Stampa</button>
    </div> : <button type="button" className="pn-cta" onClick={() => void nuovi()}>{stato.codici_rimasti ? 'Genera codici nuovi' : 'Genera i codici di recupero'}</button>}
    <p className="pn-sez">Copie</p>
    <div className="pn-box">
      <Riga ico="🧪" t="Prova di ripristino del mese" s="si fa dal tuo computer (docs/RIPRISTINO.md); poi segnala qui" />
    </div>
    <button type="button" className="pn-cta chiaro" onClick={() => void chiama(Ok, '/api/pannello/ripristino-provato', post({ nota: '' })).then(() => setFatto('Annotata: la Panoramica la conta da adesso'), (x) => setErrore(messaggio(x)))}>Ho fatto la prova di ripristino</button>
    {fatto && <p className="pn-ok" role="status">✓ {fatto}</p>}
    {errore && <p className="im-err" role="alert">{errore}</p>}
  </>;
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
  return <div className="pn">
    <div className="pn-testa"><b>🛡️ Pannello</b><button type="button" onClick={() => void (stato?.aperto ? chiudi() : onChiudi())}>{stato?.aperto ? 'Chiudi ed esci' : '‹ Torna a Quadro'}</button></div>
    {errore && <p className="pn-nota" role="alert">{errore}</p>}
    {stato && !stato.aperto && <Entrata stato={stato} aperto={carica} />}
    {stato?.aperto && <>
      {stato.modo !== 'passkey' && <p className="pn-avviso">Aperto {stato.modo === 'emergenza' ? 'con la chiave d’emergenza' : 'con un codice di recupero'}: aggiungi una passkey nuova e genera codici nuovi{stato.modo === 'emergenza' ? ', poi togli la chiave dai segreti del Worker' : ''}.</p>}
      <nav className="pn-schede" aria-label="Viste del pannello">
        {([['panoramica', 'Panoramica'], ['utenti', 'Utenti'], ['desk', 'Service desk'], ['sistema', 'Sistema']] as const).map(([k, t]) =>
          <button key={k} type="button" aria-current={vista === k ? 'page' : undefined} onClick={() => setVista(k)}>{t}</button>)}
      </nav>
      {vista === 'panoramica' && <VistaPanoramica />}
      {vista === 'sistema' && <VistaSistema stato={stato} ricarica={carica} />}
      {(vista === 'utenti' || vista === 'desk') && <p className="pn-nota">In arrivo: come nei mockup sul canvas.</p>}
    </>}
  </div>;
}
