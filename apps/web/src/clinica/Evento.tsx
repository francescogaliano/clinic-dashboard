/*
 * Il pannello di una visita, di un esame o di un'immagine GIÀ FATTI. Stesso schema dell'impegno
 * (Impegno.tsx), per chi apre e non sa niente:
 *   testata a banda (colore del percorso, titolo, stato in un'etichetta)
 *   → la linea dei passi, tutti toccabili:
 *       visita:  Fatta → Cosa ha detto → Prossimi passi
 *       esame:   Fatto → Esito → Al medico
 *   → «quando e dove» (si cambia con ✎)
 *   → «Adesso»: una frase e UN pulsante, secondo il punto in cui si è
 *   → il contenuto: cosa ha detto il medico / i valori come stampati / il referto scritto
 *   → cosa ne è nato (con lo stato), documenti, collegato a
 *   → dettagli chiusi: modifiche a pezzi, ognuna con i suoi controlli; il modulo intero solo come link.
 * Regola 5: i valori si mostrano come stampati, senza colori o giudizi; l'intervallo è quello del referto.
 */
import { SintomoNelTempo } from './Sintomo';
import { icoCura } from './scorte';
import { eEsame, guardatoDa } from './legami';
import { testoElimina } from './elimina';
import { mancaDaScrivere, nonServe, nonMancaPiu, restaDaCompletare } from './DaScrivere';
import { MOTIVO_ETI } from './NonSiFa';
import { chiedi } from './Conferma';
import { Testo } from './Guidato';
import { useState, type ReactNode } from 'react';
import type { Evento } from '@quadro/shared';
import { mese, TIPI_EVENTO, corto, gg, numero, oggiIso, giornoDi, cortoEv, delEv, ilEv, quantoFa, daFissare, eReferto, haReferto } from './comuni';
import { azioni } from './dati';
import { messaggio } from '../api';
import type { Comuni } from './Quadro';
import type { Banda } from './Pannello';
import { FoglioBasso } from './Telefono';
import { esitoAtteso, testoAttesa, fonteAttesa } from './Esito';
import { CollegaA, CollegatoA, RichiestoDa, ValoriRichiesti, collegatiA } from './Legami';
import { DocInScheda, FoglioDoc } from './Documenti';
import { ApriFoglio, Modifichi } from './Apri';
import { CosaManca, Parte, TestoLungo, vaiAParte, type Voce } from './Parti';
import { DoveSta, Fondo, nodoCura, nodoEvento, nodoImpegno } from './Scheda';
import { nomeDi, percorsi, percorsoDi } from './Percorsi';
import { serie } from './Valori';
import { TIPI_REFERTO } from './legamiCondizione';
import { ACosaServe } from './Scopo';

const giorno = (x: string) => new Date(`${x.slice(0, 10)}T12:00:00`).toLocaleDateString('it-IT', {
  weekday: 'long', day: 'numeric', month: 'long', ...(new Date(`${x.slice(0, 10)}T12:00:00`).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
const err = (m: string) => <p className="im-err" role="alert">{m}</p>;

/** Che cosa ne è già nato: eventi figli, impegni prescritti ancora aperti, terapie, condizioni. */
function nati(e: Evento, d: Comuni['d']) {
  const figli = d.eventi.filter((x) => x.origine_id === e.id || x.anche_da.includes(e.id)).sort((a, b) => (a.data < b.data ? -1 : 1));
  const prescritti = [...d.agenda, ...d.nonSiFa].filter((x) => (x.origine_id === e.id || x.anche_da.includes(e.id)) && !x.evento_id);
  const terapie = d.farmaci.filter((f) => f.origine_id === e.id);
  const condizioni = d.condizioni.filter((x) => x.origine_id === e.id);
  return { figli, prescritti, terapie, condizioni, tanti: figli.length + prescritti.length + terapie.length + condizioni.length };
}

/** l'esito di un esame: arrivato (valori, documenti, testo del referto, segnato), atteso (nei tempi), non arriva, o non si sa (troppo vecchio) */
export type StatoEsito = 'arrivato' | 'atteso' | 'non_arriva' | 'sconosciuto';
type Stato = { chip: NonNullable<Banda['chip']>; scritto: boolean; esito: boolean; portato: boolean; esitoStato?: StatoEsito };
export function statoEsito(e: Evento, d: Comuni['d']): StatoEsito {
  const segnato = d.statoPercorsi.esiti.find((x) => x.evento_id === e.id)?.stato;
  if (segnato === 'non_arriva') return 'non_arriva';
  if (segnato === 'ricevuto' || d.misure.some((m) => m.evento_id === e.id) || haReferto(e, d)
    || (e.tipo === 'imaging' && e.testo.trim())) return 'arrivato';
  return esitoAtteso(e, d) ? 'atteso' : 'sconosciuto';
}
const SEMPLICI = new Set(['nota', 'terapia']);
/** «Un valore» salva una nota «Misura: …»: si presenta per quello che è */
const misura = (e: Evento) => e.tipo === 'nota' && /^Misura:/.test(e.tit);
/** A che punto è un evento fatto, detto come lo direbbe una persona. */
export function statoEvento(e: Evento, d: Comuni['d']): Stato {
  const n = nati(e, d);
  if (e.tipo === 'visita') {
    const scritto = Boolean(e.testo.trim()) || n.tanti > 0;
    return { chip: scritto ? { t: 'Fatta', cl: 'ok' } : { t: 'Cosa ha detto?', cl: 'attesa' }, scritto, esito: true, portato: n.tanti > 0 };
  }
  /* un sintomo, una misura fatta a casa, una cura: non aspettano un esito */
  if (SEMPLICI.has(e.tipo)) return { chip: { t: d.misure.some((m) => m.evento_id === e.id) ? 'Misurato' : e.tipo === 'terapia' ? 'Iniziata' : 'Annotato', cl: 'ok' }, scritto: true, esito: true, portato: true, esitoStato: 'arrivato' };
  const es = statoEsito(e, d);
  /* portato al medico = c'è una visita nata da qui; un promemoria («Ritirare il referto») non vuol dire averlo portato (B27) */
  const portato = n.figli.some((x) => x.tipo === 'visita');
  if (es === 'atteso') { const att = esitoAtteso(e, d)!; return { chip: att.ritardo ? { t: 'Esito in ritardo', cl: 'tardi' } : { t: "Aspetta l'esito", cl: 'esito' }, scritto: false, esito: false, portato: false, esitoStato: es }; }
  if (es === 'sconosciuto') return { chip: { t: 'Esito?', cl: 'attesa' }, scritto: false, esito: false, portato, esitoStato: es };
  if (es === 'non_arriva') return { chip: { t: 'Esito: non arriva', cl: 'chiuso' }, scritto: true, esito: true, portato, esitoStato: es };
  return { chip: portato ? { t: 'Fatto', cl: 'ok' } : { t: 'Esito arrivato', cl: 'ok' }, scritto: true, esito: true, portato, esitoStato: es };
}

/** La testata del pannello per un evento fatto. */
export function bandaEvento(e: Evento, c: Comuni): { titolo: string; sotto: string; banda: Banda } {
  const t = TIPI_EVENTO[e.tipo] ?? TIPI_EVENTO.nota!;
  const p = percorsoDi(percorsi(c.d)).get(e.id);
  const nelP = p && (p.membri.length > 1 || p.attesa.length > 0) ? p : undefined;
  return { titolo: e.tit || t.eti, sotto: `${misura(e) ? 'Misura' : t.eti} · ${cortoEv(e)}`,
    /* il colore è quello del TIPO (visita blu, esame verde…); l'area è un'etichetta a parte */
    banda: { colore: t.colore, icona: misura(e) ? '📊' : t.icona, chip: statoEvento(e, c.d).chip, ...(e.aree[0] ? { area: `${c.aree.icona(e.aree[0])} ${c.aree.nome(e.aree[0]).split(',')[0]!}` } : {}) } };
}

function Riga({ ico, tit, sotto, dopo, onClick, cl, role }: { ico: string; tit: ReactNode; sotto?: ReactNode; dopo?: ReactNode; onClick?: () => void; cl?: string; role?: string | undefined }) {
  const dentro = <><i aria-hidden="true">{ico}</i><span><b>{tit}</b>{sotto && <span className="im-s">{sotto}</span>}</span>{dopo ?? (onClick ? <em aria-hidden="true">›</em> : <span />)}</>;
  return onClick ? <button type="button" role={role} className={`im-r${cl ? ` ${cl}` : ''}`} onClick={onClick}>{dentro}</button> : <div className={`im-r${cl ? ` ${cl}` : ''}`}>{dentro}</div>;
}

type Foglio = 'esito' | 'fatto' | 'doppione' | null;

/** Come si chiama il «fatto» di un evento: una visita al telefono o per messaggio è «sentito il medico». */
const DISTANZA = ['telefono', 'email', 'messaggio', 'video'];
export const nomeFattoEvento = (e: Evento) =>
  e.tipo === 'visita' ? (DISTANZA.includes(e.modalita) ? 'Sentito il medico' : 'Visita fatta') : e.tipo === 'esame' ? 'Esame fatto' : e.tipo === 'nota' ? (misura(e) ? 'Misurato' : 'È successo') : e.tipo === 'terapia' ? 'Iniziata' : 'Fatto';

export function SchedaEvento({ e, c }: { e: Evento; c: Comuni }) {
  const { d, vai, modifica, nuovo, puoScrivere, esegui, aree } = c;
  const attive = d.condizioni.filter((p) => p.stato !== 'risolto');
  const sueDiag = attive.filter((p) => p.referti.includes(e.id));
  const nasceDa = [e.origine_id, ...e.anche_da].filter((x, i, a): x is string => Boolean(x) && a.indexOf(x) === i).map((id) => d.eventi.find((x) => x.id === id)).filter((x): x is Evento => Boolean(x));
  const [foglio, setFoglio] = useState<Foglio>(null);
  const [collega, setCollega] = useState(false);
  const t = TIPI_EVENTO[e.tipo] ?? TIPI_EVENTO.nota!;
  const visita = e.tipo === 'visita';
  const imaging = e.tipo === 'imaging';
  /* 20/12/2026 (doc 38): un valore salvato si corregge o si toglie, toccandolo */
  const [valore, setValore] = useState<{ id: string; chiave: string } | null>(null);
  const semplice = SEMPLICI.has(e.tipo);
  const st = statoEvento(e, d);
  const n = nati(e, d);
  const att = esitoAtteso(e, d);
  const medico = e.medico_id ? d.medici.find((m) => m.id === e.medico_id) : undefined;
  const chi = medico?.nome || e.chi;
  const padre = e.origine_id ? d.eventi.find((x) => x.id === e.origine_id) : undefined;
  const ancheDa = e.anche_da.map((id) => d.eventi.find((x) => x.id === id)).filter((x): x is Evento => Boolean(x));
  const chiDi = (x: Evento) => (x.medico_id ? d.medici.find((m) => m.id === x.medico_id)?.nome : '') || x.chi;
  const chiHaChiesto = padre ? chiDi(padre) : ancheDa[0] ? chiDi(ancheDa[0]) : '';
  const chiusi = d.agenda.filter((x) => x.evento_id === e.id); // di regola uno; più di uno se erano doppioni
  const chiuso = chiusi[0];
  const nLegati = collegatiA(d, { tipo: 'evento', id: e.id }).length, legati = nLegati > 0;
  const pp = percorsoDi(percorsi(d)).get(e.id);
  const perc = pp && (pp.membri.length > 1 || pp.attesa.length > 0) ? pp : undefined;
  /* la prossima visita già in agenda nello stesso percorso: è lì che si porta l'esito */
  const pm = percorsoDi(percorsi(d));
  const visitaDopo = !visita && pp ? d.agenda.filter((x) => x.tipo === 'visita' && !x.fatto && x.origine_id && pm.get(x.origine_id) === pp)
    .sort((a, b) => ((a.data ?? '9') < (b.data ?? '9') ? -1 : 1))[0] : undefined;
  const misure = d.misure.filter((m) => m.evento_id === e.id);
  const valori = serie(d.analiti, misure);
  const conRichieste = d.richieste.some((r) => r.evento_id === e.id);
  const docs = [...e.allegati];
  const segnato = d.statoPercorsi.esiti.find((x) => x.evento_id === e.id);
  /* quando è arrivato l'esito: la data sul referto, o quando è stato caricato, o quando è stato segnato */
  const arrivo = [...e.allegati, ...d.documenti.filter((x) => x.evento_id === e.id)].filter(eReferto).map((x) => x.data_doc ?? (x.caricato ? giornoDi(x.caricato) : undefined)).filter((x): x is string => Boolean(x)).sort()[0]
    ?? (segnato?.stato === 'ricevuto' ? giornoDi(segnato.segnato) : undefined);
  const carica = () => nuovo(e.tipo === 'visita' ? `documento::e:${e.id}` : `documento:referto:e:${e.id}`);
  const prossimo = () => nuovo(`racconta:${e.id}`);
  const prescrivi = () => modifica('prescrizioni', e.id);

  /* «Adesso»: una frase e un pulsante */
  const adesso: { cl: string; tit: string; nota?: string; btn?: [string, () => void]; altri?: [string, () => void][] } | null =
    e.data > oggiIso() ? { cl: 'rosso', tit: `È segnata come fatta, ma la data è ${giorno(e.data)}`,
      nota: visita ? 'se la visita è ancora da fare, spostala in agenda: resta prenotata per quel giorno' : 'se è ancora da fare, spostalo in agenda: resta prenotato per quel giorno',
      btn: ['📅 È da fare: spostala in agenda', () => setFoglio('fatto')], altri: [['è già stata fatta: correggi la data', () => modifica('eventi:quando', e.id)]] }
    : visita ? null
    : att ? { cl: att.ritardo ? 'rosso' : 'ambra', tit: att.ritardo ? 'L\'esito è in ritardo' : 'Esito da ricevere', nota: testoAttesa(att),
      btn: ['📄 Carica il referto', carica], altri: [['arrivato, niente da caricare', () => void esegui(azioni.esito(d.profilo.id, e.id, 'ricevuto'))], ['non arriverà', () => void esegui(azioni.esito(d.profilo.id, e.id, 'non_arriva'))]] }
    : st.esitoStato === 'sconosciuto' ? { cl: 'ambra', tit: "C'è il referto?", nota: "è passato molto tempo e qui non c'è niente: se ce l'hai caricalo, se non arriverà segnalo",
      btn: ['📄 Carica il referto', carica], altri: [['arrivato, niente da caricare', () => void esegui(azioni.esito(d.profilo.id, e.id, 'ricevuto'))], ['non arriverà', () => void esegui(azioni.esito(d.profilo.id, e.id, 'non_arriva'))]] }
    : st.esitoStato === 'non_arriva' ? { cl: 'verde', tit: "L'esito non arriverà", nota: 'segnato così; se invece arriva, caricalo',
      btn: ['📄 È arrivato: carica il referto', carica], altri: [["↩ non è vero: l'esito è ancora da ricevere", () => void esegui(azioni.esito(d.profilo.id, e.id, null))]] }
    : !st.portato && visitaDopo ? { cl: 'verde', tit: `Esito arrivato: portalo alla visita ${visitaDopo.data ? `di ${giorno(visitaDopo.data)}` : daFissare(visitaDopo)}`,
      nota: `«${visitaDopo.tit}»${visitaDopo.dove ? `, ${visitaDopo.dove}` : ''}`,
      btn: ['Apri la visita', () => vai('agenda', visitaDopo.id)], altri: [['l\'ha già visto un medico: segna il passo', prossimo]] }
    : null;

  /* le diagnosi: prima le sue, poi le proposte col perché, le altre in fondo (non si propone a caso) */
  const diagOrdinate = attive.map((p) => {
    const sua = p.referti.includes(e.id);
    const perche = sua ? '' : p.analita_id !== null && d.misure.some((m) => m.evento_id === e.id && m.analita_id === p.analita_id) ? 'contiene il valore che segui'
      : p.origine_id && pp && pm.get(p.origine_id) === pp ? 'è nata nello stesso percorso'
      : e.aree.includes(p.area) ? `stessa parte del corpo (${aree.nome(p.area).split(',')[0]})` : '';
    return { p, sua, perche, peso: sua ? 0 : perche ? 1 : 2 };
  }).sort((a, b) => a.peso - b.peso);
  const diagVicine = diagOrdinate.filter((x) => x.peso < 2).length;

  /* «Cosa manca»: quello che serve registrare di questa cosa, ognuno col suo pulsante */
  const conDiag = (TIPI_REFERTO.has(e.tipo) || (semplice && diagOrdinate.some((x) => x.sua))) && attive.length > 0;
  const mancaScr = mancaDaScrivere(e, d);
  const manca: Voce[] = puoScrivere ? [
    ...(visita ? [
      { ico: '💬', t: 'Cosa ha detto il medico', s: 'con parole tue: come sta, cosa cambia', ok: st.scritto, az: ['✍ Scrivi', () => modifica('eventi:detto', e.id)] as [string, () => void] },
      { ico: '📋', t: 'Prossimi passi', s: 'esami, medicine o controlli chiesti', ok: n.tanti > 0, az: ['＋ Aggiungi', () => (visita ? modifica('prescrizioni:deciso', e.id) : nuovo(`racconta:${e.id}`))] as [string, () => void] },
      /* 0030: quello spuntato in «Cosa ha deciso» resta da scrivere finché non c'è (prova caregiver 14/12) */
      ...(e.da_scrivere.includes('cure') ? [{ ico: '💊', t: 'Le cure decise', s: mancaScr.includes('cure') ? 'segnata in «Cosa ha deciso»: scrivila' : 'scritte', ok: !mancaScr.includes('cure'), az: ['＋ Scrivile', prescrivi] as [string, () => void], col: 'var(--terapia)',
        piu: ['non serve più', () => void esegui(nonServe(e, 'cure'))] as [string, () => void] }] : []),
      ...(e.da_scrivere.includes('diagnosi') ? [{ ico: '🏷️', t: 'La diagnosi detta', s: mancaScr.includes('diagnosi') ? 'segnata in «Cosa ha deciso»: scrivila' : 'scritta', ok: !mancaScr.includes('diagnosi'), az: ['＋ Scrivila', () => nuovo(`condizioni:da:${e.id}`)] as [string, () => void], col: 'var(--diagnosi)',
        piu: ['non serve più', () => void esegui(nonServe(e, 'diagnosi'))] as [string, () => void] }] : []),
    ] : semplice ? [] : [
      { ico: '📄', t: 'Esito', s: 'il referto, o segna che non arriverà', ok: st.esito || st.esitoStato === 'non_arriva', az: ['📄 Esito', () => setFoglio('esito')] as [string, () => void], col: 'var(--esame)' },
      ...(e.tipo === 'esame' ? [{ ico: '📊', t: 'Valori', s: 'quelli stampati sul referto', ok: valori.length > 0 || st.esitoStato === 'non_arriva', az: ['＋ Valori', () => modifica('eventi:valori', e.id)] as [string, () => void], col: 'var(--esame)' }] : []),
      { ico: '🩺', t: 'Portato al medico', s: 'la visita in cui l\'ha visto', ok: st.portato || st.esitoStato === 'non_arriva', az: ['＋ Segna', prossimo] as [string, () => void], col: 'var(--visita)' },
    ]),
    /* 0042: i pezzi saltati raccontando la visita («detto» e «deciso» sono già le prime due righe) */
    ...(restaDaCompletare(e, d).includes('chi') ? [{ ico: '👨‍⚕️', t: 'Chi l’ha vista', s: 'lasciato per dopo', ok: false, az: ['＋ Medico', () => modifica('eventi:chi', e.id)] as [string, () => void], col: 'var(--visita)', piu: ['non serve più', () => void esegui(nonMancaPiu(e, 'chi'))] as [string, () => void] }] : []),
    ...(restaDaCompletare(e, d).includes('percorso') ? [{ ico: '🚇', t: 'Dove va nella storia', s: 'da quale passo nasce', ok: false, az: ['Collega', () => modifica('collega', `e:${e.id}`)] as [string, () => void], col: 'var(--visita)', piu: ['non serve più', () => void esegui(nonMancaPiu(e, 'percorso'))] as [string, () => void] }] : []),
    /* «A cosa serve»: un esame «da capire» chiede la sua risposta, non una diagnosi (13/12/2026) */
    ...(TIPI_REFERTO.has(e.tipo) && e.scopo === 'capire' ? [{ ico: '❔', t: 'La risposta', s: e.risposta ? 'scritta' : `serviva a capire${e.scopo_motivo ? `: ${e.scopo_motivo}` : ''}`, ok: Boolean(e.risposta), az: ['Rispondi', () => vaiAParte(`scopo-${e.id}`)] as [string, () => void], col: 'var(--imaging)' }]
      : TIPI_REFERTO.has(e.tipo) && e.scopo === 'non_so' ? [{ ico: '❔', t: 'A cosa serve', s: 'da chiedere al medico', ok: false, az: ['Scrivilo', () => vaiAParte(`scopo-${e.id}`)] as [string, () => void], col: 'var(--imaging)' }] : []),
    /* 13/12/2026: solo se c'è una diagnosi vicina da proporre; da un esame non se ne crea una nuova */
    ...(conDiag && diagVicine > 0 && e.scopo !== 'capire' && e.scopo !== 'non_so' ? [{ ico: '🏷️', t: 'Di quale diagnosi è', s: `proposte: ${diagOrdinate.filter((x) => x.peso === 1).slice(0, 2).map((x) => x.p.nome.toLowerCase()).join(', ')}`, ok: sueDiag.length > 0, az: ['Collega', () => vaiAParte(`diag-${e.id}`)] as [string, () => void], col: 'var(--diagnosi)' }] : []),
    { ico: '📄', t: visita ? 'Foto del referto o della lettera' : 'Il documento', s: 'così lo ritrovi quando serve', ok: semplice || (visita ? docs.length > 0 : haReferto(e, d)), az: ['＋ Foto', carica] as [string, () => void], col: 'var(--nota)' },
  ] : [];

  const statoImpegno = (s: (typeof n.prescritti)[number]) => (s.non_si_fa ? `non si farà · ${MOTIVO_ETI[s.non_si_fa_motivo]?.toLowerCase() ?? ''}` : s.data ? (gg(s.data) < 0 ? 'passato: fatto?' : `fissato ${cortoEv(s)}`) : `${daFissare(s)}${s.entro ? ` entro ${corto(s.entro)}` : ''}`);

  return (
    <div className="im sn" style={{ ['--t' as string]: t.colore }}>

      <div className="im-quando">
        <span className="im-cal" aria-hidden="true"><small>{new Date(`${e.data}T12:00:00`).toLocaleDateString('it-IT', { month: 'short' })}</small><b>{e.data_precisa === 'mese' ? '·' : Number(e.data.slice(8, 10))}</b>
          <span>{new Date(`${e.data}T12:00:00`).getFullYear()}</span></span>
        <button type="button" className="im-q" disabled={!puoScrivere} onClick={() => modifica('eventi:quando', e.id)} aria-label="Cambia giorno, posto o medico">
          <small className="im-q-eti">{nomeFattoEvento(e)}</small>
          <b>{e.data_precisa === 'mese' ? `A ${mese(e.data)}` : e.data_fine ? `${giorno(e.data)} – ${giorno(e.data_fine)}` : gg(e.data) === 0 ? 'Oggi' : gg(e.data) === -1 ? 'Ieri' : giorno(e.data)}{e.ora ? ` alle ${e.ora}` : e.momento ? `, di ${e.momento}` : ''}</b>
          {!visita && (e.dove || chi) && <span>{[e.dove, chi].filter(Boolean).join(' · ')}</span>}
          {visita && <span>{e.data > oggiIso() ? 'segnata fatta' : `visita fatta · ${quantoFa(e.data)}`}</span>}
          {!visita && !semplice && arrivo && <span className="im-q-esito">esito arrivato il {corto(arrivo)}</span>}
        </button>
        {puoScrivere && <button type="button" className="im-mod" onClick={() => modifica('eventi:quando', e.id)} aria-label="Cambia giorno, posto o medico">cambia</button>}
      </div>
      {puoScrivere && !visita && segnato && <button type="button" className="tf-link im-nonfatta" onClick={() => setFoglio('esito')}>📄 Esito segnato «{segnato.stato === 'non_arriva' ? 'non arriverà' : 'arrivato, niente da caricare'}» · cambia</button>}

      {/* 16/12/2026 (canvas NE1): il percorso a vista, sopra; poi cosa manca, compatto */}
      <DoveSta perc={perc ? { nome: nomeDi(perc, d), apri: () => vai('percorso', perc.radice.id) } : null} prima={[...nasceDa].sort((a, b) => a.data.localeCompare(b.data)).map((x) => nodoEvento(x, c))}
        qui={{ t: e.tit || t.eti, s: cortoEv(e), ico: misura(e) ? '📊' : t.icona, col: t.colore }} vuoto={semplice ? 'non è legata a nessun altro passo' : 'è l’inizio del percorso'}
        dopo={[...n.prescritti.map((x) => nodoImpegno(x, c)), ...n.figli.map((x) => nodoEvento(x, c)), ...n.terapie.map((f) => nodoCura(f, c))]} cambia={puoScrivere ? () => modifica('collega', `e:${e.id}`) : null} etiCambia={'collega, sposta o stacca'} />
      <CosaManca voci={manca} />
      {((visita && (e.dove || chi)) || e.accompagna || e.canale || e.indirizzo || e.telefono || e.codice || e.altri_medici.length > 0) && (
        <section className="im-sez"><h3>Chi e dove{puoScrivere && <button type="button" className="im-mod-t" onClick={() => modifica('eventi:chi', e.id)}>cambia</button>}</h3>
          {chi && <Riga ico="🩺" tit={chi} sotto={medico?.specialita || undefined} />}
          {e.altri_medici.map((id) => d.medici.find((m) => m.id === id)).map((m) => m && <Riga key={m.id} ico="🩺" tit={m.nome} sotto={m.specialita || undefined} />)}
          {(e.dove || e.canale || e.indirizzo) && <Riga ico="🏥" tit={e.dove || e.indirizzo || 'Dove'} sotto={[e.canale === 'privato' ? 'privato' : e.canale === 'pubblico' ? 'servizio sanitario' : '', e.dove ? e.indirizzo : ''].filter(Boolean).join(' · ') || undefined} />}
          {(e.telefono || e.codice) && <Riga ico="📞" tit={e.telefono || 'Prenotazione'} sotto={e.codice ? `codice ${e.codice}` : undefined} />}
          {e.accompagna && <Riga ico="🙋" tit={e.accompagna} sotto="chi ha accompagnato" />}
        </section>)}

      {adesso && <div className={`im-adesso ${adesso.cl}`}>
        <small>Adesso</small><b>{adesso.tit}</b>{adesso.nota && <span>{adesso.nota}</span>}
        {puoScrivere && adesso.btn && <button type="button" className="im-btn" onClick={adesso.btn[1]}>{adesso.btn[0]}</button>}
        {puoScrivere && adesso.altri?.map(([x, f]) => <button key={x} type="button" className="tf-link im-altro" onClick={f}>{x}</button>)}
      </div>}

      {valore && <FoglioValore id={valore.id} chiave={valore.chiave} c={c} chiudi={() => setValore(null)} />}
      {e.tipo === 'nota' && !misura(e) && <SintomoNelTempo e={e} c={c} />}
      {imaging && e.link_immagini && <section className="im-sez"><h3>Le immagini</h3><a className="im-r" href={e.link_immagini} target="_blank" rel="noopener noreferrer"><i aria-hidden="true">🖼️</i><span><b>Apri le immagini</b><span className="im-s">{e.link_immagini.replace(/^https?:\/\//, '').slice(0, 60)}</span></span><em aria-hidden="true">›</em></a></section>}

      {e.testo.trim() && (
        <section className="im-sez"><h3>{visita ? 'Cosa ha detto il medico' : imaging ? 'Il referto' : e.tipo === 'nota' ? 'Cosa è successo' : 'Note'}
          {puoScrivere && <button type="button" className="im-mod-t" onClick={() => modifica('eventi:detto', e.id)}>✎ cambia</button>}</h3>
          <TestoLungo testo={e.testo} />
        </section>
      )}

      {/* le parti vuote non si mostrano: cosa manca è già detto in «Manca» */}
      {valori.length > 0 && (
        <Parte ico="📊" tit={e.tipo === 'nota' ? 'Valori misurati' : 'Valori · come stampati'} col="var(--esame)" n={valori.length} max={6}
          azione={puoScrivere ? ['＋ Valore', () => modifica('eventi:valori', e.id)] : null}
          tutti={() => vai('valori', `evento:${e.id}`)} vuoto="Nessuno ancora: aggiungi quelli scritti sul referto."
          voci={valori.map((s) => { const m = s.misure[0]!; const o = m.orig ?? m;
            const rif = o.min !== null && o.max !== null ? `${numero(o.min)}–${numero(o.max)}` : o.min !== null ? `≥ ${numero(o.min)}` : o.max !== null ? `≤ ${numero(o.max)}` : '';
            return (
              <button key={s.chiave} type="button" className="vr" onClick={() => (puoScrivere ? setValore({ id: m.id, chiave: s.chiave }) : vai('valore', s.chiave))}>
                <span className="vr-n"><span>{s.a.nome}{s.spec && <small> · {s.spec}</small>}</span>{rif && <small>rif. {rif}</small>}</span>
                <b>{o.valore !== null ? numero(o.valore) : m.testo}</b><span className="vr-u">{o.um}</span>
              </button>); })} />
      )}

      {(padre || ancheDa.length > 0) && !visita && <RichiestoDa e={e} c={c} />}
      {!conRichieste ? null : <ValoriRichiesti e={e} c={c} />}


      {n.tanti > 0 && (
        <Parte ico="📋" tit={visita ? 'Cosa ha deciso' : 'Il seguito'} col="var(--terapia)" n={n.tanti} id={`nato-${e.id}`}
          azione={puoScrivere ? ['＋ Aggiungi', () => (visita ? modifica('prescrizioni:deciso', e.id) : nuovo(`racconta:${e.id}`))] : null} vuoto="Nessuno ancora: aggiungi cosa è stato deciso."
          voci={[
            ...n.prescritti.map((x) => <Riga key={x.id} ico={TIPI_EVENTO[x.tipo]?.icona ?? '⏳'} tit={x.tit} sotto={statoImpegno(x)}
              dopo={x.non_si_fa ? <span className="ml-chip">non si farà</span> : <span className={`ml-chip ${x.data && gg(x.data) < 0 ? 'tardi' : 'attesa'}`}>da fare</span>} onClick={() => vai('agenda', x.id)} />),
            ...n.figli.map((x) => <Riga key={x.id} ico={TIPI_EVENTO[x.tipo]?.icona ?? '•'} tit={x.tit || TIPI_EVENTO[x.tipo]?.eti} sotto={`${TIPI_EVENTO[x.tipo]?.eti ?? ''} · fatto ${cortoEv(x)}`}
              dopo={<span className="ml-chip ok">fatto</span>} onClick={() => vai('storia', x.id)} />),
            ...n.terapie.map((f) => <Riga key={f.id} ico={icoCura(f)} tit={f.nome} sotto={[f.dose, f.freq].filter(Boolean).join(' · ') || 'terapia'}
              dopo={<span className={`ml-chip ${f.sospeso ? '' : 'ok'}`}>{f.sospeso ? 'sospesa' : 'in corso'}</span>} onClick={() => vai('farmaco', f.id)} />),
            ...n.condizioni.map((x) => <Riga key={x.id} ico="⚕" tit={x.nome} sotto="diagnosi indicata qui · nel quadro clinico" onClick={() => vai('condizione', x.id)} />),
          ]} />
      )}

      {TIPI_REFERTO.has(e.tipo) && (!visita || e.scopo) && <ACosaServe e={e} d={d} aree={aree} personaId={c.personaId} puoScrivere={puoScrivere} esegui={esegui} vai={vai} scriviConclusione={() => modifica('eventi:detto', e.id)} />}

      {conDiag && (
        <Parte ico="⚕" tit="Di quali diagnosi è" col="var(--diagnosi)" n={sueDiag.length} id={`diag-${e.id}`} att={!sueDiag.length} max={Math.max(1, diagVicine)}
          tuttiEti={`Le altre diagnosi (${attive.length - diagVicine}) ›`}
          info={<><p>Collega questo referto alle diagnosi che riguarda: lo ritroverai nella loro pagina. Un referto può valere per più diagnosi.</p><p>Le proposte vengono da cose registrate: stessa parte del corpo, stesso percorso, o il valore che segui. Quadro non decide: scegli tu.</p></>}
          azione={puoScrivere && visita ? ['＋ Nuova', () => nuovo(`condizioni:da:${e.id}`)] : null}
          voci={diagOrdinate.map(({ p, sua, perche }) => (
            /* il tocco sul nome APRE la diagnosi; collegare e scollegare hanno un pulsante loro (un tocco distratto non deve rompere un legame) */
            <div key={p.id} className="im-r-due">
              <Riga ico={aree.icona(p.area)} tit={p.nome} sotto={sua ? '✓ collegata a questo referto' : perche ? `proposta: ${perche}` : 'nessun legame trovato: collegala se è sua'} onClick={() => vai('condizione', p.id)} />
              {puoScrivere && (sua
                ? <button type="button" className="im-scollega" aria-label={`Scollega ${p.nome} da questo referto`} title="Scollega" onClick={() => void esegui(azioni.togliReferto(p.id, e.id))}>✕</button>
                : <button type="button" className={`ml-chip ${perche ? 'attesa' : ''} im-collega`} onClick={() => void esegui(azioni.collegaReferto(p.id, e.id))}>+ collega</button>)}
            </div>))}>
        </Parte>)}

      {docs.length > 0 && (
        <Parte ico="📎" tit="Documenti" col="var(--nota)" n={docs.length} azione={puoScrivere ? ['＋ Carica', carica] : null}
          vuoto="Nessuno ancora: referto, lettera, foto." voci={docs.map((a) => <DocInScheda key={a.id} a={a} c={c} />)} />)}

      {(chiuso || legati) && (
        <Parte ico="🔗" tit="Altri collegamenti" col="var(--nota)" n={chiusi.length + nLegati} azione={puoScrivere ? ['＋ Collega', () => setCollega(true)] : null}>
          {chiusi.map((x) => <Riga key={x.id} ico="📅" tit="Prenotazione e ricetta" sotto={`com'era in agenda: «${x.tit}»${x.nre ? ` · ricetta ${x.nre}` : ''}`} onClick={() => vai('agenda', x.id)} />)}
          <CollegatoA x={{ tipo: 'evento', id: e.id }} c={c} soloElenco />
        </Parte>
      )}

      {/* modificare: una riga per cosa, con quello che c'è adesso; niente pulsanti sparsi */}
      {puoScrivere && <Fondo>{(visita || e.tipo === 'esame' || imaging) && <button type="button" className="sn-sec" onClick={() => setFoglio('fatto')}>{visita ? 'Non è stata fatta?' : 'Non è stato fatto?'}</button>}
        <ApriFoglio ico="✎" tit="Apri e cambia" sotto="quando, dove, cosa ha detto, da dove nasce, doppione">
        <section className="im-sez"><h3>Correggi</h3>
          <Riga ico="📅" tit="Quando" sotto={[cortoEv(e), e.ora && `ore ${e.ora}`].filter(Boolean).join(' · ')} onClick={() => modifica('eventi:quando', e.id)} />
          {e.tipo !== 'nota' && <Riga ico="🩺" tit="Chi e dove" sotto={[chi, e.dove].filter(Boolean).join(' · ') || 'non scritto'} onClick={() => modifica('eventi:chi', e.id)} />}
          <Riga ico="✍" tit={visita ? 'Cosa ha detto il medico' : imaging ? 'Il testo del referto' : TIPI_REFERTO.has(e.tipo) ? 'La conclusione del referto' : 'Note'} sotto={e.testo.trim() ? `${e.testo.trim().slice(0, 70)}${e.testo.trim().length > 70 ? '…' : ''}` : 'non ancora scritto'} onClick={() => modifica('eventi:detto', e.id)} />
          <Riga ico="🔗" tit="Cosa c’è prima e dopo" sotto={nasceDa.length ? nasceDa.map((x) => `${x.tit || TIPI_EVENTO[x.tipo]?.eti}, ${cortoEv(x)}`).join(' + ') : 'da nessun passo: apre un percorso suo'} onClick={() => modifica('collega', `e:${e.id}`)} />
          <Riga ico="🏷" tit="Nome e tipo" sotto={`${e.tit || '—'} · ${t.eti}`} onClick={() => modifica('eventi:cosa', e.id)} />
          <Riga ico="🗂" tit="Aree del corpo" sotto={e.aree.length ? e.aree.map((a) => c.aree.nome(a)).join(', ') : 'nessuna: sceglila, serve per i percorsi'} onClick={() => modifica('eventi:aree', e.id)} />
          {!visita && !semplice && <Riga ico="📄" tit="L'esito" sotto={st.esito ? 'arrivato' : 'da ricevere'} onClick={() => setFoglio('esito')} />}
        </section>
        <section className="im-sez"><h3>Aggiungi</h3>
          <Riga ico="📎" tit="Un documento" sotto="referto, lettera, foto o PDF" onClick={carica} />
          <Riga ico="➕" tit="Il passo dopo" sotto={visita ? 'cosa è successo dopo, o cosa c’è da fare' : 'la visita in cui l\'hai portato, o cosa è successo dopo'} onClick={prossimo} />
          <Riga ico="🔗" tit="Un collegamento" sotto="a un documento, una medicina o un'altra visita che c'è già" onClick={() => setCollega(true)} />
        </section>
        <section className="im-sez"><h3>Se è sbagliato</h3>
          {!semplice && <Riga ico="↩" tit={visita ? 'Non è stata fatta' : 'Non è stato fatto'} sotto="rimettila da fare, in agenda" onClick={() => setFoglio('fatto')} />}
          <Riga ico="⧉" tit="È un doppione" sotto="c'è già un'altra registrazione della stessa cosa: uniscile" onClick={() => setFoglio('doppione')} />
          <Riga ico="🗑" tit="Elimina" sotto="solo se è stata inserita per errore: per 30 giorni si può rimettere" onClick={() => {
            void chiedi(`Eliminare «${e.tit || t.eti}»?`, testoElimina(e, d), { si: 'Elimina', rosso: true })
              .then((ok) => { if (ok) void esegui(azioni.elimina('eventi', e.id)); });
          }} />
        </section>
        <button type="button" className="tf-link im-tutto" onClick={() => modifica('eventi', e.id)}>oppure rivedi tutto insieme</button>
      </ApriFoglio></Fondo>}
      {collega && <CollegaA x={{ tipo: 'evento', id: e.id }} c={c} propri={e.allegati.map((a) => `documento:${a.id}`)} chiudi={() => setCollega(false)} />}
      {foglio === 'doppione' && <FoglioDoppione e={e} c={c} chiudi={() => setFoglio(null)} />}

      {foglio === 'fatto' && <FoglioFatto e={e} c={c} cambia={() => modifica('eventi:quando', e.id)} chiudi={() => setFoglio(null)} />}
      {foglio === 'esito' && <FoglioEsitoFatto e={e} c={c} segnato={segnato?.stato ?? null} carica={carica} chiudi={() => setFoglio(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ fogli: un pezzo per volta, con i controlli */

/** «È un doppione»: si sceglie l'altra registrazione (stesso tipo, date vicine), si conferma, si uniscono. */
function FoglioDoppione({ e, c, chiudi }: { e: Evento; c: Comuni; chiudi: () => void }) {
  const [scelto, setScelto] = useState<Evento | null>(null);
  const [errore, setErrore] = useState<string>();
  const vicini = c.d.eventi.filter((x) => x.id !== e.id && x.tipo === e.tipo)
    .sort((a, b) => Math.abs(Date.parse(a.data) - Date.parse(e.data)) - Math.abs(Date.parse(b.data) - Date.parse(e.data))).slice(0, 8);
  async function unisci() {
    if (!scelto) { setErrore('Scegli prima l\'altra registrazione.'); return; }
    try { await azioni.fondi(e.id, scelto.id); await c.esegui(Promise.resolve()); chiudi(); } catch (x) { setErrore(messaggio(x)); }
  }
  return (
    <FoglioBasso titolo="È un doppione" chiudi={chiudi}>
      <div className="im-form">
        <p className="tf-foglio-sotto">Quale altra registrazione è la stessa cosa di <b>{e.tit}</b> ({cortoEv(e)})?</p>
        {!vicini.length && <p className="im-nota">Non c'è un'altra {TIPI_EVENTO[e.tipo]?.eti.toLowerCase() ?? 'registrazione'} nell'archivio.</p>}
        <div className="im-scelte" role="radiogroup">
          {vicini.map((x) => <button key={x.id} type="button" role="radio" aria-checked={scelto?.id === x.id} className={`im-scelta${scelto?.id === x.id ? ' on' : ''}`} onClick={() => { setScelto(x); setErrore(undefined); }}>
            <span aria-hidden="true">{TIPI_EVENTO[x.tipo]?.icona ?? '•'}</span><span><b>{x.tit}</b><small>{[cortoEv(x), x.dove].filter(Boolean).join(' · ')}</small></span></button>)}
        </div>
        {scelto && <p className="im-nota">«{scelto.tit}» {delEv(scelto)} sparisce: i suoi valori, documenti e collegamenti passano qui. Non si può annullare.</p>}
        {errore && err(errore)}
        {vicini.length > 0 && <button type="button" className="im-btn" onClick={() => void unisci()}>Unisci in questa</button>}
      </div>
    </FoglioBasso>
  );
}

/** Il passo «fatto»: si corregge (giorno, posto, medico) oppure si torna indietro, rimettendolo da fare. */
function FoglioFatto({ e, c, cambia, chiudi }: { e: Evento; c: Comuni; cambia: () => void; chiudi: () => void }) {
  const [errore, setErrore] = useState<string>();
  const [lavoro, setLavoro] = useState(false);
  const la = e.tipo === 'visita' ? 'la visita' : 'l\'esame';
  const chiusi = c.d.agenda.filter((x) => x.evento_id === e.id);
  const chiuso = chiusi[0];
  async function daFare() {
    setLavoro(true); setErrore(undefined);
    try {
      const s = await azioni.daFare(e.id);
      await c.esegui(Promise.resolve());
      chiudi(); c.vai('agenda', s.id);
    } catch (x) { setErrore(messaggio(x)); setLavoro(false); }
  }
  return (
    <FoglioBasso titolo={nomeFattoEvento(e)} chiudi={chiudi}>
      <div className="im-form">
        <Modifichi di={e.tit} cosa={`se è stat${e.tipo === 'visita' ? 'a fatta' : 'o fatto'} davvero (segnato ${giorno(e.data)})`} />
        <div className="esito-scelte">
          <button type="button" className="tf-riga" onClick={() => { chiudi(); cambia(); }}>
            <span className="tf-ico" aria-hidden="true">✎</span><span className="tf-t"><b>È fatto, ma correggo giorno, posto o medico</b><small>i dati restano, cambia solo quello che correggi</small></span><span className="tf-vai" aria-hidden="true">›</span>
          </button>
          <button type="button" className="tf-riga" disabled={!c.puoScrivere || lavoro} onClick={() => void daFare()}>
            <span className="tf-ico" aria-hidden="true">↩</span><span className="tf-t"><b>Non è {e.tipo === 'visita' ? 'stata fatta' : 'stato fatto'}: rimetti {la} da fare</b>
              <small>{chiusi.length > 1 ? `tornano in agenda com'erano (${chiusi.map((x) => `«${x.tit}»`).join(' e ')})` : chiuso ? `torna in agenda com'era («${chiuso.tit}»${chiuso.data ? `, ${cortoEv(chiuso)}` : ''})` : `torna in agenda${e.data > oggiIso() ? ` per ${ilEv(e)}` : ', da prenotare'}`}; questa registrazione si toglie</small></span>
          </button>
        </div>
        {errore && err(errore)}
        {c.puoScrivere && chiusi.map((x) => <button key={x.id} type="button" className="tf-link im-indietro" onClick={() => { void c.esegui(azioni.scollegaImpegno(x.id)).then(chiudi); }}>
          ⛓ «{x.tit}» non c'entra: scollegalo (torna da fare, questa registrazione resta)</button>)}
      </div>
    </FoglioBasso>
  );
}

/** L'esito: quello che c'è già (documenti, conclusione, valori), ognuno da aprire e cambiare; poi caricarlo, segnarlo arrivato o perso, e tornare indietro. */
function FoglioEsitoFatto({ e, c, segnato, carica, chiudi }: { e: Evento; c: Comuni; segnato: string | null; carica: () => void; chiudi: () => void }) {
  const att = esitoAtteso(e, c.d);
  const [doc, setDoc] = useState<string | null>(null);
  const nValori = c.d.misure.filter((m) => m.evento_id === e.id).length, haValori = nValori > 0;
  const testo = e.testo.trim(), haTesto = e.tipo === 'imaging' && Boolean(testo);
  const docs = [...e.allegati, ...c.d.documenti.filter((x) => x.evento_id === e.id && !e.allegati.some((a) => a.id === x.id))];
  const refDoc = docs.some(eReferto), haDoc = refDoc || haTesto, ce = docs.length > 0 || Boolean(testo) || haValori;
  const fai = (stato: 'ricevuto' | 'non_arriva' | null) => { chiudi(); void c.esegui(azioni.esito(c.d.profilo.id, e.id, stato)); };
  const va = (f: () => void) => () => { chiudi(); f(); };
  const aperto = doc ? c.d.documenti.find((x) => x.id === doc) : undefined;
  if (aperto) return <FoglioDoc doc={aperto} c={c} chiudi={chiudi} inScheda />;
  return (
    <FoglioBasso titolo="L'esito" chiudi={chiudi}>
      <div className="im-form im sn es-foglio">
        <p className="tf-foglio-sotto"><b>{e.tit}</b><br />Fatto {ilEv(e)}{e.dove ? `, ${e.dove}` : ''}
          {att && <><br />{testoAttesa(att).replace(/^f/, 'F')}.<br /><small className="esito-fonte">{fonteAttesa(att)}</small></>}</p>
        {ce && <section className="im-sez"><h3>Quello che c’è</h3>
          {docs.map((a) => <DocInScheda key={a.id} a={a} c={c} apriModifica={setDoc} />)}
          {testo && <Riga ico="💬" tit={e.tipo === 'imaging' ? 'Il testo del referto' : 'La conclusione'} sotto={`${testo.slice(0, 90)}${testo.length > 90 ? '…' : ''}`} {...(c.puoScrivere ? { dopo: <em className="doc-mod">modifica</em>, onClick: va(() => c.modifica('eventi:detto', e.id)) } : {})} />}
          {haValori && <Riga ico="📊" tit={nValori === 1 ? '1 valore' : `${nValori} valori`} sotto="tocca quello da correggere" dopo={<em className="doc-mod">apri</em>} onClick={va(() => c.vai('valori', `evento:${e.id}`))} />}
        </section>}
        {c.puoScrivere && <section className="im-sez"><h3>{ce ? 'Aggiungi' : 'È arrivato?'}</h3>
          <Riga ico="📄" tit={refDoc ? 'Un altro documento' : haValori || haTesto ? 'Il documento' : 'È arrivato: carico il referto'} sotto="foto o PDF" onClick={va(carica)} />
          {!testo && <Riga ico="💬" tit="La conclusione, a parole" sotto="com’è scritta sul referto" onClick={va(() => c.modifica('eventi:detto', e.id))} />}
          {e.tipo === 'esame' && <Riga ico="📊" tit={haValori ? 'Altri valori' : 'I valori'} sotto="quelli stampati sul referto" onClick={va(() => c.modifica('eventi:valori', e.id))} />}
          {!haValori && !haDoc && segnato !== 'ricevuto' && <Riga ico="✓" tit="Arrivato, niente da caricare" sotto="per esempio letto sul portale" onClick={() => fai('ricevuto')} />}
          {!haValori && !haDoc && segnato !== 'non_arriva' && <Riga ico="✕" tit="Non arriverà" sotto="per esempio un esame annullato" onClick={() => fai('non_arriva')} />}
        </section>}
        {segnato && !haValori && !haDoc && c.puoScrivere && <button type="button" className="tf-link im-indietro" onClick={() => fai(null)}>↩ non è ancora arrivato (torna indietro)</button>}
        {(haValori || haDoc) && <p className="im-nota">L’esito risulta arrivato perché c’è {nomiE([refDoc && 'il referto', haTesto && 'il testo del referto', haValori && 'qualche valore'])}. Se non è vero, toglilo da qui sopra.</p>}
      </div>
    </FoglioBasso>
  );
}
const nomiE = (l: (string | false)[]) => { const x = l.filter((y): y is string => Boolean(y)); return x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} e ${x.at(-1)!}`; };

/** Un valore del referto: correggerlo (un errore di battitura) o toglierlo (va nel cestino). Il valore resta quello stampato. */
function FoglioValore({ id, chiave, c, chiudi }: { id: string; chiave: string; c: Comuni; chiudi: () => void }) {
  const m = c.d.misure.find((x) => x.id === id);
  const a = m ? c.d.analiti.find((x) => x.id === m.analita_id) : undefined;
  const [v, setV] = useState({ valore: m?.valore !== null && m?.valore !== undefined ? String(m.valore).replace('.', ',') : '', testo: m?.testo ?? '', um: m?.um ?? '', data: m?.data ?? '' });
  const [errore, setErrore] = useState('');
  if (!m) return null;
  const salva = async () => {
    const n = v.valore.trim() ? Number(v.valore.trim().replace(',', '.')) : null;
    if (n !== null && Number.isNaN(n)) { setErrore('Il valore deve essere un numero (per un esito a parole usa la riga sotto)'); return; }
    const corpo: Record<string, unknown> = {};
    if (n !== m.valore) corpo.valore = n;
    if (v.testo.trim() !== m.testo) corpo.testo = v.testo.trim();
    if (v.um.trim() !== m.um) corpo.um = v.um.trim();
    if (v.data !== m.data) corpo.data = v.data;
    if (!Object.keys(corpo).length) { chiudi(); return; }
    try { await c.esegui(azioni.modifica('misure', m.id, corpo)); chiudi(); } catch (x) { setErrore(messaggio(x)); }
  };
  const togli = async () => {
    if (!await chiedi('Togliere questo valore?', `${a?.nome ?? 'Il valore'} del ${corto(m.data)} va nel cestino: per 30 giorni lo puoi rimettere.`, { si: 'Togli', rosso: true })) return;
    try { await c.esegui(azioni.elimina('misure', m.id)); chiudi(); } catch (x) { setErrore(messaggio(x)); }
  };
  return <div className="ov" role="dialog" aria-modal="true" aria-label="Questo valore" onClick={(x) => { if (x.target === x.currentTarget) chiudi(); }}>
    <div className="modal" style={{ maxWidth: 520 }}>
      <div className="mhead"><h2>{a?.nome ?? 'Valore'}</h2><button type="button" className="icon" aria-label="chiudi" onClick={chiudi}>✕</button></div>
      <div className="mbody pv-corpo">
        <p className="pv-nota">Correggi solo se l’hai scritto diverso dal referto. Il valore resta com’è stampato.</p>
        <div className="gd-due"><Testo eti="Valore" val={v.valore} metti={(x) => setV({ ...v, valore: x })} /><Testo eti="Unità" val={v.um} metti={(x) => setV({ ...v, um: x })} /></div>
        <Testo eti="Oppure l’esito a parole" val={v.testo} metti={(x) => setV({ ...v, testo: x })} ph="per esempio negativo" />
        <Testo eti="Data" tipo="date" val={v.data} metti={(x) => setV({ ...v, data: x })} />
        {errore && <p className="im-err" role="alert">{errore}</p>}
        <button type="button" className="pv-avanti" onClick={() => void salva()}>Salva la correzione</button>
        <div className="cu-az"><button type="button" className="tf-link" onClick={() => { chiudi(); c.vai('valore', chiave); }}>vedi nel tempo</button>
          <button type="button" className="tf-link" style={{ color: 'var(--male, #c0392b)' }} onClick={() => void togli()}>🗑️ togli questo valore</button></div>
      </div>
    </div>
  </div>;
}
