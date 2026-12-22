/*
 * Mandare una cosa nuova senza rischiare di scriverla due volte (0045).
 * Se la rete cade non si sa se il server ha salvato. Lo stesso contenuto verso lo stesso indirizzo riparte allora con la
 * STESSA chiave: il server, se l'aveva già, risponde con l'id di allora. Prima si riprova da soli, poi si avvisa.
 */
const ATTESE = [800, 2500];
const VALE = 10 * 60_000;
/** quelle che rispondono con un id, o di cui non serve la risposta. Il racconto di una visita ha già una chiave sua (0042). */
const PROTETTE = /^\/api\/(persone\/[^/]+\/(eventi|agenda|farmaci|condizioni|medici|presidi|analiti|misure|pannelli|documenti|collegamenti|domande)|(eventi|agenda|farmaci|condizioni|allegati|passaggi|analiti)\/[^/]+\/[a-z-]+)$/;
/** il nostro server non ha risposto: potrebbe aver salvato */
const PERSA = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527]);
export const protetta = (percorso: string, metodo?: string) => metodo === 'POST' && PROTETTE.test(percorso);

export type Posta = (percorso: string, init: RequestInit) => Promise<Response>;
export function creaInvii(manda: Posta, aspetta: (ms: number) => Promise<unknown> = (ms) => new Promise((r) => setTimeout(r, ms)), ora: () => number = Date.now, nuovaChiave: () => string = () => crypto.randomUUID()) {
  /** invii di cui non si sa com'è finita: contenuto → chiave */
  const sospesi = new Map<string, { chiave: string; quando: number }>();
  return async function invia(percorso: string, init: RequestInit, contenuto: string): Promise<Response> {
    const segno = `${percorso}\n${contenuto}`, inizio = ora();
    const s = sospesi.get(segno), chiave = s && inizio - s.quando < VALE ? s.chiave : nuovaChiave();
    const richiesta = { ...init, headers: { ...((init.headers ?? {}) as Record<string, string>), 'X-Invio': chiave } };
    for (let i = 0; ; i++) {
      let r: Response | null = null, errore: unknown;
      try { r = await manda(percorso, richiesta); } catch (e) { errore = e; }
      const incerta = !r || PERSA.has(r.status) || (r.status === 409 && r.headers.get('X-Invio') === 'in-corso');
      if (!incerta) {
        sospesi.delete(segno);
        /* qualcosa è cambiato dopo: un invio rimasto in sospeso da prima non si confonde con uno uguale, voluto, di adesso */
        if (r!.ok) for (const [k, x] of sospesi) if (x.quando < inizio) sospesi.delete(k);
        return r!;
      }
      sospesi.set(segno, { chiave, quando: ora() });
      if (i >= ATTESE.length) { if (r) return r; throw errore; }
      await aspetta(ATTESE[i]!);
    }
  };
}
export const invia = creaInvii((p, i) => fetch(p, i));

/** Un file: nome e descrizione nell'intestazione, mai nell'indirizzo (19 · blocco 2.3). */
export async function inviaFile(percorso: string, descrizione: Record<string, unknown>, file: File): Promise<{ id: string }> {
  const descr = encodeURIComponent(JSON.stringify(descrizione));
  const richiesta = { method: 'POST', credentials: 'same-origin' as const, headers: { 'Content-Type': 'application/octet-stream', 'X-Descrizione': descr }, body: file };
  const r = await invia(percorso, richiesta, `${descr}\n${file.name}\n${file.size}\n${file.lastModified}`);
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { errore?: string } | null)?.errore ?? 'Il file non è partito: riprova.');
  return (await r.json()) as { id: string };
}

/** I file che si possono caricare, uguali ovunque: PDF, foto, Word. */
export const FILE_OK = 'application/pdf,image/jpeg,image/png,image/webp,image/heic,.doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
