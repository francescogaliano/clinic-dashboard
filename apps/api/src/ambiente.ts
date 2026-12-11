/*
 * Dev e staging si riconoscono a colpo d'occhio: sul telefono l'app installata si chiama «Quadro DEV»
 * o «Quadro STAGING» e ha un nastro nell'angolo dell'icona (scripts/icone-ambiente.py). Lo fa il Worker
 * al momento di servire i file, cosi' la build dell'app resta una sola per tutti gli ambienti.
 * In produzione non cambia niente: i file passano cosi' come sono.
 */
import type { Context } from 'hono';
import type { Contesto } from './env';

const ICONE = new Set(['/apple-touch-icon.png', '/favicon-32.png', '/favicon-48.png', '/icona-192.png', '/icona-512.png']);
const NOMI: Record<string, string> = { dev: 'Quadro DEV', staging: 'Quadro STAGING' };

/** Percorsi che il Worker deve vedere prima degli asset (vanno anche in wrangler.jsonc, run_worker_first). */
export const PERCORSI_AMBIENTE = ['/', '/index.html', '/manifest.webmanifest', ...ICONE];

/** La risposta per dev e staging, o null se il file va servito com'e'. */
export async function fileDiAmbiente(c: Context<Contesto>): Promise<Response | null> {
  const nome = NOMI[c.env.AMBIENTE];
  if (!nome || c.req.method !== 'GET') return null;
  const url = new URL(c.req.url);
  const percorso = url.pathname;
  if (ICONE.has(percorso)) {
    return c.env.ASSETS.fetch(new Request(new URL(`/ambiente/${c.env.AMBIENTE}${percorso}`, url), c.req.raw));
  }
  if (percorso === '/manifest.webmanifest') {
    const r = await c.env.ASSETS.fetch(c.req.raw);
    if (!r.ok) return r;
    const m = (await r.json()) as { name: string; short_name: string; icons: { src: string; purpose?: string }[] };
    m.name = m.short_name = nome;
    // il nastro sta nell'angolo: «maskable» lo farebbe ritagliare via su Android
    m.icons = m.icons.map((i) => ({ ...i, purpose: 'any' }));
    return new Response(JSON.stringify(m), { headers: { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'no-cache' } });
  }
  if (percorso === '/' || percorso === '/index.html') {
    const r = await c.env.ASSETS.fetch(c.req.raw);
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('text/html')) return r;
    const html = (await r.text()).replace(/<title>[^<]*<\/title>/, `<title>${nome}</title>`)
      .replace('</head>', `<meta name="apple-mobile-web-app-title" content="${nome}" />\n</head>`);
    const h = new Headers(r.headers); h.delete('content-length'); h.delete('etag');
    return new Response(html, { status: r.status, headers: h });
  }
  return null;
}
