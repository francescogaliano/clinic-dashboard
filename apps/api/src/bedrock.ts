/*
 * Lettura con l'AI (doc 26), tappa 2: controllo della configurazione di Amazon Bedrock, SOLO fuori da produzione e solo
 * per gli amministratori. Non manda nessun testo al modello: legge la modalità di conservazione in ogni Region europea,
 * i modelli Claude disponibili con le modalità che accettano e, se l'API lo permette, le Region del profilo europeo.
 * La chiave (secret BEDROCK_API_KEY) non esce mai nella risposta.
 */
import { Hono } from 'hono';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { amministra } from './ammessi';

export const bedrock = new Hono<Contesto>();
bedrock.use('/amministrazione/bedrock/*', richiediUtente);

export const REGION_UE = ['eu-north-1', 'eu-west-1', 'eu-west-3', 'eu-central-1', 'eu-central-2', 'eu-south-1', 'eu-south-2', 'eu-west-2'] as const;
export const REGION_PARTENZA = 'eu-north-1';

async function leggi(url: string, chiave: string, bearer = false): Promise<{ stato: number; corpo: unknown }> {
  try {
    const r = await fetch(url, { headers: bearer ? { Authorization: `Bearer ${chiave}` } : { 'x-api-key': chiave } });
    const t = await r.text();
    let corpo: unknown = t.slice(0, 2000);
    try { corpo = JSON.parse(t); } catch { /* testo */ }
    return { stato: r.status, corpo };
  } catch (e) {
    return { stato: 0, corpo: String(e).slice(0, 300) };
  }
}

bedrock.get('/amministrazione/bedrock/controllo', async (c) => {
  if (c.env.AMBIENTE === 'prod' || !amministra(c)) return c.json({ errore: 'Non trovato' }, 404);
  const k = c.env.BEDROCK_API_KEY;
  if (!k) return c.json({ errore: 'Manca il secret BEDROCK_API_KEY in questo ambiente' }, 409);
  const conservazione = Object.fromEntries(await Promise.all(REGION_UE.map(async (r) => {
    const x = await leggi(`https://bedrock-mantle.${r}.api.aws/v1/data_retention`, k);
    return [r, x] as const;
  })));
  const modelli = await leggi(`https://bedrock-mantle.${REGION_PARTENZA}.api.aws/v1/models`, k);
  const elenco = (modelli.corpo as { data?: { id: string }[] } | null)?.data ?? [];
  const claude = elenco.map((m) => m.id).filter((id) => /claude/i.test(id));
  const dettagli = Object.fromEntries(await Promise.all(claude.slice(0, 12).map(async (id) => [id, await leggi(`https://bedrock-mantle.${REGION_PARTENZA}.api.aws/v1/models/${encodeURIComponent(id)}`, k)] as const)));
  /* le Region di destinazione del profilo europeo: API di controllo, con la chiave come Bearer */
  const profili = await leggi(`https://bedrock.${REGION_PARTENZA}.amazonaws.com/inference-profiles?typeEquals=SYSTEM_DEFINED&maxResults=1000`, k, true);
  const ue = ((profili.corpo as { inferenceProfileSummaries?: { inferenceProfileId: string; models?: { modelArn: string }[] }[] } | null)?.inferenceProfileSummaries ?? [])
    .filter((p) => /^eu\..*claude/i.test(p.inferenceProfileId))
    .map((p) => ({ id: p.inferenceProfileId, region: [...new Set((p.models ?? []).map((m) => m.modelArn.split(':')[3]))] }));
  return c.json({
    partenza: REGION_PARTENZA,
    conservazione: Object.fromEntries(Object.entries(conservazione).map(([r, x]) => [r, { stato: x.stato, modo: (x.corpo as { mode?: string } | null)?.mode ?? x.corpo }])),
    modelli: { stato: modelli.stato, claude, dettagli },
    profili_ue: { stato: profili.stato, profili: ue, errore: profili.stato === 200 ? undefined : profili.corpo },
  });
});
