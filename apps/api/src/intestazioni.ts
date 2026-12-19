/*
 * Intestazioni di sicurezza delle pagine dell'app (QD-T02 §9, lacuna S1, 19/12/2026). L'API ha le sue (index.ts).
 * CSP: solo file nostri; gli stili in linea servono a React (style={…}); 'wasm-unsafe-eval' alla lettura nel telefono
 * (OCR, modelli); Hugging Face solo per scaricare i modelli del confronto dei nomi (amministratore). Nessun altro sito.
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' https://huggingface.co https://*.huggingface.co https://*.hf.co",
  "worker-src 'self' blob:",
  "media-src 'self' blob:",
  "object-src 'none'",
  "frame-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

export const INTESTAZIONI_PAGINA: Record<string, string> = {
  'Content-Security-Policy': CSP,
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'geolocation=(), microphone=(), payment=(), usb=(), camera=(self)',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

/** Le stesse risposte degli asset, con le intestazioni di sicurezza (le risposte di fetch non si possono modificare). */
export function conIntestazioni(r: Response): Response {
  const h = new Headers(r.headers);
  for (const [k, v] of Object.entries(INTESTAZIONI_PAGINA)) h.set(k, v);
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}
