/* La lettura con AI (doc 26): la forma che restituisce il server (apps/api/src/strutturaai.ts). */
export type Riga = { stampa: string; valore?: number | null; testo?: string; um?: string; min?: number | null; max?: number | null };
export type Letto = {
  documento: { tipo?: string; data?: string; struttura?: string; disciplina?: string; medico_firma?: string; altri_medici?: { nome: string; ruolo?: string }[] };
  visita?: { motivo?: string; storia?: string; esame_obiettivo?: string; conclusione?: string; indicazioni?: string[] };
  diagnosi: { nome: string; certezza?: string; gia_nota?: boolean }[];
  medicine: { nome: string; principio?: string; dose?: string; forma?: string; schema?: string; momenti?: string[]; al_bisogno?: boolean; durata?: string; azione?: string; prima?: string }[];
  da_fare: { tipo: string; cosa: string; parametri?: string[]; disciplina?: string; quando_testo?: string; entro?: string | null; preparazione?: string; note?: string; frase?: string }[];
  valori: Riga[];
  ricetta?: { nre?: string; priorita?: string; esenzione?: string; quesito?: string; prestazioni?: { codice?: string; descrizione?: string }[] };
};
export type Avviso = { campo: string; messaggio: string; tolto: boolean };
