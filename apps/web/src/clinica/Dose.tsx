/*
 * Cambiare la dose e il programma a scalare (13/12/2026, mockup Dose1–Dose6).
 * Una riga per domanda, con il valore già scritto: toccandola si apre la scelta (come la procedura
 * guidata delle visite), così lo schermo non si riempie di pulsanti. Ogni cambio diventa uno scalino
 * con la sua data: la dose di prima resta nella storia. Solo le regole scritte dal medico, ricopiate:
 * Quadro non calcola né consiglia dosi (regola 5).
 */
import { chiedi } from './Conferma';
import { useState, type ReactNode } from 'react';
import type { Farmaco, Fase } from '@quadro/shared';
import { corto, oggiIso } from './comuni';
import { azioni } from './dati';
import { messaggio } from '../api';
import type { Dati } from './dati';
/** Basta poco: i dati e il modo di eseguire un'azione (dalla scheda o dal modulo completo). */
type Ctx = { d: Dati; esegui: (p: Promise<unknown>) => Promise<void> };
import { FoglioBasso } from './Telefono';
import { Scelte, Testo } from './Guidato';
import { comeSiPrende, faseIl, MOMENTI, nomeOra, comeIl } from './scorte';

const piu = (n: number, da = oggiIso()) => { const t = new Date(`${da}T12:00:00`); t.setDate(t.getDate() + n); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
const lungo = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'long' });
const QUANTI = ['¼', '½', '¾', '1', '1 ½', '2'];
const singolare = (u: string) => ({ compresse: 'compressa', capsule: 'capsula', bustine: 'bustina', fiale: 'fiala', gocce: 'gocce', iniezioni: 'iniezione', cerotti: 'cerotto' } as Record<string, string>)[u.trim().toLowerCase()] ?? u;
const unitaPer = (q: string, u: string) => (q === '1' || q === '¼' || q === '½' || q === '¾' ? singolare(u) : u);

/* --------------------------------------------------- righe che si aprono */
type Riga = { k: string; w: string; val: string; corpo: ReactNode };
function Righe({ righe, aperta, apri }: { righe: Riga[]; aperta: string | null; apri: (k: string | null) => void }) {
  return (
    <div className="ds-righe">
      {righe.map((r) => (
        <div key={r.k} className={`ds-riga${aperta === r.k ? ' on' : ''}`}>
          <button type="button" className="ds-r-t" aria-expanded={aperta === r.k} onClick={() => apri(aperta === r.k ? null : r.k)}>
            <span><small>{r.w}</small><b>{r.val}</b></span><i aria-hidden="true">{aperta === r.k ? '▾' : '›'}</i></button>
          {aperta === r.k && <div className="ds-r-c">{r.corpo}</div>}
        </div>))}
    </div>
  );
}

/* --------------------------------------------------- come si prende */
type Come = Pick<Farmaco, 'modo' | 'giorni' | 'giorno_mese' | 'ogni' | 'ciclo_si' | 'ciclo_no' | 'dopo_id' | 'dopo_giorni' | 'bisogno_se' | 'bisogno_max' | 'bisogno_per' | 'bisogno_ore' | 'orari'>;
const comeDi = (f0: Farmaco): Come => { const f = comeIl(f0); return { modo: f.modo, giorni: f.giorni, giorno_mese: f.giorno_mese, ogni: f.ogni, ciclo_si: f.ciclo_si, ciclo_no: f.ciclo_no, dopo_id: f.dopo_id, dopo_giorni: f.dopo_giorni ?? 1,
  bisogno_se: f.bisogno_se, bisogno_max: f.bisogno_max, bisogno_per: f.bisogno_per, bisogno_ore: f.bisogno_ore, orari: f.orari  }; };
/* 14/12/2026 (mockup Ord1–Ord3): tre gruppi, il ritmo dal più frequente al meno, «legata a un'altra» una voce sola, icone */
const FORME: { k: string; t: string; s: string; ico: string; gruppo: string }[] = [
  { k: '', t: 'Ogni giorno', s: 'mattina, pranzo, sera o un orario', ico: '☀️', gruppo: 'Con un ritmo · dal più frequente' },
  { k: 'giorni', t: 'Alcuni giorni della settimana', s: 'per esempio lunedì, mercoledì e venerdì', ico: '📆', gruppo: 'Con un ritmo · dal più frequente' },
  { k: 'sett', t: 'Ogni settimana', s: 'un giorno fisso', ico: '7️⃣', gruppo: 'Con un ritmo · dal più frequente' },
  { k: 'ogni', t: 'Ogni tot giorni', s: 'ogni 2, 3, 10 giorni…', ico: '⏳', gruppo: 'Con un ritmo · dal più frequente' },
  { k: 'ciclo', t: 'A cicli', s: 'tot giorni sì, tot giorni no', ico: '🔄', gruppo: 'Con un ritmo · dal più frequente' },
  { k: 'mese', t: 'Ogni mese', s: 'un giorno del mese', ico: '🗓️', gruppo: 'Con un ritmo · dal più frequente' },
  { k: 'dopo', t: 'Legata a un’altra medicina', s: 'lo stesso giorno, il giorno dopo…', ico: '🔗', gruppo: 'Insieme ad altro' },
  { k: 'una_volta', t: 'Una volta sola', s: 'in un giorno preciso', ico: '1️⃣', gruppo: 'Altro' },
  { k: 'bisogno', t: 'Solo al bisogno', s: 'se serve, con le regole del medico', ico: '🙋', gruppo: 'Altro' },
];
const SETT: [string, string][] = [['lun', 'lunedì'], ['mar', 'martedì'], ['mer', 'mercoledì'], ['gio', 'giovedì'], ['ven', 'venerdì'], ['sab', 'sabato'], ['dom', 'domenica']];
const SE = ['ha dolore', 'ha la febbre', 'non dorme', 'ha nausea', 'è agitato'];

function CorpoCome({ c, f, v, metti }: { c: Ctx; f: Farmaco; v: Come; metti: (x: Partial<Come>) => void }) {
  const num = (x: string) => (x.trim() === '' ? null : Math.max(1, Math.round(Number(x))));
  const [sett, setSett] = useState(v.modo === 'giorni' && v.giorni.length === 1);
  const forma = v.modo === 'giorni' && sett ? 'sett' : v.modo;
  /* una domanda per volta (mockup Ord2): scelto il ritmo, la lista si chiude sulla scelta e sotto restano solo le sue domande */
  const [lista, setLista] = useState(false);
  const scelta = FORME.find((x) => x.k === forma)!;
  const scegliForma = (k: string) => {
    setLista(false);
    setSett(k === 'sett');
    const modo = (k === 'sett' ? 'giorni' : k) as Come['modo'];
    metti({ modo, ...(k === 'sett' && v.giorni.length !== 1 ? { giorni: [] } : {}),
      ...(k === 'bisogno' ? { orari: [] } : !v.orari.length ? { orari: ['08:00'] } : {}) });
  };
  const ordina = (g: string[]) => g.sort((a, b) => SETT.findIndex((x) => x[0] === a) - SETT.findIndex((x) => x[0] === b));
  return <>
    {lista ? <Scelte nome="Come si prende" val={forma} scegli={scegliForma} opz={FORME} />
      : <div className="gd-lista"><button type="button" className="on" onClick={() => setLista(true)}>
        <span className="gd-l-ico" aria-hidden="true">{scelta.ico}</span><span className="gd-l-t"><b>{scelta.t}</b><small>cambia il ritmo</small></span><span className="tf-vai" aria-hidden="true">›</span></button></div>}
    {(forma === 'sett' || forma === 'giorni') && <>
      <p className="gd-sotto">{forma === 'sett' ? 'Che giorno' : 'Quali giorni'}</p>
      {/* sempre su una riga, a segmenti uguali (mockup Ord2) */}
      <div className="ds-sette" role={forma === 'sett' ? 'radiogroup' : 'group'} aria-label="Giorni">
        {SETT.map(([k, t]) => { const on = v.giorni.includes(k); return <button key={k} type="button" className={on ? 'on' : undefined} aria-pressed={on}
          onClick={() => metti({ giorni: forma === 'sett' ? [k] : ordina(on ? v.giorni.filter((x) => x !== k) : [...v.giorni, k]) })}>{t.slice(0, 3).replace(/^./, (x) => x.toUpperCase())}</button>; })}
      </div></>}
    {v.modo === 'dopo' && <>
      <Scelte nome="Quale medicina" val={v.dopo_id ?? ''} scegli={(k) => metti({ dopo_id: k })} opz={c.d.farmaci.filter((x) => x.id !== f.id && !x.sospeso).map((x) => ({ k: x.id, t: x.nome, s: comeSiPrende(x, c.d.farmaci), ico: '💊' }))} />
      <p className="gd-sotto">Quando, rispetto a quella</p>
      <Scelte nome="Quando rispetto all'altra" val={String(v.dopo_giorni)} scegli={(k) => metti({ dopo_giorni: Number(k) })}
        opz={[{ k: '0', t: 'Lo stesso giorno' }, { k: '1', t: 'Il giorno dopo' }, ...[2, 3, 7].map((n) => ({ k: String(n), t: `${n} giorni dopo` }))]} />
    </>}
    {v.modo === 'mese' && <Testo eti="Che giorno del mese (1–31)" tipo="number" val={v.giorno_mese ? String(v.giorno_mese) : ''} metti={(x) => metti({ giorno_mese: num(x) })} />}
    {v.modo === 'ogni' && <Testo eti="Ogni quanti giorni" tipo="number" val={v.ogni ? String(v.ogni) : ''} metti={(x) => metti({ ogni: num(x) })} />}
    {v.modo === 'ciclo' && <div className="gd-due"><Testo eti="Giorni sì" tipo="number" val={v.ciclo_si ? String(v.ciclo_si) : ''} metti={(x) => metti({ ciclo_si: num(x) })} /><Testo eti="Giorni no" tipo="number" val={v.ciclo_no ? String(v.ciclo_no) : ''} metti={(x) => metti({ ciclo_no: num(x) })} /></div>}
    {v.modo === 'bisogno' && <>
      <p className="gd-sotto">Se… (con le parole del medico)</p>
      <Scelte nome="Se" val={SE.includes(v.bisogno_se) ? v.bisogno_se : ''} scegli={(k) => metti({ bisogno_se: v.bisogno_se === k ? '' : k })} opz={SE.map((k) => ({ k, t: k }))} />
      <Testo eti="Altro…" val={SE.includes(v.bisogno_se) ? '' : v.bisogno_se} metti={(x) => metti({ bisogno_se: x })} ph="per esempio: dolore alle articolazioni, la sera" />
      <p className="gd-sotto">Al massimo</p>
      <Scelte nome="Al massimo" val={v.bisogno_max ? `${v.bisogno_max}${v.bisogno_per}` : ''} scegli={(k) => { const m = /^(\d+)(giorno|settimana)$/.exec(k); metti(m ? { bisogno_max: Number(m[1]), bisogno_per: m[2] as 'giorno' | 'settimana' } : { bisogno_max: null, bisogno_per: '' }); }}
        opz={[['1giorno', '1 al giorno'], ['2giorno', '2 al giorno'], ['3giorno', '3 al giorno'], ['2settimana', '2 a settimana'], ['', 'non è scritto']].map(([k, t]) => ({ k: k!, t: t! }))} />
      <p className="gd-sotto">A distanza di almeno</p>
      <Scelte nome="Distanza" val={v.bisogno_ore ? String(v.bisogno_ore) : ''} scegli={(k) => metti({ bisogno_ore: k ? Number(k) : null })} opz={[['4', '4 ore'], ['6', '6 ore'], ['8', '8 ore'], ['12', '12 ore'], ['', 'non è scritto']].map(([k, t]) => ({ k: k!, t: t! }))} />
    </>}
  </>;
}

function CorpoOrari({ v, metti }: { v: Come; metti: (x: Partial<Come>) => void }) {
  const [nuovo, setNuovo] = useState('');
  const [preciso, setPreciso] = useState(false);
  const tog = (o: string) => metti({ orari: (v.orari.includes(o) ? v.orari.filter((x) => x !== o) : [...v.orari, o]).sort() });
  const altri = v.orari.filter((o) => !MOMENTI.some((m) => m[2] === o));
  return <>
    {/* i momenti della giornata con l'orario preimpostato (mockup Ord2) */}
    <div className="ds-momenti" role="group" aria-label="Quando nella giornata">
      {MOMENTI.map(([ico, t, o]) => { const on = v.orari.includes(o); return <button key={o} type="button" className={on ? 'on' : undefined} aria-pressed={on} onClick={() => tog(o)}>
        <span aria-hidden="true">{ico}</span><span><b>{t}</b><small>{o}</small></span></button>; })}
    </div>
    {altri.length > 0 && <div className="ds-orari">{altri.map((o) => <button key={o} type="button" onClick={() => tog(o)} aria-label={`togli ${o}`}>⏰ {o} <i aria-hidden="true">✕</i></button>)}</div>}
    {preciso || altri.length ? <div className="ds-agg"><input type="time" value={nuovo} onChange={(e) => setNuovo(e.target.value)} aria-label="Un orario" />
      <button type="button" disabled={!nuovo || v.orari.includes(nuovo)} onClick={() => { metti({ orari: [...v.orari, nuovo].sort() }); setNuovo(''); }}>＋ aggiungi</button></div>
      : <button type="button" className="tf-link" onClick={() => setPreciso(true)}>⏰ un orario preciso…</button>}
    <p className="gd-sotto">Ogni orario diventa una dose da segnare in Oggi.</p>
  </>;
}

/* --------------------------------------------------- cambia la dose */
export function FoglioDose({ f, c, chiudi, scalare, correggi }: { f: Farmaco; c: Ctx; chiudi: () => void; scalare?: () => void;
  /** correggere: era scritto male. Niente «da quando», niente traccia nella storia */
  correggi?: boolean }) {
  const oggi = oggiIso();
  const ora = faseIl(f, oggi);
  const [aperta, setAperta] = useState<string | null>(correggi ? null : 'dal');
  const [dal, setDal] = useState(piu(1));
  const [altroGiorno, setAltroGiorno] = useState(false);
  const [quanto, setQuanto] = useState('');
  const [unita, setUnita] = useState(singolare(f.unita || 'compresse'));
  const [scritta, setScritta] = useState('');
  const [come, setCome] = useState<Come>(comeDi(f));
  const [nota, setNota] = useState('');
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);
  const metti = (x: Partial<Come>) => setCome((v) => ({ ...v, ...x }));
  const dose = scritta.trim() || (quanto ? `${quanto} ${unitaPer(quanto, unita)}` : '');
  const finta = { ...f, ...come, fasi: [] } as Farmaco;
  const comeTesto = comeSiPrende(finta, c.d.farmaci);
  const cambiaCome = JSON.stringify(come) !== JSON.stringify(comeDi(f));
  async function salva() {
    if (!dose && !cambiaCome) { setErrore('Scegli la nuova dose, o come si prende.'); setAperta('quanto'); return; }
    if (come.modo === 'giorni' && !come.giorni.length) { setErrore('Scegli i giorni.'); setAperta('come'); return; }
    if (come.modo === 'dopo' && !come.dopo_id) { setErrore('Scegli a quale medicina è legata.'); setAperta('come'); return; }
    if (cambiaCome && come.modo !== 'bisogno' && come.modo !== '' && !come.orari.length) { setErrore('Manca almeno un orario.'); setAperta('ore'); return; }
    if (correggi) {
      setInvio(true); setErrore(undefined);
      try {
        await c.esegui((async () => {
          const nuovaFreq = cambiaCome ? comeTesto : undefined;
          /* si corregge il passo di oggi se c'è, altrimenti la medicina stessa */
          /* 0032: il ritmo si corregge dove sta, nel cambio in vigore oggi; senza cambi, sulla medicina */
          if (ora) { const m = { ...(dose ? { dose } : {}), ...(nuovaFreq ? { freq: nuovaFreq, come } : {}) }; if (Object.keys(m).length) await azioni.modifica('fasi', ora.id, m); }
          const mf = { ...(cambiaCome && !ora ? come : {}), ...(!ora && dose ? { dose } : {}), ...(!ora && nuovaFreq ? { freq: nuovaFreq } : {}) };
          if (Object.keys(mf).length) await azioni.modifica('farmaci', f.id, mf);
        })());
        chiudi();
      } catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
      return;
    }
    if (f.fasi.some((x) => x.dal === dal)) { setErrore(`C’è già un cambio il ${corto(dal)}: scegli un altro giorno, o correggi quello dalla storia.`); setAperta('dal'); return; }
    setInvio(true); setErrore(undefined);
    try {
      /* 0032: il ritmo nuovo vale dal giorno del cambio, non da subito (prima si scriveva sulla medicina) */
      if (cambiaCome && come.modo === 'una_volta') await azioni.modifica('farmaci', f.id, { dal, fine: dal });
      await c.esegui(azioni.nuovaFase(f.id, { dal, dose: dose || ora?.dose || f.dose, freq: cambiaCome ? comeTesto : ora?.freq || f.freq || comeTesto, nota: nota.trim(), ...(cambiaCome ? { come } : {}) }));
      chiudi();
    } catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
  }
  const righe: Riga[] = [
    ...(correggi ? [] : [{ k: 'dal', w: 'Da quando', val: dal === oggi ? 'Da oggi' : dal === piu(1) ? 'Da domani' : `Da ${lungo(dal)}`, corpo: <>
      <Scelte nome="Da quando" val={altroGiorno ? 'altro' : dal === oggi ? 'oggi' : dal === piu(1) ? 'domani' : 'altro'} scegli={(k) => { setAltroGiorno(k === 'altro'); if (k === 'oggi') setDal(oggi); if (k === 'domani') setDal(piu(1)); }}
        opz={[{ k: 'oggi', t: 'Da oggi' }, { k: 'domani', t: 'Da domani' }, { k: 'altro', t: 'Da un altro giorno', s: 'anche nel passato, se il cambio c’è già stato' }]} />
      {altroGiorno && <Testo eti="Dal giorno" tipo="date" val={dal} metti={(x) => x && setDal(x)} />}</> }]),
    { k: 'quanto', w: 'Quanto', val: dose || `come adesso: ${ora?.dose || f.dose || '—'}`, corpo: <>
      <div className="ds-quanti">{QUANTI.map((q) => <button key={q} type="button" className={quanto === q && !scritta ? 'on' : undefined} onClick={() => { setQuanto(q); setScritta(''); }}>{q}</button>)}</div>
      <Testo eti="Unità" val={unita} metti={setUnita} ph="compressa, gocce, mg…" />
      <Testo eti="Oppure come è scritto sulla ricetta" val={scritta} metti={setScritta} ph="per esempio 25 mg, 10 gocce" /></> },
    { k: 'come', w: 'Quando', val: comeTesto, corpo: <CorpoCome c={c} f={f} v={come} metti={metti} /> },
    ...(come.modo !== 'bisogno' ? [{ k: 'ore', w: 'Quando nella giornata', val: come.orari.length ? come.orari.map(nomeOra).join(' · ') : 'nessun orario', corpo: <CorpoOrari v={come} metti={metti} /> }] : []),
    ...(correggi ? [] : [{ k: 'chi', w: 'Chi l’ha deciso, e perché', val: nota.trim() || 'se vuoi', corpo: <Testo lungo eti="Con parole tue" val={nota} metti={setNota} ph="per esempio: la dottoressa Bassi, «si scala piano»" /> }]),
  ];
  return (
    <FoglioBasso titolo={correggi ? 'Correggi come si prende' : 'Cambia la dose'} chiudi={chiudi}>
      <div className="ds-corpo">
        <p className="ds-ora">Adesso: <b>{[ora?.dose || f.dose, comeSiPrende(f, c.d.farmaci)].filter(Boolean).join(' · ')}</b></p>
        <Righe righe={righe} aperta={aperta} apri={setAperta} />
        {correggi && <p className="gd-sotto">Per quando era scritto male: si corregge e basta, senza lasciare traccia nella storia. Se invece è cambiata da un giorno in poi, usa «Cambia la dose».</p>}
        {scalare && !correggi && <button type="button" className="ds-scalare" onClick={() => { chiudi(); scalare(); }}>
          <span aria-hidden="true">📉</span><span><b>È un programma a scalare?</b><small>scrivi tutti i passi in una volta: 1, poi ½, poi ¼, poi basta</small></span><i aria-hidden="true">›</i></button>}
        {errore && <p className="im-err" role="alert">{errore}</p>}
        <button type="button" className="ds-salva" disabled={invio} onClick={() => void salva()}>{invio ? 'Salvo…' : correggi ? 'Salva la correzione' : `Salva${dose ? `: ${dal === oggi ? 'da oggi' : `dal ${corto(dal)}`}, ${dose}` : ''}`}</button>
        {!correggi && <p className="gd-sotto">La dose di prima resta nella storia; il cambio si può correggere o togliere da lì.</p>}
      </div>
    </FoglioBasso>
  );
}

/* --------------------------------------------------- programma a scalare */
type Passo = { quanto: string; giorni: string };
export function FoglioScalare({ f, c, chiudi }: { f: Farmaco; c: Ctx; chiudi: () => void }) {
  const oggi = oggiIso();
  const unita = singolare(f.unita || 'compresse');
  const [dal, setDal] = useState(piu(1));
  const [passi, setPassi] = useState<Passo[]>([{ quanto: '1', giorni: '7' }, { quanto: '½', giorni: '7' }, { quanto: '¼', giorni: '7' }]);
  const [basta, setBasta] = useState(true);
  const [aperto, setAperto] = useState<number | null>(null);
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);
  const comeTesto = faseIl(f, oggi)?.freq || f.freq || comeSiPrende(f, c.d.farmaci);
  /* le date si calcolano: ogni passo comincia quando finisce il precedente */
  const date = passi.reduce<string[]>((acc, p, i) => [...acc, i === 0 ? dal : piu(Number(passi[i - 1]!.giorni) || 0, acc[i - 1])], []);
  const fine = passi.length ? piu(Number(passi.at(-1)!.giorni) || 0, date.at(-1)) : dal;
  const testoDi = (p: Passo) => (/^[¼½¾\d ]+$/.test(p.quanto) ? `${p.quanto} ${unitaPer(p.quanto, unita)}` : p.quanto);
  const cambia = (i: number, x: Partial<Passo>) => setPassi((l) => l.map((p, j) => (j === i ? { ...p, ...x } : p)));
  async function salva() {
    if (passi.some((p) => !p.quanto.trim() || !(Number(p.giorni) >= 1))) { setErrore('Ogni passo vuole quanto e per quanti giorni.'); return; }
    const occupati = date.filter((g) => f.fasi.some((x) => x.dal === g));
    if (occupati.length) { setErrore(`C’è già un cambio il ${occupati.map(corto).join(', ')}: scegli un altro giorno di inizio.`); return; }
    setInvio(true); setErrore(undefined);
    try {
      await c.esegui(azioni.programma(f.id, { passi: passi.map((p, i) => ({ dal: date[i]!, dose: testoDi(p), freq: comeTesto, nota: `per ${p.giorni} giorni` })), fine: basta ? fine : '' }));
      chiudi();
    } catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
  }
  const altezza = (q: string) => ({ '¼': 0.25, '½': 0.5, '¾': 0.75, '1': 1, '1 ½': 1.5, '2': 2 } as Record<string, number>)[q] ?? 1;
  const max = Math.max(...passi.map((p) => altezza(p.quanto)), 1);
  return (
    <FoglioBasso titolo="Programma a scalare" chiudi={chiudi}>
      <div className="ds-corpo">
        <Righe aperta={aperto === -1 ? 'dal' : null} apri={(k) => setAperto(k ? -1 : null)} righe={[{ k: 'dal', w: 'Si comincia', val: dal === oggi ? 'oggi' : lungo(dal), corpo: <Testo eti="Il primo giorno" tipo="date" val={dal} metti={(x) => x && setDal(x)} /> }]} />
        <p className="gd-sotto" style={{ marginTop: 12 }}>I passi, uno dopo l’altro</p>
        <div className="ds-passi">
          {passi.map((p, i) => (
            <div key={i} className={`ds-passo${aperto === i ? ' on' : ''}`}>
              <button type="button" className="ds-p-t" onClick={() => setAperto(aperto === i ? null : i)}>
                <span className="ds-q">{p.quanto || '?'}</span>
                <span><b>{testoDi(p)} · per {p.giorni || '?'} giorni</b><small>{lungo(date[i]!)} – {lungo(piu((Number(p.giorni) || 1) - 1, date[i]))}</small></span><i aria-hidden="true">✎</i></button>
              {aperto === i && <div className="ds-r-c">
                <div className="ds-quanti">{QUANTI.map((q) => <button key={q} type="button" className={p.quanto === q ? 'on' : undefined} onClick={() => cambia(i, { quanto: q })}>{q}</button>)}</div>
                <Testo eti="Oppure come è scritto" val={QUANTI.includes(p.quanto) ? '' : p.quanto} metti={(x) => cambia(i, { quanto: x || '1' })} ph="per esempio 12,5 mg" />
                <Testo eti="Per quanti giorni" tipo="number" val={p.giorni} metti={(x) => cambia(i, { giorni: x })} />
                {passi.length > 1 && <button type="button" className="tf-link" onClick={() => { setPassi((l) => l.filter((_, j) => j !== i)); setAperto(null); }}>Togli questo passo</button>}
              </div>}
            </div>))}
          <button type="button" className="ds-passo agg" onClick={() => { setPassi((l) => [...l, { quanto: '¼', giorni: '7' }]); setAperto(passi.length); }}>＋ un altro passo</button>
          <button type="button" className={`ds-passo basta${basta ? ' on' : ''}`} role="switch" aria-checked={basta} onClick={() => setBasta(!basta)}>
            <span className="ds-q">{basta ? '✕' : '…'}</span><span><b>{basta ? 'Poi basta' : 'Poi si continua con l’ultimo passo'}</b><small>{basta ? `da ${lungo(fine)}: finisce` : 'tocca se invece finisce'}</small></span></button>
        </div>
        <div className="ds-grafico" aria-hidden="true">
          {passi.map((p, i) => <span key={i} style={{ flex: Number(p.giorni) || 1, height: `${12 + (altezza(p.quanto) / max) * 40}px` }}>{p.quanto}</span>)}
          {basta && <em style={{ flex: 3 }} />}
        </div>
        <div className="ds-assi" aria-hidden="true"><span>{corto(dal)}</span>{basta && <span>{corto(fine)} · fine</span>}</div>
        {errore && <p className="im-err" role="alert">{errore}</p>}
        <button type="button" className="ds-salva" disabled={invio} onClick={() => void salva()}>{invio ? 'Salvo…' : `Salva i ${passi.length + (basta ? 1 : 0)} passi`}</button>
        <p className="gd-sotto">Ogni passo diventa un cambio di dose con la sua data; in Oggi la dose da segnare segue il passo del giorno. Quadro ricopia il programma del medico: non lo calcola.</p>
      </div>
    </FoglioBasso>
  );
}

/* --------------------------------------------------- storia della dose */
export function StoriaDose({ f, fasi, c }: { f: Farmaco; fasi: Fase[]; c?: Ctx }) {
  const oggi = oggiIso();
  const ora = faseIl(f, oggi);
  const voci = [...(f.dose.trim() || !fasi.length ? [{ id: 'inizio', dal: f.dal, dose: f.dose, freq: f.freq, sospesa: false, causa: '', nota: '' }] : []), ...fasi]
    .map((x) => ({ ...x, stato: x.id === 'inizio' ? (ora ? 'prima' : 'adesso') : x.dal > oggi ? 'poi' : x.id === ora?.id ? 'adesso' : 'prima' }));
  return (
    <div className="ds-storia">
      {f.fine && <div className={`ds-s ${f.fine > oggi ? 'poi' : 'prima'} fine`}><i aria-hidden="true" /><span className="ds-s-d">{corto(f.fine)}</span><span className="ds-s-t"><b>basta</b><small>fine programmata</small></span></div>}
      {[...voci].reverse().map((x) => {
        /* 14/12/2026 (Francesco): un cambio si può togliere, con una conferma che dice da dove viene (anche se l'ha deciso una visita) */
        const fase = fasi.find((y) => y.id === x.id);
        const togli = c && fase ? () => {
          const vis = fase.origine_id ? c.d.eventi.find((e) => e.id === fase.origine_id) : undefined;
          const prima = voci.filter((y) => y.id !== x.id && (y.dal ?? '') <= (x.dal ?? '')).at(-1);
          void chiedi(`Togliere il cambio del ${corto(fase.dal)}?`, [vis ? `Era stato deciso nella visita «${vis.tit}» del ${corto(vis.data)}: la visita resta, si toglie solo questo cambio.` : 'Si toglie solo questo cambio.',
            prima ? `Dal ${corto(fase.dal)} vale di nuovo: ${prima.dose || '—'}${prima.freq ? `, ${prima.freq}` : ''}.` : ''].filter(Boolean).join('\n\n'), { si: 'Togli il cambio', rosso: true })
            .then((ok) => { if (ok) void c.esegui(azioni.eliminaFase(fase.id)); });
        } : undefined;
        return (
        <div key={x.id} className={`ds-s ${x.stato}`}>
          <i aria-hidden="true" />
          <span className="ds-s-d">{x.dal ? corto(x.dal) : '—'}</span>
          <span className="ds-s-t"><b>{x.sospesa ? `⏸ pausa${x.causa ? ` (${x.causa})` : ''}` : x.dose || '—'}</b>{(x.freq || x.nota) && <small>{[x.freq, x.nota].filter(Boolean).join(' · ')}</small>}</span>
          {x.stato === 'adesso' && <em>adesso</em>}
          {togli && <button type="button" className="ds-s-togli" onClick={togli} aria-label={`Togli il cambio del ${corto(x.dal ?? '')}`}>✕</button>}
        </div>); })}
    </div>
  );
}
