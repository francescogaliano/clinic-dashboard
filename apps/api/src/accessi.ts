/*
 * Chi vede quale scheda (0049, doc 31). La famiglia è un'etichetta: dice chi c'è, non dà poteri e non apre niente.
 * Ogni scheda ha la sua lista: di chi è (la persona, se ha un account), i delegati, chi aiuta, chi guarda, chi vede solo le emergenze.
 * - il delegato dà e toglie accessi senza un altro permesso della persona (il testo del permesso lo dice);
 * - fra delegati resta la regola di sempre: togliere un ALTRO delegato è una richiesta (conferma e 7 giorni);
 * - la persona, quando è riconosciuta, decide su tutti e subito;
 * - chi non vede una scheda non la trova in nessun elenco e riceve 404, anche se è in famiglia.
 */
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import {
  AccettaInvito, CambiaAccesso, cureInCorso, InvitoSchede, NuovoRappresentante, maggiorenneDal, RinominaSpazio, FamiglieDellaScheda, VERSIONI_CON_DELEGA, inversa, leggiCodiceFiscale,
  type Emergenza, type Famiglia, type InvitoCreato, type Livello, type SchedaInFamiglia, type Sesso,
} from '@quadro/shared';
import type { Contesto, Env } from './env';
import { richiediUtente } from './accesso';
import { soloAmministra } from './porta';
import { eliminaPersona } from './cancellazioni';
import { NON_TROVATO, leggiJson, oggiRoma, primoErrore } from './comuni';
import { casuale, codiceSeiCifre, impronta, nuovoId, sha256, uguali } from './cripto';
import { provaCodice } from './tentativi';
import { avvisa, chiSei, nuovaRichiesta, Prova, richiestaApertaNelloSpazio } from './decisioni';
import { inviaEmail } from './email';
import { caricaFarmaci } from './farmaci';
import { conEmail, decideLei, eRappresentante, farEntrare, maggiorenneDi, permessoVivo, type FarEntrare } from './permessi';
import { dopo } from './dopo';
import { E_DI_PROVA, famigliaInProva, inProva } from './prova';
import { registra, voceRegistro } from './registro';
import { rispostaSospesa, sospesa, type Sospesa } from './sospensioni';
import { motivoAccountNonValido } from './spazi';

export const INVITO_GIORNI = 7;
const GIORNO = 86_400_000;
const CODICE_MINUTI = 15;
const MAX_PROVE_ORA = 5;
export const MAX_INVITI_GIORNO = 40;
export const MAX_INVITI_EMAIL_GIORNO = 5;
const MAX_DECISIONI_GIORNO = 20;
const iso = (t = Date.now()) => new Date(t).toISOString();

export const accessi = new Hono<Contesto>();
for (const p of ['/famiglie', '/famiglie/*', '/inviti', '/inviti/*', '/richieste/*', '/scheda-mia', '/scheda-mia/*', '/persone/:id/accessi/*', '/persone/:id/delega',
  '/persone/:id/famiglie', '/persone/:id/emergenza', '/persone/:id/rappresentanti', '/persone/:id/rappresentanti/*', '/amministrazione/riconosci', '/amministrazione/rappresentanti/togli']) {
  accessi.use(p, bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ errore: 'Richiesta troppo grande' }, 413) }));
  accessi.use(p, richiediUtente);
}
for (const p of ['/amministrazione/riconosci', '/amministrazione/rappresentanti/togli']) accessi.use(p, soloAmministra);
/* 0059: il rappresentante decide dal link, senza account: niente richiediUtente, solo il limite */
accessi.use('/decidi/*', bodyLimit({ maxSize: 4 * 1024, onError: (c) => c.json({ errore: 'Richiesta troppo grande' }, 413) }));

/* ============================================================ aiuti */

const RUOLI_BLOCCATI = { errore: 'C’è una richiesta in corso su questa scheda: gli accessi si cambiano quando è chiusa' };
const SERVE_PERMESSO = { errore: 'Il permesso dato finora non parla di far entrare altre persone: chiedi una volta il permesso aggiornato, poi decidi tu', serve_permesso: true };
const DECIDE_LEI = { errore: 'Su questa scheda decide la persona: chiedile di far entrare lei chi serve' };

const livelloDi = (m: { ruolo: string; solo_emergenze: number }) => (m.solo_emergenze ? 'emergenze' : m.ruolo) as Livello;
const colonne = (l: Livello) => (l === 'emergenze' ? (['lettore', 1] as const) : ([l, 0] as const));
const PESO: Record<Livello, number> = { emergenze: 1, lettore: 2, caregiver: 3, titolare: 4 };

type Scheda = { id: string; spazio_id: string; di_utente: string | null; delega_libera: number; stato: string; base_giuridica: string | null; email_avvisi: string };
const scheda = (db: D1Database, id: string) =>
  db.prepare(`SELECT p.id, p.spazio_id, p.di_utente, p.delega_libera, p.stato, p.base_giuridica, p.email_avvisi FROM persone p WHERE p.id = ?`).bind(id).first<Scheda>();
const accesso = async (db: D1Database, spazioId: string, utenteId: string): Promise<Livello | null> => {
  const m = await db.prepare('SELECT ruolo, solo_emergenze FROM membri WHERE spazio_id = ? AND utente_id = ?').bind(spazioId, utenteId).first<{ ruolo: string; solo_emergenze: number }>();
  return m ? livelloDi(m) : null;
};
const inFamiglia = async (db: D1Database, famigliaId: string, utenteId: string) =>
  Boolean(await db.prepare('SELECT 1 FROM famiglie_membri WHERE famiglia_id = ? AND utente_id = ?').bind(famigliaId, utenteId).first());

/** Una famiglia in cui sta la scheda e di cui fanno parte tutti e due: senza, chi non vede la scheda si invita. */
const insieme = async (db: D1Database, spazioId: string, a: string, b: string) => Boolean(await db.prepare(`SELECT 1 FROM spazi_famiglie x JOIN famiglie_membri m ON m.famiglia_id = x.famiglia_id AND m.utente_id = ?
    JOIN famiglie_membri n ON n.famiglia_id = x.famiglia_id AND n.utente_id = ? WHERE x.spazio_id = ? LIMIT 1`).bind(a, b, spazioId).first());

const dai = (db: D1Database, spazioId: string, utenteId: string, l: Livello, da: string | null) => {
  const [ruolo, em] = colonne(l);
  return db.prepare(`INSERT INTO membri (spazio_id, utente_id, ruolo, solo_emergenze, aggiunto, aggiunto_da, titolare_dal) VALUES (?1, ?2, ?3, ?4, ?5, ?6, CASE WHEN ?3 = 'titolare' THEN ?5 END)
    ON CONFLICT (spazio_id, utente_id) DO UPDATE SET ruolo = excluded.ruolo, solo_emergenze = excluded.solo_emergenze,
      aggiunto_da = CASE WHEN excluded.ruolo = 'titolare' THEN excluded.aggiunto_da ELSE membri.aggiunto_da END,
      titolare_dal = CASE WHEN excluded.ruolo = 'titolare' THEN COALESCE(membri.titolare_dal, excluded.titolare_dal) END`)
    .bind(spazioId, utenteId, ruolo, em, iso(), da);
};
const entraInFamiglia = (db: D1Database, famigliaId: string | null, utenteId: string) => (famigliaId
  ? [db.prepare('INSERT INTO famiglie_membri (famiglia_id, utente_id, aggiunto) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').bind(famigliaId, utenteId, iso())] : []);

async function email(env: Env, a: string, oggetto: string, testo: string) {
  if (!env.RESEND_API_KEY || !a) return;
  try { await inviaEmail(env.RESEND_API_KEY, env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', { a, oggetto, testo }, env.RISPONDI_A_EMAIL); } catch { /* la decisione è già registrata */ }
}

/** Qualcuno è entrato in una scheda: lo sanno i delegati, la persona (se ha un account o ha lasciato l'email) e chi è entrato. Mai nomi della persona. */
async function avvisaIngresso(env: Env, s: Scheda, chiAgisce: string, nuovo: string) {
  await avvisa(env, s.spazio_id, chiAgisce, true, 'Qualcuno è entrato in una scheda che segui',
    'In una scheda che segui su Quadro Clinico è entrata una persona nuova, o è cambiato quello che può fare.\n\nPuoi vedere chi è in «Famiglie, persone e inviti», alla voce «chi la vede».\n', nuovo);
  if (s.email_avvisi && !s.di_utente) {
    await email(env, s.email_avvisi, 'Qualcuno è entrato nella tua scheda',
      'Chi ti segue su Quadro Clinico ha fatto entrare un’altra persona nella tua scheda.\n\nPer sapere chi è, chiedilo a chi ti segue o rispondi a questa email. Puoi togliere chiunque quando vuoi.\n' +
      'Ricevi questo avviso perché hai lasciato la tua email quando hai dato il permesso: se non lo vuoi più, rispondi e lo togliamo.\n');
  }
  const u = await env.DB.prepare("SELECT email FROM utenti WHERE id = ? AND stato = 'attivo'").bind(nuovo).first<{ email: string }>();
  if (u && nuovo !== chiAgisce) await email(env, u.email, 'Ti hanno dato accesso a una scheda su Quadro Clinico', 'Su Quadro Clinico puoi vedere una scheda in più, o fare qualcosa in più su una che vedevi già. La trovi aprendo l’app.\n');
}

/** L'utente È la persona della scheda: da adesso decide su tutti. Ritorna un errore da mostrare, o null se è fatto. */
async function diventaTitolare(env: Env, s: Scheda, utenteId: string, da: string | null, come: string): Promise<string | null> {
  const db = env.DB;
  if (s.di_utente) return 'Questa scheda ha già il suo titolare';
  if (s.base_giuridica === 'rappresentante_legale') return 'Per questa scheda decide un rappresentante legale: scrivici, la guardiamo insieme';
  if (await inProva(db, s.spazio_id)) return E_DI_PROVA.errore;
  const altra = await db.prepare(`SELECT p.id, p.stato, p.spazio_id, (p.di_utente = ?2 OR (SELECT COUNT(*) FROM membri m WHERE m.spazio_id = p.spazio_id AND m.utente_id = ?2 AND m.ruolo = 'titolare')
      AND NOT EXISTS (SELECT 1 FROM membri m WHERE m.spazio_id = p.spazio_id AND m.utente_id <> ?2)) AS sua FROM persone p WHERE p.id <> ?1 AND (p.di_utente = ?2
      OR EXISTS (SELECT 1 FROM parentele pa WHERE pa.persona_id = p.id AND pa.utente_id = ?2 AND pa.relazione = 'io'))`).bind(s.id, utenteId).first<{ id: string; stato: string; spazio_id: string; sua: number | null }>();
  /* una bozza ha solo l'anagrafica: quella che si era aperto da sé lascia il posto alla sua vera scheda */
  if (altra && altra.sua && altra.stato !== 'bozza') return 'C’è già una scheda tua con dei dati: scrivici, le mettiamo insieme senza perdere niente';
  /* prima si prende la scheda, da soli: se intanto l'ha presa un altro non succede nient'altro, nemmeno l'accesso */
  if (altra?.sua) await db.prepare('UPDATE persone SET di_utente = NULL WHERE id = ? AND di_utente = ?').bind(altra.id, utenteId).run();
  const presa = await db.prepare('UPDATE persone SET di_utente = ? WHERE id = ? AND di_utente IS NULL').bind(utenteId, s.id).run();
  if (!presa.meta.changes) return 'Questa scheda ha già il suo titolare';
  /* la scheda di un altro su cui aveva scritto «sono io» non è sua: si toglie solo quella parola, mai la scheda */
  if (altra?.sua) await eliminaPersona(env, altra.id, utenteId, altra.spazio_id, 'sostituita dalla scheda riconosciuta');
  else if (altra) await db.prepare("DELETE FROM parentele WHERE persona_id = ? AND utente_id = ? AND relazione = 'io'").bind(altra.id, utenteId).run();
  await db.batch([
    dai(db, s.spazio_id, utenteId, 'titolare', da),
    // «sono io» lo scrive ognuno da sé: se qualcun altro l'aveva indicato su questa scheda, non vale più
    db.prepare("DELETE FROM parentele WHERE persona_id = ? AND (utente_id = ? OR relazione = 'io')").bind(s.id, utenteId),
    db.prepare("INSERT INTO parentele (persona_id, utente_id, relazione, inversa) VALUES (?, ?, 'io', 'io')").bind(s.id, utenteId),
    db.prepare('DELETE FROM richieste_accesso WHERE persona_id = ? AND utente_id = ?').bind(s.id, utenteId),
    // un'eliminazione chiesta da altri si ferma: adesso decide lei
    db.prepare("UPDATE richieste_gestione SET stato = 'fermata', chiuso_da = ?, chiuso = ? WHERE persona_id = ? AND tipo = 'elimina_persona' AND stato IN ('attesa_conferma','in_attesa')").bind(utenteId, iso(), s.id),
    voceRegistro(db, { utenteId, spazioId: s.spazio_id, personaId: s.id, azione: 'modifica', risorsa: `persone/${s.id}/accessi`, dettaglio: { titolare: true, come } }),
  ]);
  /* chi ha lasciato la sua email per sapere chi entra lo sa anche adesso: se non è stata lei, se ne accorge */
  if (s.email_avvisi) await email(env, s.email_avvisi, 'La tua scheda su Quadro Clinico adesso ha un account',
    'Qualcuno è stato riconosciuto come la persona della scheda che ti riguarda su Quadro Clinico, e può decidere chi la vede.\n\nSe sei stato tu, non devi fare niente. Se non sei stato tu, rispondi subito a questa email: blocchiamo la scheda e controlliamo.\n');
  await avvisa(env, s.spazio_id, utenteId, true, 'La persona che segui adesso ha il suo account',
    'Una persona che segui su Quadro Clinico è entrata con il suo account: la scheda è sua e da adesso decide lei chi la vede. Tu continui a vederla come prima, finché lei vuole.\n');
  return null;
}

/**
 * La persona ha già dato il permesso con una sua email? Allora un delegato può riconoscerla solo con quella: se no farebbe entrare
 * un indirizzo suo al posto della persona. Con un'altra email decide chi amministra, visto un documento.
 */
async function altraEmail(env: Env, personaId: string, posta: string): Promise<boolean> {
  const k = (await env.DB.prepare('SELECT destinatario_hmac AS d FROM consensi WHERE persona_id = ? AND identita = 1 AND revocato IS NULL').bind(personaId).all<{ d: string }>()).results;
  if (!k.length || !env.AUTH_SEGRETO) return false;
  const mia = await impronta(env.AUTH_SEGRETO, 'consenso:' + posta.toLowerCase());
  return !k.some((x) => uguali(x.d, mia));
}
const ALTRA_EMAIL = { errore: 'Ha dato il permesso con un’altra email: usa quella. Se non la usa più, scrivi a supporto@quadroclinico.it' };

/** Quanti inviti ha mandato oggi questo utente, e quanti ne ha ricevuti questo indirizzo: la posta non si inonda. */
async function troppiInviti(db: D1Database, utenteId: string, posta: string): Promise<boolean> {
  const da = iso(Date.now() - GIORNO);
  const [miei, suoi] = await db.batch([
    db.prepare('SELECT COUNT(*) AS n FROM inviti WHERE creato_da = ? AND creato > ?').bind(utenteId, da),
    db.prepare('SELECT COUNT(*) AS n FROM inviti WHERE email = ? AND creato > ?').bind(posta, da),
  ]);
  return (miei!.results[0] as { n: number }).n >= MAX_INVITI_GIORNO || (suoi!.results[0] as { n: number }).n >= MAX_INVITI_EMAIL_GIORNO;
}
const TROPPI_INVITI = { errore: 'Troppi inviti per oggi: riprova domani' };

/* ============================================================ famiglie */

accessi.get('/famiglie', async (c) => {
  const io = c.get('utente');
  const db = c.env.DB;
  const ora = iso();
  const MIE = 'SELECT spazio_id FROM membri WHERE utente_id = ?1';
  const PIENE = `${MIE} AND solo_emergenze = 0`;
  const [fam, famM, eti, pers, mem, par, inv, invS, ric, rapR] = await db.batch([
    db.prepare('SELECT f.id, f.nome FROM famiglie f JOIN famiglie_membri m ON m.famiglia_id = f.id AND m.utente_id = ?1 ORDER BY f.creato').bind(io.id),
    db.prepare(`SELECT m.famiglia_id, u.id AS utente_id, u.nome, u.email FROM famiglie_membri m JOIN utenti u ON u.id = m.utente_id
      WHERE m.famiglia_id IN (SELECT famiglia_id FROM famiglie_membri WHERE utente_id = ?1) ORDER BY m.aggiunto`).bind(io.id),
    db.prepare('SELECT x.spazio_id, x.famiglia_id FROM spazi_famiglie x JOIN famiglie_membri m ON m.famiglia_id = x.famiglia_id AND m.utente_id = ?1').bind(io.id),
    db.prepare(`SELECT p.id, p.spazio_id, s.prova, p.nome, p.cognome, p.nato, p.sesso, p.codice_fiscale, COALESCE(pa.relazione, '') AS relazione,
        p.di_utente, p.delega_libera, p.base_giuridica = 'rappresentante_legale' AS rappresentata, m.ruolo, m.solo_emergenze,
        (SELECT MAX(k.dato) FROM consensi k WHERE k.persona_id = p.id AND k.prova <> '' AND k.revocato IS NULL) AS permesso_dal,
        (SELECT so.dal FROM sospensioni so WHERE so.persona_id = p.id AND so.chiusa IS NULL) AS sosp_dal,
        (SELECT so.motivo FROM sospensioni so WHERE so.persona_id = p.id AND so.chiusa IS NULL) AS sosp_motivo
      FROM persone p JOIN spazi s ON s.id = p.spazio_id JOIN membri m ON m.spazio_id = p.spazio_id AND m.utente_id = ?1
      LEFT JOIN parentele pa ON pa.persona_id = p.id AND pa.utente_id = ?1 ORDER BY p.creato`).bind(io.id),
    db.prepare(`SELECT m.spazio_id, m.utente_id, u.nome, u.email, m.ruolo, m.solo_emergenze, m.aggiunto, m.titolare_dal, COALESCE(d.nome, '') AS fatto_entrare_da
      FROM membri m JOIN utenti u ON u.id = m.utente_id LEFT JOIN utenti d ON d.id = m.aggiunto_da WHERE m.spazio_id IN (${PIENE}) ORDER BY m.aggiunto`).bind(io.id),
    db.prepare(`SELECT pa.persona_id, pa.utente_id, pa.inversa FROM parentele pa JOIN persone p ON p.id = pa.persona_id WHERE pa.inversa <> '' AND p.spazio_id IN (${PIENE})`).bind(io.id),
    db.prepare(`SELECT id, famiglia_id, email, creato, scade FROM inviti WHERE creato_da = ?1 AND famiglia_id IS NOT NULL AND accettato IS NULL AND revocato IS NULL AND scade > ?2 ORDER BY creato`).bind(io.id, ora),
    db.prepare(`SELECT x.invito_id, p.id AS persona_id, p.spazio_id, x.ruolo, x.solo_emergenze, x.e_lei, i.email, i.creato, i.scade, i.creato_da FROM inviti_schede x JOIN inviti i ON i.id = x.invito_id
      JOIN persone p ON p.spazio_id = x.spazio_id WHERE i.accettato IS NULL AND i.revocato IS NULL AND i.scade > ?2
      AND (i.creato_da = ?1 OR x.spazio_id IN (${PIENE} AND ruolo = 'titolare')) ORDER BY i.creato`).bind(io.id, ora),
    /* se decide solo la persona, la richiesta la vede lei e basta */
    db.prepare(`SELECT r.id, r.persona_id, p.nome AS persona, u.nome, u.email, r.creato, r.e_lei, COALESCE(d.nome, '') AS proposta_da
      FROM richieste_accesso r JOIN persone p ON p.id = r.persona_id JOIN utenti u ON u.id = r.utente_id LEFT JOIN utenti d ON d.id = r.proposta_da
      WHERE r.ignorata IS NULL AND u.stato = 'attivo' AND p.spazio_id IN (${PIENE} AND ruolo = 'titolare') AND (p.delega_libera = 1 OR p.di_utente = ?1)
      AND (p.base_giuridica IS NOT 'rappresentante_legale' OR EXISTS (SELECT 1 FROM rappresentanti x WHERE x.persona_id = p.id AND x.utente_id = ?1 AND x.tolto IS NULL))
      AND NOT EXISTS (SELECT 1 FROM membri m2 WHERE m2.spazio_id = p.spazio_id AND m2.utente_id = r.utente_id) ORDER BY r.creato DESC`).bind(io.id),
    /* 0058: chi rappresenta per legge le schede che vedo per intero */
    db.prepare(`SELECT r.id, r.persona_id, r.utente_id, COALESCE(NULLIF(trim(u.nome), ''), r.nome) AS nome, COALESCE(u.email, r.email) AS email, r.tipo, r.dal
      FROM rappresentanti r JOIN persone p ON p.id = r.persona_id LEFT JOIN utenti u ON u.id = r.utente_id
      WHERE r.tolto IS NULL AND p.spazio_id IN (${PIENE}) ORDER BY r.dal`).bind(io.id),
  ]);
  const rap = rapR!.results as { id: string; persona_id: string; utente_id: string | null; nome: string; email: string; tipo: SchedaInFamiglia['rappresentanti'][number]['tipo']; dal: string }[];
  type Riga = Omit<SchedaInFamiglia, 'famiglie' | 'accessi' | 'inviti' | 'richieste' | 'rappresentanti' | 'mio' | 'mia' | 'decido' | 'rappresentata' | 'delega_libera' | 'far_entrare' | 'sospesa'> &
    { prova: number; rappresentata: number | null; delega_libera: number; ruolo: string; solo_emergenze: number; sosp_dal: string | null; sosp_motivo: Sospesa['motivo'] | null };
  type M = { spazio_id: string; utente_id: string; nome: string; email: string; ruolo: string; solo_emergenze: number; aggiunto: string; titolare_dal: string | null; fatto_entrare_da: string };
  type IS = { invito_id: string; persona_id: string; spazio_id: string; ruolo: string; solo_emergenze: number; e_lei: number; email: string; creato: string; scade: string; creato_da: string };
  const legami = new Map((par!.results as { persona_id: string; utente_id: string; inversa: string }[]).map((r) => [r.persona_id + '|' + r.utente_id, r.inversa]));
  const inviti = invS!.results as IS[];
  const schede: (SchedaInFamiglia & { prova: number })[] = [];
  /* le etichette delle sole famiglie di cui faccio parte */
  const etichette = eti!.results as { spazio_id: string; famiglia_id: string }[];
  const note = new Set([io.id, ...(famM!.results as { utente_id: string }[]).map((m) => m.utente_id)]);
  for (const { sosp_dal, sosp_motivo, ruolo, solo_emergenze, ...x } of pers!.results as Riga[]) {
    const mio = livelloDi({ ruolo, solo_emergenze });
    const pieno = mio !== 'emergenze';
    const resp = mio === 'titolare';
    schede.push({
      ...x, famiglie: etichette.filter((e) => e.spazio_id === x.spazio_id).map((e) => e.famiglia_id), mio, mia: x.di_utente === io.id, decido: x.di_utente === io.id && (await decideLei(db, x.spazio_id, io.id)), rappresentata: Boolean(x.rappresentata), di_utente: pieno ? x.di_utente : null, delega_libera: Boolean(x.delega_libera),
      ...(sosp_dal && sosp_motivo ? { sospesa: { dal: sosp_dal, motivo: sosp_motivo } } : {}),
      // il codice fiscale si mostra mascherato, e solo a chi può modificare
      codice_fiscale: !pieno || mio === 'lettore' || !x.codice_fiscale ? '' : `${x.codice_fiscale.slice(0, 3)}•••••••••${x.codice_fiscale.slice(-4)}`,
      // il giorno del permesso con una prova: serve a dire perché si può far entrare qualcuno (chi vede solo le emergenze non lo sa)
      permesso_dal: pieno ? x.permesso_dal : null,
      maggiorenne_dal: !pieno ? null : maggiorenneDal({ base_giuridica: x.rappresentata ? 'rappresentante_legale' : null, nato: x.nato }, rap.filter((r) => r.persona_id === x.id).map((r) => r.tipo), oggiRoma()),
      rappresentanti: pieno ? rap.filter((r) => r.persona_id === x.id).map((r) => ({ id: r.id, nome: r.nome, email: resp ? r.email : '', tipo: r.tipo, tu: r.utente_id === io.id, account: Boolean(r.utente_id), dal: r.dal })) : [],
      far_entrare: resp ? await farEntrare(db, x.id, io.id, VERSIONI_CON_DELEGA) : 'no',
      accessi: pieno ? (mem!.results as M[]).filter((m) => m.spazio_id === x.spazio_id).map((m) => ({
        utente_id: m.utente_id, ...conEmail(m, resp || note.has(m.utente_id)), livello: livelloDi(m), aggiunto: m.aggiunto, titolare_dal: m.titolare_dal, fatto_entrare_da: m.fatto_entrare_da,
        parentela: legami.get(x.id + '|' + m.utente_id) ?? '',
      })) : [],
      inviti: resp ? inviti.filter((i) => i.persona_id === x.id).map((i) => ({ id: i.invito_id, email: i.email, livello: livelloDi(i), e_lei: Boolean(i.e_lei), mio: i.creato_da === io.id, creato: i.creato, scade: i.scade })) : [],
      richieste: (ric!.results as (SchedaInFamiglia['richieste'][number] & { e_lei: unknown })[]).filter((r) => r.persona_id === x.id).map((r) => ({ ...r, e_lei: Boolean(r.e_lei) })),
    });
  }
  const togli = ({ prova: _p, ...x }: (typeof schede)[number]): SchedaInFamiglia => x;
  const mie = fam!.results as { id: string; nome: string }[];
  const invitabili = new Set<string>();
  for (const f of mie) if (await invitaInFamiglia(db, f.id, io.id)) invitabili.add(f.id);
  const lista: Famiglia[] = mie.map((f) => ({
    ...f, invito_io: invitabili.has(f.id), prova: schede.some((x) => x.famiglie.includes(f.id) && x.prova),
    persone: schede.filter((x) => x.famiglie.includes(f.id)).map(togli),
    membri: (famM!.results as { famiglia_id: string; utente_id: string; nome: string; email: string }[]).filter((m) => m.famiglia_id === f.id).map(({ famiglia_id: _, ...m }) => m),
    inviti: (inv!.results as { id: string; famiglia_id: string; email: string; creato: string; scade: string }[]).filter((i) => i.famiglia_id === f.id)
      .map(({ famiglia_id: _, ...i }) => ({ ...i, schede: inviti.filter((s) => s.invito_id === i.id).map((s) => s.persona_id) })),
  }));
  const fuori = schede.filter((x) => !x.famiglie.length).map(togli);
  if (fuori.length) lista.push({ id: '', nome: 'Schede che segui', invito_io: false, prova: false, persone: fuori, membri: [], inviti: [] });
  await registra(db, { utenteId: io.id, azione: 'lettura', risorsa: 'famiglie', dettaglio: { gruppi: lista.length } });
  return c.json(lista);
});

accessi.post('/famiglie', async (c) => {
  const io = c.get('utente');
  const d = RinominaSpazio.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  { const motivo = await motivoAccountNonValido(c.env.DB, io.id); if (motivo) return c.json({ errore: motivo, riaccettare: true }, 403); }
  const id = nuovoId('fam');
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO famiglie (id, nome, creato, creato_da) VALUES (?, ?, ?, ?)').bind(id, d.data.nome, iso(), io.id),
    ...entraInFamiglia(c.env.DB, id, io.id),
    voceRegistro(c.env.DB, { utenteId: io.id, azione: 'creazione', risorsa: 'famiglie/' + id }),
  ]);
  return c.json(await c.env.DB.prepare('SELECT id, nome FROM famiglie WHERE id = ?').bind(id).first(), 201);
});

/** Il nome è un'etichetta: lo cambia chiunque ne faccia parte. */
accessi.patch('/famiglie/:id', async (c) => {
  const io = c.get('utente'), id = c.req.param('id');
  if (!(await inFamiglia(c.env.DB, id, io.id))) return c.json(NON_TROVATO, 404);
  const d = RinominaSpazio.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE famiglie SET nome = ? WHERE id = ?').bind(d.data.nome, id),
    voceRegistro(c.env.DB, { utenteId: io.id, azione: 'modifica', risorsa: 'famiglie/' + id }),
  ]);
  return c.json(await c.env.DB.prepare('SELECT id, nome FROM famiglie WHERE id = ?').bind(id).first());
});

/** Può invitare in famiglia (e togliere qualcuno dall'elenco) chi l'ha creata o è delegato di una sua scheda: chi guarda soltanto no. */
const invitaInFamiglia = async (db: D1Database, famigliaId: string, utenteId: string) => Boolean(await db.prepare(`SELECT 1 FROM famiglie f WHERE f.id = ?1
    AND EXISTS (SELECT 1 FROM famiglie_membri x WHERE x.famiglia_id = ?1 AND x.utente_id = ?2)
    AND (f.creato_da = ?2 OR EXISTS (SELECT 1 FROM spazi_famiglie y JOIN spazi s ON s.id = y.spazio_id JOIN membri m ON m.spazio_id = s.id AND m.utente_id = ?2 AND m.ruolo = 'titolare' JOIN persone p ON p.spazio_id = s.id WHERE y.famiglia_id = ?1 AND s.prova = 0))`)
  .bind(famigliaId, utenteId).first());

/** Uscire da una famiglia, o togliere qualcuno dal suo elenco. Gli accessi alle schede non cambiano: si tolgono scheda per scheda. */
accessi.delete('/famiglie/:id/membri/:utente', async (c) => {
  const io = c.get('utente'), id = c.req.param('id'), altro = c.req.param('utente'), db = c.env.DB;
  if (!(await inFamiglia(db, id, io.id)) || !(await inFamiglia(db, id, altro))) return c.json(NON_TROVATO, 404);
  if (altro !== io.id && !(await invitaInFamiglia(db, id, io.id))) return c.json({ errore: 'Puoi uscire tu; togliere altri spetta a chi è delegato di una scheda' }, 403);
  await db.batch([
    db.prepare('DELETE FROM famiglie_membri WHERE famiglia_id = ? AND utente_id = ?').bind(id, altro),
    // l'ultimo che esce chiude la famiglia: le schede restano, senza etichetta
    db.prepare('DELETE FROM famiglie WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM famiglie_membri WHERE famiglia_id = ?1)').bind(id),
    voceRegistro(db, { utenteId: io.id, azione: 'eliminazione', risorsa: `famiglie/${id}/membri/${altro}` }),
  ]);
  return c.json({ rimosso: true });
});

/** In quali delle mie famiglie compare una scheda. È un'etichetta: chi la vede resta lo stesso. Quelle di cui non faccio parte non si toccano. */
accessi.put('/persone/:id/famiglie', async (c) => {
  const io = c.get('utente'), db = c.env.DB;
  const g = await gestisco(c);
  if (g instanceof Response) return g;
  const d = FamiglieDellaScheda.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const nuove = [...new Set(d.data.famiglie)];
  for (const f of nuove) {
    if (!(await inFamiglia(db, f, io.id))) return c.json(NON_TROVATO, 404);
    if (await famigliaInProva(db, f)) return c.json(E_DI_PROVA, 409);
  }
  await db.batch([
    db.prepare('DELETE FROM spazi_famiglie WHERE spazio_id = ? AND famiglia_id IN (SELECT famiglia_id FROM famiglie_membri WHERE utente_id = ?)').bind(g.s.spazio_id, io.id),
    ...nuove.map((f) => db.prepare('INSERT INTO spazi_famiglie (spazio_id, famiglia_id) VALUES (?, ?)').bind(g.s.spazio_id, f)),
    voceRegistro(db, { utenteId: io.id, spazioId: g.s.spazio_id, personaId: g.s.id, azione: 'modifica', risorsa: 'persone/' + g.s.id, dettaglio: { famiglie: nuove.length } }),
  ]);
  const r = (await db.prepare('SELECT x.famiglia_id AS f FROM spazi_famiglie x JOIN famiglie_membri m ON m.famiglia_id = x.famiglia_id AND m.utente_id = ? WHERE x.spazio_id = ?').bind(io.id, g.s.spazio_id).all<{ f: string }>()).results;
  return c.json({ id: g.s.id, famiglie: r.map((x) => x.f) });
});

/* ============================================================ accessi a una scheda */

/** La scheda della rotta, se la gestisco: 404 a chi non la vede, 403 a chi la vede soltanto. `io`: basta vederla (per uscirne). */
async function gestisco(c: Context<Contesto>, basta = false): Promise<{ s: Scheda; mio: Livello } | Response> {
  const db = c.env.DB;
  const s = await scheda(db, c.req.param('id')!);
  const mio = s ? await accesso(db, s.spazio_id, c.get('utente').id) : null;
  if (!s || !mio) return c.json(NON_TROVATO, 404);
  if (!basta && mio === 'emergenze') return c.json(NON_TROVATO, 404);
  { const x = await sospesa(db, s.id); if (x) return rispostaSospesa(c, x); }
  if (!basta && mio !== 'titolare') return c.json({ errore: 'Gli accessi li dà un delegato della scheda' }, 403);
  if (await inProva(db, s.spazio_id)) return c.json(E_DI_PROVA, 409);
  return { s, mio };
}

const DECIDE_RAPPRESENTANTE = { errore: 'Per questa scheda chi entra lo decide chi la rappresenta per legge: chiedilo a lui', serve_rappresentante: true };
const noFarEntrare = (c: Context<Contesto>, f: FarEntrare) => c.json(f === 'permesso' ? SERVE_PERMESSO : f === 'titolare' ? DECIDE_LEI : f === 'rappresentante' ? DECIDE_RAPPRESENTANTE : { errore: 'Gli accessi li dà un delegato della scheda' }, f === 'no' ? 403 : 409);

/** Declassare o togliere un altro delegato, fra delegati: conferma chi sei, poi una richiesta (un altro conferma, 7 giorni). */
async function chiediRuolo(c: Context<Contesto>, s: Scheda, altro: string, ruolo: 'caregiver' | 'lettore' | 'fuori', prova: unknown) {
  const p = z.object({ prova: Prova }).safeParse({ prova });
  if (!p.success) return c.json({ errore: primoErrore(p.error) }, 400);
  if (await richiestaApertaNelloSpazio(c.env.DB, s.spazio_id)) return c.json(RUOLI_BLOCCATI, 409);
  const no = await chiSei(c, p.data.prova);
  if (no) return c.json({ errore: no }, 403);
  const r = await nuovaRichiesta(c, { tipo: 'ruolo', spazioId: s.spazio_id, bersaglioId: altro, dati: { ruolo } });
  return r instanceof Response ? r : c.json(r, 202);
}

/** Quando decide la persona, le richieste aperte da chi non è più delegato cadono. */
const fermaLeSue = (db: D1Database, spazioId: string, utenteId: string, da: string) =>
  db.prepare("UPDATE richieste_gestione SET stato = 'fermata', chiuso_da = ?, chiuso = ? WHERE spazio_id = ? AND (richiesto_da = ? OR bersaglio_id = ?) AND stato IN ('attesa_conferma','in_attesa')")
    .bind(da, iso(), spazioId, utenteId, utenteId);

/** Dare un accesso a chi è in famiglia, o cambiare quello che ha. Chi è fuori si invita. */
accessi.put('/persone/:id/accessi/:utente', async (c) => {
  const env = c.env, db = env.DB, io = c.get('utente'), altro = c.req.param('utente');
  const g = await gestisco(c, altro === io.id);
  if (g instanceof Response) return g;
  const { s } = g;
  const corpo = await leggiJson(c.req.raw);
  const d = CambiaAccesso.safeParse(corpo);
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const verso = d.data.livello;
  const prima = await accesso(db, s.spazio_id, altro);
  if (!prima && !(await insieme(db, s.spazio_id, altro, io.id))) return c.json(NON_TROVATO, 404);
  if (altro === s.di_utente) return c.json({ errore: altro === io.id ? 'È la tua scheda: la vedi sempre tutta' : 'È la sua scheda: la vede sempre tutta' }, 409);
  if (prima === verso) return c.json({ utente_id: altro, livello: prima });
  const sale = !prima || PESO[verso] > PESO[prima];
  if (altro === io.id && sale) return c.json({ errore: 'Non puoi darti da te un accesso più largo' }, 403);
  const titolare = await decideLei(db, s.spazio_id, io.id);
  if (sale) {
    const f = await farEntrare(db, s.id, io.id, VERSIONI_CON_DELEGA);
    if ((f === 'titolare' || f === 'rappresentante') && !prima) return proponi(c, s, altro, f, verso === 'titolare' ? undefined : verso);
    if (f !== 'si') return noFarEntrare(c, f);
  }
  if (!titolare && altro !== io.id) {
    if (prima === 'titolare') {
      if (verso === 'emergenze') return c.json({ errore: 'Prima rendilo «aiuta» o «guarda»: è una richiesta, conferma un altro delegato' }, 409);
      return chiediRuolo(c, s, altro, verso as 'caregiver' | 'lettore', (corpo as { prova?: unknown } | null)?.prova);
    }
    if (prima && (await richiestaApertaNelloSpazio(db, s.spazio_id))) return c.json(RUOLI_BLOCCATI, 409);
  }
  const [ruolo, em] = colonne(verso);
  if (prima) {
    // la scheda non resta mai senza chi decide: la condizione è nella stessa istruzione
    const r = await db.prepare(`UPDATE membri SET ruolo = ?3, solo_emergenze = ?5, titolare_dal = CASE WHEN ?3 = 'titolare' THEN COALESCE(titolare_dal, ?4) END WHERE spazio_id = ?1 AND utente_id = ?2
      AND NOT (ruolo = 'titolare' AND ?3 <> 'titolare' AND (SELECT COUNT(*) FROM membri WHERE spazio_id = ?1 AND ruolo = 'titolare') <= 1)`).bind(s.spazio_id, altro, ruolo, iso(), em).run();
    if (!r.meta.changes) return c.json({ errore: 'Sei l’unico delegato: prima nominane un altro' }, 409);
    if (titolare) await fermaLeSue(db, s.spazio_id, altro, io.id).run();
  } else {
    await db.batch([dai(db, s.spazio_id, altro, verso, io.id), db.prepare('DELETE FROM richieste_accesso WHERE persona_id = ? AND utente_id = ?').bind(s.id, altro)]);
  }
  await registra(db, { utenteId: io.id, spazioId: s.spazio_id, personaId: s.id, azione: 'modifica', risorsa: `persone/${s.id}/accessi/${altro}`, dettaglio: { livello: verso, prima: prima ?? 'nessuno' } });
  if (sale) await avvisaIngresso(env, s, io.id, altro);
  return c.json({ utente_id: altro, livello: await accesso(db, s.spazio_id, altro) }, prima ? 200 : 201);
});

/** «Solo se dico di sì io»: un delegato propone, la persona decide. Con un rappresentante legale (0058) decide un rappresentante con un account. */
async function proponi(c: Context<Contesto>, s: Scheda, altro: string, chi: 'titolare' | 'rappresentante' = 'titolare', livello?: 'caregiver' | 'lettore' | 'emergenze') {
  const db = c.env.DB, io = c.get('utente');
  if (chi === 'rappresentante') {
    const r = (await db.prepare(`SELECT u.email FROM rappresentanti r JOIN utenti u ON u.id = r.utente_id AND u.stato = 'attivo'
      JOIN membri m ON m.spazio_id = ? AND m.utente_id = r.utente_id AND m.ruolo = 'titolare' WHERE r.persona_id = ? AND r.tolto IS NULL`).bind(s.spazio_id, s.id).all<{ email: string }>()).results;
    if (r.length && !(await db.prepare('SELECT 1 FROM richieste_accesso WHERE persona_id = ? AND utente_id = ? AND ignorata IS NULL').bind(s.id, altro).first())) {
      await db.batch([
        db.prepare('INSERT INTO richieste_accesso (id, persona_id, utente_id, creato, proposta_da) VALUES (?, ?, ?, ?, ?)').bind(nuovoId('ri'), s.id, altro, iso(), io.id),
        voceRegistro(db, { utenteId: io.id, spazioId: s.spazio_id, personaId: s.id, azione: 'invito', risorsa: `persone/${s.id}/accessi/${altro}`, dettaglio: { fase: 'proposta', a: 'rappresentante' } }),
      ]);
      for (const { email: a } of r) await email(c.env, a, 'Una richiesta da vedere su Quadro Clinico', 'Chi segue con te una scheda che rappresenti per legge vorrebbe far entrare un’altra persona. Decidi tu: la trovi nell’app, in «Famiglie, persone e inviti» › «Richieste».\n');
    }
    // chi rappresenta e non usa Quadro decide dal link
    const n = await chiediAiRappresentanti(c, s, { utente_id: altro }, livello ?? 'lettore', true);
    if (!r.length && !n) return noFarEntrare(c, 'rappresentante');
    return c.json({ proposta: true }, 202);
  }
  if (!(await db.prepare('SELECT 1 FROM richieste_accesso WHERE persona_id = ? AND utente_id = ? AND ignorata IS NULL').bind(s.id, altro).first())) {
    await db.batch([
      db.prepare('INSERT INTO richieste_accesso (id, persona_id, utente_id, creato, proposta_da) VALUES (?, ?, ?, ?, ?)').bind(nuovoId('ri'), s.id, altro, iso(), io.id),
      voceRegistro(db, { utenteId: io.id, spazioId: s.spazio_id, personaId: s.id, azione: 'invito', risorsa: `persone/${s.id}/accessi/${altro}`, dettaglio: { fase: 'proposta' } }),
    ]);
    const t = await db.prepare("SELECT email FROM utenti WHERE id = ? AND stato = 'attivo'").bind(s.di_utente).first<{ email: string }>();
    if (t) await email(c.env, t.email, 'Una richiesta da vedere su Quadro Clinico', 'Chi ti segue vorrebbe far entrare un’altra persona nella tua scheda. Decidi tu: la trovi nell’app, in «Famiglie, persone e inviti» › «Richieste».\n');
  }
  return c.json({ proposta: true }, 202);
}

accessi.delete('/persone/:id/accessi/:utente', async (c) => {
  const db = c.env.DB, io = c.get('utente'), altro = c.req.param('utente');
  const g = await gestisco(c, altro === io.id);
  if (g instanceof Response) return g;
  const { s } = g;
  const prima = await accesso(db, s.spazio_id, altro);
  if (!prima) return c.json(NON_TROVATO, 404);
  if (altro === s.di_utente) return c.json({ errore: altro === io.id ? 'È la tua scheda: non puoi uscirne. Puoi togliere gli altri, o eliminarla' : 'È la sua scheda: non si può toglierle l’accesso' }, 409);
  const titolare = await decideLei(db, s.spazio_id, io.id);
  if (!titolare && altro !== io.id) {
    if (prima === 'titolare') return chiediRuolo(c, s, altro, 'fuori', ((await leggiJson(c.req.raw)) as { prova?: unknown } | null)?.prova);
    if (await richiestaApertaNelloSpazio(db, s.spazio_id)) return c.json(RUOLI_BLOCCATI, 409);
  }
  const r = await db.prepare(`DELETE FROM membri WHERE spazio_id = ?1 AND utente_id = ?2
    AND NOT (ruolo = 'titolare' AND (SELECT COUNT(*) FROM membri WHERE spazio_id = ?1 AND ruolo = 'titolare') <= 1)`).bind(s.spazio_id, altro).run();
  if (!r.meta.changes) return c.json({ errore: 'Sei l’unico delegato: prima nominane un altro' }, 409);
  await db.batch([
    db.prepare('DELETE FROM parentele WHERE utente_id = ? AND persona_id = ?').bind(altro, s.id),
    // gli inviti che aveva mandato lui per questa scheda non la aprono più
    db.prepare('DELETE FROM inviti_schede WHERE spazio_id = ? AND invito_id IN (SELECT id FROM inviti WHERE creato_da = ? AND accettato IS NULL)').bind(s.spazio_id, altro),
    ...(titolare ? [fermaLeSue(db, s.spazio_id, altro, io.id)] : []),
    voceRegistro(db, { utenteId: io.id, spazioId: s.spazio_id, personaId: s.id, azione: 'eliminazione', risorsa: `persone/${s.id}/accessi/${altro}` }),
  ]);
  return c.json({ rimosso: true });
});

/** «Anche i delegati danno accesso» / «Solo se dico di sì io»: lo sceglie solo la persona della scheda. */
accessi.put('/persone/:id/delega', async (c) => {
  const db = c.env.DB, io = c.get('utente');
  const g = await gestisco(c);
  if (g instanceof Response) return g;
  if (g.s.di_utente !== io.id) return c.json({ errore: 'Lo decide la persona della scheda' }, 403);
  const d = z.object({ libera: z.boolean() }).safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  await db.batch([
    db.prepare('UPDATE persone SET delega_libera = ? WHERE id = ?').bind(d.data.libera ? 1 : 0, g.s.id),
    voceRegistro(db, { utenteId: io.id, spazioId: g.s.spazio_id, personaId: g.s.id, azione: 'modifica', risorsa: `persone/${g.s.id}/accessi`, dettaglio: { delega_libera: d.data.libera } }),
  ]);
  return c.json({ libera: Boolean((await scheda(db, g.s.id))!.delega_libera) });
});

/** Solo quello che serve in un'emergenza: è l'unica cosa della scheda che vede chi ha «solo le emergenze». */
accessi.get('/persone/:id/emergenza', async (c) => {
  const db = c.env.DB, io = c.get('utente'), id = c.req.param('id');
  const s = await scheda(db, id);
  if (!s || !(await accesso(db, s.spazio_id, io.id))) return c.json(NON_TROVATO, 404);
  { const x = await sospesa(db, id); if (x) return rispostaSospesa(c, x); }
  const [p, k] = await db.batch([
    db.prepare('SELECT nome, cognome, nato, gruppo_sanguigno, allergie, mdb_nome, mdb_telefono, mdb_cellulare FROM persone WHERE id = ?').bind(id),
    db.prepare('SELECT nome, tel, tel2, legame FROM contatti_emergenza WHERE persona_id = ? ORDER BY ordine').bind(id),
  ]);
  const x = p!.results[0] as { nome: string; cognome: string; nato: string | null; gruppo_sanguigno: string; allergie: string; mdb_nome: string; mdb_telefono: string; mdb_cellulare: string };
  const r: Emergenza = {
    nome: x.nome, cognome: x.cognome, nato: x.nato, gruppo_sanguigno: x.gruppo_sanguigno, allergie: x.allergie, contatti: k!.results as Emergenza['contatti'],
    medico: x.mdb_nome ? { nome: x.mdb_nome, tel: x.mdb_telefono, cell: x.mdb_cellulare } : null,
    farmaci: cureInCorso(await caricaFarmaci(db, id), oggiRoma()).map((x) => ({ nome: x.f.nome, dose: x.dose, freq: [x.freq, x.inPausa ? '(in pausa)' : ''].filter(Boolean).join(' ') })),
  };
  await registra(db, { utenteId: io.id, spazioId: s.spazio_id, personaId: id, azione: 'lettura', risorsa: `persone/${id}/emergenza` });
  return c.json(r);
});

/* ============================================================ inviti */

accessi.post('/inviti', async (c) => {
  const env = c.env, db = env.DB, io = c.get('utente');
  const d = InvitoSchede.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  /* con una famiglia l'invitato entra anche lì; senza, vede solo le schede scelte e non sa chi c'è in famiglia */
  const famiglia_id = d.data.famiglia_id ?? null;
  if (famiglia_id) {
    if (!(await inFamiglia(db, famiglia_id, io.id))) return c.json(NON_TROVATO, 404);
    if (await famigliaInProva(db, famiglia_id)) return c.json(E_DI_PROVA, 409);
    if (!(await invitaInFamiglia(db, famiglia_id, io.id))) return c.json({ errore: 'Per invitare devi essere delegato di almeno una scheda' }, 403);
  }
  if (await troppiInviti(db, io.id, d.data.email)) return c.json(TROPPI_INVITI, 429);
  if (d.data.email === io.email) return c.json({ errore: 'È la tua email: scrivi quella di chi vuoi invitare' }, 400);
  const schede: { s: Scheda; livello: Livello; e_lei: boolean }[] = [];
  for (const x of d.data.schede) {
    const s = await scheda(db, x.persona_id);
    if (!s || schede.some((y) => y.s.id === s.id)) return c.json(NON_TROVATO, 404);
    const mio = await accesso(db, s.spazio_id, io.id);
    if (!mio || mio === 'emergenze') return c.json(NON_TROVATO, 404);
    if (await inProva(db, s.spazio_id)) return c.json(E_DI_PROVA, 409);
    if (await sospesa(db, s.id)) return c.json({ errore: 'Una delle schede è sospesa: per ora non si apre ad altri' }, 409);
    if (x.e_lei) {
      // l'invito alla persona stessa non fa entrare un estraneo: basta essere delegato
      if (mio !== 'titolare') return c.json({ errore: 'La invita un suo delegato' }, 403);
      if (s.di_utente) return c.json({ errore: 'Ha già il suo account' }, 409);
      if (s.base_giuridica === 'rappresentante_legale') return c.json({ errore: 'Per questa scheda decide un rappresentante legale: scrivici, la guardiamo insieme' }, 409);
      if (await altraEmail(env, s.id, d.data.email)) return c.json(ALTRA_EMAIL, 409);
    } else {
      const f = await farEntrare(db, s.id, io.id, VERSIONI_CON_DELEGA);
      /* 0059: per una scheda sola, chi non è il rappresentante chiede a lui; il sì fa partire l'invito */
      if (f === 'rappresentante' && d.data.schede.length === 1 && !famiglia_id) {
        if (await db.prepare('SELECT 1 FROM membri m JOIN utenti u ON u.id = m.utente_id WHERE m.spazio_id = ? AND u.email = ?').bind(s.spazio_id, d.data.email).first()) {
          return c.json({ errore: 'Vede già questa scheda: cambia quello che può fare da «chi la vede»' }, 409);
        }
        const n = await chiediAiRappresentanti(c, s, { email: d.data.email }, x.livello, false);
        return n ? c.json({ proposta: true }, 202) : noFarEntrare(c, f);
      }
      if (f !== 'si') return noFarEntrare(c, f);
    }
    if (await db.prepare('SELECT 1 FROM membri m JOIN utenti u ON u.id = m.utente_id WHERE m.spazio_id = ? AND u.email = ?').bind(s.spazio_id, d.data.email).first()) {
      return c.json({ errore: 'Vede già questa scheda: cambia quello che può fare da «chi la vede»' }, 409);
    }
    schede.push({ s, livello: x.e_lei ? 'titolare' : x.livello, e_lei: x.e_lei });
  }
  if (!schede.length && (await db.prepare('SELECT 1 FROM famiglie_membri m JOIN utenti u ON u.id = m.utente_id WHERE m.famiglia_id = ? AND u.email = ?').bind(famiglia_id, d.data.email).first())) {
    return c.json({ errore: 'È già in famiglia: dalle accesso a una scheda da «chi la vede»' }, 409);
  }
  const scelte = new Set(schede.map((x) => x.s.id));
  const parentele = Object.fromEntries(Object.entries(d.data.parentele).filter(([k, v]) => scelte.has(k) && v && v !== 'io'));
  const token = casuale(32), id = nuovoId('inv'), adesso = Date.now(), scade = iso(adesso + INVITO_GIORNI * GIORNO);
  await db.batch([
    // un nuovo invito alla stessa email sostituisce il mio di prima per le stesse schede (o per la sola famiglia), non quelli di altri
    ...schede.map((x) => db.prepare('UPDATE inviti SET revocato = ? WHERE creato_da = ? AND email = ? AND accettato IS NULL AND revocato IS NULL AND id IN (SELECT invito_id FROM inviti_schede WHERE spazio_id = ?)')
      .bind(iso(adesso), io.id, d.data.email, x.s.spazio_id)),
    db.prepare('UPDATE inviti SET revocato = ? WHERE creato_da = ? AND email = ? AND famiglia_id = ? AND accettato IS NULL AND revocato IS NULL AND NOT EXISTS (SELECT 1 FROM inviti_schede x WHERE x.invito_id = inviti.id)')
      .bind(iso(adesso), io.id, d.data.email, famiglia_id),
    db.prepare("INSERT INTO inviti (id, famiglia_id, spazio_id, email, ruolo, token_hash, creato, creato_da, scade, parentele) VALUES (?, ?, ?, ?, 'lettore', ?, ?, ?, ?, ?)")
      .bind(id, famiglia_id, famiglia_id ? null : schede[0]!.s.spazio_id, d.data.email, await sha256(token), iso(adesso), io.id, scade, JSON.stringify(parentele)),
    ...schede.map((x) => db.prepare('INSERT INTO inviti_schede (invito_id, spazio_id, ruolo, solo_emergenze, e_lei) VALUES (?, ?, ?, ?, ?)').bind(id, x.s.spazio_id, ...colonne(x.livello), x.e_lei ? 1 : 0)),
    voceRegistro(db, { utenteId: io.id, azione: 'invito', risorsa: 'inviti/' + id, dettaglio: { schede: schede.length, famiglia: Boolean(famiglia_id) } }),
    ...schede.map((x) => voceRegistro(db, { utenteId: io.id, spazioId: x.s.spazio_id, personaId: x.s.id, azione: 'invito', risorsa: 'inviti/' + id, dettaglio: { livello: x.livello, e_lei: x.e_lei } })),
  ]);
  // il token sta dopo il #: non arriva ai server ne' compare nei log o nel Referer
  const link = `${new URL(c.req.url).origin}/invito#${token}`;
  await email(env, d.data.email, 'Sei stato invitato su Quadro Clinico',
    `Ti hanno invitato su Quadro Clinico${schede.some((x) => x.e_lei) ? ', dove puoi tenere in ordine la tua salute' : schede.length ? ' a seguire insieme le informazioni di una persona' : ', nella stessa famiglia'}.\n\n` +
    `Per accettare apri questo link entro ${INVITO_GIORNI} giorni ed entra con questo indirizzo email:\n${link}\n\nSe non ti aspettavi l'invito, ignora questa email.\n`);
  const creato: InvitoCreato = { id, link, scade };
  return c.json(creato, 201);
});

/** Un invito lo annulla chi l'ha mandato; un delegato può togliergli la propria scheda. */
accessi.post('/inviti/:id/revoca', async (c) => {
  const db = c.env.DB, io = c.get('utente'), id = c.req.param('id');
  const r = await db.prepare('UPDATE inviti SET revocato = ? WHERE id = ? AND creato_da = ? AND accettato IS NULL AND revocato IS NULL').bind(iso(), id, io.id).run();
  let n = r.meta.changes;
  if (!n) {
    n = (await db.prepare(`DELETE FROM inviti_schede WHERE invito_id = ?1 AND spazio_id IN (SELECT spazio_id FROM membri WHERE utente_id = ?2 AND ruolo = 'titolare')
      AND invito_id IN (SELECT id FROM inviti WHERE accettato IS NULL AND revocato IS NULL)`).bind(id, io.id).run()).meta.changes;
  }
  if (!n) return c.json(NON_TROVATO, 404);
  await registra(db, { utenteId: io.id, azione: 'invito', risorsa: 'inviti/' + id, dettaglio: { fase: 'revocato' } });
  return c.json({ revocato: true });
});

/**
 * Accettare un invito: il link da solo non basta, bisogna essere entrati con la stessa email a cui era destinato.
 * Ogni scheda si apre solo se chi ha invitato può ancora farlo adesso.
 */
accessi.post('/inviti/accetta', async (c) => {
  const env = c.env, db = env.DB, io = c.get('utente');
  const d = AccettaInvito.safeParse(await leggiJson(c.req.raw));
  const ERRORE = { errore: 'Invito non valido, scaduto o destinato a un altro indirizzo' };
  if (!d.success) return c.json(ERRORE, 400);
  { const motivo = await motivoAccountNonValido(db, io.id); if (motivo) return c.json({ errore: motivo, riaccettare: true }, 403); }
  const inv = await db.prepare('SELECT id, famiglia_id, email, creato_da, parentele FROM inviti WHERE token_hash = ? AND accettato IS NULL AND revocato IS NULL AND scade > ?')
    .bind(await sha256(d.data.token), iso()).first<{ id: string; famiglia_id: string | null; email: string; creato_da: string; parentele: string }>();
  if (!inv || inv.email !== io.email) {
    await registra(db, { utenteId: io.id, azione: 'invito', esito: 'negato', dettaglio: { fase: 'accettazione' } });
    return c.json(ERRORE, 400);
  }
  const preso = await db.prepare('UPDATE inviti SET accettato = ? WHERE id = ? AND accettato IS NULL AND revocato IS NULL').bind(iso(), inv.id).run();
  if (!preso.meta.changes) return c.json(ERRORE, 400);
  const righe = (await db.prepare('SELECT p.id, x.ruolo, x.solo_emergenze, x.e_lei FROM inviti_schede x JOIN persone p ON p.spazio_id = x.spazio_id WHERE x.invito_id = ?')
    .bind(inv.id).all<{ id: string; ruolo: string; solo_emergenze: number; e_lei: number }>()).results;
  let dette: Record<string, string> = {};
  try { dette = JSON.parse(inv.parentele) as Record<string, string>; } catch { /* nessuna */ }
  await db.batch([
    // in famiglia si entra solo se chi ha invitato può ancora farlo adesso
    ...entraInFamiglia(db, inv.famiglia_id && (await invitaInFamiglia(db, inv.famiglia_id, inv.creato_da)) ? inv.famiglia_id : null, io.id),
    voceRegistro(db, { utenteId: io.id, azione: 'invito', risorsa: 'inviti/' + inv.id, dettaglio: { fase: 'accettato' } }),
  ]);
  const aperte: string[] = [];
  let avviso = '';
  for (const x of righe) {
    const s = (await scheda(db, x.id))!;
    const f = await farEntrare(db, s.id, inv.creato_da, VERSIONI_CON_DELEGA);
    const suo = await accesso(db, s.spazio_id, inv.creato_da);
    /* «permesso» va bene se il permesso c'è ancora (è solo di prima del testo nuovo): revocato, o a 18 anni compiuti, no */
    const vecchioMaVivo = f === 'permesso' && await permessoVivo(db, s.id);
    const conSi = f === 'rappresentante' && Boolean(await db.prepare("SELECT 1 FROM decisioni_rappresentante WHERE invito_id = ? AND persona_id = ? AND esito = 'si'").bind(inv.id, s.id).first());
    if (await sospesa(db, s.id) || (x.e_lei ? suo !== 'titolare' || await altraEmail(env, s.id, io.email) : f !== 'si' && !vecchioMaVivo && !conSi)) continue;
    if (x.e_lei) { const no = await diventaTitolare(env, s, io.id, inv.creato_da, 'invito di un delegato'); if (no) avviso = no; else aperte.push(s.id); continue; }
    if (!(await accesso(db, s.spazio_id, io.id))) {
      const parola = dette[s.id];
      const sesso = (await db.prepare('SELECT sesso FROM persone WHERE id = ?').bind(s.id).first<{ sesso: Sesso }>())!.sesso;
      await db.batch([
        dai(db, s.spazio_id, io.id, livelloDi(x), inv.creato_da),
        db.prepare('DELETE FROM richieste_accesso WHERE persona_id = ? AND utente_id = ?').bind(s.id, io.id),
        /* chi è per la persona, come l'ha indicato chi invita: nei due versi («figlia» -> la persona è «padre» o «madre») */
        ...(parola && parola !== 'io' ? [db.prepare('INSERT INTO parentele (persona_id, utente_id, relazione, inversa) VALUES (?, ?, ?, ?) ON CONFLICT (persona_id, utente_id) DO NOTHING')
          .bind(s.id, io.id, inversa(parola, sesso), parola)] : []),
        voceRegistro(db, { utenteId: io.id, spazioId: s.spazio_id, personaId: s.id, azione: 'invito', risorsa: 'inviti/' + inv.id, dettaglio: { fase: 'accettato', livello: livelloDi(x) } }),
      ]);
      await avvisaIngresso(env, s, io.id, io.id);
    }
    await prendiRappresentanza(env, s, io);
    aperte.push(s.id);
  }
  return c.json({ persone: aperte, ...(avviso ? { avviso } : {}) });
});

/* ============================================================ rappresentanti (0058) */

/** Chi entra con l'email di un rappresentante indicato da un altro rappresentante diventa quel rappresentante, e delegato della scheda. */
async function prendiRappresentanza(env: Env, s: Scheda, io: { id: string; email: string }) {
  const db = env.DB;
  const r = await db.prepare('SELECT id, aggiunto_da FROM rappresentanti WHERE persona_id = ? AND email = ? AND utente_id IS NULL AND tolto IS NULL').bind(s.id, io.email)
    .first<{ id: string; aggiunto_da: string | null }>();
  if (!r) return;
  await db.batch([
    db.prepare('UPDATE rappresentanti SET utente_id = ? WHERE id = ? AND utente_id IS NULL').bind(io.id, r.id),
    dai(db, s.spazio_id, io.id, 'titolare', r.aggiunto_da),
    voceRegistro(db, { utenteId: io.id, spazioId: s.spazio_id, personaId: s.id, azione: 'modifica', risorsa: 'rappresentanti/' + r.id, dettaglio: { fase: 'riconosciuto' } }),
  ]);
}

/** Un rappresentante indica un altro rappresentante (un altro genitore, un tutore): nome, email, tipo, estremi. Poi lo si invita. */
accessi.post('/persone/:id/rappresentanti', async (c) => {
  const db = c.env.DB, io = c.get('utente');
  const g = await gestisco(c);   // delegato di adesso, scheda non sospesa
  if (g instanceof Response) return g;
  const { s } = g;
  if (s.base_giuridica !== 'rappresentante_legale' || !(await eRappresentante(db, s.id, io.id))) return c.json({ errore: 'Un altro rappresentante lo indica chi rappresenta già questa persona per legge' }, 403);
  if (await maggiorenneDi(db, s.id)) return c.json({ errore: 'Ha compiuto 18 anni: adesso decide lei o lui. Se la rappresenta qualcun altro per legge, scrivici' }, 409);
  const d = NuovoRappresentante.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const email = d.data.email.toLowerCase();
  if (email === io.email) return c.json({ errore: 'Sei già tu: scrivi l’email dell’altro rappresentante' }, 400);
  const gia = await db.prepare(`SELECT 1 FROM rappresentanti r LEFT JOIN utenti u ON u.id = r.utente_id WHERE r.persona_id = ? AND r.tolto IS NULL AND (r.email = ?2 OR u.email = ?2)`)
    .bind(s.id, email).first();
  if (gia) return c.json({ errore: 'È già fra chi la rappresenta' }, 409);
  const id = nuovoId('rap');
  await db.batch([
    db.prepare('INSERT INTO rappresentanti (id, persona_id, utente_id, nome, email, tipo, estremi, dal, aggiunto_da) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)')
      .bind(id, s.id, d.data.nome, email, d.data.tipo, d.data.estremi, iso(), io.id),
    voceRegistro(db, { utenteId: io.id, spazioId: s.spazio_id, personaId: s.id, azione: 'creazione', risorsa: 'rappresentanti/' + id, dettaglio: { tipo: d.data.tipo } }),
  ]);
  // se vede già la scheda, lo diventa subito
  const u = await db.prepare("SELECT u.id, u.email FROM utenti u JOIN membri m ON m.utente_id = u.id AND m.spazio_id = ? WHERE u.email = ? AND u.stato = 'attivo'").bind(s.spazio_id, email)
    .first<{ id: string; email: string }>();
  if (u) await prendiRappresentanza(c.env, s, u);
  return c.json({ id, entrato: Boolean(u) }, 201);
});

/** Togliere un rappresentante indicato per sbaglio, finché non è entrato. Uno entrato si toglie con una richiesta all'assistenza. */
accessi.delete('/persone/:id/rappresentanti/:rap', async (c) => {
  const db = c.env.DB, io = c.get('utente');
  const g = await gestisco(c);
  if (g instanceof Response) return g;
  const { s } = g;
  if (!(await eRappresentante(db, s.id, io.id))) return c.json(NON_TROVATO, 404);
  const r = await db.prepare('UPDATE rappresentanti SET tolto = ?, tolto_da = ? WHERE id = ? AND persona_id = ? AND utente_id IS NULL AND tolto IS NULL').bind(iso(), io.id, c.req.param('rap'), s.id).run();
  if (!r.meta.changes) return c.json({ errore: 'Si toglie solo chi non è ancora entrato' }, 409);
  await registra(db, { utenteId: io.id, spazioId: s.spazio_id, personaId: s.id, azione: 'eliminazione', risorsa: 'rappresentanti/' + c.req.param('rap') });
  return c.json({ ok: true });
});

/** Un rappresentante che non lo è più (nomina finita, tolto dalla scheda): lo chiude chi amministra, visto l'atto. Ne resta sempre almeno uno. */
accessi.post('/amministrazione/rappresentanti/togli', async (c) => {
  const db = c.env.DB, io = c.get('utente');
  const d = z.object({ persona_id: z.string().max(64), email: Posta, riferimento: z.string().trim().min(3, 'Scrivi il riferimento').max(200) }).safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const s = await scheda(db, d.data.persona_id);
  const r = s ? await db.prepare(`SELECT r.id FROM rappresentanti r LEFT JOIN utenti u ON u.id = r.utente_id WHERE r.persona_id = ?1 AND r.tolto IS NULL AND (r.email = ?2 OR u.email = ?2)`)
    .bind(s.id, d.data.email).first<{ id: string }>() : null;
  if (!s || !r) return c.json(NON_TROVATO, 404);
  const tolto = await db.prepare(`UPDATE rappresentanti SET tolto = ?1, tolto_da = ?2 WHERE id = ?3 AND tolto IS NULL
    AND EXISTS (SELECT 1 FROM rappresentanti x WHERE x.persona_id = ?4 AND x.id <> ?3 AND x.tolto IS NULL)`).bind(iso(), io.id, r.id, s.id).run();
  if (!tolto.meta.changes) return c.json({ errore: 'È l’unico rappresentante: prima va indicato chi prende il suo posto' }, 409);
  await db.batch([
    db.prepare("UPDATE decisioni_rappresentante SET deciso = ?, esito = 'no' WHERE rappresentante_id = ? AND deciso IS NULL").bind(iso(), r.id),
    voceRegistro(db, { utenteId: io.id, spazioId: s.spazio_id, personaId: s.id, azione: 'eliminazione', risorsa: 'rappresentanti/' + r.id, dettaglio: { da: 'amministrazione', riferimento: d.data.riferimento.slice(0, 60) } }),
  ]);
  await avvisa(c.env, s.spazio_id, '', true, 'È cambiato chi rappresenta una scheda che segui', 'Su una scheda che segui su Quadro Clinico è cambiato chi rappresenta la persona per legge.\n\nLo vedi in «Famiglie, persone e inviti».\n');
  return c.json({ tolto: true });
});

/* ============================================== il rappresentante decide dal link (0059) */
const DECIDI_GIORNI = 7;
/** Una richiesta a ogni rappresentante (o solo a chi non ha un account): un link per email, senza nomi. Quante ne sono partite. */
async function chiediAiRappresentanti(c: Context<Contesto>, s: Scheda, chi: { utente_id?: string; email?: string }, livello: 'caregiver' | 'lettore' | 'emergenze', soloSenzaAccount: boolean) {
  const db = c.env.DB, io = c.get('utente');
  const rap = (await db.prepare(`SELECT r.id, COALESCE(u.email, r.email) AS email FROM rappresentanti r LEFT JOIN utenti u ON u.id = r.utente_id AND u.stato = 'attivo'
    WHERE r.persona_id = ? AND r.tolto IS NULL AND (? = 0 OR r.utente_id IS NULL) AND COALESCE(u.email, r.email, '') <> ''`).bind(s.id, soloSenzaAccount ? 1 : 0).all<{ id: string; email: string }>()).results;
  let n = 0;
  const oggi = (await db.prepare('SELECT COUNT(*) AS n FROM decisioni_rappresentante WHERE persona_id = ? AND creato > ?').bind(s.id, iso(Date.now() - GIORNO)).first<{ n: number }>())?.n ?? 0;
  if (oggi >= MAX_DECISIONI_GIORNO) return 0;
  for (const r of rap) {
    const gia = await db.prepare(`SELECT 1 FROM decisioni_rappresentante WHERE persona_id = ? AND rappresentante_id = ? AND deciso IS NULL AND scade > ?
      AND (utente_id = ? OR (email <> '' AND email = ?))`).bind(s.id, r.id, iso(), chi.utente_id ?? null, chi.email ?? '').first();
    if (gia) { n++; continue; }
    const token = casuale(32), id = nuovoId('dr');
    await db.batch([
      db.prepare(`INSERT INTO decisioni_rappresentante (id, persona_id, rappresentante_id, chiesto_da, utente_id, email, livello, token_hash, creato, scade)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, s.id, r.id, io.id, chi.utente_id ?? null, chi.email ?? '', livello, await sha256(token), iso(), iso(Date.now() + DECIDI_GIORNI * GIORNO)),
      voceRegistro(db, { utenteId: io.id, spazioId: s.spazio_id, personaId: s.id, azione: 'invito', risorsa: 'decisioni_rappresentante/' + id, dettaglio: { fase: 'chiesta' } }),
    ]);
    // il token dopo il #: non arriva ai server né ai log
    await email(c.env, r.email, 'Una richiesta da decidere su Quadro Clinico',
      `Chi segue su Quadro Clinico una persona che rappresenti per legge vorrebbe far entrare qualcuno nella sua scheda.\n\nDecidi tu: apri questo link entro ${DECIDI_GIORNI} giorni, anche senza entrare in Quadro, e scegli sì o no:\n${new URL(c.req.url).origin}/decidi#${token}\n\nSe non sai di cosa si tratta, ignora questa email.\n`);
    n++;
  }
  return n;
}

type Decisione = { id: string; persona_id: string; rappresentante_id: string; chiesto_da: string | null; utente_id: string | null; email: string; livello: Livello };
const decisione = async (db: D1Database, token: unknown) => typeof token === 'string' && token.length >= 20 && token.length <= 100
  ? db.prepare(`SELECT d.id, d.persona_id, d.rappresentante_id, d.chiesto_da, d.utente_id, d.email, d.livello FROM decisioni_rappresentante d
      JOIN rappresentanti r ON r.id = d.rappresentante_id AND r.tolto IS NULL WHERE d.token_hash = ? AND d.deciso IS NULL AND d.scade > ?`).bind(await sha256(token), iso()).first<Decisione>()
  : null;
const NON_VALIDA = { errore: 'Il link non vale più: è scaduto, o la richiesta è già stata decisa' };

/** Cosa si decide: chi chiede, chi entrerebbe, cosa potrebbe fare. Della persona solo il nome; nessun dato della scheda. */
accessi.post('/decidi/vedi', async (c) => {
  const db = c.env.DB;
  const d = await decisione(db, ((await leggiJson(c.req.raw)) as { token?: unknown } | null)?.token);
  if (!d) return c.json(NON_VALIDA, 404);
  const p = await db.prepare('SELECT nome FROM persone WHERE id = ?').bind(d.persona_id).first<{ nome: string }>();
  const nome = async (id: string | null) => id ? (await db.prepare("SELECT COALESCE(NULLIF(trim(nome), ''), email) AS n FROM utenti WHERE id = ?").bind(id).first<{ n: string }>())?.n ?? '' : '';
  return c.json({ persona: p?.nome ?? '', chiede: await nome(d.chiesto_da), entra: d.utente_id ? await nome(d.utente_id) : d.email, livello: d.livello });
});

accessi.post('/decidi', async (c) => {
  const env = c.env, db = env.DB;
  const corpo = (await leggiJson(c.req.raw)) as { token?: unknown; esito?: unknown } | null;
  if (corpo?.esito !== 'si' && corpo?.esito !== 'no') return c.json({ errore: 'Scegli sì o no' }, 400);
  const d = await decisione(db, corpo.token);
  if (!d) return c.json(NON_VALIDA, 404);
  const preso = await db.prepare('UPDATE decisioni_rappresentante SET deciso = ?, esito = ? WHERE id = ? AND deciso IS NULL').bind(iso(), corpo.esito, d.id).run();
  if (!preso.meta.changes) return c.json(NON_VALIDA, 404);
  const s = (await scheda(db, d.persona_id))!;
  const rap = await db.prepare('SELECT utente_id FROM rappresentanti WHERE id = ?').bind(d.rappresentante_id).first<{ utente_id: string | null }>();
  // le altre richieste per la stessa persona da far entrare non servono più
  await db.batch([
    db.prepare(`UPDATE decisioni_rappresentante SET deciso = ?1, esito = 'no' WHERE persona_id = ?2 AND deciso IS NULL AND id <> ?3 AND (utente_id = ?4 OR (email <> '' AND email = ?5))`)
      .bind(iso(), d.persona_id, d.id, d.utente_id, d.email),
    voceRegistro(db, { utenteId: rap?.utente_id ?? null, spazioId: s.spazio_id, personaId: s.id, azione: 'modifica', risorsa: 'decisioni_rappresentante/' + d.id, dettaglio: { esito: corpo.esito } }),
  ]);
  if (corpo.esito === 'no' || await sospesa(db, s.id)) return c.json({ ok: true });
  /* chi l'aveva chiesto è ancora delegato, e a decidere è ancora un rappresentante? Se nel frattempo è cambiato, il sì non apre niente */
  if (!d.chiesto_da || !['rappresentante', 'si'].includes(await farEntrare(db, s.id, d.chiesto_da, VERSIONI_CON_DELEGA))) return c.json({ errore: 'Nel frattempo le cose sono cambiate: chi l’aveva chiesto non può più far entrare nessuno in questa scheda' }, 409);
  if (d.utente_id) {
    if (!(await accesso(db, s.spazio_id, d.utente_id))) {
      await db.batch([dai(db, s.spazio_id, d.utente_id, d.livello, rap?.utente_id ?? d.chiesto_da),
        db.prepare('DELETE FROM richieste_accesso WHERE persona_id = ? AND utente_id = ?').bind(s.id, d.utente_id)]);
      await avvisaIngresso(env, s, rap?.utente_id ?? d.chiesto_da ?? d.utente_id, d.utente_id);
    }
    return c.json({ ok: true });
  }
  // un indirizzo nuovo: parte l'invito, a nome di chi l'ha chiesto
  if (await troppiInviti(db, d.chiesto_da, d.email)) return c.json(TROPPI_INVITI, 429);
  const token = casuale(32), id = nuovoId('inv'), adesso = Date.now();
  await db.batch([
    db.prepare("INSERT INTO inviti (id, famiglia_id, spazio_id, email, ruolo, token_hash, creato, creato_da, scade, parentele) VALUES (?, NULL, ?, ?, 'lettore', ?, ?, ?, ?, '{}')")
      .bind(id, s.spazio_id, d.email, await sha256(token), iso(adesso), d.chiesto_da, iso(adesso + INVITO_GIORNI * GIORNO)),
    db.prepare('INSERT INTO inviti_schede (invito_id, spazio_id, ruolo, solo_emergenze, e_lei) VALUES (?, ?, ?, ?, 0)').bind(id, s.spazio_id, ...colonne(d.livello)),
    db.prepare('UPDATE decisioni_rappresentante SET invito_id = ? WHERE id = ?').bind(id, d.id),
  ]);
  const link = `${new URL(c.req.url).origin}/invito#${token}`;
  await email(env, d.email, 'Sei stato invitato su Quadro Clinico', `Ti hanno invitato su Quadro Clinico a seguire insieme le informazioni di una persona.\n\n` +
    `Per accettare apri questo link entro ${INVITO_GIORNI} giorni ed entra con questo indirizzo email:\n${link}\n\nSe non ti aspettavi l'invito, ignora questa email.\n`);
  return c.json({ ok: true });
});

/* ============================================================ richieste di entrare */

async function richiesta(c: Context<Contesto>) {
  const db = c.env.DB, io = c.get('utente');
  const r = await db.prepare('SELECT id, persona_id, utente_id, e_lei FROM richieste_accesso WHERE id = ? AND ignorata IS NULL').bind(c.req.param('id')!)
    .first<{ id: string; persona_id: string; utente_id: string; e_lei: number }>();
  const s = r ? await scheda(db, r.persona_id) : null;
  if (!r || !s || (await accesso(db, s.spazio_id, io.id)) !== 'titolare' || (!s.delega_libera && s.di_utente !== io.id)) return null;
  return { r, s };
}

accessi.post('/richieste/:id/accetta', async (c) => {
  const env = c.env, db = env.DB, io = c.get('utente');
  const x = await richiesta(c);
  if (!x) return c.json(NON_TROVATO, 404);
  const { r, s } = x;
  { const y = await sospesa(db, s.id); if (y) return rispostaSospesa(c, y); }
  if (r.e_lei) {
    const suo = await db.prepare('SELECT email FROM utenti WHERE id = ?').bind(r.utente_id).first<{ email: string }>();
    if (!suo || await altraEmail(env, s.id, suo.email)) return c.json({ errore: 'La persona ha dato il permesso con un’altra email: può farsi riconoscere da «Il tuo account» con quella, o scrivere a supporto@quadroclinico.it' }, 409);
    const no = await diventaTitolare(env, s, r.utente_id, io.id, 'conferma di un delegato');
    return no ? c.json({ errore: no }, 409) : c.json({ accettata: true });
  }
  const d = z.object({ livello: z.enum(['caregiver', 'lettore', 'emergenze']), famiglia_id: z.string().max(64).optional() }).safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: 'Scegli cosa può fare' }, 400);
  const f = await farEntrare(db, s.id, io.id, VERSIONI_CON_DELEGA);
  if (f !== 'si') return noFarEntrare(c, f);
  const dove = d.data.famiglia_id ?? null;
  if (dove && (!(await invitaInFamiglia(db, dove, io.id)) || (await famigliaInProva(db, dove)))) return c.json(NON_TROVATO, 404);
  await db.batch([
    ...((await accesso(db, s.spazio_id, r.utente_id)) ? [] : [dai(db, s.spazio_id, r.utente_id, d.data.livello, io.id)]),
    ...entraInFamiglia(db, dove, r.utente_id),
    db.prepare('DELETE FROM richieste_accesso WHERE persona_id = ? AND utente_id = ?').bind(s.id, r.utente_id),
    voceRegistro(db, { utenteId: io.id, spazioId: s.spazio_id, personaId: s.id, azione: 'modifica', risorsa: `persone/${s.id}/accessi/${r.utente_id}`, dettaglio: { livello: d.data.livello, da: 'richiesta' } }),
  ]);
  await avvisaIngresso(env, s, io.id, r.utente_id);
  return c.json({ accettata: true });
});

/** Lasciar cadere una richiesta: non si mostra più. La riga resta, segnata. */
accessi.post('/richieste/:id/ignora', async (c) => {
  const db = c.env.DB, io = c.get('utente');
  const x = await richiesta(c);
  if (!x) return c.json(NON_TROVATO, 404);
  await db.batch([
    db.prepare('UPDATE richieste_accesso SET ignorata = ? WHERE id = ? AND ignorata IS NULL').bind(iso(), x.r.id),
    voceRegistro(db, { utenteId: io.id, spazioId: x.s.spazio_id, personaId: x.s.id, azione: 'invito', risorsa: 'richieste/' + x.r.id, dettaglio: { fase: 'ignorata' } }),
  ]);
  return c.json({ ignorata: true });
});

/* ============================================================ «Questa scheda è tua?» */
/* Il codice fiscale serve solo a trovarla. La risposta è sempre la stessa, che la scheda ci sia o no: non si dice chi è seguito, né da chi. */

const Mia = z.object({ codice_fiscale: z.string().max(20) });
const Posta = z.string().trim().toLowerCase().email('Indirizzo email non valido').max(200);

/** Conta OGNI prova dell'utente (non solo quelle che trovano qualcosa: il limite rivelerebbe la differenza). */
async function troppiTentativi(c: Context<Contesto>) {
  const db = c.env.DB, io = c.get('utente');
  const n = (await db.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE utente_id = ? AND risorsa = 'scheda-mia' AND quando > ?").bind(io.id, iso(Date.now() - 3_600_000)).first<{ n: number }>())?.n ?? 0;
  if (n >= MAX_PROVE_ORA) return true;
  await registra(db, { utenteId: io.id, azione: 'lettura', risorsa: 'scheda-mia' });
  return false;
}
const LIBERE = `FROM persone p JOIN spazi s ON s.id = p.spazio_id WHERE p.codice_fiscale = ?1 AND p.di_utente IS NULL AND s.prova = 0 AND COALESCE(p.base_giuridica, '') <> 'rappresentante_legale'
  AND NOT EXISTS (SELECT 1 FROM sospensioni so WHERE so.persona_id = p.id AND so.chiusa IS NULL)`;

/** Solo una scheda vera, con il permesso della persona: una bozza la può creare chiunque con il codice fiscale di un altro. */
export const CON_PERMESSO = "p.stato = 'attiva' AND EXISTS (SELECT 1 FROM consensi k WHERE k.persona_id = p.id AND k.prova <> '' AND k.revocato IS NULL)";

async function conLaSuaEmail(env: Env, cf: string, posta: string) {
  const hmac = await impronta(env.AUTH_SEGRETO!, 'consenso:' + posta);
  return env.DB.prepare(`SELECT p.id ${LIBERE} AND EXISTS (SELECT 1 FROM consensi k WHERE k.persona_id = p.id AND k.prova = 'otp_email' AND k.identita = 1 AND k.firmatario = 'persona' AND k.revocato IS NULL AND k.destinatario_hmac = ?2)
    ORDER BY p.creato LIMIT 1`).bind(cf, hmac).first<{ id: string }>();
}

accessi.post('/scheda-mia/codice', async (c) => {
  const env = c.env, db = env.DB, io = c.get('utente');
  if (!env.RESEND_API_KEY || !env.AUTH_SEGRETO) return c.json({ errore: 'L’invio dei codici non è ancora configurato' }, 503);
  const d = Mia.extend({ email: Posta }).safeParse(await leggiJson(c.req.raw));
  const cf = d.success ? leggiCodiceFiscale(d.data.codice_fiscale)?.cf : null;
  if (!d.success || !cf) return c.json({ errore: d.success ? 'Codice fiscale non valido: controlla lettere e cifre (sono 16)' : primoErrore(d.error) }, 400);
  if (await troppiTentativi(c)) return c.json({ errore: 'Troppe richieste: riprova fra un’ora' }, 429);
  const posta = d.data.email, segreto = env.AUTH_SEGRETO;
  /* si cerca e si scrive dopo la risposta: il tempo non dice se la scheda c'è */
  await dopo(c, async () => {
  const p = await conLaSuaEmail(env, cf, posta);
  if (p) {
    const codice = codiceSeiCifre(), id = nuovoId('cc');
    await db.batch([
      db.prepare("UPDATE consenso_codici SET usato = 1 WHERE persona_id = ? AND usato = 0 AND json_extract(dati, '$.riconosci') IS NOT NULL").bind(p.id),
      db.prepare('INSERT INTO consenso_codici (id, persona_id, richiesto_da, destinatario_hmac, codice_hash, dati, creato, scade) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, p.id, io.id, await impronta(segreto, 'consenso:' + posta), await impronta(segreto, `${id}:${codice}`), JSON.stringify({ riconosci: io.id }), iso(), iso(Date.now() + CODICE_MINUTI * 60_000)),
    ]);
    await email(env, posta, `Il codice per la tua scheda: ${codice}`,
      `Il codice per confermare che la scheda su Quadro Clinico è la tua è ${codice}. Vale ${CODICE_MINUTI} minuti.\n\nChi lo scrive potrà vedere la tua scheda e decidere chi la vede: non darlo a nessuno. Se non l'hai chiesto tu, ignora questa email.\n`);
  }
  });
  return c.json({ ok: true });
});

accessi.post('/scheda-mia/conferma', async (c) => {
  const env = c.env, db = env.DB, io = c.get('utente');
  if (!env.AUTH_SEGRETO) return c.json({ errore: 'Non configurato' }, 503);
  const d = Mia.extend({ email: Posta, codice: z.string().regex(/^\d{6}$/, 'Il codice ha 6 cifre') }).safeParse(await leggiJson(c.req.raw));
  const cf = d.success ? leggiCodiceFiscale(d.data.codice_fiscale)?.cf : null;
  if (!d.success || !cf) return c.json({ errore: d.success ? 'Codice fiscale non valido' : primoErrore(d.error) }, 400);
  const NO = { errore: 'Codice sbagliato o scaduto: chiedine un altro' };
  const p = await conLaSuaEmail(env, cf, d.data.email);
  const r = p ? await db.prepare("SELECT id, codice_hash, tentativi FROM consenso_codici WHERE persona_id = ? AND usato = 0 AND scade > ? AND json_extract(dati, '$.riconosci') = ? ORDER BY creato DESC LIMIT 1")
    .bind(p.id, iso(), io.id).first<{ id: string; codice_hash: string; tentativi: number }>() : null;
  if (!p || !r) return c.json(NO, 400);
  const segreto = env.AUTH_SEGRETO;
  if ((await provaCodice(db, 'consenso_codici', r.id, async () => uguali(await impronta(segreto, `${r.id}:${d.data.codice}`), r.codice_hash))) !== 'giusto') return c.json(NO, 400);
  const no = await diventaTitolare(env, (await scheda(db, p.id))!, io.id, null, 'codice alla sua email');
  return no ? c.json({ errore: no }, 409) : c.json({ persona_id: p.id });
});

/** «Lo conferma chi ti segue»: arriva una richiesta ai delegati. */
accessi.post('/scheda-mia/chiedi', async (c) => {
  const env = c.env, db = env.DB, io = c.get('utente');
  const d = Mia.safeParse(await leggiJson(c.req.raw));
  const cf = d.success ? leggiCodiceFiscale(d.data.codice_fiscale)?.cf : null;
  if (!cf) return c.json({ errore: 'Codice fiscale non valido: controlla lettere e cifre (sono 16)' }, 400);
  if (await troppiTentativi(c)) return c.json({ errore: 'Troppe richieste: riprova fra un’ora' }, 429);
  await dopo(c, async () => {
  for (const p of (await db.prepare(`SELECT p.id, p.spazio_id ${LIBERE} AND ${CON_PERMESSO}`).bind(cf).all<{ id: string; spazio_id: string }>()).results) {
    if (await db.prepare('SELECT 1 FROM richieste_accesso WHERE persona_id = ? AND utente_id = ? AND e_lei = 1 AND creato > ?').bind(p.id, io.id, iso(Date.now() - 30 * GIORNO)).first()) continue;
    await db.batch([
      db.prepare('DELETE FROM richieste_accesso WHERE persona_id = ? AND utente_id = ?').bind(p.id, io.id),
      db.prepare('INSERT INTO richieste_accesso (id, persona_id, utente_id, creato, e_lei) VALUES (?, ?, ?, ?, 1)').bind(nuovoId('ri'), p.id, io.id, iso()),
      voceRegistro(db, { utenteId: io.id, spazioId: p.spazio_id, personaId: p.id, azione: 'invito', risorsa: 'persone/' + p.id, dettaglio: { fase: 'dice di essere lei' } }),
    ]);
    await avvisa(env, p.spazio_id, io.id, true);
  }
  });
  return c.json({ ok: true });
});

/** «Con un documento»: lo guarda chi amministra Quadro, fuori dall'app, e scrive il riferimento. Non vede nome né dati. */
accessi.post('/amministrazione/riconosci', async (c) => {
  const db = c.env.DB;
  const d = z.object({ persona_id: z.string().max(64), email: Posta, riferimento: z.string().trim().min(3, 'Scrivi il riferimento').max(200) }).safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const s = await scheda(db, d.data.persona_id);
  if (!s) return c.json(NON_TROVATO, 404);
  const u = await db.prepare("SELECT id FROM utenti WHERE email = ? AND stato = 'attivo'").bind(d.data.email).first<{ id: string }>();
  if (!u) return c.json({ errore: 'Con questa email non c’è un account: prima deve registrarsi' }, 409);
  const no = await diventaTitolare(c.env, s, u.id, null, 'documento: ' + d.data.riferimento);
  return no ? c.json({ errore: no }, 409) : c.json({ riconosciuta: true });
});
