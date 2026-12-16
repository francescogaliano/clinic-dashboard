/*
 * «Dove va questo passo?» (16/12/2026, canvas BR4–BR6): si sceglie guardando. Ogni percorso è la sua linea, con il suo colore;
 * si tocca la fermata da cui nasce e il passo, in oro, si sposta lì subito: si vede com'è prima di confermare. «Da solo» è un
 * posto come gli altri. Le stesse regole le controlla l'API: qui le fermate che non possono essere l'origine dicono perché.
 */
import { useMemo, useState } from 'react';
import type { Evento } from '@quadro/shared';
import { corto, cortoEv, delEv, TIPI_EVENTO } from './comuni';
import { azioni } from './dati';
import { messaggio } from '../api';
import type { Props } from './Modulo';
import { discendenti } from './Origini';
import { coloreDi, iconaDi, nomeDi, percorsi, type Percorso } from './Percorsi';
import { Cerca, Frase, Linea, Lista, Riga, Sezione, Testata, type Fermata } from './PezziVisita';
import type { Comuni } from './Quadro';
import { staSotto } from './racconto';
import { usePasso } from './ritorno';

const QUI = 'questa';
/** oltre questo livello i rientri non ci stanno sul telefono */
const MAX = 6;
/** `id` = «e:ID» un passo già fatto, «s:ID» una cosa da fare. */
export function Sposta({ richiesta, d, aree, chiudi, salvato, passaA, cambia }: Props) {
  const [gen, id] = (richiesta.id ?? '').split(/:(.*)/s) as [string, string];
  const e = gen === 'e' ? d.eventi.find((x) => x.id === id) : undefined, s = gen === 's' ? d.agenda.find((x) => x.id === id) : undefined;
  const x = e ?? s, c = { d, aree } as unknown as Comuni;
  const per = useMemo(() => new Map(d.eventi.map((y) => [y.id, y])), [d]);
  const adesso = x ? staSotto(x, per) : null;
  const [va, setVa] = useState<string | null>(adesso), [figli, setFigli] = useState<'con' | 'resta'>('con');
  const ps = useMemo(() => percorsi(d), [d]);
  const giu = useMemo(() => (e ? discendenti(d, e.id) : new Set<string>()), [d, e]);
  const casa = ps.find((p) => p.membri.some((m) => m.ev.id === (e ? e.id : adesso)));
  const [aperti, setAperti] = useState<string[]>(casa ? [casa.radice.id] : []);
  const [tutti, setTutti] = useState(false), [invio, setInvio] = useState(false), [errore, setErrore] = useState('');
  usePasso(() => { if (va === adesso) return false; setVa(adesso); return true; });
  if (!x) return <><Testata ico="↪" tit="Non lo trovo più" chiudi={chiudi} cima="x" /><div className="mbody"><p className="pv-nota">Questo passo non c’è più.</p></div></>;

  const t = TIPI_EVENTO[x.tipo] ?? TIPI_EVENTO.altro!, nome = x.tit || t.eti, quando = e ? cortoEv(e) : s!.data ? cortoEv(s!) : 'da fare', data = e?.data ?? null;
  /* ciò che è nato direttamente da lui: passi e cose da fare. Le medicine decise lì restano sempre con lui */
  const nati = e ? [...d.eventi.filter((y) => y.origine_id === e.id).map((y) => ({ cosa: 'eventi', id: y.id, tit: y.tit, quando: cortoEv(y), ico: TIPI_EVENTO[y.tipo]?.icona ?? '•', anche: y.anche_da, futuro: false })),
    ...d.agenda.filter((y) => y.origine_id === e.id && !y.fatto).map((y) => ({ cosa: 'agenda', id: y.id, tit: y.tit, quando: y.data ? cortoEv(y) : 'da fare', ico: TIPI_EVENTO[y.tipo]?.icona ?? '📌', anche: y.anche_da, futuro: true }))] : [];
  const cambiato = va !== adesso || Boolean(e?.percorso_suo && va);
  const puoRestare = cambiato && nati.length > 0 && adesso !== null && va !== null ? !giu.has(va) : cambiato && nati.length > 0 && adesso !== null;
  const conLui = puoRestare && figli === 'resta' ? [] : nati;
  const no = (y: Evento): string | undefined => (giu.has(y.id) ? 'nasce da questo passo' : data && y.data > data ? `viene dopo (${corto(y.data)})` : undefined);

  const nodo = (y: Evento, liv: number): Fermata => ({ k: y.id, t: y.tit || TIPI_EVENTO[y.tipo]?.eti || 'Passo', s: [cortoEv(y), y.dove].filter(Boolean).join(' · '), ico: TIPI_EVENTO[y.tipo]?.icona, col: TIPI_EVENTO[y.tipo]?.colore, liv: Math.min(liv, MAX), stato: 'fatto', accesa: va === y.id, spenta: no(y) });
  const suoi = (liv: number): Fermata[] => [{ k: QUI, t: nome, s: quando, ico: t.icona, liv: Math.min(liv, MAX), stato: 'questa', ...(s ? { futuro: true } : {}) },
    ...conLui.map((n) => ({ k: n.id, t: n.tit, s: `${n.quando} · viene con lui`, ico: n.ico, liv: Math.min(liv + 1, MAX), stato: 'fatto' as const, spenta: ' ', ...(n.futuro ? { futuro: true } : {}) }))];
  /* la linea di un percorso com'è DOPO: senza il passo (e chi va con lui), che compare sotto la fermata toccata */
  const portati = new Set(e ? [e.id, ...(conLui.length ? giu : [])] : []);
  const linea = (p: Percorso): Fermata[] => {
    const m = p.membri.filter((y) => !portati.has(y.ev.id));
    return m.flatMap(({ ev, liv }) => [nodo(ev, liv), ...(va === ev.id ? suoi(liv + 1) : [])]);
  };
  const conSeguito = (p: Percorso) => p.membri.length > 1 || p.attesa.length > 0 || p.ter.length > 0 || d.nomiPercorso.has(p.radice.id);
  const diSolito = (p: Percorso) => !['nota', 'terapia'].includes(p.radice.tipo);
  const chiusi = new Set(d.statoPercorsi.conclusi.map((y) => y.radice_id));
  const veri = ps.filter((p) => p !== casa && conSeguito(p) && diSolito(p) && p.membri.some((m) => !portati.has(m.ev.id)))
    .sort((a, b) => Number(chiusi.has(a.radice.id)) - Number(chiusi.has(b.radice.id)) || Number(b.radice.aree[0] === x.aree[0]) - Number(a.radice.aree[0] === x.aree[0]) || (a.al < b.al ? 1 : -1));
  const elenco = [...(casa && casa.membri.some((m) => !portati.has(m.ev.id)) ? [casa] : []), ...(tutti ? veri : veri.slice(0, 4))];
  const soli = ps.filter((p) => p !== casa && !conSeguito(p) && diSolito(p) && !portati.has(p.radice.id)).map((p) => p.radice).sort((a, b) => (a.data < b.data ? 1 : -1));
  const dove = va ? per.get(va) : undefined;
  const cosaPerde = e && d.richieste.some((r) => r.evento_id === e.id && r.da_id === adesso);

  const scegli = (k: string | null) => { setErrore(''); setVa(k); };
  async function salva() {
    if (!cambiato) { chiudi(); return; }
    setInvio(true); setErrore('');
    try {
      await azioni.sposta(e ? 'eventi' : 'agenda', x!.id, va, puoRestare && figli === 'resta' ? nati.map((n) => ({ cosa: n.cosa, id: n.id, anche: n.anche })) : []);
      await salvato();
    } catch (er) { setErrore(messaggio(er)); } finally { setInvio(false); }
  }
  const scheda = (p: Percorso) => {
    const su = aperti.includes(p.radice.id), qui = Boolean(va && p.membri.some((m) => m.ev.id === va)), l = p.membri.filter((m) => !portati.has(m.ev.id));
    return (
      <section key={p.radice.id} className={`sp-p${su ? ' aperta' : ''}${qui ? ' qui' : ''}`} style={{ ['--c' as string]: coloreDi(p, c) }}>
        <button type="button" className="sp-testa" aria-expanded={su} onClick={() => setAperti(su ? aperti.filter((k) => k !== p.radice.id) : [...aperti, p.radice.id])}>
          <span className="ml-area" aria-hidden="true">{iconaDi(p, c)}</span>
          <span className="sp-t"><b>{nomeDi(p, d)}</b><small>{[p === casa && 'dov’è adesso', chiusi.has(p.radice.id) && 'concluso', `${l.length} ${l.length === 1 ? 'passo' : 'passi'}`].filter(Boolean).join(' · ')}</small></span>
          <i className="sp-v" aria-hidden="true">{su ? '▴' : '▾'}</i>
          {!su && <span className="sp-mini" aria-hidden="true">{l.slice(0, 7).map((m, i) => <span key={m.ev.id}>{i > 0 && <u />}<i style={{ ['--s' as string]: TIPI_EVENTO[m.ev.tipo]?.colore ?? 'var(--c)' }} className={va === m.ev.id ? 'qui' : ''}>{TIPI_EVENTO[m.ev.tipo]?.icona}</i></span>)}{l.length > 7 && <em>+{l.length - 7}</em>}</span>}
        </button>
        {su && (() => { const l2 = linea(p), fondo = Math.max(0, ...l2.map((y) => y.liv)); return <Linea eti="Tocca la fermata da cui nasce" fermate={l2} tocca={scegli} passo={fondo > 4 ? 20 : fondo > 2 ? 26 : 34} />; })()}
      </section>);
  };
  return (
    <div className="pv">
      <Testata ico={t.icona} tit="Dove va questo passo?" sub={`${nome} · ${quando}`} indietro={va !== adesso} chiudi={chiudi} cima="sposta" />
      <div className="mbody pv-corpo sp">
        <Frase eti={cambiato ? 'Come diventa' : 'Adesso'} t={dove ? `Nasce da «${dove.tit || TIPI_EVENTO[dove.tipo]?.eti}» ${delEv(dove)}` : 'Sta da solo: non nasce da nessun passo'} />
        {elenco.map(scheda)}
        {!tutti && veri.length > 4 && <button type="button" className="tf-link sp-altri" onClick={() => setTutti(true)}>altri {veri.length - 4} percorsi ›</button>}
        <section className={`sp-p solo aperta${va === null ? ' qui' : ''}`}>
          {va === null ? <Linea eti="Da solo, fuori dai percorsi" fermate={suoi(0)} />
            : <button type="button" className="sp-testa" onClick={() => scegli(null)}><span className="ml-area" aria-hidden="true">✂️</span><span className="sp-t"><b>Da solo</b><small>staccalo dai percorsi: referto, valori e note restano suoi</small></span><i className="sp-v" aria-hidden="true">›</i></button>}
        </section>
        {puoRestare && <Lista nome="Ciò che è nato da lui" eti={nati.length === 1 ? `«${nati[0]!.tit}» è nato da lui` : `Le ${nati.length} cose nate da lui`} val={figli} scegli={(k) => setFigli(k as 'con')} opz={[
          { k: 'con', t: nati.length === 1 ? 'Viene con lui' : 'Vengono con lui', s: 'restano attaccati', ico: '↪' }, { k: 'resta', t: nati.length === 1 ? 'Resta dov’era' : 'Restano dov’erano', s: `si riattacca a «${per.get(adesso!)?.tit ?? 'prima'}»`, ico: '📍' }]} />}
        {cambiato && cosaPerde && <p className="pv-nota">Su questo esame c’è scritto quali valori chiedeva «{per.get(adesso!)?.tit}»: staccandolo da lì, quell’appunto si toglie.</p>}
        {soli.length > 0 && <Cerca ph="Cerca titolo, data, luogo" eti="O da un passo che sta da solo" mostra={soli.length > 4}>{(q) => <Lista nome="Passi che stanno da soli" val={va ?? ''} scegli={scegli}
          opz={soli.filter((y) => !no(y) && (!q || `${y.tit} ${y.dove} ${cortoEv(y)}`.toLowerCase().includes(q))).slice(0, q ? 10 : 4).map((y) => ({ k: y.id, t: y.tit, s: [cortoEv(y), y.dove].filter(Boolean).join(' · '), ico: TIPI_EVENTO[y.tipo]?.icona ?? '•' }))} />}</Cerca>}
        <Sezione eti="Un caso più raro"><Riga ico="🔀" t="Nasce da più passi insieme" s={x.anche_da.length ? `adesso nasce anche da ${x.anche_da.map((k) => `«${per.get(k)?.tit ?? ''}»`).join(', ')}` : 'per esempio una visita che guarda due esami'} az="scegli" apri={() => (passaA ?? cambia)({ cosa: `${e ? 'eventi' : 'agenda'}:nasce`, id: x.id })} /></Sezione>
      </div>
      <div className="mfoot pv-piede">{errore && <p className="pv-err" role="alert">{errore}</p>}
        <button type="button" className="pv-avanti" disabled={invio} onClick={() => void salva()}>{invio ? 'Salvo…' : !cambiato ? 'Chiudi' : va === null ? 'Stacca' : 'Sposta qui'}</button></div>
    </div>);
}
