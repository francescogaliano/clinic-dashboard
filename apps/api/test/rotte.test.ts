/*
 * Rete di sicurezza: OGNI rotta dell'API, tranne quelle dichiarate pubbliche,
 * deve rispondere 401 a chi non e' entrato. Una rotta nuova montata senza il
 * controllo d'accesso fa fallire questo test, e quindi la pipeline.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/index';
import { ORIGINE, nuovoBanco, type Banco } from './aiuti';

// POST /api/auth/invito: anteprima di un invito per chi ha il link (il token e' il segreto; solo nomi, mai dati clinici)
const PUBBLICHE = new Set(['GET /api/salute', 'POST /api/auth/codice', 'POST /api/auth/verifica', 'POST /api/auth/invito',
  // entrare con Face ID o impronta: si usano prima di essere entrati (sfida limitata per IP, poi firma verificata)
  'POST /api/auth/passkey/accesso/opzioni', 'POST /api/auth/passkey/accesso',
  // la persona assistita chiede di cancellare i suoi dati: non ha un account (codice alla sua email del consenso, risposta sempre uguale)
  'POST /api/assistito/cancella/codice', 'POST /api/assistito/cancella',
  // il rappresentante legale dice sì o no dal link della sua email, anche senza account (0059): token di 32 byte, solo nome della persona, mai dati
  'POST /api/decidi/vedi', 'POST /api/decidi',
  // chi aspetta la conferma da un altro dispositivo non è ancora entrato (0062): il gettone di 32 byte è il segreto
  'POST /api/ingressi/stato', 'POST /api/ingressi/aspetta',
  // idem, con il codice di riserva (0063): cinque tentativi per ingresso, contati prima del confronto
  'POST /api/ingressi/riserva/usa',
  // la demo prima di registrarsi (0064): non riceve niente, crea un ospite con persone inventate; limiti per indirizzo e in tutto
  'POST /api/auth/demo']);

let b: Banco;
beforeEach(() => { b = nuovoBanco(); });
afterEach(() => vi.unstubAllGlobals());

const rotte = [...new Set(
  app.routes
    .filter((r) => r.path.startsWith('/api/') && !r.path.endsWith('*') && r.method !== 'ALL')
    .map((r) => `${r.method} ${r.path}`),
)].filter((r) => !PUBBLICHE.has(r));

describe('ogni rotta protetta richiede accesso', () => {
  it('ci sono rotte da controllare', () => expect(rotte.length).toBeGreaterThan(30));

  it.each(rotte)('%s senza accesso: 401', async (r) => {
    const [metodo, percorso] = r.split(' ') as [string, string];
    const url = percorso.replace(/:[a-z]+/g, 'x_inesistente');
    const res = await app.request(url, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', Origin: ORIGINE },
      ...(metodo === 'GET' || metodo === 'DELETE' ? {} : { body: '{}' }),
    }, b.env);
    expect(res.status).toBe(401);
  });
});
