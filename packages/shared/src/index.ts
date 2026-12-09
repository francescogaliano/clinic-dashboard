/*
 * Contratti condivisi fra app e API.
 *
 * Ogni forma di dato che attraversa la rete e' definita UNA volta qui, con
 * Zod: l'API valida cio' che riceve, l'app valida cio' che legge, e i tipi
 * TypeScript derivano dagli stessi schemi. Una regola scritta qui vale ovunque.
 */
import { z } from 'zod';

export const AMBIENTI = ['dev', 'staging', 'prod'] as const;
export const Ambiente = z.enum(AMBIENTI);
export type Ambiente = z.infer<typeof Ambiente>;

/** Risposta di GET /api/salute: stato del servizio, senza alcun dato personale. */
export const Salute = z.object({
  ok: z.boolean(),
  ambiente: Ambiente,
  versione: z.string(),
  db: z.object({ ok: z.boolean(), migrazioni: z.number().int().nonnegative().nullable() }),
  file: z.object({ ok: z.boolean() }),
});
export type Salute = z.infer<typeof Salute>;

/** Ruoli di un membro dentro uno spazio (una famiglia). */
export const RUOLI = ['titolare', 'caregiver', 'lettore'] as const;
export const Ruolo = z.enum(RUOLI);
export type Ruolo = z.infer<typeof Ruolo>;

/** Tipi di consenso registrati. Ogni consenso e' legato alla versione del documento accettato. */
export const TIPI_CONSENSO = ['termini', 'privacy', 'dati_salute', 'ai_estrazione', 'rappresentanza'] as const;
export const TipoConsenso = z.enum(TIPI_CONSENSO);
export type TipoConsenso = z.infer<typeof TipoConsenso>;

/**
 * Base giuridica con cui una persona seguita entra nel sistema.
 * - se_stesso: l'utente traccia i propri dati
 * - consenso_interessato: la persona seguita ha dato il proprio consenso
 * - rappresentante_legale: tutore, amministratore di sostegno, genitore di un minore
 */
export const BASI_GIURIDICHE = ['se_stesso', 'consenso_interessato', 'rappresentante_legale'] as const;
export const BaseGiuridica = z.enum(BASI_GIURIDICHE);
export type BaseGiuridica = z.infer<typeof BaseGiuridica>;

/* ---------------------------------------------------------------- accesso */

/** Email normalizzata: spazi tolti e tutto minuscolo, cosi' non nascono doppioni. */
export const Email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ message: 'Indirizzo email non valido' }).max(254));

export const RichiestaCodice = z.object({ email: Email });
export type RichiestaCodice = z.infer<typeof RichiestaCodice>;

export const VerificaCodice = z.object({
  email: Email,
  codice: z.string().trim().regex(/^\d{6}$/, 'Il codice e\' di 6 cifre'),
});
export type VerificaCodice = z.infer<typeof VerificaCodice>;

/** L'utente collegato, come lo vede l'app. */
export const Io = z.object({
  id: z.string(),
  email: z.string(),
  nome: z.string(),
});
export type Io = z.infer<typeof Io>;

/** Forma unica degli errori dell'API. */
export const ErroreApi = z.object({ errore: z.string() });
export type ErroreApi = z.infer<typeof ErroreApi>;

/** Risposta di POST /api/auth/codice: sempre la stessa, che l'email sia nota o no. */
export const CodiceInviato = z.object({ inviato: z.literal(true) });
export type CodiceInviato = z.infer<typeof CodiceInviato>;

/* ---------------------------------------------------------------- consensi */

/**
 * Versione corrente di ogni documento da accettare. Quando un testo cambia, si
 * cambia la versione qui: chi aveva accettato la vecchia dovra' riaccettare.
 * ATTENZIONE: sono bozze. Prima di qualsiasi utente esterno servono i testi
 * definitivi scritti con un legale.
 */
export const VERSIONI_DOCUMENTI = {
  termini: 'bozza-2026-12',
  privacy: 'bozza-2026-12',
  dati_salute: 'bozza-2026-12',
  rappresentanza: 'bozza-2026-12',
  ai_estrazione: 'bozza-2026-12',
} as const satisfies Record<TipoConsenso, string>;

/** Senza questi due consensi validi non si crea nessuno spazio. */
export const CONSENSI_ACCOUNT = ['termini', 'privacy'] as const;

export const Consenso = z.object({
  id: z.string(),
  tipo: TipoConsenso,
  versione_documento: z.string(),
  spazio_id: z.string().nullable(),
  persona_id: z.string().nullable(),
  dato: z.string(),
  revocato: z.string().nullable(),
});
export type Consenso = z.infer<typeof Consenso>;

export const NuovoConsensoAccount = z.object({
  tipo: z.enum(CONSENSI_ACCOUNT),
  versione_documento: z.string().min(1).max(64),
});
export type NuovoConsensoAccount = z.infer<typeof NuovoConsensoAccount>;

/* ------------------------------------------------------------------- spazi */

const Nome = z.string().trim().min(1, 'Serve un nome').max(80);

export const NuovoSpazio = z.object({ nome: Nome });
export type NuovoSpazio = z.infer<typeof NuovoSpazio>;

export const Spazio = z.object({
  id: z.string(),
  nome: z.string(),
  ruolo: Ruolo,
  persone: z.number().int().nonnegative(),
});
export type Spazio = z.infer<typeof Spazio>;

/* ---------------------------------------------------------------- persone */

const DataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data nel formato AAAA-MM-GG');

/**
 * Una persona entra nel sistema SOLO con una base giuridica dichiarata, e la
 * dichiarazione diventa un consenso registrato nella stessa operazione.
 * - se_stesso / consenso_interessato: consenso «dati_salute»
 * - rappresentante_legale: consenso «rappresentanza», con gli estremi della
 *   nomina obbligatori (es. decreto del giudice tutelare)
 */
export const NuovaPersona = z
  .object({
    nome: Nome,
    cognome: z.string().trim().max(80).default(''),
    nato: DataIso.nullable().default(null),
    base_giuridica: BaseGiuridica,
    versione_documento: z.string().min(1).max(64),
    estremi: z.string().trim().max(500).default(''),
  })
  .refine((p) => p.base_giuridica !== 'rappresentante_legale' || p.estremi.length >= 5, {
    message: 'Per un rappresentante legale servono gli estremi della nomina',
    path: ['estremi'],
  });
export type NuovaPersona = z.input<typeof NuovaPersona>;

export const Persona = z.object({
  id: z.string(),
  spazio_id: z.string(),
  nome: z.string(),
  cognome: z.string(),
  nato: z.string().nullable(),
  base_giuridica: BaseGiuridica.nullable(),
});
export type Persona = z.infer<typeof Persona>;

/* ---------------------------------------------------------- membri, inviti */

export const Membro = z.object({
  utente_id: z.string(),
  email: z.string(),
  nome: z.string(),
  ruolo: Ruolo,
  aggiunto: z.string(),
});
export type Membro = z.infer<typeof Membro>;

export const NuovoInvito = z.object({
  email: Email,
  ruolo: z.enum(['caregiver', 'lettore']),
});
export type NuovoInvito = z.input<typeof NuovoInvito>;

/** Risposta alla creazione di un invito: il link si puo' anche condividere a mano. */
export const InvitoCreato = z.object({ id: z.string(), link: z.string(), scade: z.string() });
export type InvitoCreato = z.infer<typeof InvitoCreato>;

export const Invito = z.object({
  id: z.string(),
  email: z.string(),
  ruolo: z.enum(['caregiver', 'lettore']),
  creato: z.string(),
  scade: z.string(),
});
export type Invito = z.infer<typeof Invito>;

export const AccettaInvito = z.object({ token: z.string().min(20).max(200) });

/* ------------------------------------------------------------------- aree */

/**
 * Aree di partenza di ogni persona seguita (dalla vecchia app). Rispondono a
 * due domande diverse: «che parte del corpo» (gruppo corpo) e «a che scopo»
 * (gruppo trasversale: certificati, prevenzione). La stessa lista e' nella
 * migrazione 0004 per le persone gia' esistenti: se cambia qui, serve una
 * nuova migrazione.
 */
export const AREE_BASE = [
  { id: 'mente', nome: 'Mente, Memoria e Comportamento', colore: '#8b5cf6', gruppo: 'corpo' },
  { id: 'cardio', nome: 'Cuore, Vasi e Circolazione', colore: '#ef4444', gruppo: 'corpo' },
  { id: 'polmoni', nome: 'Apparato Respiratorio', colore: '#60a5fa', gruppo: 'corpo' },
  { id: 'gastro', nome: 'Stomaco, Intestino e Fegato', colore: '#84cc16', gruppo: 'corpo' },
  { id: 'ureno', nome: 'Reni, Vie Urinarie e Prostata', colore: '#f59e0b', gruppo: 'corpo' },
  { id: 'metab', nome: 'Metabolismo, Endocrinologia e Nutrizione', colore: '#f97316', gruppo: 'corpo' },
  { id: 'sangue', nome: 'Sangue, Immunità e Infezioni', colore: '#e11d48', gruppo: 'corpo' },
  { id: 'udito', nome: 'Udito ed Equilibrio', colore: '#06b6d4', gruppo: 'corpo' },
  { id: 'vista', nome: 'Vista e Occhi', colore: '#10b981', gruppo: 'corpo' },
  { id: 'ossa', nome: 'Apparato Motorio, Ossa e Autonomia', colore: '#d97706', gruppo: 'corpo' },
  { id: 'cute', nome: 'Pelle, Annessi e Oncologia', colore: '#ec4899', gruppo: 'corpo' },
  { id: 'certif', nome: 'Idoneità e Certificazioni', colore: '#0ea5e9', gruppo: 'trasversale' },
  { id: 'neuro', nome: 'Sistema Nervoso e Neurologia', colore: '#7c3aed', gruppo: 'corpo' },
  { id: 'generale', nome: 'Salute Generale e Prevenzione', colore: '#14b8a6', gruppo: 'trasversale' },
] as const;

export const Area = z.object({ id: z.string(), nome: z.string(), colore: z.string(), gruppo: z.enum(['corpo', 'trasversale']) });
export type Area = z.infer<typeof Area>;

/* ----------------------------------------------------------------- eventi */

export const TIPI_EVENTO = ['visita', 'esame', 'imaging', 'terapia', 'nota'] as const;
export const TipoEvento = z.enum(TIPI_EVENTO);

const Testo = (max: number) => z.string().trim().max(max);

/**
 * Un evento clinico: una visita, un esame, un'immagine, una terapia, una nota.
 * `testo` e' il referto o il racconto per intero: non si tronca mai.
 *
 * I campi stanno in una base SENZA valori predefiniti. I predefiniti valgono
 * solo in creazione: in una modifica parziale riempirebbero i campi non
 * inviati, cancellando per esempio il referto quando si cambia solo il titolo
 * (errore reale, intercettato da un test).
 */
const CampiEvento = z.object({
  data: DataIso,
  ora: z.string().regex(/^(\d{2}:\d{2})?$/, 'Ora nel formato HH:MM'),
  tipo: TipoEvento,
  tit: Testo(200),
  dove: Testo(200),
  chi: Testo(200),
  testo: Testo(200_000),
  disciplina: Testo(100),
  categoria: Testo(100),
  tipo_prestazione: Testo(100),
  aree: z.array(z.string().max(40)).max(14),
  origine_id: z.string().max(60).nullable(),
});

export const NuovoEvento = CampiEvento.extend({
  ora: CampiEvento.shape.ora.default(''),
  tit: CampiEvento.shape.tit.default(''),
  dove: CampiEvento.shape.dove.default(''),
  chi: CampiEvento.shape.chi.default(''),
  testo: CampiEvento.shape.testo.default(''),
  disciplina: CampiEvento.shape.disciplina.default(''),
  categoria: CampiEvento.shape.categoria.default(''),
  tipo_prestazione: CampiEvento.shape.tipo_prestazione.default(''),
  aree: CampiEvento.shape.aree.default([]),
  origine_id: CampiEvento.shape.origine_id.default(null),
});
export type NuovoEvento = z.input<typeof NuovoEvento>;

/** Modifica parziale: si mandano solo i campi da cambiare, gli altri restano com'erano. */
export const ModificaEvento = CampiEvento.partial().refine((m) => Object.keys(m).length > 0, 'Nessun campo da modificare');
export type ModificaEvento = z.input<typeof ModificaEvento>;

/* --------------------------------------------------------------- allegati */

/** Tipi di file accettati: si riconoscono dai primi byte, non dal nome. */
export const MIME_ALLEGATI = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'] as const;
export const MAX_BYTE_ALLEGATO = 25 * 1024 * 1024;

export const Allegato = z.object({
  id: z.string(),
  etichetta: z.string(),
  nome_file: z.string(),
  mime: z.string(),
  byte: z.number().int().nullable(),
  sha256: z.string().nullable(),
  caricato: z.string().nullable(),
  /** false per gli allegati importati con solo il vecchio link Drive, senza file */
  disponibile: z.boolean(),
});
export type Allegato = z.infer<typeof Allegato>;

export const Evento = z.object({
  id: z.string(),
  persona_id: z.string(),
  data: z.string(),
  ora: z.string(),
  tipo: TipoEvento,
  tit: z.string(),
  dove: z.string(),
  chi: z.string(),
  testo: z.string(),
  disciplina: z.string(),
  categoria: z.string(),
  tipo_prestazione: z.string(),
  origine_id: z.string().nullable(),
  aree: z.array(z.string()),
  collegati: z.array(z.string()),
  allegati: z.array(Allegato),
});
export type Evento = z.infer<typeof Evento>;
