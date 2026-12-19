/*
 * Chi segue la scheda (19/12/2026, doc 34): le voci di «Chi segui?», cosa mettono prima nel ＋, e le proposte che
 * nascono da quello che si scrive. Solo il TIPO di cose inserite e le date scritte da chi segue: mai valori, referti o
 * diagnosi, nessun giudizio (regola 5). Non si nasconde niente: si cambia solo l'ordine.
 */
import type { Evento, Farmaco, Fenotipo, Impegno, Segue } from '@quadro/shared';
import type { Opz } from './cose';

export const VOCI_SEGUE: Record<Fenotipo, { t: string; s: string; ico: string; col: string }> = {
  anziano: { t: 'Una persona anziana', s: 'visite, medicine, chi la aiuta', ico: '👵', col: 'var(--visita)' },
  oncologico: { t: 'In cura per un tumore', s: 'terapie, day hospital, controlli dopo', ico: '🎗️', col: 'var(--diagnosi)' },
  bambino: { t: 'Un bambino o una bambina', s: 'vaccini, visite, certificati per la scuola', ico: '🧒', col: 'var(--esame)' },
  disabilita: { t: 'Disabilità o bisogni complessi', s: 'ausili, terapie, certificati', ico: '♿', col: 'var(--imaging)' },
  cronico: { t: 'Una malattia che dura nel tempo', s: 'controlli periodici, medicine ogni giorno', ico: '🔁', col: 'var(--terapia)' },
  cicli: { t: 'Terapie a cicli', s: 'a che giorno del ciclo siete, in cima a Oggi', ico: '🔄', col: 'var(--diagnosi)' },
};

/** Le voci del ＋ (cose.ts) che vengono prima per ogni voce di «Chi segui». */
const PRIMA: Record<Fenotipo, string[]> = {
  anziano: ['visita', 'sentito', 'promemoria', 'fisioterapia'],
  oncologico: ['ricovero', 'esame', 'imaging', 'visita'],
  bambino: ['vaccino', 'visita', 'certificato'],
  disabilita: ['certificato', 'fisioterapia', 'promemoria'],
  cronico: ['esame', 'visita', 'promemoria'],
  cicli: ['ricovero', 'esame'],
};
export const GRUPPO_PRIMA = 'Prima, per chi segui';

/** Le stesse voci, con al massimo 4 portate in cima nel loro gruppo. Senza voci attive, l'elenco resta com'è. */
export function ordinaPerSegue(opz: Opz[], s: Segue | undefined): Opz[] {
  if (!s?.voci.length) return opz;
  const chiavi: string[] = [];
  for (const v of s.voci) for (const k of PRIMA[v.fenotipo]) if (!chiavi.includes(k) && opz.some((o) => o.k === k)) chiavi.push(k);
  const su = chiavi.slice(0, 4);
  if (!su.length) return opz;
  return [...su.map((k) => ({ ...opz.find((o) => o.k === k)!, gruppo: GRUPPO_PRIMA })), ...opz.filter((o) => !su.includes(o.k))];
}

const giorni = (da: string, a: string) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${da}T12:00:00Z`)) / 86_400_000);
const piu = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');

export type Ciclo = {
  /** a cosa si riferisce: una medicina a cicli o una serie di sedute con lo stesso nome */
  chiave: string; nome: string;
  /** il ciclo di adesso (1 = il primo) e il giorno dentro il ciclo (1 = il giorno in cui comincia) */
  ciclo: number; giorno: number;
  /** quanto dura un ciclo e quanti giorni si prende, quando sono scritti (medicina a cicli) o regolari (sedute) */
  durata: number | null; si: number | null;
  /** il prossimo ciclo, se si sa */
  prossima: string | null;
};

/** A che punto è la terapia a cicli di adesso: un conto sulle date scritte, nient'altro. */
export function cicloDiOggi(d: { farmaci: Farmaco[]; eventi: Evento[]; agenda: Impegno[] }, oggi: string): Ciclo | null {
  const trovati: (Ciclo & { inizio: string })[] = [];
  /* 1 · medicine «a cicli» (giorni sì e giorni no da «dal»), in corso */
  for (const f of d.farmaci) {
    if (f.sospeso || (f.fine && f.fine < oggi)) continue;
    const fase = [...f.fasi].reverse().find((x) => x.dal <= oggi && x.come);
    const come = fase?.come?.modo === 'ciclo' ? { si: fase.come.ciclo_si, no: fase.come.ciclo_no, dal: fase.dal } : f.modo === 'ciclo' ? { si: f.ciclo_si, no: f.ciclo_no, dal: f.dal } : null;
    if (!come?.si || !come.no || !come.dal || come.dal > oggi) continue;
    const L = come.si + come.no, passati = giorni(come.dal, oggi), n = Math.floor(passati / L);
    trovati.push({ chiave: `f:${f.id}`, nome: f.nome, ciclo: n + 1, giorno: (passati % L) + 1, durata: L, si: come.si, prossima: piu(come.dal, (n + 1) * L), inizio: piu(come.dal, n * L) });
  }
  /* 2 · sedute con lo stesso nome (terapie, day hospital) già fatte: ogni seduta apre un ciclo */
  const serie = new Map<string, Evento[]>();
  for (const e of d.eventi) {
    if (!(e.tipo === 'terapia' || e.genere === 'ricovero') || !e.data || e.data > oggi || !e.tit.trim()) continue;
    const k = norm(e.tit);
    serie.set(k, [...(serie.get(k) ?? []), e]);
  }
  for (const [k, es] of serie) {
    if (es.length < 2) continue;
    const date = [...new Set(es.map((e) => e.data))].sort();
    if (date.length < 2) continue;
    const ultima = date.at(-1)!, n = date.length;
    const a = date.length >= 3 ? giorni(date.at(-3)!, date.at(-2)!) : null, b = giorni(date.at(-2)!, ultima);
    const durata = a !== null && a === b ? b : null;
    const dopo = d.agenda.filter((x) => !x.fatto && norm(x.tit) === k && (x.data ?? x.entro ?? '') >= oggi).map((x) => (x.data ?? x.entro)!).sort()[0] ?? null;
    trovati.push({ chiave: `s:${k}`.slice(0, 50), nome: es.find((e) => e.data === ultima)!.tit.trim(), ciclo: n, giorno: giorni(ultima, oggi) + 1, durata, si: null, prossima: dopo, inizio: ultima });
  }
  /* il ciclo cominciato più di recente */
  trovati.sort((x, y) => y.inizio.localeCompare(x.inizio));
  const c = trovati[0];
  if (!c) return null;
  const { inizio: _, ...resto } = c;
  return resto;
}

export type Proposta = { fenotipo: Fenotipo; chiave: string; titolo: string; perche: string; aggiunge: string[] };

/** Una proposta alla volta, solo se le proposte sono accese e non ha già una risposta che la ferma. */
export function propostaDiOggi(d: { farmaci: Farmaco[]; eventi: Evento[]; agenda: Impegno[]; segue: Segue }, oggi: string): Proposta | null {
  const s = d.segue;
  if (!s.chiesto || !s.proposte || s.voci.some((v) => v.fenotipo === 'cicli')) return null;
  const c = cicloDiOggi(d, oggi);
  if (!c || c.ciclo < 3) return null;
  const chiave = `${c.chiave}:${c.ciclo}`.slice(0, 60);
  const r = s.risposte.find((x) => x.fenotipo === 'cicli');
  if (r && (r.risposta !== 'non_ora' || r.chiave === chiave)) return null;
  return {
    fenotipo: 'cicli', chiave, titolo: 'le cose utili per le terapie a cicli',
    perche: `Hai registrato ${c.ciclo} cicli di ${c.nome}.`,
    aggiunge: ['in cima a Oggi, a che giorno del ciclo siete', 'nel ＋, «Ricovero o day hospital» e «Analisi» fra i primi'],
  };
}
