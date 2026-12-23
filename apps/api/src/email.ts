/*
 * Invio email. Un solo fornitore oggi (Resend), dietro un'interfaccia minima:
 * cambiarlo vuol dire riscrivere questa funzione e basta.
 *
 * Regola: nelle email non c'è MAI un dato sanitario. Solo codici di accesso,
 * inviti, avvisi generici con il link all'app.
 */
export interface Messaggio {
  a: string;
  oggetto: string;
  testo: string;
}

/**
 * `rispondiA`: la casella vera a cui arrivano le risposte. Il mittente delle email
 * automatiche non è una casella: senza questo campo una risposta andrebbe persa.
 */
export async function inviaEmail(apiKey: string, mittente: string, m: Messaggio, rispondiA?: string): Promise<void> {
  if (m.a.endsWith('.invalid')) return;   // un ospite della demo o un account cancellato: non c'è nessuno a cui scrivere
  const corpo: Record<string, unknown> = { from: mittente, to: [m.a], subject: m.oggetto, text: m.testo };
  if (rispondiA) corpo.reply_to = rispondiA;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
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
      `Il tuo codice di accesso è ${codice}.\n\n` +
      `Vale ${minuti} minuti e si può usare una sola volta.\n` +
      `Se non l'hai chiesto tu, ignora questa email: senza il codice nessuno può entrare.\n`,
  };
}
