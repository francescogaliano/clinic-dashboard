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
/** Le Region del profilo europeo di Claude (lette dal profilo il 15/12/2026): la conservazione dev'essere `none` in tutte. */
export const REGION_PROFILO_UE = ['eu-north-1', 'eu-west-3', 'eu-south-1', 'eu-south-2', 'eu-west-1', 'eu-central-1'] as const;
export const MODELLO_PROVA = 'eu.anthropic.claude-haiku-5-5';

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
  /* bedrock-runtime (Converse) ha la sua impostazione, quella della console (Settings → Data retention): API di controllo */
  const runtime = Object.fromEntries(await Promise.all(REGION_PROFILO_UE.map(async (r) => {
    const x = await leggi(`https://bedrock.${r}.amazonaws.com/data-retention`, k, true);
    const corpo = x.corpo as { mode?: string; dataRetentionMode?: string } | null;
    return [r, { stato: x.stato, modo: corpo?.mode ?? corpo?.dataRetentionMode ?? x.corpo }] as const;
  })));
  const tuttoNone = Object.values(runtime).every((x) => x.modo === 'none');
  /* una sola chiamata di prova, senza dati di nessuno, e solo se la conservazione è zero ovunque */
  let prova: unknown = 'non fatta: la conservazione non è «none» in tutte le Region del profilo';
  if (tuttoNone) {
    try {
      const r = await fetch(`https://bedrock-runtime.${REGION_PARTENZA}.amazonaws.com/model/${encodeURIComponent(MODELLO_PROVA)}/converse`, {
        method: 'POST', headers: { Authorization: `Bearer ${k}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: [{ text: 'Rispondi solo con la parola: pronto' }] }], inferenceConfig: { maxTokens: 10 } }),
      });
      const t = await r.text();
      prova = { stato: r.status, corpo: t.slice(0, 800) };
    } catch (e) { prova = String(e).slice(0, 300); }
  }
  return c.json({
    partenza: REGION_PARTENZA,
    runtime_conservazione: runtime,
    prova_converse: prova,
    conservazione: Object.fromEntries(Object.entries(conservazione).map(([r, x]) => [r, { stato: x.stato, modo: (x.corpo as { mode?: string } | null)?.mode ?? x.corpo }])),
    modelli: { stato: modelli.stato, claude, dettagli },
    profili_ue: { stato: profili.stato, profili: ue, errore: profili.stato === 200 ? undefined : profili.corpo },
  });
});

/** Imposta la conservazione zero (`none`) per bedrock-runtime e bedrock-mantle in tutte le Region del profilo UE.
 *  Solo amministratori, mai in prod; tocca solo la configurazione dell'account AWS, nessun dato. */
bedrock.post('/amministrazione/bedrock/conservazione-zero', async (c) => {
  if (c.env.AMBIENTE === 'prod' || !amministra(c)) return c.json({ errore: 'Non trovato' }, 404);
  const k = c.env.BEDROCK_API_KEY;
  if (!k) return c.json({ errore: 'Manca il secret BEDROCK_API_KEY in questo ambiente' }, 409);
  const metti = async (url: string, headers: Record<string, string>) => {
    try {
      const r = await fetch(url, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'none' }) });
      return { stato: r.status, corpo: (await r.text()).slice(0, 400) };
    } catch (e) { return { stato: 0, corpo: String(e).slice(0, 200) }; }
  };
  const esito = Object.fromEntries(await Promise.all(REGION_PROFILO_UE.map(async (r) => [r, {
    runtime: await metti(`https://bedrock.${r}.amazonaws.com/data-retention`, { Authorization: `Bearer ${k}` }),
    mantle: await metti(`https://bedrock-mantle.${r}.api.aws/v1/data_retention`, { 'x-api-key': k }),
  }] as const)));
  return c.json(esito);
});

/** Diagnosi dell'accesso ai modelli (senza dati di nessuno): disponibilità per l'account e una frase di prova
 *  su alcuni modelli, per capire se il blocco è su Claude nuovo, su tutti i Claude o su tutto Bedrock. */
const DA_PROVARE = [
  ['anthropic.claude-haiku-5-5', 'eu.anthropic.claude-haiku-5-5'],
  ['anthropic.claude-sonnet-5-5', 'eu.anthropic.claude-sonnet-5-5'],
  ['anthropic.claude-haiku-4-5-20251001-v1:0', 'eu.anthropic.claude-haiku-4-5-20251001-v1:0'],
  ['anthropic.claude-sonnet-4-5-20250929-v1:0', 'eu.anthropic.claude-sonnet-4-5-20250929-v1:0'],
  ['amazon.nova-lite-v1:0', 'eu.amazon.nova-lite-v1:0'],
] as const;
bedrock.get('/amministrazione/bedrock/diagnosi', async (c) => {
  if (c.env.AMBIENTE === 'prod' || !amministra(c)) return c.json({ errore: 'Non trovato' }, 404);
  const k = c.env.BEDROCK_API_KEY;
  if (!k) return c.json({ errore: 'Manca il secret BEDROCK_API_KEY in questo ambiente' }, 409);
  /* stessa garanzia della prova: si chiama solo se la conservazione è zero in tutte le Region del profilo */
  const modi = await Promise.all(REGION_PROFILO_UE.map(async (r) => ((await leggi(`https://bedrock.${r}.amazonaws.com/data-retention`, k, true)).corpo as { mode?: string } | null)?.mode));
  const sicuro = modi.every((m) => m === 'none');
  const esiti = await Promise.all(DA_PROVARE.map(async ([modello, profilo]) => {
    const disponibilita = await leggi(`https://bedrock.${REGION_PARTENZA}.amazonaws.com/foundation-model-availability/${encodeURIComponent(modello)}`, k, true);
    let prova: unknown = 'non fatta: conservazione non zero ovunque';
    if (sicuro) {
      try {
        const r = await fetch(`https://bedrock-runtime.${REGION_PARTENZA}.amazonaws.com/model/${encodeURIComponent(profilo)}/converse`, {
          method: 'POST', headers: { Authorization: `Bearer ${k}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: [{ role: 'user', content: [{ text: 'Rispondi solo con la parola: pronto' }] }], inferenceConfig: { maxTokens: 10 } }),
        });
        prova = { stato: r.status, corpo: (await r.text()).slice(0, 300) };
      } catch (e) { prova = String(e).slice(0, 200); }
    }
    return { modello, profilo, disponibilita, prova };
  }));
  return c.json({ conservazione_zero_ovunque: sicuro, esiti });
});

/** Il modulo d'uso di Anthropic (first time use), che la console nuova non mostra: lo stesso dati, via API.
 *  Solo amministratori, mai in prod; nessun dato di persone. */
bedrock.post('/amministrazione/bedrock/modulo-anthropic', async (c) => {
  if (c.env.AMBIENTE === 'prod' || !amministra(c)) return c.json({ errore: 'Non trovato' }, 404);
  const k = c.env.BEDROCK_API_KEY;
  if (!k) return c.json({ errore: 'Manca il secret BEDROCK_API_KEY in questo ambiente' }, 409);
  const modulo = {
    companyName: 'Quadro Clinico (Francesco Galiano)',
    companyWebsite: 'https://www.quadroclinico.it',
    intendedUsers: '1',
    industryOption: 'Healthcare',
    otherIndustryOption: '',
    useCases: 'Family health record app for caregivers in Italy. The model transcribes medical documents (lab reports, visit letters, prescriptions) into structured fields that the user reviews and confirms before saving. No diagnosis or clinical advice. Patient identifiers are removed before sending; data retention is set to none and processing stays in EU regions.',
  };
  const formData = btoa(unescape(encodeURIComponent(JSON.stringify(modulo))));
  const r = await fetch(`https://bedrock.${REGION_PARTENZA}.amazonaws.com/use-case-for-model-access`, {
    method: 'POST', headers: { Authorization: `Bearer ${k}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ formData }),
  }).catch((e) => new Response(String(e), { status: 599 }));
  return c.json({ stato: r.status, corpo: (await r.text()).slice(0, 600) });
});
