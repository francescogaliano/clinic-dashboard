/*
 * Registro degli accessi: chi ha fatto cosa, letture comprese.
 * Mai contenuti clinici e mai indirizzi email nel dettaglio: solo riferimenti.
 */
import { nuovoId } from './cripto';

export type Azione =
  | 'lettura' | 'creazione' | 'modifica' | 'eliminazione' | 'esportazione'
  | 'accesso' | 'uscita' | 'invito' | 'consenso';

export interface VoceRegistro {
  utenteId?: string | null;
  spazioId?: string | null;
  personaId?: string | null;
  azione: Azione;
  risorsa?: string;
  esito?: 'ok' | 'negato' | 'errore';
  dettaglio?: Record<string, string | number | boolean>;
}

export function voceRegistro(db: D1Database, v: VoceRegistro): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO registro_accessi (id, quando, utente_id, spazio_id, persona_id, azione, risorsa, esito, dettaglio)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      nuovoId('reg'),
      new Date().toISOString(),
      v.utenteId ?? null,
      v.spazioId ?? null,
      v.personaId ?? null,
      v.azione,
      v.risorsa ?? '',
      v.esito ?? 'ok',
      v.dettaglio ? JSON.stringify(v.dettaglio) : '',
    );
}

export async function registra(db: D1Database, v: VoceRegistro): Promise<void> {
  await voceRegistro(db, v).run();
}
