/*
 * Il pannello di una visita o di un esame DA FARE, pensato per chi apre e non sa niente:
 *   testata a banda (colore, icona, titolo, stato in un'etichetta)
 *   → la linea delle fasi (ricetta → prenotato → fatto → esito)
 *   → «quando e dove» (giorno grande, ora, posto, mappa, telefono)
 *   → «Adesso»: una frase e UN pulsante, secondo la fase
 *   → prepararsi (la cartellina da spuntare e aprire, preparazione, domande, perché, chi accompagna, ricetta, costo)
 *   → poi, collegato a, documenti
 *   → dettagli chiusi (passaggi per esteso, aree, comandi di modifica).
 * Vedi doc 10 (mappatura dei pannelli), sezione 2a. Regola 5: solo organizzazione.
 */
import { useState, type ReactNode } from 'react';
import { Impegno, type Evento } from '@quadro/shared';
import { TIPI_EVENTO, corto, euro, fraQuanto, gg, oggiIso, cortoEv, delEv, daFissare } from './comuni';
import { NEI_TOLTI } from './elimina';
import { azioni } from './dati';
import { messaggio } from '../api';
import type { Comuni } from './Quadro';
import type { Banda } from './Pannello';
import { SchedaNonSiFa } from './NonSiFa';
import { chiedi } from './Conferma';
import { FoglioBasso } from './Telefono';
import { daFare, DoveSta, Fondo, nodoEvento, nodoImpegno } from './Scheda';
import { esitoAtteso, testoAttesa } from './Esito';
import { Passaggi, limitePriorita } from './Passaggi';
import { ics } from './Agenda';
import { LaCartellina } from './Prepararsi';
import { CollegaA, CollegatoA, collegatiA } from './Legami';
import { ApriFoglio, Modifichi } from './Apri';
import { Parte } from './Parti';
import { DocInScheda } from './Documenti';
import { nomeDi, percorsi, percorsoDi } from './Percorsi';
import { statoEsito, statoEvento } from './Evento';
import { servePer } from './rami';
import { ICO_TERAPIA, nome, nomeS, sedutaDi } from './terapie';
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
  if (!s.data && s.passaggi.some((p) => p.chiave === 'impegnativa' && p.stato === 'da_fare')) return { fase: 'ricetta', chip: { t: s.passaggi.some((p) => p.chiave === 'impegnativa' && p.chiesto_il) ? 'Aspetta la ricetta' : 'Serve la ricetta', cl: 'attesa' }, ev };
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
  const chip = s.non_si_fa ? { t: 'Non si farà', cl: 'chiuso' as const } : faseImpegno(s, c.d).chip;
  const cosa = s.fatto || s.non_si_fa ? t.eti : s.tipo === 'altro' || s.tipo === 'sentire' ? 'Da fare' : `${t.eti} da fare`;
  return { titolo: s.tit, sotto: cosa,
    banda: { colore: t.colore, icona: t.icona, chip, tratto: !s.fatto, ...(s.aree[0] ? { area: `${c.aree.icona(s.aree[0])} ${c.aree.nome(s.aree[0]).split(',')[0]!}` } : {}) } };
}

function Riga({ ico, tit, sotto, dopo, onClick, cl }: { ico: string; tit: ReactNode; sotto?: ReactNode; dopo?: ReactNode; onClick?: () => void; cl?: string }) {
  const dentro = <><i aria-hidden="true">{ico}</i><span><b>{tit}</b>{sotto && <span className="im-s">{sotto}</span>}</span>{dopo ?? (onClick ? <em aria-hidden="true">›</em> : <span />)}</>;
  return onClick ? <button type="button" className={`im-r${cl ? ` ${cl}` : ''}`} onClick={onClick}>{dentro}</button> : <div className={`im-r${cl ? ` ${cl}` : ''}`}>{dentro}</div>;
}

export function SchedaImpegno({ s, c, chiudiFoglio }: { s: Impegno; c: Comuni; chiudiFoglio: () => void }) {
  const { d, esegui, modifica, puoScrivere, vai } = c;
  /* «ho prenotato» arriva già sul giorno da scrivere */
  const prenota = (giorno = false) => modifica(giorno ? 'agenda:quando:giorno' : 'agenda:quando', s.id);
  const [collega, setCollega] = useState(false);
  const andata = () => c.nuovo(`andata:${s.id}`);
  /* un foglio per volta: ricetta, quando e dove, nome, «fatto» già segnato */
  const nasceDa = [s.origine_id, ...s.anche_da].filter((x, i, a): x is string => Boolean(x) && a.indexOf(x) === i).map((id) => c.d.eventi.find((x) => x.id === id)).filter((x): x is NonNullable<typeof x> => Boolean(x));
  const [foglio, setFoglio] = useState<'fattoGia' | null>(null);
  const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!;
  const { fase, ev } = faseImpegno(s, d);
  const medico = s.medico_id ? d.medici.find((m) => m.id === s.medico_id) : undefined;
  const telefono = s.telefono || medico?.struttura_tel || '';
  const indirizzo = s.indirizzo || medico?.struttura_indirizzo || medico?.indirizzo || '';
  const origine = s.origine_id ? d.eventi.find((e) => e.id === s.origine_id) : undefined;
  const chiDiOrigine = origine?.medico_id ? d.medici.find((m) => m.id === origine.medico_id)?.nome : origine?.chi;
  const p = s.origine_id ? percorsoDi(percorsi(d)).get(s.origine_id) : undefined;
  const serve = d.agenda.filter((x) => servePer(s).includes(x.id));
  const prima = d.agenda.filter((x) => servePer(x).includes(s.id));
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

  /* la linea delle fasi: TUTTI i passi fino in fondo, e ognuno si tocca per farlo */
  const impR = s.passaggi.find((x) => x.chiave === 'impegnativa'), medR = d.medici.find((m) => m.id === impR?.medico_id) ?? d.medici.find((m) => m.di_base);
  const haRicetta = s.passaggi.some((x) => x.chiave === 'impegnativa'); // anche «non serve»: si vede e si può cambiare
  const scritto = Boolean(ev && statoEvento(ev, d).scritto);
  type Passo = { n: string; st: 'ok' | 'ora' | ''; fai?: () => void; aiuto: string };
  const passi: Passo[] = [
    ...(haRicetta ? [{ n: s.passaggi.some((x) => x.chiave === 'impegnativa' && x.stato === 'saltato') ? 'Senza ricetta' : 'Ricetta', st: fase === 'ricetta' ? 'ora' : 'ok', fai: () => modifica('agenda:ricetta', s.id), aiuto: fase === 'ricetta' ? 'come l\'hai avuta' : 'vedi o cambia' } as Passo] : []),
    ...(prenotabile ? [{ n: 'Prenotato', st: fase === 'prenotare' ? 'ora' : fase === 'ricetta' ? '' : 'ok', fai: !s.fatto ? () => prenota(fase === 'ricetta') : undefined, aiuto: s.data ? 'cambia giorno, ora, posto' : 'segna giorno, ora, posto' } as Passo] : []),
    { n: nomeFatto(s.tipo), st: s.fatto ? 'ok' : (prenotabile ? ['domani', 'oggi', 'ritardo'].includes(fase) : true) ? 'ora' : '',
      fai: !s.fatto ? (s.data || !prenotabile ? () => andata() : undefined) : () => setFoglio('fattoGia'), aiuto: s.fatto ? 'vedi o annulla' : s.data || !prenotabile ? 'segnalo quando è fatto' : 'prima va prenotato' },
    ...(conEsito
      ? [{ n: 'Esito', st: esitoSt === 'arrivato' || esitoSt === 'non_arriva' ? 'ok' : s.fatto ? 'ora' : '', fai: ev ? () => vai('storia', ev.id) : undefined, aiuto: 'vedi o carica il referto' } as Passo]
      : visitaLike ? [{ n: 'Cosa ha detto', st: scritto ? 'ok' : s.fatto ? 'ora' : '', fai: ev ? () => modifica('prescrizioni', ev.id) : undefined, aiuto: 'esami, medicine, controlli' } as Passo] : []),
  ];

  /* «Adesso»: una frase e un pulsante; sempre anche «è già fatto?» se il giorno non è ancora arrivato */
  const ora = s.ora ? ` alle ${s.ora}` : '';
  const giaFatto: [string, () => void] = [giaFattoEti(s.tipo), () => andata()];
  const adesso: { cl: string; tit: string; nota?: string; btn?: [string, () => void]; altri?: [string, () => void][] } | null =
    fase === 'ricetta' ? { cl: 'ambra', tit: impR?.chiesto_il ? `Ricetta chiesta ${gg(impR.chiesto_il) === 0 ? 'oggi' : gg(impR.chiesto_il) === -1 ? 'ieri' : `il ${corto(impR.chiesto_il)}`}` : 'Serve la ricetta del medico',
      nota: impR?.chiesto_il ? [medR && `a ${medR.nome}`, gg(impR.chiesto_il) < -1 && `la aspetti da ${-gg(impR.chiesto_il)} giorni`].filter(Boolean).join(' · ') || 'quando arriva, segnala qui' : impR?.medico_id && medR ? `la fa ${medR.nome}` : medR ? `di solito la fa il medico di base, ${medR.nome}` : "l'impegnativa: di solito la fa il medico di base",
      btn: [impR?.chiesto_il ? '📝 È arrivata' : '📝 Ho la ricetta', () => modifica('agenda:ricetta:ho', s.id)],
      altri: [...(!impR?.chiesto_il ? [['📨 L’ho chiesta, la aspetto', () => modifica('agenda:ricetta:chiesta', s.id)] as [string, () => void]] : []),
        ...(medR && (medR.tel || medR.cell) ? [[`📞 Chiama ${medR.nome}`, () => { location.href = `tel:${(medR.tel || medR.cell).replace(/\s/g, '')}`; }] as [string, () => void]] : []),
        ...(prenotabile ? [['📅 Ho già prenotato', () => prenota(true)] as [string, () => void]] : []), giaFatto] }
    : fase === 'prenotare' && !prenotabile ? { cl: s.entro && s.entro < oggiIso() ? 'rosso' : 'ambra',
      tit: s.entro ? `Da fare entro ${giorno(s.entro, !quest(s.entro))}` : 'Da fare',
      nota: s.tipo === 'sentire' ? 'una telefonata, un messaggio o una email al medico' : undefined,
      btn: [s.tipo === 'sentire' ? "✓ L'ho sentito" : '✓ Fatto', () => andata()], altri: [['metti un giorno', () => prenota()]] }
    : fase === 'prenotare' ? { cl: s.entro && s.entro < oggiIso() ? 'rosso' : 'ambra',
      tit: s.entro ? `Da prenotare entro ${giorno(s.entro, !quest(s.entro))}` : 'Da prenotare',
      nota: s.priorita ? `priorità ${s.priorita} sulla ricetta${lim ? `: va fatto entro il ${corto(lim)}` : ''}` : s.dove ? `${s.canale === 'privato' ? 'privatamente, ' : ''}da ${s.dove}${s.telefono ? ` · ${s.telefono}` : ''}` : s.canale === 'pubblico' ? 'al CUP, in farmacia o dal centro' : undefined,
      btn: ['📌 Ho prenotato', () => prenota(true)], altri: [...(s.telefono ? [[`📞 Chiama ${s.dove || 'il centro'}`, () => { location.href = `tel:${s.telefono.replace(/\s/g, '')}`; }] as [string, () => void]] : []),
        ...(!s.dove && puoScrivere ? [['scrivi dove e il telefono', () => modifica('agenda:dove', s.id)] as [string, () => void]] : []), ['cambia quando', () => prenota()], giaFatto] }
    : fase === 'prenotato' ? { cl: 'verde', tit: `${prenotabile ? 'È prenotato' : 'In programma'}: ${fraQuanto(s.data)}`, nota: `mettilo nel calendario del telefono, così arriva il promemoria${s.codice ? ` · codice ${s.codice}` : ''}`,
      btn: ['📅 Aggiungi al calendario del telefono', () => ics(s, d)], altri: [giaFatto, ['cambia giorno o ora', () => prenota()]] }
    : fase === 'domani' ? { cl: 'ambra', tit: `Domani${ora}: prepararsi`, nota: s.preparazione ? 'guarda la preparazione e cosa portare qui sotto' : 'guarda cosa portare qui sotto',
      btn: ['📅 Aggiungi al calendario del telefono', () => ics(s, d)], altri: [giaFatto] }
    : fase === 'oggi' ? { cl: 'ambra', tit: `Oggi${ora}`, nota: 'dopo, racconta qui come è andata', btn: ['Com’è andata?', () => andata()] }
    : fase === 'ritardo' ? { cl: 'rosso', tit: `Era ${giorno(s.data!)}: com'è andata?`, nota: 'fatta, rimandata, o non si farà più',
      btn: ['Racconta com’è andata', () => andata()], altri: [['è rimandata', () => c.nuovo(`andata:${s.id}:rimandata`)]] }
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

  const haCartellina = s.cartellina.length > 0 || Boolean(s.porta.trim());
  const preparati = (k?: string) => c.nuovo(`prepararsi:${s.id}${k ? `:${k}` : ''}`);
  const niente = !haCartellina && !s.preparazione && !s.note && !s.domande && !s.accompagna && s.costo_cent === null;
  const nreScaduta = s.nre_scade ? s.nre_scade < oggiIso() : false;

  /* 0060: una seduta di una terapia a cicli */
  const seduta = sedutaDi(d, { scadenza: s.id });
  if (s.non_si_fa) return <SchedaNonSiFa s={s} c={c} />;
  return (
    <div className="im sn" style={{ ['--t' as string]: t.colore }}>
      {passi.length > 1 && <ol className="im-fasi" aria-label="A che punto è">
        {passi.map((x) => <li key={x.n} className={x.st}>
          <button type="button" disabled={!puoScrivere || !x.fai} onClick={x.fai} title={x.aiuto}><i aria-hidden="true">{x.st === 'ok' ? '✓' : /ricetta/i.test(x.n) ? '📋' : x.n === 'Prenotato' ? '📅' : x.n === 'Esito' ? '📄' : x.n === 'Cosa ha detto' ? '💬' : t.icona}</i>{x.n}</button></li>)}
      </ol>}

      {s.data && !s.fatto && (
        <div className="im-quando">
          <span className="im-cal" aria-hidden="true"><small>{new Date(`${s.data}T12:00:00`).toLocaleDateString('it-IT', { month: 'short' })}</small><b>{Number(s.data.slice(8, 10))}</b>
            <span>{new Date(`${s.data}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'short' })}</span></span>
          <button type="button" className="im-q" disabled={!puoScrivere} onClick={() => prenota()} aria-label="Cambia giorno, ora o posto">
            <small className="im-q-eti">{prenotabile ? 'Appuntamento' : 'In programma'}</small>
            <b>{gg(s.data) === 0 ? 'Oggi' : gg(s.data) === 1 ? 'Domani' : giorno(s.data, !quest(s.data))}{ora}</b>
            {s.dove && <span>{s.dove}</span>}
            {(indirizzo || telefono) && <span className="im-q-az">
              {indirizzo && <a onClick={(e) => e.stopPropagation()} href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(indirizzo)}`} target="_blank" rel="noreferrer">🗺 {indirizzo}</a>}
              {telefono && <a href={`tel:${telefono.replace(/\s/g, '')}`} onClick={(e) => e.stopPropagation()}>☎ {telefono}</a>}</span>}
          </button>
          {puoScrivere && <button type="button" className="im-mod" onClick={() => prenota()} aria-label="Cambia giorno, ora o posto">cambia</button>}
        </div>
      )}

      {adesso && (
        <div className={`im-adesso ${adesso.cl}`}>
          <small>{adesso.cl === 'verde' ? 'Prossimo passo' : 'Adesso'}</small><b>{adesso.tit}</b>{adesso.nota && <span>{adesso.nota}</span>}
          {puoScrivere && adesso.btn && <button type="button" className="im-btn" onClick={adesso.btn[1]}>{adesso.btn[0]}</button>}
          {puoScrivere && adesso.altri?.map(([n, f]) => <button key={n} type="button" className="tf-link im-altro" onClick={f}>{n}</button>)}
        </div>
      )}

      {seduta && <section className="im-sez"><Riga ico={ICO_TERAPIA[seduta.t.genere]} tit={nome(seduta.t)} sotto={`${nomeS(seduta.t, seduta.s)}${seduta.t.cicli ? ` di ${seduta.t.cicli}` : ''} · le altre sedute, le medicine legate`} onClick={() => vai('terapia', seduta.t.id)} /></section>}
      <DoveSta perc={p ? { nome: nomeDi(p, d), apri: () => vai('percorso', p.radice.id) } : null} prima={[...nasceDa].sort((a, b) => a.data.localeCompare(b.data)).map((x) => nodoEvento(x, c))}
        qui={{ t: s.tit, s: s.data ? cortoEv(s) : s.fatto ? 'fatto' : daFare(s), ico: t.icona, col: t.colore, futuro: !s.fatto }} vuoto="non nasce da nessun passo"
        dopo={[...(ev ? [{ ...nodoEvento(ev, c), nato: false, s: `${maiusc(parole(s.tipo).reg)} · ${cortoEv(ev)}` }] : []), ...prima.map((x) => ({ ...nodoImpegno(x, c), nato: false, s: `da fare prima · ${nodoImpegno(x, c).s}` })), ...serve.map((x) => ({ ...nodoImpegno(x, c), nato: false, s: `questo serve per lei · ${nodoImpegno(x, c).s}` }))]}
        cambia={puoScrivere ? () => modifica(s.fatto ? 'agenda:nasce' : 'collega', s.fatto ? s.id : `s:${s.id}`) : null} />
      {legati && <Parte ico="🔗" tit="Collegato a" col="var(--nota)"><CollegatoA x={{ tipo: 'impegno', id: s.id }} c={c} soloElenco /></Parte>}

      {!s.fatto && <LaCartellina s={s} c={c} />}
      {!s.fatto && (puoScrivere || !niente || s.nre || s.codice || medico) && (
        <Parte ico="ℹ️" tit="Prepararsi" col="var(--visita)" max={9} azione={puoScrivere && (s.preparazione || s.domande || s.accompagna || s.note || s.costo_cent !== null) ? ['✎ Cambia', () => preparati()] : null}
          voci={[
            ...(puoScrivere && !haCartellina ? [<Riga key="porta" ico="🎒" tit={s.tipo === 'sentire' ? 'Prepara cosa tenere sottomano' : 'Prepara cosa portare'} sotto={s.tipo === 'visita' || s.tipo === 'sentire' ? 'esami, referti, valori, documenti: li scegli da quelli che ci sono già' : 'documenti, esami di prima, oggetti'} onClick={() => preparati(niente ? undefined : 'cartellina')} />] : []),
            ...(puoScrivere && haCartellina && !s.preparazione && !s.domande && !s.accompagna && !s.note && s.costo_cent === null ? [<Riga key="resto" ico="✎" tit={s.tipo === 'visita' || s.tipo === 'sentire' ? 'Aggiungi le domande da fare' : ['altro', 'terapia', 'certificato'].includes(s.tipo) ? 'Scrivi chi se ne occupa' : 'Scrivi la preparazione'} sotto={s.tipo === 'visita' ? 'e chi accompagna, il perché, il costo' : 'e il resto che serve sapere'} onClick={() => preparati()} />] : []),
            ...(s.preparazione ? [<Riga key="prep" ico="🍽️" tit="Preparazione" sotto={s.preparazione} cl="forte" {...(puoScrivere ? { onClick: () => preparati('prep') } : {})} />] : []),
            ...(s.domande ? [<Riga key="dom" ico="❓" tit="Da chiedere" sotto={s.domande} cl="intero" {...(puoScrivere ? { onClick: () => preparati('domande') } : {})} />] : []),
            ...(s.accompagna ? [<Riga key="acc" ico="🚗" tit={s.tipo === 'altro' ? 'Chi se ne occupa' : 'Chi accompagna'} sotto={s.accompagna} {...(puoScrivere ? { onClick: () => preparati('chi') } : {})} />] : []),
            ...(s.note ? [<Riga key="note" ico="🩺" tit="Perché" sotto={s.note} {...(puoScrivere ? { onClick: () => preparati('motivo') } : {})} />] : []),
            ...(medico ? [<Riga key="med" ico="👨‍⚕️" tit={medico.nome} sotto={[medico.specialita, medico.struttura].filter(Boolean).join(' · ') || undefined}
              dopo={medico.cell || medico.tel ? <a className="im-tel" href={`tel:${(medico.cell || medico.tel).replace(/\s/g, '')}`} onClick={(e) => e.stopPropagation()}>☎</a> : undefined} />] : []),
            ...(s.nre ? [<Riga key="nre" ico="🧾" tit={`Ricetta ${s.nre}`} sotto={s.nre_scade ? <span className={nreScaduta ? 'im-rosso' : undefined}>{nreScaduta ? 'scaduta il' : 'vale fino al'} {corto(s.nre_scade)}</span> : undefined} />] : []),
            ...(s.codice ? [<Riga key="cod" ico="🎫" tit={`Codice prenotazione ${s.codice}`} />] : []),
            ...(s.costo_cent !== null ? [<Riga key="costo" ico="💶" tit={`Costo ${euro(s.costo_cent)}`} sotto={s.canale === 'privato' ? 'privato' : s.canale === 'pubblico' ? 'ticket, servizio pubblico' : undefined} />] : []),
          ]} />
      )}

      {conEsito && origine && fase !== 'fatto' && (
        <section className="im-sez"><h3>Poi</h3>
          <Riga ico="↪" tit={`Porta l'esito a ${chiDiOrigine || 'chi l\'ha chiesto'}`} sotto={`l'aveva chiesto in «${origine.tit}» ${delEv(origine)}`} />
        </section>
      )}


      {(s.allegati.length > 0 || puoScrivere) && <Parte ico="📎" tit="Documenti" col="var(--nota)" n={s.allegati.length} azione={puoScrivere ? ['＋ Carica', caricaDoc] : null}
        vuoto="Nessuno ancora: impegnativa, prenotazione, referto." voci={s.allegati.map((a) => <DocInScheda key={a.id} a={a} c={c} />)} />}

      {/* modificare: una riga per cosa, con quello che c'è adesso; niente pulsanti sparsi */}
      {puoScrivere && <Fondo>{!s.fatto && <button type="button" className="sn-sec" onClick={() => c.nuovo(`andata:${s.id}:no`)}>Non si farà più?</button>}
        <ApriFoglio ico="✎" tit="Apri e cambia" sotto="nome, ricetta, cose da fare prima o dopo, è saltato">
        <section className="im-sez"><h3>Correggi</h3>
          {!s.fatto && <Riga ico="📅" tit="Quando" sotto={s.data ? [cortoEv(s), s.ora && `ore ${s.ora}`].filter(Boolean).join(' · ') : s.entro ? `entro il ${corto(s.entro)}` : 'non ancora prenotato'} onClick={() => prenota()} />}
          <Riga ico="📍" tit="Chi e dove" sotto={[medico?.nome || s.chi, s.dove, telefono].filter(Boolean).join(' · ') || 'non scritto'} onClick={() => modifica('agenda:dove', s.id)} />
          <Riga ico="↪" tit="Da dove nasce" sotto={nasceDa.length ? nasceDa.map((x) => `${x.tit || TIPI_EVENTO[x.tipo]?.eti}, ${cortoEv(x)}`).join(' + ') : 'da nessun passo'} onClick={() => modifica(s.fatto ? 'agenda:nasce' : 'collega', s.fatto ? s.id : `s:${s.id}`)} />
          {!s.fatto && <Riga ico="⇥" tit="Va fatta prima di" sotto={serve.length ? serve.map((x) => x.tit).join(' + ') : 'nessun’altra cosa in agenda'} onClick={() => modifica('agenda:per', s.id)} />}
          <Riga ico="🏷" tit="Nome e tipo" sotto={`${s.tit} · ${t.eti}`} onClick={() => modifica('agenda:cosa', s.id)} />
          <Riga ico="🎒" tit="Prepararsi" sotto="cosa portare, domande, preparazione, chi accompagna, perché e costo" onClick={() => preparati()} />
          {haRicetta && <Riga ico="🧾" tit="La ricetta" sotto={s.nre ? `NRE ${s.nre}` : s.passaggi.some((x) => x.chiave === 'impegnativa' && x.stato === 'saltato') ? 'non serve' : fase === 'ricetta' ? (impR?.chiesto_il ? `chiesta il ${corto(impR.chiesto_il)}` : 'non ancora avuta') : impR?.fatto_il ? `arrivata il ${corto(impR.fatto_il)}` : 'avuta'} onClick={() => modifica('agenda:ricetta', s.id)} />}
        </section>
        <section className="im-sez"><h3>Aggiungi</h3>
          <Riga ico="📎" tit="Un documento" sotto="foto o PDF: impegnativa, prenotazione, referto, fattura" onClick={caricaDoc} />
          {!s.fatto && <Riga ico="⬅" tit="Una cosa da fare prima" sotto="esami da portare, una ricetta da chiedere, una medicina da sospendere…" onClick={() => c.nuovo(`primadopo:${s.id}:prima`)} />}
          <Riga ico="➡" tit="Una cosa da fare dopo" sotto="ritirare il referto, portarlo al medico, un controllo…" onClick={() => c.nuovo(`primadopo:${s.id}:dopo`)} />
          <Riga ico="🔗" tit="Un collegamento" sotto="a un documento, una medicina o una visita che c'è già" onClick={() => setCollega(true)} />
          {!s.fatto && <Riga ico="🖨" tit="Il foglio da portare" sotto="da stampare: dove, quando, cosa portare, domande" onClick={() => c.nuovo(`foglio:${s.id}`)} />}
        </section>
        <section className="im-sez"><h3>Se è cambiato qualcosa</h3>
          {!s.fatto && seduta && <Riga ico="↪" tit="È rinviata" sotto="il giorno nuovo, i cicli dopo, gli esami e le medicine legate" onClick={() => c.nuovo(`seduta:${seduta.s.id}`)} />}
          {!s.fatto && s.data && !seduta && <Riga ico="✕" tit={prenotabile ? "L'appuntamento è saltato" : "Non più quel giorno"} sotto={`togli la data: torna ${daFissare(s)}`} onClick={() => void esegui(azioni.sfissa(s.id))} />}
          {s.fatto && <Riga ico="↩" tit="Non è stato fatto" sotto="rimettilo da fare" onClick={() => setFoglio('fattoGia')} />}
          {!s.fatto && <Riga ico="⊘" tit="Non si farà più" sotto="resta nello storico, barrato, con il motivo (non si cancella)" onClick={() => c.nuovo(`andata:${s.id}:no`)} />}
          <Riga ico="🗑" tit="Elimina" sotto="solo se è stato inserito per errore: per 30 giorni si può rimettere" onClick={() => {
            void chiedi(`Eliminare «${s.tit}»?`, `Usalo solo per una cosa inserita per errore; se non si farà più, scegli «Non si farà più»: resta nello storico. ${NEI_TOLTI}`, { si: 'Elimina', rosso: true, alternativa: s.fatto ? undefined : ['⊘ Non si farà più', () => c.nuovo(`andata:${s.id}:no`)] })
              .then((ok) => { if (ok) void esegui(azioni.elimina('agenda', s.id)); });
          }} />
        </section>
        {(s.passaggi.length > 0 || !s.fatto) && <section className="im-sez"><h3>Tutti i passi, uno per uno</h3><div className="im-det-sez"><Passaggi s={s} c={c} prenota={() => prenota()} chiudi={() => andata()} soloElenco /></div></section>}
        <button type="button" className="tf-link im-tutto" onClick={() => modifica('agenda', s.id)}>oppure rivedi tutto insieme</button>
      </ApriFoglio></Fondo>}
      {collega && <CollegaA x={{ tipo: 'impegno', id: s.id }} c={c} propri={s.allegati.map((a) => `documento:${a.id}`)} chiudi={() => setCollega(false)} />}

      {foglio === 'fattoGia' && <FoglioGiaFatto s={s} ev={ev} c={c} chiudi={() => setFoglio(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ fogli
   Ogni foglio chiede solo cio' che serve a quel passo, controlla che ci sia prima di salvare, e
   permette di tornare indietro (annullare il passo già segnato). */

const err = (m: string) => <p className="im-err" role="alert">{m}</p>;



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

