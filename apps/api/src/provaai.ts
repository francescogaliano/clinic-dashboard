/*
 * Lettura con l'AI (doc 26), tappa 2: prova su documenti INVENTATI (corpus della chat B, copiato in R2 di dev sotto
 * sviluppo/prova-ai/ dal workflow «Prova AI»). Solo fuori da prod, solo amministratori, solo con la conservazione `none`
 * in tutte le Region del profilo europeo. Ogni documento si legge due volte: dal testo del PDF e dalla scansione (foto).
 * L'AI trascrive e basta (regola 5): il confronto con il risultato atteso misura quanto c'è da correggere.
 */
import { Hono } from 'hono';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { amministra } from './ammessi';
import { REGION_PARTENZA, REGION_PROFILO_UE } from './bedrock';

export const provaai = new Hono<Contesto>();
provaai.use('/amministrazione/bedrock/prova-lettura', richiediUtente);

export const MODELLO_LETTURA = 'eu.anthropic.claude-haiku-4-5-20251001-v1:0';
/** Modelli che la prova può usare (?modello=haiku-5-5): solo profili UE, mai Fable (conserva per la revisione). */
const MODELLI: Record<string, { id: string; prezzo: { ingresso: number; uscita: number } }> = {
  'haiku-4-5': { id: MODELLO_LETTURA, prezzo: { ingresso: 1.1 / 1e6, uscita: 5.5 / 1e6 } },
  'haiku-5-5': { id: 'eu.anthropic.claude-haiku-5-5', prezzo: { ingresso: 0.11 / 1e6, uscita: 0.55 / 1e6 } },
  'sonnet-5-5': { id: 'eu.anthropic.claude-sonnet-5-5', prezzo: { ingresso: 3.3 / 1e6, uscita: 16.5 / 1e6 } },
};

export const ISTRUZIONI = `Sei un trascrittore di documenti sanitari italiani. Trascrivi SOLO ciò che è scritto, senza interpretare,
senza dedurre diagnosi, senza giudicare i valori. Se un dato non c'è, lascia vuoto o null. I dati del paziente sono stati tolti.
- tipo_doc: referto | lettera_dimissione | impegnativa | ricetta | certificato | altro
- tipo_evento: esame (analisi di laboratorio) | imaging (ecografia, RX, TAC, RM) | visita (visita, pronto soccorso, dimissione) | nota (ricette e impegnative)
- data: (AAAA-MM-GG) per gli esami di laboratorio la data del prelievo; per gli altri la data della visita o dell'esame; per ricette e impegnative la data di emissione
- disciplina: come scritta o evidente dall'intestazione (es. «Cardiologia», «Laboratorio», «Radiologia»)
- struttura: nome dell'ente o della struttura che ha emesso il documento (vuoto per le ricette del medico di base); medico: nome e cognome di chi firma, senza «Dott.»
- conclusione: il testo della conclusione o del referto descrittivo (ecografie, RX, visite), parola per parola
- valori: SOLO risultati misurati con un numero o un esito di laboratorio (non le frasi descrittive di un'ecografia o di una
  RX: quelle vanno in «conclusione»). Una riga per ogni risultato stampato, nome come stampato. La pressione «135/85» sono due
  righe: «PA massima» 135 e «PA minima» 85, unità mmHg; valore numerico in «valore» (punto decimale) oppure il testo
  in «testo» («Negativo», «<0,5»); unità come stampata; intervallo di riferimento in min/max (es. «<200» → max 200)
- diagnosi: solo quelle scritte dal medico, con certezza «certo» o «sospetto»; farmaci: nome e dose come scritti
- controlli: visite o esami da fare indicati nel documento, tipo visita|esame|imaging, «entro» se c'è una data o si ricava
- per ricette e impegnative: nre, priorita (U, B, D, P), esenzione, quesito, prestazioni (codice, tipo visita|esame|imaging, descrizione)
- rettifica: true se il documento dichiara di sostituire o rettificare un referto precedente`;

export const STRUMENTO = {
  name: 'trascrizione', description: 'La trascrizione strutturata del documento',
  inputSchema: { json: {
    type: 'object',
    properties: {
      tipo_doc: { type: 'string' }, tipo_evento: { type: 'string' }, data: { type: 'string' }, disciplina: { type: 'string' },
      struttura: { type: 'string' }, medico: { type: 'string' }, rettifica: { type: 'boolean' }, conclusione: { type: 'string' },
      valori: { type: 'array', items: { type: 'object', properties: { stampa: { type: 'string' }, valore: { type: ['number', 'null'] }, testo: { type: 'string' }, um: { type: 'string' }, min: { type: ['number', 'null'] }, max: { type: ['number', 'null'] } }, required: ['stampa'] } },
      diagnosi: { type: 'array', items: { type: 'object', properties: { nome: { type: 'string' }, certezza: { type: 'string' } } } },
      farmaci: { type: 'array', items: { type: 'object', properties: { nome: { type: 'string' }, dose: { type: 'string' } } } },
      controlli: { type: 'array', items: { type: 'object', properties: { tipo: { type: 'string' }, entro: { type: ['string', 'null'] } } } },
      nre: { type: 'string' }, priorita: { type: 'string' }, esenzione: { type: 'string' }, quesito: { type: 'string' },
      prestazioni: { type: 'array', items: { type: 'object', properties: { codice: { type: 'string' }, tipo: { type: 'string' }, descrizione: { type: 'string' } } } },
    },
    required: ['tipo_doc', 'tipo_evento', 'data', 'valori', 'diagnosi', 'farmaci', 'controlli'],
  } },
};

type Riga = { stampa: string; valore?: number | null; testo?: string; um?: string; min?: number | null; max?: number | null };
export type Letto = { tipo_doc?: string; tipo_evento?: string; data?: string; disciplina?: string; struttura?: string; medico?: string; rettifica?: boolean;
  valori?: Riga[]; diagnosi?: { nome: string }[]; farmaci?: { nome: string; dose?: string }[]; controlli?: { tipo: string; entro?: string | null }[];
  nre?: string; priorita?: string; esenzione?: string; prestazioni?: { codice: string }[] };
type Atteso = Letto & { paziente?: string; valori: Riga[]; diagnosi: { nome: string }[]; farmaci: { nome: string }[]; controlli: { tipo: string; entro: string | null }[] };

const min = (s: unknown) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/^(dott|dr|prof)(ssa)?\.?\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const contiene = (a: unknown, b: unknown) => { const x = min(a), y = min(b); return Boolean(x && y && (x.includes(y) || y.includes(x))); };
const unita = (s: unknown) => min(s).replace(/\s/g, '').replace('μ', 'u').replace('mcg', 'ug');

/** Toglie nome, cognome e codice fiscale del paziente prima dell'invio (regola 6). */
function pseudonimizza(t: string, nome: string): string {
  let s = t.replace(/\b[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]\b/gi, '[CODICE FISCALE]');
  for (const p of nome.split(/\s+/).filter((x) => x.length > 2)) s = s.replace(new RegExp(`\\b${p}\\b`, 'gi'), '[PAZIENTE]');
  return s;
}

export async function leggiConAi<T = Letto>(k: string, modello: string, contenuto: unknown[], istruzioni = ISTRUZIONI, strumento: { name: string } & Record<string, unknown> = STRUMENTO, maxTokens = 4000): Promise<{ letto: T | null; ingresso: number; uscita: number; ms: number; errore?: string }> {
  const t0 = Date.now();
  const r = await fetch(`https://bedrock-runtime.${REGION_PARTENZA}.amazonaws.com/model/${encodeURIComponent(modello)}/converse`, {
    method: 'POST', headers: { Authorization: `Bearer ${k}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system: [{ text: istruzioni }], messages: [{ role: 'user', content: contenuto }],
      toolConfig: { tools: [{ toolSpec: strumento }], toolChoice: { tool: { name: strumento.name } } },
      inferenceConfig: { maxTokens, temperature: 0 },
    }),
  });
  const j = await r.json() as { output?: { message?: { content?: { toolUse?: { input: T } }[] } }; usage?: { inputTokens: number; outputTokens: number }; message?: string };
  const letto = j.output?.message?.content?.find((x) => x.toolUse)?.toolUse?.input ?? null;
  return { letto, ingresso: j.usage?.inputTokens ?? 0, uscita: j.usage?.outputTokens ?? 0, ms: Date.now() - t0, ...(r.ok ? {} : { errore: `${r.status} ${j.message ?? ''}`.slice(0, 300) }) };
}

function confronta(e: Letto, a: Atteso, testoSorgente: string | null) {
  const campi: Record<string, boolean> = {
    tipo_evento: e.tipo_evento === a.tipo_evento, data: e.data === a.data, disciplina: !a.disciplina || contiene(e.disciplina, a.disciplina),
    struttura: a.struttura ? contiene(e.struttura, a.struttura) : !e.struttura, medico: min(e.medico) === min(a.medico), rettifica: Boolean(e.rettifica) === Boolean(a.rettifica),
    ...(a.nre !== undefined ? { nre: e.nre === a.nre, priorita: e.priorita === a.priorita, esenzione: (e.esenzione ?? '') === (a.esenzione ?? ''),
      prestazioni: (e.prestazioni ?? []).map((x) => x.codice).join(',') === (a.prestazioni ?? []).map((x) => x.codice).join(',') } : {}),
  };
  const sbagliati = Object.entries(campi).filter(([, ok]) => !ok).map(([k]) => `${k}: letto «${String((e as Record<string, unknown>)[k] ?? (k === 'prestazioni' ? JSON.stringify(e.prestazioni) : ''))}» atteso «${String((a as Record<string, unknown>)[k] ?? '')}»`);
  const ev = e.valori ?? []; const usati = new Set<number>();
  let giusti = 0, trovati = 0, nonSegnalati = 0; const errori: string[] = [];
  /* un numero letto che non si ritrova nel testo del documento sarebbe «da guardare» (solo per i PDF con testo) */
  const nelTesto = (n: number | null | undefined) => n == null || !testoSorgente || [String(n), String(n).replace('.', ',')].some((x) => testoSorgente.includes(x));
  for (const v of a.valori) {
    const i = ev.findIndex((x, j) => !usati.has(j) && min(x.stampa) === min(v.stampa));
    if (i < 0) { errori.push(`manca «${v.stampa}»`); continue; }
    usati.add(i); trovati++;
    const x = ev[i]!;
    const numeroOk = v.valore !== undefined ? x.valore === v.valore : min(x.testo) === min(v.testo);
    const umOk = unita(x.um) === unita(v.um);
    const rifOk = (x.min ?? null) === (v.min ?? null) && (x.max ?? null) === (v.max ?? null);
    if (numeroOk && umOk && rifOk) giusti++;
    else {
      const segnalato = !nelTesto(x.valore);
      if (!segnalato) nonSegnalati++;
      errori.push(`«${v.stampa}»: letto ${x.valore ?? x.testo ?? ''} ${x.um ?? ''} [${x.min ?? ''}-${x.max ?? ''}] atteso ${v.valore ?? v.testo} ${v.um} [${v.min ?? ''}-${v.max ?? ''}]${segnalato ? ' (sarebbe segnalato)' : ''}`);
    }
  }
  const inventati = ev.length - usati.size;
  if (inventati) errori.push(`${inventati} righe in più non attese: ${ev.filter((_, j) => !usati.has(j)).map((x) => x.stampa).slice(0, 5).join(', ')}`);
  const lista = <T>(att: T[], trov: T[], ug: (p: T, q: T) => boolean) => { const p = new Set<number>(); let g = 0; for (const t of att) { const i = trov.findIndex((u, j) => !p.has(j) && ug(t, u)); if (i >= 0) { p.add(i); g++; } } return { giusti: g, attesi: att.length, trovati: trov.length }; };
  return {
    campi, campi_giusti: Object.values(campi).filter(Boolean).length, campi_totali: Object.keys(campi).length,
    valori: { giusti, attesi: a.valori.length, trovati, in_piu: inventati, sbagliati_non_segnalati: nonSegnalati },
    diagnosi: lista(a.diagnosi, e.diagnosi ?? [], (p, q) => contiene(q.nome, p.nome)),
    farmaci: lista(a.farmaci, e.farmaci ?? [], (p, q) => contiene(q.nome, p.nome)),
    controlli: lista(a.controlli, e.controlli ?? [], (p, q) => p.tipo === q.tipo),
    errori: [...sbagliati, ...errori],
  };
}

export const b64 = (buf: ArrayBuffer) => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

provaai.get('/amministrazione/bedrock/prova-lettura', async (c) => {
  if (c.env.AMBIENTE === 'prod' || !amministra(c)) return c.json({ errore: 'Non trovato' }, 404);
  const k = c.env.BEDROCK_API_KEY;
  if (!k) return c.json({ errore: 'Manca il secret BEDROCK_API_KEY in questo ambiente' }, 409);
  for (const r of REGION_PROFILO_UE) {
    const x = await fetch(`https://bedrock.${r}.amazonaws.com/data-retention`, { headers: { Authorization: `Bearer ${k}` } }).then((y) => y.json() as Promise<{ mode?: string }>).catch(() => ({ mode: undefined }));
    if (x.mode !== 'none') return c.json({ errore: `Conservazione non «none» in ${r}: non si chiama` }, 409);
  }
  const elenco = (await (await c.env.FILES.get('sviluppo/prova-ai/elenco.txt'))?.text() ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
  const solo = c.req.query('solo');
  const scelto = MODELLI[c.req.query('modello') ?? 'haiku-4-5'];
  if (!scelto) return c.json({ errore: `Modelli possibili: ${Object.keys(MODELLI).join(', ')}` }, 400);
  const lavori = elenco.filter((d) => !solo || d.includes(solo)).flatMap((d) => [{ d, modo: 'testo' as const }, { d, modo: 'foto' as const }]);
  const risultati: unknown[] = [];
  let ingresso = 0, uscita = 0;
  const fai = async ({ d, modo }: { d: string; modo: 'testo' | 'foto' }) => {
    const atteso = JSON.parse(await (await c.env.FILES.get(`sviluppo/prova-ai/${d}.atteso.json`))!.text()) as Atteso;
    const nome = atteso.paziente ?? '';
    let contenuto: unknown[]; let sorgente: string | null = null;
    if (modo === 'testo') {
      const pdf = JSON.parse(await (await c.env.FILES.get(`sviluppo/prova-ai/${d}.pdf_testo.json`))!.text()) as { righe: { testo: string }[] };
      sorgente = pseudonimizza(pdf.righe.map((r) => r.testo).join('\n'), nome);
      contenuto = [{ text: `Documento (testo estratto dal PDF):\n\n${sorgente}` }];
    } else {
      const img = await (await c.env.FILES.get(`sviluppo/prova-ai/${d}_scansione.png`))!.arrayBuffer();
      contenuto = [{ text: 'Documento (scansione). Il nome del paziente non va trascritto.' }, { image: { format: 'png', source: { bytes: b64(img) } } }];
    }
    const l = await leggiConAi(k, scelto.id, contenuto);
    ingresso += l.ingresso; uscita += l.uscita;
    risultati.push({ documento: d, modo, secondi: Math.round(l.ms / 100) / 10, token: [l.ingresso, l.uscita], ...(l.errore ? { errore: l.errore } : {}), ...(l.letto ? { confronto: confronta(l.letto, atteso, sorgente) } : {}) });
  };
  for (let i = 0; i < lavori.length; i += 4) await Promise.all(lavori.slice(i, i + 4).map(fai));
  /* riepilogo */
  type R = { modo: string; confronto?: ReturnType<typeof confronta> };
  const somma = (modo: string) => {
    const rs = (risultati as R[]).filter((r) => r.modo === modo && r.confronto);
    const t = (f: (c: ReturnType<typeof confronta>) => number) => rs.reduce((n, r) => n + f(r.confronto!), 0);
    return {
      documenti: rs.length, campi: `${t((c) => c.campi_giusti)}/${t((c) => c.campi_totali)}`,
      valori_giusti: `${t((c) => c.valori.giusti)}/${t((c) => c.valori.attesi)}`, valori_mancanti: t((c) => c.valori.attesi - c.valori.trovati),
      righe_in_piu: t((c) => c.valori.in_piu), valori_sbagliati_non_segnalati: t((c) => c.valori.sbagliati_non_segnalati),
      diagnosi: `${t((c) => c.diagnosi.giusti)}/${t((c) => c.diagnosi.attesi)} (trovate ${t((c) => c.diagnosi.trovati)})`,
      farmaci: `${t((c) => c.farmaci.giusti)}/${t((c) => c.farmaci.attesi)}`, controlli: `${t((c) => c.controlli.giusti)}/${t((c) => c.controlli.attesi)}`,
    };
  };
  return c.json({
    modello: scelto.id, documenti: elenco.length,
    riepilogo: { testo_pdf: somma('testo'), scansioni: somma('foto') },
    costo_stimato_dollari: Math.round((ingresso * scelto.prezzo.ingresso + uscita * scelto.prezzo.uscita) * 10000) / 10000,
    costo_per_documento_dollari: lavori.length ? Math.round(((ingresso * scelto.prezzo.ingresso + uscita * scelto.prezzo.uscita) / lavori.length) * 10000) / 10000 : 0,
    token: { ingresso, uscita },
    dettagli: risultati,
  });
});
