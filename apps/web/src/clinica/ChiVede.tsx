/*
 * Chi vede una scheda (0049, doc 31; mockup del 17/12/2026). La famiglia non apre niente: ogni scheda ha la sua lista.
 *  - ChiVede: di chi è, chi la segue, chi è in famiglia e non la vede; da qui si dà, si cambia e si toglie un accesso;
 *  - Invita: un invito, con le schede che apre (niente di già spuntato);
 *  - SchedaMia: «Questa scheda è tua?», per chi è seguito e ha un account;
 *  - SoloEmergenze: quello che vede chi ha «solo le emergenze».
 * Sono finestre della pagina «Famiglie e persone»: ogni passo ha il suo indirizzo, quindi «indietro» del telefono funziona da sé.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Emergenza, SCELTE_INVITATO, leggiCodiceFiscale, scelteRelazione, sessoDaRelazione, tuo, type Famiglia, type Io, type Livello, type PersonaSeguita, type SchedaInFamiglia, type Sesso } from '@quadro/shared';
import { api, messaggio } from '../api';
import { APassi, type PassoA } from './APassi';
import { corto, giornoDi } from './comuni';
import { ConfermaFoglio, type Prova } from './Decisioni';
import { chiedi } from './Conferma';
import { Testo } from './Guidato';
import { Frase, Lista, Sezione, type Opz } from './PezziVisita';
import { Tacche } from './Tacche';
import { ContestoRitorno, ritornoAperto, usePasso, type Passo } from './ritorno';

export const LIVELLO: Record<Livello, { nome: string; ico: string; cosa: string }> = {
  caregiver: { nome: 'Aiuta', ico: '✍️', cosa: 'vede tutto e aggiunge visite, esami, medicine' },
  lettore: { nome: 'Guarda', ico: '👁', cosa: 'vede tutto, non cambia niente' },
  emergenze: { nome: 'Solo le emergenze', ico: '🆘', cosa: 'allergie, medicine di adesso, chi chiamare' },
  titolare: { nome: 'Delegato', ico: '⭐', cosa: 'dà e toglie gli accessi, e fa tutto il resto' },
};
const LEGGE: Livello[] = ['caregiver', 'lettore', 'emergenze'];
const NESSUNA = '-';
type Accesso = SchedaInFamiglia['accessi'][number];
export const nomeDiChi = (m: { nome: string; email: string }) => m.nome || m.email.split('@')[0]!;
const F = (parentela: string) => sessoDaRelazione(parentela) === 'F';
const PALETTE = ['#3F7D63', '#2E5FA3', '#7A5CA8', '#8A6D1F', '#0E7490', '#B4573A'];
const tinte = new Map<string, string>();
/** Lo stesso colore per la stessa persona ovunque, e diverso dagli altri; il tuo è sempre il prugna. */
export const tinta = (id: string, io: string) => {
  if (id === io) return '#8C2F5C';
  if (!tinte.has(id)) tinte.set(id, PALETTE[tinte.size % PALETTE.length]!);
  return tinte.get(id)!;
};

/** Le schede, una volta sola anche se stanno in più famiglie. */
export const schedeDi = (famiglie: Famiglia[]) => [...new Map(famiglie.flatMap((f) => f.persone).map((x) => [x.id, x])).values()];
/** Gli inviti aperti mandati da te: quelli che fanno entrare in famiglia e quelli per le sole schede. */
export function invitiMiei(famiglie: Famiglia[]) {
  const m = new Map<string, { id: string; email: string; creato: string; scade: string; schede: string[]; famiglia: string }>();
  for (const f of famiglie) for (const i of f.inviti) m.set(i.id, { ...i, famiglia: f.nome });
  for (const x of schedeDi(famiglie)) for (const i of x.inviti) if (i.mio) {
    const gia = m.get(i.id);
    if (!gia) m.set(i.id, { id: i.id, email: i.email, creato: i.creato, scade: i.scade, schede: [x.id], famiglia: '' });
    else if (!gia.schede.includes(x.id)) gia.schede = [...gia.schede, x.id];
  }
  return [...m.values()];
}

/** «la vedete tu e Anna»: quello che si legge sotto ogni scheda. */
export function chiLaVede(x: SchedaInFamiglia, io: string): { ico: string; t: string; tono: 'solo' | 'eme' | ''; facce: Accesso[] } {
  if (x.mio === 'emergenze') return { ico: '🆘', t: 'vedi solo le emergenze', tono: 'eme', facce: [] };
  const altri = x.accessi.filter((a) => a.utente_id !== io);
  if (!altri.length) return { ico: '🔒', t: 'la vedi solo tu', tono: 'solo', facce: [] };
  /* il nome basta, se non ce ne sono due uguali: così la frase sta in una riga */
  const corti = altri.map((a) => nomeDiChi(a).split(' ')[0]!);
  const n = altri.map((a, i) => (corti.filter((k) => k === corti[i]).length > 1 ? nomeDiChi(a) : corti[i]!));
  const t = n.length === 1 ? `la vedete tu e ${n[0]}` : n.length === 2 ? `la vedete tu, ${n[0]} e ${n[1]}` : `la vedete tu, ${n[0]} e altri ${n.length - 1}`;
  return { ico: '', t, tono: '', facce: [...x.accessi.filter((a) => a.utente_id === io), ...altri].slice(0, 4) };
}

/* ---------------------------------------------------------------- la cornice */
function Finestra({ chiudi, children, nome }: { chiudi: () => void; children: ReactNode; nome: string }) {
  const passo = useRef<Passo | null>(null);
  useEffect(() => {
    const tasto = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.tf-foglio, .cs-ov')) chiudi(); };
    window.addEventListener('keydown', tasto);
    const prima = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', tasto); document.body.style.overflow = prima; };
  }, [chiudi]);
  const indietro = () => { if (!passo.current?.()) chiudi(); };
  /* il tasto o il gesto «indietro» del telefono: prima il passo prima, poi la finestra; mai fuori dalla pagina */
  const rif = useRef(indietro); rif.current = indietro;
  useEffect(() => { const f = () => rif.current(); ritornoAperto.current = f; return () => { if (ritornoAperto.current === f) ritornoAperto.current = null; }; }, []);
  return (
    <ContestoRitorno.Provider value={{ passo, haPrima: false, indietro }}>
      <div className="ov cv-ov" role="dialog" aria-modal="true" aria-label={nome} onClick={(e) => { if (e.target === e.currentTarget) chiudi(); }}><div className="modal">{children}</div></div>
    </ContestoRitorno.Provider>);
}
function Pagina({ ico, bg, tit, sub, indietro, chiudi, children, piede }: { ico: string; bg?: string; tit: string; sub?: string | undefined; indietro?: (() => void) | undefined; chiudi: () => void; children: ReactNode; piede?: ReactNode }) {
  const h = useRef<HTMLHeadingElement>(null);
  usePasso(() => { if (!indietro) return false; indietro(); return true; });
  useEffect(() => { h.current?.focus({ preventScroll: true }); h.current?.closest('.modal')?.scrollTo(0, 0); }, [tit]);
  return (
    <div className="pv">
      <div className="mhead pv-testa">{indietro && <button type="button" className="icon m-indietro" onClick={indietro} aria-label="indietro di un passo">‹</button>}
        <span className="pv-pal" style={bg ? { background: bg, borderColor: bg, color: '#fff', font: '700 17px Lexend, sans-serif' } : undefined} aria-hidden="true">{ico}</span>
        <div className="pv-tt"><h2 ref={h} tabIndex={-1}>{tit}</h2>{sub && <small>{sub}</small>}</div>
        <button type="button" className="icon" onClick={chiudi} aria-label="chiudi">✕</button></div>
      <div className="mbody pv-corpo">{children}</div>
      {piede && <div className="mfoot pv-piede">{piede}</div>}
    </div>);
}
function Voce({ ico, bg, t, s, az, apri, liv }: { liv?: number | undefined; ico: string; bg?: string; t: string; s?: string | undefined; az?: string | undefined; apri?: (() => void) | undefined }) {
  const dentro = <><span className="pv-ico" style={bg ? { background: bg, borderColor: bg, color: '#fff', font: '700 15px Lexend, sans-serif' } : undefined} aria-hidden="true">{ico}</span>
    <span className="pv-t"><b>{t}</b>{s && <small>{s}</small>}{liv && <Tacche n={liv} di={4} dice={`accesso ${liv} su 4`} />}</span>{az ? <em>{az}</em> : apri ? <i aria-hidden="true">›</i> : null}</>;
  return apri ? <button type="button" className="pv-r piana" onClick={apri}>{dentro}</button> : <div className="pv-r piana">{dentro}</div>;
}

export type Cose = {
  io: Io; famiglie: Famiglia[]; cambia: (s: string) => void; fatto: (testo?: string) => Promise<void>; esegui: (a: () => Promise<unknown>, testo?: string) => Promise<void>;
};
const trova = (c: Cose, id: string) => schedeDi(c.famiglie).find((x) => x.id === id);
/** Le mie famiglie in cui compare la scheda. */
const sueFamiglie = (c: Cose, x: SchedaInFamiglia) => c.famiglie.filter((f) => f.id && x.famiglie.includes(f.id));

export const TIPO_RAPP: Record<SchedaInFamiglia['rappresentanti'][number]['tipo'], string> = {
  genitore: 'genitore', tutore: 'tutore', amministratore_sostegno: 'amministratore di sostegno', '': 'rappresentante legale' };
/** «Luca» o «Luca e Anna»: chi la rappresenta per legge, per nome. */
const nomiRapp = (x: SchedaInFamiglia) => { const n = x.rappresentanti.map((r) => (r.tu ? 'tu' : r.nome)); return n.length > 1 ? `${n.slice(0, -1).join(', ')} e ${n.at(-1)}` : n[0] ?? ''; };

/** In una frase, di chi sono i dati e chi decide chi entra (mockup CP2, 20/12/2026). Dice solo quello che l'app sa davvero. */
export function perche(x: SchedaInFamiglia): string {
  const lei = x.sesso === 'F', lui = lei ? 'lei' : 'lui', lo = lei ? 'la' : 'lo';
  if (x.mia) return 'I dati sono tuoi: decidi tu chi li vede e cosa può fare, e puoi togliere chiunque.';
  if (x.maggiorenne_dal) return `${x.nome} ha compiuto 18 anni il ${corto(x.maggiorenne_dal)}: da quel giorno i dati sono suoi e decide ${lui}. Serve il suo permesso; finché non arriva, chi già segue la scheda continua, ma non entra nessun altro.`;
  if (x.di_utente) return x.delega_libera
    ? `I dati sono di ${x.nome}, che ha il suo account: ha lasciato ai delegati far entrare altre persone, e può togliere chiunque.`
    : `I dati sono di ${x.nome}, che ha il suo account e decide ${lui} chi entra: i delegati possono solo proporre.`;
  if (!x.permesso_dal) return `I dati sono di ${x.nome}, ma manca ancora ${x.rappresentata ? (x.rappresentanti.some((r) => r.tu) ? `il tuo permesso con una prova, come chi ${lo} rappresenta per legge` : `il permesso con una prova di chi ${lo} rappresenta per legge`) : 'il suo permesso con una prova'}: finché non arriva, la scheda resta in bozza.`;
  const dal = corto(giornoDi(x.permesso_dal));
  if (x.rappresentata) {
    const R = x.rappresentanti, uno = R.length === 1 ? R[0]! : null;
    if (!R.length) return `I dati sono di ${x.nome}, ma per ${lui} decide chi ${lo} rappresenta per legge, che ha dato il permesso il ${dal}.`;
    if (uno?.tu) return `I dati sono di ${x.nome}, ma per ${lui} decidi tu, che ${lo} rappresenti per legge (${TIPO_RAPP[uno.tipo]}). Il permesso è del ${dal}: chi entra lo decidi tu.`;
    if (uno) return `I dati sono di ${x.nome}, ma per ${lui} decide ${uno.nome}, che ${lo} rappresenta per legge (${TIPO_RAPP[uno.tipo]}). Il permesso è del ${dal}: chi entra lo decide ${uno.nome}.`;
    const voi = R.some((r) => r.tu);
    return `I dati sono di ${x.nome}, ma per ${lui} ${voi ? 'decidete' : 'decidono'} ${nomiRapp(x)}, che ${lo} ${voi ? 'rappresentate' : 'rappresentano'} per legge. Il permesso è del ${dal}: chi entra lo decide uno di loro.`;
  }
  if (x.far_entrare === 'permesso') return `I dati sono di ${x.nome}, che ha dato il permesso il ${dal}. Quel permesso non parla di far entrare altre persone.`;
  if (x.far_entrare === 'si') return `I dati sono di ${x.nome}, che ha dato il permesso il ${dal} e ha lasciato ai delegati far entrare altre persone.`;
  return `I dati sono di ${x.nome}, che ha dato il permesso il ${dal}.`;
}

/* ------------------------------------------------------- chi vede questa scheda */
export function ChiVede({ c, id, sotto, apriScheda }: { c: Cose; id: string; sotto?: string | undefined; apriScheda: (id: string) => void }) {
  const [errore, setErrore] = useState('');
  const chiudi = () => c.cambia('famiglie');
  const x = trova(c, id);
  if (!x) return null;
  const sue = sueFamiglie(c, x);
  const qua = `chi-vede:${x.id}`;
  const sub = [x.nome, tuo(x.relazione)].filter(Boolean).join(' · ');
  const provo = async (a: () => Promise<unknown>, testo: string, poi?: () => void) => { setErrore(''); try { await a(); await c.fatto(testo); poi?.(); } catch (e) { setErrore(messaggio(e)); } };
  const avviso = errore && <p className="pv-err" role="alert">{errore}</p>;

  if (sotto === 'chi-e') {
    const s = scelteRelazione(x.sesso as Sesso);
    return <Finestra chiudi={chiudi} nome="Chi è per te"><Pagina ico="👪" tit={`Chi è ${x.nome} per te?`} chiudi={chiudi} indietro={() => c.cambia(qua)}>
      {avviso}<Lista nome="Chi è" val={x.relazione} scegli={(k) => void provo(() => api.parentela(x.id, k === x.relazione ? '' : k), 'Salvato', () => c.cambia(qua))}
        opz={[...s.principali, ...s.altre].filter((r) => r !== 'io' || x.mia || !x.di_utente).map((r) => ({ k: r, t: r === 'io' ? 'Sono io' : r === 'altro' ? 'Un’altra persona' : tuo(r).replace(/^./, (z) => z.toUpperCase()), ico: r === 'io' ? '🙂' : '👤' }))} />
    </Pagina></Finestra>;
  }
  if (sotto === 'rappresentante') return <NuovoRappresentante c={c} x={x} chiudi={chiudi} indietro={() => c.cambia(qua)} />;
  if (sotto === 'famiglia') return <InQualiFamiglie c={c} x={x} sub={sub} chiudi={chiudi} indietro={() => c.cambia(qua)} />;
  if (sotto) return <CosaPuoFare c={c} x={x} chi={sotto} chiudi={chiudi} indietro={() => c.cambia(qua)} />;

  const resp = x.mio === 'titolare' && !x.sospesa;
  const possoDare = resp && x.far_entrare !== 'no';
  const seguono = x.accessi.filter((a) => a.utente_id !== x.di_utente).sort((a, b) => Number(b.utente_id === c.io.id) - Number(a.utente_id === c.io.id) || Number(b.livello === 'titolare') - Number(a.livello === 'titolare'));
  /* chi è in famiglia e non la vede, famiglia per famiglia; chi è in due famiglie compare una volta sola */
  const visti = new Set(x.accessi.map((a) => a.utente_id));
  const fuori = sue.map((f) => ({ f, chi: f.membri.filter((m) => !visti.has(m.utente_id) && Boolean(visti.add(m.utente_id))) })).filter((g) => g.chi.length);
  const diFamiglia = new Set(sue.flatMap((f) => f.membri.map((m) => m.utente_id)));
  const suo = x.accessi.find((a) => a.utente_id === x.di_utente);
  const dilui = x.mia ? 'È la tua: decidi tu su tutti' : suo ? 'ha il suo account: decide su tutti' : x.rappresentata ? `decide chi ${x.sesso === 'F' ? 'la' : 'lo'} rappresenta per legge` : 'non ha un account: decidono i suoi delegati';
  const frase = (a: Accesso) => {
    const l = a.livello, mio = a.utente_id === c.io.id;
    const ruolo = l === 'titolare' ? (mio ? 'delegato: dai e togli gli accessi' : `${F(a.parentela) ? 'delegata' : 'delegato'}: dà e toglie gli accessi`) : mio ? { caregiver: 'aiuti: vedi e scrivi', lettore: 'guardi soltanto', emergenze: 'solo le emergenze' }[l] : LIVELLO[l].nome.toLowerCase();
    const nuovo = l === 'titolare' && !mio && a.titolare_dal && Date.parse(a.titolare_dal) > Date.now() - 7 * 86_400_000 ? 'nuovo: per 7 giorni non conferma le richieste' : '';
    return [ruolo, nuovo || `dal ${corto(giornoDi(a.aggiunto))}`, sue.length > 0 && !mio && !diFamiglia.has(a.utente_id) ? 'non è in famiglia' : '', a.fatto_entrare_da && l !== 'titolare' ? `fatto entrare da ${a.fatto_entrare_da}` : ''].filter(Boolean).join(' · ');
  };
  const av = (m: { utente_id: string; nome: string; email: string }) => ({ ico: nomeDiChi(m)[0]!.toUpperCase(), bg: tinta(m.utente_id, c.io.id) });

  return <Finestra chiudi={chiudi} nome="Chi vede questa scheda"><Pagina ico="👁" tit={x.mia ? 'Chi vede la tua scheda' : 'Chi vede questa scheda'} sub={sub} chiudi={chiudi}>
    {avviso}
    {x.mio === 'emergenze' ? <>
      <Frase eti="Cosa vedi" t={`Di ${x.nome} vedi solo le emergenze`} />
      <p className="pv-nota">Allergie, medicine di adesso e chi chiamare. Il resto della scheda, e chi altro la vede, non lo puoi sapere.</p>
      <Sezione><Voce ico="🚪" t="Rinuncia" s="non vedrai più niente di questa scheda" apri={() => void esco(c, x)} /></Sezione>
    </> : <>
      <p className="cv-perche"><span aria-hidden="true">⚖️</span><span>{perche(x)}</span></p>
      {resp && x.far_entrare === 'permesso' && <div className="cv-serve"><b>{x.maggiorenne_dal ? `Serve il permesso di ${x.nome}, ora che ha 18 anni` : `Per far entrare altre persone serve il permesso aggiornato di ${x.nome}`}</b>
        <span>{x.maggiorenne_dal ? 'Glielo chiedi una volta sola, con il codice alla sua email, la firma o il modulo. Chi la vede adesso resta.' : 'Quello che ha dato non dice che i delegati possono farlo. Si chiede una volta sola; chi la vede adesso resta.'}</span>
        <button type="button" className="pv-avanti" onClick={() => c.cambia(`permesso:${x.id}`)}>Vai al permesso</button></div>}
      <Sezione eti="La scheda è di"><Voce ico={x.nome[0]!.toUpperCase()} bg="#B4573A" t={x.mia ? `${x.nome} (tu)` : x.nome} s={dilui}
        {...(resp && !x.di_utente && !x.rappresentata ? { az: x.sesso === 'F' ? 'invitala' : 'invitalo', apri: () => c.cambia(`invita:${sue[0]?.id ?? ''}:${x.id}:lei`) } : {})} /></Sezione>
      {x.rappresentanti.length > 0 && <Sezione eti={`Chi decide per ${x.nome}`}>{x.rappresentanti.map((r) => <Voce key={r.id} ico="⚖️" t={r.tu ? `${r.nome} (tu)` : r.nome}
        s={[TIPO_RAPP[r.tipo], `dal ${corto(giornoDi(r.dal))}`, r.account ? '' : 'invitato, non ancora entrato'].filter(Boolean).join(' · ')}
        {...(!r.account && x.rappresentanti.some((y) => y.tu) ? { az: 'togli', apri: () => void chiedi(`Togliere ${r.nome}?`, 'Non sarà più fra chi la rappresenta. L’invito che ha ricevuto resta: annullalo qui sotto, se serve.', { si: 'Togli' }).then((si) => { if (si) void provo(() => api.togliRappresentante(x.id, r.id), 'Tolto'); }) } : {})} />)}
        {x.rappresentanti.some((y) => y.tu) && <Voce ico="＋" t={`Aggiungi chi ${x.sesso === 'F' ? 'la' : 'lo'} rappresenta`} s="l’altro genitore, un tutore, un amministratore di sostegno" apri={() => c.cambia(`${qua}:rappresentante`)} />}</Sezione>}
      {resp && x.far_entrare === 'rappresentante' && <p className="pv-nota">Per far entrare altre persone serve il sì di {nomiRapp(x) || 'chi rappresenta per legge ' + x.nome}: tu scrivi nella scheda, ma chi entra lo decide chi {x.sesso === 'F' ? 'la' : 'lo'} rappresenta per legge.</p>}
      {seguono.length > 0 && <Sezione eti={x.mia ? 'La vedono anche' : 'La seguono'}>{seguono.map((a) => <Voce key={a.utente_id} {...av(a)} t={a.utente_id === c.io.id ? 'Tu' : nomeDiChi(a)} s={frase(a)} liv={{ emergenze: 1, lettore: 2, caregiver: 3, titolare: 4 }[a.livello]}
        {...(resp || a.utente_id === c.io.id ? { az: 'cambia', apri: () => c.cambia(`${qua}:${a.utente_id}`) } : {})} />)}</Sezione>}
      {x.mia && !seguono.length && <p className="pv-nota">🔒 La vedi solo tu. Essere in famiglia non la apre a nessuno.</p>}
      {x.inviti.length > 0 && <Sezione eti="Invitati, non ancora entrati">{x.inviti.map((i) => <Voce key={i.id} ico="✉️" t={i.email} s={`${i.e_lei ? `è ${x.nome}` : LIVELLO[i.livello].nome.toLowerCase()} · invito del ${corto(giornoDi(i.creato))}`} az="annulla"
        apri={() => void chiedi('Annullare l’invito?', `Il link mandato a ${i.email} non funzionerà più per questa scheda.`, { si: 'Annulla l’invito' }).then((si) => { if (si) void provo(() => api.revocaInvito(i.id), 'Invito annullato'); })} />)}</Sezione>}
      {possoDare && fuori.map(({ f, chi }) => <Sezione key={f.id} eti={sue.length > 1 ? `Non la vedono · ${f.nome}` : 'In famiglia, ma non la vedono'}>{chi.map((m) => <Voce key={m.utente_id} {...av(m)} t={nomeDiChi(m)} s="non la vede" {...(x.far_entrare === 'permesso' ? {} : { az: x.far_entrare === 'titolare' || x.far_entrare === 'rappresentante' ? 'proponi' : 'dai accesso', apri: () => c.cambia(`${qua}:${m.utente_id}`) })} />)}</Sezione>)}
      {resp && x.far_entrare === 'rappresentante' && <Sezione><Voce ico="✉️" t="Proponi qualcuno" s="decide chi la rappresenta per legge: gli arriva la richiesta" apri={() => c.cambia(`invita:${sue[0]?.id ?? ''}:${x.id}`)} /></Sezione>}
      {resp && x.far_entrare === 'si' && <Sezione><Voce ico="✉️" t="Invita qualcun altro" s="un’altra figlia, la moglie, una badante" apri={() => c.cambia(`invita:${sue[0]?.id ?? ''}:${x.id}`)} /></Sezione>}
      {x.mia && <Sezione eti="Da ora in poi, chi fa entrare gli altri"><div className="cv-lista"><Lista nome="Chi fa entrare gli altri" val={x.delega_libera ? 'si' : 'no'} scegli={(k) => { if ((k === 'si') !== x.delega_libera) void provo(() => api.delega(x.id, k === 'si'), k === 'si' ? 'Anche i delegati danno accesso' : 'Da adesso decidi solo tu'); }} opz={[
        { k: 'si', t: 'Anche i delegati danno accesso', s: 'come adesso', ico: '👥' }, { k: 'no', t: 'Solo se dico di sì io', s: 'ti arriva una richiesta', ico: '✋' }]} /></div></Sezione>}
      {x.far_entrare === 'titolare' && <p className="pv-nota">{x.nome} ha scelto di decidere da sé: tu proponi, e la richiesta arriva a {x.sesso === 'F' ? 'lei' : 'lui'}.</p>}
      {x.mia && <p className="pv-nota">{x.decido ? 'Togliere qualcuno vale subito, delegati compresi.' : 'Per i primi 7 giorni, togliere un delegato passa da una richiesta: ti ha riconosciuto un delegato, e così nessuno può scavalcare gli altri.'}</p>}
      <Sezione eti="Altro">
        <Voce ico="👪" t={`Chi è ${x.nome} per te`} s={x.relazione ? tuo(x.relazione) : 'non indicato'} {...(x.mia ? {} : { az: 'cambia', apri: () => c.cambia(`${qua}:chi-e`) })} />
        {resp && c.famiglie.some((g) => g.id) && <Voce ico="👥" t="In quali famiglie sta" s={sue.map((f) => f.nome).join(' e ') || 'nessuna'} az="cambia" apri={() => c.cambia(`${qua}:famiglia`)} />}
        <Voce ico="🪪" t="Scheda anagrafica" s="dati, contatti, medico di base" apri={() => apriScheda(x.id)} />
      </Sezione>
    </>}
  </Pagina></Finestra>;
}

async function esco(c: Cose, x: SchedaInFamiglia) {
  if (!(await chiedi(`Non vedere più la scheda di ${x.nome}?`, 'Per rientrare servirà un nuovo accesso da chi la segue.', { si: 'Sì, esco', rosso: true }))) return;
  await c.esegui(() => api.togliAccesso(x.id, c.io.id), `Non vedi più la scheda di ${x.nome}`);
  c.cambia('famiglie');
}

/** In quali famiglie compare: anche più di una. È un'etichetta, chi la vede non cambia. */
function InQualiFamiglie({ c, x, sub, chiudi, indietro }: { c: Cose; x: SchedaInFamiglia; sub: string; chiudi: () => void; indietro: () => void }) {
  const [val, setVal] = useState<string[]>(x.famiglie), [errore, setErrore] = useState(''), [invio, setInvio] = useState(false);
  const mie = c.famiglie.filter((g) => g.id && !g.prova), nomi = mie.filter((g) => val.includes(g.id)).map((g) => g.nome);
  const uguale = val.length === x.famiglie.length && val.every((k) => x.famiglie.includes(k));
  const salva = async () => {
    if (uguale) { indietro(); return; }
    setInvio(true); setErrore('');
    try { await api.famiglieDi(x.id, val); await c.fatto('Salvato'); indietro(); } catch (e) { setErrore(messaggio(e)); setInvio(false); }
  };
  return <Finestra chiudi={chiudi} nome="In quali famiglie sta"><Pagina ico="👥" tit="In quali famiglie sta?" sub={sub} chiudi={chiudi} indietro={indietro}
    piede={<>{errore && <p className="pv-err" role="alert">{errore}</p>}<button type="button" className="pv-avanti" disabled={invio} onClick={() => void salva()}>{invio ? 'Salvo…' : uguale ? 'Va bene così' : 'Salva'}</button></>}>
    <Frase eti="Stai scegliendo" t={`${x.mia ? 'La tua scheda' : `La scheda di ${x.nome}`} ${nomi.length ? `sta in ${nomi.join(' e in ')}` : 'non sta in nessuna famiglia'}`} />
    <Lista nome="Famiglie" eti="Anche più di una" multi val={val} scegli={(k) => setVal((v) => (v.includes(k) ? v.filter((y) => y !== k) : [...v, k]))}
      opz={mie.map((g) => ({ k: g.id, t: g.nome, s: g.membri.filter((m) => m.utente_id !== c.io.id).length ? `con ${g.membri.filter((m) => m.utente_id !== c.io.id).map(nomeDiChi).join(', ')}` : 'solo tu', ico: '👥' }))} />
    <Lista nome="Oppure" eti="Oppure" val={val.length ? '' : NESSUNA} scegli={() => setVal([])} opz={[{ k: NESSUNA, t: 'Nessuna', s: 'la trovi fra le «Schede che segui»', ico: '📄' }]} />
    <p className="pv-nota">La scheda è una sola: cambi una cosa e la vedi cambiata ovunque. Chi la vede resta lo stesso.</p>
  </Pagina></Finestra>;
}
/** «Entra anche in famiglia?»: parte da no, perché in famiglia si vedono nomi ed email di tutti. */
function AncheInFamiglia({ c, val, scegli, solo, eti }: { c: Cose; val: string; scegli: (k: string) => void; solo?: string; eti?: string }) {
  const mie = c.famiglie.filter((f) => f.id && f.invito_io);
  return <Lista nome="Famiglia" {...(eti ? { eti } : {})} val={val || (solo ? NESSUNA : '')} scegli={(k) => scegli(k === NESSUNA ? '' : k)} opz={[
    ...(solo ? [{ k: NESSUNA, t: `No, ${solo}`, s: 'per una badante, un vicino, un infermiere', ico: '📄' }] : []),
    ...mie.map((f) => ({ k: f.id, t: solo ? `Sì, anche in ${f.nome}` : f.nome, s: 'vede nomi ed email di chi c’è in famiglia', ico: '👥' }))]} />;
}

/* ------------------------------------------------------------- cosa può fare */
function CosaPuoFare({ c, x, chi, chiudi, indietro }: { c: Cose; x: SchedaInFamiglia; chi: string; chiudi: () => void; indietro: () => void }) {
  const a = x.accessi.find((y) => y.utente_id === chi), m = a ?? sueFamiglie(c, x).flatMap((f) => f.membri).find((y) => y.utente_id === chi);
  const io = chi === c.io.id;
  const prima: Livello | 'no' = a?.livello ?? 'no';
  const [val, setVal] = useState<Livello | 'no' | ''>(a ? prima : '');
  const [invio, setInvio] = useState(false), [errore, setErrore] = useState(''), [conferma, setConferma] = useState(false);
  if (!m) return null;
  const nome = nomeDiChi(m), donna = a ? F(a.parentela) : false;
  const proponi = !a && x.far_entrare === 'titolare';
  const PESO = { no: 0, emergenze: 1, lettore: 2, caregiver: 3, titolare: 4 } as const;
  const fermo = x.far_entrare !== 'si' && !proponi;
  const opz: Opz[] = [...LEGGE, 'titolare' as const].filter((l) => (io || (a && fermo) ? PESO[l] <= PESO[prima] : true) && !(proponi && l === 'titolare')).map((l) => ({ k: l, t: l === 'titolare' ? (io ? 'Delegato' : `${donna ? 'Delegata' : 'Delegato'}, come te`) : LIVELLO[l].nome, s: LIVELLO[l].cosa, ico: LIVELLO[l].ico }));
  const FRASI: Record<Livello | 'no', string> = io
    ? { caregiver: `Aiuti con la scheda di ${x.nome}`, lettore: `Guardi soltanto la scheda di ${x.nome}`, emergenze: `Vedi solo le emergenze di ${x.nome}`, titolare: `Sei tu a decidere chi vede ${x.nome}`, no: `Non vedi più la scheda di ${x.nome}` }
    : { caregiver: `${nome} aiuta con la scheda di ${x.nome}`, lettore: `${nome} vede la scheda di ${x.nome}, senza cambiarla`, emergenze: `${nome} vede solo le emergenze di ${x.nome}`, titolare: `${nome} decide con te chi vede ${x.nome}`, no: `${nome} non vede la scheda di ${x.nome}` };
  /* togliere o declassare un altro delegato è una richiesta, salvo che decida la persona */
  const richiesta = Boolean(a) && !io && prima === 'titolare' && val !== 'titolare' && !x.decido;
  const manda = async (prova?: Prova) => {
    const r = val === 'no' ? await api.togliAccesso(x.id, chi, prova) : await api.daiAccesso(x.id, chi, val as Livello, prova);
    const testo = richiesta ? 'Richiesta inviata: la trovi in «Richieste»' : (r as { proposta?: boolean } | null)?.proposta ? `Proposta mandata a ${x.nome}` : val === 'no' ? (io ? `Non vedi più la scheda di ${x.nome}` : `${nome} non vede più la scheda`) : `${nome}: ${LIVELLO[val as Livello].nome.toLowerCase()}`;
    await c.fatto(testo);
    c.cambia(io && val === 'no' ? 'famiglie' : `chi-vede:${x.id}`);
  };
  const salva = async () => {
    if (!val || val === prima) { indietro(); return; }
    if (richiesta) { setConferma(true); return; }
    if (io && !(await chiedi('Vuoi davvero ridurre il tuo accesso?', val === 'no' ? 'Per rientrare servirà un nuovo accesso da chi la segue.' : 'Non potrai tornare indietro da solo: servirà un delegato.', { si: 'Sì', rosso: true }))) return;
    if (val === 'titolare' && !(await chiedi(`${nome} decide con te?`, `Potrà far entrare e togliere altre persone, e chiedere di eliminare la scheda. Per togliere lui o lei, dopo, servirà una richiesta.`, { si: 'Sì, decide con me' }))) return;
    setInvio(true); setErrore('');
    try { await manda(); } catch (e) { setErrore(messaggio(e)); setInvio(false); }
  };
  const altri = x.accessi.filter((y) => y.livello === 'titolare' && y.utente_id !== c.io.id && y.utente_id !== chi && y.utente_id !== x.di_utente).map(nomeDiChi);
  const sale = val !== '' && PESO[val] > PESO[prima];
  return <Finestra chiudi={chiudi} nome="Cosa può fare"><Pagina ico={nome[0]!.toUpperCase()} bg={tinta(chi, c.io.id)} tit={io ? 'Cosa puoi fare?' : `Cosa può fare ${nome}?`} sub={`sulla scheda di ${x.nome}`} chiudi={chiudi} indietro={indietro}
    piede={<>{errore && <p className="pv-err" role="alert">{errore}</p>}<button type="button" className="pv-avanti" disabled={invio || !val} onClick={() => void salva()}>{invio ? 'Salvo…' : !val || val === prima ? (a ? 'Va bene così' : 'Scegli cosa può fare') : richiesta ? 'Chiedi' : proponi ? `Proponi a ${x.nome}` : val === 'no' ? (io ? 'Esci' : 'Togli l’accesso') : a ? 'Salva' : 'Dai accesso'}</button></>}>
    {val && <Frase eti="Stai scegliendo" t={FRASI[val]} />}
    <Lista nome="Cosa può fare" val={val} scegli={(k) => setVal(k as Livello | 'no')} opz={[...opz, { k: 'no', t: io ? 'Non la vedo più' : 'Non la vede', s: io ? 'esci da questa scheda' : a ? 'perde l’accesso' : 'e non sa nemmeno che c’è', ico: '🔒' }]} />
    {sale && !proponi && !io && <p className="pv-nota">Decid{x.mia ? 'i tu' : 'i tu: non serve un altro permesso'}.{altri.length ? ` ${altri.join(' e ')} riceve${altri.length > 1 ? 'ranno' : 'rà'} un avviso` : ''}{!x.mia && !x.di_utente ? `${altri.length ? ', e ' : ' '}${x.nome}${altri.length ? '' : ' riceverà un avviso'} se ha lasciato la sua email` : ''}{altri.length || (!x.mia && !x.di_utente) ? '.' : ''}</p>}
    {a && fermo && !io && <p className="pv-nota">Qui puoi ridurre o togliere. Per dare di più serve il permesso aggiornato di {x.nome}.</p>}
    {richiesta && <p className="pv-nota">{nome} ha la delega come te: è una richiesta. Conferma un altro delegato, se c’è, e poi passano 7 giorni.</p>}
  </Pagina>
    {conferma && <ConfermaFoglio titolo={val === 'no' ? `Togliere ${nome}` : `${nome}: ${LIVELLO[val as Livello]?.nome.toLowerCase()}`} sotto={`${nome} ha la delega di ${x.nome}: per cambiarla serve una richiesta, come per eliminare la scheda.`} chiudi={() => setConferma(false)} esegui={manda} />}
  </Finestra>;
}

/** Dalla pagina «Richieste»: qualcuno chiede di entrare, si sceglie cosa può fare. */
export function AccettaRichiesta({ c, id }: { c: Cose; id: string }) {
  const [val, setVal] = useState<Livello | ''>(''), [errore, setErrore] = useState(''), [invio, setInvio] = useState(false);
  const [fam, setFam] = useState('');
  const x = schedeDi(c.famiglie).find((y) => y.richieste.some((r) => r.id === id)), r = x?.richieste.find((y) => y.id === id);
  const chiudi = () => c.cambia('richieste');
  if (!x || !r) return null;
  const nome = nomeDiChi(r);
  return <Finestra chiudi={chiudi} nome="Dai accesso"><Pagina ico={nome[0]!.toUpperCase()} bg="#2E5FA3" tit={`Cosa può fare ${nome}?`} sub={`sulla scheda di ${x.nome}`} chiudi={chiudi}
    piede={<>{errore && <p className="pv-err" role="alert">{errore}</p>}<button type="button" className="pv-avanti" disabled={!val || invio} onClick={() => { setInvio(true); setErrore('');
      api.accettaRichiesta(r.id, val as Livello, fam || undefined).then(async () => { await c.fatto(`${nome} ora vede la scheda di ${x.nome}`); chiudi(); }).catch((e) => { setErrore(messaggio(e)); setInvio(false); }); }}>{invio ? 'Salvo…' : 'Dai accesso'}</button></>}>
    <p className="pv-nota">{r.email}</p>
    <Lista nome="Cosa può fare" val={val} scegli={(k) => setVal(k as Livello)} opz={LEGGE.map((l) => ({ k: l, t: LIVELLO[l].nome, s: LIVELLO[l].cosa, ico: LIVELLO[l].ico }))} />
    {!r.proposta_da && val && <AncheInFamiglia c={c} val={fam} scegli={setFam} solo={`solo la scheda di ${x.nome}`} eti="Entra anche in famiglia?" />}
  </Pagina></Finestra>;
}

/* ------------------------------------------------------------------- un invito */
export function Invita({ c, famiglia, scheda, lei }: { c: Cose; famiglia?: string | undefined; scheda?: string | undefined; lei?: boolean }) {
  const mie = c.famiglie.filter((f) => f.id && f.invito_io);
  const tutte = schedeDi(c.famiglie);
  /* vuoto = solo le schede scelte, senza entrare in famiglia: si parte da qui */
  const [fam, setFam] = useState('');
  const [email, setEmail] = useState('');
  const [vede, setVede] = useState<string[]>(scheda && !lei ? [scheda] : []);
  const [puo, setPuo] = useState<Livello | ''>('');
  const [legami, setLegami] = useState<Record<string, string>>({});
  const [link, setLink] = useState(''), [copiato, setCopiato] = useState(false), [chiesto, setChiesto] = useState(false);
  /* mockup CP3: da una scheda si dice prima chi si invita, così l'app sa cosa chiedere e a chi */
  const [chiE, setChiE] = useState<'' | 'familiare' | 'medico' | 'rappresentante'>(scheda && !lei ? '' : 'familiare');
  const chiudi = () => c.cambia(scheda ? `chi-vede:${scheda}` : 'famiglie');
  if (!mie.length && !tutte.some((x) => x.far_entrare === 'si' || (x.id === scheda && x.far_entrare === 'rappresentante')) && !lei) return <Finestra chiudi={chiudi} nome="Invita"><Pagina ico="✉️" tit="Invita qualcuno" chiudi={chiudi}><p className="pv-nota">Per invitare devi essere delegato di almeno una scheda.</p></Pagina></Finestra>;
  const di = lei ? tutte.find((x) => x.id === scheda) : undefined;
  const aperte = tutte.filter((x) => x.far_entrare === 'si' || (x.id === scheda && x.far_entrare === 'rappresentante')), ferme = tutte.filter((x) => x.far_entrare === 'permesso');
  const scelte = aperte.filter((x) => vede.includes(x.id));
  const nessuna = vede.includes(NESSUNA);
  const dove = nessuna ? fam || (mie.find((f) => f.id === famiglia) ?? mie[0])?.id || '' : fam;
  const nomeDove = mie.find((f) => f.id === dove)?.nome ?? '';
  const chi = email.trim().split('@')[0] || 'chi inviti';
  const nomi = scelte.map((x) => (x.mia ? 'la tua scheda' : x.nome)).join(' e ');
  /* 0059: su una scheda dove decide il rappresentante si chiede a lui, e senza famiglia */
  const chiede = scelte.length === 1 && scelte[0]!.far_entrare === 'rappresentante';

  if (chiesto) {
    const q = tutte.find((x) => x.id === scheda);
    return <Finestra chiudi={chiudi} nome="Richiesta mandata"><Pagina ico="⚖️" tit="Richiesta mandata" sub={email} chiudi={chiudi} piede={<button type="button" className="pv-avanti" onClick={chiudi}>Fatto</button>}>
      <p className="pv-nota">Per {q?.nome ?? 'questa persona'} decide chi {q?.sesso === 'F' ? 'la' : 'lo'} rappresenta per legge{q?.rappresentanti.length ? ` (${q.rappresentanti.map((r) => r.nome).join(', ')})` : ''}: gli abbiamo scritto, anche se non usa Quadro. Quando dice sì, l’invito parte da solo.</p>
    </Pagina></Finestra>;
  }
  if (link) return <Finestra chiudi={chiudi} nome="Invito mandato"><Pagina ico="✅" tit="Invito mandato" sub={email} chiudi={chiudi} piede={<button type="button" className="pv-avanti" onClick={chiudi}>Fatto</button>}>
    <p className="pv-nota">Gli abbiamo scritto un’email. Se non arriva, manda tu questo link: vale 7 giorni e solo per quell’indirizzo.</p>
    <div className="cv-link">{link}</div>
    <Sezione><Voce ico="📋" t={copiato ? 'Copiato' : 'Copia il link'} apri={() => void navigator.clipboard.writeText(link).then(() => setCopiato(true)).catch(() => undefined)} />
      <Voce ico="💬" t="Manda su WhatsApp" apri={() => window.open(`https://wa.me/?text=${encodeURIComponent(`Ti ho invitato su Quadro Clinico: ${link}`)}`, '_blank', 'noopener')} /></Sezione>
  </Pagina></Finestra>;

  const questa = scheda ? tutte.find((x) => x.id === scheda) : undefined;
  if (questa && chiE !== 'familiare' && chiE !== 'medico') {
    const pron = questa.sesso === 'F' ? 'la' : 'lo', io_rapp = questa.rappresentanti.some((r) => r.tu);
    return <Finestra chiudi={chiudi} nome="Invita"><Pagina ico="✉️" tit="Chi stai invitando?" sub={`a vedere ${questa.nome}`} chiudi={chiudi} indietro={chiE ? () => setChiE('') : chiudi}>
      {chiE === 'rappresentante' ? <>
        <Frase eti="Il suo rappresentante legale" t={io_rapp ? `Lo aggiungi da «Chi decide per ${questa.nome}»` : questa.rappresentata ? `Lo indica chi ${pron} rappresenta già` : `Per ${questa.nome} oggi decide ${pron === 'la' ? 'lei' : 'lui'}`} />
        <p className="pv-nota">{io_rapp ? 'Con nome, email e atto del giudice: entra come delegato e decide con te.'
          : questa.rappresentata ? `Chiedi a ${questa.rappresentanti.map((r) => r.nome).join(' o ') || 'chi la rappresenta'}: può aggiungerlo dalla scheda.`
          : `Se per ${questa.nome} ora decide un tutore o un amministratore di sostegno, scrivici da «Segnala un problema»: la scheda va cambiata insieme, con l’atto del giudice.`}</p>
        {io_rapp && <button type="button" className="pv-avanti" onClick={() => c.cambia(`chi-vede:${questa.id}:rappresentante`)}>Aggiungi chi {pron} rappresenta</button>}
      </> : <Lista nome="Chi stai invitando" val="" scegli={(k) => {
        if (k === 'lei') c.cambia(`invita:${famiglia ?? questa.famiglie[0] ?? ''}:${questa.id}:lei`);
        else if (k === 'rappresentante' && io_rapp) c.cambia(`chi-vede:${questa.id}:rappresentante`);
        else { if (k === 'medico') setPuo('lettore'); setChiE(k as 'familiare'); }
      }} opz={[
        { k: 'familiare', t: 'Un familiare o un amico', s: `aiuta a tenere tutto in ordine, o guarda soltanto`, ico: '👪' },
        { k: 'medico', t: `Un medico o chi ${pron} cura`, s: 'di solito guarda soltanto', ico: '🩺' },
        { k: 'rappresentante', t: 'Il suo rappresentante legale', s: `tutore, amministratore di sostegno, genitore se è minorenne: decide al posto di ${questa.nome}`, ico: '⚖️' },
        ...(!questa.di_utente && !questa.rappresentata && !questa.mia ? [{ k: 'lei', t: `${questa.nome} ${pron === 'la' ? 'stessa' : 'stesso'}`, s: 'avrà il suo accesso e deciderà su tutti', ico: '👤' }] : []),
      ]} />}
    </Pagina></Finestra>;
  }
  const passoFamiglia = (solo?: string): PassoA => ({ k: 'famiglia', nome: 'Famiglia', tit: solo ? 'Entra anche in famiglia?' : 'In quale famiglia?', ico: '👥', val: dove ? `sì, in ${nomeDove}` : `no, ${solo}`,
    corpo: <><AncheInFamiglia c={c} val={dove} scegli={setFam} {...(solo ? { solo } : {})} />
      <p className="pv-nota">{solo ? `In tutti e due i casi vede solo ${di ? 'la sua scheda' : 'le schede che hai scelto'}. Senza famiglia non sa chi altro c’è${di ? '' : ', e di chi segue la scheda vede il nome ma non l’email'}.` : 'Entra in famiglia senza vedere nessuna scheda.'}</p></> });
  const passi: PassoA[] = [
    { k: 'chi', nome: 'Chi', tit: di ? `Qual è l’email di ${di.nome}?` : 'Chi vuoi invitare?', ico: '✉️', val: email.trim(), manca: !email.trim() && 'Scrivi l’email.', errore: Boolean(email.trim()) && !/^\S+@\S+\.\S+$/.test(email.trim()) && 'Questa email non sembra giusta.',
      corpo: <><Testo eti="Email" tipo="email" val={email} metti={setEmail} ph="nome@esempio.it" />
        {di ? <p className="pv-nota">Entrando, {di.nome} diventa titolare della sua scheda: decide chi la vede, anche te. Manda l’invito solo al suo indirizzo.</p> : <p className="pv-nota">Entra solo con questo indirizzo. L’invito vale 7 giorni.</p>}</> },
    ...(di ? [] : [
      { k: 'vede', nome: 'Cosa vede', tit: `Cosa può vedere ${chi}?`, ico: '👁', val: vede.includes(NESSUNA) ? 'Nessuna scheda, per ora' : nomi, manca: !vede.length && 'Scegli almeno una scheda, o «Nessuna, per ora».',
        corpo: <>{aperte.length > 0 && <Lista nome="Schede" eti="Anche più di una" multi val={vede} scegli={(k) => setVede((v) => { const s = v.filter((y) => y !== NESSUNA); return s.includes(k) ? s.filter((y) => y !== k) : [...s, k]; })}
            opz={aperte.map((x) => ({ k: x.id, t: x.nome, s: [x.mia ? 'la tua scheda' : tuo(x.relazione), x.mia ? '' : chiLaVede(x, c.io.id).t].filter(Boolean).join(' · '), ico: x.mia ? '🙂' : '👤' }))} />}
          {mie.length > 0 && <Lista nome="Oppure" eti="Oppure" val={nessuna ? NESSUNA : ''} scegli={() => setVede([NESSUNA])} opz={[{ k: NESSUNA, t: 'Nessuna, per ora', s: 'entra solo in famiglia', ico: '👋' }]} />}
          {ferme.length > 0 && <p className="pv-nota">Per {ferme.map((x) => x.nome).join(' e ')} serve prima il permesso aggiornato: lo trovi in «chi la vede».</p>}
          <p className="pv-nota">Le schede che non scegli non le vede, e non sa che ci sono.</p></> },
      ...(scelte.length ? [
        { k: 'puo', nome: 'Cosa può fare', tit: `Cosa può fare ${chi}?`, ico: '✍️', val: puo ? LIVELLO[puo].nome : '', manca: !puo && 'Scegli cosa può fare.',
          corpo: <><Lista nome="Cosa può fare" val={puo} scegli={(k) => setPuo(k as Livello)} opz={LEGGE.map((l) => ({ k: l, t: LIVELLO[l].nome, s: LIVELLO[l].cosa, ico: LIVELLO[l].ico }))} />
            <p className="pv-nota">{scelte.length > 1 ? 'Vale per tutte le schede scelte; poi lo cambi scheda per scheda. ' : ''}Delegato lo puoi nominare dopo, quando è entrato.</p></> },
        ...(mie.length && !chiede ? [passoFamiglia(`solo ${scelte.length > 1 ? 'le schede scelte' : scelte[0]!.mia ? 'la tua scheda' : `la scheda di ${scelte[0]!.nome}`}`)] : []),
        ...(scelte.some((x) => !x.mia) ? [{ k: 'legami', nome: 'Chi è', tit: `Chi è ${chi} per ${scelte.filter((x) => !x.mia).map((x) => x.nome).join(' e ')}?`, ico: '👪', val: Object.values(legami).filter(Boolean).join(', '),
          corpo: <>{scelte.filter((x) => !x.mia).map((x) => <div key={x.id} className="pv-sez"><label className="pv-eti" htmlFor={`cv-${x.id}`}>Per {x.nome}</label>
            <select id={`cv-${x.id}`} className="pv-cerca" value={legami[x.id] ?? ''} onChange={(e) => setLegami({ ...legami, [x.id]: e.target.value })}><option value="">non indicato</option>
              {SCELTE_INVITATO.map((r) => <option key={r} value={r}>{r === 'altro' ? 'un’altra persona' : r}</option>)}</select></div>)}</> }] : []),
      ] : nessuna && mie.length > 1 ? [passoFamiglia()] : []),
    ]),
    ...(di && mie.length ? [passoFamiglia('solo la sua scheda')] : []),
  ];
  return <Finestra chiudi={chiudi} nome="Invita"><APassi ico="✉️" tit={di ? `Invita ${di.nome}` : 'Invita qualcuno'} sub={di ? 'decide lei, o lui, chi la vede' : 'scegli tu cosa vede'} cambia={false} passi={passi} etiSalva="Manda l’invito" sporco={Boolean(email || vede.length > (scheda ? 1 : 0))} chiudi={chiudi}
    frase={di ? `Invito per ${di.nome}: la sua scheda` : `Invito per ${chi}${nessuna ? `: entra in ${nomeDove}` : scelte.length ? `: ${puo === 'caregiver' ? 'aiuta con' : puo === 'emergenze' ? 'vede le emergenze di' : 'vede'} ${nomi}${dove ? `, ed entra in ${nomeDove}` : ''}` : ''}`}
    salva={async () => {
      const r = await api.invita({ email: email.trim().toLowerCase(), ...(dove && !chiede ? { famiglia_id: dove } : {}), schede: di ? [{ persona_id: di.id, e_lei: true }] : scelte.map((x) => ({ persona_id: x.id, livello: puo as 'caregiver' | 'lettore' | 'emergenze' })), parentele: Object.fromEntries(Object.entries(legami).filter(([k, v]) => v && scelte.some((x) => x.id === k))) });
      await c.fatto(); if ('link' in r) setLink(r.link); else setChiesto(true);
    }} /></Finestra>;
}

/* ------------------------------------------- un altro rappresentante legale (0058, mockup CP6) */
const TIPI_NOMINA: Opz[] = [
  { k: 'genitore', t: 'Genitore', s: 'è minorenne: basta la responsabilità genitoriale', ico: '🧑‍🍼' },
  { k: 'tutore', t: 'Tutore', s: 'nominato dal giudice', ico: '⚖️' },
  { k: 'amministratore_sostegno', t: 'Amministratore di sostegno', s: 'nominato dal giudice', ico: '⚖️' },
];
function NuovoRappresentante({ c, x, chiudi, indietro }: { c: Cose; x: SchedaInFamiglia; chiudi: () => void; indietro: () => void }) {
  const [nome, setNome] = useState(''), [email, setEmail] = useState(''), [tipo, setTipo] = useState(''), [estremi, setEstremi] = useState('');
  const [errore, setErrore] = useState(''), [invio, setInvio] = useState(false), [link, setLink] = useState('');
  const genitore = tipo === 'genitore';
  const pronto = nome.trim() && /^\S+@\S+\.\S+$/.test(email.trim()) && tipo && (genitore || estremi.trim().length >= 5);
  const salva = async () => {
    setErrore(''); setInvio(true);
    try {
      const e = email.trim().toLowerCase();
      const r = await api.rappresentante(x.id, { nome: nome.trim(), email: e, tipo: tipo as 'genitore', estremi: genitore ? 'Genitore di un minore (responsabilità genitoriale)' : estremi.trim() });
      if (!r.entrato) { const v = await api.invita({ email: e, schede: [{ persona_id: x.id, livello: 'caregiver' }] }); setLink('link' in v ? v.link : ''); }
      await c.fatto(r.entrato ? `${nome.trim()} ora decide con te` : undefined);
      if (r.entrato) indietro();
    } catch (z) { setErrore(messaggio(z)); } finally { setInvio(false); }
  };
  if (link) return <Finestra chiudi={chiudi} nome="Invito mandato"><Pagina ico="✅" tit="Invito mandato" sub={email} chiudi={chiudi} piede={<button type="button" className="pv-avanti" onClick={indietro}>Fatto</button>}>
    <p className="pv-nota">Gli abbiamo scritto un’email. Quando entra con questo indirizzo diventa delegato della scheda e decide con te chi la vede. Se l’email non arriva, mandagli tu il link: vale 7 giorni.</p>
    <div className="cv-link">{link}</div>
  </Pagina></Finestra>;
  return <Finestra chiudi={chiudi} nome="Chi la rappresenta"><Pagina ico="⚖️" tit={`Chi rappresenta ${x.nome}`} sub="decide al posto suo" chiudi={chiudi} indietro={indietro}
    piede={<button type="button" className="pv-avanti" disabled={!pronto || invio} onClick={() => void salva()}>{invio ? 'Mando…' : 'Manda l’invito'}</button>}>
    {errore && <p className="pv-err" role="alert">{errore}</p>}
    <Testo eti="Nome" val={nome} metti={setNome} ph="Nome e cognome" />
    <Testo eti="Email" tipo="email" val={email} metti={setEmail} ph="nome@esempio.it" />
    <Lista nome="È il suo" eti="È il suo" val={tipo} scegli={setTipo} opz={TIPI_NOMINA} />
    {tipo && !genitore && <Testo eti="L’atto del giudice" val={estremi} metti={setEstremi} ph="tribunale, numero e data del decreto" />}
    <p className="pv-nota">Entra come delegato e decide anche lui chi vede la scheda. Se ce n’è più di uno, si aggiunge ognuno così.</p>
  </Pagina></Finestra>;
}

/* ------------------------------------------------------ «Questa scheda è tua?» */
export function SchedaMia({ chiudi, fatto }: { chiudi: () => void; fatto: (personaId: string) => Promise<void> }) {
  const [passo, setPasso] = useState<'cf' | 'come' | 'email' | 'codice' | 'chiesto' | 'documento'>('cf');
  const [cf, setCf] = useState(''), [come, setCome] = useState('codice'), [email, setEmail] = useState(''), [codice, setCodice] = useState('');
  const [errore, setErrore] = useState(''), [invio, setInvio] = useState(false);
  const letto = leggiCodiceFiscale(cf);
  const fai = async (a: () => Promise<void>) => { setErrore(''); setInvio(true); try { await a(); } catch (e) { setErrore(messaggio(e)); } finally { setInvio(false); } };
  const prima = { cf: undefined, come: 'cf', email: 'come', codice: 'email', chiesto: undefined, documento: 'come' }[passo] as typeof passo | undefined;
  const bottone = (t: string, a: () => void, si = true) => <>{errore && <p className="pv-err" role="alert">{errore}</p>}<button type="button" className="pv-avanti" disabled={!si || invio} onClick={a}>{invio ? 'Un momento…' : t}</button></>;
  const P = (tit: string, corpo: ReactNode, piede: ReactNode, ico = '🙋') => <Finestra chiudi={chiudi} nome="Questa scheda è tua?"><Pagina ico={ico} tit={tit} sub="se qualcuno ti segue già su Quadro" chiudi={chiudi} {...(prima ? { indietro: () => { setErrore(''); setPasso(prima); } } : {})} piede={piede}>{corpo}</Pagina></Finestra>;
  if (passo === 'cf') return P('Trova la tua scheda', <><Testo eti="Il tuo codice fiscale" val={cf} metti={(v) => setCf(v.toUpperCase())} ph="16 lettere e cifre" />
    <p className="pv-nota">Serve solo a trovarla: non basta a dimostrare che sei tu. Finché non è certo, non vedi niente e non ti diciamo se c’è né chi la segue.</p></>, bottone('Avanti', () => setPasso('come'), Boolean(letto)));
  if (passo === 'come') return P('Come dimostri che sei tu?', <Lista nome="Come lo dimostri" val={come} scegli={setCome} opz={[
    { k: 'codice', t: 'Con un codice alla tua email', s: 'quella con cui hai dato il permesso', ico: '✉️' }, { k: 'delegato', t: 'Lo conferma chi ti segue', s: 'gli arriva una richiesta', ico: '👍' },
    { k: 'documento', t: 'Con un documento', s: 'se nessuno risponde, o non è d’accordo', ico: '🪪' }]} />,
  bottone(come === 'delegato' ? 'Manda la richiesta' : 'Avanti', () => { if (come === 'codice') setPasso('email'); else if (come === 'documento') setPasso('documento'); else void fai(async () => { await api.chiediSchedaMia(cf); setPasso('chiesto'); }); }));
  if (passo === 'email') return P('A quale email?', <><Testo eti="L’email con cui hai dato il permesso" tipo="email" val={email} metti={setEmail} ph="nome@esempio.it" />
    <p className="pv-nota">Se la tua scheda c’è e il permesso era stato confermato con questo indirizzo, ti arriva un codice di 6 cifre.</p></>,
  bottone('Mandami il codice', () => void fai(async () => { await api.codiceSchedaMia(cf, email.trim().toLowerCase()); setPasso('codice'); }), /^\S+@\S+\.\S+$/.test(email.trim())));
  if (passo === 'codice') return P('Scrivi il codice', <><input className="cs-codice" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codice} onChange={(e) => setCodice(e.target.value.replace(/\D/g, ''))} aria-label="Codice di 6 cifre" />
    <p className="pv-nota">Se non arriva niente, la scheda non c’è oppure il permesso era stato dato in un altro modo: torna indietro e prova «Lo conferma chi ti segue».</p></>,
  bottone('È la mia scheda', () => void fai(async () => { const r = await api.confermaSchedaMia(cf, email.trim().toLowerCase(), codice); await fatto(r.persona_id); }), codice.length === 6));
  if (passo === 'documento') return P('Con un documento', <><p className="pv-nota">Scrivi a <a href="mailto:supporto@quadroclinico.it?subject=La%20mia%20scheda%20su%20Quadro%20Clinico">supporto@quadroclinico.it</a> dall’indirizzo con cui entri in Quadro. Ti diciamo come farci vedere un documento d’identità, senza mandarci dati sulla salute. Poi la scheda diventa tua.</p></>, bottone('Ho capito', chiudi), '🪪');
  return P('Richiesta mandata', <p className="pv-nota">Se c’è una scheda con il tuo codice fiscale, chi la segue ha ricevuto la richiesta. Quando conferma, la trovi fra le tue. Se nessuno risponde, puoi dimostrarlo con il codice o con un documento.</p>, bottone('Fatto', chiudi), '✅');
}

/* --------------------------------------------------------- solo le emergenze */
const Tel = ({ n }: { n: string }) => <a className="cv-tel" href={`tel:${n.replace(/[^\d+]/g, '')}`}>📞 {n}</a>;
export function SoloEmergenze({ persona }: { persona: PersonaSeguita }) {
  const [e, setE] = useState<Emergenza | null>(null), [errore, setErrore] = useState('');
  useEffect(() => { api.emergenza(persona.id).then(setE).catch((x) => setErrore(messaggio(x))); }, [persona.id]);
  if (errore) return <p className="empty" role="alert">{errore}</p>;
  if (!e) return <p className="empty">Carico…</p>;
  return (
    <section className="cv-eme" aria-label={`Emergenze di ${e.nome}`}>
      <p className="cv-eme-eti">🆘 Di questa scheda vedi solo le emergenze</p>
      <h2>{`${e.nome} ${e.cognome}`.trim()}</h2>
      <p className="cv-eme-sub">{[e.nato && `${persona.sesso === 'F' ? 'nata' : 'nato'} il ${corto(e.nato)}`, e.gruppo_sanguigno && `gruppo ${e.gruppo_sanguigno}`].filter(Boolean).join(' · ')}</p>
      <h3>Allergie</h3><p>{e.allergie || 'non indicate'}</p>
      <h3>Medicine di adesso</h3>{e.farmaci.length ? <ul>{e.farmaci.map((f, i) => <li key={i}><b>{f.nome}</b>{[f.dose, f.freq].filter(Boolean).length > 0 && <span>{[f.dose, f.freq].filter(Boolean).join(' · ')}</span>}</li>)}</ul> : <p>nessuna scritta</p>}
      <h3>Chi chiamare</h3>{e.contatti.length || e.medico ? <ul>{e.contatti.map((k, i) => <li key={i}><b>{k.nome || 'Contatto'}</b>{k.legame && <span>{k.legame}</span>}{[k.tel, k.tel2].filter(Boolean).map((t) => <Tel key={t} n={t} />)}</li>)}
        {e.medico && <li><b>{e.medico.nome}</b><span>medico di base</span>{[e.medico.cell, e.medico.tel].filter(Boolean).map((t) => <Tel key={t} n={t} />)}</li>}</ul> : <p>nessuno indicato</p>}
    </section>);
}
