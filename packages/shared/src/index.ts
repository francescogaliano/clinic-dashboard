/*
 * Contratti condivisi fra app e API.
 *
 * Ogni forma di dato che attraversa la rete e' definita UNA volta qui, con
 * Zod: l'API valida cio' che riceve, l'app valida cio' che legge, e i tipi
 * TypeScript derivano dagli stessi schemi. Una regola scritta qui vale ovunque.
 */
import { z } from 'zod';
import { VOCI } from './catalogo';
import { GRANDEZZE, type Grandezza } from './unita';
import { leggiCodiceFiscale } from './codiceFiscale';
import { LEGAMI, RELAZIONI } from './relazioni';

export * from './unita';
export * from './catalogo';
export * from './risolvi';
export * from './codiceFiscale';
export * from './relazioni';
export * from './informativa';
export * from './terapie';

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
  /** ha dichiarato di avere almeno 18 anni (solo in GET /auth/io) */
  maggiorenne: z.boolean().optional(),
});
export type Io = z.infer<typeof Io>;
/** Il proprio nome, chiesto al primo accesso: chi ti aiuta vede chi ha aggiunto cosa. */
export const ModificaIo = z.object({ nome: z.string().trim().min(1, 'Scrivi il tuo nome').max(80) });
/**
 * Anteprima di un invito per chi ha il link, prima di entrare: solo nomi e ruolo,
 * mai dati clinici; l'email destinataria e' mascherata.
 */
export const AnteprimaInvito = z.object({ da: z.string(), persona: z.string(),
  /** cosa potrà fare; vuoto se cambia da scheda a scheda, o se non si apre nessuna scheda */
  ruolo: z.enum(['', 'titolare', 'caregiver', 'lettore', 'emergenze']),
  /** la scheda è di chi riceve l'invito */
  tua: z.boolean(), email: z.string() });
export type AnteprimaInvito = z.infer<typeof AnteprimaInvito>;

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
/**
 * Versioni in vigore dei testi da accettare. `termini` e `privacy` sono le stesse pubblicate su
 * www.quadroclinico.it/termini e /privacy (15/12/2026): un testo legale cambia in tre posti insieme (documento
 * pubblicabile, sito, qui). `dati_salute` e `rappresentanza` sono le dichiarazioni di chi aggiunge una persona
 * (`apps/web/src/documenti.ts`); il permesso vero della persona ha la sua versione in `informativa.ts`.
 * `ai_estrazione`: il consenso separato della persona per la trascrizione con AI (privacy beta-2026-12b, sezione
 * «La trascrizione con l'intelligenza artificiale»); oggi solo in prova per il titolare (regola 6).
 */
export const VERSIONI_DOCUMENTI = {
  termini: 'beta-2026-12',
  privacy: 'beta-2026-12b',
  dati_salute: 'beta-2026-12',
  rappresentanza: 'beta-2026-12',
  ai_estrazione: 'beta-2026-12',
} as const satisfies Record<TipoConsenso, string>;

/**
 * Termini §8: una modifica si annuncia nell'app almeno 15 giorni prima che valga. Una versione nuova si scrive qui
 * (non in VERSIONI_DOCUMENTI) con il giorno dell'annuncio, il giorno in cui vale e cosa cambia (frasi brevi, una per riga, senza punti e virgola); l'app
 * mostra l'avviso fino a quel giorno, poi la versione passa in vigore da sola e va riaccettata.
 * Una prova controlla che fra `annunciata` e `dal` ci siano almeno 15 giorni.
 * Esempio: termini: { versione: 'v2-2027-02', annunciata: '2027-01-10', dal: '2027-01-25', cosa: ['Prezzi e rinnovo.'] }
 */
export type VersioneFutura = { versione: string; annunciata: string; dal: string; cosa: string[] };
export const PROSSIME_VERSIONI: Partial<Record<'termini' | 'privacy', VersioneFutura>> = {
  termini: { versione: 'beta-2027-01c', annunciata: '2026-12-22', dal: '2027-01-08', cosa: [
    'Se ti serve una mano, puoi aprire all’assistenza una parte della scheda, per il tempo che decidi tu.',
    'Per la scheda di un minore i genitori devono essere d’accordo.',
    'È scritto come segnalare un contenuto che non va.',
    'Chi gestisce una scheda si chiama «delegato», non più «responsabile».',
  ] },
  privacy: { versione: 'beta-2027-01c', annunciata: '2026-12-22', dal: '2027-01-08', cosa: [
    'Ogni scheda ha la sua lista di chi la vede. Essere in famiglia non basta più.',
    'È spiegato come rientri se cambi o perdi il telefono.',
  ] },
};
export const GIORNI_PREAVVISO = 15;

/** La versione che vale in un giorno (AAAA-MM-GG, fuso di Roma): quella futura appena arriva il suo giorno. */
export function versioneInVigore(tipo: TipoConsenso, oggi: string): string {
  const f = (PROSSIME_VERSIONI as Partial<Record<TipoConsenso, VersioneFutura>>)[tipo];
  return f && oggi >= f.dal ? f.versione : VERSIONI_DOCUMENTI[tipo];
}
/** Oggi a Roma, AAAA-MM-GG: lo stesso giorno per l'API e per l'app. */
export function oggiRoma(ora = Date.now()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(ora));
}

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
    /** per riconoscere la persona ed evitare doppioni; obbligatorio salvo `senza_cf` (vedi POST /persone) */
    codice_fiscale: z.string().trim().max(20).default(''),
    /** la persona non ha un codice fiscale italiano: servono allora cognome e data di nascita */
    senza_cf: z.boolean().default(false),
    /** chi e' la persona per chi la aggiunge («padre», «io»); vuoto = non detto */
    relazione: z.string().default('').refine((r) => r === '' || RELAZIONI.includes(r), 'Parentela non valida'),
    /** 0049: in quale famiglia (etichetta) sta la scheda; nasce comunque visibile solo a chi la crea */
    famiglia_id: z.string().max(64).optional(),
    famiglia: z.string().trim().max(80).default(''),
    /** 0058: chi la crea come rappresentante legale, di che tipo è (un genitore lo si capisce anche dagli estremi) */
    rappresentante: z.enum(['genitore', 'tutore', 'amministratore_sostegno']).optional(),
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
  /** 0035: «bozza» finché manca il consenso della persona assistita: solo anagrafica */
  stato: z.enum(['bozza', 'attiva']).default('attiva'),
  /** una scheda di prima del consenso con prova: attiva, ma il consenso va completato */
  consenso_da_completare: z.boolean().default(false),
});
export type Persona = z.infer<typeof Persona>;

/** Una persona che segui, con il tuo ruolo e chi altro aiuta con lei (gli altri membri del suo gruppo). */
export const Aiutante = z.object({ utente_id: z.string(), nome: z.string(), email: z.string(), ruolo: Ruolo });
export const PersonaSeguita = Persona.extend({
  ruolo: Ruolo, aiutanti: z.array(Aiutante),
  sesso: z.enum(['', 'M', 'F']).default(''),
  /** chi e' per te («padre»); vuoto se non l'hai indicato */
  relazione: z.string().default(''),
  /** 0050: le famiglie in cui compare, fra quelle di cui fai parte (anche nessuna) */
  famiglie: z.array(z.object({ id: z.string(), nome: z.string() })).default([]),
  /** 0049: è la tua scheda, riconosciuta: decidi tu su tutti */
  mia: z.boolean().default(false),
  /** 0049: di questa scheda vedi solo le emergenze */
  emergenze: z.boolean().default(false),
  /** 0047: persona inventata, della famiglia di prova */
  prova: z.boolean().default(false),
  /** decideva un genitore e ha compiuto 18 anni: il giorno (serve il suo permesso); null altrimenti */
  maggiorenne_dal: z.string().nullable().default(null),
  /** scheda sospesa dall'amministratore (si vede solo il nome e l'avviso); assente se non lo è */
  sospesa: z.object({ dal: z.string(), motivo: z.enum(['consenso_negato', 'conflitto', 'rappresentante']) }).optional(),
});
export type PersonaSeguita = z.infer<typeof PersonaSeguita>;

/** 0049: cosa può fare una persona su UNA scheda. «titolare» qui è il delegato; di chi è la scheda lo dice `di_utente`. */
export const LIVELLI = ['titolare', 'caregiver', 'lettore', 'emergenze'] as const;
export const Livello = z.enum(LIVELLI);
export type Livello = z.infer<typeof Livello>;

/* ---------------------------------------------------------- membri, inviti */



/** Risposta alla creazione di un invito: il link si puo' anche condividere a mano. */
export const InvitoCreato = z.object({ id: z.string(), link: z.string(), scade: z.string() });
export type InvitoCreato = z.infer<typeof InvitoCreato>;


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
/** Come si e' svolto un evento. Una visita per email e' «ho sentito il medico». Stesso elenco del database (0012). */
export const MODALITA = ['', 'presenza', 'email', 'telefono', 'messaggio', 'video'] as const;
export const NOMI_MODALITA: Record<(typeof MODALITA)[number], string> = { '': '', presenza: 'di persona', email: 'per email', telefono: 'al telefono', messaggio: 'con un messaggio', video: 'in video' };
export const ICONE_MODALITA: Record<(typeof MODALITA)[number], string> = { '': '', presenza: '', email: '✉️', telefono: '📞', messaggio: '💬', video: '🎥' };
/** Origini in piu' oltre a origine_id: i passi che confluiscono in questo. */
const AncheDa = z.array(z.string().max(60)).max(30);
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
export const SCOPI = ['', 'segue', 'nuovo', 'capire', 'non_so'] as const;
export const RISPOSTE = ['', 'trovato', 'segue', 'niente'] as const;
export const DA_SCRIVERE = ['', 'cure', 'diagnosi', 'cure diagnosi'] as const;
/** 0042: che genere di passo è, quando non è una visita in ambulatorio o un esame. Stesso elenco del database. */
export const GENERI = ['', 'pronto_soccorso', 'ricovero', 'intervento', 'fisioterapia', 'vaccino', 'certificato', 'altro'] as const;
export const MOMENTI_GIORNO = ['', 'mattina', 'pomeriggio', 'sera'] as const;
/**
 * 0042: le domande del percorso guidato lasciate per dopo. Le decide chi scrive («Non lo so», «Basta così: salvo quello che
 * c'è»): l'app non le deduce mai. Nel database una riga di chiavi separate da spazi.
 */
export const DA_COMPLETARE = ['cosa', 'quando', 'chi', 'dove', 'percorso', 'detto', 'domande', 'referto', 'deciso', 'ricetta', 'serve', 'come', 'dose'] as const;
export const DaCompletare = z.array(z.enum(DA_COMPLETARE)).max(DA_COMPLETARE.length).refine((x) => new Set(x).size === x.length, 'Voci ripetute');
/** Dalla riga del database all'elenco; una chiave che non si conosce più si ignora. */
export const leggiDaCompletare = (x: string) => x.split(' ').filter((k): k is (typeof DA_COMPLETARE)[number] => (DA_COMPLETARE as readonly string[]).includes(k));
/** 0056: quanto è durato un sintomo; «in_corso» si chiude con «È finito» nel decorso */
export const DURATE_SINTOMO = ['', 'meno_ora', 'ore', 'giorno', 'giorni', 'in_corso'] as const;
export const NOMI_DURATA: Record<(typeof DURATE_SINTOMO)[number], string> = { '': '', meno_ora: 'Meno di un’ora', ore: 'Qualche ora', giorno: 'Tutto il giorno', giorni: 'Più giorni', in_corso: 'È ancora in corso' };
export const ANDAMENTI = ['inizio', 'meglio', 'uguale', 'peggio', 'finito'] as const;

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
  /** il medico in rubrica, se c'e'; `chi` resta il nome come scritto */
  medico_id: z.string().max(60).nullable(),
  modalita: z.enum(MODALITA),
  anche_da: AncheDa,
  /* 0028: «A cosa serve questo esame?» — motivo, disturbo e risposta solo per «capire» (lo controlla anche il database) */
  scopo: z.enum(SCOPI),
  scopo_motivo: Testo(500),
  scopo_disturbo: z.string().max(60).nullable(),
  risposta: z.enum(RISPOSTE),
  /** 0030: cure e/o diagnosi decise in visita e non ancora scritte («cure diagnosi» = tutte e due) */
  da_scrivere: z.enum(DA_SCRIVERE),
  /* 0042: il percorso guidato della visita */
  data_precisa: z.enum(['giorno', 'mese']),   // «mese»: il giorno non si ricorda, `data` è il primo del mese
  data_fine: DataIso.nullable(),              // un ricovero: fino al…
  momento: z.enum(MOMENTI_GIORNO),            // o l'ora o il momento, mai tutti e due
  genere: z.enum(GENERI),
  accompagna: Testo(200),
  canale: z.enum(['', 'pubblico', 'privato']),
  indirizzo: Testo(200), telefono: Testo(40), codice: Testo(60),
  da_completare: DaCompletare,
  /** gli altri medici presenti, oltre a medico_id */
  altri_medici: z.array(z.string().max(60)).max(10),
  /** sta nel percorso che parte da questo passo, anche se nasce altrove */
  percorso_id: z.string().max(60).nullable(),
  /** nasce da un passo, ma apre un percorso suo */
  percorso_suo: z.boolean(),
  /* 0056: il sintomo come dati (prima stavano nel testo) e il link alle immagini */
  durata: z.enum(DURATE_SINTOMO),
  rimedio: Testo(300),
  link_immagini: Testo(500).refine((x) => !x || /^https?:\/\/\S+$/i.test(x), 'Il link alle immagini comincia con https://'),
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
  medico_id: CampiEvento.shape.medico_id.default(null),
  modalita: CampiEvento.shape.modalita.default(''),
  scopo: CampiEvento.shape.scopo.default(''),
  scopo_motivo: CampiEvento.shape.scopo_motivo.default(''),
  scopo_disturbo: CampiEvento.shape.scopo_disturbo.default(null),
  da_scrivere: CampiEvento.shape.da_scrivere.default(''),
  risposta: CampiEvento.shape.risposta.default(''),
  anche_da: CampiEvento.shape.anche_da.default([]),
  data_precisa: CampiEvento.shape.data_precisa.default('giorno'),
  data_fine: CampiEvento.shape.data_fine.default(null),
  momento: CampiEvento.shape.momento.default(''),
  genere: CampiEvento.shape.genere.default(''),
  accompagna: CampiEvento.shape.accompagna.default(''),
  canale: CampiEvento.shape.canale.default(''),
  indirizzo: CampiEvento.shape.indirizzo.default(''),
  telefono: CampiEvento.shape.telefono.default(''),
  codice: CampiEvento.shape.codice.default(''),
  da_completare: CampiEvento.shape.da_completare.default([]),
  altri_medici: CampiEvento.shape.altri_medici.default([]),
  percorso_id: CampiEvento.shape.percorso_id.default(null),
  percorso_suo: CampiEvento.shape.percorso_suo.default(false),
  durata: CampiEvento.shape.durata.default(''),
  rimedio: CampiEvento.shape.rimedio.default(''),
  link_immagini: CampiEvento.shape.link_immagini.default(''),
});
export type NuovoEvento = z.input<typeof NuovoEvento>;

/** Modifica parziale: si mandano solo i campi da cambiare, gli altri restano com'erano. */
export const ModificaEvento = CampiEvento.partial().refine((m) => Object.keys(m).length > 0, 'Nessun campo da modificare');
export type ModificaEvento = z.input<typeof ModificaEvento>;

/* --------------------------------------------------------------- allegati */

/** Tipi di file accettati: si riconoscono dai primi byte, non dal nome. */
export const MIME_ALLEGATI = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'] as const;
export const MAX_BYTE_ALLEGATO = 25 * 1024 * 1024;

/** Tipi di documento: elenco chiuso, lo stesso del database (0007). */
export const TIPI_DOCUMENTO = {
  referto: 'Referto', lettera_dimissione: 'Lettera di dimissione', impegnativa: 'Impegnativa', ricetta: 'Ricetta',
  certificato: 'Certificato', esenzione: 'Esenzione', piano_terapeutico: 'Piano terapeutico', invalidita: 'Verbale di invalidità',
  consenso: 'Consenso informato', fattura: 'Fattura o ricevuta', documento_identita: 'Documento o tessera', altro: 'Altro',
} as const;
export type TipoDocumento = keyof typeof TIPI_DOCUMENTO;
export const TipoDocumento = z.enum(Object.keys(TIPI_DOCUMENTO) as [TipoDocumento, ...TipoDocumento[]]);

export const Allegato = z.object({
  id: z.string(),
  tipo_doc: TipoDocumento,
  /** titolo leggibile del documento */
  etichetta: z.string(),
  data_doc: z.string().nullable(),
  emesso_da: z.string(),
  medico_id: z.string().nullable(),
  valido_fino: z.string().nullable(),
  note: z.string(),
  nome_file: z.string(),
  mime: z.string(),
  byte: z.number().int().nullable(),
  sha256: z.string().nullable(),
  caricato: z.string().nullable(),
  /** false per gli allegati importati con solo il vecchio link Drive, senza file */
  disponibile: z.boolean(),
  /** 0041: numero della versione (1 = la prima); sostituito_da = la versione che ne ha preso il posto */
  versione: z.number().int().positive(),
  sostituito_da: z.string().nullable(),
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
  medico_id: z.string().nullable(),
  modalita: z.enum(MODALITA),
  scopo: z.enum(SCOPI), scopo_motivo: z.string(), scopo_disturbo: z.string().nullable(), risposta: z.enum(RISPOSTE),
  da_scrivere: z.enum(DA_SCRIVERE),
  data_precisa: z.enum(['giorno', 'mese']), data_fine: z.string().nullable(), momento: z.enum(MOMENTI_GIORNO), genere: z.enum(GENERI),
  accompagna: z.string(), canale: z.enum(['', 'pubblico', 'privato']), indirizzo: z.string(), telefono: z.string(), codice: z.string(),
  da_completare: z.array(z.string()), altri_medici: z.array(z.string()), percorso_id: z.string().nullable(), percorso_suo: z.boolean(),
  durata: z.enum(DURATE_SINTOMO), rimedio: z.string(), link_immagini: z.string(),
  /** 0056: per un sintomo, le medicine prese (ognuna con la sua dose e il suo periodo) e il decorso */
  usi: z.array(z.object({ id: z.string(), farmaco_id: z.string(), dose: z.string(), quanto: z.string(), dal: z.string(), al: z.string().nullable() })),
  decorso: z.array(z.object({ id: z.string(), quando: z.string(), andamento: z.enum(ANDAMENTI), fastidio: z.number().nullable(), rimedio: z.string(), nota: z.string(), prese: z.array(z.string()) })),
  anche_da: z.array(z.string()),
  aree: z.array(z.string()),
  collegati: z.array(z.string()),
  allegati: z.array(Allegato),
});
export type Evento = z.infer<typeof Evento>;

/* ------------------------------------------------- parametri (analiti) e misure */

/*
 * Regola 5 (niente interpretazione): un parametro descrive COSA si misura
 * (nome, unita', area), non se un valore e' buono o cattivo. Gli intervalli di
 * riferimento esistono solo sulla singola misura, come li ha stampati il
 * laboratorio su quel referto: sono un dato, non un giudizio del prodotto.
 */
export const TIPI_ANALITA = ['numero', 'punteggio', 'categoria', 'testo'] as const;

const CampiAnalita = z.object({
  nome: z.string().trim().min(1, 'Serve un nome').max(120),
  comune: Testo(120),          // nome comune, es. «colesterolo cattivo»
  spiega: Testo(1000),         // a cosa serve, in parole semplici
  /** la prima e' l'area principale; un parametro puo' servire a piu' specialita' */
  aree: z.array(z.string().max(40)).min(1, 'Serve almeno un\'area').max(14),
  disciplina: Testo(100),
  tipo: z.enum(TIPI_ANALITA),
  um: Testo(40),
  /** codice LOINC, es. «13457-7» (LDL calcolato) */
  loinc: z.string().regex(/^\d{1,7}-\d$/, 'Codice LOINC nel formato 12345-6').nullable(),
  /** voce del catalogo di riferimento (vedi catalogo.ts): identita' del parametro, unita' e conversioni */
  catalogo: z.string().max(40).refine((x) => VOCI.has(x), 'Voce di catalogo sconosciuta').nullable(),
  /** «da seguire»: lo sceglie chi segue la persona (0040) */
  seguito: z.boolean(),
});
export const NuovoAnalita = CampiAnalita.extend({
  seguito: CampiAnalita.shape.seguito.default(false),
  loinc: CampiAnalita.shape.loinc.default(null),
  catalogo: CampiAnalita.shape.catalogo.default(null),
  comune: CampiAnalita.shape.comune.default(''),
  spiega: CampiAnalita.shape.spiega.default(''),
  disciplina: CampiAnalita.shape.disciplina.default(''),
  tipo: CampiAnalita.shape.tipo.default('numero'),
  um: CampiAnalita.shape.um.default(''),
});
export type NuovoAnalita = z.input<typeof NuovoAnalita>;
export const ModificaAnalita = CampiAnalita.partial().refine((m) => Object.keys(m).length > 0, 'Nessun campo da modificare');
export type ModificaAnalita = z.input<typeof ModificaAnalita>;

export const NuovoAlias = z.object({ alias: z.string().trim().min(1).max(120) });

/** Fondere: le misure del parametro di origine passano a quello di destinazione; il vecchio nome diventa un sinonimo. */
export const Fusione = z.object({ in: z.string().max(60) });
/** Un'unione recente, annullabile per GIORNI_ANNULLA_FUSIONE giorni («separa di nuovo»). */
export const FusioneFatta = z.object({ id: z.string(), verso_id: z.string(), origine_id: z.string(), nome: z.string(), misure: z.number().int(), creato: z.string() });
export type FusioneFatta = z.infer<typeof FusioneFatta>;
export const GIORNI_ANNULLA_FUSIONE = 30;

export const Analita = z.object({
  id: z.string(),
  nome: z.string(),
  comune: z.string(),
  spiega: z.string(),
  aree: z.array(z.string()),
  disciplina: z.string(),
  tipo: z.enum(TIPI_ANALITA),
  um: z.string(),
  loinc: z.string().nullable(),
  catalogo: z.string().nullable(),
  seguito: z.boolean(),
  misure: z.number().int().nonnegative(),
  /** unita' effettivamente usate nelle misure: se sono piu' d'una, non vanno mescolate in una serie */
  unita: z.array(z.string()),
  /** altri nomi con cui il parametro compare sui referti */
  alias: z.array(z.string()),
});
export type Analita = z.infer<typeof Analita>;

const Numero = z.number().finite();
const CampiMisura = z.object({
  analita_id: z.string().max(60),
  evento_id: z.string().max(60).nullable(),
  data: DataIso,
  spec: Testo(60),             // specificazione, es. «occhio destro», «a digiuno»
  valore: Numero.nullable(),   // il numero, se c'e'
  testo: Testo(200),           // esito qualitativo: «Negativo», «<0.1», «assente»
  um: Testo(40),
  min: Numero.nullable(),      // riferimento stampato sul referto, se c'e'
  max: Numero.nullable(),
  lab: Testo(200),
  /** il nome del valore come stampato sul referto, prima della mappatura */
  nome_referto: Testo(200),
});
const conValore = <T extends { valore?: number | null | undefined; testo?: string | undefined }>(m: T) =>
  (m.valore !== null && m.valore !== undefined) || (m.testo ?? '') !== '';

export const NuovaMisura = CampiMisura.extend({
  evento_id: CampiMisura.shape.evento_id.default(null),
  spec: CampiMisura.shape.spec.default(''),
  valore: CampiMisura.shape.valore.default(null),
  testo: CampiMisura.shape.testo.default(''),
  um: CampiMisura.shape.um.default(''),
  min: CampiMisura.shape.min.default(null),
  max: CampiMisura.shape.max.default(null),
  lab: CampiMisura.shape.lab.default(''),
  nome_referto: CampiMisura.shape.nome_referto.default(''),
}).refine(conValore, { message: 'Serve un valore o un esito', path: ['valore'] });
export type NuovaMisura = z.input<typeof NuovaMisura>;

/** Piu' misure in un colpo solo (i valori di un referto): tutte o nessuna. */
export const NuoveMisure = z.object({ misure: z.array(NuovaMisura).min(1).max(300) });

export const ModificaMisura = CampiMisura.partial().refine((m) => Object.keys(m).length > 0, 'Nessun campo da modificare');
export type ModificaMisura = z.input<typeof ModificaMisura>;

export const Misura = z.object({
  id: z.string(),
  analita_id: z.string(),
  evento_id: z.string().nullable(),
  data: z.string(),
  spec: z.string(),
  valore: z.number().nullable(),
  testo: z.string(),
  um: z.string(),
  min: z.number().nullable(),
  max: z.number().nullable(),
  lab: z.string(),
  nome_referto: z.string(),
});
export type Misura = z.infer<typeof Misura>;

/**
 * Normalizzazione per confrontare nomi di parametri: minuscole, spazi unici,
 * senza punteggiatura ai bordi. «LDL  Colesterolo.» == «ldl colesterolo».
 * Non tocca lettere e numeri interni: «HbA1c» e «Hb A1c» restano diversi,
 * perche' fondere nomi e' una decisione dell'utente, non del sistema.
 */
export { normalizzaNome } from './risolvi';

/** Risposta del risolutore: il parametro trovato e come (nome o sinonimo), o nessuno. */
export const Risoluzione = z.object({
  analita_id: z.string().nullable(),
  tramite: z.enum(['nome', 'sinonimo', 'loinc', 'catalogo']).nullable(),
  /** nessun parametro della persona ma una voce del catalogo: si puo' creare da li' */
  proposta: z.string().nullable(),
  /** piu' candidati: non si sceglie, decide l'utente */
  ambiguo: z.boolean(),
});

/* ------------------------------------------------- catalogo: cose da sistemare */

/**
 * La coda «Da sistemare»: proposte calcolate in modo deterministico dal
 * catalogo, che l'utente conferma o ignora. Il sistema non fonde e non separa
 * mai da solo.
 */
export const DaSistemare = z.discriminatedUnion('tipo', [
  /** il parametro e' riconosciuto dal catalogo: collegarlo da' LOINC, unita' e conversioni */
  z.object({ tipo: z.literal('collega'), analita_id: z.string(), catalogo: z.string() }),
  /** piu' parametri sono la stessa voce del catalogo: fonderli e' una scelta dell'utente */
  /** `sicuro`: al piu' uno ha misure, unirli non sposta niente. Mai proposti se compaiono nello stesso referto. */
  z.object({ tipo: z.literal('fondi'), analiti: z.array(z.string()).min(2), catalogo: z.string(), sicuro: z.boolean() }),
  /** misure di grandezze diverse nello stesso parametro (es. neutrofili in % e in 10^3/µL) */
  z.object({ tipo: z.literal('separa'), analita_id: z.string(), gruppi: z.array(z.object({
    grandezza: z.string(), unita: z.array(z.string()), misure: z.number().int(), catalogo: z.string().nullable(),
  })).min(2) }),
]);
export type DaSistemare = z.infer<typeof DaSistemare>;

export const Collega = z.object({ coppie: z.array(z.object({ analita_id: z.string().max(60), catalogo: z.string().max(40).refine((x) => VOCI.has(x), 'Voce di catalogo sconosciuta') })).min(1).max(500) });
/** Separare: le misure di una grandezza passano al parametro della voce di catalogo, o a uno nuovo con quel nome. */
export const Separa = z.object({
  grandezza: z.enum(Object.keys(GRANDEZZE) as [Grandezza, ...Grandezza[]]),
  catalogo: z.string().max(40).refine((x) => VOCI.has(x), 'Voce di catalogo sconosciuta').nullable().default(null),
  nome: z.string().trim().max(120).default(''),
}).refine((x) => x.catalogo || x.nome, 'Serve una voce di catalogo o un nome');
export type Risoluzione = z.infer<typeof Risoluzione>;


/* --------------------------------------------------------------- pannelli */

/**
 * Un pannello e' un MODELLO: l'elenco ordinato dei parametri che un esame
 * contiene (es. «Profilo lipidico»). Serve a inserire in fretta i valori di un
 * referto e a vederli raggruppati. Laboratori diversi raggruppano in modo
 * diverso: se ne creano quanti servono, e un parametro puo' stare in piu'
 * pannelli. Il raggruppamento reale dei valori resta il referto (evento).
 */
const RigaPannello = z.object({
  analita_id: z.string().max(60),
  spec: Testo(60).default(''),
});
const CampiPannello = z.object({
  nome: z.string().trim().min(1, 'Serve un nome').max(120),
  umano: Testo(200),              // descrizione in parole semplici
  area: z.string().max(40),
  disciplina: Testo(100),
  righe: z.array(RigaPannello).min(1, 'Serve almeno un parametro').max(100),
});
export const NuovoPannello = CampiPannello.extend({
  umano: CampiPannello.shape.umano.default(''),
  disciplina: CampiPannello.shape.disciplina.default(''),
});
export type NuovoPannello = z.input<typeof NuovoPannello>;
export const ModificaPannello = CampiPannello.partial().refine((m) => Object.keys(m).length > 0, 'Nessun campo da modificare');
export type ModificaPannello = z.input<typeof ModificaPannello>;

export const Pannello = z.object({
  id: z.string(),
  nome: z.string(),
  umano: z.string(),
  area: z.string(),
  disciplina: z.string(),
  righe: z.array(z.object({ analita_id: z.string(), spec: z.string() })),
});
export type Pannello = z.infer<typeof Pannello>;

/* --------------------------------------------------------------- medicine */

/*
 * Regola 5: il prodotto registra la terapia come l'ha prescritta il medico e le
 * dosi prese; non calcola dosaggi, non controlla interazioni, non suggerisce.
 */
const DataIsoOVuota = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Data nel formato AAAA-MM-GG');
const Orario = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Orario nel formato HH:MM');

/** 0027: come si prende (oltre agli orari di ogni giorno). Gli stessi valori stanno nel database. */
export const MODI_FARMACO = ['', 'giorni', 'mese', 'ogni', 'ciclo', 'dopo', 'una_volta', 'bisogno'] as const;
export const GIORNI_SETT = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'] as const;
const Intero = (min: number, max: number) => z.number().int().min(min).max(max).nullable();

/** 0034: quanto si prende a ogni orario, nell'unità della medicina («08:00» → 20 gocce). Vuoto = la dose scritta vale per tutti. */
const Quantita = z.record(Orario, z.number().positive().max(100000)).refine((o) => Object.keys(o).length <= 12, 'Troppi orari');
const CampiFarmaco = z.object({
  nome: z.string().trim().min(1, 'Serve il nome della medicina').max(120),
  principio: Testo(200),        // principio attivo
  perche: Testo(300),           // a cosa serve, con le parole del medico
  dose: Testo(100),             // come prescritta: «1 compressa», «5 gocce»
  freq: Testo(100),             // «2 volte al giorno», «al bisogno»
  orari: z.array(Orario).max(12).refine((o) => new Set(o).size === o.length, 'Orari ripetuti'),
  sett: Testo(100),             // giorni della settimana, se non tutti
  nota: Testo(1000),
  dal: DataIsoOVuota,
  fine: DataIsoOVuota,
  trattamento: Testo(100),      // «cronico», «ciclo di 10 giorni»
  unita: Testo(40),             // compresse, gocce, ml...
  aree: z.array(z.string().max(40)).max(14),
  origine_id: z.string().max(60).nullable(),   // la visita che l'ha prescritta
  scorta_quantita: z.number().finite().nonnegative().nullable(),
  scorta_data: DataIsoOVuota,
  /* 0024: per quale condizione si prende, scelto dall'utente. «Non lo so» (da_chiedere)
     resta come domanda per il medico; le due cose insieme le rifiuta il database. */
  condizione_id: z.string().max(60).nullable(),
  condizione_da_chiedere: z.boolean(),
  modo: z.enum(MODI_FARMACO),
  giorni: z.array(z.enum(GIORNI_SETT)).max(7).refine((g) => new Set(g).size === g.length, 'Giorni ripetuti'),
  giorno_mese: Intero(1, 31), ogni: Intero(2, 366), ciclo_si: Intero(1, 366), ciclo_no: Intero(1, 366),
  dopo_id: z.string().max(60).nullable(),
  /** 0031: per «dopo», quanti giorni dopo l'altra (0 = insieme, lo stesso giorno) */
  dopo_giorni: z.number().int().min(0).max(7),
  bisogno_se: Testo(300), bisogno_max: Intero(1, 24), bisogno_per: z.enum(['', 'giorno', 'settimana']), bisogno_ore: Intero(1, 72),
  quantita: Quantita,
  /* 0042: cosa manca per decisione di chi scrive; con più medici, chi l'ha decisa */
  da_completare: DaCompletare,
  deciso_da: z.string().max(60).nullable(),
});
export const NuovoFarmaco = CampiFarmaco.extend({
  da_completare: CampiFarmaco.shape.da_completare.default([]),
  deciso_da: CampiFarmaco.shape.deciso_da.default(null),
  principio: CampiFarmaco.shape.principio.default(''),
  perche: CampiFarmaco.shape.perche.default(''),
  dose: CampiFarmaco.shape.dose.default(''),
  freq: CampiFarmaco.shape.freq.default(''),
  orari: CampiFarmaco.shape.orari.default([]),
  sett: CampiFarmaco.shape.sett.default(''),
  nota: CampiFarmaco.shape.nota.default(''),
  dal: CampiFarmaco.shape.dal.default(''),
  fine: CampiFarmaco.shape.fine.default(''),
  trattamento: CampiFarmaco.shape.trattamento.default(''),
  unita: CampiFarmaco.shape.unita.default(''),
  quantita: Quantita.default({}),
  aree: CampiFarmaco.shape.aree.default([]),
  origine_id: CampiFarmaco.shape.origine_id.default(null),
  scorta_quantita: CampiFarmaco.shape.scorta_quantita.default(null),
  scorta_data: CampiFarmaco.shape.scorta_data.default(''),
  condizione_id: CampiFarmaco.shape.condizione_id.default(null),
  condizione_da_chiedere: CampiFarmaco.shape.condizione_da_chiedere.default(false),
  modo: CampiFarmaco.shape.modo.default(''),
  giorni: CampiFarmaco.shape.giorni.default([]),
  giorno_mese: CampiFarmaco.shape.giorno_mese.default(null), ogni: CampiFarmaco.shape.ogni.default(null),
  ciclo_si: CampiFarmaco.shape.ciclo_si.default(null), ciclo_no: CampiFarmaco.shape.ciclo_no.default(null),
  dopo_id: CampiFarmaco.shape.dopo_id.default(null),
  dopo_giorni: CampiFarmaco.shape.dopo_giorni.default(1),
  bisogno_se: CampiFarmaco.shape.bisogno_se.default(''), bisogno_max: CampiFarmaco.shape.bisogno_max.default(null),
  bisogno_per: CampiFarmaco.shape.bisogno_per.default(''), bisogno_ore: CampiFarmaco.shape.bisogno_ore.default(null),
});
export type NuovoFarmaco = z.input<typeof NuovoFarmaco>;
export const ModificaFarmaco = CampiFarmaco.partial().refine((m) => Object.keys(m).length > 0, 'Nessun campo da modificare');
export type ModificaFarmaco = z.input<typeof ModificaFarmaco>;

/** Chiusura definitiva della terapia (diversa dalla pausa temporanea, che e' una fase). */
export const Sospensione = z.object({ data: DataIso, motivo: Testo(300).default('') });

/**
 * Fase: uno scalino di dosaggio, valido dalla sua data fino al successivo.
 * Due fasi con la stessa data non possono esistere (vincolo del database).
 */
/** 0032: il ritmo di un cambio di dose (gli stessi campi della medicina). null = resta quello di prima. */
export const ComeFase = CampiFarmaco.pick({ modo: true, giorni: true, giorno_mese: true, ogni: true, ciclo_si: true, ciclo_no: true, dopo_id: true,
  dopo_giorni: true, bisogno_se: true, bisogno_max: true, bisogno_per: true, bisogno_ore: true, orari: true }).extend({ quantita: Quantita.default({}) });
export type ComeFase = z.infer<typeof ComeFase>;
const CampiFase = z.object({
  come: ComeFase.nullable(),
  dal: DataIso,
  dose: Testo(100),
  freq: Testo(100),
  nota: Testo(500),
  origine_id: z.string().max(60).nullable(),   // la visita che ha cambiato la dose
  sospesa: z.boolean(),                         // pausa temporanea
  causa: Testo(300),
  deciso_da: z.string().max(60).nullable(),     // 0042
});
export const NuovaFase = CampiFase.extend({
  deciso_da: CampiFase.shape.deciso_da.default(null),
  dose: CampiFase.shape.dose.default(''),
  freq: CampiFase.shape.freq.default(''),
  nota: CampiFase.shape.nota.default(''),
  origine_id: CampiFase.shape.origine_id.default(null),
  come: CampiFase.shape.come.default(null),
  sospesa: CampiFase.shape.sospesa.default(false),
  causa: CampiFase.shape.causa.default(''),
});
export type NuovaFase = z.input<typeof NuovaFase>;
/** Programma a scalare (13/12/2026): più scalini insieme, in ordine di data, e la fine («basta»). Tutto o niente. */
export const ProgrammaDose = z.object({
  passi: z.array(z.object({ dal: DataIso, dose: Testo(100), freq: Testo(100).default(''), nota: Testo(300).default('') })).min(1).max(20)
    .refine((p) => p.every((x, i) => i === 0 || x.dal > p[i - 1]!.dal), 'I passi vanno in ordine di data, uno per giorno'),
  fine: DataIsoOVuota.default(''),
  origine_id: z.string().max(60).nullable().default(null),
}).refine((x) => !x.fine || x.fine > x.passi.at(-1)!.dal, { message: 'La fine viene dopo l\'ultimo passo', path: ['fine'] });
export const ModificaFase = CampiFase.partial().refine((m) => Object.keys(m).length > 0, 'Nessun campo da modificare');

export const Fase = z.object({
  id: z.string(), dal: z.string(), dose: z.string(), freq: z.string(), nota: z.string(),
  origine_id: z.string().nullable(), sospesa: z.boolean(), causa: z.string(), deciso_da: z.string().nullable(),
  come: z.object({ modo: z.enum(MODI_FARMACO), giorni: z.array(z.string()), giorno_mese: z.number().nullable(), ogni: z.number().nullable(), ciclo_si: z.number().nullable(),
    ciclo_no: z.number().nullable(), dopo_id: z.string().nullable(), dopo_giorni: z.number(), bisogno_se: z.string(), bisogno_max: z.number().nullable(),
    bisogno_per: z.enum(['', 'giorno', 'settimana']), bisogno_ore: z.number().nullable(), orari: z.array(z.string()),
    quantita: z.record(z.string(), z.number()).default({}) }).nullable(),
});
export type Fase = z.infer<typeof Fase>;

export const Farmaco = z.object({
  id: z.string(), nome: z.string(), principio: z.string(), perche: z.string(), dose: z.string(), freq: z.string(),
  orari: z.array(z.string()), sett: z.string(), nota: z.string(), dal: z.string(), fine: z.string(),
  trattamento: z.string(), unita: z.string(), aree: z.array(z.string()), origine_id: z.string().nullable(),
  scorta_quantita: z.number().nullable(), scorta_data: z.string(),
  condizione_id: z.string().nullable(), condizione_da_chiedere: z.boolean(),
  sospeso: z.object({ data: z.string(), motivo: z.string() }).nullable(),
  fasi: z.array(Fase),
  modo: z.enum(MODI_FARMACO), giorni: z.array(z.string()), giorno_mese: z.number().nullable(), ogni: z.number().nullable(),
  ciclo_si: z.number().nullable(), ciclo_no: z.number().nullable(), dopo_id: z.string().nullable(), dopo_giorni: z.number(),
  bisogno_se: z.string(), bisogno_max: z.number().nullable(), bisogno_per: z.enum(['', 'giorno', 'settimana']), bisogno_ore: z.number().nullable(),
  quantita: z.record(z.string(), z.number()),
  da_completare: z.array(z.string()), deciso_da: z.string().nullable(),
  /** 0060: legata alle sedute di una terapia a cicli: i tratti di giorni in cui si prende, e se è ferma perché c'è da decidere */
  terapia: z.object({ id: z.string(), nome: z.string(), dopo: z.number(), per: z.number(), finestre: z.array(z.tuple([z.string(), z.string()])), fermo: z.boolean() }).nullable(),
});
export type Farmaco = z.infer<typeof Farmaco>;

/** Dose presa: un giorno e uno «slot» (l'orario previsto, oppure «bisogno» + numero per le dosi al bisogno). */
export const Slot = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|bisogno\d{1,15})$/, 'Slot non valido');
export const NuovaDose = z.object({ giorno: DataIso, slot: Slot });
export const Dose = z.object({ farmaco_id: z.string(), giorno: z.string(), slot: z.string(), quando: z.string(), chi: z.string() });
export type Dose = z.infer<typeof Dose>;

/* ----------------------------------------------------------------- agenda */

/*
 * Lezioni della vecchia app (docs/03), qui come regole:
 * - `data` = appuntamento GIA' PRESO; `entro` = finestra indicativa («entro marzo»).
 *   Mai entrambe (vincolo nel database). «Ho preso l'appuntamento» e' un'azione
 *   apposta che fissa la data e toglie la finestra insieme.
 * - `note` = il MOTIVO del controllo; `cartellina` = le cose dell'archivio da portare; `porta` = gli oggetti, scritti a mano.
 * - `per_id` = l'impegno che questo prepara (l'esame prima della visita), senza cicli.
 * - `evento_id` = l'evento che l'ha soddisfatto; `origine_id` = la visita che l'ha prescritto.
 */
/** «sentire»: sentire il medico (telefono, messaggio, email); fatto, diventa una visita a distanza */
export const TIPI_IMPEGNO = ['visita', 'esame', 'imaging', 'terapia', 'certificato', 'vaccino', 'sentire', 'altro'] as const;

/* ------------------------------------------------- passaggi burocratici */

/**
 * Passaggi di un impegno. Il modello dipende dal canale; tutto il resto si aggiunge a mano.
 * Le etichette dipendono dal tipo (visita «fatta», esame «fatto»).
 */
export const CHIAVI_PASSAGGIO = ['impegnativa', 'prenotazione', 'ticket', 'fatto', 'referto', 'riportato', 'fattura', 'altro'] as const;
export type ChiavePassaggio = (typeof CHIAVI_PASSAGGIO)[number];
export const CANALI = ['pubblico', 'privato'] as const;
export type Canale = (typeof CANALI)[number];
export const MODELLI_PASSAGGI: Record<Canale, ChiavePassaggio[]> = {
  pubblico: ['impegnativa', 'prenotazione', 'fatto', 'referto'],
  privato: ['prenotazione', 'fatto', 'referto'],
};
/** I tipi di impegno che attraversano passaggi (un vaccino o un certificato no, per ora). */
export const TIPI_CON_PASSAGGI = ['visita', 'esame', 'imaging'] as const;
export const PASSAGGI: Record<ChiavePassaggio, { eti: string; mossa: string }> = {
  impegnativa: { eti: 'Impegnativa del medico di base', mossa: "Chiedi l'impegnativa al medico di base" },
  prenotazione: { eti: 'Prenotazione', mossa: 'Prenota' },
  ticket: { eti: 'Ticket o esenzione', mossa: "Paga il ticket o allega l'esenzione" },
  fatto: { eti: 'Fatto', mossa: 'Segna che e\' stato fatto' },
  referto: { eti: 'Referto ritirato', mossa: 'Ritira il referto' },
  riportato: { eti: 'Riportato allo specialista', mossa: 'Porta il referto allo specialista' },
  fattura: { eti: 'Fattura', mossa: 'Allega la fattura' },
  altro: { eti: '', mossa: '' },
};
/**
 * Classi di priorita' dell'impegnativa (Piano nazionale di governo delle liste d'attesa 2019-2021):
 * tempo massimo per erogare la prestazione, dalla richiesta di prenotazione. Le Regioni possono avere
 * regole di dettaglio proprie. Informazione amministrativa scritta sul foglio, non un giudizio clinico.
 */
export const PRIORITA = ['U', 'B', 'D', 'P'] as const;
export type Priorita = (typeof PRIORITA)[number];
export function giorniPriorita(p: Priorita, tipo: string): number {
  return p === 'U' ? 3 : p === 'B' ? 10 : p === 'P' ? 120 : tipo === 'visita' ? 30 : 60;
}
export const NOMI_PRIORITA: Record<Priorita, string> = {
  U: 'U · urgente, entro 72 ore', B: 'B · breve, entro 10 giorni', D: 'D · differibile, entro 30 giorni (visite) o 60 (esami)', P: 'P · programmata, entro 120 giorni',
};
export const Passaggio = z.object({
  id: z.string(), chiave: z.enum(CHIAVI_PASSAGGIO), etichetta: z.string(), stato: z.enum(['da_fare', 'fatto', 'saltato']),
  fatto_il: z.string().nullable(), allegato_id: z.string().nullable(), ordine: z.number(), aggiunto: z.boolean(),
  /** chi lo fa (un medico della rubrica), come (di persona, telefono, email…) e una nota breve */
  medico_id: z.string().nullable(), modalita: z.enum(MODALITA), nota: z.string(),
  /** solo per la ricetta: il giorno in cui è stata chiesta (0048) */
  chiesto_il: z.string().nullable().default(null),
});
export type Passaggio = z.infer<typeof Passaggio>;
export const ModificaPassaggio = z.object({
  stato: z.enum(['da_fare', 'fatto', 'saltato']),
  fatto_il: DataIso.nullable(),
  etichetta: Testo(120),
  allegato_id: z.string().max(60).nullable(),
  medico_id: z.string().max(60).nullable(),
  modalita: z.enum(MODALITA),
  nota: Testo(200),
  chiesto_il: DataIso.nullable(),
}).partial().refine((m) => Object.keys(m).length > 0, 'Nessun campo da modificare');
export const NuovoPassaggio = z.object({
  chiave: z.enum(CHIAVI_PASSAGGIO),
  etichetta: Testo(120).default(''),
  medico_id: z.string().max(60).nullable().default(null),
  modalita: z.enum(MODALITA).default(''),
  nota: Testo(200).default(''),
  dopo: z.string().max(60).nullable().default(null), // l'id del passaggio dopo cui inserirlo; null = in fondo
  prima: z.string().max(60).nullable().default(null), // oppure: l'id del passaggio prima di cui inserirlo
}).refine((p) => p.chiave !== 'altro' || p.etichetta.trim() !== '', 'Scrivi il passaggio');

/* 0043: cosa portare, preso dall'archivio. `rif` è l'id del passo, del documento o del parametro; medicine e riepilogo non ne hanno */
export const GENERI_CARTELLINA = ['passo', 'documento', 'parametro', 'medicine', 'riepilogo'] as const;
export const VoceCartellina = z.object({ genere: z.enum(GENERI_CARTELLINA), rif: z.string().min(1).max(60).nullable(), preso: z.boolean() });
export type VoceCartellina = z.infer<typeof VoceCartellina>;
const Cartellina = z.array(VoceCartellina).max(40)
  .refine((v) => v.every((x) => (x.genere === 'medicine' || x.genere === 'riepilogo') === (x.rif === null)), 'Cosa da portare non valida')
  .refine((v) => new Set(v.map((x) => `${x.genere}:${x.rif ?? ''}`)).size === v.length, 'La stessa cosa è scritta due volte');

const CampiImpegno = z.object({
  tit: z.string().trim().min(1, 'Serve un titolo').max(200),
  canale: z.enum(['', ...CANALI]),
  priorita: z.enum(['', ...PRIORITA]),
  tipo: z.enum(TIPI_IMPEGNO),
  disciplina: Testo(100),
  data: DataIso.nullable(),
  entro: DataIso.nullable(),
  ora: z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/, 'Ora nel formato HH:MM'),
  dove: Testo(200),
  chi: Testo(200),
  note: Testo(2000),
  porta: Testo(1000),
  cartellina: Cartellina,
  domande: Testo(2000),
  aree: z.array(z.string().max(40)).max(14),
  origine_id: z.string().max(60).nullable(),
  per_id: z.string().max(60).nullable(),
  /** 0046: le altre cose che prepara, oltre a per_id */
  anche_per: z.array(z.string().max(60)).max(12),
  medico_id: z.string().max(60).nullable(),
  anche_da: AncheDa,
  /* 0020: cio' che serve sapere per andarci (tutti facoltativi) */
  preparazione: Testo(1000),
  indirizzo: Testo(200),
  telefono: Testo(40),
  codice: Testo(60),
  nre: Testo(40),
  nre_scade: DataIso.nullable(),
  accompagna: Testo(200),
  costo_cent: z.number().int().min(0).max(10_000_000).nullable(),
  /* 0042: il percorso guidato della visita */
  genere: z.enum(GENERI),
  da_completare: DaCompletare,
  /** con più medici nella stessa visita: chi l'ha chiesto (medico_id è il medico DA CUI andare) */
  deciso_da: z.string().max(60).nullable(),
  /** il percorso in cui sta, se non è quello del passo da cui nasce (il passo da cui il percorso parte) */
  percorso_id: z.string().max(60).nullable(),
  /** il nome del percorso nuovo che apre */
  percorso_nome: Testo(80),
  /** esami sulla stessa ricetta: stessa chiave. Restano impegni separati, perché si fanno anche in giorni diversi */
  ricetta_gruppo: z.string().regex(/^[A-Za-z0-9_-]{0,60}$/, 'Ricetta non valida'),
});
const unaSolaData = (m: { data?: string | null | undefined; entro?: string | null | undefined }) => !(m.data && m.entro);
const MSG_DATE = { message: "Un impegno ha o una data fissata o una scadenza indicativa, non entrambe", path: ['entro'] };

export const NuovoImpegno = CampiImpegno.extend({
  // canale non indicato: lo sceglie l'API dalle abitudini (stesso tipo e disciplina), altrimenti «pubblico»
  canale: CampiImpegno.shape.canale.optional(),
  priorita: CampiImpegno.shape.priorita.default(''),
  tipo: CampiImpegno.shape.tipo.default('visita'),
  disciplina: CampiImpegno.shape.disciplina.default(''),
  data: CampiImpegno.shape.data.default(null),
  entro: CampiImpegno.shape.entro.default(null),
  ora: CampiImpegno.shape.ora.default(''),
  dove: CampiImpegno.shape.dove.default(''),
  chi: CampiImpegno.shape.chi.default(''),
  note: CampiImpegno.shape.note.default(''),
  porta: CampiImpegno.shape.porta.default(''),
  cartellina: CampiImpegno.shape.cartellina.default([]),
  domande: CampiImpegno.shape.domande.default(''),
  aree: CampiImpegno.shape.aree.default([]),
  origine_id: CampiImpegno.shape.origine_id.default(null),
  per_id: CampiImpegno.shape.per_id.default(null),
  anche_per: CampiImpegno.shape.anche_per.default([]),
  /** le cose ancora da fare che devono venire prima di questa: si scrivono insieme a lei */
  aspetta: z.array(z.string().max(60)).max(12).default([]),
  medico_id: CampiImpegno.shape.medico_id.default(null),
  anche_da: CampiImpegno.shape.anche_da.default([]),
  preparazione: CampiImpegno.shape.preparazione.default(''),
  indirizzo: CampiImpegno.shape.indirizzo.default(''),
  telefono: CampiImpegno.shape.telefono.default(''),
  codice: CampiImpegno.shape.codice.default(''),
  nre: CampiImpegno.shape.nre.default(''),
  nre_scade: CampiImpegno.shape.nre_scade.default(null),
  accompagna: CampiImpegno.shape.accompagna.default(''),
  costo_cent: CampiImpegno.shape.costo_cent.default(null),
  genere: CampiImpegno.shape.genere.default(''),
  da_completare: CampiImpegno.shape.da_completare.default([]),
  deciso_da: CampiImpegno.shape.deciso_da.default(null),
  percorso_id: CampiImpegno.shape.percorso_id.default(null),
  percorso_nome: CampiImpegno.shape.percorso_nome.default(''),
  ricetta_gruppo: CampiImpegno.shape.ricetta_gruppo.default(''),
  /** 21/12/2026: com'è la ricetta quando lo si scrive ('' = non detto, valgono le abitudini). Diventa lo stato del passaggio «impegnativa». */
  ricetta: z.enum(['', 'c_e', 'manca', 'non_serve']).default(''),
}).refine(unaSolaData, MSG_DATE);
export type NuovoImpegno = z.input<typeof NuovoImpegno>;

export const ModificaImpegno = CampiImpegno.partial()
  .refine((m) => Object.keys(m).length > 0, 'Nessun campo da modificare')
  .refine(unaSolaData, MSG_DATE);
export type ModificaImpegno = z.input<typeof ModificaImpegno>;

/** «Ho preso l'appuntamento»: fissa la data e toglie la finestra indicativa. */
export const FissaImpegno = z.object({
  data: DataIso,
  ora: CampiImpegno.shape.ora.default(''),
  dove: CampiImpegno.shape.dove.optional(),
  chi: CampiImpegno.shape.chi.optional(),
  medico_id: z.string().max(60).optional(),
  /* insieme alla data, in una sola scrittura: la prenotazione non resta mai salvata a meta' */
  indirizzo: CampiImpegno.shape.indirizzo.optional(),
  telefono: CampiImpegno.shape.telefono.optional(),
  codice: CampiImpegno.shape.codice.optional(),
});
/** «Non si farà più» (0026): resta nello storico con il motivo; gli stessi valori stanno nel database. */
export const MOTIVI_NON_SI_FA = ['referto_perso', 'non_serve', 'deciso', 'altro'] as const;
export const NonSiFa = z.object({ motivo: z.enum(MOTIVI_NON_SI_FA), nota: Testo(2000).default('') });

/** Chiusura: facoltativamente con l'evento (visita, esame) che l'ha soddisfatto. */
export const ChiudiImpegno = z.object({
  evento_id: z.string().max(60).nullable().default(null),
  /** «Segna fatto il …»: senza un evento gia' nell'archivio, lo crea l'API con i dati dell'impegno */
  crea: z.object({ data: DataIso }).optional(),
});

export const Impegno = z.object({
  id: z.string(), tit: z.string(), tipo: z.string(), disciplina: z.string(),
  data: z.string().nullable(), entro: z.string().nullable(), ora: z.string(), dove: z.string(), chi: z.string(),
  note: z.string(), porta: z.string(), cartellina: z.array(VoceCartellina), domande: z.string(), aree: z.array(z.string()),
  origine_id: z.string().nullable(), per_id: z.string().nullable(), anche_per: z.array(z.string()), medico_id: z.string().nullable(),
  anche_da: z.array(z.string()),
  fatto: z.boolean(), evento_id: z.string().nullable(),
  fatto_il: z.string().nullable(), // il giorno in cui è stato fatto (data resta il giorno prenotato)
  allegati: z.array(Allegato),
  canale: z.enum(['', ...CANALI]), priorita: z.enum(['', ...PRIORITA]), passaggi: z.array(Passaggio),
  preparazione: z.string(), indirizzo: z.string(), telefono: z.string(), codice: z.string(),
  nre: z.string(), nre_scade: z.string().nullable(), accompagna: z.string(), costo_cent: z.number().nullable(),
  /* 0026: chiuso come «non si farà» (il giorno in cui è stato segnato), con il motivo */
  non_si_fa: z.string().nullable(), non_si_fa_motivo: z.enum(['', ...MOTIVI_NON_SI_FA]), non_si_fa_nota: z.string(),
  /* 0042 */
  genere: z.enum(GENERI), da_completare: z.array(z.string()), deciso_da: z.string().nullable(),
  percorso_id: z.string().nullable(), percorso_nome: z.string(), ricetta_gruppo: z.string(),
});
export type Impegno = z.infer<typeof Impegno>;

/* ------------------------------------------------------------ condizioni */

/**
 * Condizioni (diagnosi, problemi, esiti) come le scrive il medico. Regola 5:
 * lo stato lo sceglie l'utente, il prodotto non lo deduce mai dai valori.
 * Valori ammessi = vecchia app; gli stessi elenchi stanno nel database (0006).
 */
export const STATI_CONDIZIONE = ['attivo', 'cronico', 'esito', 'risolto'] as const;
/** 0028 e 0042: come l'ha detta il medico. Mai dedotta dall'app (regola 5). */
export const CERTEZZE = ['', 'certo', 'da_confermare', 'da_escludere'] as const;
export const TIPI_ESITO = ['sequela', 'deficit funzionale', "danno d'organo", 'cronicizzazione', 'disabilità', 'altro'] as const;

const CampiCondizione = z.object({
  nome: z.string().trim().min(1, 'Serve un nome').max(200),
  area: z.string().min(1).max(40),
  disciplina: Testo(100),
  dal: DataIsoOVuota,
  stato: z.enum(STATI_CONDIZIONE),
  tipo_esito: z.enum(['', ...TIPI_ESITO]),
  note: Testo(4000),
  origine_id: z.string().max(60).nullable(),   // il referto dove e' emersa
  /* 0023: il parametro da seguire nel quadro clinico; null = l'ultimo referto dell'area */
  analita_id: z.string().max(60).nullable(),
  /* 0028: come lo dice il referto */
  certezza: z.enum(CERTEZZE),
  /** 0042: con più medici, chi l'ha detta */
  deciso_da: z.string().max(60).nullable(),
  /** 0029: «Non ancora»: «È passata?» non si chiede prima di questo giorno */
  chiedi_dal: DataIso.nullable(),
  /** il giorno in cui è passata: null = non si sa; non mandato = oggi, se la si segna passata adesso */
  risolta_il: DataIso.nullable().optional(),
});
/** «È tornata» (0029): da quando, se non da oggi */
export const CondizioneTornata = z.object({ dal: DataIso.optional() });
export const NuovaCondizione = CampiCondizione.extend({
  disciplina: CampiCondizione.shape.disciplina.default(''),
  dal: CampiCondizione.shape.dal.default(''),
  stato: CampiCondizione.shape.stato.default('attivo'),
  tipo_esito: CampiCondizione.shape.tipo_esito.default(''),
  note: CampiCondizione.shape.note.default(''),
  origine_id: CampiCondizione.shape.origine_id.default(null),
  analita_id: CampiCondizione.shape.analita_id.default(null),
  certezza: CampiCondizione.shape.certezza.default(''),
  deciso_da: CampiCondizione.shape.deciso_da.default(null),
  chiedi_dal: CampiCondizione.shape.chiedi_dal.default(null),
});
export type NuovaCondizione = z.input<typeof NuovaCondizione>;
export const ModificaCondizione = CampiCondizione.partial().refine((m) => Object.keys(m).length > 0, 'Nessun campo da modificare');
export type ModificaCondizione = z.input<typeof ModificaCondizione>;
export const Condizione = z.object({
  id: z.string(), nome: z.string(), area: z.string(), disciplina: z.string(), dal: z.string(),
  stato: z.enum(STATI_CONDIZIONE), tipo_esito: z.string(), note: z.string(), origine_id: z.string().nullable(),
  analita_id: z.string().nullable(), certezza: z.enum(CERTEZZE), deciso_da: z.string().nullable(),
  /** 0029: il giorno in cui è passata, il rimando della domanda e le volte prima */
  risolta_il: z.string().nullable(), chiedi_dal: z.string().nullable(), volte: z.array(z.object({ dal: z.string(), al: z.string() })),
  /* 0024: i referti collegati dall'utente e le proposte a cui ha detto «No» (id di cure o referti) */
  referti: z.array(z.string()), scartati: z.array(z.string()),
});
export type Condizione = z.infer<typeof Condizione>;

/* ----------------------------------------------------------------- medici */

/** Rubrica dei medici della persona. Eventi e impegni li possono indicare con `medico_id`. */
const CampiMedico = z.object({
  nome: z.string().trim().min(1, 'Serve un nome').max(200),
  specialita: Testo(100),
  tel: Testo(50),
  cell: Testo(50),
  email: z.union([z.literal(''), z.string().trim().max(254).email('Email non valida')]),
  sito: Testo(300),
  indirizzo: Testo(300),
  struttura: Testo(200),
  struttura_indirizzo: Testo(300),
  struttura_tel: Testo(50),
  orari: Testo(500),
  note: Testo(2000),
});
/** 0044: il medico di base (uno solo: segnarne uno toglie il segno all'altro) e gli altri medici di riferimento */
const SegniMedico = { di_base: z.boolean(), preferito: z.boolean() };
const VUOTI_MEDICO = Object.fromEntries(
  (Object.keys(CampiMedico.shape) as (keyof typeof CampiMedico.shape)[]).filter((k) => k !== 'nome').map((k) => [k, CampiMedico.shape[k].default('')]),
) as { [K in Exclude<keyof typeof CampiMedico.shape, 'nome'>]: z.ZodDefault<(typeof CampiMedico.shape)[K]> };
export const NuovoMedico = CampiMedico.extend({ ...VUOTI_MEDICO, di_base: z.boolean().default(false), preferito: z.boolean().default(false) });
export type NuovoMedico = z.input<typeof NuovoMedico>;
export const ModificaMedico = CampiMedico.extend(SegniMedico).partial().refine((m) => Object.keys(m).length > 0, 'Nessun campo da modificare');
export type ModificaMedico = z.input<typeof ModificaMedico>;
export const Medico = CampiMedico.extend({
  ...SegniMedico,
  id: z.string(),
  /** quanti eventi e impegni lo indicano (eliminandolo restano, senza il collegamento) */
  eventi: z.number().int(), impegni: z.number().int(),
});
export type Medico = z.infer<typeof Medico>;

/* ---------------------------------------------------------------- domande per il medico (0042) */

/**
 * Una domanda per il medico. Prima della visita si scrive sull'impegno (`domande`); raccontando la visita diventa una
 * riga qui, con la risposta o ancora aperta («non ne avete parlato»).
 */
export const STATI_DOMANDA = ['aperta', 'risposta', 'chiusa'] as const;
const TestoDomanda = z.string().trim().min(1, 'Scrivi la domanda').max(500);
export const Domanda = z.object({
  id: z.string(), testo: z.string(), stato: z.enum(STATI_DOMANDA), risposta: z.string(),
  scadenza_id: z.string().nullable(), risposta_in: z.string().nullable(), creata: z.string(),
});
export type Domanda = z.infer<typeof Domanda>;
const RISPOSTA_SOLO = { message: 'La risposta vale solo per una domanda che ha avuto risposta', path: ['risposta'] };
export const ModificaDomanda = z.object({ testo: TestoDomanda.optional(), stato: z.enum(STATI_DOMANDA), risposta: Testo(2000).default('') })
  .refine((m) => m.stato === 'risposta' || !m.risposta, RISPOSTA_SOLO);

/* ---------------------------------------------------------------- raccontare una visita: un salvataggio solo (0042) */

/**
 * La visita e tutto ciò che ne nasce, in una scrittura sola: o entra tutto o non entra niente.
 *
 * `chiave` la sceglie il telefono, una per racconto: se la risposta si perde e si ripreme Salva, non nasce un doppione.
 * Le cose nuove si richiamano fra loro con «n:<k>» (il medico appena aggiunto, il controllo che un esame prepara).
 * `origine_id` di ciò che nasce qui non si manda: è questa visita.
 */
const K = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Riferimento non valido');
const Id60 = z.string().min(1).max(60);
const SENZA_ORIGINE = { origine_id: true } as const;
const { origine_id: _origine, ...FormaImpegno } = NuovoImpegno.shape;
const ImpegnoNuovo = z.object(FormaImpegno).refine(unaSolaData, MSG_DATE);
export const NuovaVisita = z.object({
  chiave: z.string().regex(/^[A-Za-z0-9_-]{16,60}$/, 'Chiave del salvataggio non valida'),
  evento: NuovoEvento,
  medici: z.array(z.object({ k: K, medico: NuovoMedico })).max(10).default([]),
  /** gli impegni in agenda che questa visita chiude («prende il posto di») */
  chiude: z.array(Id60).max(20).default([]),
  /** il nome del percorso nuovo (solo se la visita ne apre uno: senza origine, o con percorso_suo) */
  percorso_nome: Testo(80).default(''),
  /** un percorso chiuso che riprende: il passo da cui parte */
  riprende: Id60.nullable().default(null),
  domande: z.array(z.object({
    /** una domanda che c'è già; senza, nasce qui */
    id: Id60.nullable().default(null), testo: TestoDomanda, stato: z.enum(STATI_DOMANDA), risposta: Testo(2000).default(''),
    scadenza_id: Id60.nullable().default(null),
  }).refine((m) => m.stato === 'risposta' || !m.risposta, RISPOSTA_SOLO)).max(40).default([]),
  /** «A cosa serve questa medicina?»: la risposta avuta in visita */
  cure_per: z.array(z.object({ farmaco_id: Id60, condizione_id: Id60 })).max(40).default([]),
  guardato: z.object({ documenti: z.array(Id60).max(40).default([]), eventi: z.array(Id60).max(40).default([]) }).default({ documenti: [], eventi: [] }),
  diagnosi: z.object({
    nuove: z.array(z.object({ k: K, condizione: NuovaCondizione.omit(SENZA_ORIGINE) })).max(20).default([]),
    /** già note e nominate in visita: la visita entra fra i loro referti */
    nominate: z.array(Id60).max(40).default([]),
    /** risolte che sono tornate */
    tornate: z.array(Id60).max(20).default([]),
  }).default({ nuove: [], nominate: [], tornate: [] }),
  medicine: z.object({
    nuove: z.array(z.object({ k: K, farmaco: NuovoFarmaco.omit(SENZA_ORIGINE) })).max(40).default([]),
    /** `unita`: in cosa si conta, se con il cambio si è scritta o corretta */
    cambi: z.array(z.object({ farmaco_id: Id60, unita: Testo(40).optional(), fase: NuovaFase.omit(SENZA_ORIGINE) })).max(40).default([]),
    smesse: z.array(z.object({ farmaco_id: Id60, data: DataIso, motivo: Testo(300).default('') })).max(40).default([]),
  }).default({ nuove: [], cambi: [], smesse: [] }),
  /** `gia_fatto` (17/12/2026): scrivendo una visita di tempo fa, una cosa decisa allora può essere già stata fatta. Entra fatta, senza giorno
      se non lo si sa, e non finisce fra le cose da fare in ritardo. Solo per una visita di prima di oggi */
  da_fare: z.array(z.object({ k: K, impegno: ImpegnoNuovo, gia_fatto: z.boolean().default(false) })).max(40).default([]),
  agenda: z.object({
    non_si_fa: z.array(z.object({ id: Id60, motivo: z.enum(MOTIVI_NON_SI_FA), nota: Testo(2000).default('') })).max(40).default([]),
    sposta: z.array(z.object({ id: Id60, data: DataIso.nullable(), entro: DataIso.nullable(), ora: CampiImpegno.shape.ora.default('') })
      .refine((m) => !(m.data && m.entro), MSG_DATE)).max(40).default([]),
    /** una cosa già in agenda che ne prepara una nuova («il controllo, dopo l'holter») */
    prepara: z.array(z.object({ id: Id60, per_id: Id60 })).max(40).default([]),
  }).default({ non_si_fa: [], sposta: [], prepara: [] }),
  /** un passo in mezzo: ciò che veniva dopo e che, lo dice chi scrive, nasce da questa visita e non da quella di prima */
  poi: z.object({ eventi: z.array(Id60).max(40).default([]), impegni: z.array(Id60).max(40).default([]) }).default({ eventi: [], impegni: [] }),
});
export type NuovaVisita = z.input<typeof NuovaVisita>;
export const VisitaSalvata = z.object({
  /** c'era già: era stata salvata con questa chiave e la risposta si era persa */
  gia: z.boolean(),
  evento: Evento, impegni: z.array(Impegno), farmaci: z.array(Farmaco), condizioni: z.array(Condizione), domande: z.array(Domanda),
});
export type VisitaSalvata = z.infer<typeof VisitaSalvata>;

/* ---------------------------------------------------------------- presidi */

/** Apparecchi e ausili (apparecchio acustico, occhiali, deambulatore): fornitore, garanzia, manutenzione. */
const CampiPresidio = z.object({
  nome: z.string().trim().min(1, 'Serve un nome').max(200),
  tipo: Testo(100),
  lato: Testo(100),          // lato o dettaglio: «orecchio destro»
  dal: DataIsoOVuota,
  garanzia: DataIsoOVuota,   // garanzia fino al
  fornitore: Testo(200),
  note: Testo(2000),         // manutenzione, batterie
  area: z.string().min(1).max(40).nullable(),
});
export const NuovoPresidio = CampiPresidio.extend({
  tipo: CampiPresidio.shape.tipo.default(''),
  lato: CampiPresidio.shape.lato.default(''),
  dal: CampiPresidio.shape.dal.default(''),
  garanzia: CampiPresidio.shape.garanzia.default(''),
  fornitore: CampiPresidio.shape.fornitore.default(''),
  note: CampiPresidio.shape.note.default(''),
  area: CampiPresidio.shape.area.default(null),
});
export type NuovoPresidio = z.input<typeof NuovoPresidio>;
export const ModificaPresidio = CampiPresidio.partial().refine((m) => Object.keys(m).length > 0, 'Nessun campo da modificare');
export type ModificaPresidio = z.input<typeof ModificaPresidio>;
export const Presidio = CampiPresidio.extend({ id: z.string() });
export type Presidio = z.infer<typeof Presidio>;

/* ---------------------------------------------------------------- profilo */

/** Chi chiamare: il primo dell'elenco è il primo da chiamare. `legame` = chi è per la persona («figlia»). */
export const ContattoEmergenza = z.object({ nome: Testo(100), tel: Testo(50), tel2: Testo(50).default(''), legame: z.string().default('').refine((r) => r === '' || LEGAMI.includes(r), 'Parentela non valida') });
export type ContattoEmergenza = z.infer<typeof ContattoEmergenza>;

/**
 * Anagrafica e scheda della persona seguita. `riassunto` = la sintesi scritta
 * da chi la segue (Panoramica): testo dell'utente, mai generato.
 */
const CampiProfilo = z.object({
  nome: z.string().trim().min(1, 'Serve un nome').max(100),
  cognome: Testo(100),
  nato: DataIso.nullable(),
  luogo_nascita: Testo(100),
  codice_fiscale: z.union([z.literal(''), z.string().trim().toUpperCase().regex(/^[A-Z0-9]{16}$/, 'Codice fiscale di 16 caratteri')
    .refine((x) => leggiCodiceFiscale(x) !== null, 'Codice fiscale non valido: controlla lettere e cifre')]),
  gruppo_sanguigno: Testo(10),
  allergie: Testo(1000),
  indirizzo: Testo(300), // residenza
  domicilio: Testo(300), // solo se diverso dalla residenza
  telefono: Testo(50),
  contatti: Testo(1000),
  riassunto: Testo(4000),
  riassunto_paziente: Testo(4000),
  /* il medico di base: da 0044 sta in rubrica (`Medico.di_base`); qui si legge com'è lì. Scritto qui vale per le schede in bozza */
  mdb_nome: Testo(200),
  mdb_indirizzo: Testo(300),
  mdb_telefono: Testo(50),
  mdb_cellulare: Testo(50),
  emergenza: z.array(ContattoEmergenza).max(10),
});
export const ModificaProfilo = CampiProfilo.partial().refine((m) => Object.keys(m).length > 0, 'Nessun campo da modificare');
export type ModificaProfilo = z.input<typeof ModificaProfilo>;
export const Profilo = CampiProfilo.extend({ id: z.string(), spazio_id: z.string(), modificato: z.string() });
export type Profilo = z.infer<typeof Profilo>;

/* -------------------------------------------------------------- documenti */

/**
 * Descrizione di un documento. Base SENZA predefiniti: vale per il
 * caricamento (nei parametri della richiesta) e per le modifiche parziali.
 */
export const DatiDocumento = z.object({
  tipo_doc: TipoDocumento,
  etichetta: Testo(200),
  data_doc: DataIso.nullable(),
  emesso_da: Testo(200),
  medico_id: z.string().max(60).nullable(),
  valido_fino: DataIso.nullable(),
  note: Testo(2000),
});
export const ModificaDocumento = DatiDocumento.extend({
  /** a cosa e' attaccato: al massimo uno dei due; entrambi null = documento autonomo */
  evento_id: z.string().max(60).nullable(),
  scadenza_id: z.string().max(60).nullable(),
}).partial()
  .refine((m) => Object.keys(m).length > 0, 'Nessun campo da modificare')
  .refine((m) => !(m.evento_id && m.scadenza_id), { message: 'Un documento sta sotto un evento o un impegno, non entrambi', path: ['scadenza_id'] });
export type ModificaDocumento = z.input<typeof ModificaDocumento>;

export const Documento = Allegato.extend({ evento_id: z.string().nullable(), scadenza_id: z.string().nullable() });
export type Documento = z.infer<typeof Documento>;

/* --------------------------------------------------- aree e discipline */

/** Un'area in piu' (oltre alle 14 di partenza) o il cambio di nome, colore, gruppo. */
const CampiArea = z.object({
  nome: z.string().trim().min(1, 'Serve un nome').max(80),
  colore: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Colore nel formato #rrggbb'),
  gruppo: z.enum(['corpo', 'trasversale']),
});
export const NuovaArea = CampiArea.extend({ gruppo: CampiArea.shape.gruppo.default('corpo') });
export const ModificaArea = CampiArea.partial().refine((m) => Object.keys(m).length > 0, 'Nessun campo da modificare');
export const Disciplina = z.object({ area_id: z.string(), nome: z.string() });
export const NuovaDisciplina = z.object({ area_id: z.string().max(40), nome: z.string().trim().min(1, 'Serve un nome').max(100) });

/* ------------------------------------------------- categoria dei documenti */

/**
 * Suggerimento NON vincolante della categoria di un documento, da parole nel nome del file e dal posto
 * in cui lo si carica. Deterministico, spiegabile, sempre modificabile dall'utente; nessuna lettura del contenuto.
 * L'ordine conta: le categorie piu' specifiche prima del generico «referto».
 */
const PAROLE_DOC: [TipoDocumento, RegExp][] = [
  ['lettera_dimissione', /dimission|\bldo\b/],
  ['piano_terapeutico', /piano[ _-]?terapeutic|\bpt[ _-]/],
  ['esenzione', /esenzion|ticket/],
  ['invalidita', /invalidit|\b104\b|inps|accompagnament/],
  ['certificato', /certificat/],
  ['impegnativa', /impegnativ|prenotazion/],
  ['ricetta', /ricett|prescrizion/],
  ['consenso', /consens/],
  ['fattura', /fattur|ricevut|scontrin|pagament/],
  ['documento_identita', /carta[ _-]?d?[ _-]?identit|tessera[ _-]?sanitari|\bcie?\b|patente|passaport|codice[ _-]?fiscale/],
  ['referto', /refert|esam[ei]|analisi|emocromo|\beco|ecograf|\brx\b|radiograf|\btac\b|\btc\b|risonanz|\brmn?\b|\becg\b|holter|spirometr|visita|laboratori|biops|istolog|mammograf|colonscop|gastroscop|endoscop|densitometr|moc\b/],
];
export function suggerisciTipoDoc(nomeFile: string, contesto?: string | null): { tipo: TipoDocumento; perche: string } | null {
  const n = nomeFile.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\.[a-z0-9]{1,5}$/, '').replace(/[_.]+/g, ' ');
  for (const [tipo, re] of PAROLE_DOC) if (re.test(n)) return { tipo, perche: 'dal nome del file' };
  if (contesto === 'visita' || contesto === 'esame' || contesto === 'imaging') return { tipo: 'referto', perche: 'e\' attaccato a una visita o a un esame' };
  if (contesto === 'agenda') return { tipo: 'impegnativa', perche: 'e\' attaccato a un appuntamento' };
  return null;
}
/** Un titolo che in realta' e' il nome di un file («scan_0034.pdf»): non va mostrato come titolo. */
export const sembraNomeFile = (s: string) => /\.(pdf|jpe?g|png|webp|heic|docx?|txt|tiff?)$/i.test(s.trim()) || /^(img|scan|dsc|whatsapp|documento?)[ _-]?\d/i.test(s.trim());
/** Il formato del file in breve, per l'etichetta accanto al titolo. */
export function formatoFile(nomeFile: string, mime: string): string {
  const da: Record<string, string> = { 'application/pdf': 'PDF', 'image/jpeg': 'JPG', 'image/png': 'PNG', 'image/webp': 'WEBP', 'image/heic': 'HEIC', 'application/msword': 'DOC',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX' };
  return da[mime] ?? (/\.([a-z0-9]{2,5})$/i.exec(nomeFile)?.[1] ?? '').toUpperCase();
}

/* ------------------------------------------------------- famiglie e gruppi */

export const RinominaSpazio = z.object({ nome: Nome });
/** La tua parentela con una persona: chi e' lei per te (l'altro verso si ricava se si puo'). */
export const NuovaParentela = z.object({
  relazione: z.string().refine((r) => r === '' || RELAZIONI.includes(r), 'Parentela non valida'),
});
/** 0050 · In quali famiglie compare una scheda: anche più di una, o nessuna. */
export const FamiglieDellaScheda = z.object({ famiglie: z.array(z.string().min(1).max(64)).max(20) });
/** 0049 · Dare o cambiare un accesso a una scheda. */
export const CambiaAccesso = z.object({ livello: Livello });
/** 0049 · Un invito: le schede che apre e, se c'è `famiglia_id`, l'ingresso in quella famiglia (0050: senza, vede solo le schede scelte). «e_lei»: l'invitato è la persona della scheda. */
export const InvitoSchede = z.object({
  email: Email, famiglia_id: z.string().min(1).max(64).optional(),
  schede: z.array(z.object({ persona_id: z.string().min(1).max(64), livello: z.enum(['caregiver', 'lettore', 'emergenze']).default('lettore'), e_lei: z.boolean().default(false) })).max(20),
  parentele: z.record(z.string().max(64), z.string().refine((r) => r === '' || RELAZIONI.includes(r), 'Parentela non valida')).default({}),
}).refine((x) => x.schede.filter((s) => s.e_lei).length <= 1, 'Una persona ha una scheda sola').refine((x) => x.famiglia_id || x.schede.length, 'Scegli almeno una scheda, o una famiglia');
/** 0049 · Solo quello che serve in un'emergenza. */
export const Emergenza = z.object({
  nome: z.string(), cognome: z.string(), nato: z.string().nullable(), gruppo_sanguigno: z.string(), allergie: z.string(),
  contatti: z.array(z.object({ nome: z.string(), tel: z.string(), tel2: z.string(), legame: z.string() })),
  medico: z.object({ nome: z.string(), tel: z.string(), cell: z.string() }).nullable(),
  farmaci: z.array(z.object({ nome: z.string(), dose: z.string(), freq: z.string() })),
});
export type Emergenza = z.infer<typeof Emergenza>;

export const PersonaInFamiglia = z.object({
  id: z.string(), nome: z.string(), cognome: z.string(), nato: z.string().nullable(), sesso: z.enum(['', 'M', 'F']),
  codice_fiscale: z.string(), relazione: z.string(),
  sospesa: z.object({ dal: z.string(), motivo: z.enum(['consenso_negato', 'conflitto', 'rappresentante']) }).optional(),
});
export const RichiestaAiuto = z.object({
  id: z.string(), persona_id: z.string(), persona: z.string(), nome: z.string(), email: z.string(), creato: z.string(),
  /** 0049: dice di essere la persona della scheda */
  e_lei: z.boolean(),
  /** 0049: l'ha proposta un delegato (decide la persona) */
  proposta_da: z.string(),
});
/** 0049 · Una scheda con la sua lista di accessi. Chi vede solo le emergenze non vede chi altro la vede. */
/** Il giorno dei 18 anni (AAAA-MM-GG) di chi è nato il `nato`. */
export const diciottoAnni = (nato: string) => `${String(Number(nato.slice(0, 4)) + 18).padStart(4, '0')}${nato.slice(4, 10)}`;
/**
 * Decideva un genitore e ora ha 18 anni (doc 39, punto 4): il giorno da cui decide lei o lui, oppure null.
 * Vale solo se chi la rappresenta sono genitori: un tutore o un amministratore di sostegno restano anche dopo i 18 anni.
 */
export function maggiorenneDal(p: { base_giuridica: string | null; nato: string | null }, tipi: readonly string[], oggi: string): string | null {
  if (p.base_giuridica !== 'rappresentante_legale' || !p.nato || !/^\d{4}-\d{2}-\d{2}/.test(p.nato) || !tipi.length || tipi.some((t) => t !== 'genitore')) return null;
  const d = diciottoAnni(p.nato);
  return d <= oggi ? d : null;
}

/** 0058 · Un rappresentante legale in più, indicato da un rappresentante: entra quando accetta l'invito alla sua email. */
export const NuovoRappresentante = z.object({
  nome: z.string().trim().min(1, 'Scrivi il nome').max(120),
  email: Email,
  tipo: z.enum(['genitore', 'tutore', 'amministratore_sostegno']),
  estremi: z.string().trim().min(5, 'Servono gli estremi della nomina (o «responsabilità genitoriale» per un genitore)').max(500),
});
export const SchedaInFamiglia = PersonaInFamiglia.extend({
  spazio_id: z.string(), mio: Livello,
  /** 0050: le famiglie in cui compare, fra quelle di cui fai parte */
  famiglie: z.array(z.string()),
  /** è la tua, riconosciuta */
  mia: z.boolean(),
  /** di chi è, se ha un account */
  /** la tua, e decidi da subito anche sugli altri delegati (vedi decideLei nell'API) */
  decido: z.boolean(),
  /** decide un rappresentante legale (genitore di un minore, tutore) */
  rappresentata: z.boolean(),
  di_utente: z.string().nullable(), delega_libera: z.boolean(),
  /** puoi far entrare qualcuno? «permesso»: serve il permesso con il testo nuovo; «titolare»: lo decide la persona */
  far_entrare: z.enum(['si', 'no', 'titolare', 'permesso', 'rappresentante']),
  /** 0058: chi la rappresenta per legge (vuoto se decide da sé); l'email solo ai delegati */
  rappresentanti: z.array(z.object({ id: z.string(), nome: z.string(), email: z.string(), tipo: z.enum(['genitore', 'tutore', 'amministratore_sostegno', '']),
    tu: z.boolean(), account: z.boolean(), dal: z.string() })),
  /** ha compiuto 18 anni e prima decideva un genitore: da quel giorno decide lei o lui (serve il suo permesso) */
  maggiorenne_dal: z.string().nullable(),
  /** il giorno dell'ultimo permesso con una prova, ancora valido; null se manca (o se vedi solo le emergenze) */
  permesso_dal: z.string().nullable(),
  accessi: z.array(z.object({ utente_id: z.string(), nome: z.string(), email: z.string(), livello: Livello, aggiunto: z.string(), titolare_dal: z.string().nullable(),
    parentela: z.string(), fatto_entrare_da: z.string() })),
  inviti: z.array(z.object({ id: z.string(), email: z.string(), livello: Livello, e_lei: z.boolean(), mio: z.boolean(), creato: z.string(), scade: z.string() })),
  richieste: z.array(RichiestaAiuto),
});
export type SchedaInFamiglia = z.infer<typeof SchedaInFamiglia>;
/** 0049 · La famiglia è un'etichetta: dice chi c'è, non chi vede cosa. `id` vuoto: le schede che segui fuori da una tua famiglia. */
export const Famiglia = z.object({
  id: z.string(), nome: z.string(),
  /** puoi invitare qualcuno, o togliere qualcuno dall'elenco */
  invito_io: z.boolean(),
  /** 0047: la famiglia inventata, per provare */
  prova: z.boolean().default(false),
  persone: z.array(SchedaInFamiglia),
  membri: z.array(z.object({ utente_id: z.string(), nome: z.string(), email: z.string() })),
  /** gli inviti aperti mandati da te, con le schede che aprono (id delle persone) */
  inviti: z.array(z.object({ id: z.string(), email: z.string(), creato: z.string(), scade: z.string(), schede: z.array(z.string()) })),
});
export type Famiglia = z.infer<typeof Famiglia>;

/* ------------------------------------------------------- passkey (Face ID) */

/** Una passkey dell'utente, come si mostra in «Il tuo account». Mai la chiave. */
export const PasskeyMia = z.object({
  id: z.string(),
  nome: z.string(),
  creata: z.string(),
  ultimo_uso: z.string().nullable(),
  /** sincronizzata fra i dispositivi dell'utente (Portachiavi iCloud, gestore password di Google) */
  sincronizzata: z.boolean(),
  /** da quando vale per confermare le azioni importanti (entrare si può da subito); null = mai, finché non è approvata */
  conferma_dal: z.string().nullable(),
});
export type PasskeyMia = z.infer<typeof PasskeyMia>;
export const RinominaPasskey = z.object({ nome: z.string().trim().min(1, 'Scrivi un nome').max(60) });
/** Opzioni WebAuthn da passare al browser, con l'identificativo della sfida da rimandare indietro. */
export const OpzioniPasskey = z.object({ sfida: z.string(), opzioni: z.record(z.string(), z.unknown()) });
export const RispostaPasskey = z.object({
  sfida: z.string().min(1).max(64),
  risposta: z.object({ id: z.string().min(1).max(1024), rawId: z.string(), type: z.literal('public-key'), response: z.record(z.string(), z.unknown()) }).passthrough(),
  nome: z.string().trim().max(60).optional(),
});

/* --------------------------------------- ingresso da un dispositivo nuovo (0062) */

/** Il codice è giusto, ma l'account ha una passkey: il browser aspetta la conferma. */
export const ServeConferma = z.object({
  serve_conferma: z.literal(true),
  /** il segreto di questo browser, da rimandare per sapere com'è andata */
  gettone: z.string(),
  /** se qualcuno ha già detto di aver perso il telefono: da quando basta un codice nuovo */
  entra_dal: z.string().nullable(),
});
export type ServeConferma = z.infer<typeof ServeConferma>;
export const EsitoVerifica = z.union([ServeConferma, Io]);
export const StatoIngresso = z.discriminatedUnion('stato', [
  z.object({ stato: z.literal('attesa'), entra_dal: z.string().nullable() }),
  z.object({ stato: z.literal('bloccato') }),
  z.object({ stato: z.literal('scaduto') }),
  z.object({ stato: z.literal('entrato'), io: Io }),
]);
export type StatoIngresso = z.infer<typeof StatoIngresso>;
/** Codice di riserva (0063): si vede solo quando nasce. */
export const CodiceRiserva = z.object({ codice: z.string() });
export const StatoRiserva = z.object({ creato: z.string().nullable(), ha_passkey: z.boolean() });
export type StatoRiserva = z.infer<typeof StatoRiserva>;
export const UsaRiserva = z.object({ gettone: z.string().min(20).max(200), codice: z.string().min(8).max(40) });
/** Entrato con il codice di riserva: quello usato non vale più, e qui c'è il nuovo. */
export const EntratoConRiserva = z.object({ io: Io, codice: z.string() });
/** Chi, oltre a me, ha guardato per ultimo le schede di cui sono delegato. */
export const UltimaLettura = z.object({ persona_id: z.string(), chi: z.string(), quando: z.string() });
export type UltimaLettura = z.infer<typeof UltimaLettura>;

/** Chi prova a entrare nel mio account, come lo vede chi è già dentro. */
export const IngressoInAttesa = z.object({ id: z.string(), dispositivo: z.string(), creato: z.string(), entra_dal: z.string().nullable() });
export type IngressoInAttesa = z.infer<typeof IngressoInAttesa>;

/* ------------------------------------------------------- nomi dei percorsi */

/** Il nome dato a un percorso (facoltativo): il percorso e' identificato dal passo da cui parte. */
export const NomePercorso = z.object({ radice_id: z.string(), nome: z.string() });
export type NomePercorso = z.infer<typeof NomePercorso>;
/** nome vuoto = togli il nome */
export const NuovoNomePercorso = z.object({ nome: z.string().trim().max(80) });

/** Percorsi conclusi a mano (0018) e unioni di due percorsi, con cio' che serve a separarli. */
export const STATI_ESITO = ['ricevuto', 'non_arriva'] as const;
export const StatoPercorsi = z.object({
  conclusi: z.array(z.object({ radice_id: z.string(), concluso: z.string() })),
  /** esiti di esami chiusi a mano (0019): «arrivato, niente da caricare» o «non arrivera'» */
  esiti: z.array(z.object({ evento_id: z.string(), stato: z.enum(STATI_ESITO), segnato: z.string() })),
  unioni: z.array(z.object({ id: z.string(), tronco_id: z.string(), ramo_id: z.string(), attacco_id: z.string(), creato: z.string(), separabile: z.boolean() })),
  /** 0029: «continua nel tempo» (non si chiede «È finito?») e le pause di chi è ripreso dopo essere stato chiuso */
  continui: z.array(z.object({ radice_id: z.string(), dal: z.string() })),
  riaperti: z.array(z.object({ radice_id: z.string(), concluso: z.string(), riaperto: z.string() })),
});
export type StatoPercorsi = z.infer<typeof StatoPercorsi>;
/** `il`: il giorno in cui è finito davvero (di solito l'ultimo passo). Senza, vale oggi. */
export const PercorsoConcluso = z.object({ concluso: z.boolean(), il: DataIso.optional() });
export const PercorsoContinuo = z.object({ continuo: z.boolean() });
/** Esito chiuso a mano; null = di nuovo da ricevere. */
export const EsitoEvento = z.object({ stato: z.enum(STATI_ESITO).nullable() });
/** «Sono lo stesso percorso»: si uniscono in ordine di data; nome = quello da tenere (vuoto = senza nome). */
export const UnisciPercorsi = z.object({ a: z.string().max(60), b: z.string().max(60), nome: z.string().trim().max(80).optional() });

/* ------------------------------------------- esame chiesto da piu' medici (0017) */

/** Per una richiesta (un passo d'origine dell'esame), un parametro che chiedeva. */
export const RichiestaValore = z.object({ evento_id: z.string(), da_id: z.string(), analita_id: z.string() });
export type RichiestaValore = z.infer<typeof RichiestaValore>;
export const NuoveRichieste = z.object({ analiti: z.array(z.string().max(60)).max(300) });

/* ------------------------------------------- collegare a cose gia' registrate (0017) */

export const TIPI_DA_COLLEGAMENTO = ['evento', 'impegno'] as const;
export const TIPI_A_COLLEGAMENTO = ['evento', 'impegno', 'documento', 'medicina'] as const;
export const Collegamento = z.object({
  id: z.string(),
  da: z.object({ tipo: z.enum(TIPI_DA_COLLEGAMENTO), id: z.string() }),
  a: z.object({ tipo: z.enum(['impegno', 'documento', 'medicina']), id: z.string() }),
});
export type Collegamento = z.infer<typeof Collegamento>;
/** Si scrive in un verso qualsiasi: l'API lo mette nel suo verso (evento con evento: eventi_collegati). */
export const NuovoCollegamento = z.object({
  da: z.object({ tipo: z.enum(TIPI_A_COLLEGAMENTO), id: z.string().max(60) }),
  a: z.object({ tipo: z.enum(TIPI_A_COLLEGAMENTO), id: z.string().max(60) }),
});

/* ---- Chi segue la scheda (19/12/2026, doc 34): cosa mettere prima nel ＋ e cosa proporre. Non toglie niente e non giudica. */
export const FENOTIPI = ['anziano', 'oncologico', 'bambino', 'disabilita', 'cronico', 'cicli'] as const;
export type Fenotipo = (typeof FENOTIPI)[number];
/** Quelli che si scelgono in «Chi segui?»; «cicli» nasce solo da una proposta (o da «Cosa segui»). */
export const FENOTIPI_SCELTA = ['anziano', 'oncologico', 'bambino', 'disabilita', 'cronico'] as const satisfies readonly Fenotipo[];
export const RISPOSTE_PROPOSTA = ['si', 'non_ora', 'mai'] as const;
export const Segue = z.object({
  voci: z.array(z.object({ fenotipo: z.enum(FENOTIPI), origine: z.enum(['scelto', 'proposto']), dal: z.string() })),
  /** «Chi segui?» ha avuto risposta (anche «nessuna» o «salta»): non si chiede più */
  chiesto: z.boolean(),
  /** proporre qualcosa da quello che si scrive */
  proposte: z.boolean(),
  risposte: z.array(z.object({ fenotipo: z.enum(FENOTIPI), risposta: z.enum(RISPOSTE_PROPOSTA), chiave: z.string(), quando: z.string() })),
});
export type Segue = z.infer<typeof Segue>;
/** Risposta a «Chi segui?»: l'elenco intero (vuoto = nessuna di queste, o salta). */
export const SceltaSegue = z.object({ voci: z.array(z.enum(FENOTIPI_SCELTA)).max(FENOTIPI_SCELTA.length).refine((x) => new Set(x).size === x.length, 'Voci ripetute') });
/** Da «Cosa segui»: accendere o spegnere una voce, o le proposte. */
export const CambiaSegue = z.union([
  z.object({ fenotipo: z.enum(FENOTIPI), attivo: z.boolean() }),
  z.object({ proposte: z.boolean() }),
]);
/** Risposta a una proposta. `chiave` = a cosa si riferisce (per «non ora»: il ciclo a cui l'ha vista, si ripropone al prossimo). */
export const RispostaProposta = z.object({ fenotipo: z.enum(FENOTIPI), risposta: z.enum(RISPOSTE_PROPOSTA), chiave: z.string().max(60) });

/* ---- Errori tecnici (0052, QD-T02 lacuna S4): cosa si è rotto, mai di chi né dati. */
/** Toglie da un messaggio d'errore tutto ciò che potrebbe essere un dato: testo fra virgolette, email, numeri, codici. */
export function ripulisciErrore(s: string, max = 200): string {
  return s
    /* ogni virgoletta si chiude con la sua: «dell'anziano» dentro le virgolette non deve lasciare fuori il resto */
    .replace(/«[^»]*(»|$)|"[^"]*("|$)|“[^”]*(”|$)|`[^`]*(`|$)/g, '«…»')
    .replace(/(^|[\s(:=,])['‘].*?['’](?![\p{L}])/gu, '$1«…»')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]')
    .replace(/\b[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]\b/gi, '[cf]')
    .replace(/\d{3,}/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}
/** Dove: il percorso senza parametri né identificativi (/api/persone/[id]/eventi, #/storia). */
export function ripulisciDove(s: string): string {
  const senza = s.split('?')[0]!.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]').replace(/\/[A-Za-z0-9_-]{16,}/g, '/[id]');
  return ripulisciErrore(senza, 80);
}
export const SegnalaErrori = z.object({
  errori: z.array(z.object({ tipo: z.string().max(40), messaggio: z.string().max(400), dove: z.string().max(200) })).min(1).max(10),
});

/* ---- Service desk (0054): «Segnala un problema» nell'app. */
export const TIPI_SEGNALAZIONE = ['problema', 'idea', 'domanda', 'diritti'] as const;
export const NuovaSegnalazione = z.object({
  tipo: z.enum(TIPI_SEGNALAZIONE),
  testo: z.string().trim().min(3, 'Scrivi cosa succede').max(2000),
  dove: z.string().max(200).default(''),
  dispositivo: z.string().max(200).default(''),
});

/* ------------------------------------------------------------------ assistenza su richiesta (0055, 20/12/2026) */
export const AMBITI_ASSISTENZA = ['elemento', 'percorso', 'scheda'] as const;
export type AmbitoAssistenza = (typeof AMBITI_ASSISTENZA)[number];
export const DURATE_ASSISTENZA = { '24h': 24, '7g': 24 * 7 } as const;
export const NuovaAssistenza = z.object({
  ambito: z.enum(AMBITI_ASSISTENZA),
  oggetto_id: z.string().min(1).max(40).nullable(),
  durata: z.enum(['24h', '7g']),
  correggere: z.boolean(),
  motivo: z.string().trim().min(3, 'Scrivi cosa non va').max(500),
}).refine((x) => (x.ambito === 'scheda') === (x.oggetto_id === null), 'Scegli cosa può vedere l’assistenza');
export type NuovaAssistenza = z.infer<typeof NuovaAssistenza>;
export type Assistenza = {
  id: string; persona_id: string; ambito: AmbitoAssistenza; oggetto_id: string | null; correggere: boolean; motivo: string;
  creata: string; scade: string; chiusa: string | null; chiusa_da: 'utente' | 'assistenza' | 'scadenza' | null; nota: string | null;
  aperta_da_nome: string;
};
export type ModificaAssistenza = {
  id: string; assistenza_id: string; evento_id: string; prima: Record<string, string | null>; dopo: Record<string, string | null>;
  fatta: string; annullata: string | null;
};
/** Una correzione dell'assistenza su un evento: solo titolo, data e «nasce da». Nessun predefinito: si manda solo ciò che cambia. */
export const CorrezioneAssistenza = z.object({
  tit: z.string().trim().min(1).max(200).optional(),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  origine_id: z.string().min(1).max(40).nullable().optional(),
}).refine((x) => Object.keys(x).length > 0, 'Niente da cambiare');
export const ChiudiAssistenza = z.object({ nota: z.string().trim().max(500).default('') });

/** Sotto quale passo sta un passo nel percorso (stessa regola dell'app: «nasce da», con le eccezioni di 0042). */
export function staSotto(x: { origine_id: string | null; percorso_id: string | null; percorso_suo?: boolean | number }, per: ReadonlyMap<string, { origine_id: string | null; percorso_suo?: boolean | number }>): string | null {
  if (x.percorso_suo) return null;
  if (!x.percorso_id || !per.has(x.percorso_id)) return x.origine_id;
  let su = x.origine_id;
  for (let i = 0; su && i < 60; i++) { if (su === x.percorso_id) return x.origine_id; const p = per.get(su); su = p && !p.percorso_suo ? p.origine_id : null; }
  return x.percorso_id;
}

/** Gli eventi che stanno nel percorso che parte da `radice` (la radice compresa). */
export function eventiDelPercorso<E extends { id: string; origine_id: string | null; percorso_id: string | null; percorso_suo?: boolean | number }>(eventi: readonly E[], radice: string): Set<string> {
  const per = new Map(eventi.map((e) => [e.id, e]));
  const figli = new Map<string, string[]>();
  for (const e of eventi) { const su = staSotto(e, per); if (su && per.has(su)) figli.set(su, [...(figli.get(su) ?? []), e.id]); }
  const dentro = new Set<string>();
  const giu = (id: string, liv: number) => { if (dentro.has(id) || liv > 12) return; dentro.add(id); for (const f of figli.get(id) ?? []) giu(f, liv + 1); };
  if (per.has(radice)) giu(radice, 0);
  return dentro;
}

/* ------------------------------------------------------------------ sintomo: medicine e decorso (0056, 20/12/2026) */
const GiornoIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data nel formato AAAA-MM-GG');
/** Una medicina presa per un sintomo: una cura già in lista, o una nuova che entra in lista. Dose e periodo sono del sintomo. */
export const NuovoUsoSintomo = z.object({
  farmaco_id: z.string().max(60).nullable(),
  nuova: z.object({ nome: z.string().trim().min(1).max(120), unita: z.string().max(40).default('') }).nullable(),
  dose: z.string().trim().max(100).default(''),
  quanto: z.string().trim().max(100).default(''),
  dal: GiornoIso,
  al: GiornoIso.nullable().default(null),
}).refine((x) => (x.farmaco_id === null) !== (x.nuova === null), 'Scegli una medicina della lista o scrivine una nuova')
  .refine((x) => !x.al || x.al >= x.dal, 'Finisce prima di cominciare');
/** Modifica di una medicina del sintomo: senza predefiniti, si manda solo ciò che cambia. */
export const ModificaUsoSintomo = z.object({ dose: z.string().trim().max(100), quanto: z.string().trim().max(100), dal: GiornoIso, al: GiornoIso.nullable() }).partial();
export const NuovoDecorso = z.object({
  quando: z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/, 'Giorno, e se vuoi l’ora'),
  andamento: z.enum(['meglio', 'uguale', 'peggio', 'finito']),
  fastidio: z.number().int().min(0).max(10).nullable().default(null),
  rimedio: z.string().trim().max(300).default(''),
  nota: z.string().trim().max(1000).default(''),
  prese: z.array(z.string().max(60)).max(10).default([]),
});
export const ModificaDecorso = z.object({
  quando: z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/), fastidio: z.number().int().min(0).max(10).nullable(), rimedio: z.string().trim().max(300), nota: z.string().trim().max(1000),
}).partial();
