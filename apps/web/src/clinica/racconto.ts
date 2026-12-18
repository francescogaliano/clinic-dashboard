/*
 * Raccontare una visita (16/12/2026, canvas PV0–PV17): la logica, senza React, così si prova da sola
 * (apps/api/test/racconto.test.ts). Tre cose:
 *  - la bozza: tutto ciò che il percorso chiede. Ogni campo finisce in `corpoVisita`: una domanda senza un posto dove
 *    salvarla è l'errore che questo percorso nasce per correggere;
 *  - le proposte (percorso, da dove nasce, cosa chiude), sempre con il perché e sempre da cambiare con un tocco;
 *  - cosa resta per dopo: solo ciò che chi scrive ha saltato o lasciato con «Basta così».
 * Regola 5: si ricopia quello che ha detto il medico; nessuna proposta nasce dal contenuto clinico.
 */
import type { Evento, Farmaco, Impegno, NuovaVisita } from '@quadro/shared';
import { giorniPriorita, type Priorita } from '@quadro/shared';
import { servePer } from './rami';

export type Genere = '' | 'visita' | 'sentito' | 'pronto_soccorso' | 'ricovero' | 'intervento' | 'fisioterapia' | 'vaccino' | 'certificato' | 'altro';
export const NOME_GENERE: Record<Exclude<Genere, ''>, string> = {
  visita: 'Visita', sentito: 'Sentito il medico', pronto_soccorso: 'Pronto soccorso', ricovero: 'Ricovero', intervento: 'Intervento', fisioterapia: 'Fisioterapia',
  vaccino: 'Vaccino', certificato: 'Certificato', altro: '',
};
/** «fatto»: scrivendo una visita di tempo fa, è già stato fatto dopo di lei */
export type EntroK = '' | '1' | '3' | '6' | '12' | 'data' | 'fissata' | 'ricetta' | 'controllo' | 'nonso' | 'fatto';
export type Gruppo = 'esami' | 'visite' | 'interventi' | 'terapie' | 'certificati' | 'altro';
/** Una cosa da fare decisa in visita. */
export type Voce = { k: string; gruppo: Gruppo; tit: string; tipo: 'esame' | 'imaging' | 'visita' | 'terapia' | 'certificato' | 'altro'; genere: '' | 'intervento' | 'ricovero';
  entroK: EntroK; data: string; ora: string; priorita: '' | Priorita; percorsoNome: string; note: string; decisoDa: string;
  /** 18/12/2026 (canvas RL4): cosa si misura, come prepararsi e la frase del documento, se c'è */
  parametri?: string[]; prep?: string; citazione?: string };
/** Le note che vanno all'impegno: le proprie, poi cosa si misura e come prepararsi */
export const notaDi = (v: Voce) => [v.note.trim(), v.parametri?.some((p) => p.trim()) ? `Da misurare: ${v.parametri.filter((p) => p.trim()).join(', ')}` : '', v.prep?.trim() ? `Preparazione: ${v.prep.trim()}` : ''].filter(Boolean).join('\n').slice(0, 2000);
export type Controllo = { tit: string; k: '' | '1' | '3' | '6' | '12' | 'fissata' | 'esami' | 'passo' | 'nonso' | 'fatto'; data: string; ora: string; passo: string; appunti: string; sostituisce: '' | 'si' | 'no'; decisoDa: string };
type FarmacoNuovo = NonNullable<NonNullable<NuovaVisita['medicine']>['nuove']>[number]['farmaco'];
type FaseNuova = NonNullable<NonNullable<NuovaVisita['medicine']>['cambi']>[number]['fase'];
/** `letta`: nata dalla lettura con AI (doc 26): prima di completarla si chiede se è una di quelle che prende già */
export type Letta = { testo: string; proposta: string | null; azione: string };
export type MedNuova = { k: string; corpo: FarmacoNuovo; frase: string; incompleta: boolean; bozza: unknown; decisoDa: string; letta?: Letta };
export type MedCambio = { k: string; farmaco_id: string; nome: string; unita?: string; fase: FaseNuova; frase: string; decisoDa: string };
/** `storia`: dalla lettura con AI, scritta nell'anamnesi e non ancora in scheda: si chiede se metterla in scheda */
export type DiagnosiNuova = { k: string; nome: string; area: string; certezza: '' | 'certo' | 'da_confermare' | 'da_escludere'; decisoDa: string; storia?: boolean };
export type Risposta = { stato: 'aperta' | 'risposta' | 'chiusa'; testo: string };
export const DECISIONI = ['medicine', 'cambi', 'smesse', 'esami', 'visite', 'controllo', 'interventi', 'terapie', 'agenda', 'diagnosi', 'certificati', 'altro', 'niente'] as const;
export type Decisione = (typeof DECISIONI)[number];

export type Bozza = {
  genere: Genere; modalita: '' | 'telefono' | 'messaggio' | 'email' | 'video'; tit: string;
  quandoK: '' | 'oggi' | 'ieri' | 'altro' | 'mese'; data: string; mese: string; ora: string; momento: '' | 'mattina' | 'pomeriggio' | 'sera'; piuGiorni: boolean; fine: string;
  /** id della rubrica, o «n:…» per uno nuovo; il primo è quello della visita */
  medici: string[]; mediciNuovi: { k: string; nome: string; specialita: string; tel: string }[]; nonSoChi: boolean;
  dove: string; canale: '' | 'pubblico' | 'privato'; indirizzo: string; telefono: string; codice: string; conChi: '' | 'me' | 'solo' | 'altro'; accompagna: string;
  /** null = quello proposto; «p:<passo da cui parte>», «c:<diagnosi>», «nuovo», «se», «nonso» */
  parte: string | null; percorsoNome: string;
  nasce: string[] | null; nonSoNasce: boolean;
  chiude: string[] | null;
  /** il passo in mezzo: per ogni cosa che veniva dopo, chi l'ha chiesta */
  poi: Record<string, 'questa' | 'prima' | 'nonso'>;
  testo: string; risposte: Record<string, Risposta>; domandeNuove: string[];
  guardati: string[]; referto: '' | 'dopo' | 'niente';
  deciso: Decisione[];
  medicine: MedNuova[]; cambi: MedCambio[]; smesse: { farmaco_id: string; data: string; motivo: string }[];
  voci: Voce[]; stessaRicetta: 'insieme' | 'separate' | 'alcune'; perConto: string[]; controllo: Controllo;
  diagnosi: DiagnosiNuova[]; nominate: string[];
  annulla: { id: string; motivo: 'non_serve' | 'deciso' }[]; sposta: { id: string; k: 'entro' | 'fissata'; data: string; ora: string }[];
  /** i passi saltati da chi scrive */
  saltati: string[];
};
export const bozzaVuota = (): Bozza => ({
  genere: '', modalita: '', tit: '', quandoK: '', data: '', mese: '', ora: '', momento: '', piuGiorni: false, fine: '', medici: [], mediciNuovi: [], nonSoChi: false,
  dove: '', canale: '', indirizzo: '', telefono: '', codice: '', conChi: '', accompagna: '', parte: null, percorsoNome: '', nasce: null, nonSoNasce: false, chiude: null, poi: {},
  testo: '', risposte: {}, domandeNuove: [], guardati: [], referto: '', deciso: [], medicine: [], cambi: [], smesse: [], voci: [], stessaRicetta: 'insieme', perConto: [],
  controllo: { tit: '', k: '', data: '', ora: '', passo: '', appunti: '', sostituisce: '', decisoDa: '' }, diagnosi: [], nominate: [], annulla: [], sposta: [], saltati: [],
});

/* ---------------------------------------------------------------- date */
const iso = (t: Date) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
export const piuGiorni = (n: number, da: string) => { const t = new Date(`${da}T12:00:00`); t.setDate(t.getDate() + n); return iso(t); };
/** Fra tot mesi; il 31 gennaio più un mese è l'ultimo di febbraio, non il 3 marzo. */
export function piuMesi(n: number, da: string) {
  const t = new Date(`${da}T12:00:00`), g = t.getDate();
  t.setDate(1); t.setMonth(t.getMonth() + n);
  t.setDate(Math.min(g, new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate()));
  return iso(t);
}
export const dataDi = (b: Bozza, oggi: string) => b.quandoK === 'oggi' ? oggi : b.quandoK === 'ieri' ? piuGiorni(-1, oggi) : b.quandoK === 'altro' ? b.data : b.quandoK === 'mese' && b.mese ? `${b.mese}-01` : '';
/** Per l'ordine dei passi un mese vale il suo ultimo giorno (o oggi, se non è finito). */
export function dataOrdine(b: Bozza, oggi: string) {
  const d = dataDi(b, oggi);
  if (!d || b.quandoK !== 'mese') return d;
  const u = piuGiorni(-1, piuMesi(1, d));
  return u > oggi ? oggi : u;
}

/* ---------------------------------------------------------------- proposte */
export type PercorsoBreve = { id: string; nome: string; chiuso: boolean; passi: Evento[] };
export type Contesto = { oggi: string; percorsi: PercorsoBreve[]; agenda: Impegno[]; farmaci: Farmaco[]; domande: { id: string; testo: string; stato: string }[]; daEvento?: string | null };
const ORDINE = (a: Evento, b: Evento) => a.data.localeCompare(b.data) || a.ora.localeCompare(b.ora) || a.id.localeCompare(b.id);
const VISITE = new Set(['visita', 'sentire']);

/** Le cose in agenda che questa visita potrebbe chiudere, le più probabili prima, ognuna con il perché. */
export function candidatiAgenda(b: Bozza, x: Contesto): { a: Impegno; perche: string; peso: number }[] {
  const giorno = dataOrdine(b, x.oggi) || x.oggi;
  const medico = b.medici[0], tit = b.tit.trim().toLowerCase();
  const perEvento = new Map(x.percorsi.flatMap((p) => p.passi.map((e) => [e.id, e] as const)));
  return x.agenda.filter((a) => !a.fatto && !a.non_si_fa && (VISITE.has(a.tipo) || (b.genere !== 'visita' && b.genere !== 'sentito' && a.genere !== '' && a.genere === b.genere)))
    /* non si chiude una cosa chiesta dopo questa visita */
    .filter((a) => [a.origine_id, ...a.anche_da].every((o) => !o || (perEvento.get(o)?.data ?? '') <= giorno))
    .map((a) => {
      const stessoMedico = Boolean(medico) && a.medico_id === medico;
      const stessoNome = tit.length > 3 && (a.tit.toLowerCase().includes(tit) || tit.includes(a.tit.toLowerCase()));
      const quelGiorno = Boolean(a.data) && a.data === dataDi(b, x.oggi);
      const perche = [quelGiorno ? 'era per quel giorno' : '', stessoMedico ? 'stesso medico' : '', stessoNome ? 'stesso nome' : ''].filter(Boolean).join(' · ');
      return { a, perche, peso: (quelGiorno ? 4 : 0) + (stessoMedico ? 2 : 0) + (stessoNome ? 2 : 0) };
    })
    .sort((p, q) => q.peso - p.peso || (p.a.data ?? p.a.entro ?? '9').localeCompare(q.a.data ?? q.a.entro ?? '9'));
}

export type Aggancio = { parte: string; perche: string; nasce: string[]; percheNasce: string; chiude: string[]; percheChiude: string };
/**
 * Dove va la visita. Si propone solo da ciò che è registrato: la fermata da cui si è partiti, l'impegno che chiude, lo stesso
 * medico. Se il medico segue più percorsi non se ne sceglie uno (prova caregiver A3). Un appuntamento già fissato per un altro
 * giorno non si chiude mai da solo (A26).
 */
export function aggancio(b: Bozza, x: Contesto): Aggancio {
  const giorno = dataOrdine(b, x.oggi) || x.oggi;
  const di = new Map(x.percorsi.flatMap((p) => p.passi.map((e) => [e.id, p] as const)));
  const cand = candidatiAgenda(b, x);
  const primo = cand.find((c) => c.peso >= 4 || (c.peso >= 2 && !c.a.data));
  const chiude = b.chiude ?? (primo && b.quandoK ? [primo.a.id] : []);
  const percheChiude = b.chiude ? '' : primo ? primo.perche : '';
  const chiuso = chiude.map((id) => x.agenda.find((a) => a.id === id)).find((a) => a?.origine_id);

  let parte = b.parte ?? '', perche = '';
  if (b.parte === null) {
    const daDove = x.daEvento ? di.get(x.daEvento) : undefined;
    const delMedico = b.medici[0] ? x.percorsi.filter((p) => p.passi.some((e) => (e.medico_id === b.medici[0] || e.altri_medici.includes(b.medici[0]!)) && e.data <= giorno)) : [];
    const p = daDove ?? (chiuso ? di.get(chiuso.origine_id!) : undefined) ?? (delMedico.length === 1 ? delMedico[0] : undefined);
    if (p) { parte = `p:${p.id}`; perche = daDove ? 'la fermata toccata' : chiuso ? 'era in agenda' : 'stesso medico'; }
    else if (delMedico.length > 1) perche = `lo stesso medico segue ${delMedico.length} percorsi: scegli tu`;
  }
  const scelto = parte.startsWith('p:') ? x.percorsi.find((p) => p.id === parte.slice(2)) : undefined;
  let nasce = b.nasce ?? [], percheNasce = '';
  if (b.nasce === null && !b.nonSoNasce && scelto) {
    const buoni = scelto.passi.filter((e) => e.data <= giorno).sort(ORDINE);
    const servivano = new Set(x.agenda.filter((a) => a.evento_id && servePer(a).some((k) => chiude.includes(k))).map((a) => a.evento_id!));
    const pronti = buoni.filter((e) => servivano.has(e.id)).map((e) => e.id);
    if (pronti.length) { nasce = pronti; percheNasce = 'servivano per questa visita'; }
    else if (x.daEvento && buoni.some((e) => e.id === x.daEvento)) { nasce = [x.daEvento]; percheNasce = 'la fermata toccata'; }
    else if (buoni.length) { nasce = [buoni.at(-1)!.id]; percheNasce = 'l’ultimo passo prima'; }
  }
  return { parte: parte || 'se', perche, nasce, percheNasce, chiude, percheChiude };
}

/** Ciò che veniva dopo e potrebbe nascere da questa visita: solo cose nate dallo stesso passo, non più vecchie di lei. */
export function passiDopo(b: Bozza, x: Contesto, g: Aggancio): { id: string; tit: string; data: string; tipo: 'evento' | 'impegno'; da: string }[] {
  const giorno = dataDi(b, x.oggi);
  if (!giorno || !g.nasce.length) return [];
  const da = new Set(g.nasce);
  const eventi = x.percorsi.flatMap((p) => p.passi).filter((e) => e.origine_id && da.has(e.origine_id) && !e.percorso_suo && e.data >= dataOrdine(b, x.oggi) && e.id !== x.daEvento && !da.has(e.id))
    .sort(ORDINE).map((e) => ({ id: e.id, tit: e.tit, data: e.data, tipo: 'evento' as const, da: e.origine_id! }));
  /* per le cose in agenda si chiede solo quando si è partiti da una fermata: altrimenti sarebbero troppe domande */
  const impegni = !x.daEvento ? [] : x.agenda.filter((a) => !a.fatto && !a.non_si_fa && a.origine_id && da.has(a.origine_id) && !g.chiude.includes(a.id))
    .map((a) => ({ id: a.id, tit: a.tit, data: a.data ?? a.entro ?? '', tipo: 'impegno' as const, da: a.origine_id! }));
  return [...eventi, ...impegni];
}

/* ---------------------------------------------------------------- domande */
export type DomandaAperta = { k: string; testo: string; id: string | null; scadenza_id: string | null; farmaco_id: string | null };
/** Le domande da riprendere: quelle scritte sugli impegni che la visita chiude, quelle rimaste aperte, e «a cosa serve» una medicina. */
export function domandeDi(x: Contesto, chiude: string[]): DomandaAperta[] {
  return [
    ...chiude.flatMap((id) => (x.agenda.find((a) => a.id === id)?.domande ?? '').split('\n').map((t) => t.trim()).filter(Boolean).filter((t) => !/^a cosa serve .+\?$/i.test(t))
      .map((testo, i) => ({ k: `s:${id}:${i}`, testo: testo.slice(0, 500), id: null, scadenza_id: id, farmaco_id: null }))),
    ...x.domande.filter((q) => q.stato === 'aperta').map((q) => ({ k: `d:${q.id}`, testo: q.testo, id: q.id, scadenza_id: null, farmaco_id: null })),
    ...x.farmaci.filter((f) => !f.sospeso && f.condizione_da_chiedere).map((f) => ({ k: `f:${f.id}`, testo: `A cosa serve ${f.nome}?`, id: null, scadenza_id: null, farmaco_id: f.id })),
  ];
}

/* ---------------------------------------------------------------- i passi e cosa resta per dopo */
export const PASSI = ['cosa', 'quando', 'chi', 'percorso', 'detto', 'deciso', 'cose', 'riepilogo'] as const;
export type PassoK = (typeof PASSI)[number];
export const NOMI_PASSI: Record<PassoK, string> = { cosa: 'Cosa', quando: 'Quando', chi: 'Chi e dove', percorso: 'Percorso', detto: 'Cosa ha detto', deciso: 'Cosa ha deciso', cose: 'Le cose decise', riepilogo: 'Riepilogo' };
export const passiDi = (b: Bozza): PassoK[] => PASSI.filter((p) => p !== 'cose' || b.deciso.some((x) => x !== 'niente'));
export const titoloDi = (b: Bozza) => b.tit.trim() || (b.genere ? NOME_GENERE[b.genere] : '');
/** Il passo ha una risposta? (per dire «Avanti» o «Salta») */
export function risposto(p: PassoK, b: Bozza, oggi: string, file: number): boolean {
  switch (p) {
    case 'cosa': return Boolean(titoloDi(b));
    case 'quando': return Boolean(dataDi(b, oggi));
    case 'chi': return Boolean(b.medici.length || b.dove.trim() || b.conChi);
    case 'detto': return Boolean(b.testo.trim() || file || b.referto || b.guardati.length || b.domandeNuove.length || Object.values(b.risposte).some((r) => r.stato !== 'aperta'));
    case 'deciso': return b.deciso.length > 0;
    default: return true;
  }
}
/** Una cosa decisa senza tutto il necessario: si salva lo stesso, e resta «da completare». */
export const voceIncompleta = (v: Voce) => !v.tit.trim() || !v.entroK || ((v.entroK === 'data' || v.entroK === 'fissata') && !v.data) || (v.entroK === 'ricetta' && !v.priorita);
export const controlloIncompleto = (c: Controllo) => !c.k || (c.k === 'fissata' && !c.data) || (c.k === 'passo' && !c.passo);
export function daCompletare(b: Bozza, visti: ReadonlySet<PassoK>, oggi: string, file: number): ('chi' | 'percorso' | 'detto' | 'deciso')[] {
  const manca = (p: 'chi' | 'detto' | 'deciso') => !risposto(p, b, oggi, file) && (b.saltati.includes(p) || !visti.has(p));
  return [
    ...(b.nonSoChi || manca('chi') ? ['chi' as const] : []),
    ...(b.parte === 'nonso' || b.nonSoNasce ? ['percorso' as const] : []),
    ...(manca('detto') ? ['detto' as const] : []), ...(manca('deciso') ? ['deciso' as const] : []),
  ];
}

/* ---------------------------------------------------------------- ciò che si salva */
const entroDi = (v: { entroK: EntroK; data: string; priorita: '' | Priorita; tipo: string }, giorno: string): { data: string | null; entro: string | null } =>
  v.entroK === 'fissata' ? { data: v.data || null, entro: null }
    : { data: null, entro: v.entroK === 'data' ? v.data || null : v.entroK === 'ricetta' && v.priorita ? piuGiorni(giorniPriorita(v.priorita, v.tipo), giorno)
      : ['1', '3', '6', '12'].includes(v.entroK) ? piuMesi(Number(v.entroK), giorno) : null };
/** «Controllo dal cardiologo» resta così; «Visita cardiologica» diventa «Controllo: Visita cardiologica». */
export const nomeControllo = (tit: string) => { const t = tit.trim(); return /^controll/i.test(t) ? t : t ? `Controllo: ${t}` : 'Controllo'; };

export type Extra = { aree: string[]; areaDiagnosi: string; nomeIo: string; domande: DomandaAperta[]; riprende: string | null; condizioniRisolte: ReadonlySet<string>; controlloGia: string | null };

export function corpoVisita(chiave: string, b: Bozza, x: Contesto, g: Aggancio, e: Extra, visti: ReadonlySet<PassoK>, file: number): NuovaVisita {
  const giorno = dataDi(b, x.oggi);
  const ha = (k: Decisione) => b.deciso.includes(k);
  const scelto = g.parte.startsWith('p:') ? g.parte.slice(2) : null;
  const nelPercorso = new Set(scelto ? x.percorsi.find((p) => p.id === scelto)?.passi.map((y) => y.id) ?? [] : []);
  const passi = new Map(x.percorsi.flatMap((p) => p.passi.map((y) => [y.id, y] as const)));
  /* l'origine principale è la più recente fra le fermate accese; se ce n'è una nel percorso scelto, quella */
  const nasce = b.nonSoNasce ? [] : [...g.nasce].sort((p, q) => Number(nelPercorso.has(q)) - Number(nelPercorso.has(p)) || (passi.get(q)?.data ?? '').localeCompare(passi.get(p)?.data ?? ''));
  const [origine = null, ...anche] = g.parte === 'se' ? [] : nasce;
  const suo = g.parte === 'nuovo' && origine !== null;
  const fuori = scelto !== null && (origine === null || !nelPercorso.has(origine));

  /* ---- da fare */
  const giornoDa = giorno > x.oggi ? x.oggi : giorno;
  const gruppoRicetta = (v: Voce) => v.gruppo !== 'esami' || b.stessaRicetta === 'separate' || (b.stessaRicetta === 'alcune' && b.perConto.includes(v.k)) ? '' : 'insieme';
  const insieme = b.voci.filter((v) => ha('esami') && v.gruppo === 'esami' && gruppoRicetta(v));
  const chiaveRicetta = insieme.length > 1 ? `r-${chiave.slice(0, 24)}` : '';
  const GRUPPI: [Decisione, Gruppo, string, Voce['tipo']][] = [['esami', 'esami', 'Esame chiesto', 'esame'], ['visite', 'visite', 'Visita chiesta', 'visita'], ['interventi', 'interventi', 'Intervento', 'altro'],
    ['terapie', 'terapie', 'Terapia', 'terapia'], ['certificati', 'certificati', 'Certificato', 'certificato'], ['altro', 'altro', 'Da ricordare', 'altro']];
  const daFare: NonNullable<NuovaVisita['da_fare']> = [];
  for (const [dec, gruppo, nome, tipo] of GRUPPI) {
    if (!ha(dec)) continue;
    const voci = b.voci.filter((v) => v.gruppo === gruppo && v.tit.trim());
    /* spuntata ma senza dire quale: la decisione non si perde, resta da completare */
    if (!voci.length) { daFare.push({ k: `${gruppo}-vuoto`, impegno: { tit: `${nome}: ${titoloDi(b)}`.slice(0, 200), tipo, aree: e.aree, da_completare: ['cosa', 'quando'] } }); continue; }
    for (const v of voci) {
      const fatto = v.entroK === 'fatto' && giorno < x.oggi;
      const primaDelControllo = !fatto && ha('controllo') && b.controllo.k !== 'fatto' && gruppo === 'esami' && (v.entroK === 'controllo' || b.controllo.k === 'esami');
      const ric = gruppoRicetta(v) ? chiaveRicetta : '';
      daFare.push({ k: v.k, gia_fatto: fatto, impegno: {
        tit: v.tit.trim(), tipo: v.tipo, genere: v.genere, ...entroDi(v, giornoDa), ora: v.entroK === 'fissata' ? v.ora : '', priorita: v.entroK === 'ricetta' ? v.priorita : '', note: notaDi(v),
        aree: v.percorsoNome ? [] : e.aree, percorso_nome: v.percorsoNome.trim(), deciso_da: v.decisoDa || null, ricetta_gruppo: ric,
        per_id: primaDelControllo ? 'n:controllo' : null, da_completare: !fatto && (voceIncompleta(v) || v.entroK === 'nonso') ? ['quando'] : [],
      } });
    }
  }
  if (b.referto === 'dopo') daFare.push({ k: 'referto', impegno: { tit: `Ritirare il referto: ${titoloDi(b)}`.slice(0, 200), tipo: 'altro', entro: piuGiorni(14, x.oggi), dove: b.dove.trim(), aree: e.aree } });
  const c = b.controllo;
  const controlloFatto = c.k === 'fatto' && giorno < x.oggi;
  if (ha('controllo')) daFare.push({ k: 'controllo', gia_fatto: controlloFatto, impegno: {
    tit: (c.tit.trim() || nomeControllo(titoloDi(b))).slice(0, 200), tipo: 'visita', medico_id: b.medici[0] ?? null, aree: e.aree, note: c.appunti.trim(), deciso_da: c.decisoDa || null,
    data: c.k === 'fissata' ? c.data || null : null, ora: c.k === 'fissata' ? c.ora : '', entro: ['1', '3', '6', '12'].includes(c.k) ? piuMesi(Number(c.k), giornoDa) : null,
    da_completare: !controlloFatto && (controlloIncompleto(c) || c.k === 'nonso') ? ['quando'] : [],
  } });

  const accompagna = b.conChi === 'me' ? e.nomeIo || 'Con chi scrive' : b.conChi === 'solo' ? 'Nessuno: da solo' : b.conChi === 'altro' ? b.accompagna.trim() || 'Un altro familiare' : '';
  const nominate = [...new Set([...(ha('diagnosi') ? b.nominate : []), ...(g.parte.startsWith('c:') ? [g.parte.slice(2)] : [])])];
  const dopo = passiDopo(b, x, g).filter((q) => b.poi[q.id] === 'questa');

  return {
    chiave,
    evento: {
      tipo: 'visita', data: giorno, data_precisa: b.quandoK === 'mese' ? 'mese' : 'giorno', data_fine: b.piuGiorni && b.fine && b.quandoK !== 'mese' ? b.fine : null,
      ora: b.ora, momento: b.ora ? '' : b.momento, genere: b.genere === 'visita' || b.genere === 'sentito' ? '' : b.genere, tit: titoloDi(b).slice(0, 200),
      modalita: b.genere === 'sentito' ? b.modalita || 'telefono' : 'presenza', medico_id: b.medici[0] ?? null, altri_medici: b.medici.slice(1),
      dove: b.dove.trim(), canale: b.canale, indirizzo: b.indirizzo.trim(), telefono: b.telefono.trim(), codice: b.codice.trim(), accompagna, testo: b.testo.trim(), aree: e.aree,
      origine_id: origine, anche_da: anche, percorso_suo: suo, percorso_id: !suo && fuori ? scelto : null,
      da_completare: daCompletare(b, visti, x.oggi, file),
      da_scrivere: [ha('medicine') && !b.medicine.length || ha('cambi') && !b.cambi.length || ha('smesse') && !b.smesse.length ? 'cure' : '', ha('diagnosi') && !b.diagnosi.length && !b.nominate.length ? 'diagnosi' : ''].filter(Boolean).join(' ') as '' | 'cure' | 'diagnosi' | 'cure diagnosi',
    },
    medici: b.mediciNuovi.filter((m) => b.medici.includes(`n:${m.k}`) && m.nome.trim()).map((m) => ({ k: m.k, medico: { nome: m.nome.trim(), specialita: m.specialita.trim(), tel: m.tel.trim() } })),
    chiude: g.chiude,
    percorso_nome: g.parte === 'nuovo' ? b.percorsoNome.trim() : '',
    riprende: e.riprende,
    /* anche quelle di cui non si è parlato: l'impegno si chiude e, senza, si perderebbero con lui */
    domande: [
      ...e.domande.filter((q) => !q.farmaco_id).flatMap((q) => {
        const r = b.risposte[q.k] ?? { stato: 'aperta' as const, testo: '' };
        return q.id && r.stato === 'aperta' ? [] : [{ id: q.id, testo: q.testo, stato: r.stato, risposta: r.stato === 'risposta' ? r.testo.trim() : '', scadenza_id: q.scadenza_id }];
      }),
      ...b.domandeNuove.map((t) => t.trim()).filter(Boolean).map((testo) => ({ testo, stato: 'aperta' as const })),
    ],
    cure_per: e.domande.flatMap((q) => { const r = b.risposte[q.k]; return q.farmaco_id && r?.stato === 'risposta' && r.testo ? [{ farmaco_id: q.farmaco_id, condizione_id: r.testo }] : []; }),
    guardato: { eventi: b.guardati.filter((k) => k.startsWith('e:')).map((k) => k.slice(2)), documenti: b.guardati.filter((k) => k.startsWith('d:')).map((k) => k.slice(2)) },
    diagnosi: {
      nuove: ha('diagnosi') ? b.diagnosi.filter((q) => q.nome.trim()).map((q) => ({ k: q.k, condizione: { nome: q.nome.trim(), area: q.area || e.areaDiagnosi, dal: giorno, certezza: q.certezza, deciso_da: q.decisoDa || null } })) : [],
      nominate: nominate.filter((id) => !e.condizioniRisolte.has(id)), tornate: nominate.filter((id) => e.condizioniRisolte.has(id)),
    },
    medicine: {
      nuove: ha('medicine') ? b.medicine.map((m) => ({ k: m.k, farmaco: { ...m.corpo, aree: e.aree, deciso_da: m.decisoDa || null } })) : [],
      cambi: ha('cambi') ? b.cambi.map((m) => ({ farmaco_id: m.farmaco_id, ...(m.unita ? { unita: m.unita } : {}), fase: { ...m.fase, deciso_da: m.decisoDa || null } })) : [],
      smesse: ha('smesse') ? b.smesse.map((m) => ({ farmaco_id: m.farmaco_id, data: m.data || giorno, motivo: m.motivo.trim() })) : [],
    },
    da_fare: daFare,
    agenda: {
      non_si_fa: [
        ...(ha('agenda') ? b.annulla.filter((a) => !g.chiude.includes(a.id)).map((a) => ({ id: a.id, motivo: a.motivo })) : []),
        ...(ha('controllo') && c.sostituisce === 'si' && e.controlloGia && !g.chiude.includes(e.controlloGia) && !(ha('agenda') && b.annulla.some((a) => a.id === e.controlloGia))
          ? [{ id: e.controlloGia, motivo: 'non_serve' as const, nota: 'sostituito dal controllo deciso in visita' }] : []),
      ],
      sposta: ha('agenda') ? b.sposta.filter((s) => s.data && !g.chiude.includes(s.id)).map((s) => ({ id: s.id, data: s.k === 'fissata' ? s.data : null, entro: s.k === 'entro' ? s.data : null, ora: s.k === 'fissata' ? s.ora : '' })) : [],
      prepara: ha('controllo') && !controlloFatto && c.k === 'passo' && c.passo ? [{ id: c.passo, per_id: 'n:controllo' }] : [],
    },
    poi: { eventi: dopo.filter((q) => q.tipo === 'evento').map((q) => q.id), impegni: dopo.filter((q) => q.tipo === 'impegno').map((q) => q.id) },
  };
}

/** Quante cose nascono dalla visita (per «Salva la visita · e le 7 cose che ne nascono»). */
export const quanteNascono = (v: NuovaVisita) => (v.da_fare?.length ?? 0) + (v.medicine?.nuove?.length ?? 0) + (v.medicine?.cambi?.length ?? 0) + (v.medicine?.smesse?.length ?? 0) + (v.diagnosi?.nuove?.length ?? 0);

/* ---------------------------------------------------------------- chi sta sotto chi */
/**
 * Sotto quale passo sta un passo nel suo percorso (0042). Di solito è quello da cui nasce; ma un passo può aprire un percorso
 * suo pur nascendo da un altro (null), o stare in un percorso pur nascendo altrove (allora sta sotto il passo da cui quello parte).
 */
export function staSotto(x: { origine_id: string | null; percorso_id: string | null; percorso_suo?: boolean }, per: ReadonlyMap<string, Evento>): string | null {
  if (x.percorso_suo) return null;
  if (!x.percorso_id || !per.has(x.percorso_id)) return x.origine_id;
  let su = x.origine_id;
  for (let i = 0; su && i < 60; i++) { if (su === x.percorso_id) return x.origine_id; const p = per.get(su); su = p && !p.percorso_suo ? p.origine_id : null; }
  return x.percorso_id;
}
