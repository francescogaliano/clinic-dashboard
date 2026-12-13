/*
 * Il pannello di una visita o di un esame DA FARE, pensato per chi apre e non sa niente:
 *   testata a banda (colore, icona, titolo, stato in un'etichetta)
 *   → la linea delle fasi (ricetta → prenotato → fatto → esito)
 *   → «quando e dove» (giorno grande, ora, posto, mappa, telefono)
 *   → «Adesso»: una frase e UN pulsante, secondo la fase
 *   → da sapere (preparazione, da portare da spuntare, perché, chi accompagna, ricetta, costo)
 *   → poi, collegato a, documenti
 *   → dettagli chiusi (passaggi per esteso, aree, comandi di modifica).
 * Vedi doc 10 (mappatura dei pannelli), sezione 2a. Regola 5: solo organizzazione.
 */
import { SceltaMedico } from './Medico';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Impegno, TIPI_IMPEGNO, type Evento } from '@quadro/shared';
import { TIPI_EVENTO, corto, euro, fraQuanto, gg, oggiIso } from './comuni';
import { azioni } from './dati';
import { messaggio } from '../api';
import type { Comuni } from './Quadro';
import type { Banda } from './Pannello';
import { FoglioNonSiFa, SchedaNonSiFa } from './NonSiFa';
import { chiedi } from './Conferma';
import { FoglioBasso } from './Telefono';
import { FoglioNasceDa } from './Origini';
import { esitoAtteso, testoAttesa } from './Esito';
import { Passaggi, limitePriorita } from './Passaggi';
import { FoglioFatto, ics } from './Agenda';
import { CollegaA, CollegatoA, collegatiA } from './Legami';
import { ApriFoglio, Modifichi } from './Apri';
import { Parte } from './Parti';
import { LinkDoc } from './Documenti';
import { coloreDi, iconaDi, nomeDi, percorsi, percorsoDi } from './Percorsi';
import { statoEsito, statoEvento } from './Evento';
const conEsitoTipo = (t: string) => t === 'esame' || t === 'imaging';

export const TIPI_SCHEDA = ['visita', 'esame', 'imaging'];

const giorno = (x: string, anno = false) => new Date(`${x.slice(0, 10)}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', ...(anno ? { year: 'numeric' } : {}) });
const quest = (x: string) => new Date(`${x}T12:00:00`).getFullYear() === new Date().getFullYear();

type Fase = 'ricetta' | 'prenotare' | 'prenotato' | 'domani' | 'oggi' | 'ritardo' | 'esito' | 'fatto';

/** In che fase è l'impegno, detto come lo direbbe una persona. */
export function faseImpegno(s: Impegno, d: Comuni['d']): { fase: Fase; chip: NonNullable<Banda['chip']>; ev: Evento | null } {
  const ev = s.evento_id ? d.eventi.find((e) => e.id === s.evento_id) ?? null : null;
  /* da fatto in poi lo stato è quello della visita o dell'esame registrato (lo stesso del suo pannello) */
  if (s.fatto && ev && TIPI_SCHEDA.includes(ev.tipo)) {
    const st = statoEvento(ev, d);
    return { fase: st.chip.cl === 'ok' ? 'fatto' : ev.tipo === 'visita' ? 'fatto' : 'esito', chip: st.chip, ev };
  }
  if (s.fatto) return { fase: 'fatto', chip: { t: 'Fatto', cl: 'ok' }, ev };
  // già prenotato: la ricetta evidentemente c'era (o non serviva); lo stato è quello dell'appuntamento
  if (!s.data && s.passaggi.some((p) => p.chiave === 'impegnativa' && p.stato === 'da_fare')) return { fase: 'ricetta', chip: { t: 'Serve la ricetta', cl: 'attesa' }, ev };
  const da = PRENOTABILI.includes(s.tipo) ? 'Da prenotare' : 'Da fare';
  if (!s.data) return s.entro && s.entro < oggiIso() ? { fase: 'prenotare', chip: { t: `${da}, in ritardo`, cl: 'tardi' }, ev } : { fase: 'prenotare', chip: { t: da, cl: 'attesa' }, ev };
  const g = gg(s.data);
  if (g < 0) return { fase: 'ritardo', chip: { t: 'Com\'è andata?', cl: 'tardi' }, ev };
  if (g === 0) return { fase: 'oggi', chip: { t: 'Oggi', cl: 'attesa' }, ev };
  if (g === 1) return { fase: 'domani', chip: { t: 'Domani', cl: 'attesa' }, ev };
  return { fase: 'prenotato', chip: { t: PRENOTABILI.includes(s.tipo) ? 'Prenotato' : 'In programma', cl: 'ok' }, ev };
}

/* visite ed esami si prenotano; le altre cose da fare (sentire il medico, una pratica…) si fanno e basta */
const PRENOTABILI = ['visita', 'esame', 'imaging', 'vaccino'];
/** come si dice «fatto» per ogni tipo */
/** Le parole per la cosa registrata quando un impegno è fatto: nome e genere giusti per ogni tipo. */
export function parole(tipo: string) {
  if (tipo === 'visita') return { la: 'la visita', reg: 'la visita registrata', nel: 'nella visita registrata', fatto: 'fatta' };
  if (tipo === 'sentire') return { la: 'il colloquio col medico', reg: 'il colloquio registrato', nel: 'nel colloquio registrato', fatto: 'fatto' };
  if (tipo === 'esame' || tipo === 'imaging') return { la: "l'esame", reg: "l'esame registrato", nel: "nell'esame registrato", fatto: 'fatto' };
  return { la: 'questa cosa', reg: 'la registrazione', nel: 'nella registrazione', fatto: 'fatta' };
}
const maiusc = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export const nomeFatto = (tipo: string) => (tipo === 'visita' ? 'Visita fatta' : tipo === 'sentire' ? 'Sentito il medico' : tipo === 'esame' || tipo === 'imaging' ? 'Esame fatto' : 'Fatto');
const giaFattoEti = (tipo: string) => (tipo === 'visita' ? '✓ la visita è già stata fatta' : tipo === 'sentire' ? "✓ l'ho già sentito" : tipo === 'esame' || tipo === 'imaging' ? "✓ l'esame è già stato fatto" : '✓ è già fatto');

/** La testata del pannello per un impegno: banda nel colore del percorso (o del tipo). */
export function bandaImpegno(s: Impegno, c: Comuni): { titolo: string; sotto: string; banda: Banda } {
  const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!;
  const p = s.origine_id ? percorsoDi(percorsi(c.d)).get(s.origine_id) : undefined;
  const { chip } = faseImpegno(s, c.d);
  const cosa = s.fatto ? t.eti : s.tipo === 'altro' || s.tipo === 'sentire' ? 'Da fare' : `${t.eti} da fare`;
  return { titolo: s.tit, sotto: cosa,
    banda: { colore: t.colore, icona: t.icona, chip, tratto: !s.fatto, ...(s.aree[0] ? { area: `${c.aree.icona(s.aree[0])} ${c.aree.nome(s.aree[0]).split(',')[0]!}` } : {}) } };
}

function Riga({ ico, tit, sotto, dopo, onClick, cl }: { ico: string; tit: ReactNode; sotto?: ReactNode; dopo?: ReactNode; onClick?: () => void; cl?: string }) {
  const dentro = <><i aria-hidden="true">{ico}</i><span><b>{tit}</b>{sotto && <span className="im-s">{sotto}</span>}</span>{dopo ?? (onClick ? <em aria-hidden="true">›</em> : <span />)}</>;
  return onClick ? <button type="button" className={`im-r${cl ? ` ${cl}` : ''}`} onClick={onClick}>{dentro}</button> : <div className={`im-r${cl ? ` ${cl}` : ''}`}>{dentro}</div>;
}

export function SchedaImpegno({ s, c, chiudiFoglio }: { s: Impegno; c: Comuni; chiudiFoglio: () => void }) {
  const { d, esegui, modifica, puoScrivere, vai } = c;
  const [prenota, setPrenota] = useState<boolean | 'giorno'>(false);
  const [collega, setCollega] = useState(false);
  const [fatto, setFatto] = useState(false);
  /* un foglio per volta: ricetta, quando e dove, da sapere, nome, «fatto» già segnato */
  const nasceDa = [s.origine_id, ...s.anche_da].filter((x, i, a): x is string => Boolean(x) && a.indexOf(x) === i).map((id) => c.d.eventi.find((x) => x.id === id)).filter((x): x is NonNullable<typeof x> => Boolean(x));
  const [foglio, setFoglio] = useState<'ricetta' | 'sapere' | 'nome' | 'fattoGia' | 'prima' | 'dopo' | 'nasce' | 'nonsifa' | null>(null);
  const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!;
  const { fase, ev } = faseImpegno(s, d);
  const medico = s.medico_id ? d.medici.find((m) => m.id === s.medico_id) : undefined;
  const telefono = s.telefono || medico?.struttura_tel || '';
  const indirizzo = s.indirizzo || medico?.struttura_indirizzo || medico?.indirizzo || '';
  const origine = s.origine_id ? d.eventi.find((e) => e.id === s.origine_id) : undefined;
  const chiDiOrigine = origine?.medico_id ? d.medici.find((m) => m.id === origine.medico_id)?.nome : origine?.chi;
  const p = s.origine_id ? percorsoDi(percorsi(d)).get(s.origine_id) : undefined;
  const serve = s.per_id ? d.agenda.find((x) => x.id === s.per_id) : undefined;
  const prima = d.agenda.filter((x) => x.per_id === s.id);
  const nLegati = collegatiA(d, { tipo: 'impegno', id: s.id }).length, legati = nLegati > 0;
  const att = ev ? esitoAtteso(ev, d) : null;
  const esitoSt = ev && conEsitoTipo(ev.tipo) ? statoEsito(ev, d) : null;
  const conEsito = s.tipo === 'esame' || s.tipo === 'imaging';
  const prenotabile = PRENOTABILI.includes(s.tipo);
  const visitaLike = s.tipo === 'visita' || s.tipo === 'sentire';
  const lim = limitePriorita(s);
  /* il referto va sotto l'esame registrato, se c'è; tutto il resto sotto l'impegno */
  // dal pannello dell'impegno il documento va sull'impegno (ricetta, prenotazione, fattura); il referto si carica dall'esito
  const caricaDoc = () => c.nuovo(`documento::s:${s.id}`);
  const nColl = (p ? 1 : 0) + (origine ? 1 : 0) + (serve ? 1 : 0) + prima.length + (ev ? 1 : 0) + nLegati;

  /* la linea delle fasi: TUTTI i passi fino in fondo, e ognuno si tocca per farlo */
  const haRicetta = s.passaggi.some((x) => x.chiave === 'impegnativa'); // anche «non serve»: si vede e si può cambiare
  const scritto = Boolean(ev && statoEvento(ev, d).scritto);
  type Passo = { n: string; st: 'ok' | 'ora' | ''; fai?: () => void; aiuto: string };
  const passi: Passo[] = [
    ...(haRicetta ? [{ n: s.passaggi.some((x) => x.chiave === 'impegnativa' && x.stato === 'saltato') ? 'Senza ricetta' : 'Ricetta', st: fase === 'ricetta' ? 'ora' : 'ok', fai: () => setFoglio('ricetta'), aiuto: fase === 'ricetta' ? 'come l\'hai avuta' : 'vedi o cambia' } as Passo] : []),
    ...(prenotabile ? [{ n: 'Prenotato', st: fase === 'prenotare' ? 'ora' : fase === 'ricetta' ? '' : 'ok', fai: !s.fatto ? () => setPrenota(fase === 'ricetta' ? 'giorno' : true) : undefined, aiuto: s.data ? 'cambia giorno, ora, posto' : 'segna giorno, ora, posto' } as Passo] : []),
    { n: nomeFatto(s.tipo), st: s.fatto ? 'ok' : (prenotabile ? ['domani', 'oggi', 'ritardo'].includes(fase) : true) ? 'ora' : '',
      fai: !s.fatto ? (s.data || !prenotabile ? () => setFatto(true) : undefined) : () => setFoglio('fattoGia'), aiuto: s.fatto ? 'vedi o annulla' : s.data || !prenotabile ? 'segnalo quando è fatto' : 'prima va prenotato' },
    ...(conEsito
      ? [{ n: 'Esito', st: esitoSt === 'arrivato' || esitoSt === 'non_arriva' ? 'ok' : s.fatto ? 'ora' : '', fai: ev ? () => vai('storia', ev.id) : undefined, aiuto: 'vedi o carica il referto' } as Passo]
      : visitaLike ? [{ n: 'Cosa ha detto', st: scritto ? 'ok' : s.fatto ? 'ora' : '', fai: ev ? () => modifica('prescrizioni', ev.id) : undefined, aiuto: 'esami, medicine, controlli' } as Passo] : []),
  ];

  /* «Adesso»: una frase e un pulsante; sempre anche «è già fatto?» se il giorno non è ancora arrivato */
  const ora = s.ora ? ` alle ${s.ora}` : '';
  const giaFatto: [string, () => void] = [giaFattoEti(s.tipo), () => setFatto(true)];
  const adesso: { cl: string; tit: string; nota?: string; btn?: [string, () => void]; altri?: [string, () => void][] } | null =
    fase === 'ricetta' ? { cl: 'ambra', tit: 'Serve la ricetta del medico', nota: "l'impegnativa: di solito la fa il medico di base. Se hai già prenotato, segnalo pure.", btn: ['📝 Ho la ricetta', () => setFoglio('ricetta')],
      altri: [...(prenotabile ? [['📅 Ho già prenotato', () => setPrenota('giorno')] as [string, () => void]] : []), giaFatto] }
    : fase === 'prenotare' && !prenotabile ? { cl: s.entro && s.entro < oggiIso() ? 'rosso' : 'ambra',
      tit: s.entro ? `Da fare entro ${giorno(s.entro, !quest(s.entro))}` : 'Da fare',
      nota: s.tipo === 'sentire' ? 'una telefonata, un messaggio o una email al medico' : undefined,
      btn: [s.tipo === 'sentire' ? "✓ L'ho sentito" : '✓ Fatto', () => setFatto(true)], altri: [['metti un giorno', () => setPrenota(true)]] }
    : fase === 'prenotare' ? { cl: s.entro && s.entro < oggiIso() ? 'rosso' : 'ambra',
      tit: s.entro ? `Da prenotare entro ${giorno(s.entro, !quest(s.entro))}` : 'Da prenotare',
      nota: s.priorita ? `priorità ${s.priorita} sulla ricetta${lim ? `: va fatto entro il ${corto(lim)}` : ''}` : s.dove ? `${s.canale === 'privato' ? 'privatamente, ' : ''}da ${s.dove}${s.telefono ? ` · ${s.telefono}` : ''}` : s.canale === 'pubblico' ? 'al CUP, in farmacia o dal centro' : undefined,
      btn: ['📌 Ho prenotato', () => setPrenota('giorno')], altri: [...(s.telefono ? [[`📞 Chiama ${s.dove || 'il centro'}`, () => { location.href = `tel:${s.telefono.replace(/\s/g, '')}`; }] as [string, () => void]] : []),
        ...(!s.dove && puoScrivere ? [['scrivi dove e il telefono', () => setPrenota(true)] as [string, () => void]] : []), ['cambia quando', () => setPrenota(true)], giaFatto] }
    : fase === 'prenotato' ? { cl: 'verde', tit: `${prenotabile ? 'È prenotato' : 'In programma'}: ${fraQuanto(s.data)}`, nota: `mettilo nel calendario del telefono, così arriva il promemoria${s.codice ? ` · codice ${s.codice}` : ''}`,
      btn: ['📅 Aggiungi al calendario del telefono', () => ics(s)], altri: [giaFatto, ['cambia giorno o ora', () => setPrenota(true)]] }
    : fase === 'domani' ? { cl: 'ambra', tit: `Domani${ora}: prepararsi`, nota: s.preparazione ? 'guarda la preparazione e cosa portare qui sotto' : 'guarda cosa portare qui sotto',
      btn: ['📅 Aggiungi al calendario del telefono', () => ics(s)], altri: [giaFatto] }
    : fase === 'oggi' ? { cl: 'ambra', tit: `Oggi${ora}`, nota: 'quando è fatto, segnalo qui', btn: [giaFattoEti(s.tipo).replace('✓ ', '✓ ').replace(' già', ''), () => setFatto(true)] }
    : fase === 'ritardo' ? { cl: 'rosso', tit: `Era ${giorno(s.data!)}: com'è andata?`, nota: 'se è stato fatto, segnalo; se è saltato, sposta la data',
      btn: ['✓ Sì, è stato fatto', () => setFatto(true)], altri: [['sposta la data', () => setPrenota(true)]] }
    : fase === 'esito' && att ? { cl: att.ritardo ? 'rosso' : 'ambra', tit: 'Esito da ricevere', nota: testoAttesa(att), btn: ['📄 Carica il referto', () => c.nuovo(`documento:referto:e:${ev!.id}`)],
      altri: [["arrivato, niente da caricare", () => void esegui(azioni.esito(d.profilo.id, ev!.id, 'ricevuto'))]] }
    : ev && visitaLike && !scritto ? { cl: 'ambra', tit: `${s.tipo === 'sentire' ? 'Sentito il medico' : 'Visita fatta'} ${giorno(ev.data, !quest(ev.data))}: cosa ha detto?`,
      nota: 'scrivi gli esami, le medicine e i controlli che ha chiesto: diventano i prossimi passi', btn: ['✍ Scrivi cosa ha detto il medico', () => modifica('prescrizioni', ev.id)] }
    : ev && esitoSt === 'non_arriva' ? { cl: 'verde', tit: "L'esito non arriverà", nota: 'segnato così; se invece arriva, caricalo nell\'esame', btn: ["📄 Apri l'esame", () => vai('storia', ev.id)] }
    : ev && esitoSt === 'sconosciuto' ? { cl: 'ambra', tit: "C'è il referto?", nota: "è passato molto tempo e qui non c'è niente: se ce l'hai caricalo, se non arriverà segnalo",
      btn: ['📄 Carica il referto', () => c.nuovo(`documento:referto:e:${ev.id}`)], altri: [["apri l'esame", () => vai('storia', ev.id)]] }
    : ev ? { cl: 'verde', tit: `Fatto ${giorno(ev.data, !quest(ev.data))}`,
      nota: conEsito ? "c'è l'esito: lo trovi nell'esame" : visitaLike ? `cosa ha detto e i prossimi passi sono ${parole(s.tipo).nel}` : "è nell'archivio",
      btn: [conEsito ? "📄 Apri l'esame" : visitaLike ? '📄 Apri la visita' : '📄 Apri', () => vai('storia', ev.id)] }
    : { cl: 'verde', tit: s.fatto_il && s.fatto_il <= oggiIso() ? `Fatto ${giorno(s.fatto_il, !quest(s.fatto_il))}` : 'Fatto' };

  /* da portare: una riga per cosa, «✓ » davanti = già preso */
  const righePorta = s.porta.split(/\n|;|,(?![^(]*\))/).map((x) => x.trim()).filter(Boolean);
  const spunta = (i: number) => {
    const nuove = righePorta.map((x, j) => (j !== i ? x : x.startsWith('✓ ') ? x.slice(2) : `✓ ${x}`));
    void esegui(azioni.modifica('agenda', s.id, { porta: nuove.join('\n') }));
  };
  const nreScaduta = s.nre_scade ? s.nre_scade < oggiIso() : false;

  if (s.non_si_fa) return <SchedaNonSiFa s={s} c={c} />;
  return (
    <div className="im" style={{ ['--t' as string]: t.colore }}>
      <ol className="im-fasi" aria-label="A che punto è">
        {passi.map((x) => <li key={x.n} className={x.st}>
          <button type="button" disabled={!puoScrivere || !x.fai} onClick={x.fai} title={x.aiuto}><i aria-hidden="true">{x.st === 'ok' ? '✓' : ''}</i>{x.n}</button></li>)}
      </ol>

      {s.data && !s.fatto && (
        <div className="im-quando">
          <span className="im-cal" aria-hidden="true"><small>{new Date(`${s.data}T12:00:00`).toLocaleDateString('it-IT', { month: 'short' })}</small><b>{Number(s.data.slice(8, 10))}</b>
            <span>{new Date(`${s.data}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'short' })}</span></span>
          <button type="button" className="im-q" disabled={!puoScrivere} onClick={() => setPrenota(true)} aria-label="Cambia giorno, ora o posto">
            <small className="im-q-eti">{prenotabile ? 'Appuntamento' : 'In programma'}</small>
            <b>{gg(s.data) === 0 ? 'Oggi' : gg(s.data) === 1 ? 'Domani' : giorno(s.data, !quest(s.data))}{ora}</b>
            {s.dove && <span>{s.dove}</span>}
            {(indirizzo || telefono) && <span className="im-q-az">
              {indirizzo && <a onClick={(e) => e.stopPropagation()} href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(indirizzo)}`} target="_blank" rel="noreferrer">🗺 {indirizzo}</a>}
              {telefono && <a href={`tel:${telefono.replace(/\s/g, '')}`} onClick={(e) => e.stopPropagation()}>☎ {telefono}</a>}</span>}
          </button>
          {puoScrivere && <button type="button" className="im-mod" onClick={() => setPrenota(true)} aria-label="Cambia giorno, ora o posto">✎</button>}
        </div>
      )}

      {adesso && (
        <div className={`im-adesso ${adesso.cl}`}>
          <small>{adesso.cl === 'verde' ? 'Prossimo passo' : 'Adesso'}</small><b>{adesso.tit}</b>{adesso.nota && <span>{adesso.nota}</span>}
          {puoScrivere && adesso.btn && <button type="button" className="im-btn" onClick={adesso.btn[1]}>{adesso.btn[0]}</button>}
          {puoScrivere && adesso.altri?.map(([n, f]) => <button key={n} type="button" className="tf-link im-altro" onClick={f}>{n}</button>)}
        </div>
      )}

      {!s.fatto && (s.preparazione || righePorta.length > 0 || s.note || s.domande || s.accompagna || s.nre || s.codice || s.costo_cent !== null || medico) && (
        <Parte ico="ℹ️" tit="Da sapere" col="var(--visita)" max={4} azione={puoScrivere ? ['✎ Cambia', () => setFoglio('sapere')] : null}
          voci={[
            ...(s.preparazione ? [<Riga key="prep" ico="🍽️" tit="Preparazione" sotto={s.preparazione} cl="forte" />] : []),
            ...(righePorta.length > 0 ? [<div key="porta" className="im-porta"><span className="im-porta-t">🎒 Da portare</span>
              {righePorta.map((x, i) => { const si = x.startsWith('✓ '); return (
                <button key={i} type="button" className={`im-check${si ? ' si' : ''}`} role="checkbox" aria-checked={si} disabled={!puoScrivere} onClick={() => spunta(i)}>
                  <i aria-hidden="true">{si ? '✓' : ''}</i>{si ? x.slice(2) : x}</button>); })}</div>] : []),
            ...(s.note ? [<Riga key="note" ico="🩺" tit="Perché" sotto={s.note} />] : []),
            ...(s.domande ? [<Riga key="dom" ico="❓" tit="Domande da fare" sotto={s.domande} cl="intero" />] : []),
            ...(s.accompagna ? [<Riga key="acc" ico="🚗" tit="Chi accompagna" sotto={s.accompagna} />] : []),
            ...(medico ? [<Riga key="med" ico="👨‍⚕️" tit={medico.nome} sotto={[medico.specialita, medico.struttura].filter(Boolean).join(' · ') || undefined}
              dopo={medico.cell || medico.tel ? <a className="im-tel" href={`tel:${(medico.cell || medico.tel).replace(/\s/g, '')}`} onClick={(e) => e.stopPropagation()}>☎</a> : undefined} />] : []),
            ...(s.nre ? [<Riga key="nre" ico="🧾" tit={`Ricetta ${s.nre}`} sotto={s.nre_scade ? <span className={nreScaduta ? 'im-rosso' : undefined}>{nreScaduta ? 'scaduta il' : 'vale fino al'} {corto(s.nre_scade)}</span> : undefined} />] : []),
            ...(s.codice ? [<Riga key="cod" ico="🎫" tit={`Codice prenotazione ${s.codice}`} />] : []),
            ...(s.costo_cent !== null ? [<Riga key="costo" ico="💶" tit={`Costo ${euro(s.costo_cent)}`} sotto={s.canale === 'privato' ? 'privato' : s.canale === 'pubblico' ? 'ticket, servizio pubblico' : undefined} />] : []),
          ]} />
      )}

      {conEsito && origine && fase !== 'fatto' && (
        <section className="im-sez"><h3>Poi</h3>
          <Riga ico="↪" tit={`Porta l'esito a ${chiDiOrigine || 'chi l\'ha chiesto'}`} sotto={`l'aveva chiesto in «${origine.tit}» del ${corto(origine.data)}`} />
        </section>
      )}

      {(p || origine || serve || prima.length > 0 || ev || legati || puoScrivere) && (
        <Parte ico="🧭" tit="Da dove nasce, dove porta" col="var(--imaging)" n={nColl} azione={puoScrivere ? ['Cambia', () => setFoglio('nasce')] : null} max={4}
          vuoto="Da nessun passo."
          voci={[
            ...(origine ? [<Riga key="o" ico={TIPI_EVENTO[origine.tipo]?.icona ?? '•'} tit={`Nasce da: ${origine.tit}`} sotto={`${corto(origine.data)}${chiDiOrigine ? ` · ${chiDiOrigine}` : ''}`} onClick={() => vai('storia', origine.id)} />] : []),
            ...prima.map((x) => <Riga key={x.id} ico="⬅" tit={`Da fare prima: ${x.tit}`} sotto={x.fatto ? 'fatto' : x.data ? corto(x.data) : 'da prenotare'} onClick={() => vai('agenda', x.id)} />),
            ...(serve ? [<Riga key="s" ico="➡" tit={`Serve per: ${serve.tit}`} sotto={serve.data ? corto(serve.data) : 'da prenotare'} onClick={() => vai('agenda', serve.id)} />] : []),
            ...(ev ? [<Riga key="ev" ico={TIPI_EVENTO[ev.tipo]?.icona ?? '•'} tit={maiusc(parole(s.tipo).reg)} sotto={`${ev.tit} · ${corto(ev.data)}`} onClick={() => vai('storia', ev.id)} />] : []),
            ...(legati ? [<CollegatoA key="l" x={{ tipo: 'impegno', id: s.id }} c={c} soloElenco />] : []),
          ]}>
          {p && <button type="button" className="pt-tutti sx" onClick={() => vai('percorso', p.radice.id)}>Percorso «{nomeDi(p, d)}» ›</button>}
        </Parte>
      )}

      {(s.allegati.length > 0 || puoScrivere) && <Parte ico="📎" tit="Documenti" col="var(--nota)" n={s.allegati.length} azione={puoScrivere ? ['＋ Carica', caricaDoc] : null}
        vuoto="Nessuno ancora: impegnativa, prenotazione, referto." voci={s.allegati.map((a) => <LinkDoc key={a.id} a={a} className="dt-doc" />)} />}

      {/* modificare: una riga per cosa, con quello che c'è adesso; niente pulsanti sparsi */}
      {puoScrivere && <ApriFoglio ico="✎" tit="Correggi o altro" sotto="nome, ricetta, cose da fare prima o dopo, è saltato">
        <section className="im-sez"><h3>Correggi</h3>
          {!s.fatto && <Riga ico="📅" tit="Giorno, ora, posto" sotto={s.data ? [corto(s.data), s.ora && `ore ${s.ora}`, s.dove].filter(Boolean).join(' · ') : 'non ancora prenotato'} onClick={() => setPrenota(true)} />}
          <Riga ico="↪" tit="Da dove nasce" sotto={nasceDa.length ? nasceDa.map((x) => `${x.tit || TIPI_EVENTO[x.tipo]?.eti}, ${corto(x.data)}`).join(' + ') : 'da nessun passo'} onClick={() => setFoglio('nasce')} />
          <Riga ico="🏷" tit="Nome e tipo" sotto={`${s.tit} · ${t.eti}`} onClick={() => setFoglio('nome')} />
          <Riga ico="ℹ️" tit="Da sapere" sotto="preparazione, cosa portare, perché, domande, chi accompagna, costo" onClick={() => setFoglio('sapere')} />
          {haRicetta && <Riga ico="🧾" tit="La ricetta" sotto={s.nre ? `NRE ${s.nre}` : s.passaggi.some((x) => x.chiave === 'impegnativa' && x.stato === 'saltato') ? 'non serve' : fase === 'ricetta' ? 'non ancora avuta' : 'avuta'} onClick={() => setFoglio('ricetta')} />}
        </section>
        <section className="im-sez"><h3>Aggiungi</h3>
          <Riga ico="📎" tit="Un documento" sotto="foto o PDF: impegnativa, prenotazione, referto, fattura" onClick={caricaDoc} />
          {!s.fatto && <Riga ico="⬅" tit="Una cosa da fare prima" sotto="esami da portare, una ricetta da chiedere, una medicina da sospendere…" onClick={() => setFoglio('prima')} />}
          <Riga ico="➡" tit="Una cosa da fare dopo" sotto="ritirare il referto, portarlo al medico, un controllo…" onClick={() => setFoglio('dopo')} />
          <Riga ico="🔗" tit="Un collegamento" sotto="a un documento, una medicina o una visita che c'è già" onClick={() => setCollega(true)} />
          {!s.fatto && <Riga ico="🖨" tit="Il foglio da portare" sotto="da stampare: dove, quando, cosa portare, domande" onClick={() => c.nuovo(`foglio:${s.id}`)} />}
        </section>
        <section className="im-sez"><h3>Se è cambiato qualcosa</h3>
          {!s.fatto && s.data && <Riga ico="✕" tit="L'appuntamento è saltato" sotto="togli la data: torna da prenotare" onClick={() => void esegui(azioni.sfissa(s.id))} />}
          {s.fatto && <Riga ico="↩" tit="Non è stato fatto" sotto="rimettilo da fare" onClick={() => setFoglio('fattoGia')} />}
          {!s.fatto && <Riga ico="⊘" tit="Non si farà più" sotto="resta nello storico, barrato, con il motivo (non si cancella)" onClick={() => setFoglio('nonsifa')} />}
          <Riga ico="🗑" tit="Elimina" sotto="solo se è stato inserito per errore: non si può annullare" onClick={() => {
            void chiedi(`Eliminare «${s.tit}»?`, 'Non si può annullare. Usalo solo per una cosa inserita per errore; se non si farà più, scegli «Non si farà più»: resta nello storico.', { si: 'Elimina', rosso: true, alternativa: s.fatto ? undefined : ['⊘ Non si farà più', () => setFoglio('nonsifa')] })
              .then((ok) => { if (ok) void esegui(azioni.elimina('agenda', s.id)); });
          }} />
        </section>
        {(s.passaggi.length > 0 || !s.fatto) && <section className="im-sez"><h3>Tutti i passi, uno per uno</h3><div className="im-det-sez"><Passaggi s={s} c={c} prenota={() => setPrenota(true)} chiudi={() => setFatto(true)} soloElenco /></div></section>}
        <button type="button" className="tf-link im-tutto" onClick={() => modifica('agenda', s.id)}>oppure apri il modulo con tutti i campi insieme</button>
      </ApriFoglio>}
      {collega && <CollegaA x={{ tipo: 'impegno', id: s.id }} c={c} propri={s.allegati.map((a) => `documento:${a.id}`)} chiudi={() => setCollega(false)} />}

      {prenota && <FoglioPrenotato s={s} c={c} prenota={prenota === 'giorno'} chiudi={() => setPrenota(false)} />}
      {fatto && <FoglioFatto s={s} c={c} chiudi={() => setFatto(false)} />}
      {foglio === 'ricetta' && <FoglioRicetta s={s} c={c} chiudi={() => setFoglio(null)} />}
      {foglio === 'sapere' && <FoglioSapere s={s} c={c} chiudi={() => setFoglio(null)} />}
      {foglio === 'nome' && <FoglioNome s={s} c={c} chiudi={() => setFoglio(null)} />}
      {foglio === 'nasce' && <FoglioNasceDa d={c.d} titolo={`Da dove nasce «${s.tit}»?`} ora={nasceDa.map((x) => x.id)} escludi={null} data={null} primo={p?.radice.id ?? null}
        chiudi={() => setFoglio(null)} salva={(o) => void esegui(azioni.modifica('agenda', s.id, { origine_id: o[0] ?? null, anche_da: o.slice(1) }))} />}
      {(foglio === 'prima' || foglio === 'dopo') && <FoglioPrimaDopo s={s} c={c} quando={foglio} chiudi={() => setFoglio(null)} />}
      {foglio === 'nonsifa' && <FoglioNonSiFa s={s} c={c} chiudi={() => setFoglio(null)} />}
      {foglio === 'fattoGia' && <FoglioGiaFatto s={s} ev={ev} c={c} chiudi={() => setFoglio(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ fogli
   Ogni foglio chiede solo cio' che serve a quel passo, controlla che ci sia prima di salvare, e
   permette di tornare indietro (annullare il passo già segnato). */

const err = (m: string) => <p className="im-err" role="alert">{m}</p>;

/* tra quanto, a partire da oggi */
const traMesi = (m: number) => { const x = new Date(`${oggiIso()}T12:00:00`); x.setMonth(x.getMonth() + m); return x.toISOString().slice(0, 10); };

/**
 * Quando e dove, in un solo foglio e senza intoppi (12/12/2026, feedback di Francesco): si sceglie com'è
 * adesso — prenotato con il suo giorno, da prenotare entro una data, da prenotare senza scadenza — e si
 * può passare da uno all'altro in entrambi i sensi. Il posto e il telefono si scrivono in ogni caso e non
 * sono mai obbligatori.
 */
export function FoglioPrenotato({ s, c, chiudi, prenota }: { s: Impegno; c: Comuni; chiudi: () => void; prenota?: boolean }) {
  const prenotabile = PRENOTABILI.includes(s.tipo);
  const [modo, setModo] = useState<'giorno' | 'entro' | 'libero'>(s.data || prenota ? 'giorno' : s.entro ? 'entro' : prenotabile ? 'libero' : 'giorno');
  const [entro, setEntro] = useState(s.entro ?? '');
  const [errore, setErrore] = useState<string>();
  const [lavoro, setLavoro] = useState(false);
  const { fatto } = parole(s.tipo);
  async function salva(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? '').trim();
    const altro = { dove: v('dove'), indirizzo: v('indirizzo'), telefono: v('telefono'), codice: v('codice') };
    setErrore(undefined);
    if (modo === 'giorno') {
      if (!v('data')) { setErrore('Scegli il giorno, oppure segna che è ancora da prenotare.'); return; }
      if (v('data') < oggiIso()) { setErrore(`Quel giorno è già passato. Se è stat${fatto === 'fatta' ? 'a' : 'o'} ${fatto}, usa «${giaFattoEti(s.tipo)}»; se è stato spostato, metti il giorno nuovo.`); return; }
      if (v('ora') && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v('ora'))) { setErrore('L\'ora va scritta come 08:30.'); return; }
    }
    setLavoro(true);
    try {
      if (modo === 'giorno') await azioni.fissa(s.id, v('data'), v('ora'), prenotabile ? altro : undefined);
      else {
        if (s.data) await azioni.sfissa(s.id);
        await azioni.modifica('agenda', s.id, { entro: modo === 'entro' && entro ? entro : null, ...(prenotabile ? altro : {}) });
      }
      await c.esegui(Promise.resolve());
      chiudi();
    } catch (x) { setErrore(messaggio(x)); } finally { setLavoro(false); }
  }
  const eti = prenotabile ? ['📅 Prenotato', '⏳ Da prenotare'] : ['📅 Un giorno', '⏳ Senza giorno'];
  return (
    <FoglioBasso titolo={`Quando${prenotabile ? ' e dove' : ''}: ${s.tit}`} chiudi={chiudi}>
      <form className="im-form" onSubmit={(e) => void salva(e)} noValidate>
        <div className="qd-modi" role="radiogroup" aria-label="Com'è adesso">
          <button type="button" role="radio" aria-checked={modo === 'giorno'} className={modo === 'giorno' ? 'on' : undefined} onClick={() => setModo('giorno')}>{eti[0]}</button>
          <button type="button" role="radio" aria-checked={modo !== 'giorno'} className={modo !== 'giorno' ? 'on' : undefined} onClick={() => setModo(entro ? 'entro' : 'libero')}>{eti[1]}</button>
        </div>
        {modo === 'giorno' && <div className="im-due"><label>Che giorno<input type="date" name="data" min={oggiIso()} defaultValue={s.data ?? ''} /></label>
          <label>A che ora<input type="time" name="ora" defaultValue={s.ora} /></label></div>}
        {modo !== 'giorno' && <div className="qd-entro">
          <label>{prenotabile ? 'Da prenotare entro' : 'Da fare entro'} <small>(se c'è una scadenza)</small>
            <input type="date" value={entro} onChange={(e) => { setEntro(e.target.value); setModo(e.target.value ? 'entro' : 'libero'); }} /></label>
          <p className="qd-veloci">
            {([[1, 'fra 1 mese'], [3, '3 mesi'], [6, '6 mesi'], [12, '1 anno']] as const).map(([m, t]) => {
              const g = traMesi(m); return <button key={g} type="button" className={entro === g ? 'on' : undefined} onClick={() => { setModo('entro'); setEntro(g); }}>{t}</button>; })}
            {entro && <button type="button" onClick={() => { setModo('libero'); setEntro(''); }}>togli la scadenza</button>}
          </p>
        </div>}
        {prenotabile && <>
          <label>Dove (se lo sai)<input name="dove" defaultValue={s.dove} placeholder="es. Centro oculistico Rossi" /></label>
          <div className="im-due"><label>Telefono del posto<input name="telefono" type="tel" defaultValue={s.telefono} /></label>
            <label>Indirizzo<input name="indirizzo" defaultValue={s.indirizzo} placeholder="via e città" /></label></div>
          {modo === 'giorno' && <label>Codice prenotazione<input name="codice" defaultValue={s.codice} placeholder="facoltativo" /></label>}
        </>}
        {errore && err(errore)}
        <button className="im-btn" disabled={lavoro}>{lavoro ? 'Salvo…' : 'Salva'}</button>
      </form>
    </FoglioBasso>
  );
}

/** La ricetta (impegnativa): elettronica con il numero, su carta/foto da caricare, oppure non serve. Si può tornare indietro. */
function FoglioRicetta({ s, c, chiudi }: { s: Impegno; c: Comuni; chiudi: () => void }) {
  const p = s.passaggi.find((x) => x.chiave === 'impegnativa');
  const [come, setCome] = useState<'nre' | 'carta' | 'no' | null>(s.nre ? 'nre' : p?.stato === 'saltato' ? 'no' : p?.stato === 'fatto' ? 'carta' : null);
  const [errore, setErrore] = useState<string>();
  const medici = c.d.medici;
  async function salva(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!p) { chiudi(); return; }
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? '').trim();
    if (!come) { setErrore('Scegli come l\'hai avuta (o se non serve).'); return; }
    if (come === 'nre') {
      /* il numero NON è obbligatorio (prova del 13/12: chi prenota al telefono non ce l'ha sottomano): si aggiunge dopo */
      const nre = v('nre').replace(/\s+/g, ' ').trim();
      if (nre && nre.replace(/\s/g, '').length < 6) { setErrore('Il numero della ricetta (NRE) sembra troppo corto: controllalo, oppure lascialo vuoto e aggiungilo dopo.'); return; }
      await c.esegui(azioni.modifica('agenda', s.id, { nre, nre_scade: v('scade') || null }));
      await c.esegui(azioni.passaggio(p.id, { stato: 'fatto', fatto_il: oggiIso(), medico_id: v('medico') || null }));
    } else if (come === 'carta') {
      // la foto o il PDF: caricandola il passaggio si spunta da solo
      chiudi(); c.nuovo(`documento:impegnativa:s:${s.id}`); return;
    } else {
      await c.esegui(azioni.passaggio(p.id, { stato: 'saltato' }));
    }
    chiudi();
  }
  return (
    <FoglioBasso titolo="La ricetta del medico" chiudi={chiudi}>
      <form className="im-form" onSubmit={(e) => void salva(e)} noValidate>
        <Modifichi di={s.tit} cosa="la ricetta (impegnativa): come l'hai avuta" />
        <div className="im-scelte" role="radiogroup">
          {([['nre', '📱', 'Ricetta elettronica', 'ho il numero (NRE), per messaggio o sul promemoria'], ['carta', '📄', 'Su carta o in foto', 'la carico qui: foto o PDF'],
            ['no', '🚫', 'Non serve', 'privato, o prenotabile senza ricetta']] as const).map(([k, ico, t, sotto]) => (
            <button key={k} type="button" role="radio" aria-checked={come === k} className={`im-scelta${come === k ? ' on' : ''}`} onClick={() => { setCome(k); setErrore(undefined); }}>
              <span aria-hidden="true">{ico}</span><span><b>{t}</b><small>{sotto}</small></span></button>))}
        </div>
        {come === 'nre' && <>
          <label>Numero della ricetta (NRE), se ce l'hai sottomano<input name="nre" defaultValue={s.nre} placeholder="es. 0801A4 12345" autoComplete="off" /></label>
          <div className="im-due"><label>Vale fino al<input type="date" name="scade" defaultValue={s.nre_scade ?? ''} /></label>
            <label>Chi l'ha fatta<MedicoInForm iniziale={p?.medico_id ?? ''} medici={medici} personaId={c.personaId} /></label></div>
        </>}
        {errore && err(errore)}
        <button className="im-btn">{come === 'carta' ? '📎 Carica la foto o il PDF' : 'Salva'}</button>
        {p && p.stato !== 'da_fare' && !s.data && <button type="button" className="tf-link im-indietro" onClick={() => { void c.esegui(Promise.all([azioni.passaggio(p.id, { stato: 'da_fare' }), ...(s.nre || s.nre_scade ? [azioni.modifica('agenda', s.id, { nre: '', nre_scade: null })] : [])])); chiudi(); }}>↩ non ce l'ho ancora (torna indietro)</button>}
      </form>
    </FoglioBasso>
  );
}

/** Da sapere: preparazione, cosa portare (una per riga), perché, domande, chi accompagna, costo. */
export function FoglioSapere({ s, c, chiudi }: { s: Impegno; c: Comuni; chiudi: () => void }) {
  const [errore, setErrore] = useState<string>();
  async function salva(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? '').trim();
    // euro all'italiana: 36,15 · 1.000,50 · 1000 (niente notazioni strane come 1e3)
    const c0 = v('costo').replace(/\s|€/g, '');
    const euro = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(c0) ? c0.replace(/\./g, '').replace(',', '.')
      : /^\d+([.,]\d{1,2})?$/.test(c0) ? c0.replace(',', '.') : c0 ? 'x' : '';
    if (euro && !(Number(euro) >= 0)) { setErrore('Il costo va scritto in euro, per esempio 36,15 o 1.000,50.'); return; }
    // le cose già spuntate restano spuntate (si riconoscono dal testo)
    const spuntate = new Set(s.porta.split(/\n|;|,(?![^(]*\))/).map((x) => x.trim()).filter((x) => x.startsWith('✓ ')).map((x) => x.slice(2)));
    const porta = v('porta').split('\n').map((x) => x.trim().replace(/^✓ /, '')).filter(Boolean).map((x) => (spuntate.has(x) ? `✓ ${x}` : x)).join('\n');
    await c.esegui(azioni.modifica('agenda', s.id, { preparazione: v('preparazione'), porta, note: v('note'), domande: v('domande'), accompagna: v('accompagna'),
      costo_cent: euro ? Math.round(Number(euro) * 100) : null }));
    chiudi();
  }
  return (
    <FoglioBasso titolo="Da sapere" chiudi={chiudi}>
      <form className="im-form" onSubmit={(e) => void salva(e)} noValidate>
        <Modifichi di={s.tit} cosa="le cose da sapere" solo="preparazione, cosa portare, perché, domande, chi accompagna e costo" />
        <label>Preparazione<textarea name="preparazione" rows={2} defaultValue={s.preparazione} placeholder="digiuno, farmaci da sospendere… come scritto dal medico o dal centro" /></label>
        <label>Da portare (una cosa per riga)<textarea name="porta" rows={3} defaultValue={s.porta.split(/\n|;|,(?![^(]*\))/).map((x) => x.trim().replace(/^✓ /, '')).filter(Boolean).join('\n')} placeholder={'Tessera sanitaria\nImpegnativa'} /></label>
        <label>Perché si fa<textarea name="note" rows={2} defaultValue={s.note} /></label>
        <label>Domande da fare<textarea name="domande" rows={2} defaultValue={s.domande} /></label>
        <div className="im-due"><label>Chi accompagna<input name="accompagna" defaultValue={s.accompagna} placeholder="es. Marco, alle 7:45" /></label>
          <label>Costo in euro<input name="costo" inputMode="decimal" defaultValue={s.costo_cent !== null ? (s.costo_cent / 100).toFixed(2).replace('.', ',') : ''} placeholder="es. 36,15" /></label></div>
        {errore && err(errore)}
        <button className="im-btn">Salva</button>
      </form>
    </FoglioBasso>
  );
}

/* i tipi di cosa da fare, detti come li direbbe una persona */
const COSE: [string, string, string, string][] = [
  ['esame', '🧪', 'Un esame', 'del sangue, delle urine, un elettrocardiogramma…'],
  ['imaging', '🩻', 'Un esame per immagini', 'ecografia, radiografia, risonanza, TAC…'],
  ['visita', '🩺', 'Una visita', 'un controllo, uno specialista'],
  ['sentire', '📞', 'Sentire il medico', 'telefonata, messaggio o email: per dargli i risultati, chiedere…'],
  ['terapia', '💊', 'Una medicina', 'da iniziare, sospendere o cambiare'],
  ['certificato', '📑', 'Un documento', 'una ricetta da chiedere, un certificato, una pratica'],
  ['vaccino', '💉', 'Un vaccino', ''],
  ['altro', '📌', 'Altro', 'una telefonata, ritirare un referto…'],
];

/**
 * «Una cosa da fare prima» (gli esami da portare alla visita) o «dopo» (ritirare il referto, un
 * controllo): che cosa, che tipo, entro quando. Prima: legata a questo impegno («serve per»), entro il
 * giorno dell'appuntamento. Dopo: nello stesso percorso e collegata a questo, non prima dell'appuntamento.
 */
function FoglioPrimaDopo({ s, c, quando, chiudi }: { s: Impegno; c: Comuni; quando: 'prima' | 'dopo'; chiudi: () => void }) {
  const [errore, setErrore] = useState<string>();
  const [tipo, setTipo] = useState<string | null>(null);
  const prima = quando === 'prima';
  const oggi = oggiIso();
  const vigilia = s.data ? new Date(Date.parse(`${s.data}T12:00:00`) - 86400000).toISOString().slice(0, 10) : '';
  const minimo = !prima && s.data && s.data > oggi ? s.data : oggi;
  async function salva(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? '').trim();
    if (!tipo) { setErrore('Scegli che cosa è.'); return; }
    if (!v('tit')) { setErrore(prima ? 'Scrivi che cosa va fatto prima, per esempio «Esami del sangue».' : 'Scrivi che cosa va fatto dopo, per esempio «Ritirare il referto».'); return; }
    if (v('entro') && v('entro') < oggi) { setErrore('La data è già passata: metti un giorno da oggi in avanti.'); return; }
    if (prima && v('entro') && s.data && v('entro') > s.data) { setErrore(`Deve essere pronto prima di ${giorno(s.data)}: metti una data entro quel giorno.`); return; }
    if (!prima && v('entro') && s.data && v('entro') < s.data) { setErrore(`Viene dopo ${giorno(s.data)}: metti una data da quel giorno in poi.`); return; }
    try {
      const nuovo = Impegno.parse(await azioni.nuovo(c.d.profilo.id, 'agenda', { tit: v('tit'), tipo, entro: v('entro') || null,
        per_id: prima ? s.id : null, origine_id: s.origine_id, aree: s.aree }));
      if (!prima) await azioni.collegaA(c.d.profilo.id, { tipo: 'impegno', id: s.id }, { tipo: 'impegno', id: nuovo.id });
      await c.esegui(Promise.resolve());
      chiudi();
    } catch (x) { setErrore(messaggio(x)); }
  }
  return (
    <FoglioBasso titolo={prima ? 'Una cosa da fare prima' : 'Una cosa da fare dopo'} chiudi={chiudi}>
      <form className="im-form" onSubmit={(e) => void salva(e)} noValidate>
        <p className="tf-foglio-sotto">{prima ? 'Prima di' : 'Dopo'} <b>«{s.tit}»</b>{s.data ? ` (${giorno(s.data)})` : ''}: comparirà in agenda e nel percorso, collegata a questo.</p>
        <span className="tf-lab">Che cos'è *</span>
        <div className="im-scelte tipi" role="radiogroup">
          {COSE.map(([k, ico, t, sotto]) => (
            <button key={k} type="button" role="radio" aria-checked={tipo === k} className={`im-scelta${tipo === k ? ' on' : ''}`} onClick={() => { setTipo(k); setErrore(undefined); const t = document.querySelector<HTMLInputElement>('.tf-foglio input[name=tit]'); if (k === 'sentire' && t && !t.value) t.value = 'Sentire il medico'; }}>
              <span aria-hidden="true">{ico}</span><span><b>{t}</b>{sotto && <small>{sotto}</small>}</span></button>))}
        </div>
        <label>Che cosa, in breve *<input name="tit" placeholder={prima ? 'es. Esami del sangue, chiedere la ricetta…' : 'es. Ritirare il referto, controllo tra 3 mesi…'} /></label>
        <label>{prima ? 'Entro il' : 'Verso il'}<input type="date" name="entro" min={minimo} max={prima ? s.data ?? undefined : undefined} defaultValue={prima && vigilia >= oggi ? vigilia : ''} /></label>
        {errore && err(errore)}
        <button className="im-btn">Aggiungi</button>
      </form>
    </FoglioBasso>
  );
}

/** Nome e tipo: il nome non può restare vuoto. */
function FoglioNome({ s, c, chiudi }: { s: Impegno; c: Comuni; chiudi: () => void }) {
  const [errore, setErrore] = useState<string>();
  async function salva(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const tit = String(f.get('tit') ?? '').trim();
    if (!tit) { setErrore('Serve un nome, per esempio «Ecocardiogramma».'); return; }
    await c.esegui(azioni.modifica('agenda', s.id, { tit, tipo: String(f.get('tipo')) }));
    chiudi();
  }
  return (
    <FoglioBasso titolo="Nome e tipo" chiudi={chiudi}>
      <form className="im-form" onSubmit={(e) => void salva(e)} noValidate>
        <Modifichi di={s.tit} cosa="il nome e il tipo" solo="come si chiama e che cos'è" />
        <label>Come si chiama *<input name="tit" defaultValue={s.tit} /></label>
        <label>Che cos'è<select name="tipo" defaultValue={s.tipo}>{TIPI_IMPEGNO.map((t) => <option key={t} value={t}>{TIPI_EVENTO[t]?.eti ?? t}</option>)}</select></label>
        {errore && err(errore)}
        <button className="im-btn">Salva</button>
      </form>
    </FoglioBasso>
  );
}

/** Un passo «fatto» già segnato: si apre, oppure si torna indietro. */
function FoglioGiaFatto({ s, ev, c, chiudi }: { s: Impegno; ev: Evento | null; c: Comuni; chiudi: () => void }) {
  const [errore, setErrore] = useState<string>();
  const { reg, fatto } = parole(s.tipo);
  async function indietro() {
    setErrore(undefined);
    try { await azioni.nonFatto(s); await c.esegui(Promise.resolve()); chiudi(); } catch (x) { setErrore(messaggio(x)); }
  }
  return (
    <FoglioBasso titolo={nomeFatto(s.tipo)} chiudi={chiudi}>
      <div className="im-form">
        <Modifichi di={s.tit} cosa={`se è stat${fatto === 'fatta' ? 'a' : 'o'} ${fatto} davvero${ev ? ` (segnato ${giorno(ev.data, !quest(ev.data))})` : ''}`} />
        {ev && <button type="button" className="im-btn" onClick={() => { chiudi(); c.vai('storia', ev.id); }}>Apri {reg}: lì correggi giorno, posto, testo</button>}
        {c.puoScrivere && <button type="button" className="tf-link im-indietro" onClick={() => void indietro()}>↩ non è stat{fatto === 'fatta' ? 'a' : 'o'} {fatto}: rimetti da fare</button>}
        {errore && err(errore)}
        {errore && ev && <p className="im-nota">Se invece è giusto che sia fatto ma qualcosa è sbagliato, apri {reg} qui sopra e correggi da lì.</p>}
        {ev && c.puoScrivere && <button type="button" className="tf-link im-indietro" onClick={() => { void c.esegui(azioni.scollegaImpegno(s.id)).then(chiudi); }}>
          ⛓ è collegat{fatto === 'fatta' ? 'a' : 'o'} alla registrazione sbagliata: scollega (la registrazione resta nell'archivio, questo torna da fare)</button>}
        {!errore && ev && <p className="im-nota">Tornando indietro, anche {reg} si toglie dall'archivio. Se c'è già qualcosa di suo (testo, valori, documenti, passi nati) non si tocca, e qui ti dico cosa.</p>}
      </div>
    </FoglioBasso>
  );
}

/** Il medico dentro un form che si legge con FormData: campo nascosto «medico» e la scelta aperta (13/12/2026). */
function MedicoInForm({ iniziale, medici, personaId }: { iniziale: string; medici: { id: string; nome: string; specialita: string }[]; personaId: string }) {
  const [v, setV] = useState(iniziale);
  return <><input type="hidden" name="medico" value={v} /><SceltaMedico val={v} cambia={setV} medici={medici} personaId={personaId} vuoto="—" /></>;
}
