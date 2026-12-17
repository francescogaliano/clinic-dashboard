/*
 * Il percorso di una medicina (14/12/2026, mockup Med0–Med11, Ds1–Ds3): le stesse domande, nello stesso ordine,
 * quando la si inserisce e quando la si cambia. Una domanda per schermata, con in cima la barra dei passi e la
 * frase intera di quello che si sta scrivendo. Prima l'unità (in cosa si conta), poi il ritmo, poi momenti e
 * quantità insieme. Quando si cambia, quello che si sa già è già scritto e non si richiede.
 * Regola 5: si ricopia quello che ha detto il medico; nessun calcolo né consiglio di dose.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { z } from 'zod';
import type { Farmaco, Fase, NuovaFase, NuovoFarmaco } from '@quadro/shared';
import { chiama, messaggio, post } from '../api';
import { chiedi } from './Conferma';
import { corto, oggiIso, cortoEv, delEv } from './comuni';
import { azioni, type Dati } from './dati';
import { usePasso } from './ritorno';
import { CorpoCome, type Come, type Ctx } from './Dose';
import { Scelte, Testo } from './Guidato';
import { comeIl, comeSiPrende, doseInParole, faseIl, icoCura, MOMENTI, numero, paroleCura, quanto, siConta, UNITA, unitaDalNome, unitaNota } from './scorte';

const piu = (n: number, da = oggiIso()) => { const t = new Date(`${da}T12:00:00`); t.setDate(t.getDate() + n); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
const lungo = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const fra = (a: string, b: string) => Math.round((+new Date(`${b}T12:00:00`) - +new Date(`${a}T12:00:00`)) / 86_400_000);

/** Tutto quello che il percorso scrive. */
type Bozza = Come & {
  nome: string; unita: string; quantita: Record<string, number>; doseBisogno: number;
  /** la dose com'era scritta: resta se le quantità per orario non si conoscono */
  doseScritta: string;
  dal: string; fine: string; perche: string; origine_id: string | null; scorta: number | null; nota: string;
};
type Modo = { k: 'nuova'; origine?: string | null; dal?: string } | { k: 'cambia'; f: Farmaco } | { k: 'correggi'; f: Farmaco; fase: Fase | null };

/** «5 mg, 1 compressa» → 1; «20 gocce» → 20; «25.000 UI, 1 flacone» → null (nessuna unità nota): mai un numero indovinato. */
function leggiDose(t: string): number | null {
  for (const m of t.matchAll(/(\d+(?:,\d+)?|½|¼|¾)\s*([½¼¾])?\s+([a-zàèéìòù]+)/gi)) {
    if (!unitaNota(m[3]!)) continue;
    const fr = { '½': 0.5, '¼': 0.25, '¾': 0.75 } as Record<string, number>;
    const base = fr[m[1]!] ?? Number(m[1]!.replace(',', '.'));
    return base + (m[2] ? fr[m[2]] ?? 0 : 0);
  }
  return null;
}
const comeDa = (g: Farmaco): Come => ({ modo: g.modo, giorni: g.giorni, giorno_mese: g.giorno_mese, ogni: g.ogni, ciclo_si: g.ciclo_si, ciclo_no: g.ciclo_no, dopo_id: g.dopo_id,
  dopo_giorni: g.dopo_giorni ?? 1, bisogno_se: g.bisogno_se, bisogno_max: g.bisogno_max, bisogno_per: g.bisogno_per, bisogno_ore: g.bisogno_ore, orari: g.orari });
const VUOTO: Come = { modo: '', giorni: [], giorno_mese: null, ogni: null, ciclo_si: null, ciclo_no: null, dopo_id: null, dopo_giorni: 1, bisogno_se: '', bisogno_max: null, bisogno_per: '', bisogno_ore: null, orari: ['08:00'] };
/** Lo stato da cui si parte per cambiare: l'ultimo cambio (anche programmato) o la medicina. */
function statoDi(f: Farmaco, fase: Fase | null | undefined): Bozza {
  const iso = fase?.dal ?? oggiIso();
  const g = comeIl(f, iso);
  /* nel cambio l'unità è già scelta: quella scritta, o quella che si capisce dalla dose, dal nome o da com'era scritta */
  const dose0 = fase?.dose || faseIl(f, iso)?.dose || f.dose;
  const dallaDose = [...dose0.matchAll(/[a-zàèéìòù]+/gi)].map((m) => unitaNota(m[0])?.k).find(Boolean);
  const unita = unitaNota(f.unita)?.k ?? unitaDalNome(f.unita) ?? dallaDose ?? unitaDalNome(`${f.nome} ${dose0}`) ?? f.unita;
  /* una medicina scritta prima dello 0034: «1 compressa» diventa 1 per ogni orario, se il numero si legge */
  const dose = fase?.dose || faseIl(f, iso)?.dose || f.dose;
  const letto = leggiDose(dose);
  const q = Object.keys(g.quantita ?? {}).length ? g.quantita : letto ? Object.fromEntries(g.orari.map((o) => [o, letto])) : {};
  return { ...comeDa(g), nome: f.nome, unita, quantita: { ...q }, doseBisogno: letto ?? 1, doseScritta: dose,
    dal: fase?.dal ?? f.dal, fine: f.fine, perche: f.perche, origine_id: fase?.origine_id ?? f.origine_id, scorta: f.scorta_quantita, nota: fase?.nota ?? '' };
}

/** La frase intera: «ogni giorno: 20 gocce la mattina, 30 la sera». */
function frase(b: Bozza, d: Dati): string {
  const finta = { ...b, id: '_', fasi: [], sospeso: null, sett: '', freq: '' } as unknown as Farmaco;
  if (b.modo === 'bisogno') return `${comeSiPrende(finta, d.farmaci)}${b.unita ? `: ${quanto(b.doseBisogno, b.unita)} ogni volta` : ''}`;
  const ritmo = comeSiPrende({ ...finta, orari: [] }, d.farmaci).replace(/, $/, '');
  const dosi = doseInParole(b.orari, b.quantita, b.unita) || (b.doseScritta && b.orari.length ? `${b.doseScritta}, ${b.orari.join(' e ')}` : '');
  return [ritmo === 'come si prende non è scritto' ? 'ogni giorno' : ritmo, dosi || (b.orari.length ? b.orari.join(', ') : '')].filter(Boolean).join(': ');
}
const testoDose = (b: Bozza) => {
  if (b.modo === 'bisogno') return b.unita ? quanto(b.doseBisogno, b.unita) : '';
  const v = b.orari.map((o) => b.quantita[o]).filter((x): x is number => typeof x === 'number');
  if (!v.length) return b.doseScritta;
  return v.every((x) => x === v[0]) ? quanto(v[0]!, b.unita) : doseInParole(b.orari, b.quantita, b.unita);
};

/* ---------------------------------------------------------------- pezzi */
function Barra({ nomi, n, vai }: { nomi: string[]; n: number; vai: (i: number) => void }) {
  return (
    <ol className="pm-barra" aria-label="Passi">
      {nomi.map((t, i) => <li key={t} className={i < n ? 'fatto' : i === n ? 'qui' : undefined}>
        <button type="button" disabled={i > n} onClick={() => vai(i)} aria-current={i === n ? 'step' : undefined}><i aria-hidden="true" /><small>{t}</small></button></li>)}
    </ol>
  );
}
function Meno({ v, passo, metti, eti }: { v: number; passo: number; metti: (x: number) => void; eti: string }) {
  const [scrivo, setScrivo] = useState(false);
  return (
    <span className="pm-passo" role="group" aria-label={eti}>
      <button type="button" aria-label="meno" disabled={v <= passo} onClick={() => metti(Math.max(passo, Math.round((v - passo) * 100) / 100))}>−</button>
      {scrivo ? <input autoFocus inputMode="decimal" defaultValue={String(v).replace('.', ',')} aria-label={eti}
        onBlur={(e) => { const x = Number(e.target.value.replace(',', '.')); if (x > 0) metti(x); setScrivo(false); }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        : <b onClick={() => setScrivo(true)} title="tocca per scrivere">{numero(v)}</b>}
      <button type="button" aria-label="più" onClick={() => metti(Math.round((v + passo) * 100) / 100)}>+</button>
    </span>
  );
}

function CorpoQuando({ b, metti }: { b: Bozza; metti: (x: Partial<Bozza>) => void }) {
  const u = unitaNota(b.unita);
  const passo = u?.passo ?? 1;
  const [preciso, setPreciso] = useState('');
  const nota = b.orari.map((o) => b.quantita[o]).find((x) => typeof x === 'number');
  const base = nota ?? (passo < 1 ? 1 : passo);
  const tog = (o: string) => {
    const on = b.orari.includes(o);
    const orari = (on ? b.orari.filter((x) => x !== o) : [...b.orari, o]).sort();
    const q = { ...b.quantita };
    if (on) delete q[o]; else if (nota !== undefined) q[o] = base;
    metti({ orari, quantita: q });
  };
  const altri = b.orari.filter((o) => !MOMENTI.some((m) => m[2] === o));
  const nomeDi = (o: string) => MOMENTI.find((m) => m[2] === o);
  return <>
    <p className="pm-eti">Quando nella giornata</p>
    <div className="ds-momenti" role="group" aria-label="Quando nella giornata">
      {MOMENTI.map(([ico, t, o]) => { const on = b.orari.includes(o); return <button key={o} type="button" className={on ? 'on' : undefined} aria-pressed={on} onClick={() => tog(o)}>
        <span aria-hidden="true">{ico}</span><span><b>{t}</b><small>{o}</small></span></button>; })}
    </div>
    {altri.length > 0 && <div className="ds-orari">{altri.map((o) => <button key={o} type="button" onClick={() => tog(o)} aria-label={`togli ${o}`}>⏰ {o} <i aria-hidden="true">✕</i></button>)}</div>}
    <div className="ds-agg"><input type="time" value={preciso} onChange={(e) => setPreciso(e.target.value)} aria-label="Un orario preciso" />
      <button type="button" disabled={!preciso || b.orari.includes(preciso)} onClick={() => { tog(preciso); setPreciso(''); }}>＋ un orario preciso</button></div>
    {b.orari.length > 0 && <>
      <p className="pm-eti">Quanto ogni volta · {u?.k ?? (b.unita || 'dose')}</p>
      <div className="pm-righe">
        {b.orari.map((o) => { const m = nomeDi(o); const q = b.quantita[o]; return (
          <div key={o} className="pm-q"><span aria-hidden="true">{m?.[0] ?? '⏰'}</span>
            <span className="pm-q-t"><b>{m?.[1] ?? `Alle ${o}`}</b><small>{o}{q !== undefined && q !== base ? ' · diversa' : ''}</small></span>
            {q === undefined ? <button type="button" className="tf-link" onClick={() => metti({ quantita: { ...b.quantita, [o]: base } })}>＋ scrivi quanto</button>
              : <Meno v={q} passo={passo} eti={`Quanto ${m?.[1] ?? o}`} metti={(x) => metti({ quantita: { ...b.quantita, [o]: x } })} />}</div>); })}
      </div>
      <p className="gd-sotto">{nota === undefined && b.doseScritta ? `Finora era scritto «${b.doseScritta}»: resta così se non scrivi quanto per ogni momento.` : 'Si parte con la stessa quantità per ogni momento; se una è diversa, cambiala con − e +, o tocca il numero e scrivilo.'}</p>
    </>}
  </>;
}

function Riassunto({ righe }: { righe: [string, string, string, () => void][] }) {
  return <div className="pm-righe">{righe.map(([ico, k, v, vai]) => (
    <button key={k} type="button" className="pm-r" onClick={vai}><span aria-hidden="true">{ico}</span><span className="pm-q-t"><small>{k}</small><b>{v || '—'}</b></span><em>cambia</em></button>))}</div>;
}

/* ---------------------------------------------------------------- il percorso */
type Passo = { k: string; nome: string; titolo: string; corpo: ReactNode; ok?: string | null };

/** Dentro il racconto di una visita (16/12/2026): non si salva qui, si restituisce ciò che si salverà con la visita. */
export type MedicinaRaccolta =
  | { k: 'nuova'; corpo: z.input<typeof NuovoFarmaco>; frase: string; incompleta: boolean; bozza: unknown }
  | { k: 'cambia'; unita?: string; fase: { dal: string; dose: string; freq: string; nota: string; come: NonNullable<z.input<typeof NuovaFase>['come']> }; frase: string };

export function PercorsoMedicina({ modo, c, personaId, chiudi, fatto, sospendi, raccogli, bozza, giornoVisita, passoRif }: {
  modo: Modo; c: Ctx; personaId?: string; chiudi: () => void; fatto: (id?: string) => void | Promise<void>; sospendi?: () => void;
  raccogli?: (x: MedicinaRaccolta) => void; bozza?: unknown; giornoVisita?: string;
  /** dentro il racconto di una visita: il «indietro» lo riceve il racconto e prova prima qui */
  passoRif?: { current: (() => boolean) | null };
}) {
  const d = c.d;
  const f = modo.k === 'nuova' ? null : modo.f;
  const oggi = oggiIso();
  /* il cambio già programmato (Ds3): «Cambia» parte da lì */
  const programmato = f && modo.k === 'cambia' ? f.fasi.filter((x) => x.dal > oggi).sort((a, b) => (a.dal < b.dal ? -1 : 1)).at(-1) ?? null : null;
  const [m, setM] = useState<Modo>(modo);
  const [base, setBase] = useState<Fase | null>(modo.k === 'correggi' ? modo.fase : null);
  const iniziale = useMemo<Bozza>(() => bozza ? bozza as Bozza : f ? statoDi(f, modo.k === 'correggi' ? modo.fase : null)
    : { ...VUOTO, nome: '', unita: '', quantita: { '08:00': 1 }, doseBisogno: 1, doseScritta: '', dal: modo.k === 'nuova' && modo.dal ? modo.dal : oggi, fine: '', perche: '',
      origine_id: modo.k === 'nuova' ? modo.origine ?? null : null, scorta: null, nota: '' }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [b, setB] = useState<Bozza>(iniziale);
  const metti = (x: Partial<Bozza>) => setB((v) => ({ ...v, ...x }));
  /* cosa è cambiato: decide quali passi servono */
  const [cosa, setCosa] = useState<'' | 'dose' | 'ritmo'>('');
  const [n, setN] = useState(0);
  const [errore, setErrore] = useState('');
  const [invio, setInvio] = useState(false);
  const [fineTipo, setFineTipo] = useState<'' | 'giorni' | 'data'>(iniziale.fine ? 'data' : '');
  const [inizioTipo, setInizioTipo] = useState<'oggi' | 'altro' | 'prima' | 'domani' | 'visita'>(bozza ? 'altro' : modo.k === 'cambia' ? 'domani' : giornoVisita && giornoVisita < oggi ? 'visita' : 'oggi');
  /* raccontando una visita passata, il cambio vale dal giorno della visita finché non si dice altro */
  const daVisita = raccogli && giornoVisita && giornoVisita < oggi && !programmato ? giornoVisita : null;
  const [piuBisogno, setPiuBisogno] = useState(Boolean(iniziale.bisogno_se) && iniziale.modo !== 'bisogno');
  const unitaProposta = unitaDalNome(b.nome);
  /* una compressa si prende, una pomata si mette, una medicazione si fa: cambiano le parole, non i passi */
  const w = paroleCura({ nome: b.nome || f?.nome || '', unita: b.unita }), conta = siConta({ nome: b.nome, unita: b.unita });
  const proposta = f ? iniziale.unita : unitaProposta;
  const minDal = programmato && base === programmato ? piu(1, programmato.dal) : modo.k === 'cambia' && !raccogli ? oggi : '';

  const okCome = () => b.modo === 'giorni' && !b.giorni.length ? 'Scegli i giorni.' : b.modo === 'dopo' && !b.dopo_id ? 'Scegli a quale medicina è legata.'
    : b.modo === 'mese' && !b.giorno_mese ? 'Scegli il giorno del mese.' : b.modo === 'ogni' && !b.ogni ? 'Scrivi ogni quanti giorni.' : b.modo === 'ciclo' && (!b.ciclo_si || !b.ciclo_no) ? 'Scrivi i giorni del ciclo.' : null;
  const okQuando = () => b.modo !== 'bisogno' && !b.orari.length ? 'Scegli almeno un momento della giornata.' : null;

  const P: Record<string, Passo> = {
    cosa: { k: 'cosa', nome: 'Cosa', titolo: 'Una nuova cura', ok: b.nome.trim() ? null : 'Scrivi il nome.', corpo: <>
      <Testo eti="Come si chiama, com’è scritto sulla scatola" val={b.nome} metti={(x) => metti({ nome: x })} ph="per esempio: Novalgina gocce, garza e Betadine" />
      <p className="gd-sotto">Se scrivi anche com’è fatta (gocce, compresse, pomata, garza…), al passo dopo l’unità è già proposta.</p></> },
    unita: { k: 'unita', nome: 'Unità', titolo: 'In cosa si conta?', ok: b.unita ? null : 'Scegli in cosa si conta.', corpo: <>
      <Scelte nome="In cosa si conta" val={b.unita} scegli={(k) => metti({ unita: k })}
        opz={[...UNITA.filter((u) => u.k === proposta).map((u) => ({ ...u, s: f && unitaNota(f.unita) ? 'quella di adesso' : f ? 'da com’è scritta la medicina' : 'proposta dal nome', gruppo: f && unitaNota(f.unita) ? 'Adesso' : 'Proposta' })), ...UNITA.filter((u) => u.k !== proposta)]} />
      {f && unitaNota(f.unita) && b.unita !== f.unita
        ? <p className="gd-sotto" style={{ color: 'var(--male)' }}>Cambi l’unità di tutta la medicina (prima: {unitaNota(f.unita)!.k}). Le dosi già segnate restano con i numeri di prima: controlla le scorte dopo.</p>
        : <p className="gd-sotto">{f ? 'Di solito resta la stessa: è già scelta, vai avanti.' : `Si chiede una volta sola: da qui in poi ogni quantità è in ${unitaNota(b.unita)?.k ?? 'questa unità'}, anche nelle scorte.`}</p>}</> },
    come: { k: 'come', nome: 'Come', titolo: `${w.come}?`, ok: okCome(), corpo:
      <CorpoCome c={c} f={{ id: f?.id ?? '_' }} v={b} aperta={!f} metti={(x) => setB((v) => {
        const nv = { ...v, ...x };
        /* il ritmo nuovo lascia gli orari; le quantità seguono gli orari */
        if (x.orari) { const q0 = Object.values(v.quantita)[0]; nv.quantita = Object.fromEntries(nv.orari.flatMap((o) => { const q = v.quantita[o] ?? q0; return q === undefined ? [] : [[o, q]]; })); }
        return nv; })} /> },
    quando: { k: 'quando', nome: 'Quando e quanto', titolo: b.modo === 'bisogno' ? 'Quanto ogni volta' : 'Quando, e quanto ogni volta', ok: okQuando(), corpo: b.modo === 'bisogno' ? <>
      <div className="pm-righe"><div className="pm-q"><span aria-hidden="true">🙋</span><span className="pm-q-t"><b>Ogni volta</b><small>{unitaNota(b.unita)?.k ?? b.unita}</small></span>
        <Meno v={b.doseBisogno} passo={unitaNota(b.unita)?.passo ?? 1} eti="Quanto ogni volta" metti={(x) => metti({ doseBisogno: x })} /></div></div>
      <p className="gd-sotto">Le regole (se…, al massimo) sono al passo «Come».</p></> : <>
      <CorpoQuando b={b} metti={metti} />
      <p className="pm-eti">Anche al bisogno, in più?</p>
      <Scelte nome="In più al bisogno" val={piuBisogno ? 'si' : 'no'} scegli={(k) => { setPiuBisogno(k === 'si'); if (k === 'no') metti({ bisogno_se: '', bisogno_max: null, bisogno_per: '' }); }}
        opz={[{ k: 'no', t: 'No', s: 'solo a orario', ico: '⏰' }, { k: 'si', t: 'Sì, se serve', s: 'con le regole del medico', ico: '🙋' }]} />
      {piuBisogno && <>
        <Testo eti="Quando serve (con le parole del medico)" val={b.bisogno_se} metti={(x) => metti({ bisogno_se: x })} ph="per esempio: se ha dolore" />
        <Scelte nome="Al massimo in più" val={b.bisogno_max ? `${b.bisogno_max}${b.bisogno_per}` : ''} scegli={(k) => { const r = /^(\d+)(giorno|settimana)$/.exec(k); metti(r ? { bisogno_max: Number(r[1]), bisogno_per: r[2] as 'giorno' } : { bisogno_max: null, bisogno_per: '' }); }}
          opz={[['1giorno', '1 in più al giorno'], ['2giorno', '2 in più al giorno'], ['', 'non è scritto']].map(([k, t]) => ({ k: k!, t: t! }))} />
      </>}</> },
    daquando: { k: 'daquando', nome: 'Da quando', titolo: modo.k === 'nuova' ? 'Da quando?' : 'Da quando vale?', ok: !b.dal ? 'Scegli da quando.' : minDal && b.dal < minDal ? `Deve essere dal ${corto(minDal)} in poi.` : fineTipo && !b.fine ? 'Scegli quando finisce.' : null, corpo: <>
      <p className="pm-eti">{modo.k === 'nuova' ? 'Comincia' : 'Il cambio vale'}</p>
      <Scelte nome="Comincia" val={inizioTipo} scegli={(k) => { setInizioTipo(k as typeof inizioTipo); if (k === 'oggi') metti({ dal: oggi }); if (k === 'visita') metti({ dal: giornoVisita! }); if (k === 'domani') metti({ dal: minDal > piu(1) ? minDal : piu(1) }); if ((k === 'altro' || k === 'prima') && !b.dal) metti({ dal: oggi }); }}
        opz={[...(modo.k === 'nuova' ? [] : [{ k: 'domani', t: minDal > piu(1) ? `Dal ${lungo(minDal)}` : 'Da domani', s: minDal > piu(1) ? 'il giorno dopo il cambio programmato' : lungo(piu(1)), ico: '▶️' }]),
          ...(giornoVisita && giornoVisita < oggi && !(minDal > giornoVisita) ? [{ k: 'visita', t: 'Dal giorno della visita', s: lungo(giornoVisita), ico: '🩺' }] : []),
          ...(minDal > oggi ? [] : [{ k: 'oggi', t: 'Da oggi', s: lungo(oggi), ico: '📍' }]), { k: 'altro', t: 'Da un altro giorno', ico: '📅' },
          ...(modo.k === 'nuova' ? [{ k: 'prima', t: w.gia, s: 'scrivi da quando, se lo sai', ico: '⏪' }] : [])]} />
      {(inizioTipo === 'altro' || inizioTipo === 'prima') && <Testo eti="Il giorno" tipo="date" val={b.dal} metti={(x) => metti({ dal: x })} />}
      {modo.k === 'nuova' && b.modo !== 'una_volta' && <>
        <p className="pm-eti">Finisce</p>
        <Scelte nome="Finisce" val={fineTipo} scegli={(k) => { setFineTipo(k as typeof fineTipo); if (!k) metti({ fine: '' }); if (k === 'giorni') metti({ fine: piu(9, b.dal || oggi) }); }}
          opz={[{ k: '', t: 'Non c’è una fine', s: 'finché il medico non dice altro', ico: '♾️' }, { k: 'giorni', t: 'Dopo tot giorni', ico: '⏳' }, { k: 'data', t: 'In un giorno preciso', ico: '🏁' }]} />
        {fineTipo === 'giorni' && <Testo eti="Per quanti giorni, compreso il primo" tipo="number" val={b.fine ? String(fra(b.dal || oggi, b.fine) + 1) : ''} metti={(x) => { const g = Number(x); if (g >= 1) metti({ fine: piu(g - 1, b.dal || oggi) }); }} />}
        {fineTipo === 'data' && <Testo eti="L’ultimo giorno" tipo="date" val={b.fine} metti={(x) => metti({ fine: x })} />}
      </>}
      {modo.k !== 'nuova' && <Testo eti={raccogli ? 'Perché · se l’ha detto' : 'Chi l’ha deciso, e perché · se vuoi'} val={b.nota} metti={(x) => metti({ nota: x })} ph={raccogli ? 'con le parole del medico' : 'per esempio: la dottoressa Bassi, al controllo'} />}</> },
    perche: { k: 'perche', nome: 'Perché', titolo: w.perche, corpo: <>
      {!raccogli && <p className="pm-eti">Chi l’ha decisa · se lo sai</p>}
      {!raccogli && <Scelte nome="Chi l'ha decisa" val={b.origine_id ?? ''} scegli={(k) => metti({ origine_id: k || null })}
        opz={[...d.eventi.filter((e) => e.tipo === 'visita' && e.data <= oggi).sort((x, y) => (x.data < y.data ? 1 : -1)).slice(0, 5).map((e) => ({ k: e.id, t: e.tit || 'Visita', s: `visita · ${cortoEv(e)}`, ico: '🏥' })),
          { k: '', t: 'Non lo so, o non c’è', ico: '🤷' }]} />}
      <Testo eti="A cosa serve · se vuoi" val={b.perche} metti={(x) => metti({ perche: x })} ph="per esempio: per il dolore" /></> },
    scorta: { k: 'scorta', nome: conta ? 'Scorta' : 'Controlla', titolo: 'Ricontrolla e salva', corpo: <>
      {conta && <p className="pm-eti">Quante ce ne sono adesso · se vuoi</p>}
      {!conta ? null : b.scorta === null ? <button type="button" className="tf-link" onClick={() => metti({ scorta: unitaNota(b.unita)?.k === 'gocce' ? 400 : 20 })}>＋ scrivi quante {unitaNota(b.unita)?.k ?? 'ce ne sono'}</button>
        : <div className="pm-righe"><div className="pm-q"><span aria-hidden="true">📦</span><span className="pm-q-t"><b>Adesso</b><small>{unitaNota(b.unita)?.k ?? b.unita} · <button type="button" className="tf-link" onClick={() => metti({ scorta: null })}>non lo so</button></small></span>
          <Meno v={b.scorta} passo={unitaNota(b.unita)?.passo ?? 1} eti="Quante adesso" metti={(x) => metti({ scorta: x })} /></div></div>}
      <p className="pm-eti">Riepilogo</p>
      <Riassunto righe={[
        [icoCura(b), 'Cura', b.nome, () => setN(0)], ['💧', 'In cosa si conta', unitaNota(b.unita)?.k ?? b.unita, () => setN(1)],
        ['🔁', 'Come e quanto', frase(b, d), () => setN(3)],
        ['📅', 'Da quando', `${b.dal === oggi ? 'da oggi' : `dal ${corto(b.dal)}`}${b.fine ? `, fino al ${corto(b.fine)}` : ''}`, () => setN(4)],
        ['🩺', 'Perché', [d.eventi.find((e) => e.id === b.origine_id)?.tit, b.perche].filter(Boolean).join(' · ') || 'non scritto', () => setN(5)]]} /></> },
    riepilogo: { k: 'riepilogo', nome: 'Riepilogo', titolo: 'Ricontrolla e salva', corpo: <>
      {m.k === 'cambia' && f && <div className="pm-prima-dopo">
        <div className="prima"><small>{b.dal === oggi ? 'fino a ieri' : `fino al ${corto(piu(-1, b.dal))}`}</small><span>{frase(statoDi(f, base), d)}</span></div>
        <div className="dopo"><small>{b.dal === oggi ? 'da oggi' : `dal ${corto(b.dal)}`}</small><b>{frase(b, d)}</b></div></div>}
      {m.k === 'correggi' && <div className="pm-prima-dopo"><div className="dopo"><small>{base ? `il cambio del ${corto(base.dal)}, corretto` : 'corretto'}</small><b>{frase(b, d)}</b></div></div>}
      {b.nota && <p className="gd-sotto">Chi l’ha deciso: {b.nota}</p>}
      <p className="gd-sotto">{m.k === 'correggi' ? 'Si corregge e basta, senza un cambio nella storia.' : 'Quello di prima resta nella storia della dose; da lì ogni cambio si corregge o si toglie.'}</p></> },
  };

  /* quali passi, in che ordine */
  /* 14/12 (Francesco): anche cambiando, il passo dell'unità c'è sempre, con quella di adesso già scelta */
  const serveUnita = true;
  const passi: Passo[] = m.k === 'nuova' ? ['cosa', 'unita', 'come', 'quando', 'daquando', 'perche', 'scorta'].map((k) => P[k]!)
    : [P.unita!, ...(cosa === 'ritmo' || m.k === 'correggi' ? [P.come!] : []), P.quando!,
      ...(m.k === 'cambia' || (m.k === 'correggi' && base) ? [P.daquando!] : []), P.riepilogo!];
  const qui = passi[Math.min(n, passi.length - 1)]!;

  async function salva() {
    setErrore(''); setInvio(true);
    const comeOut = { modo: b.modo, giorni: b.giorni, giorno_mese: b.giorno_mese, ogni: b.ogni, ciclo_si: b.ciclo_si, ciclo_no: b.ciclo_no, dopo_id: b.dopo_id, dopo_giorni: b.dopo_giorni,
      bisogno_se: b.bisogno_se, bisogno_max: b.bisogno_max, bisogno_per: b.bisogno_per, bisogno_ore: b.bisogno_ore, orari: b.modo === 'bisogno' ? [] : b.orari,
      quantita: b.modo === 'bisogno' ? {} : Object.fromEntries(b.orari.filter((o) => typeof b.quantita[o] === 'number').map((o) => [o, b.quantita[o]!])) };
    const freq = comeSiPrende({ ...b, ...comeOut, id: '_', fasi: [], sospeso: null, sett: '', freq: '' } as unknown as Farmaco, d.farmaci).slice(0, 100);
    const dose = testoDose(b).slice(0, 100);
    if (raccogli) {
      setInvio(false);
      if (m.k === 'cambia') {
        if (f!.fasi.some((x) => x.dal === b.dal)) { setErrore(`C’è già un cambio il ${corto(b.dal)}: scegli un altro giorno.`); setN(passi.findIndex((x) => x.k === 'daquando')); return; }
        raccogli({ k: 'cambia', ...(b.unita && b.unita !== f!.unita ? { unita: b.unita } : {}), fase: { dal: b.dal, dose, freq, nota: b.nota.trim(), come: comeOut as NonNullable<z.input<typeof NuovaFase>['come']> }, frase: `${frase(b, d)}, ${b.dal === oggi ? 'da oggi' : `dal ${corto(b.dal)}`}` });
      } else raccogli({ k: 'nuova', incompleta: false, bozza: b, frase: `${frase(b, d)}, ${b.dal === oggi ? 'da oggi' : `dal ${corto(b.dal)}`}`, corpo: {
        nome: b.nome.trim(), unita: b.unita, dose, freq, ...(comeOut as Pick<z.input<typeof NuovoFarmaco>, 'modo'>), dal: b.dal, fine: b.modo === 'una_volta' ? b.dal : b.fine, perche: b.perche.trim(),
        scorta_quantita: conta ? b.scorta : null, scorta_data: conta && b.scorta !== null ? oggi : '' } });
      return;
    }
    try {
      if (m.k === 'nuova') {
        const r = await chiama(z.object({ id: z.string() }).passthrough(), `/api/persone/${personaId}/farmaci`, post({
          nome: b.nome.trim(), unita: b.unita, dose, freq, ...comeOut, dal: b.dal, fine: b.modo === 'una_volta' ? b.dal : b.fine, perche: b.perche.trim(), origine_id: b.origine_id,
          scorta_quantita: conta ? b.scorta : null, scorta_data: conta && b.scorta !== null ? oggi : '' }));
        await fatto(r.id);
        return;
      }
      if (serveUnita && b.unita && b.unita !== f!.unita) await azioni.modifica('farmaci', f!.id, { unita: b.unita });
      if (m.k === 'cambia') {
        if (f!.fasi.some((x) => x.dal === b.dal)) { setErrore(`C’è già un cambio il ${corto(b.dal)}: scegli un altro giorno, o correggi quello dalla storia.`); setN(passi.findIndex((x) => x.k === 'daquando')); return; }
        await c.esegui(azioni.nuovaFase(f!.id, { dal: b.dal, dose, freq, nota: b.nota.trim(), come: comeOut }));
      } else if (base) {
        if (b.dal !== base.dal && f!.fasi.some((x) => x.id !== base.id && x.dal === b.dal)) { setErrore(`C’è già un cambio il ${corto(b.dal)}.`); return; }
        await c.esegui(azioni.modifica('fasi', base.id, { dose, freq, come: comeOut, ...(b.dal !== base.dal ? { dal: b.dal } : {}), ...(b.nota !== base.nota ? { nota: b.nota } : {}) }));
      } else {
        /* senza cambi: si corregge la medicina; con cambi, il cambio in vigore oggi (così vale da subito) */
        const ora = faseIl(f!, oggi);
        if (ora) await c.esegui(azioni.modifica('fasi', ora.id, { dose, freq, come: comeOut }));
        else await c.esegui(azioni.modifica('farmaci', f!.id, { ...comeOut, dose, freq }));
      }
      await fatto();
    } catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
  }
  const dietro = () => { setErrore(''); if (n > 0) setN(n - 1); else { setCosa(''); setM(modo); } };
  const puoDietro = n > 0 || (m.k !== 'nuova' && (m.k !== 'cambia' || Boolean(cosa)) && modo.k !== 'correggi');
  const passoMio = () => { if (!puoDietro) return false; dietro(); return true; };
  usePasso(passoMio, !passoRif);
  useEffect(() => { if (!passoRif) return; passoRif.current = passoMio; return () => { passoRif.current = null; }; });
  const avanti = () => {
    if (qui.ok) { setErrore(qui.ok); return; }
    setErrore('');
    /* l'unità proposta dal nome è già scelta (si cambia con un tocco) */
    if (qui.k === 'cosa' && !b.unita && unitaProposta) metti({ unita: unitaProposta });
    if (n < passi.length - 1) setN(n + 1); else void salva();
  };

  /* ---- il primo passo del cambio: cosa è cambiato (Med8), con il programmato se c'è (Ds3) */
  if (m.k === 'cambia' && !cosa) {
    const adesso = statoDi(f!, faseIl(f!, oggi) ?? null);
    return (
      <div className="pm">
        <Barra nomi={['Cosa è cambiato', 'Unità', 'Quando e quanto', 'Da quando', 'Riepilogo']} n={0} vai={() => undefined} />
        <div className="pm-adesso"><small>Adesso</small><b>{frase(adesso, d)}</b></div>
        {programmato && base !== programmato && <>
          <div className="pm-programmato">📅 C’è già un cambio programmato: <b>dal {corto(programmato.dal)}, {frase(statoDi(f!, programmato), d)}</b></div>
          <Scelte nome="Il cambio programmato" val="" scegli={(k) => {
            if (k === 'correggi') { setM({ k: 'correggi', f: f!, fase: programmato }); setBase(programmato); setB(statoDi(f!, programmato)); setCosa('ritmo'); setN(0); }
            if (k === 'dopo') { setBase(programmato); const s = statoDi(f!, programmato); setB({ ...s, dal: piu(1, programmato.dal), nota: '' }); }
            if (k === 'togli') void togliCambio(c, f!, programmato).then((ok) => { if (ok) void fatto(); });
          }} opz={[...(raccogli ? [] : [{ k: 'correggi', t: `Correggi quello del ${corto(programmato.dal)}`, s: 'era scritto male', ico: '✏️' }]),
            { k: 'dopo', t: `Un altro cambio, dopo il ${corto(programmato.dal)}`, s: 'parte da quello programmato', ico: '➕' },
            ...(raccogli ? [] : [{ k: 'togli', t: 'Toglilo', s: 'non si farà più', ico: '🗑️' }])]} />
          <p className="pm-eti">Oppure, da adesso</p></>}
        {base === programmato && programmato && <div className="pm-programmato">➕ Un altro cambio dopo quello del {corto(programmato.dal)}: si parte da lì.</div>}
        <Scelte nome="Cosa è cambiato" val="" scegli={(k) => {
          if (k === 'ferma') { chiudi(); sospendi?.(); return; }
          if (k === 'male') { setM({ k: 'correggi', f: f!, fase: null }); setBase(null); setB(statoDi(f!, faseIl(f!, oggi) ?? null)); setCosa('ritmo'); setN(0); return; }
          setCosa(k as 'dose' | 'ritmo'); setN(0);
          if (base !== programmato || !programmato) { setB((v) => ({ ...v, dal: daVisita ?? piu(1), nota: '' })); if (daVisita) setInizioTipo('visita'); }
        }} opz={[{ k: 'dose', t: 'La dose', s: 'quanto ogni volta', ico: '💧' }, { k: 'ritmo', t: 'Il ritmo o gli orari', s: paroleCura(f!).quando, ico: '🔁' },
          ...(sospendi ? [{ k: 'ferma', t: paroleCura(f!).smesso, ico: '⏸' }] : []), ...(raccogli ? [] : [{ k: 'male', t: 'Era scritto male', s: 'si corregge senza lasciare traccia', ico: '✏️' }])]} />
      </div>
    );
  }

  return (
    <div className="pm">
      <Barra nomi={m.k === 'nuova' ? passi.map((x) => x.nome) : ['Cosa è cambiato', ...passi.map((x) => x.nome)]} n={m.k === 'nuova' ? n : n + 1}
        vai={(i) => { if (m.k === 'nuova') setN(i); else if (i === 0) { setCosa(''); setN(0); } else setN(i - 1); }} />
      {qui.k !== 'cosa' && <div className="pm-frase"><small>{m.k === 'nuova' ? `${b.nome || 'La cura'} · ${w.si}` : w.si.replace('si', 'Si')}</small><b>{frase(b, d)}</b></div>}
      <h3 className="pm-tit">{qui.titolo}</h3>
      <div className="pm-corpo">{qui.corpo}</div>
      {errore && <p className="im-err" role="alert">{errore}</p>}
      <div className="pm-piede">
        {(n > 0 || m.k !== 'nuova') && <button type="button" className="pm-indietro" onClick={dietro}>Indietro</button>}
        <button type="button" className="ds-salva" disabled={invio} onClick={avanti}>{invio ? 'Salvo…' : n < passi.length - 1 ? 'Avanti' : raccogli ? 'Va bene' : m.k === 'nuova' ? 'Salva la cura' : m.k === 'correggi' ? 'Salva la correzione' : 'Salva il cambio'}</button>
      </div>
      {/* nel racconto di una visita una medicina può restare «da completare», se lo decide chi scrive */}
      {raccogli && m.k === 'nuova' && n < passi.length - 1 && b.nome.trim() && (
        <button type="button" className="tf-link pv-basta" onClick={() => raccogli({ k: 'nuova', incompleta: true, bozza: b, frase: `manca ${w.come.toLowerCase()}`,
          corpo: { nome: b.nome.trim(), unita: b.unita, perche: b.perche.trim(), da_completare: ['come'] } })}>{w.come} lo scrivo dopo</button>)}
    </div>
  );
}

/** Togliere un cambio (Ds2): dice da dove viene, quanto è durato e cosa torna a valere. */
export async function togliCambio(c: Ctx, f: Farmaco, fase: Fase): Promise<boolean> {
  const oggi = oggiIso();
  const vis = fase.origine_id ? c.d.eventi.find((e) => e.id === fase.origine_id) : undefined;
  const prima = f.fasi.filter((y) => y.id !== fase.id && y.dal < fase.dal).sort((a, b) => (a.dal < b.dal ? -1 : 1)).at(-1);
  const torna = statoDi(f, prima ?? null);
  const testi = [
    fase.dal <= oggi ? `Vale dal ${corto(fase.dal)}: toglilo solo se è stato scritto per sbaglio. Le dosi già segnate restano.` : 'È programmato e non è ancora cominciato.',
    vis ? `Era stato deciso nella visita «${vis.tit}» ${delEv(vis)}: la visita resta.` : '',
    `Dal ${corto(fase.dal)} torna a valere: ${frase(torna, c.d)}.`,
  ].filter(Boolean);
  const ok = await chiedi(`Togliere il cambio del ${corto(fase.dal)}?`, testi.join('\n\n'), { si: 'Toglilo', rosso: true });
  if (ok) await c.esegui(azioni.eliminaFase(fase.id));
  return Boolean(ok);
}
