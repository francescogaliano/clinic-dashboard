/*
 * Invio email. Un solo fornitore oggi (Resend), dietro un'interfaccia minima:
 * cambiarlo vuol dire riscrivere questa funzione e basta.
 *
 * Regola: nelle email non c'e' MAI un dato sanitario. Solo codici di accesso,
 * inviti, avvisi generici con il link all'app.
 */
export interface Messaggio {
  a: string;
  oggetto: string;
  testo: string;
}

export async function inviaEmail(apiKey: string, mittente: string, m: Messaggio): Promise<void> {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: mittente, to: [m.a], subject: m.oggetto, text: m.testo }),
  });
  if (!r.ok) {
    // il corpo della risposta non si propaga: potrebbe contenere l'indirizzo
    throw new Error(`Invio email non riuscito (HTTP ${r.status})`);
  }
}

export function emailCodice(codice: string, minuti: number): Omit<Messaggio, 'a'> {
  return {
    oggetto: `Il tuo codice di accesso: ${codice}`,
    testo:
      `Il tuo codice di accesso e' ${codice}.\n\n` +
      `Vale ${minuti} minuti e si puo' usare una sola volta.\n` +
      `Se non l'hai chiesto tu, ignora questa email: senza il codice nessuno puo' entrare.\n`,
  };
}
