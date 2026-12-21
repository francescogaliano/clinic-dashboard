/*
 * Il giorno di una seduta (21/12/2026, doc 40, mockup TC5–TC5d): «È rinviata», o la prossima che entra in agenda.
 * Niente è scelto in partenza: né i cicli dopo, né gli esami, le medicine di casa, chi accompagna. Ciò che si lascia «da decidere»
 * resta scritto così, e una medicina da decidere non dà promemoria. L'app conta i giorni, non decide.
 */
import { aggiungiGiorni, aperta, calendario, giorniTra, inOrdine, Terapia, type EsitoScelta } from '@quadro/shared';
import { useState } from 'react';
import { chiama, post } from '../api';
import { APassi, type PassoA } from './APassi';
import { oggiIso } from './comuni';
import { Testo } from './Guidato';
import type { Props } from './Modulo';
import { Lista, Riga, Sezione, Testata, type Opz } from './PezziVisita';
import { comeResta, eDeciso, giornoMese, giornoPieno, legate, nome, nomeS, rimaste, sedutaDi, type Deciso, type Legata } from './terapie';

/** Cosa si può fare di una cosa legata. Le date sono conti, la scelta è di chi scrive. */
export function OpzioniLegata({ l, seduta, val, metti }: { l: Legata; seduta: string | null; val: Deciso; metti: (x: Deciso) => void }) {
  const oggi = oggiIso(), sposta = seduta ? aggiungiGiorni(seduta, l.distanza) : null;
  const dist = (g: string) => { if (!seduta) return undefined; const n = giorniTra(seduta, g); return n === 0 ? 'il giorno della nuova seduta' : `${Math.abs(n)} ${Math.abs(n) === 1 ? 'giorno' : 'giorni'} ${n < 0 ? 'prima della' : 'dopo la'} nuova seduta`; };
  const chiedo: Opz = { k: 'chiedere', t: 'Non lo so, lo chiedo', s: 'resta «da decidere»', ico: '❔' };
  const quando = (g: string) => (l.cosa === 'medicina' ? comeResta(l, { esito: 'giorno', dal: g }, null).replace('Si sposta: ', '') : giornoMese(g));
  const opz: Opz[] = l.cosa === 'accompagna' ? [{ k: 'resta', t: 'Viene lo stesso', ico: '✅' }, { k: 'non_serve', t: 'Non può più, o non serve', s: 'si toglie dalla seduta', ico: '🚫' }, chiedo]
    : l.fatto ? [{ k: 'vale', t: 'Valgono ancora', s: 'lo dice l’ospedale', ico: '✅' }, { k: 'rifare', t: 'Vanno rifatti', s: 'ne entra uno nuovo fra le cose da fare', ico: '🔁' }, chiedo]
    : [...(l.giornoEra && (l.giornoEra >= oggi || l.cosa === 'medicina') ? [{ k: 'resta', t: l.cosa === 'medicina' ? `Resta ${quando(l.giornoEra)}` : `Restano il ${quando(l.giornoEra)}`, s: dist(l.giornoEra), ico: '📌' }] : []),
      ...(sposta && sposta >= oggi && (l.giornoEra || l.cosa === 'medicina') ? [{ k: 'distanza', t: `Stessa distanza: ${quando(sposta)}`, s: `${dist(sposta)}, com’era${l.fissato ? ' · la prenotazione torna da fare' : ''}`, ico: '↔️' }] : []),
      { k: 'giorno', t: 'Un altro giorno', s: 'lo scelgo io', ico: '📅' }, { k: 'non_serve', t: l.cosa === 'medicina' ? 'Questa volta non serve' : 'Non servono più', s: l.cosa === 'medicina' ? undefined : 'si tolgono dalle cose da fare', ico: '🚫' }, chiedo];
  return <>
    <Lista nome={l.tit} eti={l.cosa === 'accompagna' ? 'Viene anche il giorno nuovo?' : l.fatto ? 'Erano già stati fatti: valgono ancora?' : 'Quando, adesso?'} val={val.esito} scegli={(k) => metti({ esito: k as EsitoScelta, dal: k === 'giorno' || k === 'rifare' ? val.dal : null })} opz={opz} />
    {(val.esito === 'giorno' || val.esito === 'rifare') && <label className="gd-campo"><span>{l.cosa === 'medicina' ? 'Il primo giorno' : val.esito === 'rifare' ? 'Entro quando · se lo sai' : 'Il giorno'}</span>
      <input type="date" min={oggi} value={val.dal ?? ''} onChange={(e) => metti({ ...val, dal: e.target.value || null })} /></label>}
  </>;
}
const manca = (x: Deciso) => (x.esito === 'giorno' && !x.dal ? 'Scegli il giorno, o un’altra risposta.' : false);
const Via = ({ chiudi }: { chiudi: () => void }) => <div className="pv"><Testata ico="❔" tit="Non la trovo" chiudi={chiudi} cima="x" /><div className="mbody pv-corpo"><p className="pv-nota">Questa seduta non c’è più, o è già stata fatta.</p></div></div>;

/** `seduta:<id>`, o `seduta:nuovo:<terapia>` quando non si sa quanti cicli sono e ne comincia un altro. */
export function GiornoSeduta({ richiesta, d, chiudi, salvato, uscita }: Props) {
  const [, id, tid] = richiesta.cosa.split(':');
  const nuovo = id === 'nuovo', qui = nuovo ? null : sedutaDi(d, { id: id! }), t = nuovo ? d.terapie.find((x) => x.id === tid) : qui?.t, oggi = oggiIso();
  const fila = t ? [...t.lista].sort(inOrdine) : [];
  const s = nuovo && t ? { id: '', ciclo: Math.max(0, ...t.lista.map((x) => x.ciclo)) + 1, giorno: 1, data: t.ogni && fila.at(-1)?.data ? aggiungiGiorni(fila.at(-1)!.data!, t.ogni - fila.at(-1)!.giorno + 1) : null, stato: 'prevista' as const, scadenza_id: null, evento_id: null, scelte: [] } : qui?.s;
  const imp = s?.scadenza_id ? d.agenda.find((x) => x.id === s.scadenza_id) : undefined;
  const [k, setK] = useState<'' | 'previsto' | 'giorno' | 'nonso'>(''), [data, setData] = useState(''), [ora, setOra] = useState(imp?.ora || t?.ora || '');
  const [dopo, setDopo] = useState<'' | 'contano' | 'restano' | 'non_so'>(''), [scelte, setScelte] = useState<Record<string, Deciso>>({}), [apre, setApre] = useState<string | null>(null);
  if (!t || !s || !aperta(s)) return <Via chiudi={chiudi} />;
  const inAgenda = s.stato === 'in_agenda', previsto = !inAgenda && s.data && s.data >= oggi ? s.data : null;
  const giorno = k === 'previsto' ? previsto : k === 'giorno' ? data || null : null, cambia = k !== '' && giorno !== s.data;
  const poi = nuovo ? [] : fila.slice(fila.findIndex((x) => x.id === s.id) + 1).filter(aperta);
  const chiedeDopo = cambia && poi.length > 0 && !(k === 'giorno' && !data);
  /* le stesse date che calcolerà il server */
  const nuove = !giorno ? [] : t.ritmo === 'feriali' ? calendario({ ...t, cicli: s.ciclo + poi.length }, giorno, s.ciclo).slice(1).map((x) => x.data)
    : s.data ? poi.map((x) => (x.data ? aggiungiGiorni(x.data, giorniTra(s.data!, giorno)) : null))
    : poi.map((x) => calendario(t.cicli ? t : { ...t, cicli: poi.at(-1)!.ciclo }, aggiungiGiorni(giorno, 1 - s.giorno), s.ciclo).find((y) => y.ciclo === x.ciclo && y.giorno === x.giorno)?.data ?? null);
  const elenco = (l: (string | null)[]) => { const v = poi.slice(0, 2).map((x, i) => (l[i] ? `${nomeS(t, x).toLowerCase()} il ${giornoMese(l[i]!)}` : null)).filter(Boolean); return v.length ? `${v.join(', ')}${poi.length > 2 ? `, e gli altri ${poi.length - 2} di seguito` : ''}` : ''; };
  const eran = poi.map((x) => x.data);
  /* dopo un «non lo so ancora», ciò che era già deciso non si richiede */
  const cose = inAgenda && cambia ? legate(t, s, d).filter((l) => { const x = s.scelte.find((y) => `${y.cosa}:${y.farmaco_id ?? y.scadenza_id ?? ''}` === l.k); return s.data || !x || !eDeciso(x); }) : [];
  const sc = (l: Legata): Deciso => scelte[l.k] ?? { esito: 'da_decidere', dal: null };
  const aperte = cose.filter((l) => !eDeciso(sc(l))), l = apre ? cose.find((x) => x.k === apre) : undefined;
  const quando = giorno ? `${giornoMese(giorno)}${ora ? `, ore ${ora}` : ''}` : 'giorno da sapere';

  const passi: PassoA[] = [
    { k: 'quando', nome: inAgenda ? 'A quando' : 'Quando', tit: inAgenda && s.data ? 'A quando?' : 'Quando si fa?', ico: '📅', val: k && (k !== 'giorno' || data) ? (inAgenda && s.data ? `${giornoMese(s.data)} → ${quando}` : quando) : '',
      manca: !k ? 'Scegli se sai il giorno nuovo.' : k === 'giorno' && !data ? 'Scrivi il giorno, o scegli «Non lo so ancora».' : false, errore: k === 'giorno' && data && data < oggi ? 'Quel giorno è già passato: se è stata fatta, segnala fatta.' : false, corpo: <>
        <Lista nome="Il giorno" chiude val={k} scegli={(x) => { setK(x as 'giorno'); setDopo(''); setScelte({}); }} opz={[...(previsto ? [{ k: 'previsto', t: `${giornoPieno(previsto)}`, s: 'il giorno previsto dallo schema', ico: '✅' }] : []),
          { k: 'giorno', t: inAgenda && s.data ? 'So il nuovo giorno' : previsto ? 'Un altro giorno' : 'So il giorno', ico: '📅' }, { k: 'nonso', t: 'Non lo so ancora', s: 'resta «da fissare», finché l’ospedale lo dice', ico: '⏳' }]} />
        {k === 'giorno' && <label className="gd-campo"><span>Il giorno</span><input type="date" min={oggi} value={data} onChange={(e) => { setData(e.target.value); setDopo(''); setScelte({}); }} /></label>}
        {(k === 'giorno' || k === 'previsto') && <Testo eti="L’ora · se la sai" tipo="time" val={ora} metti={setOra} />}</> },
    ...(chiedeDopo ? [{ k: 'dopo', nome: t.ritmo === 'feriali' ? 'Le sedute dopo' : 'I cicli dopo', tit: t.ritmo === 'feriali' ? 'E le sedute dopo?' : 'E i cicli dopo?', ico: '🗓️',
      val: dopo === 'contano' ? elenco(nuove) || 'si contano dal nuovo giorno' : dopo === 'restano' ? 'restano com’erano' : dopo ? 'da confermare, senza un giorno' : '', manca: dopo ? false : 'Dì cosa succede dopo: se non lo sai, scegli «Non lo so ancora».', corpo: <>
        <Lista nome="Dopo" val={dopo} scegli={(x) => setDopo(x as 'contano')} opz={[...(giorno ? [{ k: 'contano', t: 'Si contano dal nuovo giorno', s: elenco(nuove) || undefined, ico: '➡️' }] : []),
          ...(s.data && !(giorno && eran.some((x) => x && x <= giorno)) ? [{ k: 'restano', t: 'Restano com’erano', s: elenco(eran) || undefined, ico: '📌' }] : []), { k: 'non_so', t: 'Non lo so ancora', s: 'restano senza un giorno, da confermare', ico: '❔' }]} />
        {dopo === 'contano' && (t.medicine.length > 0 || poi.some((x) => x.scadenza_id)) && <p className="pv-nota">Con loro si spostano anche gli esami e le medicine legati a quei cicli.</p>}</> } as PassoA] : []),
    ...(cose.length ? [{ k: 'legate', nome: 'Le cose legate', tit: 'Cosa cambia per ognuna?', ico: '🔗', val: aperte.length ? `${aperte.length} da decidere su ${cose.length}` : 'tutto deciso', errore: cose.map((y) => manca(sc(y))).find(Boolean), corpo: l
      ? <OpzioniLegata l={l} seduta={giorno} val={sc(l)} metti={(x) => setScelte((v) => ({ ...v, [l.k]: x }))} />
      : <><Sezione>{cose.map((y) => <Riga key={y.k} ico={y.ico} sopra={y.era} t={y.tit} s={comeResta(y, sc(y), giorno)} az={eDeciso(sc(y)) ? 'cambia' : 'decidi ›'} col={eDeciso(sc(y)) ? 'ok' : 'manca'} apri={() => setApre(y.k)} />)}</Sezione>
        <p className="pv-nota">Quello che lasci «da decidere» resta scritto così, nella scheda e in Oggi: l’app non lo sposta per conto tuo.{cose.some((y) => y.cosa === 'medicina') ? ' Finché non decidi, la medicina non dà promemoria.' : ''}</p></> } as PassoA] : []),
  ];
  const salva = async () => {
    const corpo = post({ data: giorno, ora: giorno ? ora : '', successivi: chiedeDopo ? dopo : null, scelte: cose.map((y) => ({ cosa: y.cosa, id: y.rif, ...sc(y) })) });
    await chiama(Terapia, nuovo ? `/api/terapie/${t.id}/altro-ciclo` : `/api/sedute/${s.id}/giorno`, corpo);
    await salvato();
  };
  return <APassi ico={inAgenda && s.data ? '↪️' : '📅'} tit={inAgenda && s.data ? `${nomeS(t, s)}: rinvio` : nomeS(t, s)} sub="niente è ancora salvato" passi={passi} cambia={false} sporco={Boolean(k)} salva={salva} chiudi={chiudi} uscita={uscita}
    frase={k ? `${nome(t)}, ${nomeS(t, s).toLowerCase()}: ${quando}` : inAgenda && s.data ? `${nome(t)}, ${nomeS(t, s).toLowerCase()}: era ${giornoPieno(s.data)}` : `${nome(t)}, ${nomeS(t, s).toLowerCase()}`} etiSalva={inAgenda && s.data ? 'Salva il rinvio' : 'Salva'}
    dentro={l ? { tit: l.tit, ico: l.ico, errore: manca(sc(l)), chiudi: () => setApre(null) } : null}
    fondo={cose.length ? <Sezione eti="Le cose legate, una per una">{cose.map((y) => <div key={y.k} className="pv-r piana"><span className="pv-ico nuda" aria-hidden="true">{y.ico}</span><span className="pv-t"><small>{[y.tit, y.era].filter(Boolean).join(' · ')}</small><b>{comeResta(y, sc(y), giorno)}</b></span></div>)}</Sezione> : undefined} />;
}

/** `decidi:<scelta>`: una cosa rimasta da decidere, da sola. */
export function DecidiLegata({ richiesta, d, chiudi, salvato, uscita }: Props) {
  const id = richiesta.cosa.split(':')[1], tutte = d.terapie.flatMap((t) => t.lista.flatMap((s) => s.scelte.map((x) => ({ t, s, x }))));
  const q = tutte.find((y) => y.x.id === id), l = q ? rimaste(d).find((y) => y.x.id === id)?.l ?? legate(q.t, q.s, d).find((y) => y.k === `${q.x.cosa}:${q.x.farmaco_id ?? q.x.scadenza_id ?? ''}`) : undefined;
  const [v, setV] = useState<Deciso>({ esito: q?.x.esito ?? 'da_decidere', dal: q?.x.dal ?? null });
  if (!q || !l) return <Via chiudi={chiudi} />;
  const dopo = v.esito === 'da_decidere' ? 'Scegli una risposta.' : manca(v);
  return <APassi ico={l.ico} tit={l.tit} passi={[{ k: 'una', nome: 'dopo il rinvio', tit: l.tit, ico: l.ico, val: eDeciso(v) ? comeResta(l, v, q.s.data) : '', manca: dopo, corpo: <>
    <p className="pv-nota">{nome(q.t)}, {nomeS(q.t, q.s).toLowerCase()}{q.s.data ? `: ora è ${giornoPieno(q.s.data)}` : ': il giorno nuovo non si sa ancora'}.{l.era && ` Prima del rinvio: ${l.era}.`}</p>
    <OpzioniLegata l={{ ...l, giornoEra: q.x.era ?? l.giornoEra }} seduta={q.s.data} val={v} metti={setV} /></> }]} cambia da="una" sporco={v.esito !== q.x.esito || v.dal !== q.x.dal} chiudi={chiudi} uscita={uscita}
    salva={async () => { await chiama(Terapia, `/api/scelte-terapia/${id}`, { method: 'PUT', body: JSON.stringify(v) }); await salvato(); }} />;
}
