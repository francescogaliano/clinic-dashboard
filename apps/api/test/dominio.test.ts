/*
 * Il Worker dietro il ponte (apps/ponte): le richieste arrivano con l'indirizzo
 * del dominio pubblico. Qui si verifica che le difese ragionino su QUELLA origine.
 */
import { describe, expect, it } from 'vitest';
import { app } from '../src/index';
import { nuovoBanco } from './aiuti';

const DOMINIO = 'https://app.quadroclinico.it';

function chiediCodice(env: ReturnType<typeof nuovoBanco>['env'], origine: string | null) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (origine !== null) headers.Origin = origine;
  return app.request(`${DOMINIO}/api/auth/codice`, { method: 'POST', headers, body: JSON.stringify({ email: 'a@esempio.it' }) }, env);
}

describe('dal dominio pubblico (attraverso il ponte)', () => {
  it("una POST con l'origine del dominio passa il controllo anti-CSRF", async () => {
    const banco = nuovoBanco();
    const r = await chiediCodice(banco.env, DOMINIO);
    expect(r.status).not.toBe(403);
    expect(r.status).toBeLessThan(400);
  });

  it("l'indirizzo tecnico del Worker o un altro sito non valgono come origine: 403", async () => {
    const banco = nuovoBanco();
    for (const origine of ['https://quadro-prod.quadro-hq.workers.dev', 'https://quadroclinico.it', 'https://sito-cattivo.example', null]) {
      expect((await chiediCodice(banco.env, origine)).status, String(origine)).toBe(403);
    }
    expect(banco.posta.length).toBe(0);
  });
});
