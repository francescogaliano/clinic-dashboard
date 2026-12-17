/*
 * «Prepararsi» (16/12/2026): al posto del foglio «Da sapere» con sei caselle vuote. Una domanda per volta, solo quelle che
 * servono a quel tipo di impegno, e la prima è la cartellina: gli esami, i referti, i documenti e i valori si scelgono
 * dall'archivio, gli oggetti a parte. Le proposte e i loro perché stanno in `cartellina.ts`.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Impegno, VoceCartellina } from '@quadro/shared';
import { ancoraDaFare, chiave, dettaglio, forse, oggetti, proposte, righeOggetti, scriviOggetti, type PerCosa, type Voce } from './cartellina';
import { corto, cortoEv, oggiIso, TIPI_EVENTO, daFissare, siPrenota } from './comuni';
import { azioni, type Dati } from './dati';
import { Testo } from './Guidato';
import type { Props } from './Modulo';
import { percorsi, percorsoDi } from './Percorsi';
import { Righe } from './PercorsoVisita';
import { Barra, Cerca, Frase, Lista, NelPercorso, Riga, Sezione, Testata, type Opz } from './PezziVisita';
import type { Comuni } from './Quadro';
import { usePasso } from './ritorno';
import { serie } from './Valori';

type Oggetto = { t: string; preso: boolean };
const opzDi = (v: Voce, d: Dati, gruppo?: string): Opz => { const x = dettaglio(v, d)!; return { k: chiave(v), t: x.t, s: x.s, ico: x.ico, ...(gruppo ? { gruppo } : {}) }; };
const voceDi = (k: string): Voce => { const [genere, ...r] = k.split(':'); return { genere: genere as Voce['genere'], rif: r.join(':') || null }; };

/** La scelta: proposte a gruppi con il loro perché, ricerca in tutto l'archivio, oggetti. */
export function SceltaCartellina({ x, d, voci, ogg, metti }: { x: PerCosa; d: Dati; voci: VoceCartellina[]; ogg: Oggetto[]; metti: (v: VoceCartellina[], o: Oggetto[]) => void }) {
  const oggi = oggiIso();
  const [altro, setAltro] = useState('');
  const stesso = useMemo(() => { const p = x.origine_id ? percorsoDi(percorsi(d)).get(x.origine_id) : undefined; return new Set(p?.membri.map((m) => m.ev.id) ?? []); }, [d, x.origine_id]);
  const gruppi = useMemo(() => proposte(x, d, oggi, stesso), [x.id, x.tipo, x.tit, x.origine_id, x.medico_id, d, oggi, stesso]); // eslint-disable-line react-hooks/exhaustive-deps
  const proposti = new Set(gruppi.flatMap((g) => g.voci.map(chiave)));
  const scelte = voci.map(chiave);
  const tocca = (k: string) => metti(scelte.includes(k) ? voci.filter((v) => chiave(v) !== k) : [...voci, { ...voceDi(k), preso: false }], ogg);
  const tutti = (vs: Voce[]) => metti([...voci, ...vs.filter((v) => !scelte.includes(chiave(v))).map((v) => ({ ...v, preso: false }))], ogg);
  const cercate = voci.filter((v) => !proposti.has(chiave(v)) && dettaglio(v, d));
  const attesa = ancoraDaFare(x, d, oggi);
  const cose = oggetti(x, d);
  const extra = ogg.filter((o) => !cose.some((y) => y.t === o.t));
  const daCollegare = extra.map((o) => ({ o, v: forse(o.t, d, oggi) })).filter((y): y is { o: Oggetto; v: Voce } => y.v !== null);
  const collega = ({ o, v }: { o: Oggetto; v: Voce }) => metti(scelte.includes(chiave(v)) ? voci : [...voci, { ...v, preso: false }], ogg.filter((y) => y !== o));
  const toccaO = (t: string) => metti(voci, ogg.some((o) => o.t === t) ? ogg.filter((o) => o.t !== t) : [...ogg, { t, preso: false }]);
  const archivio = useMemo<Voce[]>(() => [
    ...[...d.eventi].filter((e) => e.data <= oggi && e.tipo !== 'nota' && e.tipo !== 'terapia').sort((a, b) => b.data.localeCompare(a.data)).map((e) => ({ genere: 'passo' as const, rif: e.id })),
    ...d.documenti.filter((y) => !y.evento_id).map((y) => ({ genere: 'documento' as const, rif: y.id })),
    ...d.analiti.filter((a) => d.misure.some((m) => m.analita_id === a.id)).map((a) => ({ genere: 'parametro' as const, rif: a.id }))], [d, oggi]);
  const aggiungi = () => { const t = altro.trim().replace(/\n/g, ' '); if (t && !ogg.some((o) => o.t === t)) metti(voci, [...ogg, { t, preso: false }]); setAltro(''); };
  return <>
    {daCollegare.length > 0 && <Sezione eti="Scritte a mano, ma nell’archivio ci sono">{daCollegare.map((y) => { const z = dettaglio(y.v, d)!; return <Riga key={y.o.t} ico={z.ico} sopra={`«${y.o.t}»: è questa?`} t={z.t} s={z.s} az="sì, usala" apri={() => collega(y)} />; })}</Sezione>}
    {cercate.length > 0 && <Lista multi nome="Scelti da te" eti="Scelti da te" val={scelte} scegli={tocca} opz={cercate.map((v) => opzDi(v, d))} />}
    {gruppi.map((g) => { const mancano = g.voci.filter((v) => !scelte.includes(chiave(v))); return <div key={g.k} className="pr-gruppo">
      {g.voci.length > 1 && mancano.length > 0 && <button type="button" className="tf-link pr-tutti" onClick={() => tutti(g.voci)}>tutti e {g.voci.length}</button>}
      <Lista multi nome={g.eti} eti={g.eti} val={scelte} scegli={tocca} opz={g.voci.map((v) => opzDi(v, d))} /></div>; })}
    <Cerca ph="Cerca esami, visite, documenti, valori" eti="Altro dall’archivio">{(q) => { if (!q) return null;
      const trovate = archivio.filter((v) => !proposti.has(chiave(v)) && `${dettaglio(v, d)?.t ?? ''} ${dettaglio(v, d)?.s ?? ''}`.toLowerCase().includes(q)).slice(0, 8);
      return trovate.length ? <Lista multi nome="Trovati" val={scelte} scegli={tocca} opz={trovate.map((v) => opzDi(v, d))} /> : <p className="pv-nota">Niente con queste parole. Se è una cosa di carta, scrivila fra gli oggetti.</p>; }}</Cerca>
    {attesa.length > 0 && <div className="pv-sez"><p className="pv-eti">Chiesti e ancora da fare</p><div className="pv-l">{attesa.map((s) => <div key={s.id} className="pv-r piana pr-ferma">
      <span className="pv-ico nuda" aria-hidden="true">{TIPI_EVENTO[s.tipo]?.icona ?? '⏳'}</span><span className="pv-t"><b>{s.tit}</b><small>{s.data ? `${siPrenota(s) ? 'prenotato il' : 'il'} ${corto(s.data)}` : s.entro ? `${daFissare(s)} entro il ${corto(s.entro)}` : daFissare(s)}{x.id ? ' · quando c’è il referto, lo aggiungi qui' : ''}</small></span></div>)}</div></div>}
    {(cose.length > 0 || extra.length > 0) && <Lista multi nome="Oggetti" eti="Nella borsa" val={ogg.map((o) => o.t)} scegli={toccaO} opz={[...extra.map((o) => ({ k: o.t, t: o.t, ico: '🎒' })), ...cose.map((o) => ({ k: o.t, t: o.t, ico: o.ico }))]} />}
    <div className="pr-altro"><Testo eti={cose.length || extra.length ? 'Un’altra cosa' : 'Una cosa da avere sottomano'} val={altro} metti={setAltro} ph="per esempio: occhiali, diario della pressione" />
      <button type="button" className="tf-link" disabled={!altro.trim()} onClick={aggiungi}>＋ aggiungi</button></div>
  </>;
}

/** «Porti 3 fra esami e visite, l'andamento della pressione, l'elenco delle medicine e la tessera.» */
function fraseCartellina(voci: VoceCartellina[], ogg: Oggetto[], d: Dati, sentire: boolean): string {
  const v = voci.map((y) => ({ y, x: dettaglio(y, d) })).filter((z) => z.x);
  const n = (g: string) => v.filter((z) => z.y.genere === g);
  const passi = n('passo'), docs = n('documento'), val = n('parametro');
  const parti = [passi.length === 1 ? `«${passi[0]!.x!.t}»` : passi.length ? `${passi.length} fra esami e visite` : '', docs.length === 1 ? docs[0]!.x!.t.toLowerCase() : docs.length ? `${docs.length} documenti` : '',
    val.length === 1 ? `i valori di ${val[0]!.x!.t.toLowerCase()}` : val.length ? `${val.length} andamenti` : '', n('medicine').length ? 'l’elenco delle medicine' : '', n('riepilogo').length ? 'il riepilogo' : '',
    ogg.length > 2 ? `${ogg.length} oggetti` : ogg.map((o) => o.t.toLowerCase()).join(', ')].filter(Boolean);
  return parti.length ? `${sentire ? 'Sottomano' : 'Porti'}: ${parti.length > 1 ? `${parti.slice(0, -1).join(', ')} e ${parti.at(-1)}` : parti[0]}` : '';
}

const PREP: Opz[] = [{ k: 'A digiuno', t: 'A digiuno', ico: '🍽️' }, { k: 'Bere acqua prima', t: 'Bere acqua prima', s: 'per esempio un litro, vescica piena', ico: '💧' }, { k: 'Preparazione intestinale', t: 'Preparazione intestinale', ico: '🥤' },
  { k: 'Sospendere una medicina', t: 'Sospendere una medicina', s: 'solo se l’ha detto il medico: scrivi quale sotto', ico: '💊' }, { k: 'Vestiti comodi', t: 'Vestiti comodi, niente metalli', ico: '👕' }];

type K = 'cartellina' | 'domande' | 'prep' | 'chi' | 'motivo';
const righe = (t: string) => t.split('\n').map((x) => x.trim()).filter(Boolean);
const euroIn = (t: string): number | null | 'no' => { const c = t.replace(/\s|€/g, ''); if (!c) return null;
  const n = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(c) ? c.replace(/\./g, '').replace(',', '.') : /^\d+([.,]\d{1,2})?$/.test(c) ? c.replace(',', '.') : ''; return n ? Math.round(Number(n) * 100) : 'no'; };

/** Le domande che servono a questo tipo; una già scritta resta anche se di solito non si chiede. */
const domandePer = (s: Impegno): { k: K; nome: string; tit: string; ico: string }[] => {
  const sentire = s.tipo === 'sentire', visita = s.tipo === 'visita', pratica = ['altro', 'certificato', 'terapia'].includes(s.tipo);
  const tutte = {
    cartellina: { k: 'cartellina' as const, nome: sentire ? 'Sottomano' : 'Da portare', tit: sentire ? 'Cosa tieni sottomano?' : pratica ? 'Cosa serve avere?' : 'Cosa porti?', ico: '🎒' },
    domande: { k: 'domande' as const, nome: 'Da chiedere', tit: 'Cosa vuoi chiedere?', ico: '❓' }, prep: { k: 'prep' as const, nome: 'Preparazione', tit: 'C’è una preparazione?', ico: '🍽️' },
    chi: { k: 'chi' as const, nome: pratica ? 'Chi se ne occupa' : 'Chi accompagna', tit: pratica ? 'Chi se ne occupa?' : 'Chi accompagna?', ico: '🚗' }, motivo: { k: 'motivo' as const, nome: 'Perché e costo', tit: 'Perché si fa, e quanto costa?', ico: '🩺' } };
  const ordine: K[] = visita ? ['cartellina', 'domande', 'chi', 'motivo', 'prep'] : sentire ? ['domande', 'cartellina', 'motivo', ...(s.accompagna ? ['chi' as const] : []), ...(s.preparazione ? ['prep' as const] : [])]
    : pratica ? ['cartellina', 'chi', 'motivo', ...(s.domande ? ['domande' as const] : []), ...(s.preparazione ? ['prep' as const] : [])] : ['prep', 'cartellina', 'chi', 'motivo', ...(s.domande ? ['domande' as const] : [])];
  return ordine.map((k) => tutte[k]);
};

export function Prepararsi({ richiesta, d, chiudi, salvato, uscita, nomeIo }: Props) {
  const [, id = '', da] = richiesta.cosa.split(':');
  const s = d.agenda.find((x) => x.id === id);
  const passi = s ? domandePer(s) : [];
  const vuoto = s ? !s.cartellina.length && !s.porta && !s.domande && !s.preparazione && !s.accompagna && !s.note && s.costo_cent === null : true;
  const [v, setV] = useState(() => ({
    voci: s?.cartellina ?? [], ogg: righeOggetti(s?.porta ?? ''), domande: righe(s?.domande ?? ''),
    prep: righe(s?.preparazione ?? '').filter((x) => PREP.some((o) => o.k === x)), prepAltro: righe(s?.preparazione ?? '').filter((x) => !PREP.some((o) => o.k === x)).join('\n'),
    chi: s?.accompagna ?? '', note: s?.note ?? '', costo: s && s.costo_cent !== null ? (s.costo_cent / 100).toFixed(2).replace('.', ',') : '' }));
  /* una riga toccata apre la sua domanda; la prima volta le domande vengono in fila; dopo si parte dal riassunto */
  const diretta = passi.findIndex((p) => p.k === da);
  const [fase, setFase] = useState(diretta >= 0 ? diretta : vuoto ? 0 : passi.length);
  const [daRiep, setDaRiep] = useState(diretta >= 0);
  const [sporco, setSporco] = useState(false), [chiedi, setChiedi] = useState(false), [invio, setInvio] = useState(false), [errore, setErrore] = useState('');
  const metti = (x: Partial<typeof v>) => { setErrore(''); setSporco(true); setV((y) => ({ ...y, ...x })); };
  const esci = () => { if (invio) return; if (sporco) setChiedi(true); else chiudi(); };
  useEffect(() => { if (uscita) uscita.current = esci; return () => { if (uscita) uscita.current = null; }; });
  usePasso(() => { if (chiedi) { setChiedi(false); return true; } if (diretta >= 0) return false; if (daRiep) { setDaRiep(false); setFase(passi.length); return true; } if (fase > 0 && (vuoto || fase < passi.length)) { setFase(fase - 1); return true; } return false; });
  if (!s) return <div className="pv"><Testata ico="🎒" tit="Prepararsi" chiudi={chiudi} cima="x" /><div className="mbody pv-corpo"><p className="pv-nota">Questo impegno non c’è più.</p></div></div>;

  const riep = fase >= passi.length;
  const p = passi[Math.min(fase, passi.length - 1)]!;
  const x: PerCosa = s;
  const persone = [...new Set([nomeIo ?? '', ...d.agenda.map((y) => y.accompagna), ...d.eventi.map((y) => y.accompagna), ...d.profilo.emergenza.map((y) => y.nome)].map((y) => y.trim()).filter((y) => y && y.length <= 30))].slice(0, 5);
  const sospese = d.domande.filter((q) => q.stato === 'aperta').map((q) => q.testo).concat(d.farmaci.filter((f) => !f.sospeso && f.condizione_da_chiedere).map((f) => `A cosa serve ${f.nome}?`));
  const val: Record<K, string> = {
    cartellina: fraseCartellina(v.voci, v.ogg, d, s.tipo === 'sentire'), domande: v.domande.map((y) => y.trim()).filter(Boolean).join(' · '), prep: [...v.prep, ...righe(v.prepAltro)].join(' · '),
    chi: v.chi.trim(), motivo: [v.note.trim(), v.costo.trim() && `${v.costo.trim()} €`].filter(Boolean).join(' · ') };
  async function salva() {
    const cent = euroIn(v.costo);
    if (cent === 'no') { setErrore('Il costo va scritto in euro, per esempio 36,15 o 1.000,50.'); setChiedi(false); setFase(passi.findIndex((y) => y.k === 'motivo')); return; }
    setInvio(true); setErrore('');
    try {
      await azioni.modifica('agenda', id, { cartellina: v.voci.filter((y) => dettaglio(y, d)), porta: scriviOggetti(v.ogg), domande: v.domande.map((y) => y.trim()).filter(Boolean).join('\n'),
        preparazione: [...v.prep, ...righe(v.prepAltro)].join('\n'), accompagna: v.chi.trim(), note: v.note.trim(), costo_cent: cent });
      await salvato();
    } catch (e) { setErrore(e instanceof Error ? e.message : 'Non riesco a salvare: riprova.'); setInvio(false); }
  }
  const avanti = () => { if (p.k === 'motivo' && !riep && euroIn(v.costo) === 'no') { setErrore('Il costo va scritto in euro, per esempio 36,15 o 1.000,50.'); return; } if (riep || diretta >= 0) { void salva(); return; } if (daRiep) { setDaRiep(false); setFase(passi.length); } else setFase(fase + 1); };
  const corpo: Record<K, React.ReactNode> = {
    cartellina: <SceltaCartellina x={x} d={d} voci={v.voci} ogg={v.ogg} metti={(voci, ogg) => metti({ voci, ogg })} />,
    domande: <><Righe eti="Una domanda per riga" val={v.domande} metti={(y) => metti({ domande: y })} ph="scrivi una domanda" />
      {sospese.length > 0 && <div className="pv-sez"><p className="pv-eti">Già in sospeso: te le ritrovi raccontando la visita</p><div className="pv-l">{sospese.map((q) => <div key={q} className="pv-r piana pr-ferma"><span className="pv-ico nuda" aria-hidden="true">❓</span><span className="pv-t"><b>{q}</b></span></div>)}</div></div>}</>,
    prep: <><Lista multi nome="Preparazione" eti="Come scritto dal medico o dal centro" val={v.prep} scegli={(k) => metti({ prep: v.prep.includes(k) ? v.prep.filter((y) => y !== k) : [...v.prep, k] })} opz={PREP} />
      <Testo lungo eti="I dettagli, con le loro parole" val={v.prepAltro} metti={(y) => metti({ prepAltro: y })} ph="per esempio: digiuno da 8 ore, niente caffè" /></>,
    chi: <>{persone.length > 0 && <Lista nome="Chi" val={v.chi} scegli={(k) => metti({ chi: v.chi === k ? '' : k })} opz={persone.map((y) => ({ k: y, t: y, ...(y === nomeIo ? { s: 'tu' } : {}), ico: '🙋' }))} />}
      <Testo eti="Un’altra persona, o a che ora passa" val={persone.includes(v.chi) ? '' : v.chi} metti={(y) => metti({ chi: y })} ph="per esempio: Marco, alle 7:45" /></>,
    motivo: <><Testo lungo eti="Perché si fa" val={v.note} metti={(y) => metti({ note: y })} ph="con parole tue" /><Testo eti="Quanto costa, in euro" val={v.costo} metti={(y) => metti({ costo: y })} ph="per esempio: 36,15" /></> };
  return <NelPercorso.Provider value>
    <div className="pv">
      <Testata ico={chiedi ? '⏸' : riep ? '🎒' : p.ico} tit={chiedi ? 'Vuoi finire dopo?' : riep ? 'Prepararsi' : p.tit} sub={chiedi ? 'stai uscendo a metà' : [s.tit, s.data ? cortoEv(s) : ''].filter(Boolean).join(' · ')}
        indietro={diretta < 0 && ((fase > 0 && (vuoto || !riep)) || chiedi || daRiep)} chiudi={esci} cima={`${fase}${chiedi}`} />
      {chiedi ? <div className="mbody pv-corpo"><div className="pv-uscita"><Lista nome="Uscire" val="" scegli={(k) => { if (k === 'butta') chiudi(); else { setChiedi(false); if (k === 'salva') void salva(); } }} opz={[
        { k: 'salva', t: 'Salva quello che c’è', s: 'il resto lo aggiungi quando vuoi', ico: '💾' }, { k: 'continua', t: 'Continua adesso', s: 'torni dove eri', ico: '▶️' }, { k: 'butta', t: 'Butta le modifiche', s: 'resta com’era prima', ico: '🗑️' }]} /></div></div>
      : <div className="mbody pv-corpo">
        {diretta < 0 && vuoto && !riep && !daRiep && <Barra nomi={passi.map((y) => y.nome)} n={fase} aggiunto={-1} />}
        {!riep && <Frase t={val[p.k] && p.k === 'chi' ? `${passi.find((y) => y.k === 'chi')!.nome}: ${val.chi}` : val[p.k]} />}
        {riep ? <Sezione eti="Per arrivare pronti">{passi.map((y, i) => <Riga key={y.k} ico={y.ico} sopra={y.nome} t={val[y.k] || 'non scritto'} az={val[y.k] ? 'cambia' : 'aggiungi'} apri={() => { setDaRiep(true); setFase(i); }} />)}</Sezione> : corpo[p.k]}
      </div>}
      {!chiedi && <div className="mfoot pv-piede">{errore && <p className="pv-err" role="alert">{errore}</p>}
        <button type="button" className={`pv-avanti${riep || daRiep || val[p.k] ? '' : ' salta'}`} disabled={invio} onClick={avanti}>{invio ? 'Salvo…' : riep || diretta >= 0 ? 'Salva' : daRiep ? 'Fatto' : val[p.k] ? 'Avanti' : 'Salta, lo scrivo dopo'}</button>
        {diretta < 0 && !riep && !daRiep && <div className="pv-sotto">{fase > 0 ? <button type="button" onClick={() => setFase(fase - 1)}>‹ indietro</button> : <span />}{sporco && <button type="button" disabled={invio} onClick={() => void salva()}>Basta così: salvo quello che c’è</button>}</div>}</div>}
    </div>
  </NelPercorso.Provider>;
}

/** Nella scheda: le righe si spuntano a sinistra e si aprono a destra. Il giorno della visita si mostra tutto da qui. */
export function LaCartellina({ s, c }: { s: Impegno; c: Comuni }) {
  const { d } = c;
  const voci = s.cartellina.map((v) => ({ v, x: dettaglio(v, d) })).filter((y): y is { v: VoceCartellina; x: NonNullable<typeof y.x> } => Boolean(y.x));
  const ogg = righeOggetti(s.porta);
  const n = voci.length + ogg.length, pronte = voci.filter((y) => y.v.preso).length + ogg.filter((o) => o.preso).length;
  if (!n) return null;
  const spuntaV = (k: string) => void c.esegui(azioni.modifica('agenda', s.id, { cartellina: s.cartellina.map((v) => (chiave(v) === k ? { ...v, preso: !v.preso } : v)) }));
  const spuntaO = (i: number) => void c.esegui(azioni.modifica('agenda', s.id, { porta: scriviOggetti(ogg.map((o, j) => (j === i ? { ...o, preso: !o.preso } : o))) }));
  const apri = (v: Voce) => v.genere === 'passo' ? c.vai('storia', v.rif!) : v.genere === 'medicine' ? c.vai('cure') : v.genere === 'riepilogo' ? c.vai('riepilogo') : v.genere === 'parametro' ? c.vai('valore', chiaveValore(v.rif!, d)) : undefined;
  const spunta = (si: boolean, nome: string, fai: () => void) => <button type="button" className={`pr-sp${si ? ' si' : ''}`} role="checkbox" aria-checked={si} aria-label={`${nome}: ${si ? 'pronto' : 'da preparare'}`} disabled={!c.puoScrivere} onClick={fai}><i aria-hidden="true">{si ? '✓' : ''}</i></button>;
  return (
    <section className="im-sez pr-cart" aria-label="La cartellina">
      <h3><span>{s.tipo === 'sentire' ? 'Sottomano' : 'Da portare'} · {pronte === n ? 'tutto pronto' : `${pronte} di ${n} pronti`}</span>{c.puoScrivere && <button type="button" className="im-mod-t" onClick={() => c.nuovo(`prepararsi:${s.id}:cartellina`)}>cambia</button>}</h3>
      {voci.map(({ v, x }) => { const dentro = <><span className="pr-ico" aria-hidden="true">{x.ico}</span><span className="pr-t"><b>{x.t}</b><small>{x.s}</small></span><em>{x.doc ? 'mostra' : v.genere === 'documento' ? '' : '›'}</em></>;
        return <div key={chiave(v)} className={`pr-r${v.preso ? ' si' : ''}`}>{spunta(v.preso, x.t, () => spuntaV(chiave(v)))}
          {x.doc ? <a href={`/api/allegati/${x.doc.id}?vedi=1`} target="_blank" rel="noopener">{dentro}</a> : v.genere === 'documento' ? <span className="pr-c">{dentro}</span> : <button type="button" className="pr-c" onClick={() => apri(v)}>{dentro}</button>}</div>; })}
      {ogg.map((o, i) => <div key={`${i}${o.t}`} className={`pr-r${o.preso ? ' si' : ''}`}>{spunta(o.preso, o.t, () => spuntaO(i))}<button type="button" className="pr-c" disabled={!c.puoScrivere} onClick={() => spuntaO(i)}><span className="pr-ico" aria-hidden="true">{oggetti(s, d).find((y) => y.t === o.t)?.ico ?? '🎒'}</span><span className="pr-t"><b>{o.t}</b></span></button></div>)}
    </section>
  );
}
/* un parametro può avere più serie (braccio, posizione): si apre quella con più misure */
const chiaveValore = (analita: string, d: Dati) => serie(d.analiti, d.misure).filter((y) => y.a.id === analita).sort((a, b) => b.misure.length - a.misure.length)[0]?.chiave ?? analita;
