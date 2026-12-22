/*
 * Decisioni condivise nell'app (doc 19, blocco 2 bis; mockup Del0–Del12, 14/12/2026).
 *
 *  - ConfermaChiSei: la passkey se c'è, altrimenti il codice via email (Del3);
 *  - ChiediEliminazione: cosa sparisce, cosa resta, chi conferma; se sei l'unico delegato la proposta di passare la
 *    famiglia; poi la richiesta come binario con «Annulla» (Del2, Del4, Del9);
 *  - RichiesteGestione: in «Richieste», confermo anch'io / fermala / annulla (Del5, Del7);
 *  - AvvisoRichiesta: in cima al quadro durante i 7 giorni (Del6);
 *  - Cestino: «Tolti di recente», 30 giorni per rimettere (Del11);
 *  - CancellaAccount: piano, conferma, 7 giorni con «Annulla» (Del10);
 *  - CancellaIMieiDati: la pagina pubblica per la persona assistita (Del12).
 */
import { chiedi } from './Conferma';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { z } from 'zod';
import { ChiediRipristino } from './Ripristino';
import { Tacche } from './Tacche';
import type { Io, SchedaInFamiglia } from '@quadro/shared';
import { api, chiama, messaggio, post } from '../api';
import { corto, giornoDi } from './comuni';

export type Prova = { sfida: string; risposta: unknown } | { codice: string };
const GIORNO = 86_400_000;
const giorno = (iso: string | null) => (iso ? corto(giornoDi(iso)) : '');

/* ----------------------------------------------------------- pezzi comuni */

function Riga({ ico, t, s, colore, onClick, dx }: { ico: string; t: ReactNode; s?: ReactNode; colore?: string; onClick?: () => void; dx?: ReactNode }) {
  const dentro = <><span className="dc-ico" style={colore ? { borderColor: colore } : undefined} aria-hidden="true">{ico}</span>
    <span className="dc-t"><b>{t}</b>{s && <small>{s}</small>}</span>{dx ?? (onClick && <span className="dc-v" aria-hidden="true">›</span>)}</>;
  return onClick ? <button type="button" className="dc-r" onClick={onClick}>{dentro}</button> : <div className="dc-r">{dentro}</div>;
}
function Gruppo({ eti, children }: { eti?: string; children: ReactNode }) {
  return <>{eti && <p className="dc-eti">{eti}</p>}<div className="dc-g">{children}</div></>;
}
/** Un foglio a tutto schermo, come il percorso del permesso. */
function Foglio({ testa, titolo, sotto, chiudi, children, piede, errore }: { testa: string; titolo: string; sotto?: ReactNode; chiudi: () => void; children: ReactNode; piede?: ReactNode; errore?: string }) {
  return <div className="cs-ov" role="dialog" aria-modal="true" aria-label={titolo}>
    <div className="cs-f">
      <div className="cs-testa"><small>{testa}</small><button type="button" className="icon" onClick={chiudi} aria-label="chiudi">✕</button></div>
      <h2 className="cs-tit">{titolo}</h2>
      {sotto && <p className="cs-sotto">{sotto}</p>}
      <div className="cs-corpo">{children}</div>
      {errore && <p className="im-err" role="alert">{errore}</p>}
      {piede && <div className="cs-piede">{piede}</div>}
    </div>
  </div>;
}

/* ---------------------------------------------------- confermare chi sei */

const Opzioni = z.union([z.object({ modo: z.literal('passkey'), sfida: z.string(), opzioni: z.record(z.string(), z.unknown()) }), z.object({ modo: z.literal('codice') })]);

/** Del3: con la passkey (Face ID, impronta, codice del telefono); il codice email solo se non c'è una passkey. */
export function ConfermaChiSei({ perche, pronto, etichetta = 'Conferma', colore = 'var(--male)' }: { perche: string; pronto: (p: Prova) => Promise<void>; etichetta?: string; colore?: string }) {
  const [o, setO] = useState<z.infer<typeof Opzioni> | null>(null);
  const [codice, setCodice] = useState('');
  const [errore, setErrore] = useState('');
  const [invio, setInvio] = useState(false);
  const carica = useCallback(async () => {
    setErrore('');
    try { setO(await chiama(Opzioni, '/api/auth/conferma/opzioni', post({ perche }))); } catch (x) { setErrore(messaggio(x)); }
  }, [perche]);
  useEffect(() => { void carica(); }, [carica]);
  const fai = async (p: () => Promise<Prova>) => {
    setErrore(''); setInvio(true);
    try { await pronto(await p()); } catch (x) {
      setErrore(x instanceof Error && x.name === 'NotAllowedError' ? 'Annullato: riprova quando vuoi' : messaggio(x));
      if (o?.modo === 'passkey') void carica();   // una sfida vale una volta
    } finally { setInvio(false); }
  };
  if (!o) return <div className="dc-chi">{errore ? <p className="im-err" role="alert">{errore}</p> : <p className="cs-nota">Preparo la conferma…</p>}</div>;
  if (o.modo === 'passkey') return <div className="dc-chi">
    <Gruppo><Riga ico="🔐" t="Con la passkey di questo telefono" s="Face ID, impronta o codice del telefono" colore="var(--ok, #71B392)" /></Gruppo>
    <p className="cs-nota">Chi ha attivato la passkey non usa il codice email per queste azioni: chi avesse solo la tua email non basta.</p>
    {errore && <p className="im-err" role="alert">{errore}</p>}
    <button type="button" className="cs-cta" style={{ background: colore }} disabled={invio}
      onClick={() => void fai(async () => ({ sfida: o.sfida, risposta: await startAuthentication({ optionsJSON: o.opzioni as never }) }))}>{invio ? 'Attendo…' : `${etichetta} con la passkey`}</button>
  </div>;
  return <div className="dc-chi">
    <p className="cs-eti">Il codice che ti abbiamo mandato per email</p>
    <input className="cs-codice" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codice} onChange={(e) => setCodice(e.target.value.replace(/\D/g, ''))} aria-label="Codice di 6 cifre" />
    <button type="button" className="tf-link" onClick={() => void carica()}>Mandamene un altro</button>
    {errore && <p className="im-err" role="alert">{errore}</p>}
    <button type="button" className="cs-cta" style={{ background: colore }} disabled={invio || codice.length !== 6} onClick={() => void fai(async () => ({ codice }))}>{invio ? 'Attendo…' : etichetta}</button>
  </div>;
}

/* ------------------------------------------------------------ le richieste */

export const RichiestaVista = z.object({
  id: z.string(), tipo: z.enum(['elimina_persona', 'ruolo', 'sposta_persona', 'account']),
  stato: z.enum(['attesa_conferma', 'in_attesa', 'fermata', 'annullata', 'scaduta', 'eseguita']),
  spazio_id: z.string().nullable(), spazio_nome: z.string(), persona_id: z.string().nullable(), persona_nome: z.string(),
  dati: z.record(z.string(), z.string()), bersaglio_nome: z.string(), richiesto_nome: z.string(), confermato_nome: z.string(), chiuso_nome: z.string(),
  creato: z.string(), confermato: z.string().nullable(), esegui_dopo: z.string().nullable(), scade: z.string(), chiuso: z.string().nullable(),
  serve_conferma: z.boolean(), mia: z.boolean(), posso_confermare: z.boolean(), perche_no: z.string(), posso_fermare: z.boolean(), posso_annullare: z.boolean(),
});
export type RichiestaVista = z.infer<typeof RichiestaVista>;
export const leggiRichieste = () => chiama(z.array(RichiestaVista), '/api/richieste-gestione');
const aperta = (r: RichiestaVista) => r.stato === 'attesa_conferma' || r.stato === 'in_attesa';

const NOME_RUOLO: Record<string, string> = { caregiver: 'aiuto', lettore: 'chi guarda soltanto', fuori: '' };
/** «Anna chiede di eliminare Mario» */
export function cosaChiede(r: RichiestaVista) {
  const chi = r.mia ? 'Hai chiesto' : `${r.richiesto_nome} chiede`;
  if (r.tipo === 'elimina_persona') return `${chi} di eliminare ${r.persona_nome || 'una scheda'}`;
  if (r.tipo === 'sposta_persona') return `${chi} di spostare ${r.persona_nome || 'una scheda'} in un altro gruppo`;
  if (r.tipo === 'account') return 'Hai chiesto di cancellare il tuo account';
  return r.dati.ruolo === 'fuori' ? `${chi} di togliere ${r.bersaglio_nome || 'un delegato'} dalla scheda di ${r.persona_nome || 'una persona'}` : `${chi} che ${r.bersaglio_nome || 'un delegato'} sia solo ${NOME_RUOLO[r.dati.ruolo ?? ''] ?? r.dati.ruolo} per ${r.persona_nome || 'una scheda'}`;
}
const FINALE: Record<RichiestaVista['tipo'], string> = { elimina_persona: 'La scheda viene eliminata', sposta_persona: 'La scheda passa all’altro gruppo', account: 'L’account viene cancellato', ruolo: 'Il ruolo cambia' };

type Fase = 'fatto' | 'ora' | 'poi' | 'no';
function Passo({ f, t, s }: { f: Fase; t: string; s?: string }) {
  return <div className={`dc-fase ${f}`}><span aria-hidden="true">{{ fatto: '✓', ora: '●', poi: '○', no: '✕' }[f]}</span><span><b>{t}</b>{s && <small>{s}</small>}</span></div>;
}
/** Del4 / Del7: la richiesta come binario, con le date. */
export function Binario({ r }: { r: RichiestaVista }) {
  const passi: ReactNode[] = [<Passo key="c" f="fatto" t={r.mia ? 'Hai chiesto' : `${r.richiesto_nome} ha chiesto`} s={giorno(r.creato)} />];
  if (r.serve_conferma) {
    passi.push(r.confermato ? <Passo key="k" f="fatto" t={`${r.confermato_nome || 'Un delegato'} ha confermato`} s={giorno(r.confermato)} />
      : r.stato === 'attesa_conferma' ? <Passo key="k" f="ora" t="Aspetta la conferma di un altro delegato" s={`se nessuno conferma, scade il ${giorno(r.scade)} senza fare niente`} />
        : <Passo key="k" f="poi" t="La conferma di un altro delegato" />);
  }
  if (r.stato === 'fermata') passi.push(<Passo key="x" f="no" t={`${r.chiuso_nome || 'Un delegato'} l’ha fermata`} s={giorno(r.chiuso)} />);
  else if (r.stato === 'annullata') passi.push(<Passo key="x" f="no" t={r.mia ? 'L’hai annullata' : `${r.chiuso_nome || 'Chi l’ha chiesta'} l’ha annullata`} s={giorno(r.chiuso)} />);
  else if (r.stato === 'scaduta') passi.push(<Passo key="x" f="no" t="È scaduta senza conferma" s={giorno(r.chiuso)} />);
  else {
    passi.push(<Passo key="a" f={r.stato === 'in_attesa' ? 'ora' : 'poi'} t="7 giorni per ripensarci" s="tutti ricevono un avviso; ogni delegato può fermarla" />);
    passi.push(<Passo key="e" f={r.stato === 'eseguita' ? 'fatto' : 'poi'} t={FINALE[r.tipo]} s={r.stato === 'eseguita' ? giorno(r.chiuso) : r.esegui_dopo ? `al più presto il ${giorno(r.esegui_dopo)}` : ''} />);
  }
  return <div className="dc-binario">{passi}</div>;
}

/** I 7 giorni per ripensarci, contati in tacche: quanti ne sono passati e quando succede. */
function InCorso({ r, fra }: { r: RichiestaVista; fra: string }) {
  const passati = Math.min(7, Math.max(0, 7 - Math.ceil((Date.parse(fra) - Date.now()) / GIORNO)));
  return <div className="dc-corso">
    <Tacche n={passati} di={7} tono="male" dice={`Passati ${passati} giorni su 7`} />
    <p>{r.mia ? 'L’hai chiesto tu' : `L’ha chiesto ${r.richiesto_nome}`} il {giorno(r.creato)}{r.confermato_nome ? `, con la conferma di ${r.confermato_nome}` : ''}. {FINALE[r.tipo]} il {giorno(fra)}, se nessuno la ferma.</p>
  </div>;
}

/** Le azioni su una richiesta: confermo anch'io, fermala, annulla. */
function Azioni({ r, fatto }: { r: RichiestaVista; fatto: () => Promise<void> }) {
  const [conferma, setConferma] = useState(false);
  const [errore, setErrore] = useState('');
  const fai = async (u: string, corpo?: unknown) => {
    setErrore('');
    try { await chiama(z.unknown(), `/api/richieste-gestione/${r.id}/${u}`, post(corpo ?? {})); setConferma(false); await fatto(); } catch (x) { setErrore(messaggio(x)); }
  };
  return <div className="dc-azioni">
    {r.posso_confermare && !conferma && <button type="button" className="cs-cta" style={{ background: 'var(--male)' }} onClick={() => setConferma(true)}>Confermo anch’io</button>}
    {conferma && <ConfermaChiSei perche="conferma" etichetta="Confermo" pronto={(prova) => fai('conferma', { prova })} />}
    {r.stato === 'attesa_conferma' && !r.posso_confermare && r.perche_no && !r.mia && <p className="cs-nota">Non puoi confermare: {r.perche_no}.</p>}
    {r.posso_fermare && <button type="button" className="dc-ferma" onClick={() => void fai('ferma')}>Fermala</button>}
    {r.posso_annullare && <button type="button" className="dc-ferma rosso" onClick={() => void fai('annulla')}>Annulla la richiesta</button>}
    {(r.posso_fermare || r.posso_confermare) && <p className="cs-nota">Fermandola, tutto resta com’è e chi l’ha chiesta lo sa.</p>}
    {errore && <p className="im-err" role="alert">{errore}</p>}
  </div>;
}

/** Del5 / Del7: in «Richieste», le decisioni della famiglia. */
export function RichiesteGestione({ esci }: { esci?: () => void }) {
  const [lista, setLista] = useState<RichiestaVista[] | null>(null);
  const [errore, setErrore] = useState('');
  const carica = useCallback(async () => { try { setLista(await leggiRichieste()); } catch (x) { setErrore(messaggio(x)); } }, []);
  useEffect(() => { void carica(); }, [carica]);
  if (!lista) return errore ? <p className="im-err" role="alert">{errore}</p> : null;
  if (!lista.length) return null;
  return <>
    <p className="ges-sez">Decisioni in corso</p>
    {lista.map((r) => (
      <section key={r.id} className={`dc-carta${aperta(r) ? '' : ' chiusa'}`} aria-label={cosaChiede(r)}>
        <b className="dc-cosa">{r.tipo === 'elimina_persona' ? '🗑️' : r.tipo === 'ruolo' ? '⭐' : r.tipo === 'account' ? '👤' : '↪'} {cosaChiede(r)}</b>
        {r.spazio_nome && <small className="dc-dove">famiglia «{r.spazio_nome}»</small>}
        {r.stato === 'in_attesa' && r.esegui_dopo ? <InCorso r={r} fra={r.esegui_dopo} /> : <Binario r={r} />}
        {aperta(r) && <Azioni r={r} fatto={carica} />}
        {r.stato === 'fermata' && r.mia && <div className="dc-dopo">
          <p className="cs-eti">Cosa puoi fare</p>
          <Gruppo>
            <Riga ico="💬" t={`Parlane con ${r.chiuso_nome || 'chi l’ha fermata'}`} s="e chiedi di nuovo: questa volta confermano tutti" />
            {esci && <Riga ico="🚪" t="Esci dalla scheda" s="subito, da «chi la vede»: gli altri tengono tutto" onClick={esci} />}
          </Gruppo>
        </div>}
      </section>
    ))}
  </>;
}

/** Del6: in cima al quadro, mentre su questa scheda c'è una richiesta aperta. */
export function AvvisoRichiesta({ personaId, vedi }: { personaId: string; vedi: () => void }) {
  const [r, setR] = useState<RichiestaVista | null>(null);
  const carica = useCallback(async () => {
    try { setR((await leggiRichieste()).find((x) => x.persona_id === personaId && aperta(x) && x.tipo !== 'ruolo') ?? null); } catch { setR(null); }
  }, [personaId]);
  useEffect(() => { void carica(); }, [carica]);
  if (!r) return null;
  const quando = r.esegui_dopo ? giorno(r.esegui_dopo) : '';
  return <div className="dc-avviso" role="status">
    <b>⏳ {r.stato === 'in_attesa'
      ? `${r.tipo === 'elimina_persona' ? 'Questa scheda sarà eliminata' : 'Questa scheda passerà a un altro gruppo'} il ${quando}`
      : `${cosaChiede(r)}: aspetta la conferma di un altro delegato`}</b>
    <span>{r.stato === 'in_attesa' ? `L’ha chiesto ${r.mia ? 'tu' : r.richiesto_nome}${r.confermato_nome ? ` e confermato ${r.confermato_nome}` : ''}. Fino ad allora tutto resta come prima.` : 'Finché nessuno conferma non succede niente.'}</span>
    <div className="dc-azioni riga">
      {r.posso_fermare && <button type="button" className="dc-ferma" onClick={() => void chiama(z.unknown(), `/api/richieste-gestione/${r.id}/ferma`, post({})).then(carica)}>Fermala</button>}
      {r.posso_annullare && <button type="button" className="dc-ferma rosso" onClick={() => void chiama(z.unknown(), `/api/richieste-gestione/${r.id}/annulla`, post({})).then(carica)}>Annulla</button>}
      <button type="button" className="tf-link" onClick={vedi}>Vedi la richiesta</button>
    </div>
    {!r.posso_fermare && !r.posso_annullare && <small>Solo i delegati possono fermarla.</small>}
  </div>;
}

/* ------------------------------------------------- chiedere di eliminare */

type Membro = SchedaInFamiglia['accessi'][number];
const nomeM = (m: Membro) => m.nome || m.email.split('@')[0]!;
const nuovo = (m: Membro) => !m.titolare_dal || Date.parse(m.titolare_dal) > Date.now() - 7 * GIORNO;

/** Del2 → Del3 → Del4 (e Del9 se sei l'unico responsabile). */
export function ChiediEliminazione({ persona, io, chiudi, fatto }: { persona: { id: string; nome: string; cognome?: string; stato?: string }; io: Io; chiudi: () => void; fatto: () => Promise<void> }) {
  const [f, setF] = useState<SchedaInFamiglia | null>(null);
  const [passo, setPasso] = useState<'piano' | 'passa' | 'chi' | 'fatto'>('piano');
  const [r, setR] = useState<RichiestaVista | null>(null);
  const [errore, setErrore] = useState('');
  const [nomeScritto, setNomeScritto] = useState('');
  useEffect(() => { void api.famiglie().then((fs) => setF(fs.flatMap((x) => x.persone).find((p) => p.id === persona.id) ?? null)).catch((x) => setErrore(messaggio(x))); }, [persona.id]);
  const nome = persona.nome;
  const testa = `Eliminare ${nome}`;
  if (!f) return <Foglio testa={testa} titolo={`Eliminare ${nome}`} chiudi={chiudi} errore={errore}><p className="cs-nota">Carico…</p></Foglio>;
  const altri = f.accessi.filter((m) => m.utente_id !== io.id);
  /* se è la tua scheda decidi tu; se la persona ha il suo account, conferma solo lei */
  const altriResp = f.decido ? [] : altri.filter((m) => (f.di_utente && f.di_utente !== io.id ? m.utente_id === f.di_utente : m.livello === 'titolare'));

  /* una scheda in bozza ha solo l'anagrafica: si toglie subito, riscrivendo il nome */
  if (persona.stato === 'bozza') return <Foglio testa={testa} titolo={`Togliere la scheda di ${nome}`} sotto="È ancora in bozza: c’è solo l’anagrafica. Si toglie subito." chiudi={chiudi} errore={errore}
    piede={<button type="button" className="cs-cta" style={{ background: 'var(--male)' }} disabled={nomeScritto.trim().toLowerCase() !== nome.trim().toLowerCase()}
      onClick={() => void chiama(z.unknown(), `/api/persone/${persona.id}`, { method: 'DELETE', body: JSON.stringify({ conferma: nomeScritto }) }).then(async () => { await fatto(); chiudi(); }).catch((x) => setErrore(messaggio(x)))}>Togli la scheda</button>}>
    <p className="cs-eti">Per confermare scrivi «{nome}»</p>
    <input className="cs-campo" value={nomeScritto} onChange={(e) => setNomeScritto(e.target.value)} aria-label="Per confermare scrivi il nome della persona" />
  </Foglio>;

  if (passo === 'piano') return <Foglio testa={testa} titolo={`Eliminare ${nome}`} sotto="Passo 1 di 3 · cosa succede" chiudi={chiudi} errore={errore}
    piede={<button type="button" className="cs-cta" onClick={() => setPasso(!altriResp.length && altri.length && !f.mia ? 'passa' : 'chi')}>Avanti</button>}>
    <Gruppo eti="Sparisce per sempre">
      <Riga ico="📋" t="Visite, esami, valori, medicine, agenda" s="tutto ciò che c’è nella scheda" colore="var(--male)" />
      <Riga ico="📄" t="Documenti e foto" s="anche i file originali" colore="var(--male)" />
      {altri.length > 0 && <Riga ico="👥" t={`L’accesso di ${altri.map(nomeM).join(', ')} a ${nome}`} s="non vedranno più la scheda" colore="var(--male)" />}
    </Gruppo>
    <Gruppo eti="Resta">
      <Riga ico="🧾" t={`La prova del consenso di ${nome}`} s="segnata revocata; nessun dato sulla salute" />
      <Riga ico="🕘" t="Chi ha visto cosa" s="il registro, senza contenuti" />
    </Gruppo>
    <Gruppo eti="Chi deve confermare">
      {altriResp.length ? altriResp.map((m) => <Riga key={m.utente_id} ico="★" t={nomeM(m)} colore={nuovo(m) ? undefined : 'var(--avviso, #E8C468)'}
        s={nuovo(m) ? 'delegato da meno di 7 giorni · non può ancora confermare' : `${m.utente_id === f.di_utente ? 'è la sua scheda' : 'delegato'}${m.titolare_dal ? ` dal ${giorno(m.titolare_dal)}` : ''} · può confermare`} />)
        : <Riga ico="👤" t={f.decido ? 'È la tua scheda: decidi tu' : 'Sei l’unico delegato'} s="nessuno deve confermare: avrai 7 giorni per annullare" />}
    </Gruppo>
    {altriResp.length > 0 && altriResp.every(nuovo) && <p className="cs-nota">Nessuno può ancora confermare: la richiesta aspetterà (fino a 30 giorni).</p>}
  </Foglio>;

  if (passo === 'passa') return <Foglio testa={testa} titolo="Prima: vuoi passare la scheda?" chiudi={chiudi} errore={errore}
    sotto={`${altri.map(nomeM).join(' e ')} ${altri.length === 1 ? 'vede' : 'vedono'} ${nome}. Se uno di loro diventa delegato, puoi uscire e la scheda resta a loro.`}>
    <Gruppo>
      {altri.map((m) => <Riga key={m.utente_id} ico="🤝" t={`Rendi delegato ${nomeM(m)}`} s="e poi esci dalla scheda" colore="var(--info, #7FA9E0)" onClick={() => {
        void (async () => {
          if (!(await chiedi(`Passare la scheda a ${nomeM(m)}?`, `${nomeM(m)} diventa delegato e tu non vedi più la scheda di ${nome}.`, { si: 'Passa la scheda', rosso: true }))) return;
          try { await api.daiAccesso(f.id, m.utente_id, 'titolare'); await api.togliAccesso(f.id, io.id); await fatto(); location.assign('/'); }
          catch (x) { setErrore(messaggio(x)); }
        })();
      }} />)}
      <Riga ico="🗑️" t={`No, voglio eliminare ${nome}`} s="conferma che sei tu, poi 7 giorni per annullare" colore="var(--male)" onClick={() => setPasso('chi')} />
    </Gruppo>
    <p className="cs-nota">Chi vede la scheda riceve subito un avviso, senza nomi nell’email.</p>
  </Foglio>;

  if (passo === 'chi') return <Foglio testa={testa} titolo="Conferma che sei tu" sotto="Passo 2 di 3 · una richiesta così si fa solo da chi ha in mano il tuo telefono, non solo la tua email." chiudi={chiudi} errore={errore}>
    <ConfermaChiSei perche="elimina" etichetta="Chiedi di eliminare" pronto={async (prova) => {
      const x = await chiama(z.object({ id: z.string() }), `/api/persone/${persona.id}`, { method: 'DELETE', body: JSON.stringify({ prova }) });
      setR((await leggiRichieste()).find((y) => y.id === x.id) ?? null);
      setPasso('fatto');
      await fatto();
    }} />
  </Foglio>;

  return <Foglio testa={testa} titolo="Richiesta inviata" sotto={`${nome} non è ancora stato eliminato. Ecco cosa succede.`} chiudi={chiudi} errore={errore}
    piede={<>{r && <button type="button" className="dc-ferma rosso" onClick={() => void chiama(z.unknown(), `/api/richieste-gestione/${r.id}/annulla`, post({})).then(async () => { await fatto(); chiudi(); }).catch((x) => setErrore(messaggio(x)))}>Annulla la richiesta</button>}
      <button type="button" className="tf-link" onClick={chiudi}>Torna alla scheda</button></>}>
    {r && <Binario r={r} />}
  </Foglio>;
}

/* -------------------------------------------------------------- cestino */

const Tolto = z.object({ id: z.string(), tabella: z.string(), titolo: z.string(), tolto: z.string(), scade: z.string(), tolto_nome: z.string() });
const ICO: Record<string, string> = { eventi: '🩺', allegati: '📄', farmaci: '💊', scadenze: '📅', misure: '📈', problemi: '🏷️' };

/** Del11: ciò che è stato tolto negli ultimi 30 giorni; si rimette con un tocco. */
export function Cestino({ personaId, nome, puoScrivere, chiudi, rimesso }: { personaId: string; nome: string; puoScrivere: boolean; chiudi: () => void; rimesso: () => Promise<void> }) {
  const [lista, setLista] = useState<z.infer<typeof Tolto>[] | null>(null);
  const [errore, setErrore] = useState('');
  const carica = useCallback(async () => { try { setLista(await chiama(z.array(Tolto), `/api/persone/${personaId}/cestino`)); } catch (x) { setErrore(messaggio(x)); } }, [personaId]);
  useEffect(() => { void carica(); }, [carica]);
  return <Foglio testa={nome} titolo="Tolti di recente" sotto="Ultimi 30 giorni: poi sparisce davvero. Si vede e si rimette da ogni delegato e da chi aiuta." chiudi={chiudi} errore={errore}
    piede={<button type="button" className="cs-cta" onClick={chiudi}>Chiudi</button>}>
    {!lista ? <p className="cs-nota">Carico…</p> : !lista.length ? <p className="cs-nota">Niente, negli ultimi 30 giorni.</p> : <Gruppo>
      {lista.map((x) => <Riga key={x.id} ico={ICO[x.tabella] ?? '•'} t={x.titolo || 'senza titolo'} colore="var(--info, #7FA9E0)"
        s={`tolto da ${x.tolto_nome}, ${giorno(x.tolto)} · sparisce il ${giorno(x.scade)}`}
        dx={puoScrivere ? <button type="button" className="dc-ferma" onClick={() => void chiama(z.unknown(), `/api/cestino/${x.id}/rimetti`, post({})).then(async () => { await carica(); await rimesso(); }).catch((e) => setErrore(messaggio(e)))}>Rimetti</button> : undefined} />)}
    </Gruppo>}
    <p className="cs-nota">Se in un giorno si tolgono più di 10 cose da questa scheda, gli altri delegati ricevono un avviso.</p>
    {puoScrivere && <ChiediRipristino personaId={personaId} fatto={async () => { await rimesso(); chiudi(); }} />}
  </Foglio>;
}

/* ------------------------------------------------------ il tuo account */

const Piano = z.object({
  elimina: z.array(z.object({ id: z.string(), nome: z.string(), persone: z.number(), altri_membri: z.number() })),
  esci: z.array(z.object({ id: z.string(), nome: z.string() })),
  richiesta: z.object({ id: z.string(), esegui_dopo: z.string() }).nullable(),
});

/** Del10: cosa succede, chi sei, poi 7 giorni per ripensarci (si entra ancora, per annullare). */
export function CancellaAccount() {
  const [piano, setPiano] = useState<z.infer<typeof Piano> | null>(null);
  const [aperto, setAperto] = useState(false);
  const [chi, setChi] = useState(false);
  const [errore, setErrore] = useState('');
  const carica = useCallback(async () => { try { setPiano(await chiama(Piano, '/api/auth/cancella')); } catch (x) { setErrore(messaggio(x)); } }, []);
  useEffect(() => { void carica(); }, [carica]);
  if (piano?.richiesta) return <div className="dc-avviso" style={{ marginTop: 26 }}>
    <b>⏳ Il tuo account sarà cancellato il {giorno(piano.richiesta.esegui_dopo)}</b>
    <span>Fino ad allora puoi ripensarci: tutto resta com’è.</span>
    <div className="dc-azioni riga"><button type="button" className="dc-ferma" onClick={() => void chiama(z.unknown(), '/api/auth/cancella/annulla', post({})).then(carica).catch((x) => setErrore(messaggio(x)))}>Annulla la cancellazione</button></div>
    {errore && <p className="im-err" role="alert">{errore}</p>}
  </div>;
  if (!aperto) return <button type="button" className="pf-link male" style={{ marginTop: 20 }} onClick={() => setAperto(true)}>Cancella il mio account</button>;
  return <div className="cs-avviso completare" style={{ marginTop: 26 }}>
    <b>Cancellare il tuo account: cosa succede</b>
    <Gruppo>
      <Riga ico="👤" t="Il tuo accesso, l’email e i dispositivi" s="tra 7 giorni; fino ad allora puoi annullare" colore="var(--male)" />
      {piano?.esci.map((x) => <Riga key={x.id} ico="🚪" t={x.nome} s="ci sono altri delegati: ne esci e basta" />)}
      {piano?.elimina.map((x) => <Riga key={x.id} ico="⏳" t={x.nome} colore="var(--avviso, #E8C468)"
        s={`sei l’unico delegato: ${x.persone === 1 ? 'la scheda viene eliminata' : `le ${x.persone} schede vengono eliminate`}${x.altri_membri ? '; chi ne fa parte riceve un avviso e può chiederti di passargliela' : ''}`} />)}
    </Gruppo>
    <span>Restano, senza la tua email, solo le prove dei consensi e il registro di chi ha visto cosa.</span>
    {!chi ? <div style={{ display: 'flex', gap: 10 }}>
      <button type="button" className="pm-indietro" onClick={() => setAperto(false)}>Lascia stare</button>
      <button type="button" className="cs-cta" style={{ background: 'var(--male)' }} onClick={() => setChi(true)}>Avanti</button>
    </div> : <ConfermaChiSei perche="account" etichetta="Cancella il mio account" pronto={async (prova) => { await chiama(z.unknown(), '/api/auth/cancella', post({ prova })); await carica(); setAperto(false); setChi(false); }} />}
    {errore && <span className="acc-err" role="alert">{errore}</span>}
  </div>;
}

/* ------------------------------------------- la persona assistita chiede */

/** Del12: pagina pubblica (#/cancella-i-miei-dati), per chi ha dato il permesso col codice alla sua email. */
export function CancellaIMieiDati() {
  const [email, setEmail] = useState('');
  const [codice, setCodice] = useState('');
  const [passo, setPasso] = useState<'email' | 'codice' | 'fatto'>('email');
  const [errore, setErrore] = useState('');
  const [n, setN] = useState(0);
  const [invio, setInvio] = useState(false);
  const fai = async (f: () => Promise<void>) => { setErrore(''); setInvio(true); try { await f(); } catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); } };
  return <div className="cs-ov" style={{ position: 'static', minHeight: '100vh' }}>
    <div className="cs-f">
      <div className="cs-testa"><small>Quadro Clinico</small></div>
      {passo === 'fatto' ? <>
        <h2 className="cs-tit">Fatto</h2>
        <p className="cs-sotto">{n === 0 ? 'Non abbiamo trovato schede da cancellare con questa email.' : n === 1 ? 'La tua scheda è stata eliminata, con tutti i documenti.' : `${n} schede sono state eliminate, con tutti i documenti.`} Chi la seguiva ha ricevuto un avviso. Ti abbiamo mandato una conferma per email.</p>
      </> : <>
        <h2 className="cs-tit">Vuoi che i tuoi dati siano cancellati?</h2>
        <p className="cs-sotto">Se hai dato il permesso a qualcuno di seguire la tua salute su Quadro Clinico con il codice arrivato alla tua email, scrivi quella email: ti mandiamo un codice. Confermando, la tua scheda si elimina subito e nessuno può fermarlo.</p>
        {passo === 'email' ? <>
          <p className="cs-eti">La tua email</p>
          <input className="cs-campo" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nome@esempio.it" />
          <button type="button" className="cs-cta" style={{ background: 'var(--male)' }} disabled={invio || !email.includes('@')} onClick={() => void fai(async () => { await chiama(z.unknown(), '/api/assistito/cancella/codice', post({ email })); setPasso('codice'); })}>Mandami il codice</button>
        </> : <>
          <p className="cs-nota">Se questa email è quella del tuo permesso, ti è arrivato un codice. Vale 10 minuti.</p>
          <input className="cs-codice" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codice} onChange={(e) => setCodice(e.target.value.replace(/\D/g, ''))} aria-label="Codice di 6 cifre" />
          <button type="button" className="cs-cta" style={{ background: 'var(--male)' }} disabled={invio || codice.length !== 6} onClick={() => void fai(async () => {
            const r = await chiama(z.object({ eliminate: z.number() }), '/api/assistito/cancella', post({ email, codice })); setN(r.eliminate); setPasso('fatto'); })}>Cancella i miei dati</button>
        </>}
        <p className="cs-nota">Se il permesso era stato dato con la firma o con un modulo, scrivi a supporto@quadroclinico.it allegando un documento, o chiedilo a chi ti segue.</p>
        {errore && <p className="im-err" role="alert">{errore}</p>}
      </>}
    </div>
  </div>;
}

/** 0059 · Il rappresentante legale dice sì o no dal link della sua email, anche senza account (mockup CP5). Il token resta dopo il #. */
const COSA: Record<string, string> = { caregiver: 'vedere tutto e aggiungere visite, esami, medicine', lettore: 'vedere tutto, senza cambiare niente', emergenze: 'vedere solo allergie, medicine di adesso e chi chiamare' };
export function DecidiRappresentante() {
  const token = location.hash.slice(1);
  const [d, setD] = useState<{ persona: string; chiede: string; entra: string; livello: string } | null>(null);
  const [fatto, setFatto] = useState<'' | 'si' | 'no'>('');
  const [errore, setErrore] = useState(''), [invio, setInvio] = useState(false);
  useEffect(() => {
    chiama(z.object({ persona: z.string(), chiede: z.string(), entra: z.string(), livello: z.string() }), '/api/decidi/vedi', post({ token }))
      .then(setD).catch((x) => setErrore(messaggio(x)));
  }, [token]);
  const decidi = async (esito: 'si' | 'no') => { setErrore(''); setInvio(true); try { await chiama(z.unknown(), '/api/decidi', post({ token, esito })); setFatto(esito); } catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); } };
  return <div className="cs-ov" style={{ position: 'static', minHeight: '100vh' }}>
    <div className="cs-f">
      <div className="cs-testa"><small>Quadro Clinico</small></div>
      {fatto ? <>
        <h2 className="cs-tit">{fatto === 'si' ? 'Fatto: può entrare' : 'Fatto: non entra'}</h2>
        <p className="cs-sotto">{fatto === 'si' ? `${d?.entra ?? 'La persona'} può vedere la scheda di ${d?.persona ?? ''}${d?.entra.includes('@') ? ', quando accetta l’invito che abbiamo mandato a quell’indirizzo' : ''}. Se cambi idea, chiedi a chi segue la scheda di togliere l’accesso: lo può fare in ogni momento.` : 'Non vedrà la scheda. Chi aveva chiesto lo saprà dall’app.'}</p>
      </> : d ? <>
        <h2 className="cs-tit">Far entrare {d.entra} nella scheda di {d.persona}?</h2>
        <p className="cs-sotto">Lo chiede {d.chiede || 'chi segue la scheda'}. Decidi tu, come suo rappresentante legale. Con il sì, {d.entra} potrà {COSA[d.livello] ?? 'vedere la scheda'}.</p>
        <button type="button" className="cs-cta" disabled={invio} onClick={() => void decidi('si')}>Sì, può entrare</button>
        <button type="button" className="cs-cta" style={{ background: 'none', color: 'var(--ink)', border: '1px solid var(--line)', marginTop: 10 }} disabled={invio} onClick={() => void decidi('no')}>No</button>
        <p className="cs-nota">Qui vedi solo chi chiede e chi entrerebbe: i dati della scheda si vedono solo dentro Quadro. Il link vale una volta sola.</p>
      </> : !errore && <p className="cs-sotto">Un momento…</p>}
      {errore && <p className="im-err" role="alert">{errore}</p>}
    </div>
  </div>;
}

/** Un'azione che diventa richiesta (ruolo di un responsabile, spostare una scheda): cosa succede, poi chi sei. */
export function ConfermaFoglio({ titolo, sotto, chiudi, esegui }: { titolo: string; sotto: string; chiudi: () => void; esegui: (prova: Prova) => Promise<void> }) {
  return <Foglio testa="Serve una conferma" titolo={titolo} sotto={sotto} chiudi={chiudi}>
    <Gruppo eti="Come funziona">
      <Riga ico="1" t="Confermi che sei tu" s="passkey, o il codice alla tua email" />
      <Riga ico="2" t="Un altro delegato conferma" s="se c’è; mai chi chiede, né chi è delegato da meno di 7 giorni" />
      <Riga ico="3" t="7 giorni per ripensarci" s="ogni delegato può fermarla; tutti ricevono un avviso" />
    </Gruppo>
    <ConfermaChiSei perche="conferma" etichetta="Chiedi" colore="var(--accent, #E07B8C)" pronto={async (p) => { await esegui(p); chiudi(); }} />
  </Foglio>;
}
