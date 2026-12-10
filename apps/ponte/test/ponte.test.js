import { test } from 'node:test';
import assert from 'node:assert/strict';
import ponte, { hostAmmessi } from '../pubblico/_worker.js';

/** Finto Worker dietro il ponte: ricorda le richieste che riceve. */
function finto() {
  const viste = [];
  return {
    viste,
    env: (host) => ({
      HOST_PUBBLICO: host,
      QUADRO: {
        fetch: async (r) => {
          viste.push(r);
          return new Response('dal worker', { status: 200, headers: { 'set-cookie': '__Host-quadro=x; Path=/; Secure' } });
        },
      },
    }),
  };
}

test('elenco host: spazi, maiuscole e voci vuote', () => {
  assert.deepEqual(hostAmmessi(' App.Quadroclinico.it , ,altro.it'), ['app.quadroclinico.it', 'altro.it']);
  assert.deepEqual(hostAmmessi(''), []);
  assert.deepEqual(hostAmmessi(undefined), []);
});

test('sul dominio ammesso la richiesta passa identica al Worker', async () => {
  const f = finto();
  const richiesta = new Request('https://app.quadroclinico.it/api/eventi?x=1', {
    method: 'POST',
    headers: { Origin: 'https://app.quadroclinico.it', Cookie: '__Host-quadro=abc', 'Content-Type': 'application/json' },
    body: JSON.stringify({ a: 1 }),
  });
  const risposta = await ponte.fetch(richiesta, f.env('app.quadroclinico.it'));
  assert.equal(risposta.status, 200);
  assert.equal(await risposta.text(), 'dal worker');
  // la risposta del Worker torna intatta, cookie compreso
  assert.match(risposta.headers.get('set-cookie'), /^__Host-quadro=/);
  assert.equal(f.viste.length, 1);
  const vista = f.viste[0];
  // stesso oggetto: indirizzo, metodo, intestazioni e corpo non vengono toccati
  assert.equal(vista, richiesta);
  assert.equal(new URL(vista.url).origin, 'https://app.quadroclinico.it');
  assert.equal(vista.headers.get('origin'), 'https://app.quadroclinico.it');
  assert.equal(vista.headers.get('cookie'), '__Host-quadro=abc');
  assert.deepEqual(await vista.json(), { a: 1 });
});

test("l'indirizzo pages.dev non e' una seconda porta: 404 e il Worker non viene chiamato", async () => {
  const f = finto();
  for (const host of ['quadro-ponte-prod.pages.dev', 'abc123.quadro-ponte-prod.pages.dev', 'quadroclinico.it']) {
    const risposta = await ponte.fetch(new Request(`https://${host}/api/salute`), f.env('app.quadroclinico.it'));
    assert.equal(risposta.status, 404, host);
    assert.equal(risposta.headers.get('x-robots-tag'), 'noindex');
  }
  assert.equal(f.viste.length, 0);
});

test('senza elenco (sviluppo) il ponte accetta qualsiasi host', async () => {
  const f = finto();
  const risposta = await ponte.fetch(new Request('https://quadro-ponte-dev.pages.dev/'), f.env(''));
  assert.equal(risposta.status, 200);
  assert.equal(f.viste.length, 1);
});
