/*
 * Assistenza su richiesta (0055, 20/12/2026; mockup AS1–AS4).
 *
 * Chi segue una scheda, con diritto di scrittura, apre all'assistenza una parte della scheda: un elemento, un percorso
 * o tutta la scheda. Sceglie per quanto tempo (24 ore o 7 giorni) e se l'assistenza può solo vedere o anche correggere.
 * Senza un'assistenza aperta, chi amministra non vede la scheda e non sa che esiste: il pannello mostra solo le
 * assistenze aperte, con l'email mascherata e il motivo scritto dall'utente.
 *
 * Chi amministra entra solo dal pannello aperto (richiediPannello). Vede solo ciò che sta nell'ambito e corregge solo
 * titolo, data e «nasce da» degli eventi dell'ambito. Ogni lettura e ogni correzione va nel registro della scheda.
 * Ogni correzione si salva con il prima e il dopo, e chi segue la scheda la può annullare. Le correzioni non passano
 * dai permessi della persona (accessoPersona): l'unica porta è l'assistenza aperta, controllata qui a ogni richiesta.
 */
import { Hono } from 'hono';
import { PROSSIME_VERSIONI, VERSIONI_CON_ASSISTENZA, ChiudiAssistenza, CorrezioneAssistenza, DURATE_ASSISTENZA, NuovaAssistenza, eventiDelPercorso, type Assistenza, type ModificaAssistenza } from '@quadro/shared';
import type { Contesto } from './env';
import { richiediUtente } from './accesso';
import { NON_TROVATO, accessoPersona, leggiJson, limiteJson, oggiRoma, primoErrore } from './comuni';
import { scriviAgliAmministratori } from './conservazione';
import { nuovoId } from './cripto';
import { ruoloSullaPersona } from './permessi';
import { inviaEmail } from './email';
import { registra, voceRegistro } from './registro';
import { controllaOrigini } from './provenienze';

type Riga = Omit<Assistenza, 'correggere' | 'aperta_da_nome'> & { correggere: number; aperta_da: string | null; aperta_da_nome: string | null; aperta_da_email: string | null };
const COLONNE = `a.id, a.persona_id, a.aperta_da, a.ambito, a.oggetto_id, a.correggere, a.motivo, a.creata, a.scade, a.chiusa, a.chiusa_da, a.nota,
  u.nome AS aperta_da_nome, u.email AS aperta_da_email`;
const pulisci = (r: Riga): Assistenza => ({
  id: r.id, persona_id: r.persona_id, ambito: r.ambito, oggetto_id: r.oggetto_id, correggere: r.correggere === 1, motivo: r.motivo,
  creata: r.creata, scade: r.scade, chiusa: r.chiusa, chiusa_da: r.chiusa_da, nota: r.nota, aperta_da_nome: r.aperta_da_nome || 'Chi segue la scheda',
});
const mascherata = (e: string | null) => (e ? `${e.split('@')[0]!.slice(0, 8)}@…` : '—');

/** Chiude le assistenze scadute (si fa prima di ogni lettura: niente lavoro a orario). */
async function chiudiScadute(db: D1Database, ora: string, personaId?: string) {
  await db.prepare(`UPDATE assistenze SET chiusa = scade, chiusa_da = 'scadenza' WHERE chiusa IS NULL AND scade <= ?${personaId ? ' AND persona_id = ?' : ''}`)
    .bind(...(personaId ? [ora, personaId] : [ora])).run();
}

const leggiModifiche = async (db: D1Database, personaId: string): Promise<ModificaAssistenza[]> => {
  const r = await db.prepare('SELECT id, assistenza_id, evento_id, prima, dopo, fatta, annullata FROM assistenza_modifiche WHERE persona_id = ? ORDER BY fatta DESC LIMIT 50')
    .bind(personaId).all<Omit<ModificaAssistenza, 'prima' | 'dopo'> & { prima: string; dopo: string }>();
  return r.results.map((m) => ({ ...m, prima: JSON.parse(m.prima) as ModificaAssistenza['prima'], dopo: JSON.parse(m.dopo) as ModificaAssistenza['dopo'] }));
};

/* ================================================================== chi segue la scheda */
export const assistenza = new Hono<Contesto>();
/* 20/12/2026: in produzione si accende quando valgono informativa e termini che la descrivono (beta-2027-01b, dall'8 gennaio 2027);
   prima risponde 404, come se non ci fosse. ASSISTENZA_ATTIVA = '1' la accende prima, '0' la tiene spenta anche dopo. */
export const ASSISTENZA_DAL = PROSSIME_VERSIONI.privacy!.dal;
const spenta = (c: { env: Contesto['Bindings'] }) => c.env.AMBIENTE === 'prod'
  && (c.env.ASSISTENZA_ATTIVA === '0' || (c.env.ASSISTENZA_ATTIVA !== '1' && oggiRoma() < ASSISTENZA_DAL));
assistenza.use('*', async (c, next) => (spenta(c) && /\/(persone\/[^/]+\/assistenza|assistenze|assistenza-modifiche)(\/|$)/.test(c.req.path) ? c.json(NON_TROVATO, 404) : next()));
assistenza.use('/assistenza/attiva', richiediUtente);
/** L'app chiede se mostrare «Chiedi aiuto all'assistenza». */
assistenza.get('/assistenza/attiva', (c) => c.json({ attiva: !spenta(c) }));
assistenza.use('/persone/:id/assistenza', richiediUtente);
assistenza.use('/persone/:id/assistenza/*', richiediUtente);
assistenza.use('/assistenze/*', richiediUtente);
assistenza.use('/assistenza-modifiche/*', richiediUtente);

/** L'assistenza aperta (se c'è) e le correzioni fatte dall'assistenza: le vede chiunque segua la scheda. */
assistenza.get('/persone/:id/assistenza', async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'leggere');
  if (acc instanceof Response) return acc;
  const db = c.env.DB;
  await chiudiScadute(db, new Date().toISOString(), acc.personaId);
  const aperta = await db.prepare(`SELECT ${COLONNE} FROM assistenze a LEFT JOIN utenti u ON u.id = a.aperta_da WHERE a.persona_id = ? AND a.chiusa IS NULL`).bind(acc.personaId).first<Riga>();
  const ultima = aperta ? null : await db.prepare(`SELECT ${COLONNE} FROM assistenze a LEFT JOIN utenti u ON u.id = a.aperta_da WHERE a.persona_id = ? AND a.chiusa_da = 'assistenza' ORDER BY a.chiusa DESC LIMIT 1`).bind(acc.personaId).first<Riga>();
  return c.json({ aperta: aperta ? pulisci(aperta) : null, ultima_chiusa: ultima ? pulisci(ultima) : null, modifiche: await leggiModifiche(db, acc.personaId) });
});

assistenza.post('/persone/:id/assistenza', limiteJson, async (c) => {
  const acc = await accessoPersona(c, c.req.param('id'), 'scrivere');
  if (acc instanceof Response) return acc;
  const d = NuovaAssistenza.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
  const db = c.env.DB, io = c.get('utente');
  if (d.data.oggetto_id && !(await db.prepare('SELECT 1 FROM eventi WHERE id = ? AND persona_id = ?').bind(d.data.oggetto_id, acc.personaId).first()))
    return c.json(NON_TROVATO, 404);
  const ora = new Date(), oraIso = ora.toISOString();
  await chiudiScadute(db, oraIso, acc.personaId);
  if (await db.prepare('SELECT 1 FROM assistenze WHERE persona_id = ? AND chiusa IS NULL').bind(acc.personaId).first())
    return c.json({ errore: 'C’è già un’assistenza aperta su questa scheda: chiudila prima di aprirne un’altra' }, 409);
  const oggi = await db.prepare('SELECT COUNT(*) AS n FROM assistenze WHERE aperta_da = ? AND creata > ?').bind(io.id, new Date(ora.getTime() - 86_400_000).toISOString()).first<{ n: number }>();
  if ((oggi?.n ?? 0) >= 5) return c.json({ errore: 'Hai già aperto l’assistenza cinque volte oggi: scrivi a supporto@quadroclinico.it' }, 429);
  /* il permesso della persona deve parlare dell'assistenza: con un testo più vecchio si chiede prima quello nuovo */
  const permesso = await db.prepare(`SELECT 1 FROM persone p JOIN spazi s ON s.id = p.spazio_id WHERE p.id = ?1 AND s.prova = 1   -- la famiglia inventata non ha permessi
    UNION ALL SELECT 1 FROM consensi WHERE persona_id = ?1 AND prova <> '' AND revocato IS NULL AND versione_documento IN (SELECT value FROM json_each(?2)) LIMIT 1`)
    .bind(acc.personaId, JSON.stringify(VERSIONI_CON_ASSISTENZA)).first();
  if (!permesso) return c.json({ errore: 'Il permesso di questa persona è di prima dell’assistenza e non ne parla: chiediglielo di nuovo da «Il permesso», poi potrai aprire l’assistenza' }, 409);
  const id = nuovoId('ass');
  const scade = new Date(ora.getTime() + DURATE_ASSISTENZA[d.data.durata] * 3600_000).toISOString();
  await db.batch([
    db.prepare('INSERT INTO assistenze (id, persona_id, aperta_da, ambito, oggetto_id, correggere, motivo, creata, scade) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, acc.personaId, io.id, d.data.ambito, d.data.oggetto_id, d.data.correggere ? 1 : 0, d.data.motivo, oraIso, scade),
    voceRegistro(db, { utenteId: io.id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'creazione', risorsa: 'assistenze/' + id,
      dettaglio: { ambito: d.data.ambito, durata: d.data.durata, correggere: d.data.correggere } }),
  ]);
  /* agli amministratori niente del contenuto: solo che c'è un'assistenza da guardare */
  await scriviAgliAmministratori(c.env, `Quadro (${c.env.AMBIENTE}): assistenza aperta`, `Un utente ha aperto l’assistenza su una scheda (${d.data.ambito}, ${d.data.durata}, ${d.data.correggere ? 'anche per correggere' : 'solo per vedere'}).\nLa trovi nel pannello › Service desk.`).catch(() => {});
  const r = await db.prepare(`SELECT ${COLONNE} FROM assistenze a LEFT JOIN utenti u ON u.id = a.aperta_da WHERE a.id = ?`).bind(id).first<Riga>();
  return c.json(pulisci(r!), 201);
});

assistenza.post('/assistenze/:id/chiudi', async (c) => {
  const db = c.env.DB;
  const a = await db.prepare('SELECT persona_id FROM assistenze WHERE id = ? AND chiusa IS NULL').bind(c.req.param('id')).first<{ persona_id: string }>();
  if (!a) return c.json(NON_TROVATO, 404);
  /* chiudere è sempre possibile per chi vede la scheda: togliere un accesso non deve aspettare nessuno */
  /* anche con la scheda sospesa: qui basta esserci (niente accessoPersona, che risponderebbe 423) */
  const acc = await ruoloSullaPersona(db, a.persona_id, c.get('utente').id);
  if (!acc) return c.json(NON_TROVATO, 404);
  const ora = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE assistenze SET chiusa = ?, chiusa_da = 'utente' WHERE id = ? AND chiusa IS NULL").bind(ora, c.req.param('id')),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: a.persona_id, azione: 'modifica', risorsa: 'assistenze/' + c.req.param('id'), dettaglio: { fase: 'chiusa' } }),
  ]);
  return c.json({ chiusa: ora });
});

/** Annulla una correzione dell'assistenza: torna il prima, se nel frattempo nessuno ha cambiato quei campi. */
assistenza.post('/assistenza-modifiche/:id/annulla', async (c) => {
  const db = c.env.DB;
  const m = await db.prepare('SELECT id, persona_id, evento_id, prima, dopo, annullata FROM assistenza_modifiche WHERE id = ?').bind(c.req.param('id'))
    .first<{ id: string; persona_id: string; evento_id: string; prima: string; dopo: string; annullata: string | null }>();
  if (!m) return c.json(NON_TROVATO, 404);
  const acc = await accessoPersona(c, m.persona_id, 'scrivere');
  if (acc instanceof Response) return acc;
  if (m.annullata) return c.json({ errore: 'Questa correzione è già stata annullata' }, 409);
  const prima = JSON.parse(m.prima) as Record<string, string | null>, dopo = JSON.parse(m.dopo) as Record<string, string | null>;
  const campi = Object.keys(dopo);
  const ora = await db.prepare(`SELECT ${campi.join(', ')} FROM eventi WHERE id = ? AND persona_id = ?`).bind(m.evento_id, m.persona_id).first<Record<string, string | null>>();
  if (!ora) return c.json(NON_TROVATO, 404);
  if (campi.some((k) => ora[k] !== dopo[k])) return c.json({ errore: 'Dopo la correzione questo elemento è stato cambiato ancora: sistemalo a mano' }, 409);
  const quando = new Date().toISOString();
  await db.batch([
    db.prepare(`UPDATE eventi SET ${campi.map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND persona_id = ?`).bind(...campi.map((k) => prima[k] ?? null), m.evento_id, m.persona_id),
    db.prepare('UPDATE assistenza_modifiche SET annullata = ?, annullata_da = ? WHERE id = ?').bind(quando, c.get('utente').id, m.id),
    voceRegistro(db, { utenteId: c.get('utente').id, spazioId: acc.spazioId, personaId: acc.personaId, azione: 'modifica', risorsa: 'eventi/' + m.evento_id, dettaglio: { assistenza_annullata: m.id } }),
  ]);
  return c.json({ annullata: quando });
});

/* ================================================================== chi amministra (dentro il pannello) */
type Ev = { id: string; data: string; tipo: string; tit: string; origine_id: string | null; percorso_id: string | null; percorso_suo: number };

/** L'assistenza, se è aperta e non scaduta. Una scheda sospesa non la apre nessuno, nemmeno chi amministra. */
async function aperta(db: D1Database, id: string): Promise<(Riga & { spazio_id: string }) | null> {
  await chiudiScadute(db, new Date().toISOString());
  return db.prepare(`SELECT ${COLONNE}, p.spazio_id FROM assistenze a LEFT JOIN utenti u ON u.id = a.aperta_da JOIN persone p ON p.id = a.persona_id WHERE a.id = ? AND a.chiusa IS NULL
    AND NOT EXISTS (SELECT 1 FROM sospensioni s WHERE s.persona_id = a.persona_id AND s.chiusa IS NULL)`)
    .bind(id).first<Riga & { spazio_id: string }>();
}

/** Gli eventi che l'assistenza può vedere: l'elemento, il percorso o tutta la scheda. */
async function ambitoDi(db: D1Database, a: Riga): Promise<Ev[]> {
  const tutti = (await db.prepare('SELECT id, data, tipo, tit, origine_id, percorso_id, percorso_suo FROM eventi WHERE persona_id = ? ORDER BY data, id').bind(a.persona_id).all<Ev>()).results;
  if (a.ambito === 'scheda') return tutti;
  if (a.ambito === 'elemento') return tutti.filter((e) => e.id === a.oggetto_id);
  const dentro = eventiDelPercorso(tutti, a.oggetto_id!);
  return tutti.filter((e) => dentro.has(e.id));
}

export function rotteAssistenzaPannello(p: Hono<Contesto>) {
  p.use('/pannello/assistenze', async (c, next) => (spenta(c) ? c.json([], 200) : next()));
  p.use('/pannello/assistenze/*', async (c, next) => (spenta(c) ? c.json(NON_TROVATO, 404) : next()));
  /** Le assistenze aperte: email mascherata, ambito, motivo scritto dall'utente. Nessun nome della persona seguita. */
  p.get('/pannello/assistenze', async (c) => {
    const db = c.env.DB;
    await chiudiScadute(db, new Date().toISOString());
    const r = await db.prepare(`SELECT ${COLONNE} FROM assistenze a LEFT JOIN utenti u ON u.id = a.aperta_da WHERE a.chiusa IS NULL ORDER BY a.scade`).all<Riga>();
    return c.json(r.results.map((x) => ({ ...pulisci(x), aperta_da_nome: undefined, chi: mascherata(x.aperta_da_email) })));
  });

  /** Entrare in assistenza: il nome della persona e gli eventi dell'ambito. Ogni ingresso è una lettura nel registro. */
  p.get('/pannello/assistenze/:id', async (c) => {
    const db = c.env.DB;
    const a = await aperta(db, c.req.param('id'));
    if (!a) return c.json(NON_TROVATO, 404);
    const persona = await db.prepare('SELECT nome FROM persone WHERE id = ?').bind(a.persona_id).first<{ nome: string }>();
    const eventi = await ambitoDi(db, a);
    await registra(db, { utenteId: c.get('utente').id, spazioId: a.spazio_id, personaId: a.persona_id, azione: 'lettura', risorsa: 'assistenze/' + a.id, dettaglio: { assistenza: true, elementi: eventi.length } });
    return c.json({ assistenza: { ...pulisci(a), aperta_da_nome: undefined, chi: mascherata(a.aperta_da_email) }, persona: persona?.nome ?? '', eventi: eventi.map(({ percorso_suo: _s, percorso_id: _p, ...e }) => e), modifiche: await leggiModifiche(db, a.persona_id).then((m) => m.filter((x) => x.assistenza_id === a.id)) });
  });

  /** Una correzione: solo se l'assistenza la permette, solo su un evento dell'ambito, con «nasce da» dentro l'ambito. */
  p.patch('/pannello/assistenze/:id/eventi/:evento', limiteJson, async (c) => {
    const db = c.env.DB;
    const a = await aperta(db, c.req.param('id'));
    if (!a) return c.json(NON_TROVATO, 404);
    if (a.correggere !== 1) return c.json({ errore: 'Questa assistenza è solo per vedere' }, 403);
    const d = CorrezioneAssistenza.safeParse(await leggiJson(c.req.raw));
    if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
    const eventi = await ambitoDi(db, a);
    const ev = eventi.find((e) => e.id === c.req.param('evento'));
    if (!ev) return c.json(NON_TROVATO, 404);
    const nuovo: Record<string, string | null> = {};
    if (d.data.tit !== undefined && d.data.tit !== ev.tit) nuovo.tit = d.data.tit;
    if (d.data.data !== undefined && d.data.data !== ev.data) nuovo.data = d.data.data;
    if (d.data.origine_id !== undefined && d.data.origine_id !== ev.origine_id) {
      if (d.data.origine_id !== null) {
        if (!eventi.some((e) => e.id === d.data.origine_id)) return c.json({ errore: 'Il passo d’origine deve stare in ciò che l’utente ha aperto' }, 400);
        const err = await controllaOrigini(db, a.persona_id, [d.data.origine_id], ev.id, { data: nuovo.data ?? ev.data, gia: [] });
        if (err) return c.json({ errore: err }, 400);
        /* niente giri: l'origine non può stare sotto questo evento */
        const sotto = eventiDelPercorso(eventi, ev.id);
        if (sotto.has(d.data.origine_id)) return c.json({ errore: 'Così il percorso farebbe un giro: scegli un passo che viene prima' }, 400);
      }
      nuovo.origine_id = d.data.origine_id;
    }
    if (!Object.keys(nuovo).length) return c.json({ errore: 'Niente da cambiare' }, 400);
    const prima = Object.fromEntries(Object.keys(nuovo).map((k) => [k, (ev as Record<string, unknown>)[k] as string | null]));
    const mid = nuovoId('am'), ora = new Date().toISOString(), campi = Object.keys(nuovo);
    await db.batch([
      db.prepare(`UPDATE eventi SET ${campi.map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND persona_id = ?`).bind(...campi.map((k) => nuovo[k]), ev.id, a.persona_id),
      db.prepare('INSERT INTO assistenza_modifiche (id, assistenza_id, persona_id, evento_id, prima, dopo, fatta) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(mid, a.id, a.persona_id, ev.id, JSON.stringify(prima), JSON.stringify(nuovo), ora),
      voceRegistro(db, { utenteId: c.get('utente').id, spazioId: a.spazio_id, personaId: a.persona_id, azione: 'modifica', risorsa: 'eventi/' + ev.id, dettaglio: { assistenza: a.id, campi: campi.join(' ') } }),
    ]);
    const salvato = await db.prepare('SELECT id, data, tipo, tit, origine_id FROM eventi WHERE id = ?').bind(ev.id).first();
    return c.json({ evento: salvato, modifica: mid });
  });

  /** Chiudere il ticket, con una riga per l'utente: cosa si è fatto. L'utente la riceve per email. */
  p.post('/pannello/assistenze/:id/chiudi', limiteJson, async (c) => {
    const db = c.env.DB;
    const a = await aperta(db, c.req.param('id'));
    if (!a) return c.json(NON_TROVATO, 404);
    const d = ChiudiAssistenza.safeParse(await leggiJson(c.req.raw));
    if (!d.success) return c.json({ errore: primoErrore(d.error) }, 400);
    const ora = new Date().toISOString();
    await db.batch([
      db.prepare("UPDATE assistenze SET chiusa = ?, chiusa_da = 'assistenza', nota = ? WHERE id = ? AND chiusa IS NULL").bind(ora, d.data.nota || null, a.id),
      voceRegistro(db, { utenteId: c.get('utente').id, spazioId: a.spazio_id, personaId: a.persona_id, azione: 'modifica', risorsa: 'assistenze/' + a.id, dettaglio: { fase: 'chiusa' } }),
    ]);
    if (a.aperta_da_email && c.env.RESEND_API_KEY) {
      const fatte = (await db.prepare('SELECT count(*) AS n FROM assistenza_modifiche WHERE assistenza_id = ?').bind(a.id).first<{ n: number }>())?.n ?? 0;
      await inviaEmail(c.env.RESEND_API_KEY, c.env.MITTENTE_EMAIL ?? 'Quadro <onboarding@resend.dev>', {
        a: a.aperta_da_email, oggetto: 'Quadro Clinico: l’assistenza ha finito',
        testo: `L’assistenza ha chiuso l’accesso che avevi aperto.${d.data.nota ? `\n\n${d.data.nota}` : ''}\n\nCorrezioni fatte: ${fatte}. Le trovi nella scheda, con «Annulla» accanto a ognuna.\n\n— Quadro Clinico, supporto\n`,
      }, c.env.RISPONDI_A_EMAIL).catch(() => {});
    }
    return c.json({ chiusa: ora });
  });
}

