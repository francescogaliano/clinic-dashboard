/*
 * La cartellina (16/12/2026): cosa portare a una visita o a un esame, preso dall'archivio. Logica pura, senza React:
 * si prova in apps/api/test/cartellina-proposte.test.ts. L'app propone e dice perché; sceglie sempre chi scrive.
 * Regola 5: si mettono in fila cose già registrate, senza dire quali contano di più.
 */
import type { Analita, Documento, Evento, Impegno, Misura, Presidio, VoceCartellina } from '@quadro/shared';
import { eReferto, corto, cortoEv, delEv, TIPI_EVENTO } from './comuni';
import { servePer } from './rami';

export type DatiCartellina = { eventi: Evento[]; agenda: Impegno[]; documenti: Documento[]; misure: Misura[]; analiti: Analita[]; presidi: Presidio[]; farmaci: { sospeso: unknown }[]; medici: { id: string; nome: string }[] };
/** L'impegno per cui ci si prepara: basta questo, così serve anche mentre lo si sta ancora scrivendo. */
export type PerCosa = Pick<Impegno, 'tipo' | 'tit' | 'origine_id' | 'medico_id' | 'canale'> & { id: string | null; /** pubblico ad accesso diretto: l'impegnativa non si propone */ senzaRicetta?: boolean; passaggi?: Impegno['passaggi'] };
export type Voce = Omit<VoceCartellina, 'preso'>;
export type Dettaglio = { ico: string; t: string; s: string; /** il file da aprire, se c'è */ doc: Documento | null; /** non c'è niente da mostrare sul telefono: serve l'originale */ originale: boolean };
export type Gruppo = { k: string; eti: string; voci: Voce[] };

export const chiave = (v: Voce) => `${v.genere}:${v.rif ?? ''}`;
const passo = (e: Evento): Voce => ({ genere: 'passo', rif: e.id });
export const ICONA_DOC_PORTARE: Record<string, string> = { impegnativa: '📋', ricetta: '📋', esenzione: '🎫', piano_terapeutico: '💊', invalidita: '📑', documento_identita: '🪪', referto: '📄', lettera_dimissione: '🏥' };
const NOMI_DOC: Record<string, string> = { impegnativa: 'Impegnativa', ricetta: 'Ricetta', esenzione: 'Esenzione', piano_terapeutico: 'Piano terapeutico', invalidita: 'Verbale di invalidità', documento_identita: 'Documento o tessera', referto: 'Referto', lettera_dimissione: 'Lettera di dimissione' };

/** Che cos'è una voce, e se c'è qualcosa da aprire. Null se la cosa non c'è più. */
export function dettaglio(v: Voce, d: DatiCartellina): Dettaglio | null {
  if (v.genere === 'medicine') { const n = d.farmaci.filter((f) => !f.sospeso).length; return { ico: '💊', t: 'L’elenco delle medicine', s: n ? `${n === 1 ? 'una medicina' : `${n} medicine`}, com’è quel giorno` : 'adesso non ne prende', doc: null, originale: false }; }
  if (v.genere === 'riepilogo') return { ico: '🩺', t: 'Il riepilogo per il medico', s: 'diagnosi, cure e ultimi 30 giorni', doc: null, originale: false };
  if (v.genere === 'documento') {
    const x = d.documenti.find((y) => y.id === v.rif);
    return x ? { ico: ICONA_DOC_PORTARE[x.tipo_doc] ?? '📄', t: x.etichetta || NOMI_DOC[x.tipo_doc] || x.nome_file || 'Documento', s: [x.etichetta ? NOMI_DOC[x.tipo_doc] : '', x.valido_fino ? `vale fino al ${corto(x.valido_fino)}` : x.data_doc ? `del ${corto(x.data_doc)}` : ''].filter(Boolean).join(' · '), doc: x.disponibile ? x : null, originale: !x.disponibile } : null;
  }
  if (v.genere === 'parametro') {
    const a = d.analiti.find((y) => y.id === v.rif); if (!a) return null;
    const m = d.misure.filter((y) => y.analita_id === a.id).sort((x, y) => x.data.localeCompare(y.data));
    return { ico: '📈', t: a.comune || a.nome, s: m.length ? `${m.length === 1 ? 'un valore' : `${m.length} valori`}, l’ultimo del ${corto(m.at(-1)!.data)}` : 'nessun valore ancora', doc: null, originale: false };
  }
  const e = d.eventi.find((y) => y.id === v.rif); if (!e) return null;
  const docs = d.documenti.filter((x) => x.evento_id === e.id && (!CON_ESITO.has(e.tipo) || eReferto(x))), conFile = docs.filter((x) => x.disponibile);
  const val = d.misure.filter((m) => m.evento_id === e.id).length;
  const dentro = [conFile.length === 1 ? 'referto qui' : conFile.length ? `${conFile.length} documenti qui` : '', val ? (val === 1 ? 'un valore' : `${val} valori`) : '', !conFile.length && !val && e.testo.trim() ? 'solo quello che hai scritto' : ''].filter(Boolean).join(', ');
  return { ico: TIPI_EVENTO[e.tipo]?.icona ?? '📄', t: e.tit || TIPI_EVENTO[e.tipo]?.eti || 'Passo', s: [cortoEv(e), dentro || 'porta l’originale'].join(' · '), doc: conFile[0] ?? null, originale: !conFile.length };
}

const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const CON_ESITO = new Set(['esame', 'imaging']);
const medicoOVisita = (t: string) => t === 'visita' || t === 'sentire';

/** L'ultima volta da questo medico; senza medico, la visita da cui nasce. */
export function ultimaVolta(x: PerCosa, d: DatiCartellina, oggi: string): Evento | null {
  const visite = d.eventi.filter((e) => e.tipo === 'visita' && e.data <= oggi).sort((a, b) => b.data.localeCompare(a.data));
  if (x.medico_id) { const v = visite.find((e) => e.medico_id === x.medico_id); if (v) return v; }
  for (let id = x.origine_id, n = 0; id && n < 50; n++) { const e = d.eventi.find((y) => y.id === id); if (!e) break; if (e.tipo === 'visita') return !x.medico_id || !e.medico_id || e.medico_id === x.medico_id ? e : null; id = e.origine_id; }
  return null;
}

const MAX = 6;
/** Cosa conviene tenere d'occhio, a gruppi, ognuno con il suo perché. Niente è già scelto. */
export function proposte(x: PerCosa, d: DatiCartellina, oggi: string, stesso: Set<string> = new Set()): Gruppo[] {
  const visti = new Set<string>(), out: Gruppo[] = [];
  const metti = (k: string, eti: string, voci: Voce[], max = MAX) => {
    const v = voci.filter((y) => !visti.has(chiave(y)) && dettaglio(y, d)).slice(0, max);
    v.forEach((y) => visti.add(chiave(y)));
    if (v.length) out.push({ k, eti, voci: v });
  };
  const dietro = [...d.eventi].filter((e) => e.data <= oggi && e.tipo !== 'nota' && e.tipo !== 'terapia').sort((a, b) => b.data.localeCompare(a.data));
  const origine = x.origine_id ? d.eventi.find((e) => e.id === x.origine_id) ?? null : null;
  const ultima = medicoOVisita(x.tipo) ? ultimaVolta(x, d, oggi) : null;

  if (medicoOVisita(x.tipo)) {
    if (ultima) metti('chiesti', `Nati dall’ultima visita, ${delEv(ultima)}`, dietro.filter((e) => e.id !== ultima.id && (e.origine_id === ultima.id || e.anche_da.includes(ultima.id))).map(passo));
    if (origine && origine.id !== ultima?.id) metti('manda', 'Da dove nasce questa visita', [passo(origine)]);
    const dal = ultima?.data ?? `${Number(oggi.slice(0, 4)) - 1}${oggi.slice(4)}`;
    const dopo = dietro.filter((e) => e.data > dal && e.id !== ultima?.id);
    metti('percorso', 'Dello stesso percorso', dopo.filter((e) => stesso.has(e.id)).map(passo));
    metti('altri', ultima ? 'Dopo l’ultima volta: forse non li sa' : 'Dell’ultimo anno', dopo.filter((e) => !x.medico_id || e.medico_id !== x.medico_id).map(passo));
  } else {
    if (CON_ESITO.has(x.tipo) && norm(x.tit)) {
      const t = norm(x.tit), prima = t.split(' ')[0]!;
const prove = dietro.filter((e) => e.tipo === x.tipo);
      metti('uguali', 'Lo stesso esame, fatto prima', prove.filter((e) => norm(e.tit) === t).map(passo), 3);
      if (x.tipo === 'imaging' && prima.length > 3) metti('simili', 'Dello stesso tipo, fatti prima', prove.filter((e) => norm(e.tit).split(' ')[0] === prima).map(passo), 3);
    }
    if (origine) metti('manda', 'Chi l’ha chiesto', [passo(origine)]);
  }

  const vale = (y: Documento) => !y.valido_fino || y.valido_fino >= oggi;
  const ordineDoc = ['impegnativa', 'ricetta', 'esenzione', 'piano_terapeutico', 'invalidita', 'documento_identita'];
  metti('documenti', 'Documenti', d.documenti.filter((y) => vale(y) && ordineDoc.includes(y.tipo_doc) && (!['impegnativa', 'ricetta'].includes(y.tipo_doc) || (x.id !== null && y.scadenza_id === x.id)))
    .sort((a, b) => ordineDoc.indexOf(a.tipo_doc) - ordineDoc.indexOf(b.tipo_doc)).map((y) => ({ genere: 'documento' as const, rif: y.id })));

  if (medicoOVisita(x.tipo)) {
    const sei = new Date(`${oggi}T12:00:00Z`); sei.setUTCDate(sei.getUTCDate() - 180); const da = sei.toISOString().slice(0, 10);
    const casa = new Map<string, number>();
    /* «Un valore» salva la misura con la sua nota («Misura: …»): è fatta a casa anche quella */
    const note = new Set(d.eventi.filter((e) => e.tipo === 'nota').map((e) => e.id));
    for (const m of d.misure) if ((!m.evento_id || note.has(m.evento_id)) && m.data >= da && m.data <= oggi) casa.set(m.analita_id, (casa.get(m.analita_id) ?? 0) + 1);
    metti('valori', 'Come vanno i valori', d.analiti.filter((a) => a.seguito || (casa.get(a.id) ?? 0) >= 2).map((a) => ({ genere: 'parametro' as const, rif: a.id })));
  }
  if (x.tipo !== 'altro' && x.tipo !== 'certificato') metti('sempre', 'Preparati dall’app', [{ genere: 'medicine', rif: null }, ...(medicoOVisita(x.tipo) ? [{ genere: 'riepilogo' as const, rif: null }] : [])]);
  return out;
}

/** Cose chieste e non ancora fatte: non si portano, ma chi si prepara deve saperlo. */
export const ancoraDaFare = (x: PerCosa, d: DatiCartellina, oggi: string): Impegno[] => {
  const u = medicoOVisita(x.tipo) ? ultimaVolta(x, d, oggi) : null;
  return d.agenda.filter((s) => !s.fatto && !s.non_si_fa && s.id !== x.id && ((x.id !== null && servePer(s).includes(x.id)) || (u !== null && s.origine_id === u.id && CON_ESITO.has(s.tipo))));
};

/** Gli oggetti, per tipo di impegno: dal più comune al più raro. Si aggiungono gli apparecchi della persona e ciò che si è già scritto altre volte. */
export function oggetti(x: PerCosa, d: DatiCartellina): { t: string; ico: string }[] {
  const base: [string, string][] = x.tipo === 'sentire' ? []
    : x.tipo === 'altro' || x.tipo === 'certificato' || x.tipo === 'terapia' ? [['Tessera sanitaria', '💳'], ['Documento d’identità', '🪪'], ['Delega firmata', '✍️'], ['Ricevuta o prenotazione', '🧾'], ['La scatola della medicina', '💊']]
    : [['Tessera sanitaria', '💳'], ...(x.canale === 'privato' || x.senzaRicetta || x.passaggi?.some((p) => p.chiave === 'impegnativa' && p.stato === 'saltato') ? [] : [['Impegnativa', '📋'] as [string, string]]), ['Documento d’identità', '🪪'], ['CD con le immagini', '💿'], ['Ticket pagato', '🧾']];
  const gia = d.agenda.filter((s) => s.tipo === x.tipo && s.id !== x.id && ((x.medico_id !== null && s.medico_id === x.medico_id) || norm(s.tit) === norm(x.tit))).flatMap((s) => righeOggetti(s.porta)).map((r) => r.t).filter((t) => t.length <= 40);
  const visti = new Set<string>();
  return [...base, ...(x.tipo === 'sentire' ? [] : d.presidi.map((p) => [p.nome, '🦻'] as [string, string])), ...gia.map((t) => [t, '🎒'] as [string, string])]
    .filter(([t]) => { const k = norm(t).replace(/ /g, ''); if (!k || visti.has(k)) return false; visti.add(k); return true; }).slice(0, 10).map(([t, ico]) => ({ t, ico }));
}

/**
 * Una riga scritta a mano («Referto del prelievo», «Lista delle medicine») che nell'archivio c'è già: la si propone, non la si
 * collega da sola. Si guarda una parola lunga in comune con il titolo, e fra più passi il più recente.
 */
export function forse(t: string, d: DatiCartellina, oggi: string): Voce | null {
  const n = norm(t);
  if (/\b(lista|elenco)\b/.test(n) && /\b(medicin|farmac|cure|terapi)/.test(n)) return { genere: 'medicine', rif: null };
  if (/\briepilogo\b/.test(n)) return { genere: 'riepilogo', rif: null };
  const radici = (x: string) => new Set(norm(x).split(' ').filter((p) => p.length >= 6 && !VUOTE.has(p)).map((p) => p.slice(0, 7)));
  const mie = radici(t); if (!mie.size) return null;
  const e = d.eventi.filter((y) => y.data <= oggi && (y.tipo === 'esame' || y.tipo === 'imaging' || y.tipo === 'visita') && [...radici(y.tit)].some((r) => mie.has(r))).sort((a, b) => b.data.localeCompare(a.data))[0];
  return e ? passo(e) : null;
}
const VUOTE = new Set(['referto', 'referti', 'tessera', 'sanitaria', 'documento', 'documenti', 'impegnativa', 'ricetta', 'visita', 'controllo', 'precedenti', 'precedente', 'ultimo', 'ultima', 'risultati']);

/** `porta`: una cosa per riga, «✓ » davanti = già presa. */
export const righeOggetti = (porta: string): { t: string; preso: boolean }[] =>
  porta.split(/\n|;|,(?![^(]*\))/).map((r) => r.trim()).filter(Boolean).map((r) => (r.startsWith('✓ ') ? { t: r.slice(2), preso: true } : { t: r, preso: false }));
export const scriviOggetti = (r: { t: string; preso: boolean }[]) => r.map((y) => (y.preso ? `✓ ${y.t}` : y.t)).join('\n');

/** In una riga, per agenda, calendario del telefono e foglio da stampare. */
export const inBreve = (s: Pick<Impegno, 'cartellina' | 'porta'>, d: DatiCartellina): string =>
  [...s.cartellina.map((v) => dettaglio(v, d)?.t).filter((t): t is string => Boolean(t)), ...righeOggetti(s.porta).map((r) => r.t)].join(', ');
