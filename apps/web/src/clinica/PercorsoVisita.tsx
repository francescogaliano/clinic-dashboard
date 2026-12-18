/*
 * Raccontare una visita già fatta (16/12/2026, canvas PV1–PV10, PV13, PV15, PV16): un passo per volta, con la frase di quello
 * che si sta scrivendo, le proposte con il perché, e tutto ciò che la visita ha deciso. Si salva una volta sola, alla fine
 * (POST /visite: entra tutto o niente). Ogni pezzo si può saltare: lo decide chi scrive, e resta «da completare».
 * La logica sta in racconto.ts; qui ci sono solo le schermate.
 * Regola 5: si ricopia ciò che ha detto il medico, nessun giudizio e nessuna proposta che venga dal contenuto clinico.
 */
import { eTornata, riprende } from './passato';
import { bozzaDaLettura } from './daLettura';
import { inviaFile } from '../invio';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { VisitaSalvata, type Evento, type TipoDocumento } from '@quadro/shared';
import { chiama, messaggio, post } from '../api';
import { corto, oggiIso, TIPI_EVENTO, daFissare } from './comuni';
import { Testo } from './Guidato';
import type { Props } from './Modulo';
import { PercorsoMedicina } from './PercorsoMedicina';
import { chiedi } from './Conferma';
import { usePasso } from './ritorno';
import { nomeDi, percorsi } from './Percorsi';
import { Barra, Cerca, Frase, Lista, Linea, Riga, ScegliMese, Sezione, TestaGruppo, Testata, type Fermata, type Opz } from './PezziVisita';
import { percorsoPer, vociCose, tipoEsame } from './cose';
import { cerca, giaVisto, type Prestazione } from './prestazioni';
import { comeSiPrende, icoCura } from './scorte';
import { aggancio, bozzaVuota, candidatiAgenda, controlloIncompleto, corpoVisita, dataDi, dataOrdine, domandeDi, nomeControllo, NOMI_PASSI, passiDi, passiDopo, piuMesi, quanteNascono, risposto, titoloDi, voceIncompleta,
  type Bozza, type Contesto, type Controllo, type Decisione, type Genere, type Gruppo, type PassoK, type Voce } from './racconto';

/** Le richieste che apre questo percorso. «racconta:ID» = un passo dopo quella fermata, fatto o da fare. */
export const RACCONTO = /^(visita|sentito|visita-fatta-da:.+|racconta(:.+)?|fatta-[a-z_]+(:.+)?)$/;

type Sotto = null | { k: 'parte' | 'nasce' | 'chiude' | 'contatti' | 'controllo' | 'smesse' | 'agenda' | 'diagnosi' | 'mednuova' | 'cambio' | 'uscita' } | { k: 'medicina'; id: string | null } | { k: 'cambia'; id: string } | { k: 'gruppo'; g: Gruppo } | { k: 'letta'; id: string; gia?: string } | { k: 'voce'; id: string };
/** `dati`: titolo, data, chi l'ha emesso e note del documento (canvas RL2), mandati col file */
type FileDi = { k: string; f: File; tipo: TipoDocumento; dati?: { etichetta: string; data_doc: string; emesso_da: string; note: string } };

const nuovoK = () => Math.random().toString(36).slice(2, 10);
const tog = <T,>(a: T[], x: T) => (a.includes(x) ? a.filter((y) => y !== x) : [...a, x]);
const lungo = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', ...(iso.slice(0, 4) !== oggiIso().slice(0, 4) ? { year: 'numeric' } : {}) });
const giornoMese = (iso: string) => { const t = new Date(`${iso}T12:00:00`); return t.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', ...(iso.slice(0, 4) !== oggiIso().slice(0, 4) ? { year: 'numeric' } : {}) }); };
const nomeMese = (iso: string) => new Date(`${iso.slice(0, 7)}-15T12:00:00`).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
const quandoEv = (e: Pick<Evento, 'data' | 'data_precisa'>) => (e.data_precisa === 'mese' ? nomeMese(e.data) : giornoMese(e.data));
const elenco = (v: string[]) => (v.length < 2 ? v.join('') : `${v.slice(0, -1).join(', ')} e ${v.at(-1)}`);

const ICO_GENERE: Record<string, string> = { visita: '🩺', sentito: '📞', pronto_soccorso: '🚑', ricovero: '🏥', intervento: '🔧', fisioterapia: '🦶', vaccino: '💉', certificato: '📑', altro: '✎' };
const DECISIONI_OPZ: Opz[] = [
  { k: 'medicine', t: 'Medicine nuove', s: 'una o più', ico: '💊', gruppo: 'Medicine' }, { k: 'cambi', t: 'Cambi a medicine che prende', s: 'dose, orari', ico: '🔁', gruppo: 'Medicine' }, { k: 'smesse', t: 'Medicine da smettere', ico: '⏸', gruppo: 'Medicine' },
  { k: 'esami', t: 'Esami', s: 'uno o più', ico: '🧪', gruppo: 'Da fare' }, { k: 'visite', t: 'Altre visite', s: 'una o più, anche da altri specialisti', ico: '🩺', gruppo: 'Da fare' }, { k: 'controllo', t: 'Un controllo', s: 'tornare da lui', ico: '🔁', gruppo: 'Da fare' },
  { k: 'interventi', t: 'Interventi o ricoveri', ico: '🏥', gruppo: 'Da fare' }, { k: 'terapie', t: 'Terapie senza farmaci', s: 'fisioterapia, dieta, dispositivi', ico: '🦶', gruppo: 'Da fare' },
  { k: 'agenda', t: 'Cose da spostare o annullare', s: 'fra quelle già in agenda', ico: '🗓️', gruppo: 'Cose già in agenda' },
  { k: 'diagnosi', t: 'Diagnosi', s: 'se le ha dette', ico: '🏷️', gruppo: 'Altro' }, { k: 'certificati', t: 'Certificati o documenti', ico: '📄', gruppo: 'Altro' }, { k: 'altro', t: 'Altro…', s: 'diventa un promemoria', ico: '✎', gruppo: 'Altro' },
  { k: 'niente', t: 'Niente di tutto questo', s: 'ha solo parlato', ico: '➖', gruppo: 'Oppure' },
];
const GRUPPI: Record<Gruppo, { dec: Decisione; tit: string; uno: string; ico: string; ph: string; tipo: Voce['tipo'] }> = {
  esami: { dec: 'esami', tit: 'Gli esami', uno: 'un altro esame', ico: '🧪', ph: 'per esempio: ecocardiogramma', tipo: 'esame' }, visite: { dec: 'visite', tit: 'Le visite', uno: 'un’altra visita', ico: '🩺', ph: 'per esempio: visita nefrologica', tipo: 'visita' },
  interventi: { dec: 'interventi', tit: 'Interventi o ricoveri', uno: 'un altro', ico: '🏥', ph: 'per esempio: cataratta', tipo: 'altro' }, terapie: { dec: 'terapie', tit: 'Terapie senza farmaci', uno: 'un’altra terapia', ico: '🦶', ph: 'per esempio: dieci sedute di fisioterapia', tipo: 'terapia' },
  certificati: { dec: 'certificati', tit: 'Certificati o documenti', uno: 'un altro', ico: '📄', ph: 'per esempio: certificato per l’invalidità', tipo: 'certificato' }, altro: { dec: 'altro', tit: 'Altre cose da ricordare', uno: 'un’altra', ico: '✎', ph: 'per esempio: misurare la pressione ogni sera', tipo: 'altro' },
};
const DOC_OPZ: [TipoDocumento, string, string][] = [['referto', 'Referto o relazione', '📄'], ['ricetta', 'Ricetta', '📋'], ['impegnativa', 'Impegnativa', '📋'], ['lettera_dimissione', 'Lettera di dimissione', '✉️'], ['certificato', 'Certificato', '📑'], ['fattura', 'Fattura o ricevuta', '🧾'], ['altro', 'Altro', '📄']];
const MOTIVI: Opz[] = [{ k: 'non_serve', t: 'Non serve più', ico: '✕' }, { k: 'deciso', t: 'Si è deciso di non farla', ico: '✋' }];

const MESI_OPZ = (da: string, x = ''): Opz[] => [['1', 'un mese', '1️⃣'], ['3', '3 mesi', '3️⃣'], ['6', '6 mesi', '6️⃣'], ['12', 'un anno', '📅']].map(([k, t, ico]) => ({ k: k!, t: `${x}${t}`, s: lungo(piuMesi(Number(k), da)), ico: ico! }));
const quandoVoce = (v: Voce) => v.entroK === 'fissata' ? (v.data ? `${giornoMese(v.data)}${v.ora ? ` alle ${v.ora}` : ''}` : 'manca il giorno') : v.entroK === 'data' ? (v.data ? `entro il ${giornoMese(v.data)}` : 'manca la data') : v.entroK === 'ricetta' ? (v.priorita ? `ricetta, priorità ${v.priorita}` : 'manca la priorità')
  : v.entroK === 'controllo' ? 'prima del controllo' : v.entroK === 'fatto' ? 'già fatto dopo la visita' : v.entroK === 'nonso' ? 'non si sa quando' : v.entroK ? `entro ${v.entroK === '1' ? 'un mese' : v.entroK === '12' ? 'un anno' : `${v.entroK} mesi`}` : 'manca entro quando';

/** Carica un file della visita: nome e tipo nell'intestazione, mai nell'indirizzo. */
async function caricaFile(evento: string, x: FileDi) { await inviaFile(`/api/eventi/${evento}/allegati`, { nome: x.f.name, tipo_doc: x.tipo, ...(x.dati ? Object.fromEntries(Object.entries(x.dati).filter(([, v]) => v.trim())) : {}) }, x.f); }

export function PercorsoVisita({ richiesta, d, personaId, chiudi, salvato, uscita, cambia: senzaRitorno, passaA, apriDopo, nomeIo = '' }: Props) {
  const oggi = oggiIso();
  const [cosa, idDa] = [richiesta.cosa.split(':')[0]!, richiesta.cosa.split(':')[1]];
  const daEvento = idDa ? d.eventi.find((e) => e.id === idDa) ?? null : null;
  const imp = richiesta.impegno ? d.agenda.find((a) => a.id === richiesta.impegno) ?? null : null;
  const partenza = useMemo<Bozza>(() => ({ ...bozzaVuota(), ...(daEvento && richiesta.anche?.length ? { nasce: [daEvento.id, ...richiesta.anche] } : {}), ...(imp ? { tit: imp.tit, chiude: [imp.id], medici: imp.medico_id ? [imp.medico_id] : [], dove: imp.dove, canale: imp.canale, indirizzo: imp.indirizzo, telefono: imp.telefono, codice: imp.codice,
      ora: imp.data === richiesta.giorno ? imp.ora : '', ...(imp.accompagna ? (nomeIo && imp.accompagna === nomeIo ? { conChi: 'me' as const } : { conChi: 'altro' as const, accompagna: imp.accompagna }) : {}) } : {}), genere: cosa.startsWith('fatta-') ? cosa.slice(6) as Genere : cosa === 'visita' ? 'visita' : cosa === 'sentito' ? 'sentito' : '',
    ...(richiesta.giorno && richiesta.giorno <= oggi ? (richiesta.giorno === oggi ? { quandoK: 'oggi' as const } : { quandoK: 'altro' as const, data: richiesta.giorno }) : {}) }), [cosa, richiesta.giorno, richiesta.impegno, oggi]); // eslint-disable-line react-hooks/exhaustive-deps
  /* doc 26: dal documento letto con AI la bozza parte già compilata; si controlla passo per passo */
  const [b, setB] = useState<Bozza>(() => (richiesta.lettura ? { ...partenza, ...bozzaDaLettura(richiesta.lettura.letto, d) } : partenza));
  const metti = (x: Partial<Bozza>) => { setErrore(''); setB((v) => ({ ...v, ...x })); };
  /** dalla linea si comincia da qui: è già successo, o c'è da fare? */
  const [tempo, setTempo] = useState<'' | 'fatto' | 'dafare'>(richiesta.tempo === 'fatto' || richiesta.tempo === 'dafare' ? richiesta.tempo : (cosa === 'racconta' ? '' : 'fatto'));
  /** a un altro modulo, sapendo tornare a questa stessa scelta */
  const cambia = (r0: Parameters<typeof senzaRitorno>[0]) => { const r = richiesta.anche && !r0.anche ? { ...r0, anche: richiesta.anche } : r0; return passaA ? passaA(r, { ...richiesta, ...(cosa === 'racconta' && tempo ? { tempo } : {}) }) : senzaRitorno(r); };
  const passoMedicina = useRef<(() => boolean) | null>(null);
  const [passo, setPasso] = useState<PassoK>(!imp ? 'cosa' : imp.medico_id ? 'detto' : 'chi');
  const [visti, setVisti] = useState<ReadonlySet<PassoK>>(new Set());
  const [sotto, setSotto] = useState<Sotto>(null);
  const [file, setFile] = useState<FileDi[]>(() => { const l = richiesta.lettura?.letto; return l ? [{ k: 'letto', f: richiesta.lettura!.file, tipo: l.documento.tipo === 'dimissione' ? 'lettera_dimissione' : 'referto',
    dati: { etichetta: titoloDi({ ...bozzaVuota(), ...bozzaDaLettura(l, d) }).slice(0, 200), data_doc: l.documento.data ?? '', emesso_da: (l.documento.medico_firma || l.documento.struttura || '').slice(0, 200), note: '' } }] : []; });
  const [errore, setErrore] = useState('');
  const [tutteDiag, setTutteDiag] = useState(false);
  const [invio, setInvio] = useState(false);
  /** la visita è salvata ma qualche file no: si riprovano solo i file */
  const [rimasti, setRimasti] = useState<{ evento: string; file: FileDi[]; perche: string } | null>(null);
  const chiave = useRef(`racconto-${crypto.randomUUID()}`);
  const cima = JSON.stringify([tempo, passo, sotto]);

  /* -------------------------------------------------- dai dati della persona */
  const tutti = useMemo(() => percorsi(d), [d]);
  const ctx = useMemo<Contesto>(() => ({ oggi, agenda: d.agenda, farmaci: d.farmaci, domande: d.domande, daEvento: daEvento?.id ?? null,
    percorsi: tutti.map((p) => ({ id: p.radice.id, nome: nomeDi(p, d), chiuso: d.statoPercorsi.conclusi.some((x) => x.radice_id === p.radice.id),
      passi: [...new Map(p.membri.map((m) => [m.ev.id, m.ev])).values()].sort((x, y) => x.data.localeCompare(y.data) || x.ora.localeCompare(y.ora)) })) }), [d, tutti, daEvento, oggi]);
  const g = aggancio(b, ctx);
  const perEvento = useMemo(() => new Map(d.eventi.map((e) => [e.id, e])), [d]);
  const scelto = g.parte.startsWith('p:') ? ctx.percorsi.find((p) => p.id === g.parte.slice(2)) : undefined;
  const dopo = passiDopo(b, ctx, g);
  const domande = domandeDi(ctx, g.chiude);
  /* 0043: ciò che era nella cartellina degli impegni che questa visita chiude viene per primo fra le cose guardate */
  const portati = new Set(d.agenda.filter((x) => g.chiude.includes(x.id)).flatMap((x) => x.cartellina).flatMap((v) => (v.genere === 'passo' ? [`e:${v.rif}`] : v.genere === 'documento' ? [`d:${v.rif}`] : [])));
  const giorno = dataDi(b, oggi), giornoOrd = dataOrdine(b, oggi) || oggi;
  const titolo = titoloDi(b);
  const ha = (k: Decisione) => b.deciso.includes(k);
  const vero = (p?: { passi: Evento[]; id: string }) => Boolean(p && (p.passi.length > 1 || d.agenda.some((a) => a.origine_id === p.id && !a.fatto) || d.nomiPercorso.has(p.id)));
  const nomeMedico = (id: string) => (id.startsWith('n:') ? b.mediciNuovi.find((m) => `n:${m.k}` === id)?.nome.trim() || 'un medico nuovo' : d.medici.find((m) => m.id === id)?.nome ?? '');
  const attive = d.farmaci.filter((f) => !f.sospeso && !(f.fine && f.fine < oggi));
  const gia: Prestazione[] = useMemo(() => [...d.eventi, ...d.agenda].filter((x) => ['visita', 'esame', 'imaging'].includes(x.tipo)).map((x) => ({ nome: x.tit, tipo: x.tipo as Prestazione['tipo'] })).reverse(), [d]);
  /* un controllo già in agenda dallo stesso medico o nello stesso percorso: quello nuovo prende il suo posto? */
  const controlloGia = d.agenda.find((a) => !a.fatto && a.tipo === 'visita' && !g.chiude.includes(a.id) && !b.annulla.some((x) => x.id === a.id)
    && ((b.medici[0] && a.medico_id === b.medici[0]) || (a.origine_id && scelto?.passi.some((e) => e.id === a.origine_id))));
  /* se ha già una data fissata non si sostituisce mai da solo: si chiede */
  const sostituisce = b.controllo.sostituisce || (controlloGia ? (controlloGia.data ? '' : 'si') : '');

  const luoghi = useMemo(() => {
    const v = new Map<string, { t: string; s?: string }>();
    const ev = [...d.eventi].filter((e) => e.dove.trim() && e.tipo !== 'nota').sort((x, y) => y.data.localeCompare(x.data));
    for (const e of ev.filter((x) => b.medici[0] && x.medico_id === b.medici[0] && x.tipo === 'visita')) if (!v.has(e.dove.trim().toLowerCase())) v.set(e.dove.trim().toLowerCase(), { t: e.dove.trim(), s: 'dove lo vede di solito' });
    for (const e of ev) if (!v.has(e.dove.trim().toLowerCase())) v.set(e.dove.trim().toLowerCase(), { t: e.dove.trim() });
    return [...v.values()].slice(0, 5);
  }, [d, b.medici]);

  /* -------------------------------------------------- la frase di quello che si sta scrivendo */
  const quandoT = !giorno ? '' : b.piuGiorni && b.fine ? `dal ${giornoMese(giorno)} al ${giornoMese(b.fine)}`
    : `${b.quandoK === 'oggi' ? 'oggi' : b.quandoK === 'ieri' ? 'ieri' : b.quandoK === 'mese' ? `a ${nomeMese(giorno)}` : `il ${giornoMese(giorno)}`}${b.ora ? ` alle ${b.ora}` : b.momento ? `, di ${b.momento}` : ''}`;
  const nasceT = elenco(g.nasce.flatMap((id) => { const e = perEvento.get(id); return e ? [`«${e.tit || TIPI_EVENTO[e.tipo]?.eti}» ${e.data_precisa === 'mese' ? 'di' : 'del'} ${quandoEv(e)}`] : []; }));
  const chiudeT = elenco(g.chiude.flatMap((id) => { const a = d.agenda.find((x) => x.id === id); return a ? [`«${a.tit}»`] : []; }));
  const parteT = g.parte === 'se' ? 'una cosa a sé' : g.parte === 'nonso' ? 'percorso da decidere' : g.parte === 'nuovo' ? `un percorso nuovo${b.percorsoNome.trim() ? `, «${b.percorsoNome.trim()}»` : ''}` : g.parte.startsWith('c:') ? d.condizioni.find((c) => c.id === g.parte.slice(2))?.nome ?? '' : scelto?.nome ?? '';
  const frase = passo === 'percorso' ? `${titolo}: ${[g.parte.startsWith('p:') ? `nel percorso «${parteT}»` : parteT, nasceT && !b.nonSoNasce && `dopo ${g.nasce.length > 1 ? `${g.nasce.length} passi insieme` : nasceT}`, chiudeT && `al posto di ${chiudeT}`].filter(Boolean).join(', ')}`
    : [[titolo, b.medici.length ? `con ${elenco(b.medici.map(nomeMedico))}` : ''].filter(Boolean).join(' '), quandoT, b.dove.trim()].filter(Boolean).join(', ');

  /* -------------------------------------------------- i passi */
  const passi = passiDi(b);
  const n = passi.indexOf(passo);
  const prossimo = passi[n + 1];
  const prima = passi[n - 1];
  const okPasso = risposto(passo, b, oggi, file.length);
  function controlla(p: PassoK): string {
    if (p === 'cosa') return !b.genere ? 'Scegli che cosa è stato.' : !titolo ? 'Scrivi che cosa è stato.' : '';
    if (p === 'quando') {
      if (!giorno) return b.quandoK === 'altro' ? 'Scegli il giorno.' : b.quandoK === 'mese' ? 'Scegli il mese.' : 'Serve il giorno, o almeno il mese: senza, non si sa dove metterla nella storia.';
      if (giorno > oggi) return 'È una cosa già successa: la data non può essere nel futuro.';
      if (b.piuGiorni && b.fine && b.fine < giorno) return 'La fine viene dopo l’inizio.';
      if (b.piuGiorni && b.fine > oggi) return 'La fine non può essere nel futuro: se è ancora in corso, lasciala vuota.';
    }
    if (p === 'chi' && b.mediciNuovi.some((m) => b.medici.includes(`n:${m.k}`) && !m.nome.trim())) return 'Scrivi il nome del medico nuovo, o toglilo.';
    if (p === 'percorso') { const e = d.eventi.find((x) => x.id === daEvento?.id); if (e && g.nasce.includes(e.id) && e.data > giornoOrd) return `«${e.tit}» è del ${giornoMese(e.data)}: questa visita viene prima, non può nascere da lì. Cambia «Nasce da».`; }
    return '';
  }
  const vai = (p: PassoK) => { setErrore(''); setSotto(null); setPasso(p); };
  const avanti = () => {
    const e = controlla(passo); if (e) { setErrore(e); return; }
    setVisti((v) => new Set([...v, passo]));
    setB((v) => ({ ...v, saltati: okPasso ? v.saltati.filter((x) => x !== passo) : [...new Set([...v.saltati, passo])] }));
    if (prossimo) vai(prossimo); else void salva();
  };

  async function salva() {
    for (const p of ['cosa', 'quando', 'chi', 'percorso'] as const) { const e = controlla(p); if (e) { setSotto(null); setPasso(p); setErrore(e); return; } }
    setErrore(''); setInvio(true);
    const origine = g.nasce[0] ? perEvento.get(g.nasce[0]) : undefined;
    const cond = g.parte.startsWith('c:') ? d.condizioni.find((c) => c.id === g.parte.slice(2)) : undefined;
    const aree = scelto?.passi.find((e) => e.id === scelto.id)?.aree ?? origine?.aree ?? (cond ? [cond.area] : d.agenda.find((a) => a.id === g.chiude[0])?.aree ?? []);
    const corpo = corpoVisita(chiave.current, { ...b, controllo: { ...b.controllo, sostituisce } }, ctx, g, {
      aree, areaDiagnosi: aree[0] ?? d.aree.find((a) => a.id === 'generale')?.id ?? d.aree[0]?.id ?? 'generale', nomeIo, domande, riprende: scelto && riprende(d.statoPercorsi.conclusi, scelto.id, giornoOrd) ? scelto.id : null,
      condizioniRisolte: new Set(d.condizioni.filter((c) => eTornata(c, giornoOrd, d.eventi)).map((c) => c.id)), controlloGia: controlloGia?.id ?? null }, new Set([...visti, passo]), file.length);
    try {
      const r = await chiama(VisitaSalvata, `/api/persone/${personaId}/visite`, post(corpo));
      await mandaFile(r.evento.id, file);
    } catch (x) { setSotto(null); setErrore(messaggio(x)); setInvio(false); }
  }
  async function mandaFile(evento: string, quali: FileDi[]) {
    setInvio(true);
    const male: FileDi[] = []; let perche = '';
    for (const x of quali) { try { await caricaFile(evento, x); } catch (e) { male.push(x); perche = e instanceof TypeError ? messaggio(e) : (e as Error).message; } }
    setInvio(false);
    if (male.length) { setRimasti({ evento, file: male, perche }); return; }
    await salvato(); apriDopo?.('storia', evento);
  }

  const sporco = JSON.stringify(b) !== JSON.stringify(partenza) || file.length > 0;
  const esci = () => { if (rimasti) { void salvato().then(() => apriDopo?.('storia', rimasti.evento)); return; } if (invio) return; if (sporco) setSotto({ k: 'uscita' }); else chiudi(); };
  useEffect(() => { if (uscita) uscita.current = esci; return () => { if (uscita) uscita.current = null; }; });

  /* -------------------------------------------------- indietro di un passo */
  const sceglieCosa = passo === 'cosa' && tempo === 'fatto' && Boolean(b.genere) && !partenza.genere;
  const haPasso = Boolean(sotto) || n > 0 || sceglieCosa || (cosa === 'racconta' && Boolean(tempo));
  usePasso(() => {
    if (invio) return true;
    if (rimasti) return false;
    setErrore('');
    if (sotto) { if ((sotto.k === 'medicina' || sotto.k === 'cambia') && passoMedicina.current?.()) return true; setSotto(null); return true; }
    if (prima) { vai(prima); return true; }
    if (sceglieCosa) { setB((v) => ({ ...v, genere: '' })); return true; }
    if (cosa === 'racconta' && tempo) { setTempo(''); return true; }
    return false;
  });

  /* -------------------------------------------------- la cornice */
  const cornice = (x: { ico: string; tit: string; sub?: string | undefined; corpo: ReactNode; piede?: ReactNode }) => (
    <div className="pv">
      <Testata ico={x.ico} tit={x.tit} sub={x.sub} indietro={haPasso} senzaIndietro={Boolean(rimasti)} chiudi={esci} cima={cima} />
      <div className="mbody pv-corpo">{x.corpo}</div>
      {x.piede && <div className="mfoot pv-piede">{errore && <p className="pv-err" role="alert">{errore}</p>}{x.piede}</div>}
    </div>);
  const torna = passo === 'percorso' || passo === 'riepilogo' ? 'torna alla scheda' : passo === 'cose' ? 'torna alle cose decise' : 'torna indietro';
  const fatto = (ok = true, perche = '') => <><button type="button" className="pv-avanti" onClick={() => { if (!ok) { setErrore(perche); return; } setErrore(''); setSotto(null); }}>Fatto</button><div className="pv-sotto"><span>{torna}</span></div></>;

  /* -------------------------------------------------- dopo il salvataggio: un file non è passato */
  if (rimasti) return cornice({ ico: '📄', tit: 'La visita è salvata', sub: 'manca solo il file', corpo: <>
    <p className="pv-nota">Tutto quello che hai scritto è al sicuro. {rimasti.file.length === 1 ? 'Un file non è stato caricato' : `${rimasti.file.length} file non sono stati caricati`}: {elenco(rimasti.file.map((x) => `«${x.f.name}»`))}. {rimasti.perche}</p></>,
  piede: <><button type="button" className="pv-avanti" disabled={invio} onClick={() => void mandaFile(rimasti.evento, rimasti.file)}>{invio ? 'Carico…' : 'Riprova a caricare'}</button>
    <div className="pv-sotto"><button type="button" onClick={esci}>Lo aggiungo dopo: apri la visita</button></div></> });

  /* -------------------------------------------------- uscire a metà (PV13) */
  if (sotto?.k === 'uscita') return cornice({ ico: '⏸', tit: 'Vuoi finire dopo?', sub: 'stai uscendo a metà', corpo: <>
    <div className="pv-uscita"><Lista nome="Uscire" val="" scegli={(k) => { if (k === 'salva') void salva(); else if (k === 'butta') chiudi(); else setSotto(null); }} opz={[
      { k: 'salva', t: invio ? 'Salvo…' : 'Salva quello che c’è', s: giorno ? 'quello che manca resta «da completare»' : 'prima ti chiedo solo il giorno', ico: '💾' }, { k: 'continua', t: 'Continua adesso', s: 'torni dove eri', ico: '▶️' }, { k: 'butta', t: 'Butta tutto', s: 'non resta niente', ico: '🗑️' }]} /></div>
    {errore && <p className="pv-err" role="alert">{errore}</p>}</> });

  /* -------------------------------------------------- dalla linea: prima il tempo, poi la cosa */
  if (cosa === 'racconta' && tempo !== 'fatto') {
    const daFare = (k: string) => cambia({ id: null, cosa: percorsoPer('dafare', k, daEvento?.id) });
    return cornice({ ico: '🚇', tit: tempo ? 'Cosa c’è da fare?' : 'Un passo dopo questo', sub: daEvento ? `dopo «${daEvento.tit}» ${daEvento.data_precisa === 'mese' ? 'di' : 'del'} ${quandoEv(daEvento)}` : undefined, corpo: <>
      <Lista nome="Quando" chiude val={tempo} scegli={(k) => setTempo(k as 'fatto')} opz={[{ k: 'fatto', t: 'È già successo', s: 'e lo racconti adesso', ico: '✅' }, { k: 'dafare', t: 'C’è da fare', s: 'prenotato, o ancora da prenotare', ico: '📅' }]} />
      {tempo === 'dafare' && <Lista nome="Cosa c’è da fare" val="" scegli={daFare} opz={vociCose('dafare')} />}
    </> });
  }

  /* -------------------------------------------------- le fermate da mostrare */
  const fermata = (e: Evento, x: Partial<Fermata> = {}): Fermata => ({ k: e.id, t: e.tit || TIPI_EVENTO[e.tipo]?.eti || 'Passo', s: [quandoEv(e), e.medico_id ? nomeMedico(e.medico_id) : ''].filter(Boolean).join(' · '), liv: 0, stato: 'fatto', ico: TIPI_EVENTO[e.tipo]?.icona, col: TIPI_EVENTO[e.tipo]?.colore, ...x });
  const accese = new Set(b.nonSoNasce ? [] : g.nasce);
  const primaDi = (scelto?.passi ?? []).filter((e) => e.data <= giornoOrd), dopoDi = (scelto?.passi ?? []).filter((e) => e.data > giornoOrd);
  /** la linea com'è, con «questa» al suo posto; i rami sono ciò che ne nasce */
  function linea(figli: Fermata[] = []): Fermata[] {
    const ultimaAccesa = [...primaDi].reverse().find((e) => accese.has(e.id));
    const piu = accese.size > 1;
    const ramo = !piu && Boolean(ultimaAccesa && primaDi.at(-1)?.id !== ultimaAccesa.id) || (!piu && Boolean(ultimaAccesa) && dopo.some((q) => q.tipo === 'evento' && b.poi[q.id] !== 'questa'));
    const questa: Fermata = { k: 'questa', t: titolo || 'Questa visita', s: quandoT, ico: ICO_GENERE[b.genere] ?? '🩺', liv: ramo ? 1 : 0, stato: 'questa', nota: chiudeT ? `al posto di ${chiudeT}` : undefined };
    const rami = figli.map((f) => ({ ...f, liv: (ramo ? 2 : 1) as 1 | 2 }));
    const spostati = new Set(dopo.filter((q) => b.poi[q.id] === 'questa').map((q) => q.id));
    const daFuori = [...accese].flatMap((id) => { const e = perEvento.get(id); return e && !scelto?.passi.some((y) => y.id === id) ? [fermata(e, { nota: 'da un altro percorso' })] : []; });
    const vis = primaDi.slice(-5), tagliati = primaDi.length - vis.length;
    const f: Fermata[] = [...(tagliati > 0 ? [{ k: 'prima', t: `${tagliati} ${tagliati === 1 ? 'passo' : 'passi'} prima`, liv: 0 as const, stato: 'fatto' as const }] : []), ...daFuori];
    for (const e of vis) { f.push(fermata(e, piu && accese.has(e.id) ? { accesa: true, liv: 1 } : {})); if (ramo && e.id === ultimaAccesa?.id) f.push(questa, ...rami); }
    if (!ramo || !vis.some((e) => e.id === ultimaAccesa?.id)) f.push(questa, ...rami);
    for (const e of dopoDi.slice(0, 4)) f.push(fermata(e, spostati.has(e.id) ? { nota: 'ora nasce da questa visita' } : {}));
    return f;
  }

  function daDoveLinea() {
    const tocca = (id: string) => metti({ nasce: tog([...accese], id), nonSoNasce: false, poi: {} });
    const fer: Fermata[] = [];
    const ultima = [...primaDi].reverse().find((e) => accese.has(e.id));
    const piu = accese.size > 1;
    for (const e of primaDi) { fer.push(fermata(e, { accesa: accese.has(e.id), liv: e.origine_id && primaDi.some((q) => q.id === e.origine_id) && e.tipo !== 'visita' ? 1 : 0 })); if (!piu && e.id === ultima?.id) fer.push({ k: 'questa', t: titolo, s: quandoT, ico: ICO_GENERE[b.genere] ?? '🩺', liv: 1, stato: 'questa' }); }
    if (piu) fer.push({ k: 'questa', t: titolo, s: quandoT, ico: ICO_GENERE[b.genere] ?? '🩺', liv: 0, stato: 'questa', nota: `nasce da ${accese.size} passi insieme` });
    return { fer, tocca, piu };
  }

  /* ================================================== le schermate di dettaglio */
  const decisoDa = (val: string, scegli: (k: string) => void) => (b.medici.length > 1 ? <Lista nome="Chi l’ha deciso" eti="Chi l’ha deciso · se lo sai" chiude val={val} scegli={scegli}
    opz={[...b.medici.map((m) => ({ k: m, t: nomeMedico(m), ico: '👨‍⚕️' })), { k: 'x', t: 'Non lo so', ico: '🤷' }]} /> : null);

  if (sotto?.k === 'parte') {
    const delMedico = new Set(b.medici[0] ? ctx.percorsi.filter((p) => p.passi.some((e) => e.medico_id === b.medici[0] || e.altri_medici.includes(b.medici[0]!))).map((p) => p.id) : []);
    const riga = (p: (typeof ctx.percorsi)[number], gruppo: string): Opz => ({ k: `p:${p.id}`, t: p.nome, ico: '🚇', gruppo,
      s: [delMedico.has(p.id) ? 'stesso medico' : '', p.chiuso ? (riprende(d.statoPercorsi.conclusi, p.id, giornoOrd) ? 'concluso: riprende da qui' : 'concluso, e resta concluso') : `${p.passi.length} ${p.passi.length === 1 ? 'passo' : 'passi'}`, `l’ultimo il ${corto(p.passi.at(-1)?.data)}`].filter(Boolean).join(' · ') });
    const prop = ctx.percorsi.filter((p) => delMedico.has(p.id) || `p:${p.id}` === g.parte), altri = ctx.percorsi.filter((p) => !prop.includes(p) && vero(p));
    /* le diagnosi: si vede la prima (o quella scelta), le altre dietro «vedi le altre» */
    const diagScelta = d.condizioni.find((c) => `c:${c.id}` === g.parte);
    const diagVis = tutteDiag ? d.condizioni : [...(diagScelta ? [diagScelta] : []), ...d.condizioni.filter((c) => c !== diagScelta && c.stato !== 'risolto').slice(0, diagScelta ? 0 : 1)];
    const nomeScelta = g.parte.startsWith('p:') ? ctx.percorsi.find((p) => `p:${p.id}` === g.parte)?.nome : g.parte.startsWith('c:') ? d.condizioni.find((c) => `c:${c.id}` === g.parte)?.nome : g.parte === 'nuovo' ? 'un percorso nuovo' : g.parte === 'se' ? 'una cosa a sé' : g.parte === 'nonso' ? 'non lo so' : '';
    return cornice({ ico: '🚇', tit: 'In quale percorso?', sub: titolo, corpo: <>
      <Lista nome="In quale percorso" gruppi={{
        'Proposti, con il perché': { col: 'var(--visita)', ico: '⭐', perche: b.medici[0] ? 'stesso medico di questa visita' : 'quello scelto' },
        'Gli altri percorsi': { col: 'var(--ink-2)', ico: '🗂️', perche: 'se questa visita continua un’altra storia' },
        'Parte da una diagnosi': { col: 'var(--diagnosi)', ico: '🏷️', perche: 'la visita apre un percorso dentro quella diagnosi' },
        Oppure: { col: 'var(--ink-3)', ico: '•' } }}
        piede={!tutteDiag && d.condizioni.length > diagVis.length ? <button type="button" className="pv-piu" onClick={() => setTutteDiag(true)}>Vedi le altre {d.condizioni.length - diagVis.length} diagnosi ›</button> : undefined}
        val={g.parte} scegli={(k) => metti({ parte: k, /* la fermata toccata, o scelta a mano, non si perde cambiando percorso */ nasce: k === 'se' ? [] : daEvento || b.nasce?.length ? g.nasce : null, nonSoNasce: false, poi: {} })} opz={[
        ...prop.map((p) => riga(p, 'Proposti, con il perché')), ...altri.map((p) => riga(p, 'Gli altri percorsi')),
        ...diagVis.map((c) => ({ k: `c:${c.id}`, t: c.nome, s: c.stato === 'risolto' ? (eTornata(c, giornoOrd, d.eventi) ? 'risolta: è tornata' : 'poi è passata') : 'in corso', ico: '🏷️', gruppo: 'Parte da una diagnosi' })),
        { k: 'nuovo', t: 'Un percorso nuovo', s: 'gli dai un nome, se vuoi', ico: '＋', gruppo: 'Oppure' }, { k: 'se', t: 'Una cosa a sé', s: 'non fa parte di un percorso', ico: '•', gruppo: 'Oppure' }, { k: 'nonso', t: 'Non lo so', s: 'resta «da completare»', ico: '🤷', gruppo: 'Oppure' }]} />
      {g.parte === 'nuovo' && <Testo eti="Il nome del percorso · se vuoi" val={b.percorsoNome} metti={(x) => metti({ percorsoNome: x })} ph="per esempio: Ginocchio" />}
    </>, piede: <><button type="button" className="pv-avanti" onClick={() => { setErrore(''); setSotto(null); }}>{nomeScelta ? `Continua con «${nomeScelta}» ›` : 'Continua ›'}</button><div className="pv-sotto"><span>{torna}</span></div></> });
  }
  if (sotto?.k === 'nasce') {
    const { fer, tocca, piu } = daDoveLinea();
    const altriP = ctx.percorsi.filter((p) => p.id !== scelto?.id).flatMap((p) => p.passi.filter((e) => e.data <= giornoOrd).map((e) => ({ e, p }))).sort((x, y) => Number(accese.has(y.e.id)) - Number(accese.has(x.e.id)) || y.e.data.localeCompare(x.e.data));
    return cornice({ ico: '↳', tit: 'Da dove nasce?', sub: 'tocca una fermata, anche più di una', corpo: <>
      {fer.length > 0 && <Linea eti={`${scelto!.nome} · tocca le fermate`} filoOn={piu} fermate={fer} tocca={tocca} />}
      <Cerca ph="Cerca fra gli altri passi" eti={scelto ? 'Da un passo di un altro percorso' : 'Da un passo che c’è già'}>{(q) => <Lista nome="Altri passi" multi val={[...accese]} scegli={tocca}
        opz={altriP.filter(({ e, p }) => !q || `${e.tit} ${p.nome}`.toLowerCase().includes(q)).slice(0, q ? 12 : 4).map(({ e, p }) => ({ k: e.id, t: e.tit, s: `${quandoEv(e)}${p.nome !== e.tit ? ` · ${p.nome}` : ''}`, ico: TIPI_EVENTO[e.tipo]?.icona ?? '•' }))} />}</Cerca>
      <Lista nome="Oppure" eti="Oppure" val={b.nonSoNasce ? 'nonso' : b.nasce !== null && !b.nasce.length ? 'inizio' : ''} scegli={(k) => metti({ nasce: [], nonSoNasce: k === 'nonso', poi: {} })} opz={[{ k: 'inizio', t: 'Da niente: è l’inizio', s: 'non l’ha chiesta nessuno prima', ico: '▶️' }, { k: 'nonso', t: 'Non lo so', s: 'la mette per data, e resta «da completare»', ico: '🤷' }]} />
    </>, piede: fatto() });
  }
  if (sotto?.k === 'chiude') {
    const cand = candidatiAgenda(b, ctx), ids = new Set(cand.map((c) => c.a.id));
    const opz = (a: (typeof d.agenda)[number], perche = ''): Opz => ({ k: a.id, t: a.tit, s: [a.data ? `fissata per il ${giornoMese(a.data)}` : a.entro ? `entro il ${giornoMese(a.entro)}` : daFissare(a), perche].filter(Boolean).join(' · '), ico: TIPI_EVENTO[a.tipo]?.icona ?? '📅' });
    const altre = d.agenda.filter((a) => !a.fatto && !ids.has(a.id));
    return cornice({ ico: '🔁', tit: 'Era una cosa in agenda?', sub: 'anche più di una', corpo: <>
      {cand.length > 0 && <Lista nome="In agenda" eti="In agenda, le più vicine prima" multi val={g.chiude} scegli={(k) => metti({ chiude: tog(g.chiude, k) })} opz={cand.slice(0, 8).map((c) => opz(c.a, c.perche))} />}
      {altre.length > 0 && <Cerca ph="Cerca in tutta l’agenda" eti="Un’altra cosa in agenda">{(q) => <Lista nome="Altre cose in agenda" multi val={g.chiude} scegli={(k) => metti({ chiude: tog(g.chiude, k) })} opz={altre.filter((a) => g.chiude.includes(a.id) || (q && a.tit.toLowerCase().includes(q))).slice(0, 10).map((a) => opz(a))} />}</Cerca>}
      <Lista nome="Oppure" eti="Oppure" val={g.chiude.length ? '' : 'no'} scegli={() => metti({ chiude: [] })} opz={[{ k: 'no', t: 'No, è una visita in più', s: 'l’agenda resta com’è', ico: '＋' }]} />
      <p className="pv-nota">La cosa in agenda diventa «fatta». Le altre restano.</p></>, piede: fatto() });
  }
  if (sotto?.k === 'contatti') return cornice({ ico: '📍', tit: 'Recapiti e prenotazione', sub: b.dove || 'se li hai', corpo: <>
    <Lista nome="Pubblico o privato" val={b.canale} scegli={(k) => metti({ canale: b.canale === k ? '' : k as 'pubblico' })} opz={[{ k: 'pubblico', t: 'Servizio sanitario', s: 'con il ticket o esente', ico: '🏥' }, { k: 'privato', t: 'Privato', ico: '💶' }]} />
    <Testo eti="Indirizzo" val={b.indirizzo} metti={(x) => metti({ indirizzo: x })} ph="via e città" /><Testo eti="Telefono" tipo="tel" val={b.telefono} metti={(x) => metti({ telefono: x })} /><Testo eti="Codice della prenotazione" val={b.codice} metti={(x) => metti({ codice: x })} /></>, piede: fatto() });

  /* ---- le cose decise, una per volta */
  if (sotto?.k === 'medicina') {
    const m = b.medicine.find((x) => x.k === sotto.id);
    return cornice({ ico: '💊', tit: m ? m.corpo.nome : 'Una medicina nuova', sub: 'decisa in questa visita', corpo: <>
      {decisoDa(m?.decisoDa ?? '', (k) => m && metti({ medicine: b.medicine.map((y) => (y === m ? { ...y, decisoDa: k === 'x' ? '' : k } : y)) }))}
      <PercorsoMedicina key={sotto.id ?? 'nuova'} modo={{ k: 'nuova', dal: giorno > oggi ? oggi : giorno }} c={{ d, esegui: async (x) => { await x; } }} passoRif={passoMedicina} chiudi={() => setSotto(null)} fatto={() => undefined} bozza={m?.bozza} giornoVisita={b.quandoK === 'mese' ? oggi : giorno}
        raccogli={(x) => { if (x.k !== 'nuova') return; const v = { k: m?.k ?? nuovoK(), corpo: x.corpo, frase: x.frase, incompleta: x.incompleta, bozza: x.bozza, decisoDa: m?.decisoDa ?? '' };
          metti({ medicine: m ? b.medicine.map((y) => (y.k === m.k ? v : y)) : [...b.medicine, v] }); setSotto(null); }} /></>,
    piede: m ? <button type="button" className="pv-basta" onClick={() => { metti({ medicine: b.medicine.filter((y) => y.k !== m.k) }); setSotto(null); }}>Togli questa medicina</button> : <div className="pv-sotto"><button type="button" onClick={() => setSotto(null)}>‹ torna alle cose decise</button></div> });
  }
  /* 18/12/2026 (canvas RL5): una medicina letta dal documento. Prima: è una di quelle che prende? Poi: cosa cambia */
  const mLetta = sotto?.k === 'letta' ? b.medicine.find((x) => x.k === sotto.id && x.letta) : undefined;
  if (sotto?.k === 'letta' && mLetta?.letta) {
    const m = mLetta as typeof mLetta & { letta: NonNullable<typeof mLetta.letta> };
    const togli = () => b.medicine.filter((y) => y.k !== m.k);
    const scelta = sotto.gia ?? m.letta.proposta ?? '';
    const f = attive.find((x) => x.id === scelta);
    const altre = attive.filter((x) => x.id !== m.letta!.proposta);
    return cornice({ ico: '💊', tit: m.corpo.nome, sub: 'dal documento · da decidere', corpo: <>
      <Sezione eti="Sul documento" g={{ col: 'var(--imaging)', ico: '✨' }}><p className="pv-citazione">«{m.letta.testo}»</p></Sezione>
      <Lista nome="È una di quelle che prende?" val={scelta} scegli={(k) => setSotto({ k: 'letta', id: m.k, gia: k })}
        gruppi={{ 'È una di quelle che prende?': { col: 'var(--terapia)', ico: '🔎', perche: 'stesso principio attivo o stesso nome, scritta in un altro modo' }, 'Le altre che prende': { col: 'var(--ink-2)', ico: '💊' } }}
        opz={[...(m.letta.proposta ? attive.filter((x) => x.id === m.letta!.proposta).map((x) => ({ k: x.id, t: `Sì: ${x.nome}`, s: comeSiPrende(x, d.farmaci), ico: icoCura(x), gruppo: 'È una di quelle che prende?' })) : []),
          ...altre.map((x) => ({ k: x.id, t: x.nome, s: comeSiPrende(x, d.farmaci), ico: icoCura(x), gruppo: m.letta!.proposta ? 'Le altre che prende' : 'È una di quelle che prende?' }))]} />
      {f && <Lista nome="E cosa cambia?" gruppi={{ 'E cosa cambia?': { col: 'var(--visita)', ico: '❔', perche: m.letta.azione === 'continua' ? 'il documento dice che prosegue' : m.letta.azione === 'sospende' ? 'il documento dice di smetterla' : m.letta.azione === 'cambia' ? 'il documento parla di un cambio' : '' } }} val=""
        scegli={(k) => {
          if (k === 'uguale') { metti({ medicine: togli() }); setSotto(null); }
          else if (k === 'smette') { metti({ medicine: togli(), smesse: [...b.smesse.filter((y) => y.farmaco_id !== f.id), { farmaco_id: f.id, data: giorno || oggi, motivo: '' }], deciso: b.deciso.includes('smesse') ? b.deciso : [...b.deciso, 'smesse'] }); setSotto(null); }
          else { metti({ medicine: togli(), deciso: b.deciso.includes('cambi') ? b.deciso : [...b.deciso, 'cambi'] }); setSotto({ k: 'cambia', id: f.id }); }
        }}
        opz={[{ k: 'uguale', t: 'Continua uguale', s: 'niente da cambiare', ico: '▶️', gruppo: 'E cosa cambia?' }, { k: 'cambia', t: 'Cambia dose o orari', ico: '🔁', gruppo: 'E cosa cambia?' }, { k: 'smette', t: 'La smette', ico: '⏸', gruppo: 'E cosa cambia?' }]} />}
      <Lista nome="Oppure" gruppi={{ Oppure: { col: 'var(--ink-3)', ico: '•' } }} val="" scegli={() => { metti({ medicine: b.medicine.map((y) => (y.k === m.k ? { ...y, letta: undefined, frase: `${y.corpo.nome} · da completare` } : y)) }); setSotto({ k: 'medicina', id: m.k }); }}
        opz={[{ k: 'nuova', t: 'È una medicina nuova', s: 'la completi nel suo percorso', ico: '＋', gruppo: 'Oppure' }]} />
      <p className="pv-nota">La proposta nasce dal principio attivo: decidi tu.</p></>, piede: <><button type="button" className="pv-avanti" onClick={() => setSotto(null)}>Decido dopo</button><div className="pv-sotto"><span>{torna}</span></div></> });
  }
  if (sotto?.k === 'cambio') return cornice({ ico: '🔁', tit: 'Quale medicina cambia?', sub: 'fra quelle che prende', corpo: <Lista nome="Quale medicina" val="" scegli={(k) => setSotto({ k: 'cambia', id: k })}
    opz={attive.filter((f) => !b.cambi.some((x) => x.farmaco_id === f.id)).map((f) => ({ k: f.id, t: f.nome, s: comeSiPrende(f, d.farmaci), ico: icoCura(f) }))} />, piede: <div className="pv-sotto"><button type="button" onClick={() => setSotto(null)}>‹ torna alle cose decise</button></div> });
  if (sotto?.k === 'cambia') {
    const f = d.farmaci.find((x) => x.id === sotto.id)!, gia0 = b.cambi.find((x) => x.farmaco_id === f.id);
    return cornice({ ico: '🔁', tit: f.nome, sub: 'cambia da questa visita', corpo: <>
      {decisoDa(gia0?.decisoDa ?? '', (k) => gia0 && metti({ cambi: b.cambi.map((y) => (y === gia0 ? { ...y, decisoDa: k === 'x' ? '' : k } : y)) }))}
      <PercorsoMedicina modo={{ k: 'cambia', f }} c={{ d, esegui: async (x) => { await x; } }} passoRif={passoMedicina} chiudi={() => setSotto(null)} fatto={() => undefined} giornoVisita={b.quandoK === 'mese' ? oggi : giorno}
        raccogli={(x) => { if (x.k !== 'cambia') return; metti({ cambi: [...b.cambi.filter((y) => y.farmaco_id !== f.id), { k: gia0?.k ?? nuovoK(), farmaco_id: f.id, nome: f.nome, fase: x.fase, frase: x.frase, decisoDa: gia0?.decisoDa ?? '', ...(x.unita ? { unita: x.unita } : {}) }] }); setSotto(null); }} /></>,
    piede: <div className="pv-sotto"><button type="button" onClick={() => setSotto(null)}>‹ torna alle cose decise</button>{gia0 && <button type="button" onClick={() => { metti({ cambi: b.cambi.filter((y) => y !== gia0) }); setSotto(null); }}>Togli questo cambio</button>}</div> });
  }
  if (sotto?.k === 'smesse') return cornice({ ico: '⏸', tit: 'Quali medicine smette?', sub: 'anche più di una', corpo: <>
    <Lista nome="Medicine da smettere" multi val={b.smesse.map((x) => x.farmaco_id)} scegli={(k) => metti({ smesse: b.smesse.some((x) => x.farmaco_id === k) ? b.smesse.filter((x) => x.farmaco_id !== k) : [...b.smesse, { farmaco_id: k, data: b.quandoK === 'mese' ? '' : giorno, motivo: '' }] })}
      opz={attive.map((f) => ({ k: f.id, t: f.nome, s: comeSiPrende(f, d.farmaci), ico: icoCura(f) }))} />
    {b.smesse.map((x) => <Sezione key={x.farmaco_id} eti={d.farmaci.find((f) => f.id === x.farmaco_id)?.nome ?? ''}><div className="pv-dentro">
      <Testo eti="Da quando" tipo="date" val={x.data} metti={(v) => metti({ smesse: b.smesse.map((y) => (y === x ? { ...y, data: v } : y)) })} />
      <Testo eti="Perché · se l’ha detto" val={x.motivo} metti={(v) => metti({ smesse: b.smesse.map((y) => (y === x ? { ...y, motivo: v } : y)) })} ph="con le parole del medico" /></div></Sezione>)}</>, piede: fatto() });

  const voce = (k: string, x: Partial<Voce>) => setB((v) => ({ ...v, voci: v.voci.map((y) => (y.k === k ? { ...y, ...x } : y)) }));
  const nuovaVoce = (gr: Gruppo, tit: string, tipo = GRUPPI[gr].tipo): Voce => ({ k: nuovoK(), gruppo: gr, tit, tipo, genere: gr === 'interventi' ? 'intervento' : '', entroK: '', data: '', ora: '', priorita: '', percorsoNome: '', note: '', decisoDa: '' });
  const giornoDa = giorno && giorno <= oggi ? giorno : oggi;
  /* una visita di prima di oggi: quello che ha deciso può essere già stato fatto. Se è di più di un mese fa è la risposta più probabile, e sta in cima */
  const giaFatto = (s: string): Opz[] => (giorno && giorno < oggi ? [{ k: 'fatto', t: 'Già fatto, dopo quella visita', s, ico: '✅' }] : []);
  const vecchia = Boolean(giorno) && piuMesi(1, giorno) < oggi;
  const conGiaFatto = (opz: Opz[], s: string) => (vecchia ? [...giaFatto(s), ...opz] : [...opz.slice(0, -1), ...giaFatto(s), ...opz.slice(-1)]);
  const entro = (ks: string[], v: Voce, eti: string) => { const tutte = (x: Partial<Voce>) => setB((w) => ({ ...w, voci: w.voci.map((y) => (ks.includes(y.k) ? { ...y, ...x } : y)) })); return <>
    <Lista nome="Entro quando" eti={eti} chiude val={v.entroK} scegli={(k) => tutte({ entroK: k as Voce['entroK'] })} opz={conGiaFatto([...MESI_OPZ(giornoDa, 'Entro '), { k: 'data', t: 'Entro un’altra data', ico: '🗓️' }, { k: 'fissata', t: 'È già fissato il giorno', s: 'giorno e ora', ico: '📍' },
      ...(v.gruppo === 'esami' || v.gruppo === 'visite' ? [{ k: 'ricetta', t: 'Lo dice la ricetta', s: 'la lettera della priorità', ico: '📋' }] : []), ...(v.gruppo === 'esami' && ha('controllo') ? [{ k: 'controllo', t: 'Prima del controllo', s: 'il controllo lo aspetta', ico: '🔁' }] : []), { k: 'nonso', t: 'Non lo so', s: 'resta «da completare»', ico: '🤷' }], 'entra fatto, non fra le cose da fare')} />
    {v.entroK === 'ricetta' && <Lista nome="Priorità" eti="La lettera sulla ricetta" chiude val={v.priorita} scegli={(k) => tutte({ priorita: k as Voce['priorita'] })} opz={[{ k: 'U', t: 'U · urgente', s: 'entro 72 ore', ico: '🔴' }, { k: 'B', t: 'B · breve', s: 'entro 10 giorni', ico: '🟠' }, { k: 'D', t: 'D · differibile', s: `entro ${v.tipo === 'visita' ? 30 : 60} giorni`, ico: '🟡' }, { k: 'P', t: 'P · programmata', s: 'entro 120 giorni', ico: '🟢' }]} />}
    {(v.entroK === 'data' || v.entroK === 'fissata') && <div className="gd-due"><Testo eti={v.entroK === 'data' ? 'Entro il' : 'Giorno'} tipo="date" val={v.data} metti={(x) => tutte({ data: x })} />{v.entroK === 'fissata' && <Testo eti="Ora" tipo="time" val={v.ora} metti={(x) => tutte({ ora: x })} />}</div>}</>; };
  if (sotto?.k === 'gruppo') {
    const G = GRUPPI[sotto.g], voci = b.voci.filter((v) => v.gruppo === sotto.g);
    const unite = sotto.g === 'esami' && voci.length > 1 ? voci.filter((v) => b.stessaRicetta === 'insieme' || (b.stessaRicetta === 'alcune' && !b.perConto.includes(v.k))) : [];
    const blocchi = [...(unite.length ? [unite] : []), ...voci.filter((v) => !unite.includes(v)).map((v) => [v])];
    return cornice({ ico: G.ico, tit: G.tit, sub: `${sotto.g === 'visite' || sotto.g === 'terapie' || sotto.g === 'altro' ? 'chieste' : 'chiesti'} in questa visita${voci.length ? ` · ${voci.length}` : ''}`, corpo: <>
      <Aggiungi d={d} g={sotto.g} ph={G.ph} gia={gia} presi={voci.map((v) => v.tit)} aggiungi={(tit, tipo) => metti({ voci: [...b.voci, nuovaVoce(sotto.g, tit, tipo)] })} />
      {voci.length > 0 && <Lista nome={`${G.tit} chiesti`} val="" scegli={(k) => setSotto({ k: 'voce', id: k })}
        gruppi={{ [`${G.tit} · ${voci.length}`]: { col: sotto.g === 'esami' ? 'var(--esame)' : sotto.g === 'visite' ? 'var(--visita)' : 'var(--ink-2)', ico: G.ico, perche: 'tocca per vedere o cambiare i dettagli di ognuno' } }}
        opz={voci.map((v) => ({ k: v.k, t: v.tit, ico: v.tipo === 'imaging' ? '🩻' : G.ico, gruppo: `${G.tit} · ${voci.length}`,
          s: [v.parametri?.length ? v.parametri.join(', ') : '', v.prep, voci.length > 1 && blocchi.length > 1 || voci.length === 1 ? quandoVoce(v) : ''].filter(Boolean).join(' · ') || undefined }))} />}
      {sotto.g === 'esami' && voci.length > 1 && <Lista nome="Insieme o separati" gruppi={{ 'Si fanno insieme?': { col: 'var(--visita)', ico: '📋', perche: 'una ricetta e una scadenza per tutti, o una per ognuno' } }} chiude val={b.stessaRicetta} scegli={(k) => metti({ stessaRicetta: k as 'insieme' })} opz={[{ k: 'insieme', t: 'Tutti insieme', s: 'stessa ricetta, stessa scadenza', ico: '📋', gruppo: 'Si fanno insieme?' }, ...(voci.length > 2 ? [{ k: 'alcune', t: 'Qualcuno per conto suo', s: 'gli altri restano insieme', ico: '✂️', gruppo: 'Si fanno insieme?' }] : []), { k: 'separate', t: 'Tutti separati', s: 'ognuno con la sua scadenza', ico: '↔️', gruppo: 'Si fanno insieme?' }]} />}
      {sotto.g === 'esami' && b.stessaRicetta === 'alcune' && voci.length > 2 && <Lista nome="Per conto suo" eti="Quali per conto loro" multi val={b.perConto} scegli={(k) => metti({ perConto: tog(b.perConto, k) })} opz={voci.map((v) => ({ k: v.k, t: v.tit, ico: '🧪' }))} />}
      {blocchi.map((bl) => { const v = bl[0]!, nomi = elenco(bl.map((x) => x.tit)); return <div key={v.k} className="pv-sez pv-gruppo" style={{ gap: 10 }}>
        <TestaGruppo t={bl.length > 1 ? `Uguale per tutti e ${bl.length}` : v.tit} g={bl.length > 1 ? { col: 'var(--terapia)', ico: '🗓️', perche: 'scadenza, ricetta e note valgono per tutti' } : { col: sotto.g === 'esami' ? 'var(--esame)' : 'var(--visita)', ico: G.ico, perche: 'solo per questo' }} />
        {entro(bl.map((x) => x.k), v, `Entro quando · ${nomi}`)}
        {sotto.g === 'interventi' && <Lista nome="Che cosa è" chiude val={v.genere} scegli={(k) => voce(v.k, { genere: k as 'intervento' })} opz={[{ k: 'intervento', t: 'Un intervento', ico: '🔧' }, { k: 'ricovero', t: 'Un ricovero', ico: '🏥' }]} />}
        {sotto.g === 'visite' && <><Lista nome="In quale percorso" eti={`In quale percorso · ${nomi}`} val={v.percorsoNome ? 'nuovo' : 'stesso'} scegli={(k) => voce(v.k, { percorsoNome: k === 'nuovo' ? v.percorsoNome || v.tit.replace(/^visita\s+/i, '').replace(/^./, (c) => c.toUpperCase()) : '' })}
          opz={[{ k: 'stesso', t: g.parte.startsWith('p:') ? parteT : 'Con questa visita', s: 'con la visita che l’ha chiesta', ico: '🚇' }, { k: 'nuovo', t: 'Un percorso nuovo', s: 'parte da qui', ico: '＋' }]} />
          {v.percorsoNome && <Testo eti="Il nome del percorso nuovo" val={v.percorsoNome} metti={(x) => voce(v.k, { percorsoNome: x || ' ' })} />}</>}
        <Testo eti={`Da ricordare · ${nomi} · se vuoi`} val={v.note} metti={(x) => setB((w) => ({ ...w, voci: w.voci.map((y) => (bl.some((z) => z.k === y.k) ? { ...y, note: x } : y)) }))} ph="per esempio: a digiuno, portare l’eco" />
        {decisoDa(v.decisoDa, (k) => bl.forEach((y) => voce(y.k, { decisoDa: k === 'x' ? '' : k })))}</div>; })}
      {unite.length > 1 && <p className="pv-nota">Cosa si misura, la preparazione e la frase del documento restano di ogni esame anche quando si fanno insieme: tocca l’esame per vederli.</p>}
    </>, piede: fatto() });
  }
  /* 18/12/2026 (canvas RL4): una cosa decisa, a gruppi: cosa si misura, quando, come prepararsi, la frase del documento */
  const vSel = sotto?.k === 'voce' ? b.voci.find((x) => x.k === sotto.id) : undefined;
  if (sotto?.k === 'voce' && vSel) {
    const v = vSel, G = GRUPPI[v.gruppo];
    const met = (x: Partial<Voce>) => voce(v.k, x);
    const insieme = v.gruppo === 'esami' && b.voci.filter((y) => y.gruppo === 'esami').length > 1 && (b.stessaRicetta === 'insieme' || (b.stessaRicetta === 'alcune' && !b.perConto.includes(v.k)));
    return cornice({ ico: v.tipo === 'imaging' ? '🩻' : G.ico, tit: v.tit || G.uno, sub: `uno ${v.gruppo === 'visite' ? 'delle visite' : 'degli esami'} di questa visita`, corpo: <>
      <Frase t={[v.tit, v.prep, quandoVoce(v)].filter(Boolean).join(', ')} />
      <Testo eti="Come si chiama" val={v.tit} metti={(x) => met({ tit: x })} />
      {(v.tipo === 'esame' || (v.parametri?.length ?? 0) > 0) && <div className="pv-gruppo"><TestaGruppo t="Cosa si misura" g={{ col: 'var(--esame)', ico: '🔬', perche: 'uno per riga: togli o aggiungi' }} />
        <Righe eti="I parametri" val={v.parametri ?? []} metti={(x) => met({ parametri: x })} ph="per esempio: TSH" /></div>}
      {insieme ? <Sezione eti="Quando" g={{ col: 'var(--terapia)', ico: '🗓️', perche: 'insieme agli altri esami: si cambia nella pagina degli esami' }}><Riga ico="🗓️" t={quandoVoce(v)} apri={() => setSotto({ k: 'gruppo', g: v.gruppo })} az="cambia" col="blu" /></Sezione>
        : <div className="pv-gruppo"><TestaGruppo t="Quando" g={{ col: 'var(--terapia)', ico: '🗓️' }} />{entro([v.k], v, 'Entro quando')}</div>}
      <Sezione eti="Come prepararsi" g={{ col: 'var(--visita)', ico: '🎒' }}><div className="pv-dentro"><Testo eti="Preparazione · se c’è" val={v.prep ?? ''} metti={(x) => met({ prep: x })} ph="per esempio: a digiuno dalla sera prima" /></div></Sezione>
      <Testo eti="Da ricordare · se vuoi" val={v.note} metti={(x) => met({ note: x })} />
      {v.citazione && <Sezione eti="Dal documento" g={{ col: 'var(--imaging)', ico: '✨', perche: 'le parole del medico, per controllare' }}><p className="pv-citazione">«{v.citazione}»</p></Sezione>}
    </>, piede: <><button type="button" className="pv-avanti" onClick={() => setSotto({ k: 'gruppo', g: v.gruppo })}>Fatto</button>
      <div className="pv-sotto"><button type="button" onClick={() => { metti({ voci: b.voci.filter((y) => y.k !== v.k), perConto: b.perConto.filter((y) => y !== v.k) }); setSotto({ k: 'gruppo', g: v.gruppo }); }}>Togli questo</button><span>torna a {G.tit.toLowerCase()}</span></div></> });
  }
  if (sotto?.k === 'controllo') {
    const c = b.controllo, met = (x: Partial<Controllo>) => metti({ controllo: { ...c, ...x } });
    const aspetta = d.agenda.filter((a) => !a.fatto && !g.chiude.includes(a.id) && a.tipo !== 'visita');
    return cornice({ ico: '🔁', tit: 'Quando il controllo?', sub: b.medici[0] ? `con ${nomeMedico(b.medici[0])}` : undefined, corpo: <>
      <Lista nome="Quando il controllo" chiude val={c.k} scegli={(k) => met({ k: k as Controllo['k'] })} opz={conGiaFatto([...MESI_OPZ(giornoDa, 'Tra '), { k: 'fissata', t: 'In un giorno preciso', s: 'già fissato', ico: '📍' },
        ...(ha('esami') ? [{ k: 'esami', t: 'Dopo gli esami', s: elenco(b.voci.filter((v) => v.gruppo === 'esami').map((v) => v.tit)) || 'quelli chiesti adesso', ico: '🧪', gruppo: 'Dipende da altro' }] : []), ...(aspetta.length ? [{ k: 'passo', t: 'Dopo un’altra cosa in agenda', ico: '↳', gruppo: 'Dipende da altro' }] : []), { k: 'nonso', t: 'Non lo so', s: 'resta «da completare»', ico: '🤷', gruppo: 'Dipende da altro' }], 'c’è già stato: entra fatto')} />
      {c.k === 'fissata' && <div className="gd-due"><Testo eti="Giorno" tipo="date" val={c.data} metti={(x) => met({ data: x })} /><Testo eti="Ora" tipo="time" val={c.ora} metti={(x) => met({ ora: x })} /></div>}
      {c.k === 'passo' && <Lista nome="Dopo quale cosa" eti="Dopo quale" chiude val={c.passo} scegli={(k) => met({ passo: k })} opz={aspetta.map((a) => ({ k: a.id, t: a.tit, s: a.data ? giornoMese(a.data) : a.entro ? `entro il ${giornoMese(a.entro)}` : daFissare(a), ico: TIPI_EVENTO[a.tipo]?.icona ?? '📅' }))} />}
      {controlloGia && <Lista nome="Il controllo già in agenda" eti={`C’è già «${controlloGia.tit}», ${controlloGia.data ? `il ${giornoMese(controlloGia.data)}` : controlloGia.entro ? `entro il ${giornoMese(controlloGia.entro)}` : 'da prenotare'}`} chiude val={sostituisce} scegli={(k) => met({ sostituisce: k as 'si' })} opz={[{ k: 'si', t: 'Questo prende il suo posto', s: 'l’altro esce dall’agenda', ico: '🔁' }, { k: 'no', t: 'Si fanno tutti e due', ico: '＋' }]} />}
      <Testo eti="Come si chiama" val={c.tit || nomeControllo(titolo)} metti={(x) => met({ tit: x })} />
      <Testo lungo eti="Da ricordare per il controllo · se vuoi" val={c.appunti} metti={(x) => met({ appunti: x })} ph="per esempio: portare il diario della pressione" />
      {decisoDa(c.decisoDa, (k) => met({ decisoDa: k === 'x' ? '' : k }))}</>, piede: fatto(!(controlloGia && !sostituisce), 'C’è già un controllo con una data fissata: dimmi se questo prende il suo posto.') });
  }
  if (sotto?.k === 'agenda') {
    const cose = d.agenda.filter((a) => !a.fatto && !g.chiude.includes(a.id));
    const stato = (id: string) => (b.annulla.some((x) => x.id === id) ? 'annulla' : b.sposta.some((x) => x.id === id) ? 'sposta' : '');
    return cornice({ ico: '🗓️', tit: 'Cosa cambia in agenda?', sub: 'tocca quelle che cambiano', corpo: <>
      <Lista nome="Cose in agenda" multi val={cose.filter((a) => stato(a.id)).map((a) => a.id)} scegli={(k) => metti(stato(k) ? { annulla: b.annulla.filter((x) => x.id !== k), sposta: b.sposta.filter((x) => x.id !== k) } : { annulla: [...b.annulla, { id: k, motivo: 'non_serve' }] })}
        opz={cose.map((a) => ({ k: a.id, t: a.tit, s: a.data ? giornoMese(a.data) : a.entro ? `entro il ${giornoMese(a.entro)}` : daFissare(a), ico: TIPI_EVENTO[a.tipo]?.icona ?? '📅' }))} />
      {cose.filter((a) => stato(a.id)).map((a) => { const sp = b.sposta.find((x) => x.id === a.id), an = b.annulla.find((x) => x.id === a.id); return <div key={a.id} className="pv-sez" style={{ gap: 10 }}>
        <Lista nome={a.tit} eti={a.tit} val={sp ? 'sposta' : an!.motivo} scegli={(k) => metti(k === 'sposta' ? { annulla: b.annulla.filter((x) => x.id !== a.id), sposta: [...b.sposta, { id: a.id, k: a.data ? 'fissata' : 'entro', data: '', ora: '' }] } : { sposta: b.sposta.filter((x) => x.id !== a.id), annulla: [...b.annulla.filter((x) => x.id !== a.id), { id: a.id, motivo: k as 'non_serve' }] })} opz={[{ k: 'sposta', t: 'Si sposta', ico: '📅' }, ...MOTIVI]} />
        {sp && <><Lista nome="Sposta a" chiude val={sp.k} scegli={(k) => metti({ sposta: b.sposta.map((x) => (x === sp ? { ...x, k: k as 'entro' } : x)) })} opz={[{ k: 'fissata', t: 'A un giorno preciso', ico: '📍' }, { k: 'entro', t: 'Entro una data', ico: '🗓️' }]} />
          <div className="gd-due"><Testo eti={sp.k === 'entro' ? 'Entro il' : 'Giorno'} tipo="date" val={sp.data} metti={(v) => metti({ sposta: b.sposta.map((x) => (x === sp ? { ...x, data: v } : x)) })} />{sp.k === 'fissata' && <Testo eti="Ora" tipo="time" val={sp.ora} metti={(v) => metti({ sposta: b.sposta.map((x) => (x === sp ? { ...x, ora: v } : x)) })} />}</div></>}</div>; })}</>,
    piede: fatto(b.sposta.every((x) => x.data), 'Scrivi la data nuova, o togli la spunta.') });
  }
  if (sotto?.k === 'diagnosi') return cornice({ ico: '🏷️', tit: 'Quali diagnosi ha detto?', sub: 'come le ha dette, anche più di una', corpo: <>
    {/* 18/12/2026 (canvas RL6): dalla lettura, le diagnosi in tre gruppi */}
    {richiesta.lettura && b.nominate.length > 0 && <Sezione eti="Già in scheda" g={{ col: 'var(--diagnosi)', ico: '🗂️', perche: 'il medico le nomina: confermate in questa visita' }}>
      {b.nominate.map((id) => { const c = d.condizioni.find((x) => x.id === id); return c ? <Riga key={id} ico="🏷️" t={c.nome} s="✓ confermata in questa visita" az="non è la stessa" col="blu"
        apri={() => metti({ nominate: b.nominate.filter((x) => x !== id), diagnosi: [...b.diagnosi, { k: nuovoK(), nome: c.nome, area: '', certezza: 'certo', decisoDa: '' }] })} /> : null; })}</Sezione>}
    {b.diagnosi.some((x) => x.storia) && <Sezione eti="Storia passata" g={{ col: 'var(--ink-2)', ico: '📜', perche: 'scritte nell’anamnesi, non ancora in scheda' }}>
      {b.diagnosi.filter((x) => x.storia).map((x) => <div key={x.k} className="pv-storia"><Riga ico="📜" t={x.nome} s="«in anamnesi»" apri={() => undefined} />
        <div className="pv-storia-az"><button type="button" onClick={() => metti({ diagnosi: b.diagnosi.map((z) => (z.k === x.k ? { ...z, storia: false } : z)) })}>Mettila in scheda</button>
          <button type="button" className="tenue" onClick={() => metti({ diagnosi: b.diagnosi.filter((z) => z.k !== x.k), testo: `${b.testo}${b.testo ? '\n' : ''}In anamnesi: ${x.nome}` })}>lascia solo nel racconto</button></div></div>)}</Sezione>}
    {d.condizioni.length > 0 && <Lista nome="Già nel quadro clinico" eti="Già nel quadro clinico · quelle di cui ha parlato" multi val={b.nominate} scegli={(k) => metti({ nominate: tog(b.nominate, k) })} opz={d.condizioni.map((c) => ({ k: c.id, t: c.nome, s: c.stato === 'risolto' ? (eTornata(c, giornoOrd, d.eventi) ? 'era risolta: è tornata' : 'poi è passata') : c.dal ? `dal ${c.dal.slice(0, 4)}` : 'in corso', ico: '🏷️' }))} />}
    <Aggiungi d={d} g="altro" ph="Una nuova, come l’ha detta" gia={[]} presi={[]} aggiungi={(nome) => metti({ diagnosi: [...b.diagnosi, { k: nuovoK(), nome, area: '', certezza: '', decisoDa: '' }] })} />
    {b.diagnosi.filter((x) => !x.storia).map((x) => { const met = (y: Partial<typeof x>) => metti({ diagnosi: b.diagnosi.map((z) => (z.k === x.k ? { ...z, ...y } : z)) }); return <div key={x.k} className="pv-sez" style={{ gap: 10 }}>
      <Testo eti="Diagnosi nuova" val={x.nome} metti={(v) => met({ nome: v })} />
      <Lista nome={`Come ha detto ${x.nome}`} eti={`${x.nome} · come l’ha detta`} chiude val={x.certezza || ''} scegli={(k) => met({ certezza: k === 'nonso' ? '' : k as 'certo' })} opz={[{ k: 'certo', t: 'L’ha detta come certa', ico: '✔️' }, { k: 'da_confermare', t: 'È un sospetto', s: '«da valutare»', ico: '❔' }, { k: 'da_escludere', t: 'È da escludere', s: 'si controlla che non ci sia', ico: '✖️' }, { k: 'nonso', t: 'Non lo so', ico: '🤷' }]} />
      {decisoDa(x.decisoDa, (k) => met({ decisoDa: k === 'x' ? '' : k }))}
      <button type="button" className="pv-basta" onClick={() => metti({ diagnosi: b.diagnosi.filter((z) => z.k !== x.k) })}>Togli «{x.nome}»</button></div>; })}
    <p className="pv-nota">Si ricopia come l’ha detta il medico, con la sua certezza. L’app non ricava mai una diagnosi dai valori.</p></>, piede: fatto() });

  /* ================================================== i passi */
  const aggiunto = passi.indexOf('cose');
  const piede = <>
    <button type="button" className={`pv-avanti${okPasso || passo === 'cosa' || passo === 'quando' ? '' : ' salta'}`} disabled={invio} onClick={avanti}>
      {invio ? 'Salvo…' : !prossimo ? 'Salva la visita' : okPasso || passo === 'cosa' || passo === 'quando' ? 'Avanti' : 'Salta, lo scrivo dopo'}</button>
    <div className="pv-sotto">{prima ? <button type="button" onClick={() => vai(prima)}>‹ indietro</button> : <span />}
      {prossimo && giorno && n > 0 ? <button type="button" disabled={invio} onClick={() => void salva()}>Basta così: salvo quello che c’è</button> : !prossimo ? null : <span>poi: {NOMI_PASSI[prossimo].toLowerCase()}</span>}</div></>;
  const schermo = (ico: string, tit: string, sub: string | undefined, corpo: ReactNode) => cornice({ ico, tit, sub, piede, corpo: <><Barra nomi={passi.map((p) => NOMI_PASSI[p])} n={n} aggiunto={aggiunto} />{corpo}</> });

  if (passo === 'cosa') {
    const prest = b.genere === 'visita' ? cerca(b.tit, gia, ['visita'], 6).filter((p) => p.nome !== b.tit) : [];
    return schermo(ICO_GENERE[b.genere] ?? '🩺', 'Racconta cosa è successo', daEvento ? `dopo «${daEvento.tit}» ${daEvento.data_precisa === 'mese' ? 'di' : 'del'} ${quandoEv(daEvento)}` : 'già fatto', <>
      {titolo && <Frase t={titolo} />}
      <Lista nome="Che cosa è stato" chiude val={b.genere} opz={vociCose('fatto')} scegli={(k) => {
        if (k === 'esame' || k === 'imaging' || k === 'nota') { void (async () => { if (visti.size && !(await chiedi('Cambio tipo di cosa?', 'Quello che hai scritto della visita si perde.', { si: 'Sì, cambia' }))) return; cambia({ cosa: percorsoPer('fatto', k, daEvento?.id), id: null, ...(richiesta.giorno ? { giorno: richiesta.giorno } : {}) }); })(); return; }
        metti({ genere: k as Genere, tit: k === b.genere ? b.tit : '' }); setErrore(''); }} />
      {b.genere === 'sentito' && <Lista nome="Come" eti="Come l’hai sentito" chiude val={b.modalita} scegli={(k) => metti({ modalita: k as 'telefono' })} opz={[{ k: 'telefono', t: 'Al telefono', ico: '📞' }, { k: 'messaggio', t: 'Con un messaggio', ico: '💬' }, { k: 'email', t: 'Per email', ico: '✉️' }, { k: 'video', t: 'In video', ico: '🎥' }]} />}
      {b.genere && <><Testo eti={b.genere === 'visita' ? 'Che visita · scrivi o scegli' : b.genere === 'altro' ? 'Che cosa è stato' : b.genere === 'sentito' ? 'Per cosa · se vuoi' : 'Quale, o per cosa · se vuoi'} val={b.tit} metti={(x) => metti({ tit: x })}
        ph={({ visita: 'per esempio: visita cardiologica', sentito: 'per esempio: risultati degli esami', pronto_soccorso: 'per esempio: pronto soccorso per una caduta', ricovero: 'per esempio: ricovero in cardiologia', intervento: 'per esempio: cataratta, occhio destro', fisioterapia: 'per esempio: fisioterapia alla spalla', vaccino: 'per esempio: vaccino contro l’influenza', certificato: 'per esempio: certificato per la patente', altro: 'con parole tue' } as Record<string, string>)[b.genere] ?? ''} />
        {prest.length > 0 && <Lista nome="Che visita" val={b.tit} scegli={(k) => metti({ tit: k })} opz={prest.map((p) => ({ k: p.nome, t: p.nome, s: gia.some((x) => x.nome === p.nome) ? 'già fatta' : undefined, ico: '🩺' }))} />}</>}
    </>);
  }
  if (passo === 'quando') return schermo('📅', 'Quando?', titolo, <>
    <Frase t={frase} />
    <Lista nome="Quando" chiude val={b.quandoK} scegli={(k) => metti({ quandoK: k as 'oggi', poi: {}, ...(k === 'mese' ? { piuGiorni: false, ora: '', momento: '' } : {}) })} opz={[{ k: 'oggi', t: 'Oggi', s: lungo(oggi), ico: '📍' }, { k: 'ieri', t: 'Ieri', s: lungo(dataDi({ ...b, quandoK: 'ieri' }, oggi)), ico: '⏪' }, { k: 'altro', t: 'Un altro giorno', s: 'dal calendario', ico: '📅' }, { k: 'mese', t: 'Non ricordo il giorno', s: 'scegli solo il mese', ico: '🗓️' }]} />
    {b.quandoK === 'altro' && <Testo eti="Il giorno" tipo="date" val={b.data} metti={(x) => metti({ data: x })} />}
    {b.quandoK === 'mese' && <ScegliMese val={b.mese} oggi={oggi} metti={(x) => metti({ mese: x })} />}
    {giorno && b.quandoK !== 'mese' && <>
      {['ricovero', 'pronto_soccorso', 'intervento', 'fisioterapia'].includes(b.genere) && <Lista nome="Quanto è durato" eti="Quanto è durato" chiude val={b.piuGiorni ? 'piu' : 'uno'} scegli={(k) => metti({ piuGiorni: k === 'piu' })} opz={[{ k: 'uno', t: 'Un giorno solo', ico: '1️⃣' }, { k: 'piu', t: 'Più giorni', s: 'dal… al…', ico: '↔️' }]} />}
      {b.piuGiorni && <Testo eti="Fino al · vuoto se non è finito" tipo="date" val={b.fine} metti={(x) => metti({ fine: x })} />}
      <Testo eti="A che ora · se la sai" tipo="time" val={b.ora} metti={(x) => metti({ ora: x, momento: '' })} />
      {!b.ora && <Lista nome="Momento" eti="Oppure solo il momento" val={b.momento} scegli={(k) => metti({ momento: b.momento === k ? '' : k as 'mattina' })} opz={[{ k: 'mattina', t: 'Di mattina', ico: '🌅' }, { k: 'pomeriggio', t: 'Di pomeriggio', ico: '🌤️' }, { k: 'sera', t: 'Di sera', ico: '🌙' }]} />}</>}
  </>);

  if (passo === 'chi') {
    const volte = new Map<string, Evento>(); for (const e of [...d.eventi].sort((x, y) => x.data.localeCompare(y.data))) if (e.medico_id) volte.set(e.medico_id, e);
    const delPercorso = new Set(scelto?.passi.flatMap((e) => [e.medico_id, ...e.altri_medici]) ?? []);
    const ord = [...d.medici].sort((x, y) => Number(delPercorso.has(y.id)) - Number(delPercorso.has(x.id)) || (volte.get(y.id)?.data ?? '').localeCompare(volte.get(x.id)?.data ?? '') || x.nome.localeCompare(y.nome));
    const toccaMedico = (k: string) => { if (k === 'nonso') metti({ nonSoChi: !b.nonSoChi, medici: [] }); else metti({ medici: tog(b.medici, k), nonSoChi: false, ...(b.parte === null ? { nasce: null } : {}) }); };
    return schermo('🩺', b.genere === 'sentito' ? 'Chi hai sentito?' : 'Chi, e dove?', titolo, <>
      <Frase t={frase} />
      <Cerca ph="Cerca fra i medici" mostra={ord.length > 5} eti={b.genere === 'sentito' ? 'Il medico' : 'Il medico · anche più di uno'}>{(q) => <Lista nome="Medico" multi val={b.nonSoChi ? ['nonso'] : b.medici} scegli={toccaMedico} opz={[
        ...b.mediciNuovi.filter((m) => b.medici.includes(`n:${m.k}`)).map((m) => ({ k: `n:${m.k}`, t: m.nome || 'Un medico nuovo', s: 'nuovo: entra nella rubrica', ico: '＋' })),
        ...ord.filter((m) => b.medici.includes(m.id) || !q || `${m.nome} ${m.specialita}`.toLowerCase().includes(q)).slice(0, q ? 20 : Math.max(5, b.medici.length)).map((m) => ({ k: m.id, t: m.nome, s: [m.specialita, volte.get(m.id) ? `l’ultima volta ${quandoEv(volte.get(m.id)!)}` : ''].filter(Boolean).join(' · '), ico: '👨‍⚕️' })),
        { k: 'nonso', t: 'Non lo so', s: 'si può aggiungere dopo', ico: '🤷' }]}
        piede={<button type="button" className="pv-r pv-agg" onClick={() => { const k = nuovoK(); metti({ mediciNuovi: [...b.mediciNuovi, { k, nome: '', specialita: '', tel: '' }], medici: [...b.medici, `n:${k}`], nonSoChi: false }); }}><span className="pv-ico nuda" aria-hidden="true">＋</span><span className="pv-t"><b>Un medico nuovo</b></span></button>} />}</Cerca>
      {b.mediciNuovi.filter((m) => b.medici.includes(`n:${m.k}`)).map((m) => { const met = (x: Partial<typeof m>) => metti({ mediciNuovi: b.mediciNuovi.map((y) => (y.k === m.k ? { ...y, ...x } : y)) }); return <Sezione key={m.k} eti="Il medico nuovo"><div className="pv-dentro">
        <Testo eti="Nome" val={m.nome} metti={(x) => met({ nome: x })} ph="per esempio: Dott.ssa Rossi" /><Testo eti="Specialità · se la sai" val={m.specialita} metti={(x) => met({ specialita: x })} ph="per esempio: nefrologa" /><Testo eti="Telefono · se lo hai" tipo="tel" val={m.tel} metti={(x) => met({ tel: x })} /></div></Sezione>; })}
      {b.genere !== 'sentito' && <>
        {luoghi.length > 0 && <Lista nome="Dove" eti="Dove" chiude val={luoghi.some((l) => l.t === b.dove) ? b.dove : ''} scegli={(k) => metti({ dove: b.dove === k ? '' : k })} opz={luoghi.map((l) => ({ k: l.t, t: l.t, s: l.s, ico: '🏥' }))} />}
        {!luoghi.some((l) => l.t === b.dove) && <Testo eti={luoghi.length ? 'Un altro posto' : 'Dove'} val={b.dove} metti={(x) => metti({ dove: x })} ph="ospedale, poliambulatorio, studio, casa" />}
        <Sezione><Riga ico="📍" sopra="Recapiti e prenotazione · se li hai" t={[b.canale === 'pubblico' ? 'servizio sanitario' : b.canale, b.indirizzo, b.telefono, b.codice && `codice ${b.codice}`].filter(Boolean).join(' · ') || 'Indirizzo, telefono, codice, pubblico o privato'} az={b.canale || b.indirizzo || b.telefono || b.codice ? 'cambia' : 'aggiungi'} apri={() => setSotto({ k: 'contatti' })} /></Sezione>
        <Lista nome="Con chi è andato" eti="Con chi è andato · se vuoi" chiude val={b.conChi} scegli={(k) => metti({ conChi: k as 'me' })} opz={[{ k: 'me', t: 'Con me', ico: '🙋' }, { k: 'solo', t: 'Da solo', ico: '🚶' }, { k: 'altro', t: 'Con qualcun altro', ico: '👥' }]} />
        {b.conChi === 'altro' && <Testo eti="Con chi" val={b.accompagna} metti={(x) => metti({ accompagna: x })} ph="per esempio: Francesca" />}</>}
    </>);
  }
  const domandaPoi = dopo.map((q) => { const padre = perEvento.get(q.da); return <div key={q.id} className="pv-sez"><p className="pv-domanda">{q.tipo === 'impegno' ? `In agenda c’è «${q.tit}».` : `Dopo c’è «${q.tit}», del ${giornoMese(q.data)}.`} <b>Chi l’ha chiesto?</b></p><Lista nome={`Chi ha chiesto ${q.tit}`} chiude val={b.poi[q.id] ?? ''} scegli={(k) => metti({ poi: { ...b.poi, [q.id]: k as 'questa' } })} opz={[
    { k: 'questa', t: 'Questa visita', s: 'la visita si mette in mezzo', ico: '🩺' }, { k: 'prima', t: `«${padre?.tit ?? ''}»${padre ? ` ${padre.data_precisa === 'mese' ? 'di' : 'del'} ${quandoEv(padre)}` : ''}`, s: 'resta dov’è adesso', ico: '↳' }, { k: 'nonso', t: 'Non lo so', s: 'resta dov’è adesso', ico: '🤷' }]} /></div>; });
  const agganci = <Sezione eti="Come si aggancia">
    <Riga ico="🚇" sopra={`Percorso${g.perche ? ` · ${b.parte === null && g.parte !== 'se' ? 'proposto: ' : ''}${g.perche}` : ''}`} t={parteT.replace(/^./, (c) => c.toUpperCase())} s={scelto?.chiuso ? (riprende(d.statoPercorsi.conclusi, scelto.id, giornoOrd) ? 'era concluso: riprende da qui' : 'concluso, e resta concluso') : undefined} az="cambia" apri={() => setSotto({ k: 'parte' })} />
    {g.parte !== 'se' && <Riga ico="↳" sopra={`Nasce da${g.percheNasce ? ` · proposto: ${g.percheNasce}` : ''}`} t={b.nonSoNasce ? 'Non lo so' : g.nasce.length > 1 ? `${g.nasce.length} passi insieme` : nasceT || 'Da niente: è l’inizio'} az="cambia" apri={() => setSotto({ k: 'nasce' })} />}
    <Riga ico="🔁" sopra={`Prende il posto di${g.percheChiude ? ` · in agenda: ${g.percheChiude}` : ''}`} t={chiudeT || 'Niente: è una visita in più'} az="cambia" apri={() => setSotto({ k: 'chiude' })} /></Sezione>;
  if (passo === 'percorso') return schermo('🚇', 'Dove va nella storia?', [titolo, ...b.medici.map(nomeMedico)].join(' · '), <>
    <Frase t={frase} />{(() => { const { fer, tocca, piu } = daDoveLinea(); return scelto && <Linea eti={`${scelto.nome} · tocca da dove nasce`} filoOn={piu} fermate={fer} tocca={tocca} />; })()}{agganci}{domandaPoi}
    <p className="pv-nota">Le proposte vengono solo da ciò che è già scritto. Se vanno bene, vai avanti; ogni riga si cambia con un tocco.</p></>);

  if (passo === 'detto') {
    const vistiEv = (scelto?.passi ?? d.eventi).filter((e) => (e.tipo === 'esame' || e.tipo === 'imaging') && e.data <= giornoOrd).sort((x, y) => y.data.localeCompare(x.data));
    const condOpz = d.condizioni.filter((c) => c.stato !== 'risolto').map((c) => ({ k: c.id, t: c.nome, ico: '🏷️' }));
    return schermo('💬', 'Cosa ha detto?', 'se vuoi: ogni parte si salta', <>
      <Testo lungo eti="A parole, come te lo ricordi" val={b.testo} metti={(x) => metti({ testo: x })} ph="per esempio: il cuore va bene, la pressione è ancora alta la sera" />
      {domande.map((q) => { const r = b.risposte[q.k] ?? { stato: 'aperta' as const, testo: '' }; const met = (x: Partial<typeof r>) => metti({ risposte: { ...b.risposte, [q.k]: { ...r, ...x } } }); const detta = b.risposte[q.k]?.stato ?? ''; return <div key={q.k} className="pv-sez" style={{ gap: 10 }}>
        <Lista nome={q.testo} eti={`Avevate una domanda · ${q.testo}`} chiude val={detta} scegli={(k) => met({ stato: k as 'risposta', testo: k === 'risposta' ? r.testo : '' })} opz={[{ k: 'risposta', t: 'Ha risposto', ico: '✅' }, { k: 'aperta', t: 'Non ne avete parlato', s: 'resta aperta per la prossima volta', ico: '⏳' }, ...(q.farmaco_id ? [] : [{ k: 'chiusa', t: 'Non serve più', ico: '✕' }])]} />
        {detta === 'risposta' && (q.farmaco_id ? (condOpz.length ? <Lista nome="Per quale diagnosi" eti="Serve per" chiude val={r.testo} scegli={(k) => met({ testo: k })} opz={condOpz} /> : <p className="pv-nota">Aggiungi la diagnosi al passo dopo: poi la colleghi dalla medicina.</p>)
          : <Testo lungo eti="Cosa ha risposto" val={r.testo} metti={(x) => met({ testo: x })} />)}</div>; })}
      <Righe eti="Domande da fare la prossima volta · se vuoi" val={b.domandeNuove} metti={(v) => metti({ domandeNuove: v })} ph="scrivi una domanda" />
      {(vistiEv.length > 0 || d.documenti.length > 0) && <Cerca ph="Cerca un altro esame o documento" mostra={vistiEv.length + d.documenti.length > 3} eti="Cosa ha guardato · se lo sai">{(q) => <Lista nome="Cosa ha guardato" multi val={b.guardati} scegli={(k) => metti({ guardati: tog(b.guardati, k) })} opz={[
        ...vistiEv.map((e) => ({ k: `e:${e.id}`, t: e.tit, s: portati.has(`e:${e.id}`) ? `${quandoEv(e)} · era nella cartellina` : quandoEv(e), ico: TIPI_EVENTO[e.tipo]?.icona ?? '🧪' })), ...d.documenti.filter((x) => !x.sostituito_da).map((x) => ({ k: `d:${x.id}`, t: x.etichetta || x.nome_file, s: ['documento', x.data_doc ? corto(x.data_doc) : ''].filter(Boolean).join(' · '), ico: '📄' }))]
        .sort((x, y) => Number(portati.has(y.k)) - Number(portati.has(x.k)))
        .filter((o, i) => b.guardati.includes(o.k) || (!q && portati.has(o.k)) || (q ? o.t.toLowerCase().includes(q) : i < 3)).slice(0, 12)} />}</Cerca>}
      <Documenti file={file} setFile={setFile} referto={b.referto} metti={(r) => metti({ referto: r })} />
      <p className="pv-nota">Si ricopia quello che ha detto il medico: l’app non giudica.</p></>);
  }
  if (passo === 'deciso') return schermo('✅', 'Cosa ha deciso?', 'tocca tutto quello che vale', <>
    <Lista nome="Cosa ha deciso" multi val={b.deciso} opz={DECISIONI_OPZ.filter((o) => (o.k !== 'cambi' && o.k !== 'smesse' || attive.length > 0) && (o.k !== 'agenda' || d.agenda.some((a) => !a.fatto && !g.chiude.includes(a.id))))}
      scegli={(k) => metti({ deciso: k === 'niente' ? (ha('niente') ? [] : ['niente']) : tog(b.deciso.filter((x) => x !== 'niente'), k as Decisione) })} />
    <p className="pv-nota">Subito dopo si completano una per volta. Anche a metà: resta scritto cosa manca.</p></>);

  /* ---- le cose decise: l'elenco, ognuna si apre */
  const pronta = (ok: boolean) => ({ az: ok ? 'completa ✓' : 'da completare ›', col: (ok ? 'ok' : 'manca') as 'ok' | 'manca' });
  const agg = (t: string, apri: () => void) => <button type="button" className="pv-r piana pv-agg" onClick={apri}><span className="pv-ico nuda" aria-hidden="true">＋</span><span className="pv-t"><b>{t}</b></span></button>;
  const c = b.controllo;
  const controlloT = c.k === 'fatto' ? 'già fatto dopo la visita' : c.k === 'fissata' ? (c.data ? `${giornoMese(c.data)}${c.ora ? ` alle ${c.ora}` : ''}` : 'manca il giorno') : c.k === 'esami' ? 'dopo gli esami' : c.k === 'passo' ? `dopo «${d.agenda.find((a) => a.id === c.passo)?.tit ?? '…'}»` : c.k === 'nonso' ? 'non si sa quando' : c.k ? `tra ${c.k === '1' ? 'un mese' : c.k === '12' ? 'un anno' : `${c.k} mesi`}` : 'manca quando';
  const controlloOk = !controlloIncompleto(c) && c.k !== 'nonso' && !(controlloGia && !sostituisce);
  if (passo === 'cose') return schermo('📋', 'Le cose decise', 'si completano una per volta', <>
    {ha('medicine') && <Sezione eti="Medicine nuove">{b.medicine.map((m) => <Riga key={m.k} ico="💊" t={m.corpo.nome} s={m.frase} {...(m.letta ? { az: 'da decidere ›', col: 'manca' as const } : pronta(!m.incompleta))} apri={() => setSotto(m.letta ? { k: 'letta', id: m.k } : { k: 'medicina', id: m.k })} />)}{agg(b.medicine.length ? 'un’altra medicina' : 'scrivi quale medicina', () => setSotto({ k: 'medicina', id: null }))}</Sezione>}
    {ha('cambi') && <Sezione eti="Medicine che cambiano">{b.cambi.map((m) => <Riga key={m.k} ico="🔁" t={m.nome} s={m.frase} {...pronta(true)} apri={() => setSotto({ k: 'cambia', id: m.farmaco_id })} />)}{b.cambi.length < attive.length && agg(b.cambi.length ? 'un’altra che cambia' : 'scegli quale cambia', () => setSotto({ k: 'cambio' }))}</Sezione>}
    {ha('smesse') && <Sezione eti="Medicine da smettere">{b.smesse.map((m) => <Riga key={m.farmaco_id} ico="⏸" t={d.farmaci.find((f) => f.id === m.farmaco_id)?.nome ?? ''} s={[m.data ? `dal ${giornoMese(m.data)}` : '', m.motivo].filter(Boolean).join(' · ')} {...pronta(true)} apri={() => setSotto({ k: 'smesse' })} />)}{agg(b.smesse.length ? 'un’altra' : 'scegli quali', () => setSotto({ k: 'smesse' }))}</Sezione>}
    {(Object.keys(GRUPPI) as Gruppo[]).filter((x) => x !== 'certificati' && x !== 'altro').filter((x) => ha(GRUPPI[x].dec)).map((x) => gruppo(x))}
    {ha('controllo') && <Sezione eti="Il controllo"><Riga ico="🔁" t={c.tit || nomeControllo(titolo)} s={controlloT} {...pronta(controlloOk)} apri={() => setSotto({ k: 'controllo' })} /></Sezione>}
    {ha('agenda') && <Sezione eti="Cose già in agenda">{[...b.annulla.map((x) => [x.id, x.motivo === 'deciso' ? 'si è deciso di non farla' : 'non serve più'] as const), ...b.sposta.map((x) => [x.id, x.data ? `${x.k === 'entro' ? 'entro il' : 'si sposta al'} ${giornoMese(x.data)}` : 'manca la data'] as const)].map(([id, s]) => <Riga key={id} ico="🗓️" t={d.agenda.find((a) => a.id === id)?.tit ?? ''} s={s} {...pronta(s !== 'manca la data')} apri={() => setSotto({ k: 'agenda' })} />)}{agg('scegli quali', () => setSotto({ k: 'agenda' }))}</Sezione>}
    {ha('diagnosi') && <Sezione eti="Diagnosi">{[...b.nominate.map((id) => [id, d.condizioni.find((x) => x.id === id)?.nome ?? '', 'ne ha parlato'] as const), ...b.diagnosi.map((x) => [x.k, x.nome, x.storia ? 'storia passata · da decidere' : x.certezza === 'certo' ? 'certa' : x.certezza === 'da_confermare' ? 'è un sospetto' : x.certezza === 'da_escludere' ? 'da escludere' : 'non si sa quanto è certa'] as const)].map(([k, t, s]) => <Riga key={k} ico="🏷️" t={t} s={s} {...pronta(true)} apri={() => setSotto({ k: 'diagnosi' })} />)}{agg('scegli o scrivi', () => setSotto({ k: 'diagnosi' }))}</Sezione>}
    {(['certificati', 'altro'] as const).filter((x) => ha(GRUPPI[x].dec)).map((x) => gruppo(x))}
    <p className="pv-nota">Si può andare avanti anche con qualcosa da completare: resta segnato.</p></>);
  function gruppo(x: Gruppo) {
    const G = GRUPPI[x], voci = b.voci.filter((v) => v.gruppo === x);
    return <Sezione key={x} eti={x === 'esami' && voci.length > 1 && b.stessaRicetta === 'insieme' ? `Esami · stessa ricetta` : G.tit.replace(/^(Gli|Le) (.)/, (_, _a: string, l: string) => l.toUpperCase())}>
      {voci.map((v) => <Riga key={v.k} ico={G.ico} t={v.tit} s={[quandoVoce(v), v.percorsoNome.trim() && `percorso nuovo «${v.percorsoNome.trim()}»`, v.note].filter(Boolean).join(' · ')} {...pronta(!voceIncompleta(v) && v.entroK !== 'nonso')} apri={() => setSotto({ k: 'gruppo', g: x })} />)}
      {agg(voci.length ? G.uno : 'scrivi quali', () => setSotto({ k: 'gruppo', g: x }))}</Sezione>;
  }

  /* ---- riepilogo: la linea come diventa */
  const figli: Fermata[] = [
    ...(ha('medicine') && b.medicine.length ? [{ k: 'f-med', ico: '💊', t: elenco(b.medicine.map((m) => m.corpo.nome)), s: b.medicine.length > 1 ? `${b.medicine.length} medicine nuove` : b.medicine[0]!.frase }] : []),
    ...(ha('cambi') && b.cambi.length ? [{ k: 'f-cam', ico: '🔁', t: elenco(b.cambi.map((m) => m.nome)), s: b.cambi.length > 1 ? 'cambiano' : `cambia: ${b.cambi[0]!.frase}` }] : []),
    ...(ha('smesse') && b.smesse.length ? [{ k: 'f-sme', ico: '⏸', t: elenco(b.smesse.map((m) => d.farmaci.find((f) => f.id === m.farmaco_id)?.nome ?? '')), s: 'da smettere' }] : []),
    ...b.voci.filter((v) => ha(GRUPPI[v.gruppo].dec)).map((v) => ({ k: v.k, ico: GRUPPI[v.gruppo].ico, t: v.tit, s: [quandoVoce(v), v.percorsoNome.trim() && `nuovo percorso «${v.percorsoNome.trim()}»`].filter(Boolean).join(' · ') })),
    ...(ha('controllo') ? [{ k: 'f-con', ico: '🔁', t: c.tit || nomeControllo(titolo), s: controlloT }] : []), ...(b.referto === 'dopo' ? [{ k: 'f-ref', ico: '📄', t: 'Ritirare il referto', s: 'resta un promemoria' }] : []),
  ].map((f) => ({ ...f, liv: 1 as const, stato: 'nasce' as const }));
  const quante = quanteNascono(corpoVisita(chiave.current, b, ctx, g, { aree: [], areaDiagnosi: 'generale', nomeIo, domande, riprende: null, condizioniRisolte: new Set(), controlloGia: null }, new Set(passi), file.length));
  const manca = (['chi', 'detto', 'deciso'] as const).filter((p) => !risposto(p, b, oggi, file.length));
  return schermo('🗺️', 'Ricontrolla e salva', titolo, <>
    <Frase t={[frase, b.conChi === 'me' ? 'con te' : ''].filter(Boolean).join(', ')} />
    <Linea eti={`${parteT.replace(/^./, (l) => l.toUpperCase())} · come diventa`} fermate={linea(figli)} />
    {agganci}
    <Sezione eti="Quello che hai scritto">
      <Riga ico="💬" sopra="Cosa ha detto" t={b.testo.trim().slice(0, 120) || (risposto('detto', b, oggi, file.length) ? [file.length && `${file.length} ${file.length === 1 ? 'documento' : 'documenti'}`, b.guardati.length && `ha guardato ${b.guardati.length} ${b.guardati.length === 1 ? 'cosa' : 'cose'}`].filter(Boolean).join(' · ') || 'risposte alle domande' : 'non scritto')} az="cambia" apri={() => vai('detto')} />
      <Riga ico="📋" sopra="Cosa ha deciso" t={ha('niente') ? 'Niente' : quante ? `${quante} ${quante === 1 ? 'cosa' : 'cose'}` : b.deciso.length ? 'da completare' : 'non scritto'} az="cambia" apri={() => vai(b.deciso.length && !ha('niente') ? 'cose' : 'deciso')} /></Sezione>
    {manca.length > 0 && <p className="pv-nota">Resta «da completare»: {elenco(manca.map((p) => NOMI_PASSI[p].toLowerCase()))}. Lo ritrovi aprendo la visita.</p>}
    {quante > 0 && <p className="pv-nota">Si salva la visita e {quante === 1 ? 'la cosa che ne nasce' : `le ${quante} cose che ne nascono`}, tutto insieme.</p>}</>);
}

/* ---------------------------------------------------------------- pezzi con un po' di memoria loro */
/** Scrivi o scegli, anche più volte: il campo si svuota e resta pronto. */
function Aggiungi({ d, g, ph, gia, presi, aggiungi }: { d: Parameters<typeof giaVisto>[0]; g: Gruppo; ph: string; gia: Prestazione[]; presi: string[]; aggiungi: (tit: string, tipo?: Voce['tipo']) => void }) {
  const [q, setQ] = useState('');
  const tipi: Prestazione['tipo'][] = g === 'esami' ? ['esame', 'imaging'] : g === 'visite' ? ['visita'] : [];
  const sugg = tipi.length ? cerca(q, gia, tipi, q ? 6 : 4).filter((p) => !presi.includes(p.nome)) : [];
  const metti = (t: string, tipo?: Voce['tipo']) => { if (!t.trim()) return; aggiungi(t.trim(), tipo); setQ(''); };
  const uguale = sugg.some((p) => p.nome.toLowerCase() === q.trim().toLowerCase());
  return <div className="pv-sez" style={{ gap: 8 }}>
    <input className="pv-cerca" value={q} placeholder={ph} aria-label={ph} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); metti(q, sugg.find((p) => p.nome.toLowerCase() === q.trim().toLowerCase())?.tipo ?? (g === 'esami' ? tipoEsame(q) : undefined)); } }} />
    {(sugg.length > 0 || q.trim()) && <Lista nome="Scegli" val="" scegli={(k) => (k === '=' ? metti(q, g === 'esami' ? tipoEsame(q) : undefined) : metti(k, sugg.find((p) => p.nome === k)?.tipo))} opz={[...sugg.map((p) => ({ k: p.nome, t: p.nome, s: giaVisto(d, p.nome), ico: p.tipo === 'visita' ? '🩺' : p.tipo === 'imaging' ? '📡' : '🧪' })),
      ...(q.trim() && !uguale ? [{ k: '=', t: `Aggiungi «${q.trim()}»`, s: tipi.length ? 'così come l’hai scritto' : undefined, ico: '✎' }] : [])]} />}</div>;
}
/** Testi uno sotto l'altro: scritto uno, si aggiunge il prossimo. */
export function Righe({ eti, val, metti, ph }: { eti: string; val: string[]; metti: (v: string[]) => void; ph: string }) {
  const v = [...val, ''];
  return <div className="pv-sez" style={{ gap: 8 }}><p className="pv-eti" style={{ marginBottom: 0 }}>{eti}</p>{v.map((t, i) => <input key={i} className="pv-cerca" value={t} placeholder={i ? 'un’altra' : ph} aria-label={`${eti} ${i + 1}`} onChange={(e) => metti(v.map((x, j) => (j === i ? e.target.value : x)).filter((x, j) => x || j < v.length - 1 && j !== i))} />)}</div>;
}
/** Un documento della visita, tutto modificabile prima di salvare (canvas RL2): anteprima, file, tipo, titolo, data, chi, note. */
function FoglioDoc({ x, cambia, togli, chiudi }: { x: FileDi; cambia: (y: FileDi) => void; togli: () => void; chiudi: () => void }) {
  const sost = useRef<HTMLInputElement>(null);
  const url = useMemo(() => URL.createObjectURL(x.f), [x.f]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const dati = x.dati ?? { etichetta: '', data_doc: '', emesso_da: '', note: '' };
  const met = (y: Partial<typeof dati>) => cambia({ ...x, dati: { ...dati, ...y } });
  return <div className="pv-sez pv-doc" style={{ gap: 10 }}>
    <input ref={sost} type="file" hidden accept=".pdf,.doc,.docx,image/*" aria-label="Il file nuovo" onChange={(e) => { const f = e.target.files?.[0]; if (f) cambia({ ...x, f }); e.target.value = ''; }} />
    <div className="pv-doc-anteprima">{x.f.type.startsWith('image/') ? <img src={url} alt={`Anteprima di ${x.f.name}`} /> : <span>📄 {x.f.name}</span>}
      <p><a href={url} target="_blank" rel="noreferrer">👁 Apri a tutto schermo</a><button type="button" onClick={() => sost.current?.click()}>⇄ Sostituisci il file</button></p></div>
    <Lista nome="Che documento è" gruppi={{ 'Cos’è': { col: 'var(--visita)', ico: '📄' } }} chiude val={x.tipo} scegli={(k) => cambia({ ...x, tipo: k as TipoDocumento })} opz={DOC_OPZ.map(([k, t, ico]) => ({ k, t, ico, gruppo: 'Cos’è' }))} />
    <Testo eti="Titolo" val={dati.etichetta} metti={(v) => met({ etichetta: v })} ph="per esempio: Visita neurologica" />
    <Testo eti="Del" tipo="date" val={dati.data_doc} metti={(v) => met({ data_doc: v })} />
    <Testo eti="Chi l’ha firmato o emesso" val={dati.emesso_da} metti={(v) => met({ emesso_da: v })} ph="il medico o la struttura" />
    <Testo lungo eti="Note · se vuoi" val={dati.note} metti={(v) => met({ note: v })} />
    <button type="button" className="pv-avanti" onClick={chiudi}>Fatto, torna ai documenti</button>
    <div className="pv-sotto"><button type="button" onClick={togli}>Togli questo documento</button><span>il percorso resta dov’era</span></div>
  </div>;
}

/** I documenti della visita, ognuno con il suo tipo (PV16). Si caricano dopo aver salvato. */
function Documenti({ file, setFile, referto, metti }: { file: FileDi[]; setFile: (f: FileDi[]) => void; referto: Bozza['referto']; metti: (r: Bozza['referto']) => void }) {
  const scegli = useRef<HTMLInputElement>(null);
  const [cambio, setCambio] = useState('');
  return <div className="pv-sez" style={{ gap: 10 }}>
    <input ref={scegli} type="file" multiple hidden accept=".pdf,.doc,.docx,image/*" aria-label="Scegli i documenti" onChange={(e) => { const nuovi = [...(e.target.files ?? [])].map((f, i) => ({ k: nuovoK(), f, tipo: (file.length + i === 0 ? 'referto' : 'altro') as TipoDocumento })); if (nuovi.length) { setFile([...file, ...nuovi]); metti(''); } e.target.value = ''; }} />
    {/* 18/12/2026 (canvas RL2): «cambia» apre il documento intero, qui dentro: il percorso resta dov'è */}
    {file.filter((x) => x.k === cambio).map((x) => <FoglioDoc key={x.k} x={x} cambia={(y) => setFile(file.map((z) => (z === x ? y : z)))} togli={() => { setFile(file.filter((z) => z !== x)); setCambio(''); }} chiudi={() => setCambio('')} />)}
    {!cambio && <Sezione eti="I documenti di questa visita">
      {file.map((x) => <Riga key={x.k} ico={DOC_OPZ.find((o) => o[0] === x.tipo)?.[2] ?? '📄'} t={x.dati?.etichetta || (DOC_OPZ.find((o) => o[0] === x.tipo)?.[1] ?? 'Documento')} s={[DOC_OPZ.find((o) => o[0] === x.tipo)?.[1], x.dati?.data_doc && corto(x.dati.data_doc), x.f.name].filter(Boolean).join(' · ')} az="cambia" apri={() => setCambio(x.k)} />)}
      <button type="button" className="pv-r piana pv-agg" onClick={() => scegli.current?.click()}><span className="pv-ico nuda" aria-hidden="true">＋</span><span className="pv-t"><b>{file.length ? 'Un altro documento' : 'Foto o file'}</b>{!file.length && <small>il referto, la ricetta, una lettera</small>}</span></button></Sezione>}
    {!file.length && <Lista nome="Il referto" val={referto} scegli={(k) => metti(referto === k ? '' : k as 'dopo')} opz={[{ k: 'dopo', t: 'Il referto me lo danno dopo', s: 'resta un promemoria', ico: '⏳' }, { k: 'niente', t: 'Non c’è un referto', ico: '➖' }]} />}</div>;
}
