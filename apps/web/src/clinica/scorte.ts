/*
 * Conti logistici sulle medicine: scorta residua, giorni di autonomia, dosi
 * previste per un giorno. Sono conti di magazzino, non clinici: nessun calcolo
 * di dosaggio (regola 5). Riprendono la vecchia app (residuo, autonomia, previsteIl).
 */
import type { Dose, Farmaco } from '@quadro/shared';
import { gg, giorno, oggiIso } from './comuni';
import { quandoDopo } from './parole';

const SETT = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];

const SIGLE = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];

/** Lo scalino in vigore in un giorno (l'ultimo con data fino a quel giorno), se c'è. */
export function faseIl(f: Pick<Farmaco, 'fasi'>, iso: string) {
  return f.fasi.filter((x) => x.dal && x.dal <= iso).sort((a, b) => (a.dal < b.dal ? -1 : 1)).at(-1);
}
/** La dose di un giorno: quella dello scalino in vigore, o quella iniziale (programma a scalare, 13/12/2026). */
export function doseIl(f: Pick<Farmaco, 'fasi' | 'dose' | 'freq'>, iso: string) {
  const u = faseIl(f, iso);
  return { dose: u?.dose || f.dose, freq: u?.freq || f.freq, sospesa: Boolean(u?.sospesa), fase: u };
}

/**
 * Il ritmo in vigore in un giorno (0032): quello dell'ultimo cambio fino a quel giorno che lo ha scritto, altrimenti quello
 * della medicina. Così un ritmo nuovo «dal 15/12» vale dal 15/12, e i giorni prima restano come erano.
 */
export function comeIl<F extends Farmaco>(f: F, iso: string = oggiIso()): F {
  const u = f.fasi.filter((x) => x.dal && x.dal <= iso && x.come).sort((a, b) => (a.dal < b.dal ? -1 : 1)).at(-1);
  return u?.come ? { ...f, ...u.come, giorni: u.come.giorni as F['giorni'] } : f;
}

/** Dentro un tratto sospeso temporaneamente (fase con sospesa=true) non ci sono dosi previste. */
function interrottaIl(f: Farmaco, iso: string): boolean {
  return Boolean(faseIl(f, iso)?.sospesa);
}
const giorniFra = (a: string, b: string) => Math.round((+giorno(b)! - +giorno(a)!) / 86_400_000);

/** È un giorno in cui si prende? (le forme di 0027; il «giorno dopo» guarda il calendario dell'altra medicina) */
function giornoSi(f: Farmaco, iso: string, tutti?: Farmaco[], prof = 0): boolean {
  const d = giorno(iso)!;
  if (f.sett && !f.modo && SETT[d.getDay()] !== f.sett.toLowerCase()) return false;
  switch (f.modo) {
    case 'giorni': return f.giorni.includes(SIGLE[d.getDay()]!);
    case 'mese': return d.getDate() === f.giorno_mese;
    case 'ogni': return Boolean(f.ogni && f.dal) && giorniFra(f.dal, iso) % f.ogni! === 0;
    case 'ciclo': { if (!f.dal || !f.ciclo_si || !f.ciclo_no) return false; return giorniFra(f.dal, iso) % (f.ciclo_si + f.ciclo_no) < f.ciclo_si; }
    case 'una_volta': return iso === f.dal;
    case 'dopo': {
      const altra = tutti?.find((x) => x.id === f.dopo_id);
      if (!altra || prof > 3) return false;
      /* 0031: dopo_giorni = 0 insieme (lo stesso giorno), 1 il giorno dopo, … */
      const prima = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (f.dopo_giorni ?? 1));
      return previsteIl(altra, isoDi(prima), tutti, prof + 1).length > 0;
    }
    case 'bisogno': return false;
    default: return true;
  }
}

/** Orari previsti in un giorno (AAAA-MM-GG). `tutti`: le altre medicine, per «il giorno dopo un'altra». */
export function previsteIl(f0: Farmaco, iso: string, tutti?: Farmaco[], prof = 0): string[] {
  const f = comeIl(f0, iso);
  if (f.sospeso || !f.orari.length || f.modo === 'bisogno') return [];
  if (f.dal && iso < f.dal) return [];
  if (f.fine && iso > f.fine) return [];
  /* 0060: legata alle sedute di una terapia: vale solo nei suoi giorni; dopo un rinvio non deciso quei giorni non ci sono */
  if (f.terapia && !f.terapia.finestre.some(([dal, al]) => dal <= iso && iso <= al)) return [];
  if (!giornoSi(f, iso, tutti, prof)) return [];
  if (interrottaIl(f, iso)) return [];
  return f.orari;
}

/** Come si prende, in parole: «lun, mer, ven alle 08:00», «il 1 del mese», «al bisogno, se…». Solo le regole scritte. */
/** I momenti della giornata, con l'orario preimpostato (14/12/2026, mockup Ord2): si salva l'orario, si mostra il momento se coincide. */
export const MOMENTI: [string, string, string][] = [['🌅', 'Mattina', '08:00'], ['🍽️', 'Pranzo', '13:00'], ['🌆', 'Sera', '20:00'], ['🌙', 'Prima di dormire', '22:30']];
const DETTO: Record<string, string> = { '08:00': 'la mattina', '13:00': 'a pranzo', '20:00': 'la sera', '22:30': 'prima di dormire' };
/** «Pranzo (13:00)» per un orario che è un momento, altrimenti l'orario. */
export const nomeOra = (o: string) => { const m = MOMENTI.find((x) => x[2] === o); return m ? `${m[1]} (${o})` : o; };
const orariDetti = (orari: string[]) => orari.map((o) => (DETTO[o] ? `${DETTO[o]} (${o})` : `alle ${o}`)).join(' e ');

/** Legata alle sedute di una terapia: prima quando, poi gli orari. Nei giorni fuori non si prende. */
export function comeSiPrende(f0: Farmaco, tutti: Farmaco[] = [], iso: string = oggiIso()): string {
  const base = ritmoScritto(f0, tutti, iso), x = f0.terapia;
  return x ? `${quandoDopo(x.dopo, x.per, 'ogni seduta')} (${x.nome}): ${base}${x.fermo ? ' · promemoria fermi, da decidere' : ''}` : base;
}
function ritmoScritto(f0: Farmaco, tutti: Farmaco[], iso: string): string {
  const f = comeIl(f0, iso);
  const ore = f.orari.length ? `, ${orariDetti(f.orari)}` : '';
  const nomi: Record<string, string> = { lun: 'lunedì', mar: 'martedì', mer: 'mercoledì', gio: 'giovedì', ven: 'venerdì', sab: 'sabato', dom: 'domenica' };
  switch (f.modo) {
    case 'giorni': if (!f.giorni.length) return `giorni da scegliere${ore}`; return f.giorni.length === 1 ? `ogni settimana, il ${nomi[f.giorni[0]!]}${ore}` : `ogni ${f.giorni.map((g) => nomi[g] ?? g).join(', ')}${ore}`;
    case 'mese': return `una volta al mese, il ${f.giorno_mese}${ore}`;
    case 'ogni': return `ogni ${f.ogni} giorni${ore}`;
    case 'ciclo': return `a cicli: ${f.ciclo_si} giorni sì, ${f.ciclo_no} no${ore}`;
    case 'dopo': { const n = tutti.find((x) => x.id === f.dopo_id)?.nome ?? 'un’altra medicina', g = f.dopo_giorni ?? 1;
      return `${g === 0 ? `insieme a ${n}, gli stessi giorni` : g === 1 ? `il giorno dopo ${n}` : `${g} giorni dopo ${n}`}${ore}`; }
    case 'una_volta': return `una volta sola${f.dal ? `, il ${giorno(f.dal)!.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}` : ''}${ore}`;
    case 'bisogno': return ['al bisogno', f.bisogno_se && (f.bisogno_se.startsWith('se ') ? f.bisogno_se : `se ${f.bisogno_se}`),
      f.bisogno_max && `al massimo ${f.bisogno_max} ${f.bisogno_per === 'settimana' ? 'a settimana' : 'al giorno'}`, f.bisogno_ore && `a ${f.bisogno_ore} ore di distanza`].filter(Boolean).join(', ');
    /* senza modo (dati del vecchio formato o del modulo completo): vale quello che è scritto, mai un «al bisogno» inventato */
    default: return f.freq.trim() ? `${f.freq.trim()}${f.orari.length && f.orari.every((o) => f.freq.includes(o)) ? '' : ore}` : f.sett ? `solo il ${f.sett}${ore}` : f.orari.length ? `ogni giorno${ore}` : 'come si prende non è scritto';
  }
}

/* ------------------------------------------------- unità e quantità (0034, mockup Med2 e Med4) */
/** In cosa si conta una medicina: si chiede una volta, a gruppi, con il passo di − e + adatto. Si salva il plurale. */
export const UNITA: { k: string; uno: string; t: string; s?: string; ico: string; gruppo: string; passo: number }[] = [
  { k: 'compresse', uno: 'compressa', t: 'Compresse', s: 'anche mezze e quarti', ico: '💊', gruppo: 'Da ingoiare', passo: 0.25 },
  { k: 'capsule', uno: 'capsula', t: 'Capsule', ico: '💊', gruppo: 'Da ingoiare', passo: 1 },
  { k: 'bustine', uno: 'bustina', t: 'Bustine', ico: '🧂', gruppo: 'Da ingoiare', passo: 0.5 },
  { k: 'gocce', uno: 'goccia', t: 'Gocce', ico: '💧', gruppo: 'Liquidi', passo: 1 },
  { k: 'ml', uno: 'ml', t: 'Millilitri (ml)', s: 'sciroppi, soluzioni', ico: '🧪', gruppo: 'Liquidi', passo: 0.5 },
  { k: 'flaconcini', uno: 'flaconcino', t: 'Flaconcini', s: 'monodose, da bere', ico: '🧴', gruppo: 'Liquidi', passo: 1 },
  { k: 'misurini', uno: 'misurino', t: 'Misurini o cucchiaini', s: 'come dice il foglietto', ico: '🥄', gruppo: 'Liquidi', passo: 0.5 },
  { k: 'applicazioni', uno: 'applicazione', t: 'Pomate, creme e gel', s: 'si conta ogni volta che si mette', ico: '🧴', gruppo: 'Sulla pelle', passo: 1 },
  { k: 'medicazioni', uno: 'medicazione', t: 'Medicazioni', s: 'garze, bende, disinfettante', ico: '🩹', gruppo: 'Sulla pelle', passo: 1 },
  { k: 'cerotti', uno: 'cerotto', t: 'Cerotti', s: 'con la medicina dentro', ico: '🩹', gruppo: 'Sulla pelle', passo: 1 },
  { k: 'unità', uno: 'unità', t: 'Unità', s: 'per esempio l’insulina', ico: '💉', gruppo: 'Iniezioni', passo: 1 },
  { k: 'fiale', uno: 'fiala', t: 'Fiale o siringhe', ico: '💉', gruppo: 'Iniezioni', passo: 1 },
  { k: 'spruzzi', uno: 'spruzzo', t: 'Spruzzi o inalazioni', s: 'spray e inalatori', ico: '🌬️', gruppo: 'Altro', passo: 1 },
  { k: 'supposte', uno: 'supposta', t: 'Supposte', ico: '💊', gruppo: 'Altro', passo: 1 },
];
/** L'unità di una medicina fra quelle note (anche scritta al singolare o con le maiuscole). */
export const unitaNota = (u: string) => { const x = u.trim().toLowerCase(); return UNITA.find((y) => y.k === x || y.uno === x || (x === 'compressa' && y.k === 'compresse')); };
/** Proposta dal nome della confezione: «gocce orali» → gocce, «soluzione iniettabile» → fiale… Se non si capisce, nessuna. */
export function unitaDalNome(t: string): string | undefined {
  const x = t.toLowerCase();
  const p: [RegExp, string][] = [[/gocc/, 'gocce'], [/compress|cpr\b/, 'compresse'], [/capsul|cps\b/, 'capsule'], [/bustin|granulato|polvere/, 'bustine'],
    [/sciropp|sospensione orale|soluzione orale/, 'ml'], [/flacon/, 'flaconcini'], [/iniett|iniezion|fial|siring|penna/, 'fiale'], [/spray|inalat|aerosol/, 'spruzzi'], [/cerott/, 'cerotti'],
    [/supposte/, 'supposte'], [/garz|bend[ae]|medicazion|disinfett|acqua ossigenata|betadine|connettivina garze/, 'medicazioni'], [/crema|pomata|\bgel\b|unguento|lozione|emulgel/, 'applicazioni'], [/collirio/, 'gocce']];
  return p.find(([r]) => r.test(x))?.[1];
}
/** Che cos'è una cura: dall'unità scritta, altrimenti dal nome e dalla dose. «Medicina» vale anche per pomate, cerotti e medicazioni. */
export const unitaDi = (f: { nome: string; unita: string; dose?: string }) => unitaNota(f.unita) ?? unitaNota(unitaDalNome(`${f.unita} ${f.dose ?? ''}`) ?? '') ?? unitaNota(unitaDalNome(f.nome) ?? '');
export const icoCura = (f: { nome: string; unita: string; dose?: string }) => unitaDi(f)?.ico ?? '💊';
/** Da prendere, sulla pelle, iniezioni, da respirare: l'ordine in cui si cercano in un elenco. */
export const FAMIGLIE = ['Da prendere', 'Sulla pelle', 'Iniezioni', 'Altro'];
export const famigliaCura = (f: { nome: string; unita: string; dose?: string }) => { const g = unitaDi(f)?.gruppo; return g === 'Sulla pelle' || g === 'Iniezioni' || g === 'Altro' ? g : 'Da prendere'; };
/**
 * Le parole di una cura (17/12/2026): una compressa si prende, una pomata si mette, una medicazione si fa. Cambiano solo le parole: domande,
 * ordine e dati sono gli stessi. Senza un indizio chiaro restano quelle delle medicine.
 */
const PAROLE = {
  prende: { si: 'si prende', come: 'Come si prende', perche: 'Perché la prende?', fatta: 'presa', fatte: 'prese', daFare: 'da prendere', gia: 'La prende già da prima', quando: 'come e quando la prende', smesso: 'Ha smesso di prenderla', ancora: 'La prende ancora?', adesso: 'Segna che l’ha presa adesso' },
  mette: { si: 'si mette', come: 'Come si mette', perche: 'A cosa serve?', fatta: 'messa', fatte: 'messe', daFare: 'da mettere', gia: 'La mette già da prima', quando: 'come e quando la mette', smesso: 'Ha smesso di metterla', ancora: 'La mette ancora?', adesso: 'Segna che l’ha messa adesso' },
  fa: { si: 'si fa', come: 'Come si fa', perche: 'A cosa serve?', fatta: 'fatta', fatte: 'fatte', daFare: 'da fare', gia: 'La fa già da prima', quando: 'come e quando la fa', smesso: 'Ha smesso di farla', ancora: 'La fa ancora?', adesso: 'Segna che l’ha fatta adesso' },
};
type Cura = { nome: string; unita: string; dose?: string };
const verbo = (f: Cura) => { const k = unitaDi(f)?.k; return k === 'applicazioni' || k === 'cerotti' ? 'mette' : k === 'medicazioni' ? 'fa' : 'prende'; };
export const paroleCura = (f: Cura) => PAROLE[verbo(f)];
/** «2 prese su 7»; se fra quelle di oggi ci sono anche pomate o medicazioni, «2 segnate su 7». */
export const quanteFatte = (n: number, cure: Cura[]) => { const v = new Set(cure.map(verbo)), p = v.size === 1 ? PAROLE[[...v][0]!] : null; return p ? (n === 1 ? p.fatta : p.fatte) : n === 1 ? 'segnata' : 'segnate'; };
/** Di una pomata non si contano le applicazioni rimaste nel tubetto: la scorta non si chiede (se è già scritta, resta). */
export const siConta = (f: Cura) => unitaDi(f)?.k !== 'applicazioni';
/** Una dose di oggi passata e non segnata è in ritardo, tranne il giorno in cui la cura comincia: chi la inserisce alle 11 non ha saltato quella delle 8. */
export const inRitardo = (f: { dal: string }, oggi: string, ora: string, adesso: string) => f.dal !== oggi && ora < adesso;
/** 0,25 → ¼, 1,5 → 1½ (nell'unità della medicina) */
export const numero = (q: number) => { const i = Math.floor(q), r = Math.round((q - i) * 100) / 100;
  const fr = ({ 0.25: '¼', 0.5: '½', 0.75: '¾' } as Record<number, string>)[r];
  return fr ? `${i ? i : ''}${fr}` : String(Math.round(q * 100) / 100).replace('.', ','); };
/** «½ compressa», «20 gocce», «1 cerotto» */
export function quanto(q: number, unita: string): string {
  const u = unitaNota(unita);
  const nome = u ? (q <= 1 ? u.uno : u.k) : unita;
  return `${numero(q)}${nome ? ` ${nome}` : ''}`;
}
/** Cambiata l'unità, la dose scritta la segue: «1 compressa» → «1 applicazione», «5 mg, 1 compressa» → «5 mg, 1 applicazione». Il numero non si tocca mai; se la parola vecchia non c'è, la dose resta com'è. */
export function doseConUnita(dose: string, da: string, a: string): string {
  const v = unitaNota(da), n = unitaNota(a); if (!v || !n || v.k === n.k) return dose;
  return dose.replace(new RegExp(`(?<![\\p{L}])(${v.k}|${v.uno})(?![\\p{L}])`, 'giu'), (x: string, _g: string, i: number) => { const q = /(\d+(?:[.,]\d+)?)\s*$/.exec(dose.slice(0, i)); return (q ? Number(q[1]!.replace(',', '.')) > 1 : x.toLowerCase() === v.k && v.k !== v.uno) ? n.k : n.uno; });
}
/** Quanto si prende a un orario in un giorno (dal cambio in vigore, o dalla medicina); null se non è scritto per orario. */
export function quantitaIl(f0: Farmaco, iso: string, ora: string): number | null {
  const f = comeIl(f0, iso);
  const q = f.quantita?.[ora];
  return typeof q === 'number' ? q : null;
}
/** La dose da mostrare per un orario: la quantità di quell'orario, altrimenti la dose scritta. */
export function doseAllOra(f: Farmaco, iso: string, ora: string): string {
  const q = quantitaIl(f, iso, ora);
  return q !== null ? quanto(q, f.unita) : doseIl(f, iso).dose;
}
/** In parole, momenti e quantità: «20 gocce la mattina, 30 la sera»; «1 compressa la mattina e la sera» se uguali. */
export function doseInParole(orari: string[], q: Record<string, number>, unita: string): string {
  const conQ = orari.filter((o) => typeof q[o] === 'number');
  if (!conQ.length) return '';
  const quando = (o: string) => DETTO[o] ?? `alle ${o}`;
  const uguali = conQ.every((o) => q[o] === q[conQ[0]!]);
  if (uguali) return `${quanto(q[conQ[0]!]!, unita)} ${conQ.map(quando).join(' e ')}`;
  return conQ.map((o, i) => `${i === 0 ? quanto(q[o]!, unita) : numero(q[o]!)} ${quando(o)}`).join(', ');
}

export function isoDi(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function giorniIndietro(n: number): string[] {
  const out: string[] = [];
  const o = giorno(oggiIso())!;
  for (let k = n; k >= 0; k--) out.push(isoDi(new Date(o.getFullYear(), o.getMonth(), o.getDate() - k)));
  return out;
}

/** Dosi previste negli ultimi `giorni` giorni, oggi solo fino all'ora attuale. */
export function dosiPreviste(farmaci: Farmaco[], giorni: number): number {
  const adesso = new Date().toTimeString().slice(0, 5);
  const oggi = oggiIso();
  let n = 0;
  for (const iso of giorniIndietro(giorni)) for (const f of farmaci) n += previsteIl(f, iso, farmaci).filter((o) => iso !== oggi || o <= adesso).length;
  return n;
}

export function residuo(f: Farmaco, dosi: Dose[]): number | null {
  if (f.scorta_quantita === null || !f.scorta_data) return null;
  /* 0034: ogni dose segnata consuma la sua quantità (1 se non è scritta per orario) */
  const usate = dosi.filter((x) => x.farmaco_id === f.id && x.giorno >= f.scorta_data).reduce((n, x) => n + (quantitaIl(f, x.giorno, x.slot) ?? 1), 0);
  return Math.max(0, Math.round((f.scorta_quantita - usate) * 100) / 100);
}

/** Giorni di autonomia della scorta (null se la scorta non è indicata). */
export function autonomia(f: Farmaco, dosi: Dose[]): number | null {
  const r = residuo(f, dosi);
  if (r === null) return null;
  /* legata a sedute che possono cambiare giorno: per quanto basta non si dice */
  if (f.terapia) return null;
  if (!f.orari.length || f.modo === 'bisogno') {
    const usi = dosi.filter((x) => x.farmaco_id === f.id && gg(x.giorno) >= -30).length;
    return usi ? Math.round((r / usi) * 30) : null;
  }
  const alGiorno = (iso: string, orari: string[]) => orari.reduce((n, o) => n + (quantitaIl(f, iso, o) ?? 1), 0);
  if (!f.modo && !f.sett && !f.fasi.some((x) => x.come)) return Math.round(r / alGiorno(oggiIso(), f.orari));
  /* calendari non quotidiani: si contano le dosi dei prossimi giorni finché bastano (al massimo un anno) */
  const o = giorno(oggiIso())!;
  let resto = r;
  for (let k = 0; k < 366; k++) {
    const iso = isoDi(new Date(o.getFullYear(), o.getMonth(), o.getDate() + k));
    resto -= alGiorno(iso, previsteIl(f, iso));
    if (resto < 0) return k;
  }
  return 366;
}
