/*
 * Confronta l'estrazione con la verita' attesa, campo per campo, per PDF digitali e scansioni.
 *   cd bench-lettura && npx tsx valuta.ts [sviluppo|validazione] [dettagli]
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { estrai, type Estrazione } from '../packages/shared/src/lettura/estrai';
import { stessaUnita } from '../packages/shared/src/unita';
import type { DocumentoLetto } from '../packages/shared/src/lettura/righe';

type Atteso = {
  tipo_doc: string; tipo_evento: string; data: string; disciplina: string; struttura: string; medico: string; paziente: string; rettifica?: boolean;
  nre?: string; priorita?: string; esenzione?: string; quesito?: string; prestazioni?: { codice: string; tipo: string; descrizione: string }[];
  valori: { stampa: string; voce: string | null; valore?: number; testo?: string; um: string; min: number | null; max: number | null }[];
  diagnosi: { nome: string; certezza: string }[]; farmaci: { nome: string; dose: string }[]; controlli: { tipo: string; entro: string | null }[];
};
const min = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const contiene = (a: string, b: string) => { const x = min(a), y = min(b); return Boolean(x && y && (x.includes(y) || y.includes(x))); };

export type Conteggio = { giusti: number; attesi: number; trovati: number };
const nuovo = (): Conteggio => ({ giusti: 0, attesi: 0, trovati: 0 });

/* sulla ricetta il nome e' stampato «COGNOME NOME»: conta chi e', non l'ordine */
const parole = (s: string) => min(s).split(' ').sort().join(' ');

export function confronta(e: Estrazione, a: Atteso) {
  const campi: Record<string, boolean> = {
    tipo_documento: e.tipo_documento === a.tipo_doc, tipo_evento: e.tipo_evento === a.tipo_evento, data: e.data === a.data,
    disciplina: min(e.disciplina) === min(a.disciplina), struttura: a.struttura ? contiene(e.struttura, a.struttura) && min(e.struttura).length <= min(a.struttura).length + 25 : !e.struttura,
    medico: min(e.medico) === min(a.medico), paziente: parole(e.paziente?.nome ?? '') === parole(a.paziente), rettifica: e.rettifica === Boolean(a.rettifica),
    ...(a.nre !== undefined ? {
      nre: e.ricetta?.nre === a.nre, priorita: e.ricetta?.priorita === a.priorita, esenzione: e.ricetta?.esenzione === a.esenzione,
      quesito: min(e.ricetta?.quesito ?? '') === min(a.quesito ?? ''),
      prestazioni: JSON.stringify(e.ricetta?.prestazioni.map((x) => [x.codice, x.tipo, min(x.descrizione)])) === JSON.stringify(a.prestazioni?.map((x) => [x.codice, x.tipo, min(x.descrizione)])),
    } : {}),
  };
  /* valori: trovato = stessa riga (nome stampato o voce); giusto = valore/esito, unita', intervallo e parametro tutti esatti */
  const valori = { ...nuovo(), nome: 0, numero: 0, parametroGiusto: 0, parametroSbagliatoAuto: 0, daVerificare: 0, errati: [] as string[] };
  valori.attesi = a.valori.length; valori.trovati = e.valori.length;
  const usati = new Set<number>();
  for (const v of a.valori) {
    const i = e.valori.findIndex((x, j) => !usati.has(j) && (min(x.nome_referto) === min(v.stampa) || (v.voce && x.parametro.voce === v.voce)));
    if (i < 0) { valori.errati.push(`manca «${v.stampa}»`); continue; }
    usati.add(i);
    const x = e.valori[i]!;
    valori.nome++;
    const numeroOk = v.valore !== undefined ? x.valore === v.valore : min(x.testo) === min(v.testo ?? '');
    const umOk = (!v.um && !x.um) || stessaUnita(x.um, v.um) || min(x.um) === min(v.um);
    const rifOk = x.min === v.min && x.max === v.max;
    if (numeroOk) valori.numero++;
    const statoP = x.parametro.stato;
    if (statoP === 'EXACT_MATCH' && x.parametro.voce !== v.voce) valori.parametroSbagliatoAuto++;
    if ((statoP === 'EXACT_MATCH' || statoP === 'SUGGESTED_MATCH') ? x.parametro.voce === v.voce : v.voce === null) valori.parametroGiusto++;
    if (x.da_verificare) valori.daVerificare++;
    if (numeroOk && umOk && rifOk) valori.giusti++;
    else valori.errati.push(`«${v.stampa}»: letto ${x.valore ?? x.testo} ${x.um} [${x.min}-${x.max}] atteso ${v.valore ?? v.testo} ${v.um} [${v.min}-${v.max}]${x.da_verificare ? ' (segnalato)' : ' (NON segnalato)'}`);
  }
  const lista = <T, U>(att: T[], trov: U[], uguale: (t: T, u: U) => boolean) => {
    const c = nuovo(); c.attesi = att.length; c.trovati = trov.length;
    const presi = new Set<number>();
    for (const t of att) { const i = trov.findIndex((u, j) => !presi.has(j) && uguale(t, u)); if (i >= 0) { presi.add(i); c.giusti++; } }
    return c;
  };
  const diagnosi = lista(a.diagnosi, e.diagnosi, (t, u) => contiene(u.nome, t.nome) && u.certezza === t.certezza);
  const farmaci = lista(a.farmaci, e.farmaci, (t, u) => contiene(u.nome, t.nome) && min(u.dosaggio) === min(t.dose));
  const controlli = lista(a.controlli, e.controlli, (t, u) => u.tipo === t.tipo && u.entro === t.entro);
  return { campi, valori, diagnosi, farmaci, controlli };
}

if (process.argv[1]?.endsWith('valuta.ts')) {
  const insiemi = process.argv[2] ? [process.argv[2]] : ['sviluppo', 'validazione'];
  const dettagli = process.argv.includes('dettagli');
  const riepilogo: Record<string, Record<string, unknown>> = {};
  for (const insieme of insiemi) {
    const cartella = new URL(`./corpus/${insieme}/`, import.meta.url).pathname;
    for (const fonte of ['pdf_testo', 'ocr']) {
      const tot = { campi: {} as Record<string, [number, number]>, valori: { attesi: 0, nome: 0, giusti: 0, numero: 0, trovati: 0, parametroGiusto: 0, parametroSbagliatoAuto: 0, daVerificare: 0, sbagliatiNonSegnalati: 0 },
        diagnosi: nuovo(), farmaci: nuovo(), controlli: nuovo() };
      for (const f of readdirSync(cartella).filter((f) => f.endsWith('.atteso.json')).sort()) {
        const nome = f.replace('.atteso.json', '');
        const a = JSON.parse(readFileSync(cartella + f, 'utf8')) as Atteso;
        const doc = JSON.parse(readFileSync(`${cartella}${nome}.${fonte}.json`, 'utf8')) as DocumentoLetto;
        const e = estrai(doc);
        const c = confronta(e, a);
        for (const [k, ok] of Object.entries(c.campi)) { const x = (tot.campi[k] ??= [0, 0]); x[1]++; if (ok) x[0]++; }
        for (const k of ['attesi', 'nome', 'giusti', 'numero', 'trovati', 'parametroGiusto', 'parametroSbagliatoAuto', 'daVerificare'] as const) tot.valori[k] += c.valori[k];
        tot.valori.sbagliatiNonSegnalati += c.valori.errati.filter((x) => x.includes('NON segnalato')).length;
        for (const k of ['diagnosi', 'farmaci', 'controlli'] as const) for (const q of ['giusti', 'attesi', 'trovati'] as const) tot[k][q] += c[k][q];
        if (dettagli) {
          const no = Object.entries(c.campi).filter(([, ok]) => !ok).map(([k]) => k);
          console.log(`\n[${insieme} ${fonte}] ${nome}: campi sbagliati: ${no.join(', ') || '-'}`);
          if (no.length) console.log('   estratto:', JSON.stringify({ tipo_documento: e.tipo_documento, tipo_evento: e.tipo_evento, data: e.data, disciplina: e.disciplina, struttura: e.struttura, medico: e.medico, paziente: e.paziente, rettifica: e.rettifica }));
          if (c.valori.errati.length) console.log('   valori:', c.valori.errati.join(' | '));
          console.log(`   diagnosi ${c.diagnosi.giusti}/${c.diagnosi.attesi} (trovate: ${e.diagnosi.map((d) => d.nome + ' [' + d.certezza + ']').join('; ')})`);
          console.log(`   farmaci ${c.farmaci.giusti}/${c.farmaci.attesi} (trovati: ${e.farmaci.map((d) => d.nome + ' ' + d.dosaggio + ' / ' + d.posologia).join('; ')})`);
          console.log(`   controlli ${c.controlli.giusti}/${c.controlli.attesi} (trovati: ${e.controlli.map((d) => d.tipo + ' ' + d.entro + ' «' + d.tit + '»').join('; ')})`);
          if (e.valori.length > c.valori.attesi) console.log('   valori in piu\':', e.valori.filter((x) => !a.valori.some((v) => min(v.stampa) === min(x.nome_referto))).map((x) => x.nome_referto).join('; '));
        }
      }
      riepilogo[`${insieme} ${fonte}`] = tot;
      const p = (x: { giusti: number; attesi: number; trovati: number }) => `${x.giusti}/${x.attesi} (trovati ${x.trovati})`;
      console.log(`\n== ${insieme} · ${fonte}`);
      console.log('campi:', Object.entries(tot.campi).map(([k, [g, n]]) => `${k} ${g}/${n}`).join(' · '));
      const v = tot.valori;
      console.log(`valori: righe trovate ${v.nome}/${v.attesi} · tutto esatto ${v.giusti} · numero esatto ${v.numero} · parametro giusto ${v.parametroGiusto} · parametro sbagliato in automatico ${v.parametroSbagliatoAuto} · segnalati da verificare ${v.daVerificare} · sbagliati NON segnalati ${v.sbagliatiNonSegnalati} · righe estratte ${v.trovati}`);
      console.log(`diagnosi ${p(tot.diagnosi)} · farmaci ${p(tot.farmaci)} · controlli ${p(tot.controlli)}`);
    }
  }
  if (insiemi.length === 2) writeFileSync(new URL('./risultati-lettura.json', import.meta.url), JSON.stringify(riepilogo, null, 1) + '\n');
}
