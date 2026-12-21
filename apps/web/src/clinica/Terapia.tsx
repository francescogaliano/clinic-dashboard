/*
 * La scheda di una terapia a cicli (21/12/2026, doc 40, mockup TC4): una voce sola fra le cure, a che punto è, la prossima seduta,
 * le sedute in fila, le medicine di casa legate. Regola 5: conta le sedute e i giorni, non dice come sta andando la cura.
 */
import { inOrdine, schemaInParole, type Terapia } from '@quadro/shared';
import { useState } from 'react';
import { z } from 'zod';
import { chiama, post } from '../api';
import { chiedi } from './Conferma';
import { corto, oggiIso } from './comuni';
import { NEI_TOLTI } from './elimina';
import { Testo } from './Guidato';
import type { Banda } from './Pannello';
import { Lista, Sezione } from './PezziVisita';
import type { Comuni } from './Quadro';
import { DoveSta, Fondo, nodoEvento } from './Scheda';
import { icoCura } from './scorte';
import { FoglioBasso } from './Telefono';
import { aChePunto, daMettere, giornoMese, giornoPieno, ICO_TERAPIA, nome, nomeS, rimaste } from './terapie';
import { quandoDopo } from './parole';
import { nomeDi, percorsi, percorsoDi } from './Percorsi';

const Ok = z.unknown();
const del: RequestInit = { method: 'DELETE' };

export function bandaTerapia(t: Terapia, c: Comuni): { titolo: string; sotto: string; banda: Banda } {
  const r = rimaste(c.d).some((x) => x.t.id === t.id);
  return { titolo: nome(t), sotto: `In ospedale${t.dal ? ` · dal ${corto(t.dal)}` : ''}`, banda: { colore: 'var(--terapia)', icona: ICO_TERAPIA[t.genere], chip: t.finita ? { t: 'Finita', cl: 'chiuso' } : r ? { t: 'Da decidere', cl: 'attesa' } : { t: 'In corso', cl: 'ok' } } };
}
function Avanza({ t }: { t: Terapia }) {
  const p = aChePunto(t);
  return <div className="tc-avanza"><b>{p.parole}</b><small>{schemaInParole(t)}</small>{p.frazione !== null && <span className="tc-barra" role="img" aria-label={p.parole}><i style={{ width: `${p.frazione * 100}%` }} /></span>}</div>;
}
function R({ ico, t, s, az, manca, apri }: { ico: string; t: string; s?: string | undefined; az?: string; manca?: boolean; apri?: (() => void) | undefined }) {
  const dentro = <><i aria-hidden="true">{ico}</i><span><b>{t}</b>{s && <span className={`im-s${manca ? ' tc-manca' : ''}`}>{s}</span>}</span>{apri ? <em aria-hidden="true">{az ?? '›'}</em> : <span />}</>;
  return apri ? <button type="button" className="im-r" onClick={apri}>{dentro}</button> : <div className="im-r">{dentro}</div>;
}

/** Le terapie in cima alle Cure: una riga ciascuna. */
export function TerapieInCure({ c }: { c: Comuni }) {
  const l = c.d.terapie;
  if (!l.length) return null;
  return <><p className="lead">Terapie in ospedale</p><div className="tc-lista">{l.map((t) => { const p = t.lista.find((s) => s.stato === 'in_agenda'), r = rimaste(c.d).filter((x) => x.t.id === t.id).length; return (
    <button key={t.id} type="button" className="tc-riga" onClick={() => c.vai('terapia', t.id)}>
      <span className="pv-ico" aria-hidden="true">{ICO_TERAPIA[t.genere]}</span>
      <span className="pv-t"><b>{nome(t)}</b><Avanza t={t} />
        <small>{t.finita ? `finita il ${corto(t.finita)}` : p ? `${nomeS(t, p)}: ${p.data ? giornoPieno(p.data) : 'giorno da sapere'}` : daMettere(t) ? 'la prossima seduta non è ancora fra le cose da fare' : 'tutte le sedute sono fatte'}</small>
        {r > 0 && <small className="tc-manca">{r === 1 ? 'Una cosa da decidere' : `${r} cose da decidere`} dopo il rinvio</small>}</span>
      <em aria-hidden="true">›</em></button>); })}</div></>;
}

/** In Oggi: ciò che aspetta una risposta. Una cosa rinviata e lasciata a metà non deve sparire. */
export function TerapieInOggi({ c }: { c: Comuni }) {
  const l = rimaste(c.d), nuove = c.d.terapie.filter((t) => daMettere(t) && t.lista.some((s) => s.stato === 'fatta' || s.stato === 'saltata'));
  if (!l.length && !nuove.length) return null;
  return <section className="og-box tc-oggi" aria-label="Terapie: da decidere">
    <div className="og-q-tit"><b>Da decidere</b><small>{l.length + nuove.length} · terapie in ospedale</small></div>
    {l.map(({ t, s, x, l: y }) => <R key={x.id} ico={y.ico} t={y.tit} s={`${nomeS(t, s)} rinviato${y.cosa === 'medicina' ? ': i promemoria sono fermi' : y.era ? `: ${y.era}` : ''}`} manca={y.cosa === 'medicina'} az="decidi ›" apri={c.puoScrivere ? () => c.nuovo(`decidi:${x.id}`) : undefined} />)}
    {nuove.map((t) => { const s = daMettere(t)!; return <R key={t.id} ico={ICO_TERAPIA[t.genere]} t={s === 'nuovo' ? `${nome(t)}: la prossima seduta` : `${nome(t)}, ${nomeS(t, s).toLowerCase()}`} s={s !== 'nuovo' && s.data ? `previsto il ${giornoMese(s.data)}: lo metto fra le cose da fare?` : 'quando si fa?'} az="sì ›"
      apri={c.puoScrivere ? () => c.nuovo(s === 'nuovo' ? `seduta:nuovo:${t.id}` : `seduta:${s.id}`) : undefined} />; })}
  </section>;
}

export function TerapiaPagina({ t, c, chiudi }: { t: Terapia; c: Comuni; chiudi: () => void }) {
  const { d, vai, nuovo, modifica, puoScrivere, esegui } = c;
  const [foglio, setFoglio] = useState<null | 'fine' | 'medicina' | 'prima'>(null), [tutte, setTutte] = useState(false);
  const adesso = [...t.lista].sort(inOrdine).find((s) => s.stato === 'in_agenda'), imp = adesso ? d.agenda.find((x) => x.id === adesso.scadenza_id) : undefined;
  const metti = daMettere(t), r = rimaste(d).filter((x) => x.t.id === t.id), vis = t.origine_id ? d.eventi.find((e) => e.id === t.origine_id) : undefined;
  const perc = vis ? percorsoDi(percorsi(d)).get(vis.id) : undefined, esami = adesso ? d.agenda.filter((x) => !x.fatto && x.per_id === adesso.scadenza_id) : [];
  const fila = [...t.lista].sort((a, b) => -inOrdine(a, b)), corte = fila.length > 9 && !tutte, medico = t.medico_id ? d.medici.find((m) => m.id === t.medico_id) : undefined;
  const chiusa = (p: Promise<unknown>) => { setFoglio(null); void esegui(p); };
  return <div className="im md sn" style={{ ['--t' as string]: 'var(--terapia)' }}>
    <Avanza t={t} />
    {t.finita ? <div className="im-adesso verde"><small>Finita</small><b>Il {giornoMese(t.finita)}</b>{t.finita_nota && <span>{t.finita_nota}</span>}
      {puoScrivere && <button type="button" className="tf-link im-altro" onClick={() => void esegui(chiama(Ok, `/api/terapie/${t.id}/riprende`, post()))}>▶ è ripresa</button>}</div>
    : adesso && imp ? <div className="im-adesso"><small>Adesso</small><b>{nomeS(t, adesso)} · {adesso.data ? `${giornoPieno(adesso.data)}${imp.ora ? `, ore ${imp.ora}` : ''}` : 'giorno da sapere'}</b>
      <span>{[t.dove, ...esami.map((x) => `${x.tit.toLowerCase()}${x.data ? ` il ${giornoMese(x.data)}` : x.entro ? ` entro il ${giornoMese(x.entro)}` : ''}`)].filter(Boolean).join(' · ')}</span>
      {puoScrivere && <div className="tc-due"><button type="button" className="im-btn" onClick={() => nuovo(`andata:${imp.id}`)}>✓ È fatta</button>
        <button type="button" className="im-btn tc-sec" onClick={() => nuovo(`seduta:${adesso.id}`)}>{adesso.data ? '↪ È rinviata' : '📅 So il giorno'}</button></div>}
      <button type="button" className="tf-link im-altro" onClick={() => vai('agenda', imp.id)}>apri la seduta: cosa portare, chi accompagna ›</button></div>
    : metti ? <div className="im-adesso"><small>Adesso</small><b>{metti === 'nuovo' ? 'La prossima seduta non è ancora scritta' : `${nomeS(t, metti)}${metti.data ? `: previsto ${giornoPieno(metti.data)}` : ': il giorno non si sa ancora'}`}</b><span>Lo metto fra le cose da fare?</span>
      {puoScrivere && <button type="button" className="im-btn" onClick={() => nuovo(metti === 'nuovo' ? `seduta:nuovo:${t.id}` : `seduta:${metti.id}`)}>📅 Sì, vediamo il giorno</button>}</div>
    : <div className="im-adesso verde"><small>Adesso</small><b>Le sedute dello schema sono tutte fatte</b>{puoScrivere && <><button type="button" className="im-btn" onClick={() => setFoglio('fine')}>✓ È finita</button><button type="button" className="tf-link im-altro" onClick={() => nuovo(`seduta:nuovo:${t.id}`)}>ce n’è un’altra</button></>}</div>}

    {r.length > 0 && <section className="im-sez tc-dec"><h3>Da decidere dopo il rinvio</h3>{r.map(({ s, x, l }) => <R key={x.id} ico={l.ico} t={l.tit} manca s={`${nomeS(t, s)}${l.era ? ` · era ${l.era}` : ''}${l.cosa === 'medicina' ? ' · promemoria fermi' : ''}${x.esito === 'chiedere' ? ' · lo chiedi' : ''}`} az="decidi ›" apri={puoScrivere ? () => nuovo(`decidi:${x.id}`) : undefined} />)}</section>}

    <DoveSta perc={perc ? { nome: nomeDi(perc, d), apri: () => vai('percorso', perc.radice.id) } : null} prima={vis ? [nodoEvento(vis, c)] : []} qui={{ t: nome(t), s: schemaInParole(t), ico: ICO_TERAPIA[t.genere], col: 'var(--terapia)' }} dopo={[]}
      vuoto="non è scritta la visita che l’ha decisa" cambia={puoScrivere ? () => modifica('terapie:chi', t.id) : null} />

    <section className="im-sez"><h3>Le sedute</h3>
      {(corte ? fila.filter((s, i) => s.stato === 'in_agenda' || i >= fila.length - 0 || Math.abs(i - fila.findIndex((y) => y.stato === 'fatta')) <= 3) : fila).map((s) => { const x = s.scelte.filter((y) => y.esito !== 'da_decidere' && y.esito !== 'chiedere').length;
        return <R key={s.id} ico={s.stato === 'fatta' ? '✅' : s.stato === 'saltata' ? '⊘' : s.stato === 'in_agenda' ? '📅' : '▫️'} t={nomeS(t, s)}
          s={[s.stato === 'saltata' ? 'non si fa' : '', s.data ? `${s.stato === 'prevista' ? 'previsto il ' : ''}${giornoMese(s.data)}` : s.stato === 'saltata' ? '' : 'da confermare', x && s.stato !== 'fatta' ? 'rinviato' : ''].filter(Boolean).join(' · ')}
          apri={s.evento_id ? () => vai('storia', s.evento_id!) : s.scadenza_id ? () => vai('agenda', s.scadenza_id!) : puoScrivere && !t.finita && s.id === (metti as { id?: string } | null)?.id ? () => nuovo(`seduta:${s.id}`) : undefined} />; })}
      {corte && <button type="button" className="tf-link" onClick={() => setTutte(true)}>tutte le {fila.length} sedute ›</button>}
      {fila.some((s) => s.stato === 'prevista') && <p className="tc-nota">Quelle previste sono un conto sullo schema: vale sempre la data che dà l’ospedale.</p>}</section>

    <section className="im-sez"><h3>Medicine di casa legate alle sedute</h3>
      {t.medicine.map((m) => { const f = d.farmaci.find((x) => x.id === m.farmaco_id); return f && <R key={m.id} ico={icoCura(f)} t={f.nome} s={quandoDopo(m.dopo, m.per)} apri={() => vai('farmaco', f.id)} />; })}
      {puoScrivere && !t.finita ? <R ico="＋" t="Lega una medicina di casa" s="per esempio: dal giorno dopo, per 3 giorni" apri={() => setFoglio('medicina')} /> : !t.medicine.length && <p className="tc-nota">Nessuna.</p>}</section>

    <section className="im-sez"><h3>Prima di ogni seduta</h3>
      {t.prima.map((p) => <R key={p.id} ico={p.tipo === 'esame' ? '🧪' : '📌'} t={p.tit} s={p.giorni === 0 ? 'lo stesso giorno' : p.giorni === 1 ? 'il giorno prima' : `${p.giorni} giorni prima`} az="togli" apri={puoScrivere ? () => { void chiedi(`Togliere «${p.tit}»?`, 'Dalle prossime sedute non lo proporrò più. Quello che è già fra le cose da fare resta lì.', { si: 'Togli' }).then((ok) => { if (ok) void esegui(chiama(Ok, `/api/terapia-prima/${p.id}`, del)); }); } : undefined} />)}
      {puoScrivere && !t.finita ? <R ico="＋" t="Aggiungi una cosa da fare prima" s="gli esami del sangue, una telefonata" apri={() => setFoglio('prima')} /> : !t.prima.length && <p className="tc-nota">Niente.</p>}</section>

    {(t.farmaci || medico || t.dove || t.accompagna || t.note) && <section className="im-sez"><h3>Dalla lettera</h3>
      {t.farmaci && <div className="tc-testo"><small>I farmaci, come sono scritti</small><p>{t.farmaci}</p></div>}
      {(medico || t.dove) && <R ico="🩺" t={medico?.nome || t.dove} s={medico ? [medico.specialita, t.dove].filter(Boolean).join(' · ') : undefined} />}
      {t.accompagna && <R ico="🚗" t={`Accompagna ${t.accompagna}`} />}
      {t.note && <div className="tc-testo"><small>Da ricordare</small><p>{t.note}</p></div>}</section>}
    {vis && puoScrivere && <section className="im-sez"><R ico="📎" t="La lettera con lo schema" s={`si aggiunge ai documenti di «${vis.tit}»`} apri={() => nuovo(`documento::e:${vis.id}`)} /></section>}

    {puoScrivere && <Fondo>{!t.finita && <button type="button" className="sn-sec" onClick={() => setFoglio('fine')}>È finita?</button>}
      <button type="button" className="sn-prim" onClick={() => modifica('terapie', t.id)}>Apri e cambia</button></Fondo>}
    {puoScrivere && <button type="button" className="tf-link tc-via" onClick={() => { void chiedi(`Eliminare «${nome(t)}»?`, `Usalo solo se è stata inserita per errore. Si tolgono lo schema e le sedute ancora da fare; quelle fatte restano nell’archivio. ${NEI_TOLTI}`, { si: 'Elimina', rosso: true })
      .then((ok) => { if (ok) { chiudi(); void esegui(chiama(Ok, `/api/terapie/${t.id}`, del)); } }); }}>elimina, inserita per errore</button>}

    {foglio === 'fine' && <Fine t={t} chiudi={() => setFoglio(null)} fai={chiusa} />}
    {foglio === 'medicina' && <LegaMedicina t={t} c={c} chiudi={() => setFoglio(null)} fai={chiusa} />}
    {foglio === 'prima' && <CosaPrima t={t} chiudi={() => setFoglio(null)} fai={chiusa} />}
  </div>;
}

type F = { chiudi: () => void; fai: (p: Promise<unknown>) => void };
function Fine({ t, chiudi, fai }: { t: Terapia } & F) {
  const [il, setIl] = useState(oggiIso()), [nota, setNota] = useState('');
  return <FoglioBasso titolo={`${nome(t)}: è finita?`} chiudi={chiudi}><div className="im-form">
    <label>Da quando<input type="date" max={oggiIso()} value={il} onChange={(e) => setIl(e.target.value)} /></label>
    <Testo eti="Completata, interrotta, cambiata… · se vuoi" val={nota} metti={setNota} />
    <p className="im-nota">Le sedute ancora in agenda diventano «non si farà». Gli esami e le altre cose da fare restano: toglili tu, se non servono.</p>
    <button type="button" className="im-btn" disabled={!il} onClick={() => fai(chiama(Ok, `/api/terapie/${t.id}/finita`, post({ il, nota: nota.trim() })))}>Segna finita</button></div></FoglioBasso>;
}
function LegaMedicina({ t, c, chiudi, fai }: { t: Terapia; c: Comuni } & F) {
  const libere = c.d.farmaci.filter((f) => !f.sospeso && !f.terapia).sort((a, b) => a.nome.localeCompare(b.nome, 'it'));
  const [f, setF] = useState(''), [quando, setQuando] = useState('1'), [altro, setAltro] = useState(''), [per, setPer] = useState('1');
  const dopo = quando === 'altro' ? Number(altro) : Number(quando), n = Number(per), ok = f && altroOk(quando, altro) && Number.isInteger(n) && n >= 1 && n <= 60;
  return <FoglioBasso titolo="Una medicina di casa" chiudi={chiudi}><div className="tc-foglio">
    {libere.length ? <Lista nome="Quale" eti="Quale, fra quelle che ci sono già" chiude val={f} scegli={setF} opz={libere.map((x) => ({ k: x.id, t: x.nome, s: x.dose || undefined, ico: icoCura(x) }))} />
      : <p className="pv-nota">Non c’è ancora nessuna medicina di casa da legare.</p>}
    <button type="button" className="tf-link" onClick={() => { chiudi(); c.nuovo(`farmaci:terapia:${t.id}`); }}>＋ non c’è ancora: scrivila adesso</button>
    {f && <><Lista nome="Da quando" eti="Da quando" chiude val={quando} scegli={setQuando} opz={[{ k: '0', t: 'Il giorno della seduta', ico: '📍' }, { k: '1', t: 'Dal giorno dopo', ico: '⏩' }, { k: '-1', t: 'Dal giorno prima', ico: '⏪' }, { k: 'altro', t: 'Un altro giorno dopo la seduta', ico: '📅' }]} />
      {quando === 'altro' && <Testo eti="Quanti giorni dopo" tipo="number" val={altro} metti={setAltro} ph="3" />}
      <Testo eti="Per quanti giorni" tipo="number" val={per} metti={setPer} ph="3" />
      <p className="pv-nota">{ok ? `Si prende ${quandoDopo(dopo, n)}, agli orari già scritti. ` : ''}Vale per le sedute fatte e per quelle in agenda con un giorno, non per le previsioni.</p></>}
    <button type="button" className="im-btn" disabled={!ok} onClick={() => fai(chiama(Ok, `/api/terapie/${t.id}/medicine`, post({ farmaco_id: f, dopo, per: n })))}>Salva</button></div></FoglioBasso>;
}
const altroOk = (q: string, a: string) => q !== 'altro' || (/^\d{1,2}$/.test(a) && Number(a) <= 60);
function CosaPrima({ t, chiudi, fai }: { t: Terapia } & F) {
  const [k, setK] = useState(''), [tit, setTit] = useState(''), [giorni, setGiorni] = useState('2');
  const nomeC = k === 'esame' ? 'Esami del sangue' : tit.trim(), ok = nomeC && /^\d{1,2}$/.test(giorni) && Number(giorni) <= 60;
  return <FoglioBasso titolo="Prima di ogni seduta" chiudi={chiudi}><div className="tc-foglio">
    <Lista nome="Che cosa" chiude val={k} scegli={setK} opz={[{ k: 'esame', t: 'Esami del sangue', ico: '🧪' }, { k: 'altro', t: 'Un’altra cosa', s: 'una visita, una telefonata', ico: '📌' }]} />
    {k === 'altro' && <Testo eti="Che cosa" val={tit} metti={setTit} />}{k && <Testo eti="Quanti giorni prima" tipo="number" val={giorni} metti={setGiorni} />}
    <button type="button" className="im-btn" disabled={!ok} onClick={() => fai(chiama(Ok, `/api/terapie/${t.id}/prima`, post({ tit: nomeC, tipo: k, giorni: Number(giorni) })))}>Salva</button></div></FoglioBasso>;
}
/** Per la scheda di una medicina legata: quando si prende e, dopo un rinvio, perché è ferma. */
export function LegataA({ f, c }: { f: Comuni['d']['farmaci'][number]; c: Comuni }) {
  const x = f.terapia, t = x && c.d.terapie.find((y) => y.id === x.id), m = t?.medicine.find((y) => y.farmaco_id === f.id);
  if (!x || !t || !m) return null;
  const r = rimaste(c.d).find((y) => y.x.farmaco_id === f.id);
  return <>{r && <div className="im-adesso"><small>I promemoria sono fermi</small><b>{nomeS(t, r.s)} è stato rinviato: quando si prende?</b><span>Prima: {r.l.era}</span>
    {c.puoScrivere && <button type="button" className="im-btn" onClick={() => c.nuovo(`decidi:${r.x.id}`)}>Decidi</button>}</div>}
    <Sezione eti="Legata alle sedute"><R ico={ICO_TERAPIA[t.genere]} t={nome(t)} s={`si prende ${quandoDopo(x.dopo, x.per)}`} apri={() => c.vai('terapia', t.id)} />
      {c.puoScrivere && <button type="button" className="tf-link" onClick={() => { void chiedi(`Slegare ${f.nome} dalle sedute?`, 'Resta fra le cure e torna a seguire solo i suoi orari.', { si: 'Slega' }).then((ok) => { if (ok) void c.esegui(chiama(Ok, `/api/terapia-medicine/${m.id}`, del)); }); }}>slegala dalle sedute</button>}</Sezione></>;
}
