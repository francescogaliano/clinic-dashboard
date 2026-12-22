/*
 * Le terapie a cicli che si fanno in ospedale (0060, 21/12/2026; doc 40, mockup TC1–TC7): chemioterapia, immunoterapia,
 * radioterapia, infusioni. Qui i contratti e i conti sul calendario, uguali per l'app e per il server.
 * Regola 5: lo schema si ricopia dalla lettera. Nessuna dose calcolata, nessun giudizio su esami, sintomi o sedute.
 */
import { z } from 'zod';

const Giorno = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data nel formato AAAA-MM-GG');
const Ora = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/, 'Orario nel formato HH:MM');
const T = (n: number) => z.string().trim().max(n);

export const GENERI_TERAPIA = ['chemio', 'immuno', 'radio', 'infusione', 'altro'] as const;
export const NOMI_GENERE_TERAPIA: Record<(typeof GENERI_TERAPIA)[number], string> = { chemio: 'Chemioterapia', immuno: 'Immunoterapia', radio: 'Radioterapia', infusione: 'Infusione', altro: 'Terapia in ospedale' };
export const RITMI_TERAPIA = ['ogni', 'giorni', 'feriali', 'volta'] as const;
/** Cosa succede ai cicli dopo, quando uno si sposta. */
export const SUCCESSIVI = ['contano', 'restano', 'non_so'] as const;
export const ESITI_SCELTA = ['da_decidere', 'chiedere', 'resta', 'distanza', 'giorno', 'non_serve', 'vale', 'rifare'] as const;
export type EsitoScelta = (typeof ESITI_SCELTA)[number];
export const APERTE: readonly EsitoScelta[] = ['da_decidere', 'chiedere'];

const Prima = z.object({ tit: T(200).min(1, 'Scrivi cosa si fa prima'), tipo: z.enum(['esame', 'altro']).default('esame'), giorni: z.number().int().min(0).max(60) });
const Giorni = z.array(z.number().int().min(1).max(366)).max(14).refine((g) => g.every((x, i) => i === 0 || x > g[i - 1]!), 'I giorni del ciclo vanno in ordine, senza ripetersi');

const Campi = z.object({
  nome: T(120).min(1, 'Serve il nome della terapia'),
  genere: z.enum(GENERI_TERAPIA),
  farmaci: T(1000),
  ritmo: z.enum(RITMI_TERAPIA),
  ogni: z.number().int().min(2).max(366).nullable(),
  giorni: Giorni,
  cicli: z.number().int().min(1).max(99).nullable(),
  sedute: z.enum(['prossima', 'tutte']),
  ora: Ora, dove: T(200), accompagna: T(200),
  medico_id: z.string().max(60).nullable(), origine_id: z.string().max(60).nullable(),
  note: T(2000),
});
const ritmoIntero = (x: { ritmo?: string | undefined; ogni?: number | null | undefined; giorni?: number[] | undefined }) =>
  !(x.ritmo === 'ogni' || x.ritmo === 'giorni') || Boolean(x.ogni) && (x.ritmo !== 'giorni' || Boolean(x.giorni?.length) && x.giorni!.at(-1)! <= x.ogni!);
const ERR_RITMO = 'Manca ogni quanti giorni comincia un ciclo, o i giorni in cui si fa';

/** Quante sedute può avere una terapia, e quanti impegni può mettere in agenda in un colpo: larghi per una cura vera. */
export const MAX_SEDUTE = 150, MAX_IMPEGNI_TERAPIA = 300;
const quante = (x: { ritmo?: string | undefined; giorni?: number[] | undefined; cicli?: number | null | undefined }) => (x.cicli ?? 1) * (x.ritmo === 'giorni' ? x.giorni?.length ?? 1 : 1);
export const troppeSedute = (x: Parameters<typeof quante>[0]) => quante(x) > MAX_SEDUTE;
const ERR_SEDUTE = `Sono troppe sedute: al massimo ${MAX_SEDUTE}. Controlla quanti cicli sono e in quali giorni`;

export const NuovaTerapia = Campi.extend({
  farmaci: Campi.shape.farmaci.default(''), ogni: Campi.shape.ogni.default(null), giorni: Giorni.default([]), cicli: Campi.shape.cicli.default(null),
  sedute: Campi.shape.sedute.default('prossima'), ora: Ora.default(''), dove: Campi.shape.dove.default(''), accompagna: Campi.shape.accompagna.default(''),
  medico_id: Campi.shape.medico_id.default(null), origine_id: Campi.shape.origine_id.default(null), note: Campi.shape.note.default(''),
  dal: Giorno.nullable().default(null),
  /** quante sedute sono già state fatte: entrano nell'archivio con il giorno dello schema, da correggere se serve */
  gia_fatte: z.number().int().min(0).max(99).default(0),
  prima: z.array(Prima).max(6).default([]),
  medicine: z.array(z.object({ farmaco_id: z.string().max(60), dopo: z.number().int().min(-14).max(60), per: z.number().int().min(1).max(60) })).max(10).default([]),
}).refine(ritmoIntero, ERR_RITMO).refine((x) => !x.gia_fatte || x.dal, 'Per segnare le sedute già fatte serve il primo giorno')
  .refine((x) => !troppeSedute(x), ERR_SEDUTE)
  .refine((x) => x.sedute !== 'tutte' || quante(x) * (1 + x.prima.length) <= MAX_IMPEGNI_TERAPIA, 'Sono troppi impegni in una volta: metti in agenda solo la prossima seduta');
export type NuovaTerapia = z.input<typeof NuovaTerapia>;
/** Senza predefiniti: si manda solo ciò che cambia. */
export const ModificaTerapia = Campi.partial().refine((m) => Object.keys(m).length > 0, 'Niente da cambiare');
export type ModificaTerapia = z.input<typeof ModificaTerapia>;
export const NuovaPrima = Prima;
export const NuovaMedicinaTerapia = z.object({ farmaco_id: z.string().max(60), dopo: z.number().int().min(-14).max(60), per: z.number().int().min(1).max(60) });

export const DecidiScelta = z.object({ esito: z.enum(ESITI_SCELTA), dal: Giorno.nullable().default(null) }).refine((x) => x.esito !== 'giorno' || x.dal, 'Scegli il giorno');
/** Un giorno nuovo per una seduta (rinvio, o la prossima che entra in agenda). `data: null` = non lo so ancora. */
export const SpostaSeduta = z.object({
  data: Giorno.nullable(), ora: Ora.default(''),
  successivi: z.enum(SUCCESSIVI).nullable().default(null),
  scelte: z.array(z.object({ cosa: z.enum(['medicina', 'impegno', 'accompagna']), id: z.string().max(60).default(''), esito: z.enum(ESITI_SCELTA), dal: Giorno.nullable().default(null) })).max(30).default([]),
}).refine((x) => x.data || x.successivi !== 'contano', 'Senza il giorno nuovo i cicli dopo non si possono contare');
export type SpostaSeduta = z.input<typeof SpostaSeduta>;
export const FineTerapia = z.object({ il: Giorno, nota: T(500).default('') });

export const Scelta = z.object({
  id: z.string(), cosa: z.enum(['medicina', 'impegno', 'accompagna']), farmaco_id: z.string().nullable(), scadenza_id: z.string().nullable(),
  era: z.string().nullable(), fissato: z.boolean(), distanza: z.number(), esito: z.enum(ESITI_SCELTA), dal: z.string().nullable(),
});
export type Scelta = z.infer<typeof Scelta>;
/** prevista: solo una previsione; in_agenda: c'è l'impegno (con o senza giorno); saltata: segnata «non si farà». */
export const Seduta = z.object({
  id: z.string(), ciclo: z.number(), giorno: z.number(), data: z.string().nullable(), stato: z.enum(['prevista', 'in_agenda', 'fatta', 'saltata']),
  scadenza_id: z.string().nullable(), evento_id: z.string().nullable(), scelte: z.array(Scelta),
});
export type Seduta = z.infer<typeof Seduta>;
export const Terapia = Campi.extend({
  id: z.string(), dal: z.string().nullable(), finita: z.string().nullable(), finita_nota: z.string(),
  prima: z.array(z.object({ id: z.string(), tit: z.string(), tipo: z.enum(['esame', 'altro']), giorni: z.number() })),
  medicine: z.array(z.object({ id: z.string(), farmaco_id: z.string(), dopo: z.number(), per: z.number() })),
  lista: z.array(Seduta),
});
export type Terapia = z.infer<typeof Terapia>;

/* ------------------------------------------------------------------ calendario (puro) */
const tempo = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
export const aggiungiGiorni = (iso: string, n: number) => new Date(tempo(iso) + n * 86_400_000).toISOString().slice(0, 10);
export const giorniTra = (a: string, b: string) => Math.round((tempo(b) - tempo(a)) / 86_400_000);
const feriale = (iso: string) => { const g = new Date(tempo(iso)).getUTCDay(); return g !== 0 && g !== 6; };
/** Il primo giorno feriale da `iso` in poi. */
const daFeriale = (iso: string) => { let x = iso; while (!feriale(x)) x = aggiungiGiorni(x, 1); return x; };

export type Schema = Pick<Terapia, 'ritmo' | 'ogni' | 'giorni' | 'cicli'>;
/**
 * Le sedute previste dallo schema, dal ciclo `da` (il cui giorno 1 è `dal`) fino all'ultimo. Se non si sa quanti cicli sono,
 * solo quello: il successivo nasce quando tocca a lui. «Di volta in volta»: solo la prima ha un giorno.
 */
export function calendario(s: Schema, dal: string | null, da = 1): { ciclo: number; giorno: number; data: string | null }[] {
  const ultimo = Math.max(da, s.cicli ?? da), out: { ciclo: number; giorno: number; data: string | null }[] = [];
  let f = dal && s.ritmo === 'feriali' ? daFeriale(dal) : dal;
  for (let c = da; c <= ultimo; c++) {
    if (s.ritmo === 'feriali') { out.push({ ciclo: c, giorno: 1, data: f }); if (f) f = daFeriale(aggiungiGiorni(f, 1)); }
    else if (s.ritmo === 'volta') out.push({ ciclo: c, giorno: 1, data: c === da ? dal : null });
    else for (const g of s.ritmo === 'giorni' ? s.giorni : [1]) out.push({ ciclo: c, giorno: g, data: dal ? aggiungiGiorni(dal, (c - da) * s.ogni! + g - 1) : null });
  }
  return out;
}

/** In fila: ciclo, poi giorno del ciclo. */
export const inOrdine = (a: { ciclo: number; giorno: number }, b: { ciclo: number; giorno: number }) => a.ciclo - b.ciclo || a.giorno - b.giorno;
export const aperta = (s: Seduta) => s.stato === 'prevista' || s.stato === 'in_agenda';
/** La prossima seduta: la prima non ancora fatta né saltata. */
export const prossimaSeduta = (t: Terapia) => (t.finita ? undefined : [...t.lista].sort(inOrdine).find(aperta));
/** Le cose rimaste da decidere dopo un rinvio (anche «lo chiedo»), dell'ultima seduta fatta in poi. */
export function daDecidere(t: Terapia): { s: Seduta; x: Scelta }[] {
  if (t.finita) return [];
  const l = [...t.lista].sort(inOrdine), ultima = l.map((s) => s.stato).lastIndexOf('fatta');
  return l.flatMap((s, i) => (i < ultima ? [] : s.scelte.filter((x) => APERTE.includes(x.esito)).map((x) => ({ s, x }))));
}
/** «Chemioterapia, ciclo 3», «ciclo 3, giorno 8», «Radioterapia, seduta 12». */
export const nomeSeduta = (t: Pick<Terapia, 'ritmo'>, s: { ciclo: number; giorno: number }) => `${t.ritmo === 'feriali' ? 'seduta' : 'ciclo'} ${s.ciclo}${t.ritmo === 'giorni' ? `, giorno ${s.giorno}` : ''}`;

/**
 * I giorni in cui si prende una medicina legata alle sedute, a tratti [dal, al]. Valgono le sedute fatte e quelle in agenda con un
 * giorno, mai le previsioni. Dopo un rinvio vale quello che si è deciso; finché non si è deciso, quel tratto non c'è (`fermo`).
 */
export function finestreMedicina(t: Terapia, farmacoId: string): { finestre: [string, string][]; fermo: boolean } {
  const m = t.medicine.find((x) => x.farmaco_id === farmacoId);
  if (!m) return { finestre: [], fermo: false };
  const finestre: [string, string][] = [];
  for (const s of t.lista) {
    if (!(s.stato === 'fatta' || s.stato === 'in_agenda')) continue;
    const x = s.scelte.find((y) => y.farmaco_id === farmacoId);
    const dal = x ? (['resta', 'distanza', 'giorno'].includes(x.esito) ? x.dal : null) : s.data ? aggiungiGiorni(s.data, m.dopo) : null;
    if (dal) finestre.push([dal, aggiungiGiorni(dal, m.per - 1)]);
  }
  return { finestre: finestre.sort((a, b) => (a[0] < b[0] ? -1 : 1)), fermo: daDecidere(t).some(({ x }) => x.farmaco_id === farmacoId) };
}

/**
 * Che giorno del ciclo era un giorno (il giorno della seduta è il giorno 1). Solo un conto sul calendario: serve per raccontarlo
 * al medico, non dice da cosa dipende un sintomo. Oltre la durata scritta di un ciclo (o 60 giorni) non si conta più.
 */
export function giornoDelCiclo(t: Terapia, iso: string): { ciclo: number; giorno: number } | null {
  if (t.ritmo === 'feriali') return null;
  const inizi = t.lista.filter((s) => s.stato === 'fatta' && s.data && s.data <= iso).filter((s) => s.giorno === Math.min(...t.lista.filter((y) => y.ciclo === s.ciclo).map((y) => y.giorno)));
  const s = inizi.sort((a, b) => (a.data! < b.data! ? 1 : -1))[0];
  if (!s) return null;
  const n = giorniTra(s.data!, iso) + 1, ultimo = !t.lista.some((x) => x.ciclo > s.ciclo && x.stato !== 'saltata') || t.finita;
  return n > (ultimo ? t.ogni ?? 30 : 60) ? null : { ciclo: s.ciclo, giorno: n };
}
/** Come si legge lo schema: «6 cicli, uno ogni 21 giorni». */
export function schemaInParole(t: Schema): string {
  const n = t.cicli;
  if (t.ritmo === 'feriali') return `${n ? `${n} sedute` : 'sedute'}, tutti i giorni feriali`;
  const c = n ? `${n} ${n === 1 ? 'ciclo' : 'cicli'}` : 'cicli';
  if (t.ritmo === 'volta') return `${c}, il giorno si decide di volta in volta`;
  return t.ritmo === 'giorni' ? `${c} di ${t.ogni} giorni, si fa i giorni ${t.giorni.join(' e ')}` : `${c}, uno ogni ${t.ogni} giorni`;
}
