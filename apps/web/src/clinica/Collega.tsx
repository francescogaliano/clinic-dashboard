/*
 * «Collega, sposta o stacca» (17/12/2026, canvas CL): un pulsante solo, che guida. Prima cosa si vuole fare, poi il PRIMA, poi il DOPO, poi si
 * controlla. Da una parte e dall'altra possono starci più passi, di più percorsi, e quello che c'è già è già scelto. In cima resta sempre lo
 * stesso schema, prima · questo · dopo, che cambia a ogni tocco; sotto si sceglie sulla linea vera dei percorsi, o dall'elenco con i nomi.
 */
import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { messaggio } from '../api';
import type { Evento } from '@quadro/shared';
import { esitoAtteso } from './Esito';
import { DisegnoLegami, passiDi } from './Cammino';
import { cortoEv, corto, TIPI_EVENTO } from './comuni';
import { azioni } from './dati';
import { applica, chiGuarda, dopoDi, eEsame, eTappa, pezzi, primaDi, type Cosa, type Filo } from './legami';
import type { Props } from './Modulo';
import { discendenti } from './Origini';
import { coloreDi, iconaDi, nomeDi, percorsi, type Percorso } from './Percorsi';
import { Barra, Cerca, Lista, Testata } from './PezziVisita';
import type { Comuni } from './Quadro';
import { ContestoRitorno, usePasso } from './ritorno';

type Modo = 'collega' | 'sposta' | 'stacca';
type Lato = 'prima' | 'dopo';
type Passo = 'cosa' | Lato | 'controlla';
const tog = (l: string[], k: string) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k]);
const uguali = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
const NOMI: Record<Passo, string> = { cosa: 'Cosa vuoi fare', prima: 'Prima', dopo: 'Dopo', controlla: 'Controlla' };

/** `id` = «e:ID» un passo già fatto, «s:ID» una cosa da fare; poi il percorso da cui si arriva. Niente è salvato finché non si conferma. */
export function Collega({ richiesta, d, aree, chiudi, salvato, uscita }: Props) {
  const [gen, id, da] = (richiesta.id ?? '').split(':') as [string, string, string | undefined];
  const x: Cosa | undefined = gen === 'e' ? d.eventi.find((y) => y.id === id) : d.agenda.find((y) => y.id === id), futuro = gen === 's';
  const prima0 = useMemo(() => (x ? primaDi(d, x) : []), [d, x]), dopo0 = useMemo(() => (x ? dopoDi(d, x.id) : []), [d, x]);
  const solo = !prima0.length && !dopo0.length;
  const [modo, setModo] = useState<Modo | null>(solo ? 'sposta' : null), [vai, setPasso] = useState<Passo>(solo ? 'prima' : 'cosa');
  const [prima, setPrima] = useState(prima0), [dopo, setDopo] = useState(dopo0), [chiedi, setChiedi] = useState(false);
  const [giu, setGiu] = useState<Record<string, boolean>>({}), [tutti, setTutti] = useState(false), [invio, setInvio] = useState(false), [errore, setErrore] = useState('');
  const r = useContext(ContestoRitorno), ps = useMemo(() => percorsi(d), [d]), tutte = useMemo(() => new Map<string, Cosa>([...d.eventi, ...d.agenda].map((y) => [y.id, y])), [d]);
  const sotto = useMemo(() => (gen === 'e' ? discendenti(d, id) : new Set<string>()), [d, gen, id]);
  const sopra = useMemo(() => { const v = new Set<string>(), coda = [id]; while (coda.length) { const y = tutte.get(coda.pop()!); if (y) for (const k of primaDi(d, y)) if (!v.has(k)) { v.add(k); coda.push(k); } } return v; }, [d, tutte, id]);
  const fili = useMemo(() => {
    const f = (l: string[], l0: string[], verso: (k: string) => Filo) => ({ piu: l.filter((k) => !l0.includes(k)).map(verso), meno: l0.filter((k) => !l.includes(k)).map(verso) });
    const a = f(prima, prima0, (k) => ({ da: k, a: id })), b = f(dopo, dopo0, (k) => ({ da: id, a: k }));
    return pezzi(d, [...a.piu, ...b.piu], [...b.meno, ...a.meno], modo === 'sposta' || modo === 'stacca' ? id : undefined);
  }, [d, id, prima, dopo, prima0, dopo0, modo]);
  const d2 = useMemo(() => applica(d, fili), [d, fili]), ps2 = useMemo(() => percorsi(d2), [d2]);

  const quandoDi = (y: Cosa) => y.data ?? ('entro' in y ? y.entro : null) ?? '9999';
  const quando = (y: Cosa) => (y.data ? cortoEv(y as never) : 'entro' in y && y.entro ? `da fare entro il ${corto(y.entro)}` : 'da fare');
  const daFare = (k: string) => d.agenda.some((a) => a.id === k);
  /* prima può stare solo ciò che è venuto prima, dopo solo ciò che è venuto dopo: il resto non si può toccare */
  const buona = (y: Cosa, lato: Lato): boolean => {
    if (!x || y.id === id) return false;
    if ((lato === 'prima' ? prima0 : dopo0).includes(y.id)) return true;
    if (modo === 'stacca' || (lato === 'prima' ? dopo : prima).includes(y.id) || ['nota', 'terapia'].includes(y.tipo)) return false;
    if (lato === 'prima') return !sotto.has(y.id) && quandoDi(y) <= quandoDi(x) && (daFare(y.id) ? futuro && eTappa(x) && eEsame(y) : true);
    return !sopra.has(y.id) && quandoDi(y) >= quandoDi(x) && (futuro ? eEsame(x) && eTappa(y) && daFare(y.id) : true);
  };
  const candidati = (p: Percorso, lato: Lato) => { const { eventi, aperti } = passiDi(p, d); return [...eventi, ...aperti].filter((y) => buona(y, lato)).sort((a, b) => quandoDi(a).localeCompare(quandoDi(b))); };
  /* un lato senza niente da scegliere si salta: la prima visita di tutte non ha un «prima» */
  const conPrima = prima0.length > 0 || (modo !== 'stacca' && ps.some((p) => candidati(p, 'prima').length > 0));
  const conDopo = dopo0.length > 0 || (modo !== 'stacca' && ps.some((p) => candidati(p, 'dopo').length > 0));
  const giro: Passo[] = [...(solo ? [] : ['cosa' as const]), ...(conPrima ? ['prima' as const] : []), ...(conDopo ? ['dopo' as const] : []), 'controlla'];
  const passo: Passo = giro.includes(vai) ? vai : vai === 'prima' && conDopo ? 'dopo' : 'controlla', n = giro.indexOf(passo);
  const cambiato = modo !== null && (!uguali(prima, prima0) || !uguali(dopo, dopo0));
  /* uscire (✕, fuori, Esc, indietro dal primo passo) con qualcosa di cambiato prima chiede: niente si salva e niente si butta da solo */
  const esci = () => { if (cambiato && !chiedi) setChiedi(true); else chiudi(); };
  useEffect(() => { if (!uscita) return; uscita.current = esci; return () => { uscita.current = null; }; });
  const torna = () => { setErrore(''); if (chiedi) { setChiedi(false); return true; } if (n <= 0) return false; setPasso(giro[n - 1]!); return true; };
  usePasso(torna);
  if (!x) return <><Testata ico="🔗" tit="Non lo trovo più" chiudi={chiudi} cima="x" /><div className="mbody"><p className="pv-nota">Questo passo non c’è più.</p></div></>;

  const c = { d, aree } as unknown as Comuni, c2 = { ...c, d: d2 } as Comuni, t = TIPI_EVENTO[x.tipo] ?? TIPI_EVENTO.altro!, nome = x.tit || t.eti, esame = eEsame(x);
  const tit = (k: string) => tutte.get(k)?.tit || TIPI_EVENTO[tutte.get(k)?.tipo ?? '']?.eti || 'un passo';
  const perde = !futuro && d.richieste.some((r) => r.evento_id === id && prima0.includes(r.da_id) && !prima.includes(r.da_id));
  const scegliModo = (m: Modo) => { if (m === modo) { setPasso('prima'); return; } setModo(m); setPrima(m === 'stacca' ? [] : prima0); setDopo(dopo0); setGiu({}); setTutti(false); setPasso('prima'); };
  const tocca = (lato: Lato, k: string) => {
    setErrore('');
    if (lato === 'dopo') { setDopo(tog(dopo, k)); return; }
    /* spostare: il primo posto nuovo prende il posto di quello di adesso; dal secondo in poi si aggiungono */
    if (modo === 'sposta' && uguali(prima, prima0) && !prima0.includes(k)) { setPrima([k]); return; }
    setPrima(tog(prima, k));
  };
  async function salva() {
    if (!cambiato) { chiudi(); return; }
    setInvio(true); setErrore('');
    try { await azioni.legami(fili, `«${nome}» ${modo === 'collega' ? 'collegato' : modo === 'stacca' ? 'staccato' : 'spostato'}`); await salvato(); } catch (er) { setErrore(messaggio(er)); } finally { setInvio(false); }
  }

  /* ---- i pezzi della schermata */
  const diPercorso = (k: string) => { const p = ps.find((q) => q.membri.some((m) => m.ev.id === k)) ?? ps.find((q) => passiDi(q, d).aperti.some((y) => y.id === k)); return p ? coloreDi(p, c) : 'var(--ink-3)'; };
  const palla = (k: string, via = false) => { const y = tutte.get(k); return { k, t: tit(k), ico: TIPI_EVENTO[y?.tipo ?? '']?.icona ?? '•', col: diPercorso(k), futuro: daFare(k), via }; };
  const schema = (p: string[], q: string[], opz: { acceso?: Lato; vie?: boolean; eti?: string } = {}) => <Schema eti={opz.eti} nome={nome} ico={t.icona} futuro={futuro} acceso={opz.acceso}
    prima={[...p.map((k) => palla(k)), ...(opz.vie ? prima0.filter((k) => !p.includes(k)).map((k) => palla(k, true)) : [])]} dopo={[...q.map((k) => palla(k)), ...(opz.vie ? dopo0.filter((k) => !q.includes(k)).map((k) => palla(k, true)) : [])]}
    vai={modo && passo !== 'cosa' ? (l) => { if (giro.includes(l)) setPasso(l); } : undefined} />;
  const domanda: Record<Lato, [string, string]> = {
    prima: modo === 'stacca' ? ['Da cosa lo stacchi?', 'Togli il segno a ciò a cui deve restare attaccato'] : modo === 'sposta' ? [solo ? 'Dopo quale passo va?' : 'Dove lo sposti?', 'Tocca il passo che viene prima. Se sono più di uno, toccali tutti']
      : [esame ? (futuro ? 'Chi lo chiede?' : 'Chi l’ha chiesto?') : 'Da dove viene?', 'Quello che c’è già è già scelto. Puoi sceglierne più di uno, anche in un altro percorso'],
    dopo: modo === 'stacca' || (modo === 'sposta' && dopo0.length > 0) ? ['Cosa porta con sé?', 'Ciò che togli resta dov’era'] : [esame ? (futuro ? 'A quale visita serve?' : 'Chi l’ha guardato?') : 'Cosa viene dopo?', 'Anche più di uno, anche in un altro percorso'] };
  const dentro = (p: Percorso) => { const { eventi, aperti } = passiDi(p, d); return [...eventi, ...aperti].some((y) => y.id === id); };
  const passoLato = (lato: Lato) => {
    const sel = lato === 'prima' ? prima : dopo, era = lato === 'prima' ? prima0 : dopo0, taglia = modo === 'stacca' && lato === 'prima';
    const con = ps.map((p) => ({ p, l: candidati(p, lato), suo: dentro(p), sc: 0 })).filter((q) => q.l.length > 0).map((q) => ({ ...q, sc: q.l.filter((y) => sel.includes(y.id) || era.includes(y.id)).length }));
    const primi = con.filter((q) => q.suo || q.sc > 0).sort((a, b) => Number(b.p.radice.id === da) - Number(a.p.radice.id === da) || b.sc - a.sc);
    const inFila = (q: (typeof con)[number]) => q.p.membri.length > 1 || q.p.attesa.length > 0;
    const altri = con.filter((q) => !primi.includes(q) && inFila(q)).sort((a, b) => Number(b.p.radice.aree[0] === x.aree[0]) - Number(a.p.radice.aree[0] === x.aree[0]) || b.p.al.localeCompare(a.p.al));
    const soli = con.filter((q) => !primi.includes(q) && !inFila(q)).flatMap((q) => q.l).sort((a, b) => quandoDi(b).localeCompare(quandoDi(a)));
    const voce = (y: Cosa) => { const tolto = era.includes(y.id) && !sel.includes(y.id);
      return { k: y.id, t: y.tit || TIPI_EVENTO[y.tipo]?.eti || 'Passo', ico: TIPI_EVENTO[y.tipo]?.icona ?? '•', s: [quando(y), !taglia && era.includes(y.id) && (tolto ? (lato === 'prima' ? 'era qui' : 'resta dov’era') : 'già collegato'), taglia && !tolto && 'resta attaccato'].filter(Boolean).join(' · ') }; };
    /* visite ed esami non si mescolano; di un esame chi l'ha chiesto o guardato è una visita, un altro esame è il caso raro */
    const gruppi = (l: Cosa[]) => { const v = l.filter(eTappa), a = l.filter((y) => !eTappa(y)); return [...v.map((y) => ({ ...voce(y), ...(a.length ? { gruppo: 'Visite' } : {}) })), ...a.map((y) => ({ ...voce(y), ...(v.length ? { gruppo: esame ? lato === 'prima' ? 'Più raro: nato da un altro esame' : 'Più raro: un esame nato da questo' : 'Esami e altro' } : {}) }))]; };
    const val = taglia ? era.filter((k) => !sel.includes(k)) : sel;
    const scheda = (q: (typeof con)[number]) => { const k = q.p.radice.id, su = giu[k] ?? primi.includes(q), p2 = ps2.find((y) => y.radice.id === k) ?? (modo === 'stacca' ? undefined : q.p), dd = ps2.some((y) => y.radice.id === k) ? c2 : c;
      const n = q.l.filter((y) => val.includes(y.id)).length, m = q.p.membri;
      return (
        <section key={k} className={`sp-p${su ? ' aperta' : ''}${n ? ' qui' : ''}`} style={{ ['--c' as string]: coloreDi(q.p, c) }}>
          <button type="button" className="sp-testa" aria-expanded={su} onClick={() => setGiu({ ...giu, [k]: !su })}>
            <span className="ml-area" aria-hidden="true">{iconaDi(q.p, c)}</span>
            <span className="sp-t"><b>{nomeDi(q.p, d)}</b><small>{[q.suo && 'dov’è adesso', n ? `${n} ${n === 1 ? 'scelto' : 'scelti'}` : ''].filter(Boolean).join(' · ') || 'tocca per scegliere qui'}</small></span><i className="sp-v" aria-hidden="true">{su ? '▴' : '▾'}</i>
            {!su && <span className="sp-mini" aria-hidden="true">{m.slice(0, 7).map((y, i) => <span key={y.ev.id}>{i > 0 && <u />}<i style={{ ['--s' as string]: TIPI_EVENTO[y.ev.tipo]?.colore ?? 'var(--c)' }}>{TIPI_EVENTO[y.ev.tipo]?.icona}</i></span>)}{m.length > 7 && <em>+{m.length - 7}</em>}</span>}
          </button>
          {su && <>{p2 && <DisegnoLegami p={p2} c={dd} qui={id} accese={val} era={era.filter((y) => !val.includes(y))} si={new Set(q.l.map((y) => y.id))} tocca={(y) => tocca(lato, y)} />}
            <div className="lg-c"><Lista nome={domanda[lato][0]} multi val={val} scegli={(y) => tocca(lato, y)} opz={gruppi(q.l)} /></div></>}
        </section>); };
    return <>
      <div className="cl-d"><h3>{domanda[lato][0]}</h3><p>{domanda[lato][1]}</p></div>
      {primi.map(scheda)}
      {altri.length > 0 && <><p className="pv-eti">{primi.length ? 'In un altro percorso' : 'Scegli il percorso'}</p>{(tutti ? altri : altri.slice(0, 3)).map(scheda)}
        {!tutti && altri.length > 3 && <button type="button" className="tf-link sp-altri" onClick={() => setTutti(true)}>altri {altri.length - 3} percorsi ›</button>}</>}
      {soli.length > 0 && <Cerca ph="Cerca titolo, data, luogo" eti="O un passo che sta da solo" mostra={soli.length > 4}>{(s) => { const l = soli.filter((y) => sel.includes(y.id) || !s || `${y.tit} ${'dove' in y ? y.dove : ''} ${quando(y)}`.toLowerCase().includes(s)); return <Lista nome="Passi che stanno da soli" multi val={val} scegli={(y) => tocca(lato, y)} opz={l.slice(0, s ? 10 : 4).map(voce)} />; }}</Cerca>}
      {!con.length && <p className="pv-nota">Non c’è ancora niente che possa stare {lato === 'prima' ? 'prima' : 'dopo'}: vai avanti.</p>}
    </>;
  };
  /* un esame fatto che in un percorso non risulta guardato: chi può averlo guardato, col perché. Toccarne una porta al controllo, non salva */
  const proposte = futuro || !esame || esitoAtteso(x as Evento, d) ? [] : ps.filter(dentro).sort((a, b) => Number(b.radice.id === da) - Number(a.radice.id === da))
    .map((p) => { const { eventi, aperti } = passiDi(p, d); return { p, l: chiGuarda(d, x as Evento, [...eventi, ...aperti]) }; }).filter((y) => y.l.length > 0);
  const verso = (k: string | null) => { setModo('collega'); setPrima(prima0); setDopo(k ? [...dopo0, k] : dopo0); setPasso(k ? 'controlla' : 'dopo'); };
  const PERCHE = { insieme: 'ha guardato gli esami chiesti insieme', dopo: 'la prima visita dopo l’esame', agenda: 'deve ancora venire' };
  const finali = ps2.filter((p) => { const { eventi, aperti } = passiDi(p, d2); return [...eventi, ...aperti].some((y) => y.id === id); });
  const corpo: Record<Passo, () => ReactNode> = {
    cosa: () => <>
      {schema(prima0, dopo0, { eti: 'Adesso' })}
      {proposte.map(({ p, l }) => <section key={p.radice.id} className="cl-chi" aria-label="Suggerimento"><p><small>💡 Suggerimento</small><b>{l.every((y) => y.perche === 'agenda') ? 'Chi lo guarderà?' : 'Chi l’ha guardato?'}</b><span>In «{nomeDi(p, d)}» non è ancora scritto</span></p>
        {l.map(({ v, perche }) => <button key={v.id} type="button" onClick={() => verso(v.id)}><i aria-hidden="true">{TIPI_EVENTO[v.tipo]?.icona ?? '•'}</i><span><b>{v.tit || TIPI_EVENTO[v.tipo]?.eti}</b><small>{quando(v)} · {PERCHE[perche]}</small></span><em aria-hidden="true">›</em></button>)}
        <button type="button" className="altra" onClick={() => verso(null)}>un’altra visita ›</button></section>)}
      <Lista nome="Cosa vuoi fare" eti="Cosa vuoi fare?" val="" scegli={(k) => scegliModo(k as Modo)} opz={[
        { k: 'collega', t: 'Collegarlo', s: 'resta dov’è, e aggiungi o togli ciò che c’è prima e dopo', ico: '🔗' },
        ...(conPrima ? [{ k: 'sposta', t: 'Spostarlo', s: 'è nel posto sbagliato: va dopo un altro passo, o in un altro percorso', ico: '↪️' }] : []),
        { k: 'stacca', t: 'Staccarlo', s: prima0.length ? 'non c’entra con ciò che c’è prima: sta da solo' : 'non c’entra con ciò che viene dopo', ico: '✂️' }]} /></>,
    prima: () => passoLato('prima'), dopo: () => passoLato('dopo'),
    controlla: () => cambiato ? <>
      {schema(prima0, dopo0, { eti: 'Com’era' })}
      {schema(prima, dopo, { eti: 'Come diventa' })}
      {finali.map((p) => <section key={p.radice.id} className="sp-p aperta" style={{ ['--c' as string]: coloreDi(p, c2) }}><div className="sp-testa"><span className="ml-area" aria-hidden="true">{iconaDi(p, c2)}</span><span className="sp-t"><b>{nomeDi(p, d2)}</b><small>{finali.length > 1 ? 'è uno solo, e si vede in tutti e due i percorsi'.replace('tutti e due i', finali.length > 2 ? `tutti e ${finali.length} i` : 'tutti e due i') : 'come si vedrà'}</small></span></div>
        <DisegnoLegami p={p} c={c2} qui={id} accese={[...prima, ...dopo]} /></section>)}
      {perde && <p className="pv-nota">Su questo esame c’è scritto quali valori chiedeva la visita da cui lo stacchi: quell’appunto si toglie.</p>}
      <p className="pv-nota">Non è ancora salvato: lo salvi con il bottone qui sotto. Referto, valori e note restano suoi.</p></>
      : <>{schema(prima, dopo, { eti: 'Com’è' })}<p className="pv-nota">Non hai cambiato niente. Tocca «prima» o «dopo» per scegliere.</p></>,
  };
  return (
    <div className="pv">
      <Testata ico={t.icona} tit={chiedi ? 'Vuoi uscire?' : passo === 'cosa' ? 'Collega, sposta o stacca' : modo === 'stacca' ? 'Stacca' : modo === 'sposta' ? solo ? 'Metti in un percorso' : 'Sposta' : 'Collega'} sub={`${nome} · ${quando(x)}`} indietro chiudi={esci} cima={`${passo}${chiedi}`} />
      {chiedi ? <div className="mbody pv-corpo"><div className="pv-uscita"><Lista nome="Uscire" eti="Non è ancora salvato" val="" scegli={(k) => { if (k === 'butta') chiudi(); else { setChiedi(false); if (k === 'salva') setPasso('controlla'); } }} opz={[
        { k: 'continua', t: 'Continua', s: 'torni dove eri', ico: '▶️' }, { k: 'salva', t: 'Controlla e salva', s: 'vedi com’era e come diventa, poi confermi', ico: '💾' }, { k: 'butta', t: 'Esci senza salvare', s: 'resta tutto com’era', ico: '🗑️' }]} /></div></div>
      : <div className="mbody pv-corpo sp">
        {passo !== 'cosa' && <Barra nomi={giro.map((k) => NOMI[k])} n={n} aggiunto={-1} />}
        {(passo === 'prima' || passo === 'dopo') && <div className="cl-fisso">{schema(prima, dopo, { acceso: passo, vie: modo === 'stacca' })}</div>}
        {corpo[passo]()}
      </div>}
      {passo !== 'cosa' && !chiedi && <div className="mfoot pv-piede">{errore && <p className="pv-err" role="alert">{errore}</p>}
        <button type="button" className="pv-avanti" disabled={invio} onClick={() => { if (passo === 'controlla') void salva(); else setPasso(giro[n + 1]!); }}>
          {passo !== 'controlla' ? 'Avanti' : invio ? 'Salvo…' : !cambiato ? 'Chiudi' : 'Conferma e salva'}</button>
        <div className="pv-sotto"><button type="button" onClick={() => r?.indietro()}>‹ indietro</button>{passo !== 'controlla' && cambiato && <small>non ancora salvato</small>}</div></div>}
    </div>);
}

type Pallina = { k: string; t: string; ico: string; col: string; futuro: boolean; via: boolean };
const ALTA = 40;
/** Prima · questo · dopo: uno sguardo solo, sempre lo stesso in ogni passo. Il lato di cui si sta parlando è acceso; l'altro si tocca per andarci. */
function Schema({ eti, nome, ico, futuro, prima, dopo, acceso, vai }: { eti?: string | undefined; nome: string; ico: string; futuro: boolean; prima: Pallina[]; dopo: Pallina[]; acceso?: Lato | undefined; vai?: ((l: Lato) => void) | undefined }) {
  const taglia = (l: Pallina[]) => (l.length > 4 ? { l: l.slice(0, 3), piu: l.length - 3 } : { l, piu: 0 }), p = taglia(prima), q = taglia(dopo);
  const righe = (g: typeof p) => Math.max(1, g.l.length + (g.piu ? 1 : 0)), h = Math.max(righe(p), righe(q), 1.6) * ALTA, y = (g: typeof p, i: number) => h / 2 + (i - (righe(g) - 1) / 2) * ALTA;
  const filo = (g: typeof p, i: number, lato: Lato) => { const x0 = lato === 'prima' ? 0 : 84; return `M${x0} ${y(g, i)} C${42} ${y(g, i)} ${42} ${h / 2} 42 ${h / 2}`; };
  const colonna = (g: typeof p, lato: Lato) => {
    const dentro = <><em>{lato === 'prima' ? 'Prima' : 'Dopo'}</em><span className="cl-col" style={{ height: h }}>
      {g.l.map((n, i) => <span key={n.k} className={`cl-n${n.via ? ' via' : ''}`} style={{ top: y(g, i) }}><b>{n.t}</b><i className={n.futuro ? 'v' : ''} style={{ ['--s' as string]: n.col }}>{n.via ? '✂' : n.ico}</i></span>)}
      {g.piu > 0 && <span className="cl-n" style={{ top: y(g, 3) }}><b>altri {g.piu}</b><i>+{g.piu}</i></span>}
      {!g.l.length && <span className="cl-n vuoto" style={{ top: h / 2 }}><b>{acceso === lato ? 'scegli sotto' : 'niente'}</b><i>{acceso === lato ? '?' : ''}</i></span>}</span></>;
    const cls = `cl-l ${lato}${acceso === lato ? ' on' : ''}`;
    return vai && acceso !== lato ? <button type="button" className={cls} onClick={() => vai(lato)} aria-label={`${lato}: ${g.l.map((n) => n.t).join(', ') || 'niente'}. Cambia`}>{dentro}</button> : <div className={cls}>{dentro}</div>;
  };
  return (
    <section className="cl-s" aria-label={eti ?? 'Prima e dopo'}>{eti && <p className="cl-eti">{eti}</p>}
      <div className="cl-g">{colonna(p, 'prima')}
        <div className="cl-m"><em>Questo</em><span style={{ height: h }}><svg width="84" height={h} viewBox={`0 0 84 ${h}`} aria-hidden="true">
          {(['prima', 'dopo'] as const).flatMap((lato) => { const g = lato === 'prima' ? p : q; return Array.from({ length: righe(g) }, (_, i) => { const n = g.l[i]; return <path key={lato + i} d={filo(g, i, lato)} className={!g.l.length || n?.via ? 'no' : n?.futuro || (futuro && lato === 'dopo') ? 'f' : ''} style={{ ['--s' as string]: n?.col ?? 'var(--ink-3)' }} />; }); })}
        </svg><i title={nome}>{ico}</i></span></div>
        {colonna(q, 'dopo')}</div>
    </section>);
}
