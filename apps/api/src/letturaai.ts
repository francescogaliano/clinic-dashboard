/*
 * Lettura con l'AI (doc 26), tappa 4: dalla Prova lettura, per ora SOLO per gli amministratori (anche in produzione).
 * Regola 6: consenso `ai_estrazione` della persona, dati pseudonimizzati, Bedrock nelle Region UE con conservazione
 * `none` in tutte (si controlla prima di ogni chiamata), ogni chiamata in `chiamate_ai` senza contenuto.
 * L'AI trascrive e basta (regola 5): la risposta torna al telefono, che la mostra accanto al foglio; non si salva niente.
 */
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { VERSIONI_DOCUMENTI } from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { amministra } from './ammessi';
import { accessoPersona, leggiJson } from './comuni';
import { nuovoId } from './cripto';
import { REGION_PROFILO_UE } from './bedrock';
import { leggiConAi, MODELLO_LETTURA } from './provaai';
import { controlla, ISTRUZIONI_QUADRO, STRUMENTO_QUADRO, type LettoQuadro } from './strutturaai';

export const letturaai = new Hono<Contesto>();
letturaai.use('/persone/:id/lettura-ai', richiediUtente);
letturaai.use('/persone/:id/consenso-ai', richiediUtente);

const MAX_PAGINE = 4;
const MAX_BYTE = 12 * 1024 * 1024;
const limite = bodyLimit({ maxSize: MAX_BYTE, onError: (c) => c.json({ errore: 'Documento troppo grande: al massimo 4 pagine' }, 413) });

/** La conservazione zero si rilegge al massimo ogni 10 minuti (6 Region). */
let zeroVerificato = 0;
async function conservazioneZero(k: string): Promise<string | null> {
  if (Date.now() - zeroVerificato < 10 * 60_000) return null;
  for (const r of REGION_PROFILO_UE) {
    const x = await fetch(`https://bedrock.${r}.amazonaws.com/data-retention`, { headers: { Authorization: `Bearer ${k}` } })
      .then((y) => y.json() as Promise<{ mode?: string }>).catch(() => ({ mode: undefined }));
    if (x.mode !== 'none') return r;
  }
  zeroVerificato = Date.now();
  return null;
}

const senzaAccenti = (x: string) => x.normalize('NFD').replace(/\p{M}/gu, '');
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
/** Una parola del nome come può comparire su un foglio: maiuscola o no, con l'accento, senza, o con l'apostrofo («Nicolò», «NICOLO'»). */
const comeStampata = (parola: string) => [...senzaAccenti(parola)].map((l) => `${l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\p{M}*`).join('') + "(?:['’`´](?![\\p{L}]))?";
const pezzi = (x: string) => x.split(/[\s'’`´-]+/).filter(Boolean);

/** Toglie i dati della persona dal testo: nome, cognome, codice fiscale, data di nascita (regola 6). */
export function pseudonimizzaPersona(t: string, p: { nome: string; cognome: string; codice_fiscale: string; nato: string | null }): string {
  /* NFD: gli accenti diventano segni a parte, così «ò», «o'» e «o» si riconoscono allo stesso modo; alla fine si ricompone.
     Codice fiscale: anche con gli spazi, e con le lettere al posto delle cifre (omocodia) */
  let s = t.normalize('NFD').replace(/\b[A-Z]{3}\s?[A-Z]{3}\s?[0-9LMNP-V]{2}\s?[A-Z]\s?[0-9LMNP-V]{2}\s?[A-Z]\s?[0-9LMNP-V]{3}\s?[A-Z]\b/gi, '[CODICE FISCALE]');
  if (p.codice_fiscale) s = s.split(p.codice_fiscale).join('[CODICE FISCALE]');
  const togli = (x: string) => { s = s.replace(new RegExp(`(?<![\\p{L}])${x}(?![\\p{L}])`, 'giu'), '[PAZIENTE]'); };
  /* prima il nome intero (anche con pezzi di una o due lettere: «Lo Bo», «D'Angelo»), nei due ordini; poi ogni parola da sola */
  const SEP = "[\\s'’`´.,-]*";
  const n = pezzi(p.nome), k = pezzi(p.cognome);
  for (const l of [[...n, ...k], [...k, ...n], k, n]) if (l.length > 1) togli(l.map(comeStampata).join(SEP));
  for (const parola of [...n, ...k].filter((x) => x.length > 2)) togli(comeStampata(parola));
  if (p.nato) {
    const [a, m, g] = p.nato.split('-') as [string, string, string];
    const gg = `0?${Number(g)}`, mm = `0?${Number(m)}`, aa = `(?:${a}|${a.slice(2)})`, mese = MESI[Number(m) - 1]!;
    const sep = '\\s?[/.\\- ]\\s?';
    for (const r of [`${gg}${sep}${mm}${sep}${aa}`, `${a}${sep}${mm}${sep}${gg}`, `${gg}°?[\\s.\\-/]+(?:${mese}|${mese.slice(0, 3)}\\.?)[\\s.\\-/]+${aa}`])
      s = s.replace(new RegExp(`(?<!\\d)${r}(?!\\d)`, 'gi'), '[DATA DI NASCITA]');
  }
  return s.normalize('NFC');
}
/** Dopo aver tolto i dati, resta ancora qualcosa che dice chi è? Allora non si manda. */
export function ancoraRiconoscibile(t: string, p: { nome: string; cognome: string; codice_fiscale: string }): boolean {
  const piatto = senzaAccenti(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  const compatto = piatto.replace(/ /g, '');
  if (p.codice_fiscale && compatto.includes(p.codice_fiscale.toLowerCase())) return true;
  const c = senzaAccenti(p.cognome).toLowerCase().replace(/[^a-z]+/g, ''), n = senzaAccenti(p.nome).toLowerCase().replace(/[^a-z]+/g, '');
  return c.length > 2 && n.length > 2 && (compatto.includes(n + c) || compatto.includes(c + n));
}

async function consensoAi(db: D1Database, personaId: string): Promise<string | null> {
  const r = await db.prepare(`SELECT id FROM consensi WHERE persona_id = ? AND tipo = 'ai_estrazione' AND revocato IS NULL AND versione_documento = ?
    ORDER BY dato DESC LIMIT 1`).bind(personaId, VERSIONI_DOCUMENTI.ai_estrazione).first<{ id: string }>();
  return r?.id ?? null;
}

/** Il permesso della persona alla trascrizione con AI: c'è? */
letturaai.get('/persone/:id/consenso-ai', async (c) => {
  if (!amministra(c)) return c.json({ errore: 'Non trovato' }, 404);
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  return c.json({ consenso: Boolean(await consensoAi(c.env.DB, acc.personaId)), versione: VERSIONI_DOCUMENTI.ai_estrazione });
});

/** Chi segue la persona registra il permesso che la persona gli ha dato (informativa privacy, sezione sull'AI). */
letturaai.post('/persone/:id/consenso-ai', async (c) => {
  if (!amministra(c)) return c.json({ errore: 'Non trovato' }, 404);
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  if (!(await consensoAi(c.env.DB, acc.personaId))) {
    await c.env.DB.prepare(`INSERT INTO consensi (id, utente_id, spazio_id, persona_id, tipo, versione_documento, dato, metodo, note)
      VALUES (?, ?, ?, ?, 'ai_estrazione', ?, ?, 'web', 'registrato da chi segue la persona, dalla Prova lettura')`)
      .bind(nuovoId('cons'), c.get('utente').id, acc.spazioId, acc.personaId, VERSIONI_DOCUMENTI.ai_estrazione, new Date().toISOString()).run();
  }
  return c.json({ consenso: Boolean(await consensoAi(c.env.DB, acc.personaId)) });
});

/** Il permesso si toglie quando si vuole: da lì in poi nessuna chiamata. */
letturaai.delete('/persone/:id/consenso-ai', async (c) => {
  if (!amministra(c)) return c.json({ errore: 'Non trovato' }, 404);
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  await c.env.DB.prepare(`UPDATE consensi SET revocato = ? WHERE persona_id = ? AND tipo = 'ai_estrazione' AND revocato IS NULL`)
    .bind(new Date().toISOString(), acc.personaId).run();
  return c.json({ consenso: false });
});

/** Trascrive un referto: il testo del PDF (pseudonimizzato qui) oppure le pagine come immagini (coperte nel telefono). */
letturaai.post('/persone/:id/lettura-ai', limite, async (c) => {
  if (!amministra(c)) return c.json({ errore: 'Non trovato' }, 404);
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const k = c.env.BEDROCK_API_KEY;
  if (!k) return c.json({ errore: 'La lettura con AI non è attiva in questo ambiente' }, 409);
  const consenso = await consensoAi(c.env.DB, acc.personaId);
  if (!consenso) return c.json({ errore: 'Serve il permesso della persona alla trascrizione con AI', serve_consenso: true }, 403);
  const d = await leggiJson(c.req.raw) as { testo?: unknown; immagini?: unknown; testo_ocr?: unknown } | null;
  const testo = typeof d?.testo === 'string' ? d.testo.slice(0, 60_000) : '';
  const immagini = Array.isArray(d?.immagini) ? d.immagini.filter((x): x is string => typeof x === 'string' && /^[A-Za-z0-9+/=]+$/.test(x)).slice(0, MAX_PAGINE) : [];
  if (!testo.trim() && !immagini.length) return c.json({ errore: 'Niente da leggere' }, 400);
  const fermo = await conservazioneZero(k);
  if (fermo) return c.json({ errore: `Conservazione dei dati non a zero in ${fermo}: non mando niente` }, 409);

  const p = await c.env.DB.prepare('SELECT nome, cognome, codice_fiscale, nato FROM persone WHERE id = ?').bind(acc.personaId)
    .first<{ nome: string; cognome: string; codice_fiscale: string; nato: string | null }>();
  const pulito = testo ? pseudonimizzaPersona(testo, p!) : '';
  if (pulito && ancoraRiconoscibile(pulito, p!)) return c.json({ errore: 'Nel testo resta il nome della persona e non riesco a toglierlo da solo: non mando niente' }, 422);
  /* per le scansioni il testo letto nel telefono serve solo ai controlli: non va al modello */
  const ocr = !testo && typeof d?.testo_ocr === 'string' ? pseudonimizzaPersona(d.testo_ocr.slice(0, 60_000), p!) : '';
  const contenuto: unknown[] = pulito
    ? [{ text: `Documento (testo estratto dal PDF):\n\n${pulito}` }]
    : [{ text: 'Documento (scansione, le zone con i dati del paziente sono coperte). Il nome del paziente non va trascritto.' },
      ...immagini.map((b) => ({ image: { format: 'jpeg', source: { bytes: b } } }))];
  const byte = pulito ? new TextEncoder().encode(pulito).length : immagini.reduce((n, b) => n + Math.floor(b.length * 3 / 4), 0);

  let l: Awaited<ReturnType<typeof leggiConAi<LettoQuadro>>>;
  try { l = await leggiConAi<LettoQuadro>(k, MODELLO_LETTURA, contenuto, ISTRUZIONI_QUADRO, STRUMENTO_QUADRO, 8000); }
  catch (e) { l = { letto: null, ingresso: 0, uscita: 0, ms: 0, errore: String(e).slice(0, 200) }; }
  const esito = l.letto ? 'ok' : 'errore';
  await c.env.DB.prepare(`INSERT INTO chiamate_ai (id, quando, utente_id, spazio_id, persona_id, consenso_id, fornitore, modello, scopo, byte_inviati, pseudonimizzato, esito)
    VALUES (?, ?, ?, ?, ?, ?, 'bedrock-ue', ?, 'estrazione_referto', ?, 1, ?)`)
    .bind(nuovoId('ai'), new Date().toISOString(), c.get('utente').id, acc.spazioId, acc.personaId, consenso, MODELLO_LETTURA, byte, esito).run();
  if (!l.letto) return c.json({ errore: `Il modello non ha risposto: ${l.errore ?? 'risposta vuota'}` }, 502);
  const { letto, avvisi } = controlla(l.letto, pulito || ocr);
  return c.json({ letto, avvisi, controllato_su: pulito ? 'testo' : ocr ? 'testo_ocr' : 'niente', modo: pulito ? 'testo' : 'immagini', secondi: Math.round(l.ms / 100) / 10, token: [l.ingresso, l.uscita] });
});
