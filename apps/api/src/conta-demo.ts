/*
 * Quante demo si aprono (0066). La demo vive nel browser (demo-locale.ts): al server arriva solo un passo e l'etichetta del link
 * (?da=instagram), e qui diventa un +1 sul totale del giorno. Nessun utente, nessun indirizzo, nessun orario.
 * È pubblica, quindi i numeri si possono gonfiare: per questo le etichette diverse e i totali del giorno hanno un tetto.
 */
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { ContaDemo } from '@quadro/shared';
import type { Contesto } from './env';
import { leggiJson, oggiRoma } from './comuni';

export const MAX_ETICHETTE = 40;
export const MAX_AL_GIORNO = 20_000;

export const contaDemo = new Hono<Contesto>();
contaDemo.post('/conta-demo', bodyLimit({ maxSize: 512, onError: (c) => c.json({ errore: 'Richiesta troppo grande' }, 413) }), async (c) => {
  const d = ContaDemo.safeParse(await leggiJson(c.req.raw));
  if (!d.success) return c.json({ errore: 'Non valido' }, 400);
  /* oltre 40 etichette in un giorno, quelle nuove finiscono in «altro» */
  await c.env.DB.prepare(`INSERT INTO demo_conteggi (giorno, da, passo)
    SELECT ?1, CASE WHEN EXISTS (SELECT 1 FROM demo_conteggi WHERE giorno = ?1 AND da = ?2) OR (SELECT COUNT(DISTINCT da) FROM demo_conteggi WHERE giorno = ?1) < ${MAX_ETICHETTE} THEN ?2 ELSE 'altro' END, ?3
    WHERE true ON CONFLICT (giorno, da, passo) DO UPDATE SET n = n + 1 WHERE n < ${MAX_AL_GIORNO}`).bind(oggiRoma(), d.data.da, d.data.passo).run();
  return c.body(null, 204);
});

export interface Passi { aperta: number; registrati: number; account: number }
const SOMME = "SUM(CASE WHEN passo = 'aperta' THEN n ELSE 0 END) AS aperta, SUM(CASE WHEN passo = 'registrati' THEN n ELSE 0 END) AS registrati, SUM(CASE WHEN passo = 'account' THEN n ELSE 0 END) AS account";
/** Per il pannello: gli ultimi 7 e 30 giorni, giorno per giorno, e da quale link. */
export async function conteggiDemo(db: D1Database) {
  const dal = (g: number) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() - (g - 1) * 86_400_000));
  const tot = async (g: number): Promise<Passi> => { const r = await db.prepare(`SELECT ${SOMME} FROM demo_conteggi WHERE giorno >= ?`).bind(dal(g)).first<Passi>(); return { aperta: r?.aperta ?? 0, registrati: r?.registrati ?? 0, account: r?.account ?? 0 }; };
  const [sette, trenta, giorni, da] = await Promise.all([tot(7), tot(30),
    db.prepare(`SELECT giorno, ${SOMME} FROM demo_conteggi WHERE giorno >= ? GROUP BY giorno ORDER BY giorno DESC`).bind(dal(14)).all<Passi & { giorno: string }>(),
    db.prepare(`SELECT da, ${SOMME} FROM demo_conteggi WHERE giorno >= ? GROUP BY da ORDER BY aperta DESC, da LIMIT 40`).bind(dal(30)).all<Passi & { da: string }>()]);
  return { sette, trenta, giorni: giorni.results, da: da.results };
}
