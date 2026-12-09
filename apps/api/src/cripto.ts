/*
 * Primitive crittografiche, tutte su Web Crypto (disponibile nei Worker e in Node).
 * Nessuna libreria esterna: meno dipendenze da aggiornare, meno superficie.
 */

const testo = new TextEncoder();

function inHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function inBase64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** n byte casuali in base64url: per token di sessione (32 byte = 256 bit). */
export function casuale(n = 32): string {
  return inBase64Url(crypto.getRandomValues(new Uint8Array(n)));
}

/** Id leggibile con prefisso di tipo, es. u_3fJk... per gli utenti. */
export function nuovoId(prefisso: string): string {
  return prefisso + '_' + casuale(12);
}

export async function sha256(s: string): Promise<string> {
  return inHex(await crypto.subtle.digest('SHA-256', testo.encode(s)));
}

/**
 * Impronta con chiave (HMAC-SHA256). Per codici brevi come quelli di 6 cifre
 * una SHA-256 semplice non basta: con un dump del database si proverebbero
 * tutte le combinazioni in un attimo. Senza la chiave, che vive solo come
 * segreto del Worker, il dump non serve a niente.
 */
export async function impronta(chiave: string, s: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', testo.encode(chiave), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return inHex(await crypto.subtle.sign('HMAC', k, testo.encode(s)));
}

/** Codice di 6 cifre uniformemente distribuito (senza il bias del semplice modulo). */
export function codiceSeiCifre(): string {
  const limite = Math.floor(0x100000000 / 1_000_000) * 1_000_000;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    const n = buf[0]!;
    if (n < limite) return String(n % 1_000_000).padStart(6, '0');
  }
}

/** Confronto a tempo costante fra due stringhe della stessa lunghezza. */
export function uguali(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
