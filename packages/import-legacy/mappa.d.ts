/* Tipi per mappa.js (il codice resta JavaScript: lo usano anche gli script di prova in Node). */
export type Riga = Record<string, string | number | null>;
export type Righe = Record<string, Riga[]>;
export interface Contesto {
  spazioId: string;
  ora?: string;
  creato?: string;
  baseGiuridica?: string | null;
  consensoId?: string | null;
}
export function inRighe(db: unknown, personaId: string, ctx: Contesto): Righe;
export function daRighe(righe: Righe): Record<string, unknown>;
export function idAnalita(personaId: string, nome: string): string;
export function chiaveAllegato(personaId: string, allegatoId: string, nomeFile: string): string;
export const CAMPI_NOTI: Record<string, string[]>;
