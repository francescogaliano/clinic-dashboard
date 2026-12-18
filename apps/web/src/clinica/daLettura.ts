/*
 * Doc 26, tappa 2 (18/12/2026): dalla lettura con AI al percorso guidato della visita, già compilato.
 * La Prova lettura lascia qui il documento e quello che Claude ha letto; il Quadro della stessa persona apre il
 * racconto della visita con la bozza piena, e chi scrive controlla e corregge passo per passo prima di salvare.
 * Niente si salva da solo (regola 6: conferma dell'utente). Regola 5: si ricopia, nessun giudizio.
 */
import { giorniPriorita, NuovoFarmaco, type Priorita } from '@quadro/shared';
import type { Letto } from '../lettura/letto';
import type { Bozza, Decisione, DiagnosiNuova, Genere, MedNuova, Voce } from './racconto';

/** Solo quello che serve dei dati della persona (senza dipendere dal caricamento) */
type Dati = { medici: { id: string; nome: string }[]; condizioni: { id: string; nome: string }[]; farmaci: { id: string; nome: string; principio?: string; sospeso: unknown }[] };

export type DaLettura = { personaId: string; letto: Letto; file: File };

/** Il passaggio fra le due pagine: vive solo in memoria, il tempo di aprire il Quadro. */
let consegna: DaLettura | null = null;
export const lasciaDaLettura = (x: DaLettura) => { consegna = x; };
export const prendiDaLettura = (personaId: string): DaLettura | null => {
  if (consegna?.personaId !== personaId) return null;
  const x = consegna; consegna = null; return x;
};
/** Quali documenti diventano il racconto di una visita */
export const comeVisita = (l: Letto) => ['visita', 'dimissione', 'pronto_soccorso', 'certificato', 'altro', ''].includes(l.documento.tipo ?? '');
/** Ricette e impegnative: ogni prestazione diventa una cosa da fare, una dopo l'altra */
export const eRicetta = (l: Letto) => ['ricetta', 'impegnativa'].includes(l.documento.tipo ?? '');
export const prestazioni = (l: Letto) => (l.ricetta?.prestazioni ?? []).filter((p) => (p.descrizione ?? p.codice ?? '').trim());
const IMMAGINI = /\b(eco|ecografi|ecocardio|ecocolor|doppler|rx|radiograf|tac|tc\b|rm\b|risonanza|rmn|tomograf|scintigraf|mammograf|densitometri|moc\b|pet\b)/i;
export const tipoPrestazione = (p: { descrizione?: string; codice?: string }) => {
  const t = `${p.descrizione ?? ''}`;
  return /\bvisita\b|\bcontrollo\b|\bconsulenza\b/i.test(t) ? 'visita' : IMMAGINI.test(t) ? 'imaging' : 'esame';
};
const piuGiorniIso = (da: string, n: number) => { const t = new Date(`${da}T12:00:00`); t.setDate(t.getDate() + n); return t.toISOString().slice(0, 10); };
/** I campi del modulo «da fare» per la prestazione `i` della ricetta: titolo, ricetta, NRE, priorità e la data entro cui farla. */
export function campiDaRicetta(l: Letto, i: number) {
  const p = prestazioni(l)[i]!, tipo = tipoPrestazione(p), r = l.ricetta ?? {};
  const prio = (['U', 'B', 'D', 'P'] as const).find((x) => x === (r.priorita ?? '').trim().toUpperCase());
  const entro = prio && l.documento.data ? piuGiorniIso(l.documento.data, giorniPriorita(prio as Priorita, tipo === 'visita' ? 'visita' : 'esame')) : '';
  const altre = prestazioni(l).filter((_, j) => j !== i).map((x) => x.descrizione || x.codice);
  const titolo = (p.descrizione ?? p.codice ?? '').trim();
  return {
    tit: titolo.charAt(0).toUpperCase() + titolo.slice(1).toLowerCase(), tipo,
    ricetta: 'si', canale: 'pubblico', nre: r.nre ?? '', ...(prio ? { priorita: prio } : {}),
    ...(entro ? { quando: 'entro', entroK: 'data', entro } : {}),
    note: [r.quesito ? `Quesito: ${r.quesito}` : '', p.codice ? `Codice prestazione: ${p.codice}` : '', r.esenzione ? `Esenzione: ${r.esenzione}` : '',
      altre.length ? `Sulla stessa ricetta anche: ${altre.join(', ')}` : ''].filter(Boolean).join('\n').slice(0, 2000),
  };
}

/** Esami e immagini aprono il loro modulo guidato «fatto» */
export const comeEsame = (l: Letto) => ['esami', 'imaging'].includes(l.documento.tipo ?? '');
/** Il modulo da aprire per il documento letto (null: ancora nessuno) */
export function moduloPer(l: Letto, genere?: string): string | null {
  if (eRicetta(l)) return prestazioni(l).length ? (tipoPrestazione(prestazioni(l)[0]!) === 'visita' ? 'da-visita' : 'da-esame') : null;
  if (comeEsame(l)) return l.documento.tipo === 'imaging' ? 'imaging' : 'esame';
  if (comeVisita(l)) return genere && genere !== 'visita' ? `fatta-${genere}` : 'visita';
  return null;
}

const virgola = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','));
/** I valori del referto come righe del modulo dell'esame: come stampati. */
export const righeDaLettura = (l: Letto) => l.valori.filter((v) => v.stampa?.trim()).map((v) => ({
  nome: v.stampa.trim(), valore: v.valore != null ? virgola(v.valore) : (v.testo ?? ''), um: v.um ?? '', min: virgola(v.min), max: virgola(v.max) }));
/** Data, dove, medico e conclusione per il modulo guidato di un esame o di un'immagine. */
export function campiDaLettura(l: Letto, d: Dati) {
  const doc = l.documento, c = doc.medico_firma ? cognome(doc.medico_firma) : '';
  const medico = c ? d.medici.find((m) => cognome(m.nome) === c)?.id ?? '' : '';
  return {
    tit: doc.tipo === 'imaging' ? (doc.disciplina?.trim() || 'Esame strumentale') : 'Esami del sangue',
    ...(doc.data ? { giorno: 'altro', dataF: doc.data } : {}),
    dove: (doc.struttura ?? '').slice(0, 200), ...(medico ? { medico } : {}),
    testo: [l.visita?.conclusione, l.visita?.indicazioni?.length ? l.visita.indicazioni.map((x) => `- ${x}`).join('\n') : ''].filter(Boolean).join('\n\n').slice(0, 4000),
  };
}

const k = () => Math.random().toString(36).slice(2, 10);
const sempl = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const cognome = (n: string) => sempl(n).split(' ').filter((p) => p.length > 2).pop() ?? '';

/** La bozza del racconto che corrisponde al documento letto. */
export function bozzaDaLettura(l: Letto, d: Dati): Partial<Bozza> {
  const doc = l.documento, v = l.visita ?? {};
  const genere: Genere = doc.tipo === 'pronto_soccorso' ? 'pronto_soccorso' : doc.tipo === 'dimissione' ? 'ricovero' : doc.tipo === 'certificato' ? 'certificato' : 'visita';
  const disciplina = (doc.disciplina ?? '').trim();
  const tit = genere === 'visita' ? (disciplina ? `Visita ${disciplina.toLowerCase()}` : 'Visita') : genere === 'ricovero' ? `Ricovero${disciplina ? ` in ${disciplina.toLowerCase()}` : ''}` : '';

  /* il medico: quello della rubrica con lo stesso cognome, altrimenti uno nuovo da confermare */
  const medici: string[] = [], mediciNuovi: Bozza['mediciNuovi'] = [];
  if (doc.medico_firma?.trim()) {
    const c = cognome(doc.medico_firma);
    const noto = d.medici.find((m) => cognome(m.nome) === c);
    if (noto) medici.push(noto.id);
    else { const kk = k(); mediciNuovi.push({ k: kk, nome: doc.medico_firma.trim(), specialita: disciplina, tel: '' }); medici.push(`n:${kk}`); }
  }

  /* quello che ha detto: conclusione e indicazioni, con le parole del documento */
  const testo = [v.motivo && `Motivo: ${v.motivo}`, v.conclusione, ...(v.indicazioni ?? []).map((x) => `- ${x}`)].filter(Boolean).join('\n\n');

  /* diagnosi: quelle già in scheda (stesso nome, o un nome che contiene l'altro) diventano «nominate», cioè confermate
     in questa visita; quelle scritte come già note ma non in scheda sono «storia passata»; le altre nascono qui */
  const diagnosi: DiagnosiNuova[] = [], nominate: string[] = [];
  const stessaDiagnosi = (a: string, b: string) => { const x = sempl(a), y = sempl(b); return x === y || (y.length > 4 && x.startsWith(y + ' ')) || (x.length > 4 && y.startsWith(x + ' ')); };
  for (const x of l.diagnosi.filter((y) => y.nome?.trim())) {
    const nota = d.condizioni.find((c) => stessaDiagnosi(x.nome, c.nome));
    if (nota) { if (!nominate.includes(nota.id)) nominate.push(nota.id); continue; }
    diagnosi.push({ k: k(), nome: x.nome.trim(), area: '', certezza: x.certezza === 'sospetta' ? 'da_confermare' : x.certezza === 'esclusa' ? 'da_escludere' : 'certo', decisoDa: '', ...(x.gia_nota ? { storia: true } : {}) });
  }

  /* medicine: ognuna resta «da decidere»: è una di quelle che prende (stesso principio attivo o stesso nome)? */
  const attive = d.farmaci.filter((f) => !f.sospeso);
  const parola = (s: string) => sempl(s).split(' ')[0] ?? '';
  const trova = (m: { nome: string; principio?: string }) => attive.find((f) => {
    const pf = sempl(f.principio ?? ''), pm = sempl(m.principio ?? '');
    if (pm && pf && pm === pf) return true;
    if (pm && pm === sempl(f.nome)) return true;
    return parola(f.nome).length > 2 && parola(f.nome) === parola(m.nome);
  });
  const medicine: MedNuova[] = [], smesse: Bozza['smesse'] = [];
  for (const m of l.medicine.filter((y) => y.nome?.trim())) {
    const gia = trova(m);
    const nota = [m.schema, m.al_bisogno ? 'al bisogno' : '', m.durata, m.forma].filter(Boolean).join(' · ');
    const corpo = NuovoFarmaco.omit({ origine_id: true }).safeParse({ nome: m.nome.trim(), principio: m.principio ?? '', dose: m.dose ?? '', freq: m.al_bisogno ? 'al bisogno' : (m.schema ?? ''), nota, da_completare: ['quando'] });
    if (!corpo.success) continue;
    const testo = [m.nome, m.dose, m.schema, m.durata].filter(Boolean).join(' ');
    medicine.push({ k: k(), corpo: corpo.data as MedNuova['corpo'], frase: gia ? `forse è ${gia.nome} · da decidere` : 'da decidere', incompleta: true, bozza: undefined, decisoDa: '',
      letta: { testo, proposta: gia?.id ?? null, azione: m.azione ?? '' } });
  }

  /* le cose da fare, con tutti i dettagli nelle note */
  const voci: Voce[] = l.da_fare.filter((x) => x.cosa?.trim()).map((x) => {
    const esame = ['esami_sangue', 'esami_urine', 'altro_esame'].includes(x.tipo);
    const gruppo: Voce['gruppo'] = esame || x.tipo === 'imaging' ? 'esami' : x.tipo === 'visita' || x.tipo === 'controllo' ? 'visite' : x.tipo === 'procedura' ? 'interventi' : 'altro';
    const note = [x.note, x.quando_testo && !x.entro ? `Scritto: «${x.quando_testo}»` : ''].filter(Boolean).join('\n');
    return { k: k(), gruppo, tit: x.cosa.trim().slice(0, 120), tipo: x.tipo === 'imaging' ? 'imaging' : esame ? 'esame' : gruppo === 'visite' ? 'visita' : 'altro', genere: x.tipo === 'procedura' ? 'intervento' : '',
      entroK: x.entro ? 'data' : x.quando_testo ? 'nonso' : '', data: x.entro ?? '', ora: '', priorita: '', percorsoNome: '', note: note.slice(0, 2000), decisoDa: '',
      parametri: (x.parametri ?? []).map((p) => p.trim()).filter(Boolean), prep: x.preparazione ?? '', citazione: x.frase ?? (x.quando_testo ? `${x.cosa} ${x.quando_testo}` : '') };
  });

  const deciso: Decisione[] = [
    ...(medicine.length ? ['medicine' as const] : []), ...(smesse.length ? ['smesse' as const] : []),
    ...(voci.some((x) => x.gruppo === 'esami') ? ['esami' as const] : []), ...(voci.some((x) => x.gruppo === 'visite') ? ['visite' as const] : []),
    ...(voci.some((x) => x.gruppo === 'interventi') ? ['interventi' as const] : []), ...(voci.some((x) => x.gruppo === 'altro') ? ['altro' as const] : []),
    ...(diagnosi.length || nominate.length ? ['diagnosi' as const] : []),
  ];
  return {
    genere, tit, ...(doc.data ? { quandoK: 'altro' as const, data: doc.data } : {}),
    medici, mediciNuovi, dove: (doc.struttura ?? '').slice(0, 200), testo: testo.slice(0, 4000),
    deciso: deciso.length ? deciso : ['niente'], medicine, smesse, voci, diagnosi, nominate,
  };
}
