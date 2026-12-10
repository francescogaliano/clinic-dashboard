/*
 * Ponte: la porta d'ingresso sul dominio pubblico.
 *
 * Il dominio resta su un registrar esterno (DNS non su Cloudflare), quindi un
 * Worker non puo' avere un dominio suo. Pages invece accetta un sottodominio
 * con un semplice CNAME: questo progetto riceve le richieste e le passa,
 * identiche, al Worker dell'ambiente tramite un collegamento interno
 * (service binding `QUADRO`). Nessuna logica, nessun dato, nessun segreto.
 *
 * Il Worker vede l'indirizzo originale della richiesta: per il browser
 * l'origine resta una sola, quindi cookie di sessione e controllo
 * anti-CSRF funzionano come prima.
 */

/** Host ammessi, da `HOST_PUBBLICO` (elenco separato da virgole). Vuoto = tutti. */
export function hostAmmessi(valore) {
  return String(valore ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

export default {
  async fetch(request, env) {
    const ammessi = hostAmmessi(env.HOST_PUBBLICO);
    if (ammessi.length > 0) {
      const host = new URL(request.url).hostname.toLowerCase();
      // l'indirizzo *.pages.dev e le anteprime non devono diventare una seconda porta
      if (!ammessi.includes(host)) {
        return new Response('Non trovato', {
          status: 404,
          headers: { 'content-type': 'text/plain; charset=utf-8', 'x-robots-tag': 'noindex' },
        });
      }
    }
    return env.QUADRO.fetch(request);
  },
};
