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
import { CosaDopo } from './CosaDopo';
import { testoElimina } from './elimina';
import { mancaDaScrivere, nonServe, nonMancaPiu, restaDaCompletare } from './DaScrivere';
import { MOTIVO_ETI } from './NonSiFa';
import { chiedi } from './Conferma';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { Evento, Impegno } from '@quadro/shared';
import { mese, TIPI_EVENTO, corto, gg, numero, oggiIso, giornoDi, cortoEv, delEv, ilEv } from './comuni';
import { azioni } from './dati';
import { messaggio } from '../api';
import type { Comuni } from './Quadro';
import type { Banda } from './Pannello';
import { FoglioBasso } from './Telefono';
import { esitoAtteso, testoAttesa, fonteAttesa } from './Esito';
import { FoglioNasceDa } from './Origini';
import { CollegaA, CollegatoA, RichiestoDa, ValoriRichiesti, collegatiA } from './Legami';
import { LinkDoc } from './Documenti';
import { ApriFoglio, Modifichi } from './Apri';
import { CosaManca, Parte, TestoLungo, vaiAParte, type Voce } from './Parti';
import { coloreDi, iconaDi, nomeDi, percorsi, percorsoDi } from './Percorsi';
import { serie } from './Valori';
import { TIPI_REFERTO } from './legamiCondizione';
import { TIPI_SCHEDA } from './Impegno';
import { SceltaMedico } from './Medico';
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
  if (segnato === 'ricevuto' || d.misure.some((m) => m.evento_id === e.id) || e.allegati.length > 0 || d.documenti.some((x) => x.evento_id === e.id)
    || (e.tipo === 'imaging' && e.testo.trim())) return 'arrivato';
  return esitoAtteso(e, d) ? 'atteso' : 'sconosciuto';
}
/** A che punto è un evento fatto, detto come lo direbbe una persona. */
export function statoEvento(e: Evento, d: Comuni['d']): Stato {
  const n = nati(e, d);
  if (e.tipo === 'visita') {
    const scritto = Boolean(e.testo.trim()) || n.tanti > 0;
    return { chip: scritto ? { t: 'Fatta', cl: 'ok' } : { t: 'Cosa ha detto?', cl: 'attesa' }, scritto, esito: true, portato: n.tanti > 0 };
  }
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
  return { titolo: e.tit || t.eti, sotto: `${t.eti} · ${cortoEv(e)}`,
    /* il colore è quello del TIPO (visita blu, esame verde…); l'area è un'etichetta a parte */
    banda: { colore: t.colore, icona: t.icona, chip: statoEvento(e, c.d).chip, ...(e.aree[0] ? { area: `${c.aree.icona(e.aree[0])} ${c.aree.nome(e.aree[0]).split(',')[0]!}` } : {}) } };
}

function Riga({ ico, tit, sotto, dopo, onClick, cl, role }: { ico: string; tit: ReactNode; sotto?: ReactNode; dopo?: ReactNode; onClick?: () => void; cl?: string; role?: string | undefined }) {
  const dentro = <><i aria-hidden="true">{ico}</i><span><b>{tit}</b>{sotto && <span className="im-s">{sotto}</span>}</span>{dopo ?? (onClick ? <em aria-hidden="true">›</em> : <span />)}</>;
  return onClick ? <button type="button" role={role} className={`im-r${cl ? ` ${cl}` : ''}`} onClick={onClick}>{dentro}</button> : <div className={`im-r${cl ? ` ${cl}` : ''}`}>{dentro}</div>;
}

type Foglio = 'quando' | 'detto' | 'esito' | 'nome' | 'aree' | 'fatto' | 'doppione' | 'passo' | 'nasce' | null;

/** Come si chiama il «fatto» di un evento: una visita al telefono o per messaggio è «sentito il medico». */
const DISTANZA = ['telefono', 'email', 'messaggio', 'video'];
export const nomeFattoEvento = (e: Evento) =>
  e.tipo === 'visita' ? (DISTANZA.includes(e.modalita) ? 'Sentito il medico' : 'Visita fatta') : e.tipo === 'esame' ? 'Esame fatto' : 'Fatto';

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
  const arrivo = [...e.allegati, ...d.documenti.filter((x) => x.evento_id === e.id)].map((x) => x.data_doc ?? (x.caricato ? giornoDi(x.caricato) : undefined)).filter((x): x is string => Boolean(x)).sort()[0]
    ?? (segnato?.stato === 'ricevuto' ? giornoDi(segnato.segnato) : undefined);
  const carica = () => nuovo(e.tipo === 'visita' ? `documento::e:${e.id}` : `documento:referto:e:${e.id}`);
  const prossimo = () => modifica('riunisci:', e.id);
  const prescrivi = () => modifica('prescrizioni', e.id);

  /* «Adesso»: una frase e un pulsante */
  const adesso: { cl: string; tit: string; nota?: string; btn?: [string, () => void]; altri?: [string, () => void][] } | null =
    e.data > oggiIso() ? { cl: 'rosso', tit: `È segnata come fatta, ma la data è ${giorno(e.data)}`,
      nota: visita ? 'se la visita è ancora da fare, spostala in agenda: resta prenotata per quel giorno' : 'se è ancora da fare, spostalo in agenda: resta prenotato per quel giorno',
      btn: ['📅 È da fare: spostala in agenda', () => setFoglio('fatto')], altri: [['è già stata fatta: correggi la data', () => setFoglio('quando')]] }
    : visita ? null
    : att ? { cl: att.ritardo ? 'rosso' : 'ambra', tit: att.ritardo ? 'L\'esito è in ritardo' : 'Esito da ricevere', nota: testoAttesa(att),
      btn: ['📄 Carica il referto', carica], altri: [['arrivato, niente da caricare', () => void esegui(azioni.esito(d.profilo.id, e.id, 'ricevuto'))], ['non arriverà', () => void esegui(azioni.esito(d.profilo.id, e.id, 'non_arriva'))]] }
    : st.esitoStato === 'sconosciuto' ? { cl: 'ambra', tit: "C'è il referto?", nota: "è passato molto tempo e qui non c'è niente: se ce l'hai caricalo, se non arriverà segnalo",
      btn: ['📄 Carica il referto', carica], altri: [['arrivato, niente da caricare', () => void esegui(azioni.esito(d.profilo.id, e.id, 'ricevuto'))], ['non arriverà', () => void esegui(azioni.esito(d.profilo.id, e.id, 'non_arriva'))]] }
    : st.esitoStato === 'non_arriva' ? { cl: 'verde', tit: "L'esito non arriverà", nota: 'segnato così; se invece arriva, caricalo',
      btn: ['📄 È arrivato: carica il referto', carica], altri: [["↩ non è vero: l'esito è ancora da ricevere", () => void esegui(azioni.esito(d.profilo.id, e.id, null))]] }
    : !st.portato && visitaDopo ? { cl: 'verde', tit: `Esito arrivato: portalo alla visita ${visitaDopo.data ? `di ${giorno(visitaDopo.data)}` : 'da prenotare'}`,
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
  const conDiag = TIPI_REFERTO.has(e.tipo) && attive.length > 0;
  const mancaScr = mancaDaScrivere(e, d);
  const manca: Voce[] = puoScrivere ? [
    ...(visita ? [
      { t: 'Cosa ha detto il medico', s: 'con parole tue: come sta, cosa cambia', ok: st.scritto, az: ['✍ Scrivi', () => setFoglio('detto')] as [string, () => void] },
      { t: 'Prossimi passi', s: 'esami, medicine o controlli chiesti', ok: n.tanti > 0, az: ['＋ Aggiungi', () => setFoglio('passo')] as [string, () => void] },
      /* 0030: quello spuntato in «Cosa ha deciso» resta da scrivere finché non c'è (prova caregiver 14/12) */
      ...(e.da_scrivere.includes('cure') ? [{ t: 'Le cure decise', s: mancaScr.includes('cure') ? 'segnata in «Cosa ha deciso»: scrivila' : 'scritte', ok: !mancaScr.includes('cure'), az: ['＋ Scrivile', prescrivi] as [string, () => void], col: 'var(--terapia)',
        piu: ['non serve più', () => void esegui(nonServe(e, 'cure'))] as [string, () => void] }] : []),
      ...(e.da_scrivere.includes('diagnosi') ? [{ t: 'La diagnosi detta', s: mancaScr.includes('diagnosi') ? 'segnata in «Cosa ha deciso»: scrivila' : 'scritta', ok: !mancaScr.includes('diagnosi'), az: ['＋ Scrivila', () => nuovo(`condizioni:da:${e.id}`)] as [string, () => void], col: 'var(--diagnosi)',
        piu: ['non serve più', () => void esegui(nonServe(e, 'diagnosi'))] as [string, () => void] }] : []),
    ] : [
      { t: 'Esito', s: 'il referto, o segna che non arriverà', ok: st.esito || st.esitoStato === 'non_arriva', az: ['📄 Esito', () => setFoglio('esito')] as [string, () => void], col: 'var(--esame)' },
      ...(e.tipo === 'esame' ? [{ t: 'Valori', s: 'quelli stampati sul referto', ok: valori.length > 0 || st.esitoStato === 'non_arriva', az: ['＋ Valori', () => modifica('eventi', e.id)] as [string, () => void], col: 'var(--esame)' }] : []),
      { t: 'Portato al medico', s: 'la visita in cui l\'ha visto', ok: st.portato || st.esitoStato === 'non_arriva', az: ['＋ Segna', prossimo] as [string, () => void], col: 'var(--visita)' },
    ]),
    /* 0042: i pezzi saltati raccontando la visita («detto» e «deciso» sono già le prime due righe) */
    ...(restaDaCompletare(e, d).includes('chi') ? [{ t: 'Chi l’ha vista', s: 'lasciato per dopo', ok: false, az: ['＋ Medico', () => setFoglio('quando')] as [string, () => void], col: 'var(--visita)', piu: ['non serve più', () => void esegui(nonMancaPiu(e, 'chi'))] as [string, () => void] }] : []),
    ...(restaDaCompletare(e, d).includes('percorso') ? [{ t: 'Dove va nella storia', s: 'da quale passo nasce', ok: false, az: ['Collega', () => setFoglio('nasce')] as [string, () => void], col: 'var(--visita)', piu: ['non serve più', () => void esegui(nonMancaPiu(e, 'percorso'))] as [string, () => void] }] : []),
    /* «A cosa serve»: un esame «da capire» chiede la sua risposta, non una diagnosi (13/12/2026) */
    ...(TIPI_REFERTO.has(e.tipo) && e.scopo === 'capire' ? [{ t: 'La risposta', s: e.risposta ? 'scritta' : `serviva a capire${e.scopo_motivo ? `: ${e.scopo_motivo}` : ''}`, ok: Boolean(e.risposta), az: ['Rispondi', () => vaiAParte(`scopo-${e.id}`)] as [string, () => void], col: 'var(--imaging)' }]
      : TIPI_REFERTO.has(e.tipo) && e.scopo === 'non_so' ? [{ t: 'A cosa serve', s: 'da chiedere al medico', ok: false, az: ['Scrivilo', () => vaiAParte(`scopo-${e.id}`)] as [string, () => void], col: 'var(--imaging)' }] : []),
    /* 13/12/2026: solo se c'è una diagnosi vicina da proporre; da un esame non se ne crea una nuova */
    ...(conDiag && diagVicine > 0 && e.scopo !== 'capire' && e.scopo !== 'non_so' ? [{ t: 'Di quale diagnosi è', s: `proposte: ${diagOrdinate.filter((x) => x.peso === 1).slice(0, 2).map((x) => x.p.nome.toLowerCase()).join(', ')}`, ok: sueDiag.length > 0, az: ['Collega', () => vaiAParte(`diag-${e.id}`)] as [string, () => void], col: 'var(--diagnosi)' }] : []),
    { t: visita ? 'Foto del referto o della lettera' : 'Il documento', s: 'così lo ritrovi quando serve', ok: docs.length > 0, az: ['＋ Foto', carica] as [string, () => void], col: 'var(--nota)' },
  ] : [];

  const statoImpegno = (s: (typeof n.prescritti)[number]) => (s.non_si_fa ? `non si farà · ${MOTIVO_ETI[s.non_si_fa_motivo]?.toLowerCase() ?? ''}` : s.data ? (gg(s.data) < 0 ? 'passato: fatto?' : `fissato ${cortoEv(s)}`) : `da prenotare${s.entro ? ` entro ${corto(s.entro)}` : ''}`);

  return (
    <div className="im" style={{ ['--t' as string]: t.colore }}>

      <div className="im-quando">
        <span className="im-cal" aria-hidden="true"><small>{new Date(`${e.data}T12:00:00`).toLocaleDateString('it-IT', { month: 'short' })}</small><b>{e.data_precisa === 'mese' ? '·' : Number(e.data.slice(8, 10))}</b>
          <span>{new Date(`${e.data}T12:00:00`).getFullYear()}</span></span>
        <button type="button" className="im-q" disabled={!puoScrivere} onClick={() => setFoglio('quando')} aria-label="Cambia giorno, posto o medico">
          <small className="im-q-eti">{nomeFattoEvento(e)}</small>
          <b>{e.data_precisa === 'mese' ? `A ${mese(e.data)}` : e.data_fine ? `${giorno(e.data)} – ${giorno(e.data_fine)}` : gg(e.data) === 0 ? 'Oggi' : gg(e.data) === -1 ? 'Ieri' : giorno(e.data)}{e.ora ? ` alle ${e.ora}` : e.momento ? `, di ${e.momento}` : ''}</b>
          {!visita && (e.dove || chi) && <span>{[e.dove, chi].filter(Boolean).join(' · ')}</span>}
          {visita && <span>{e.data > oggiIso() ? 'segnata fatta' : `visita fatta · ${fa(e.data)}`}</span>}
          {!visita && arrivo && <span className="im-q-esito">esito arrivato il {corto(arrivo)}</span>}
        </button>
        {puoScrivere && <button type="button" className="im-mod" onClick={() => setFoglio('quando')} aria-label="Cambia giorno, posto o medico">✎</button>}
      </div>
      {puoScrivere && !visita && segnato && <button type="button" className="tf-link im-nonfatta" onClick={() => setFoglio('esito')}>📄 Esito segnato «{segnato.stato === 'non_arriva' ? 'non arriverà' : 'arrivato, niente da caricare'}» · cambia</button>}
      {puoScrivere && (visita || e.tipo === 'esame' || imaging) && <button type="button" className="tf-link im-nonfatta" onClick={() => setFoglio('fatto')}>↩ {visita ? 'Non è stata fatta? Rimettila da fare' : 'Non è stato fatto? Rimettilo da fare'}</button>}

      {/* 16/12/2026 (canvas NE1): il percorso a vista, sopra; poi cosa manca, compatto */}
      <DoveSta e={e} c={c} nasceDa={nasceDa} nati={[...n.figli, ...n.prescritti]} perc={perc ? { id: perc.radice.id, nome: nomeDi(perc, d) } : null}
        cambia={puoScrivere ? () => setFoglio('nasce') : null} />
      <CosaManca voci={manca} />
      {((visita && (e.dove || chi)) || e.accompagna || e.canale || e.indirizzo || e.telefono || e.codice || e.altri_medici.length > 0) && (
        <section className="im-sez"><h3>Chi e dove{puoScrivere && <button type="button" className="im-mod-t" onClick={() => setFoglio('quando')}>cambia</button>}</h3>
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

      {e.testo.trim() && (
        <section className="im-sez"><h3>{visita ? 'Cosa ha detto il medico' : imaging ? 'Il referto' : 'Note'}
          {puoScrivere && <button type="button" className="im-mod-t" onClick={() => setFoglio('detto')}>✎ cambia</button>}</h3>
          <TestoLungo testo={e.testo} />
        </section>
      )}

      {(valori.length > 0 || (e.tipo === 'esame' && puoScrivere)) && (
        <Parte ico="📊" tit="Valori · come stampati" col="var(--esame)" n={valori.length} max={6}
          azione={puoScrivere ? ['＋ Valore', () => modifica('eventi', e.id)] : null}
          tutti={() => vai('valori', `evento:${e.id}`)} vuoto="Nessuno ancora: aggiungi quelli scritti sul referto."
          voci={valori.map((s) => { const m = s.misure[0]!; const o = m.orig ?? m;
            const rif = o.min !== null && o.max !== null ? `${numero(o.min)}–${numero(o.max)}` : o.min !== null ? `≥ ${numero(o.min)}` : o.max !== null ? `≤ ${numero(o.max)}` : '';
            return (
              <button key={s.chiave} type="button" className="vr" onClick={() => vai('valore', s.chiave)}>
                <span className="vr-n"><span>{s.a.nome}{s.spec && <small> · {s.spec}</small>}</span>{rif && <small>rif. {rif}</small>}</span>
                <b>{o.valore !== null ? numero(o.valore) : m.testo}</b><span className="vr-u">{o.um}</span>
              </button>); })} />
      )}

      {(padre || ancheDa.length > 0) && !visita && <RichiestoDa e={e} c={c} />}
      {!conRichieste ? null : <ValoriRichiesti e={e} c={c} />}


      {(n.tanti > 0 || puoScrivere) && (
        <Parte ico="📋" tit={visita ? 'Cosa ha deciso' : 'Il seguito'} col="var(--terapia)" n={n.tanti} id={`nato-${e.id}`}
          azione={puoScrivere ? ['＋ Aggiungi', () => setFoglio('passo')] : null} vuoto="Nessuno ancora: aggiungi cosa è stato deciso."
          voci={[
            ...n.prescritti.map((x) => <Riga key={x.id} ico={TIPI_EVENTO[x.tipo]?.icona ?? '⏳'} tit={x.tit} sotto={statoImpegno(x)}
              dopo={x.non_si_fa ? <span className="ml-chip">non si farà</span> : <span className={`ml-chip ${x.data && gg(x.data) < 0 ? 'tardi' : 'attesa'}`}>da fare</span>} onClick={() => vai('agenda', x.id)} />),
            ...n.figli.map((x) => <Riga key={x.id} ico={TIPI_EVENTO[x.tipo]?.icona ?? '•'} tit={x.tit || TIPI_EVENTO[x.tipo]?.eti} sotto={`${TIPI_EVENTO[x.tipo]?.eti ?? ''} · fatto ${cortoEv(x)}`}
              dopo={<span className="ml-chip ok">fatto</span>} onClick={() => vai('storia', x.id)} />),
            ...n.terapie.map((f) => <Riga key={f.id} ico="💊" tit={f.nome} sotto={[f.dose, f.freq].filter(Boolean).join(' · ') || 'terapia'}
              dopo={<span className={`ml-chip ${f.sospeso ? '' : 'ok'}`}>{f.sospeso ? 'sospesa' : 'in corso'}</span>} onClick={() => vai('farmaco', f.id)} />),
            ...n.condizioni.map((x) => <Riga key={x.id} ico="⚕" tit={x.nome} sotto="diagnosi indicata qui · nel quadro clinico" onClick={() => vai('condizione', x.id)} />),
          ]} />
      )}

      {TIPI_REFERTO.has(e.tipo) && <ACosaServe e={e} d={d} aree={aree} personaId={c.personaId} puoScrivere={puoScrivere} esegui={esegui} vai={vai} scriviConclusione={() => setFoglio('detto')} />}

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

      {(docs.length > 0 || puoScrivere) && (
        <Parte ico="📎" tit="Documenti" col="var(--nota)" n={docs.length} azione={puoScrivere ? ['＋ Carica', carica] : null}
          vuoto="Nessuno ancora: referto, lettera, foto." voci={docs.map((a) => <LinkDoc key={a.id} a={a} className="dt-doc" />)} />)}

      {(chiuso || legati) && (
        <Parte ico="🔗" tit="Altri collegamenti" col="var(--nota)" n={chiusi.length + nLegati} azione={puoScrivere ? ['＋ Collega', () => setCollega(true)] : null}>
          {chiusi.map((x) => <Riga key={x.id} ico="📅" tit="Prenotazione e ricetta" sotto={`com'era in agenda: «${x.tit}»${x.nre ? ` · ricetta ${x.nre}` : ''}`} onClick={() => vai('agenda', x.id)} />)}
          <CollegatoA x={{ tipo: 'evento', id: e.id }} c={c} soloElenco />
        </Parte>
      )}

      {/* modificare: una riga per cosa, con quello che c'è adesso; niente pulsanti sparsi */}
      {puoScrivere && <ApriFoglio ico="✎" tit="Correggi o altro" sotto="nome, aree, non è stata fatta, doppione">
        <section className="im-sez"><h3>Correggi</h3>
          <Riga ico="📅" tit="Giorno, posto, medico" sotto={[cortoEv(e), e.ora && `ore ${e.ora}`, e.dove, chi].filter(Boolean).join(' · ')} onClick={() => setFoglio('quando')} />
          <Riga ico="✍" tit={visita ? 'Cosa ha detto il medico' : imaging ? 'Il testo del referto' : TIPI_REFERTO.has(e.tipo) ? 'La conclusione del referto' : 'Note'} sotto={e.testo.trim() ? `${e.testo.trim().slice(0, 70)}${e.testo.trim().length > 70 ? '…' : ''}` : 'non ancora scritto'} onClick={() => setFoglio('detto')} />
          <Riga ico="↪" tit="Da dove nasce" sotto={nasceDa.length ? nasceDa.map((x) => `${x.tit || TIPI_EVENTO[x.tipo]?.eti}, ${cortoEv(x)}`).join(' + ') : 'da nessun passo: apre un percorso suo'} onClick={() => setFoglio('nasce')} />
          <Riga ico="🏷" tit="Nome e tipo" sotto={`${e.tit || '—'} · ${t.eti}`} onClick={() => setFoglio('nome')} />
          <Riga ico="🗂" tit="Aree del corpo" sotto={e.aree.length ? e.aree.map((a) => c.aree.nome(a)).join(', ') : 'nessuna: sceglila, serve per i percorsi'} onClick={() => setFoglio('aree')} />
          {!visita && <Riga ico="📄" tit="L'esito" sotto={st.esito ? 'arrivato' : 'da ricevere'} onClick={() => setFoglio('esito')} />}
        </section>
        <section className="im-sez"><h3>Aggiungi</h3>
          <Riga ico="📎" tit="Un documento" sotto="referto, lettera, foto o PDF" onClick={carica} />
          <Riga ico="➕" tit="Il passo dopo" sotto={visita ? 'esami, medicine o controlli chiesti, o cosa è successo dopo' : 'la visita in cui l\'hai portato, o cosa è successo dopo'} onClick={visita ? prescrivi : prossimo} />
          <Riga ico="🔗" tit="Un collegamento" sotto="a un documento, una medicina o un'altra visita che c'è già" onClick={() => setCollega(true)} />
        </section>
        <section className="im-sez"><h3>Se è sbagliato</h3>
          <Riga ico="↩" tit={visita ? 'Non è stata fatta' : 'Non è stato fatto'} sotto="rimettila da fare, in agenda" onClick={() => setFoglio('fatto')} />
          <Riga ico="⧉" tit="È un doppione" sotto="c'è già un'altra registrazione della stessa cosa: uniscile" onClick={() => setFoglio('doppione')} />
          <Riga ico="🗑" tit="Elimina" sotto="solo se è stata inserita per errore: non si può annullare" onClick={() => {
            void chiedi(`Eliminare «${e.tit || t.eti}»?`, testoElimina(e, d), { si: 'Elimina', rosso: true })
              .then((ok) => { if (ok) void esegui(azioni.elimina('eventi', e.id)); });
          }} />
        </section>
        <button type="button" className="tf-link im-tutto" onClick={() => modifica('eventi', e.id)}>oppure apri il modulo con tutti i campi insieme</button>
      </ApriFoglio>}
      {collega && <CollegaA x={{ tipo: 'evento', id: e.id }} c={c} propri={e.allegati.map((a) => `documento:${a.id}`)} chiudi={() => setCollega(false)} />}
      {foglio === 'passo' && <FoglioPasso e={e} c={c} prescrivi={prescrivi} prossimo={prossimo} chiudi={() => setFoglio(null)} />}
      {foglio === 'doppione' && <FoglioDoppione e={e} c={c} chiudi={() => setFoglio(null)} />}

      {foglio === 'fatto' && <FoglioFatto e={e} c={c} cambia={() => setFoglio('quando')} chiudi={() => setFoglio(null)} />}
      {foglio === 'quando' && <FoglioQuando e={e} c={c} chiudi={() => setFoglio(null)} />}
      {foglio === 'detto' && <FoglioDetto e={e} c={c} chiudi={() => setFoglio(null)} />}
      {foglio === 'nome' && <FoglioNome e={e} c={c} chiudi={() => setFoglio(null)} />}
      {foglio === 'nasce' && <FoglioNasceDa d={d} titolo={`Da dove nasce «${e.tit || t.eti}»?`} ora={nasceDa.map((x) => x.id)} escludi={e.id} data={e.data}
        primo={perc?.radice.id ?? null} chiudi={() => setFoglio(null)} salva={(o) => void esegui(azioni.modifica('eventi', e.id, { origine_id: o[0] ?? null, anche_da: o.slice(1) }))} />}
      {foglio === 'aree' && <FoglioAree e={e} c={c} chiudi={() => setFoglio(null)} />}
      {foglio === 'esito' && <FoglioEsitoFatto e={e} c={c} segnato={segnato?.stato ?? null} carica={carica} chiudi={() => setFoglio(null)} />}
    </div>
  );
}

/** «2 mesi fa», «3 giorni fa»: quanto tempo è passato. */
function fa(iso: string) {
  const g = -gg(iso);
  if (g <= 0) return 'oggi';
  if (g === 1) return 'ieri';
  if (g < 31) return `${g} giorni fa`;
  const m = Math.round(g / 30.4);
  if (m < 12) return `${m} ${m === 1 ? 'mese' : 'mesi'} fa`;
  const a = Math.round(m / 12);
  return `${a} ${a === 1 ? 'anno' : 'anni'} fa`;
}

/** 16/12/2026 (canvas NE1): dove sta questo passo nel suo percorso, a vista: da dove nasce, lui, cosa ne è nato. */
function DoveSta({ e, c, nasceDa, nati: figli, perc, cambia }: { e: Evento; c: Comuni; nasceDa: Evento[]; nati: (Evento | Impegno)[]; perc: { id: string; nome: string } | null; cambia: (() => void) | null }) {
  const { vai } = c;
  const nome = (x: Evento | Impegno) => x.tit || TIPI_EVENTO[x.tipo]?.eti || '';
  const quando = (x: Evento | Impegno) => ('fatto' in x ? (x.data ? cortoEv(x) : x.entro ? `entro ${corto(x.entro)}` : 'da prenotare') : cortoEv(x));
  return (
    <section className="ds" aria-label="Dove sta nel percorso">
      <div className="ds-lab">{perc ? perc.nome : 'Dove sta'} · dove sta</div>
      {nasceDa.slice(0, 2).map((x) => <button key={x.id} type="button" className="ds-f fatto" onClick={() => vai('storia', x.id)}><i /><span><b>{nome(x)}</b><small>{cortoEv(x)}</small></span></button>)}
      {!nasceDa.length && <div className="ds-f vuoto"><i /><span><small>è l’inizio del percorso</small></span></div>}
      <div className={`ds-f qui${nasceDa.length ? ' l1' : ''}`}><i /><span><b>{nome(e)} <em>questa</em></b><small>{cortoEv(e)}</small></span></div>
      {figli.slice(0, 3).map((x) => <button key={x.id} type="button" className={`ds-f nato${nasceDa.length ? ' l2' : ' l1'}`} onClick={() => vai('fatto' in x ? 'agenda' : 'storia', x.id)}><i /><span><b>{nome(x)} <em>nasce qui</em></b><small>{quando(x)}</small></span></button>)}
      {figli.length > 3 && <div className="ds-piu">+{figli.length - 3} nate qui</div>}
      <div className="ds-sotto">
        <span>{nasceDa.length ? `nasce da ${nasceDa.map((x) => nome(x).toLowerCase()).join(' e ')}` : 'apre un percorso suo'}</span>
        {cambia && <button type="button" className="tf-link" onClick={cambia}>cambia aggancio</button>}
        {perc && <button type="button" className="tf-link" onClick={() => vai('percorso', perc.id)}>percorso ›</button>}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ fogli: un pezzo per volta, con i controlli */

/** «Aggiungi un prossimo passo»: le scelte più comuni in chiaro, poi tutte le altre. */
function FoglioPasso({ e, c, prescrivi, prossimo, chiudi }: { e: Evento; c: Comuni; prescrivi: () => void; prossimo: () => void; chiudi: () => void }) {
  const visita = e.tipo === 'visita';
  const nasce = (che: string) => { chiudi(); c.nuovo(`nasce:${che}:${e.id}`); };
  /* 14/12/2026 (mockup Ord5–Ord6): prima fatto o da fare, poi il tipo con l'icona; il «come» di una visita al passo dopo */
  return (
    <FoglioBasso titolo="Cosa viene dopo?" chiudi={chiudi}>
      <div className="im-form">
        <Modifichi di={e.tit} cosa="Aggiungi il passo dopo" />
        <CosaDopo vai={nasce} partenza="dafare"
          sopra={visita ? { ico: '📋', t: 'Quello che ha chiesto il medico', s: 'esami, medicine o controlli: diventano cose da fare, con la ricetta se serve', fai: () => { chiudi(); prescrivi(); } } : undefined} />
      </div>
    </FoglioBasso>
  );
}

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

/** Nel modulo «Quando e dove» il medico passa nel form come campo «medico», con «＋ Un altro medico…». */
function MedicoForm({ iniziale, c }: { iniziale: string; c: Comuni }) {
  const [v, setV] = useState(iniziale);
  return <><input type="hidden" name="medico" value={v} /><SceltaMedico val={v} cambia={setV} medici={c.d.medici} personaId={c.personaId} vuoto="—" /></>;
}
export function FoglioQuando({ e, c, chiudi }: { e: Evento; c: Comuni; chiudi: () => void }) {
  const [errore, setErrore] = useState<string>();
  async function salva(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const v = (k: string) => String(f.get(k) ?? '').trim();
    /* 0042: se del giorno si sa solo il mese, resta il mese finché non si scrive un giorno vero */
    const soloMese = e.data_precisa === 'mese' && !v('data');
    if (!v('data') && !soloMese) { setErrore('Manca il giorno.'); return; }
    if (v('data') > oggiIso()) { setErrore('Il giorno è nel futuro: una cosa fatta ha una data passata. Se è ancora da fare, va in agenda.'); return; }
    if (v('ora') && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v('ora'))) { setErrore('L\'ora va scritta come 08:30.'); return; }
    const medico_id = v('medico') || null;
    const nomeMedico = medico_id ? c.d.medici.find((m) => m.id === medico_id)?.nome ?? '' : '';
    await c.esegui(azioni.modifica('eventi', e.id, { ...(soloMese ? {} : { data: v('data') }), ora: v('ora'), dove: v('dove'), medico_id, chi: medico_id ? nomeMedico : v('chi') }));
    chiudi();
    /* 14/12/2026 (prova caregiver B12): le cose nate da qui con il vecchio giorno o il vecchio medico si aggiornano insieme, se si vuole */
    const nuovoG = v('data') || e.data, cambiaG = nuovoG !== e.data, cambiaM = medico_id !== e.medico_id;
    const imp = cambiaM ? c.d.agenda.filter((a) => a.origine_id === e.id && !a.fatto && a.medico_id === e.medico_id) : [];
    const dia = cambiaG ? c.d.condizioni.filter((x) => x.origine_id === e.id && x.dal === e.data) : [];
    const doc = cambiaG ? [...e.allegati, ...c.d.documenti.filter((x) => x.evento_id === e.id)].filter((x, i, l) => x.data_doc === e.data && l.findIndex((y) => y.id === x.id) === i) : [];
    if (!imp.length && !dia.length && !doc.length) return;
    const voci = [imp.length && `${imp.length === 1 ? 'il controllo nato da qui' : `${imp.length} impegni nati da qui`}: medico ${nomeMedico || 'nessuno'}`,
      dia.length && `${dia.length === 1 ? 'la diagnosi' : `${dia.length} diagnosi`}: «da quando» ${corto(nuovoG)}`, doc.length && `${doc.length === 1 ? 'il documento' : `${doc.length} documenti`}: data ${corto(nuovoG)}`].filter(Boolean);
    if (!(await chiedi('Aggiorno anche le cose nate da qui?', `Avevano il vecchio ${[cambiaG && 'giorno', cambiaM && 'medico'].filter(Boolean).join(' e ')}:\n• ${voci.join('\n• ')}`, { si: 'Sì, aggiorna' }))) return;
    await c.esegui((async () => {
      for (const a of imp) await azioni.modifica('agenda', a.id, { medico_id });
      for (const x of dia) await azioni.modifica('condizioni', x.id, { dal: nuovoG });
      for (const x of doc) await azioni.modifica('allegati', x.id, { data_doc: nuovoG });
    })());
  }
  return (
    <FoglioBasso titolo={`Quando e dove è stat${e.tipo === 'visita' ? 'a fatta la visita' : 'o fatto l\'esame'}`} chiudi={chiudi}>
      <form className="im-form" onSubmit={(x) => void salva(x)} noValidate>
        <Modifichi di={e.tit} cosa={`il giorno in cui è stat${e.tipo === 'visita' ? 'a fatta' : 'o fatto'}, il posto e il medico`} solo="giorno, ora, posto e medico (non l'esito)" />
        <div className="im-due"><label>{e.data_precisa === 'mese' ? `Che giorno · era a ${mese(e.data)}, scrivilo se te lo ricordi` : 'Che giorno *'}<input type="date" name="data" max={oggiIso()} defaultValue={e.data_precisa === 'mese' ? '' : e.data} /></label>
          <label>A che ora<input type="time" name="ora" defaultValue={e.ora} /></label></div>
        <label>Dove<input name="dove" defaultValue={e.dove} placeholder="es. Ospedale San Carlo, ambulatorio 3" /></label>
        <div className="im-due"><label>Medico (dalla rubrica)<MedicoForm iniziale={e.medico_id ?? ''} c={c} /></label>
          <label>Oppure scritto a mano<input name="chi" defaultValue={e.medico_id ? '' : e.chi} placeholder="nome come sul referto" /></label></div>
        {errore && err(errore)}
        <button className="im-btn">Salva</button>
      </form>
    </FoglioBasso>
  );
}

function FoglioDetto({ e, c, chiudi }: { e: Evento; c: Comuni; chiudi: () => void }) {
  const [errore, setErrore] = useState<string>();
  const visita = e.tipo === 'visita';
  async function salva(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const testo = String(new FormData(ev.currentTarget).get('testo') ?? '').trim();
    if (!testo && !e.testo.trim()) { setErrore(visita ? 'Scrivi almeno una frase: anche solo «tutto stabile, controllo tra 6 mesi».' : 'Scrivi il testo, o chiudi senza salvare.'); return; }
    await c.esegui(azioni.modifica('eventi', e.id, { testo }));
    chiudi();
    if (visita && !e.testo.trim() && testo) c.modifica('prescrizioni', e.id);
  }
  return (
    <FoglioBasso titolo={visita ? 'Cosa ha detto il medico' : e.tipo === 'imaging' ? 'Il testo del referto' : TIPI_REFERTO.has(e.tipo) ? 'La conclusione del referto' : 'Note sull\'esame'} chiudi={chiudi}>
      <form className="im-form" onSubmit={(x) => void salva(x)} noValidate>
        <Modifichi di={e.tit} cosa={visita ? 'cosa ha detto il medico' : e.tipo === 'imaging' ? 'il testo del referto' : 'le note'} solo="questo testo" />
        <label>{visita ? 'Con parole tue' : e.tipo === 'imaging' ? 'Copia le conclusioni come sono scritte' : 'Quello che vuoi ricordare'}
          <textarea name="testo" rows={7} defaultValue={e.testo} autoFocus
            placeholder={visita ? 'es. Pressione buona. Continua la terapia. Rifare gli esami del sangue tra 3 mesi, poi controllo.' : ''} /></label>
        {visita && !e.testo.trim() && <p className="im-nota">Dopo il salvataggio ti chiedo se ha prescritto esami, medicine o controlli: diventano i prossimi passi.</p>}
        {errore && err(errore)}
        <button className="im-btn">Salva</button>
      </form>
    </FoglioBasso>
  );
}

function FoglioNome({ e, c, chiudi }: { e: Evento; c: Comuni; chiudi: () => void }) {
  const [errore, setErrore] = useState<string>();
  async function salva(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const tit = String(f.get('tit') ?? '').trim();
    if (!tit) { setErrore('Serve un nome, per esempio «Ecocardiogramma».'); return; }
    await c.esegui(azioni.modifica('eventi', e.id, { tit, tipo: String(f.get('tipo')) }));
    chiudi();
  }
  return (
    <FoglioBasso titolo="Nome e tipo" chiudi={chiudi}>
      <form className="im-form" onSubmit={(x) => void salva(x)} noValidate>
        <Modifichi di={e.tit} cosa="il nome e il tipo" solo="come si chiama e che cos'è" />
        <label>Come si chiama *<input name="tit" defaultValue={e.tit} /></label>
        <label>Che cos'è<select name="tipo" defaultValue={e.tipo}>{[...TIPI_SCHEDA, 'nota'].map((x) => <option key={x} value={x}>{TIPI_EVENTO[x]?.eti ?? x}</option>)}</select></label>
        {errore && err(errore)}
        <button className="im-btn">Salva</button>
      </form>
    </FoglioBasso>
  );
}

function FoglioAree({ e, c, chiudi }: { e: Evento; c: Comuni; chiudi: () => void }) {
  const [sel, setSel] = useState(new Set(e.aree));
  const [errore, setErrore] = useState<string>();
  async function salva(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (!sel.size) { setErrore('Scegli almeno un\'area: serve per trovarlo e metterlo nel percorso giusto.'); return; }
    await c.esegui(azioni.modifica('eventi', e.id, { aree: [...sel] }));
    chiudi();
  }
  return (
    <FoglioBasso titolo="Aree del corpo" chiudi={chiudi}>
      <form className="im-form" onSubmit={(x) => void salva(x)} noValidate>
        <Modifichi di={e.tit} cosa="le aree del corpo" solo="le aree: servono a metterla nel percorso giusto. Puoi sceglierne più di una" />
        <div className="im-scelte">
          {c.aree.tutte.map((a) => { const on = sel.has(a.id); return (
            <button key={a.id} type="button" role="checkbox" aria-checked={on} className={`im-scelta${on ? ' on' : ''}`}
              onClick={() => { const s = new Set(sel); if (on) s.delete(a.id); else s.add(a.id); setSel(s); setErrore(undefined); }}>
              <span aria-hidden="true">{c.aree.icona(a.id)}</span><span><b>{a.nome}</b></span></button>); })}
        </div>
        {errore && err(errore)}
        <button className="im-btn">Salva</button>
      </form>
    </FoglioBasso>
  );
}

/** L'esito: caricarlo, segnarlo arrivato o perso, e tornare indietro se era sbagliato. */
function FoglioEsitoFatto({ e, c, segnato, carica, chiudi }: { e: Evento; c: Comuni; segnato: string | null; carica: () => void; chiudi: () => void }) {
  const att = esitoAtteso(e, c.d);
  const haValori = c.d.misure.some((m) => m.evento_id === e.id);
  const haTesto = e.tipo === 'imaging' && Boolean(e.testo.trim());
  const haDoc = e.allegati.length > 0 || c.d.documenti.some((x) => x.evento_id === e.id) || haTesto;
  const fai = (stato: 'ricevuto' | 'non_arriva' | null) => { chiudi(); void c.esegui(azioni.esito(c.d.profilo.id, e.id, stato)); };
  return (
    <FoglioBasso titolo="L'esito" chiudi={chiudi}>
      <div className="im-form">
        <Modifichi di={e.tit} cosa="l'esito: se è arrivato, e il referto" />
        <p className="tf-foglio-sotto">Fatto {ilEv(e)}{e.dove ? `, ${e.dove}` : ''}
          {att && <><br />{testoAttesa(att).replace(/^f/, 'F')}.<br /><small className="esito-fonte">{fonteAttesa(att)}</small></>}</p>
        <div className="esito-scelte">
          <button type="button" className="tf-riga" onClick={() => { chiudi(); carica(); }}>
            <span className="tf-ico" aria-hidden="true">📄</span><span className="tf-t"><b>{haDoc ? 'Aggiungi un altro documento' : 'È arrivato: carico il referto'}</b><small>foto o PDF; i valori si possono trascrivere dopo</small></span><span className="tf-vai" aria-hidden="true">›</span>
          </button>
          {!haValori && !haDoc && segnato !== 'ricevuto' && <button type="button" className="tf-riga" disabled={!c.puoScrivere} onClick={() => fai('ricevuto')}>
            <span className="tf-ico" aria-hidden="true">✓</span><span className="tf-t"><b>Arrivato, niente da caricare</b><small>per esempio letto sul portale</small></span></button>}
          {!haValori && !haDoc && segnato !== 'non_arriva' && <button type="button" className="tf-riga" disabled={!c.puoScrivere} onClick={() => fai('non_arriva')}>
            <span className="tf-ico" aria-hidden="true">✕</span><span className="tf-t"><b>Non arriverà</b><small>per esempio un esame annullato</small></span></button>}
          {segnato && !haValori && !haDoc && <button type="button" className="tf-link im-indietro" disabled={!c.puoScrivere} onClick={() => fai(null)}>↩ non è ancora arrivato (torna indietro)</button>}
        </div>
        {(haValori || haDoc) && <p className="im-nota">{haValori ? 'Ci sono già i valori' : haTesto ? 'Il referto è già scritto nel testo' : 'C\'è già un documento'}: l'esito risulta arrivato.{!haTesto && ' Per tornare indietro si toglie il documento.'}</p>}
      </div>
    </FoglioBasso>
  );
}
