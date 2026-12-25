/*
 * Il consenso della persona assistita (doc 19, blocco 1; migrazione 0035).
 *
 * Una scheda nasce in bozza: si scrive solo l'anagrafica. Diventa attiva quando la persona (o il suo
 * rappresentante legale) dà il consenso, in uno di tre modi:
 *  - otp_email: un codice di 6 cifre alla SUA email (mai a quella di un familiare), come quelli d'accesso;
 *  - firma_grafica: firma col dito sul telefono del familiare, con la persona presente, e foto di un documento;
 *  - account (0067): chi segue SÉ STESSO, con una spunta nella sua scheda. È già entrato con la sua email: nessun altro codice;
 *  - modulo_caricato: Modulo A (persona) o B (rappresentante legale, con estremi e copia della nomina).
 * Ogni consenso lascia una prova che non si modifica: metodo, impronta del testo mostrato e versione, quando,
 * chi l'ha raccolto, impronta HMAC del destinatario del codice, allegati, persone autorizzate col ruolo.
 * Nelle email mai il nome della persona e mai dati sanitari.
 */
import { E_DI_PROVA, inProva } from './prova';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { INFORMATIVA_ASSISTITO, INFORMATIVA_PER_SE, Livello, testoInformativa, testoPerSe } from '@quadro/shared';
import { copiaFile } from './copie';
import type { Contesto } from './env';
import { CODICE_MINUTI, MAX_CODICI_IP_ORA, richiediUtente } from './accesso';
import { provaCodice } from './tentativi';
import { codiceSeiCifre, impronta, nuovoId, sha256, uguali } from './cripto';
import { medicoDiBaseInRubrica } from './medicobase';
import { accessoPersona, leggiJson, primoErrore } from './comuni';
import { inviaEmail } from './email';
import { registra, voceRegistro } from './registro';
import { sha256Byte, tipoDaiByte } from './eventi';
import { conEmail, emailNote, maggiorenneDi, nomePulito } from './permessi';
import { avvisa } from './decisioni';

export const consenso = new Hono<Contesto>();
consenso.use('/persone/:id/consenso', richiediUtente);
consenso.use('/persone/:id/consenso/*', richiediUtente);
/* 0047: una persona inventata non dà permessi. Prima si controlla che chi chiede la segua, così agli altri non si rivela niente */
consenso.use('/persone/:id/consenso/*', async (c, avanti) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere', { anagrafica: true });
  if (acc instanceof Response) return acc;
  if (c.req.method !== 'GET' && await inProva(c.env.DB, acc.spazioId)) return c.json(E_DI_PROVA, 409);
  await avanti();
});

const MAX_CODICI_PERSONA_ORA = 5;
const MINUTO = 60_000;
const iso = (t: number) => new Date(t).toISOString();
/** Foto e PDF arrivano come data URL dentro il JSON: al massimo qualche megabyte. */
const limiteFile = bodyLimit({ maxSize: 12 * 1024 * 1024, onError: (c) => c.json({ errore: 'File troppo grandi: al massimo 8 MB in tutto' }, 413) });

const Autorizzato = z.object({ utente_id: z.string().min(1).max(64), ruolo: Livello });
const Base = z.object({
  versione: z.string().max(64),
  autorizzati: z.array(Autorizzato).min(1).max(20),
  /** esito dei controlli fatti nel browser (trovato / non trovato / diverso) e conferme esplicite del familiare */
  controlli: z.record(z.string().max(40), z.union([z.string().max(200), z.boolean()])).default({}).refine((x) => JSON.stringify(x).length <= 4000, 'Troppe informazioni sui controlli del file'),
});
const Email = z.string().trim().toLowerCase().email('Indirizzo email non valido').max(200);
const DataUrl = z.string().max(11_000_000).regex(/^data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/, 'File non valido');

/** Chi vede già la scheda: è chi la persona autorizza. */
async function membri(db: D1Database, spazioId: string) {
  return (await db.prepare("SELECT m.utente_id, CASE WHEN m.solo_emergenze = 1 THEN 'emergenze' ELSE m.ruolo END AS ruolo, u.nome, u.email FROM membri m JOIN utenti u ON u.id = m.utente_id WHERE m.spazio_id = ? ORDER BY m.aggiunto")
    .bind(spazioId).all<{ utente_id: string; ruolo: Livello; nome: string; email: string }>()).results;
}

/** Controlli comuni: versione del testo, persone autorizzate fra i membri, e chi raccoglie fra loro. */
async function controlla(c: Context<Contesto>, spazioId: string, b: Pick<z.infer<typeof Base>, 'versione' | 'autorizzati'>, versione: string = INFORMATIVA_ASSISTITO.versione): Promise<string | null> {
  if (b.versione !== versione) return 'Il testo dell’informativa è cambiato: ricarica la pagina';
  const m = await membri(c.env.DB, spazioId);
  if (b.autorizzati.some((a) => !m.some((x) => x.utente_id === a.utente_id))) return 'Una delle persone scelte non vede questa scheda';
  /* il permesso dice il vero: chi vede la scheda è fra le persone indicate, con quello che può fare davvero */
  const manca = m.find((x) => !b.autorizzati.some((a) => a.utente_id === x.utente_id));
  if (manca) return `${manca.nome || manca.email} vede già la scheda: tienila fra le persone indicate, o toglile prima l’accesso`;
  if (b.autorizzati.some((a) => m.find((x) => x.utente_id === a.utente_id)!.ruolo !== a.ruolo)) return 'Gli accessi sono cambiati: ricarica la pagina';
  if (new Set(b.autorizzati.map((a) => a.utente_id)).size !== b.autorizzati.length) return 'Una persona è scelta due volte';
  if (!b.autorizzati.some((a) => a.utente_id === c.get('utente').id)) return 'Fra le persone autorizzate ci sei anche tu, che raccogli il permesso';
  return null;
}

function daDataUrl(u: string): Uint8Array {
  const b = atob(u.slice(u.indexOf(',') + 1));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

/** Un file di prova: in R2 sotto la persona, e fra i suoi documenti con il tipo giusto. */
async function salvaProva(c: Context<Contesto>, personaId: string, file: string, tipoDoc: 'consenso' | 'documento_identita', etichetta: string, ammessi: string[]) {
  const byte = daDataUrl(file);
  const tipo = tipoDaiByte(byte);
  if (!tipo || !ammessi.includes(tipo.mime)) throw new ErroreProva(`${etichetta}: tipo di file non ammesso`);
  if (byte.byteLength > 8 * 1024 * 1024) throw new ErroreProva(`${etichetta}: file troppo grande`);
  const id = nuovoId('al');
  const chiave = `persone/${personaId}/allegati/${id}.${tipo.ext}`;
  const dati = byte.buffer.slice(byte.byteOffset, byte.byteOffset + byte.byteLength) as ArrayBuffer;
  const sha = await sha256Byte(dati);
  /* lo stesso identico file già usato come prova per un'altra persona: non vale */
  const gia = await c.env.DB.prepare("SELECT 1 FROM allegati WHERE sha256 = ? AND persona_id <> ? AND tipo_doc IN ('consenso', 'documento_identita') LIMIT 1").bind(sha, personaId).first();
  if (gia) throw new ErroreProva(`${etichetta}: questo file è già stato usato per un'altra persona`);
  await c.env.FILES.put(chiave, dati, { httpMetadata: { contentType: tipo.mime }, customMetadata: { sha256: sha }, sha256: sha });
  await copiaFile(c.env, chiave, dati);
  return {
    id, sha, chiave,
    riga: c.env.DB.prepare(`INSERT INTO allegati (id, persona_id, ordine, tipo_doc, etichetta, data_doc, nome_file, chiave, mime, byte, sha256, caricato)
      VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, personaId, tipoDoc, etichetta, new Date().toISOString().slice(0, 10), `${etichetta}.${tipo.ext}`, chiave, tipo.mime, byte.byteLength, sha, new Date().toISOString()),
  };
}
class ErroreProva extends Error {}

/**
 * L'email di questo consenso può valere come identità della persona (cancellare tutto, «questa scheda è la mia»)?
 * Sì quando nasce il permesso (la scheda è in bozza), se è la stessa già verificata, se a confermarla è la persona della scheda con
 * il suo account, o se non c'è un'altra email già verificata e nessun altro delegato da scavalcare. Altrimenti il consenso vale, ma
 * quell'email no: un delegato non può registrarne una sua e agire al posto della persona.
 */
async function valeComeIdentita(db: D1Database, personaId: string, spazioId: string, io: string, dest: string): Promise<boolean> {
  const p = await db.prepare('SELECT stato, di_utente FROM persone WHERE id = ?').bind(personaId).first<{ stato: string; di_utente: string | null }>();
  if (!p) return false;
  const gia = (await db.prepare("SELECT destinatario_hmac AS d FROM consensi WHERE persona_id = ? AND identita = 1").bind(personaId).all<{ d: string }>()).results;
  if (gia.length) return p.di_utente === io || gia.some((x) => uguali(x.d, dest));
  if (p.stato === 'bozza' || p.di_utente === io) return true;
  return !(await db.prepare("SELECT 1 FROM membri WHERE spazio_id = ? AND ruolo = 'titolare' AND utente_id <> ?").bind(spazioId, io).first());
}

/** Il consenso registrato e la scheda attiva, in una transazione; poi la ricevuta (se c'è un'email). */
export async function registraConsenso(c: Context<Contesto>, acc: { personaId: string; spazioId: string }, p: {
  prova: 'otp_email' | 'firma_grafica' | 'modulo_caricato' | 'dimostrativo' | 'account'; firmatario: 'persona' | 'rappresentante' | 'se_stesso';
  autorizzati: z.infer<typeof Autorizzato>[]; destinatario?: string; allegati: string[]; note?: string; documento_sha256?: string; extra?: D1PreparedStatement[];
  controlli?: Record<string, string | boolean>;
}) {
  const db = c.env.DB;
  const io = c.get('utente');
  const rapp = p.firmatario === 'rappresentante';
  const id = nuovoId('cons');
  const ora = new Date().toISOString();
  const testoSha = await sha256(p.prova === 'account' ? testoPerSe() : testoInformativa(rapp));
  const dest = p.destinatario ? await impronta(c.env.AUTH_SEGRETO ?? '', 'consenso:' + p.destinatario) : '';
  const identita = Boolean(dest) && (p.prova === 'otp_email' || p.prova === 'account') && await valeComeIdentita(db, acc.personaId, acc.spazioId, io.id, dest);
  /* doc 39, punto 4: chi ha compiuto 18 anni dà il suo permesso; da lì decide lui, e i genitori non lo rappresentano più */
  const diciotto = p.firmatario === 'persona' ? await maggiorenneDi(db, acc.personaId) : null;
  await db.batch([
    ...(diciotto ? [
      db.prepare("UPDATE persone SET base_giuridica = 'consenso_interessato' WHERE id = ? AND base_giuridica = 'rappresentante_legale'").bind(acc.personaId),
      db.prepare("UPDATE rappresentanti SET tolto = ? WHERE persona_id = ? AND tipo = 'genitore' AND tolto IS NULL").bind(ora, acc.personaId),
      voceRegistro(db, { utenteId: io.id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'persone/' + acc.personaId, dettaglio: { maggiorenne_dal: diciotto } }),
    ] : []),
    ...(p.extra ?? []),
    db.prepare(`INSERT INTO consensi (id, utente_id, spazio_id, persona_id, tipo, versione_documento, dato, metodo, note, prova, firmatario, testo_sha256, destinatario_hmac, allegati, autorizzati, documento_sha256, controlli, identita)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'app', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, io.id, acc.spazioId, acc.personaId, rapp ? 'rappresentanza' : 'dati_salute', p.prova === 'account' ? INFORMATIVA_PER_SE.versione : INFORMATIVA_ASSISTITO.versione, ora, p.note ?? '', p.prova, p.firmatario,
        testoSha, dest, JSON.stringify(p.allegati), JSON.stringify(p.autorizzati), p.documento_sha256 ?? '', JSON.stringify(p.controlli ?? {}), identita ? 1 : 0),
    db.prepare("UPDATE persone SET stato = 'attiva', consenso_id = ?, modificato = ? WHERE id = ?").bind(id, ora, acc.personaId),
    /* 0044: il medico di base scritto quando la scheda era in bozza entra in rubrica, adesso che c'è */
    ...medicoDiBaseInRubrica(db, acc.personaId, nuovoId('med')),
    voceRegistro(db, { utenteId: io.id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: 'consensi/' + id, dettaglio: { prova: p.prova, firmatario: p.firmatario, ...(dest ? { identita } : {}) } }),
  ]);
  /* un permesso nuovo su una scheda già attiva lo sanno gli altri delegati */
  if (dest && !identita) await avvisa(c.env, acc.spazioId, io.id, true, 'Un permesso nuovo su una scheda che segui',
    'Su una scheda che segui su Quadro Clinico è stato registrato un permesso con un indirizzo email diverso da quello di prima, o con il primo indirizzo.\n\nQuell’indirizzo non può essere usato per cancellare la scheda o prenderne il controllo. Se non ti torna, parlane con chi segue la scheda con te o scrivi a supporto@quadroclinico.it.\n');
  return id;
}

async function leggiProve(db: D1Database, personaId: string) {
  const r = (await db.prepare(`SELECT k.id, k.tipo, k.versione_documento, k.dato, k.revocato, k.prova, k.firmatario, k.testo_sha256, k.allegati, k.autorizzati, k.documento_sha256,
      k.destinatario_hmac <> '' AS con_codice, k.controlli, k.note, u.nome AS raccolto_da_nome, u.email AS raccolto_da_email
    FROM consensi k LEFT JOIN utenti u ON u.id = k.utente_id WHERE k.persona_id = ? AND k.prova <> '' ORDER BY k.dato DESC`).bind(personaId)
    .all<Record<string, unknown>>()).results;
  return r.map((x) => ({ ...x, revocato: (x.revocato as string | null) ?? null, con_codice: Boolean(x.con_codice), allegati: JSON.parse(String(x.allegati)) as string[], autorizzati: JSON.parse(String(x.autorizzati)) as unknown[], controlli: JSON.parse(String(x.controlli)) as Record<string, unknown> }));
}

/* ------------------------------------------------------------------ lettura */
consenso.get('/persone/:id/consenso', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const db = c.env.DB;
  const [p, m, prove] = await Promise.all([
    db.prepare("SELECT p.stato, p.base_giuridica, COALESCE(pa.relazione, '') AS relazione FROM persone p LEFT JOIN parentele pa ON pa.persona_id = p.id AND pa.utente_id = ? WHERE p.id = ?")
      .bind(c.get('utente').id, acc.personaId).first<{ stato: string; base_giuridica: string | null; relazione: string }>(),
    membri(db, acc.spazioId),
    leggiProve(db, acc.personaId),
  ]);
  await registra(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'lettura', risorsa: `persone/${acc.personaId}/consenso` });
  const valido = prove.find((x) => !x.revocato);
  const note = await emailNote(db, c.get('utente').id);
  const delegato = m.some((x) => x.utente_id === c.get('utente').id && x.ruolo === 'titolare');
  const emailDi = new Set(m.filter((x) => note.has(x.utente_id)).map((x) => x.email));
  const vede = (e: string) => delegato || emailDi.has(e);
  return c.json({
    stato: p?.stato ?? 'attiva', base_giuridica: p?.base_giuridica ?? null, relazione: p?.relazione ?? '',
    da_completare: p?.stato === 'attiva' && !valido,
    informativa: { versione: INFORMATIVA_ASSISTITO.versione, sha256: await sha256(testoInformativa(false)), sha256_rappresentante: await sha256(testoInformativa(true)), sha256_per_se: await sha256(testoPerSe()) },
    membri: m.map((x) => ({ utente_id: x.utente_id, ruolo: x.ruolo, io: x.utente_id === c.get('utente').id, ...conEmail(x, vede(x.email)) })),
    prove: prove.map((x) => { const e = (x as Record<string, unknown>).raccolto_da_email; return typeof e === 'string' && !vede(e) ? { ...x, raccolto_da_email: '' } : x; }),
  });
});

/* -------------------------------------------------------- 1 · codice via email */
const RichiestaCodice = Base.extend({ avvisi: z.boolean().default(false), email: Email, firmatario: z.enum(['persona', 'se_stesso']) });
consenso.post('/persone/:id/consenso/codice', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'gestire', { anagrafica: true });
  if (acc instanceof Response) return acc;
  const d = RichiestaCodice.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const errore = await controlla(c, acc.spazioId, d.data);
  if (errore) return c.json({ errore }, 400);
  const env = c.env;
  const io = c.get('utente');
  const { email, firmatario } = d.data;
  /* il codice va alla persona assistita, mai a un familiare; per «sono io», alla propria email */
  const m = await membri(env.DB, acc.spazioId);
  if (firmatario === 'se_stesso') {
    const mio = await env.DB.prepare("SELECT 1 FROM parentele WHERE persona_id = ? AND utente_id = ? AND relazione = 'io'").bind(acc.personaId, io.id).first();
    if (!mio) return c.json({ errore: 'Questa scheda non è la tua: il permesso lo dà la persona' }, 400);
    if (email !== io.email.toLowerCase()) return c.json({ errore: 'Per la tua scheda il codice va alla tua email' }, 400);
  } else if (m.some((x) => x.email.toLowerCase() === email)) {
    return c.json({ errore: 'Serve l’email della persona, non quella di un familiare' }, 400);
  }
  if (!env.RESEND_API_KEY || !env.AUTH_SEGRETO) return c.json({ errore: 'L’invio dei codici non è ancora configurato' }, 503);
  const adesso = Date.now();
  const ipHash = await impronta(env.AUTH_SEGRETO, 'ip:' + (c.req.header('CF-Connecting-IP') ?? ''));
  const dest = await impronta(env.AUTH_SEGRETO, 'consenso:' + email);
  const [perPersona, perIp, perDest, perMe] = await Promise.all([

    env.DB.prepare('SELECT COUNT(*) AS n FROM consenso_codici WHERE persona_id = ? AND creato > ?').bind(acc.personaId, iso(adesso - 60 * MINUTO)).first<{ n: number }>(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM consenso_codici WHERE ip_hash = ? AND creato > ?').bind(ipHash, iso(adesso - 60 * MINUTO)).first<{ n: number }>(),
    /* lo stesso indirizzo, da chiunque glielo mandi, e lo stesso mittente, a chiunque scriva: la posta non si inonda */
    env.DB.prepare('SELECT COUNT(*) AS n FROM consenso_codici WHERE destinatario_hmac = ? AND creato > ?').bind(dest, iso(adesso - 24 * 60 * MINUTO)).first<{ n: number }>(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM consenso_codici WHERE richiesto_da = ? AND creato > ?').bind(io.id, iso(adesso - 24 * 60 * MINUTO)).first<{ n: number }>(),
  ]);
  if ((perPersona?.n ?? 0) >= MAX_CODICI_PERSONA_ORA || (perIp?.n ?? 0) >= MAX_CODICI_IP_ORA || (perDest?.n ?? 0) >= 10 || (perMe?.n ?? 0) >= 30) return c.json({ errore: 'Troppe richieste: riprova fra un po’' }, 429);
  const codice = codiceSeiCifre();
  const id = nuovoId('cc');
  await env.DB.batch([
    env.DB.prepare('UPDATE consenso_codici SET usato = 1 WHERE persona_id = ? AND usato = 0').bind(acc.personaId),
    env.DB.prepare('INSERT INTO consenso_codici (id, persona_id, richiesto_da, destinatario_hmac, codice_hash, dati, ip_hash, creato, scade) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, acc.personaId, io.id, dest, await impronta(env.AUTH_SEGRETO, `${id}:${codice}`), JSON.stringify({ firmatario, autorizzati: d.data.autorizzati, avvisi: d.data.avvisi }), ipHash, iso(adesso), iso(adesso + CODICE_MINUTI * MINUTO)),
  ]);
  const chi = nomePulito(io.nome) || 'Un tuo familiare';
  try {
    await inviaEmail(env.RESEND_API_KEY, env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', {
      a: email,
      oggetto: `Il codice per dare il tuo permesso: ${codice}`,
      testo: firmatario === 'se_stesso'
        ? `Il codice per confermare il consenso sulla tua scheda è ${codice}.\n\nVale ${CODICE_MINUTI} minuti e si può usare una sola volta.\n`
        : `${chi} ti chiede il permesso di tenere in ordine su Quadro Clinico le informazioni sulla tua salute.\n\n` +
          `Se sei d'accordo, dopo aver letto l'informativa sul suo telefono scrivi questo codice: ${codice}\n` +
          `Vale ${CODICE_MINUTI} minuti e si può usare una sola volta.\n\n` +
          `Se non sei d'accordo, o non sai di cosa si tratta, ignora questa email: senza il codice non succede niente.\n`,
    }, env.RISPONDI_A_EMAIL);
  } catch {
    await env.DB.prepare('UPDATE consenso_codici SET usato = 1 WHERE id = ?').bind(id).run();
    return c.json({ errore: 'Non sono riuscito a inviare l’email: riprova' }, 502);
  }
  await registra(env.DB, { utenteId: io.id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'invito', risorsa: 'consenso_codici/' + id, dettaglio: { fase: 'codice_inviato' } });
  return c.json({ ok: true, scade: iso(adesso + CODICE_MINUTI * MINUTO) });
});

const Conferma = z.object({ email: Email, codice: z.string().regex(/^\d{6}$/, 'Il codice ha 6 cifre') });
consenso.post('/persone/:id/consenso/conferma', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'gestire', { anagrafica: true });
  if (acc instanceof Response) return acc;
  const d = Conferma.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const env = c.env;
  if (!env.AUTH_SEGRETO) return c.json({ errore: 'Non configurato' }, 503);
  const r = await env.DB.prepare('SELECT * FROM consenso_codici WHERE persona_id = ? AND usato = 0 AND json_extract(dati, \'$.riconosci\') IS NULL ORDER BY creato DESC LIMIT 1').bind(acc.personaId)
    .first<{ id: string; destinatario_hmac: string; codice_hash: string; dati: string; scade: string; tentativi: number }>();
  const dest = await impronta(env.AUTH_SEGRETO, 'consenso:' + d.data.email);
  if (!r || r.scade < iso(Date.now()) || r.destinatario_hmac !== dest) return c.json({ errore: 'Codice scaduto o non valido: chiedine un altro' }, 400);
  const segreto = env.AUTH_SEGRETO;
  const esito = await provaCodice(env.DB, 'consenso_codici', r.id, async () => uguali(await impronta(segreto, `${r.id}:${d.data.codice}`), r.codice_hash));
  if (esito !== 'giusto') return c.json({ errore: esito === 'finito' ? 'Troppi tentativi: chiedi un altro codice' : 'Codice sbagliato' }, 400);
  const dati = JSON.parse(r.dati) as { firmatario: 'persona' | 'se_stesso'; autorizzati: z.infer<typeof Autorizzato>[]; avvisi?: boolean };
  /* chi è autorizzato potrebbe non essere più nella famiglia: si ricontrolla */
  const err = await controlla(c, acc.spazioId, { versione: INFORMATIVA_ASSISTITO.versione, autorizzati: dati.autorizzati });
  if (err) return c.json({ errore: err }, 400);
  const id = await registraConsenso(c, acc, { prova: 'otp_email', firmatario: dati.firmatario, autorizzati: dati.autorizzati, destinatario: d.data.email, allegati: [],
    extra: [
      /* la sua email resta solo se vuole sapere chi entra; è quella appena verificata col codice */
      env.DB.prepare('UPDATE persone SET email_avvisi = ? WHERE id = ?').bind(dati.avvisi && dati.firmatario === 'persona' ? d.data.email : '', acc.personaId)] });
  /* la ricevuta alla persona: cosa ha accettato, versione, data, come revocare. Senza nome e senza dati sanitari. */
  if (env.RESEND_API_KEY) {
    try {
      await inviaEmail(env.RESEND_API_KEY, env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', {
        a: d.data.email,
        oggetto: 'Ricevuta del tuo permesso su Quadro Clinico',
        testo: `Hai dato il permesso di conservare e organizzare su Quadro Clinico le informazioni sulla tua salute, ` +
          `visibili solo alle persone che hai scelto (${dati.autorizzati.length}).\n\n` +
          `Testo accettato: informativa per la persona assistita, versione ${INFORMATIVA_ASSISTITO.versione}.\n` +
          `Data: ${new Date().toLocaleString('it-IT', { timeZone: 'Europe/Rome' })}.\n\n` +
          `Puoi cambiare idea quando vuoi: puoi chiedere di vedere tutto, di togliere qualcuno o di cancellare tutto, ` +
          `dicendolo al tuo familiare o scrivendo a supporto@quadroclinico.it.\n`,
      }, env.RISPONDI_A_EMAIL);
    } catch { /* il consenso resta registrato */ }
  }
  return c.json({ id, prove: await leggiProve(env.DB, acc.personaId) }, 201);
});

/* ------------------------------------------ la propria scheda (0067): una spunta */
const Mio = Base.pick({ versione: true, autorizzati: true }).extend({ acconsento: z.literal(true, { error: 'Per continuare serve la tua spunta' }) });
consenso.post('/persone/:id/consenso/mio', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'gestire', { anagrafica: true });
  if (acc instanceof Response) return acc;
  const d = Mio.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const io = c.get('utente');
  if (!(await c.env.DB.prepare('SELECT 1 FROM persone WHERE id = ? AND di_utente = ?').bind(acc.personaId, io.id).first())) return c.json({ errore: 'Questa scheda non è la tua: il permesso lo dà la persona' }, 403);
  const errore = await controlla(c, acc.spazioId, d.data, INFORMATIVA_PER_SE.versione);
  if (errore) return c.json({ errore }, 400);
  if (!c.env.AUTH_SEGRETO) return c.json({ errore: 'Non configurato' }, 503);
  /* due tocchi insieme: un consenso solo */
  if (await c.env.DB.prepare("SELECT 1 FROM consensi k JOIN persone p ON p.id = k.persona_id WHERE k.persona_id = ? AND p.stato = 'attiva' AND k.prova <> '' AND k.revocato IS NULL AND k.versione_documento = ?")
    .bind(acc.personaId, INFORMATIVA_PER_SE.versione).first()) return c.json({ errore: 'La tua scheda è già attiva' }, 409);
  /* l'email dell'account è già stata verificata entrando: vale come sua identità, come prima col codice (cancellare tutto da sé) */
  const id = await registraConsenso(c, acc, { prova: 'account', firmatario: 'se_stesso', autorizzati: d.data.autorizzati, destinatario: io.email.toLowerCase(), allegati: [], controlli: { acconsento: true } });
  return c.json({ id, prove: await leggiProve(c.env.DB, acc.personaId) }, 201);
});

/* ---------------------------------------------------------- 2 · firma col dito */
const Firma = Base.extend({ firma: DataUrl, documento: DataUrl });
consenso.post('/persone/:id/consenso/firma', limiteFile, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'gestire', { anagrafica: true });
  if (acc instanceof Response) return acc;
  const d = Firma.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const errore = await controlla(c, acc.spazioId, d.data);
  if (errore) return c.json({ errore }, 400);
  if (d.data.controlli.persona_presente !== true) return c.json({ errore: 'Conferma che la persona era presente e ha firmato lei' }, 400);
  const salvati: { chiave: string }[] = [];
  try {
    const f = await salvaProva(c, acc.personaId, d.data.firma, 'consenso', 'Firma del consenso', ['image/png']); salvati.push(f);
    const doc = await salvaProva(c, acc.personaId, d.data.documento, 'documento_identita', 'Documento d’identità per il consenso', ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']); salvati.push(doc);
    const id = await registraConsenso(c, acc, { prova: 'firma_grafica', firmatario: 'persona', autorizzati: d.data.autorizzati, allegati: [f.id, doc.id], extra: [f.riga, doc.riga], controlli: d.data.controlli });
    salvati.length = 0;   // registrato: da qui in poi i file sono la prova, un errore dopo non li toglie
    return c.json({ id, prove: await leggiProve(c.env.DB, acc.personaId) }, 201);
  } catch (e) {
    for (const s of salvati) await c.env.FILES.delete(s.chiave);
    if (e instanceof ErroreProva) return c.json({ errore: e.message }, 400);
    throw e;
  }
});

/* -------------------------------------------------------- 3 · modulo caricato */
const Modulo = Base.extend({ modello: z.enum(['A', 'B']), modulo: DataUrl, estremi: z.string().trim().max(500).default(''), provvedimento: DataUrl.optional(), genitore: z.boolean().default(false) });
consenso.post('/persone/:id/consenso/modulo', limiteFile, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'gestire', { anagrafica: true });
  if (acc instanceof Response) return acc;
  const d = Modulo.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const errore = await controlla(c, acc.spazioId, d.data);
  if (errore) return c.json({ errore }, 400);
  const b = d.data;
  if (b.controlli.firmato !== true) return c.json({ errore: 'Conferma che il modulo è firmato e compilato' }, 400);
  if (b.modello === 'B' && await maggiorenneDi(c.env.DB, acc.personaId)) return c.json({ errore: 'Ha compiuto 18 anni: il permesso ora lo dà lei o lui (Modulo A, codice o firma)' }, 409);
  if (b.modello === 'B' && !b.genitore && (b.estremi.length < 5 || !b.provvedimento)) return c.json({ errore: 'Per il Modulo B servono gli estremi della nomina e la copia del provvedimento' }, 400);
  const salvati: { chiave: string }[] = [];
  try {
    const ammessi = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'];
    const mod = await salvaProva(c, acc.personaId, b.modulo, 'consenso', `Modulo ${b.modello} firmato`, ammessi); salvati.push(mod);
    const prov = b.provvedimento ? await salvaProva(c, acc.personaId, b.provvedimento, 'consenso', 'Provvedimento di nomina', ammessi) : null;
    if (prov) salvati.push(prov);
    const id = await registraConsenso(c, acc, { prova: 'modulo_caricato', firmatario: b.modello === 'B' ? 'rappresentante' : 'persona', autorizzati: b.autorizzati,
      allegati: [mod.id, ...(prov ? [prov.id] : [])], note: b.estremi, documento_sha256: mod.sha, extra: [mod.riga, ...(prov ? [prov.riga] : [])], controlli: b.controlli });
    salvati.length = 0;   // registrato: da qui in poi i file sono la prova, un errore dopo non li toglie
    return c.json({ id, prove: await leggiProve(c.env.DB, acc.personaId) }, 201);
  } catch (e) {
    for (const s of salvati) await c.env.FILES.delete(s.chiave);
    if (e instanceof ErroreProva) return c.json({ errore: e.message }, 400);
    throw e;
  }
});

/* --------------------------- il documento leggibile (PDF fatto nel browser), una volta sola */
consenso.post('/persone/:id/consenso/:cid/documento', limiteFile, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'gestire', { anagrafica: true });
  if (acc instanceof Response) return acc;
  const d = z.object({ pdf: DataUrl }).safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const k = await c.env.DB.prepare("SELECT id, allegati, documento_sha256, prova FROM consensi WHERE id = ? AND persona_id = ?").bind(c.req.param('cid'), acc.personaId)
    .first<{ id: string; allegati: string; documento_sha256: string; prova: string }>();
  if (!k || !['otp_email', 'firma_grafica', 'account'].includes(k.prova)) return c.json({ errore: 'Consenso non trovato' }, 404);
  if (k.documento_sha256) return c.json({ errore: 'Il documento di questo consenso c’è già' }, 409);
  try {
    const doc = await salvaProva(c, acc.personaId, d.data.pdf, 'consenso', 'Consenso firmato', ['application/pdf']);
    await c.env.DB.batch([doc.riga,
      /* solo il completamento del documento: il resto della prova non cambia */
      c.env.DB.prepare("UPDATE consensi SET documento_sha256 = ?, allegati = ? WHERE id = ? AND documento_sha256 = ''").bind(doc.sha, JSON.stringify([...JSON.parse(k.allegati) as string[], doc.id]), k.id)]);
    return c.json({ prove: await leggiProve(c.env.DB, acc.personaId) }, 201);
  } catch (e) {
    if (e instanceof ErroreProva) return c.json({ errore: e.message }, 400);
    throw e;
  }
});

/* ------------------------------ fuori da produzione: il profilo dimostrativo ha un consenso finto */
consenso.post('/persone/:id/consenso/dimostrativo', async (c) => {
  if (c.env.AMBIENTE === 'prod') return c.json({ errore: 'Non disponibile' }, 404);
  const acc = await accessoPersona(c, c.req.param('id'), 'gestire', { anagrafica: true });
  if (acc instanceof Response) return acc;
  const id = await registraConsenso(c, acc, { prova: 'dimostrativo', firmatario: 'persona', autorizzati: [{ utente_id: c.get('utente').id, ruolo: 'titolare' }], allegati: [] });
  return c.json({ id }, 201);
});
