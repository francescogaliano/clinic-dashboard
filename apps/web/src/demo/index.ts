/*
 * La demo prima di registrarsi (23/12/2026). Finché è accesa, ogni richiesta a /api riceve risposta QUI, nel browser:
 * al nostro server non arriva niente di ciò che si legge o si scrive nella demo. Uscendo, le richieste tornano normali.
 */
import type { Io } from '@quadro/shared';
import type { Motore } from './motore';
import { cancella, leggi, leggiSegno } from './deposito';
import { contaAccount, contaRegistrati } from './conta';

const vera = window.fetch.bind(window);
let motore: Promise<Motore> | null = null, accesa = false, salvo: ReturnType<typeof setTimeout> | undefined;

const risposta = (r: Request) => motore!.then(async (m) => {
  const x = await m.rispondi(r);
  if (r.method !== 'GET' && x.ok) { clearTimeout(salvo); salvo = setTimeout(() => void m.salva(), 250); }
  return x;
});
window.fetch = (cosa, init) => {
  if (accesa) {
    const r = new Request(cosa instanceof Request ? cosa : new URL(String(cosa), location.href), init), u = new URL(r.url);
    /* un errore tecnico dell'app, nella demo, non si segnala: non parte niente */
    if (u.origin === location.origin && u.pathname.startsWith('/api/')) return u.pathname === '/api/errori' ? Promise.resolve(new Response(null, { status: 204 })) : risposta(r);
  }
  return vera(cosa, init);
};

/** Apre la demo, nuova o quella di prima. */
export async function apriDemo(): Promise<Io> {
  motore ??= import('./motore').then((m) => m.avvia());
  try {
    await motore; accesa = true;
    const r = await fetch('/api/auth/io');
    if (!r.ok) throw new Error('La demo non si è aperta: riprova');
    return { ...(await r.json() as Io), ospite: true };
  } catch (x) { accesa = false; motore = null; await cancella(); throw x; }
}
/** Le richieste tornano al server: la demo resta lì, per chi torna indietro da «Registrati». */
export const sospendiDemo = () => { accesa = false; };
export const cePrima = async () => (await leggi()) !== null;
/** ha toccato «Registrati», e non aveva già un account aperto */
export const vuoleRegistrarsi = () => { void contaRegistrati(); };
let venivaDa: string | null = null;
/** l'account è nuovo ed è completo: se veniva dalla demo, si conta */
export const accountNuovo = () => { if (venivaDa) contaAccount(venivaDa); venivaDa = null; };
/** Entrando con un account: si comincia puliti. */
export async function buttaDemo(): Promise<void> {
  if ((await leggi()) !== null) venivaDa = (await leggiSegno())?.da ?? null;
  accesa = false; motore = null; clearTimeout(salvo); await cancella();
}
