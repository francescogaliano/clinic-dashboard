/*
 * Conservazione automatica (doc 19, blocco 5) e registro sigillato. Gira nel lavoro programmato, a lotti.
 *
 * | Cosa                 | Regola                                                                 |
 * | codici_accesso       | cancellati 30 giorni dopo la creazione                                 |
 * | consenso_codici      | cancellati 30 giorni dopo la scadenza                                  |
 * | sfide_passkey        | cancellate dopo la scadenza                                            |
 * | sessioni             | cancellate 30 giorni dopo la scadenza (anche se revocate prima)        |
 * | ingressi             | in attesa o decisi (0062): cancellati 30 giorni dopo la scadenza       |
 * | codici_riserva       | usati o sostituiti (0063): cancellati dopo 30 giorni                   |
 * | inviti               | scaduti o revocati: cancellati dopo 90 giorni                          |
 * | registro_accessi     | righe più vecchie di 24 mesi cancellate (i sigilli restano)           |
 * | account inattivi     | 24 mesi senza accesso: email di avviso; 60 giorni dopo, cancellazione |
 * | consensi             | 10 anni dopo la revoca, cancellati (solo righe di prova)              |
 *
 * Il registro si sigilla un giorno (UTC) alla volta, dal primo non sigillato fino a ieri: SHA-256 delle righe in
 * ordine (quando, id) più l'impronta del giorno prima. `verificaRegistro` ricalcola e dice dove non torna.
 */
import type { Env } from './env';
import { sha256 } from './cripto';
import { inviaEmail } from './email';
import { eseguiCancellaAccount } from './cancellazioni';
import { registra } from './registro';

const GIORNO = 86_400_000;
const iso = (t: number) => new Date(t).toISOString();
const LOTTO = 500;
/** cancella a lotti (SQLite non ha DELETE … LIMIT di serie) */
const via = (db: D1Database, t: string, dove: string, ...v: unknown[]) =>
  db.prepare(`DELETE FROM ${t} WHERE rowid IN (SELECT rowid FROM ${t} WHERE ${dove} LIMIT ${LOTTO})`).bind(...v);

export async function pulizia(env: Env, ora = Date.now()) {
  const db = env.DB;
  const r = await db.batch([
    via(db, 'codici_accesso', 'creato < ?', iso(ora - 30 * GIORNO)),
    via(db, 'consenso_codici', 'scade < ?', iso(ora - 30 * GIORNO)),
    via(db, 'sfide_passkey', 'scade < ?', iso(ora)),
    via(db, 'sessioni', 'scade < ?', iso(ora - 30 * GIORNO)),
    via(db, 'ingressi', 'scade < ?', iso(ora - 30 * GIORNO)),   // 0062: come le sessioni
    via(db, 'codici_riserva', 'finito < ?', iso(ora - 30 * GIORNO)),   // 0063: usati o sostituiti; quello che vale resta
    via(db, 'inviti', '(accettato IS NULL AND scade < ?1) OR (revocato IS NOT NULL AND revocato < ?1)', iso(ora - 90 * GIORNO)),
    via(db, 'registro_accessi', 'quando < ?', iso(ora - 730 * GIORNO).slice(0, 10)),   // a giorni interi: i sigilli dei giorni rimasti tornano
    via(db, 'consensi', 'revocato IS NOT NULL AND revocato < ?', iso(ora - 3650 * GIORNO)),
    via(db, 'salvataggi', 'creato < ?', iso(ora - 30 * GIORNO)),   // 0042: servono solo a non salvare due volte
    via(db, 'invii', 'creato < ?', iso(ora - GIORNO)),   // 0045: idem, per ogni altra cosa nuova
    via(db, 'segnalazioni', 'chiusa < ?', iso(ora - 730 * GIORNO)),   // 0054: come i messaggi al supporto, 24 mesi dalla chiusura
  ]);
  const nomi = ['codici', 'codici_consenso', 'sfide', 'sessioni', 'ingressi', 'riserva', 'inviti', 'registro', 'consensi', 'salvataggi', 'invii', 'segnalazioni'];
  return Object.fromEntries(nomi.map((n, i) => [n, r[i]!.meta.changes]).filter(([, n]) => n));
}

/** Account fermi: 24 mesi → avviso; 60 giorni dopo l'avviso, senza un nuovo accesso → cancellazione (come il blocco 2). */
export async function inattivi(env: Env, ora = Date.now(), max = 5) {
  const db = env.DB;
  const soglia = iso(ora - 730 * GIORNO);
  const daAvvisare = (await db.prepare(`SELECT id, email FROM utenti WHERE stato = 'attivo' AND avvisato_inattivo IS NULL
    AND COALESCE(ultimo_accesso, creato) < ? LIMIT ?`).bind(soglia, max).all<{ id: string; email: string }>()).results;
  for (const u of daAvvisare) {
    if (env.RESEND_API_KEY) {
      try {
        await inviaEmail(env.RESEND_API_KEY, env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', { a: u.email, oggetto: 'Il tuo account Quadro Clinico è fermo da due anni',
          testo: 'Non entri in Quadro Clinico da due anni. Se non entri entro 60 giorni, il tuo account viene cancellato, con le famiglie di cui sei l’unico responsabile.\n\n' +
            'Per tenerlo basta entrare una volta. Se vuoi, prima puoi scaricare i tuoi dati da «Privacy e consensi».\n' }, env.RISPONDI_A_EMAIL);
      } catch { continue; }   // senza avviso non si cancella: riprova al giro dopo
    }
    await db.prepare('UPDATE utenti SET avvisato_inattivo = ? WHERE id = ?').bind(iso(ora), u.id).run();
  }
  /* rientrato dopo l'avviso: l'avviso si dimentica */
  await db.prepare('UPDATE utenti SET avvisato_inattivo = NULL WHERE avvisato_inattivo IS NOT NULL AND ultimo_accesso > avvisato_inattivo').run();
  const daCancellare = (await db.prepare(`SELECT id FROM utenti WHERE stato = 'attivo' AND avvisato_inattivo < ? AND COALESCE(ultimo_accesso, creato) < avvisato_inattivo LIMIT ?`)
    .bind(iso(ora - 60 * GIORNO), max).all<{ id: string }>()).results;
  for (const u of daCancellare) await eseguiCancellaAccount(env, u.id);
  return { avvisati: daAvvisare.length, cancellati: daCancellare.length };
}

/** Le righe di un giorno (UTC) come testo canonico, nell'ordine fisso. */
async function impronta(db: D1Database, giorno: string, precedente: string) {
  const r = (await db.prepare(`SELECT id, quando, COALESCE(utente_id, '') AS u, COALESCE(spazio_id, '') AS s, COALESCE(persona_id, '') AS p, azione, risorsa, esito, dettaglio
    FROM registro_accessi WHERE quando >= ? AND quando < ? ORDER BY quando, id`).bind(`${giorno}T00:00:00`, `${giorno}T99`).all<Record<string, string>>()).results;
  const testo = precedente + '\n' + r.map((x) => [x.id, x.quando, x.u, x.s, x.p, x.azione, x.risorsa, x.esito, x.dettaglio].join('\t')).join('\n');
  return { righe: r.length, impronta: await sha256(testo) };
}

/** Sigilla i giorni finiti non ancora sigillati (fino a ieri, UTC), al massimo `max` per giro. */
export async function sigilla(env: Env, ora = Date.now(), max = 10) {
  const db = env.DB;
  const ultimo = await db.prepare('SELECT giorno, impronta FROM registro_sigilli ORDER BY giorno DESC LIMIT 1').first<{ giorno: string; impronta: string }>();
  const ieri = iso(ora - GIORNO).slice(0, 10);
  let giorno: string;
  if (ultimo) giorno = iso(Date.parse(`${ultimo.giorno}T00:00:00Z`) + GIORNO).slice(0, 10);
  else {
    const primo = await db.prepare('SELECT MIN(quando) AS q FROM registro_accessi').first<{ q: string | null }>();
    if (!primo?.q) return 0;
    giorno = primo.q.slice(0, 10);
  }
  let precedente = ultimo?.impronta ?? '';
  let n = 0;
  while (giorno <= ieri && n < max) {
    const x = await impronta(db, giorno, precedente);
    await db.prepare('INSERT INTO registro_sigilli (giorno, righe, impronta, precedente, sigillato) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
      .bind(giorno, x.righe, x.impronta, precedente, iso(ora)).run();
    precedente = x.impronta;
    giorno = iso(Date.parse(`${giorno}T00:00:00Z`) + GIORNO).slice(0, 10);
    n++;
  }
  return n;
}

/** Ricalcola i sigilli dei giorni ancora nel registro: ritorna i giorni che non tornano (vuoto = tutto integro). */
export async function verificaRegistro(env: Env, dal = '0000') {
  const db = env.DB;
  const minimo = (await db.prepare('SELECT MIN(quando) AS q FROM registro_accessi').first<{ q: string | null }>())?.q?.slice(0, 10) ?? '9999';
  const s = (await db.prepare('SELECT giorno, righe, impronta, precedente FROM registro_sigilli WHERE giorno >= ? ORDER BY giorno').bind(dal > minimo ? dal : minimo)
    .all<{ giorno: string; righe: number; impronta: string; precedente: string }>()).results;
  const male: string[] = [];
  let prima: string | null = null;
  for (const x of s) {
    if (prima !== null && x.precedente !== prima) male.push(x.giorno);
    const y = await impronta(db, x.giorno, x.precedente);
    if (y.impronta !== x.impronta) male.push(x.giorno);
    prima = x.impronta;
  }
  return { giorni: s.length, non_tornano: [...new Set(male)] };
}

const amministratori = (env: Env) => (env.AMMINISTRATORI ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
export async function scriviAgliAmministratori(env: Env, oggetto: string, testo: string) {
  if (!env.RESEND_API_KEY) return;
  for (const a of amministratori(env)) {
    try { await inviaEmail(env.RESEND_API_KEY, env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', { a, oggetto, testo }, env.RISPONDI_A_EMAIL); } catch { /* riprova al giro dopo */ }
  }
}
/** È passato almeno `giorni` dall'ultima volta che il lavoro `risorsa` è stato fatto? (lo dice il registro) */
export async function daFare(db: D1Database, risorsa: string, giorni: number, ora: number) {
  return !(await db.prepare('SELECT 1 FROM registro_accessi WHERE risorsa = ? AND quando > ? LIMIT 1').bind(risorsa, iso(ora - giorni * GIORNO)).first());
}

/**
 * Ogni settimana: si ricontrollano i sigilli degli ultimi 35 giorni. Se un giorno non torna, gli amministratori ricevono
 * un'email (senza dati: solo i giorni) e la procedura delle violazioni comincia (docs/ACCESSI-AMMINISTRATIVI.md §4).
 * Ogni mese: il promemoria di cancellare i messaggi al supporto chiusi da più di 24 mesi (sono nella casella, fuori
 * dall'app: l'informativa lo promette).
 */
/** Accessi rifiutati in un'ora oltre i quali si avvisa (un utente che sbaglia il codice ne fa al massimo 5). */
export const SOGLIA_ACCESSI_NEGATI = 30;

export async function controlliPeriodici(env: Env, ora = Date.now()) {
  const db = env.DB;
  const esito: { verifica?: string[]; promemoria?: boolean; errori?: number; accessi_negati?: number } = {};
  if (await daFare(db, 'registro/verifica', 7, ora)) {
    const v = await verificaRegistro(env, iso(ora - 35 * GIORNO).slice(0, 10));
    esito.verifica = v.non_tornano;
    await registra(db, { utenteId: null, azione: 'lettura', risorsa: 'registro/verifica', esito: v.non_tornano.length ? 'errore' : 'ok', dettaglio: { giorni: v.giorni, non_tornano: v.non_tornano.join(',') } });
    if (v.non_tornano.length) {
      await scriviAgliAmministratori(env, 'Quadro: il registro non torna',
        `La verifica settimanale dei sigilli del registro ha trovato giorni alterati: ${v.non_tornano.join(', ')}.\n\n`
        + 'Una riga è stata cambiata o tolta dopo il sigillo. Segui la procedura delle violazioni (docs/ACCESSI-AMMINISTRATIVI.md, §4): le 72 ore partono da adesso.\n');
    }
  }
  /* 0052: gli errori tecnici di ieri, se ce ne sono, in un'email agli amministratori; si tengono 30 giorni */
  if (await daFare(db, 'errori/riepilogo', 1, ora)) {
    const ieri = iso(ora - GIORNO).slice(0, 10);
    const { erroriDelGiorno } = await import('./errori');
    const e = await erroriDelGiorno(env, ieri);
    await registra(db, { utenteId: null, azione: 'lettura', risorsa: 'errori/riepilogo', dettaglio: { righe: e.length } });
    await db.prepare('DELETE FROM errori WHERE giorno < ?').bind(iso(ora - 30 * GIORNO).slice(0, 10)).run();
    if (e.length) {
      esito.errori = e.reduce((n, x) => n + x.volte, 0);
      await scriviAgliAmministratori(env, `Quadro (${env.AMBIENTE}): ${esito.errori} errori il ${ieri}`,
        'Errori tecnici del giorno, già ripuliti (niente utenti, niente dati):\n\n'
        + e.map((x) => `${x.volte}× [${x.origine}] ${x.tipo}: ${x.messaggio} — ${x.dove}`).join('\n')
        + '\n\nI log completi sono nei Workers Logs di Cloudflare.\n');
    }
  }
  /* QD-T02 S4: troppi accessi rifiutati nell'ultima ora (codici sbagliati, passkey) = qualcuno prova a entrare. Al massimo un avviso ogni 6 ore. */
  const negati = await db.prepare("SELECT COUNT(*) AS n FROM registro_accessi WHERE azione = 'accesso' AND esito = 'negato' AND quando > ?").bind(iso(ora - GIORNO / 24)).first<{ n: number }>();
  if ((negati?.n ?? 0) >= SOGLIA_ACCESSI_NEGATI && await daFare(db, 'accessi/allarme', 0.25, ora)) {
    esito.accessi_negati = negati!.n;
    await registra(db, { utenteId: null, azione: 'lettura', risorsa: 'accessi/allarme', esito: 'errore', dettaglio: { negati: negati!.n } });
    await scriviAgliAmministratori(env, `Quadro (${env.AMBIENTE}): ${negati!.n} accessi rifiutati nell’ultima ora`,
      `Nell'ultima ora sono stati rifiutati ${negati!.n} tentativi di accesso (codici sbagliati, troppi codici, passkey non valide).\n\n`
      + 'Può essere qualcuno che prova a entrare. I limiti per email e per indirizzo reggono da soli; guarda il registro (conteggi per fase) '
      + 'e, se continua, la procedura in docs/ACCESSI-AMMINISTRATIVI.md.\n');
  }
  if (await daFare(db, 'promemoria/supporto', 30, ora)) {
    esito.promemoria = true;
    await registra(db, { utenteId: null, azione: 'lettura', risorsa: 'promemoria/supporto' });
    await scriviAgliAmministratori(env, 'Quadro: promemoria del mese',
      'Come promette l’informativa, cancella dalla casella del supporto i messaggi delle richieste chiuse da più di 24 mesi.\n\n'
      + 'Fai la prova di ripristino del mese (docs/RIPRISTINO.md, «Prove») e annotala nel registro delle prove: la copia di ieri, decifrata e letta.\n\n'
      + 'Se nel mese hai avuto accesso ai dati di qualcuno, controlla che sia annotato in docs/ACCESSI-AMMINISTRATIVI.md.\n');
  }
  return esito;
}
