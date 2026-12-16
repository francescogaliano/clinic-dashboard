/*
 * Come si divide la linea di un percorso (16/12/2026, canvas BR1–BR8). Logica pura: prove in test/rami.test.ts.
 * Sulla linea sta la strada che porta al prossimo passo (o, se non c'è niente in programma, all'ultimo); tutto il resto esce di
 * lato, dalla fermata che l'ha chiesto. Se una visita nasce anche da un passo del ramo, il ramo rientra lì.
 */
export type PassoR = { id: string; /** sotto quale passo sta (null = è l'inizio) */ su: string | null; /** nasce anche da */ anche: string[]; data: string; futuro: boolean; visita: boolean };
export type Ramo = { da: string; passi: string[];
  /** da quale passo nasce ognuno: la fermata `da`, o un altro passo del ramo. Il disegno segue questo, mai l'ordine in fila */
  su: Record<string, string>;
  /** chi del ramo confluisce in quale fermata della linea */
  entrano: { da: string; in: string }[];
  /** la prima fermata della linea che guarda questi risultati */ rientra: string | null };

/** Le cose che un impegno prepara: la prima, e le altre (0046). */
export const servePer = (a: { per_id: string | null; anche_per: string[] }) => [...(a.per_id ? [a.per_id] : []), ...a.anche_per];

export function dividi(tutti: PassoR[]): { linea: string[]; rami: Ramo[] } {
  if (!tutti.length) return { linea: [], rami: [] };
  const per = new Map(tutti.map((p) => [p.id, p]));
  const ord = (a: PassoR, b: PassoR) => Number(a.futuro) - Number(b.futuro) || (a.data < b.data ? -1 : a.data > b.data ? 1 : 0);
  /* un passo che qui nasce solo «anche» (un esame chiesto da due medici) sta sotto quella fermata */
  const su = (p: PassoR) => {
    const o = [...new Set([p.su, ...p.anche])].filter((x): x is string => Boolean(x && x !== p.id && per.has(x)));
    /* nato da più passi chiesti insieme: sta sotto chi li ha chiesti, e loro fanno il giro e rientrano */
    /* se fra le origini c'è una visita, la strada passa da lei: gli esami le stanno accanto */
    const v = o.length > 1 ? o.filter((x) => per.get(x)!.visita && x !== p.id).sort((x, y) => per.get(y)!.data.localeCompare(per.get(x)!.data))[0] : undefined;
    if (v && v !== per.get(o[0]!)!.su && o.every((x) => x === v || per.get(x)!.su === v || per.get(x)!.su === per.get(v)!.su)) return v;
    const g = o.length > 1 ? per.get(o[0]!)!.su : null;
    /* uno solo in mezzo (visita, esame, controllo): una linea sola, passando da lui */
    if (o.length === 2 && per.get(o[1]!)!.su === o[0] && (p.futuro || !per.get(o[1]!)!.futuro)) return o[1]!;
    return g && g !== p.id && per.has(g) && o.every((x) => per.get(x)!.su === g && per.get(x)!.data <= p.data) ? g : o[0] ?? null;
  };
  const figli = new Map<string, PassoR[]>();
  for (const p of tutti) { const s = su(p); if (s) figli.set(s, [...(figli.get(s) ?? []), p].sort(ord)); }
  const catena = (id: string | null): string[] => { const c: string[] = []; while (id && !c.includes(id)) { c.unshift(id); id = su(per.get(id)!); } return c; };
  const fatti = tutti.filter((p) => !p.futuro).sort(ord), aperti = tutti.filter((p) => p.futuro).sort(ord);
  /* dove arriva la strada fatta: la fermata da cui nasce il prossimo passo, o una visita venuta dopo, che ha portato avanti le cose */
  let arrivo = aperti[0] ? su(aperti[0]) : null;
  const visita = fatti.filter((p) => p.visita).at(-1);
  if (visita && (!arrivo || (visita.data > per.get(arrivo)!.data && catena(visita.id).length >= catena(arrivo).length))) arrivo = visita.id;
  arrivo ??= fatti.at(-1)?.id ?? null;
  /* se da lì non c'è niente da fare, la linea continua con ciò che è già venuto dopo */
  const visti = new Set<string>();
  const ultimaGiu = (id: string): string => [per.get(id)!.data, ...(figli.get(id) ?? []).filter((f) => !f.futuro && !visti.has(f.id)).map((f) => { visti.add(f.id); return ultimaGiu(f.id); })].sort().at(-1)!;
  for (let i = 0; arrivo && i < 60; i++) {
    const f: PassoR[] = figli.get(arrivo) ?? [];
    if (f.some((x) => x.futuro)) break;
    const avanti: PassoR | undefined = f.filter((x) => !x.futuro).map((x) => { visti.clear(); return { x, d: ultimaGiu(x.id) }; }).sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0))[0]?.x;
    if (!avanti) break;
    arrivo = avanti.id;
  }
  const strada = new Set(catena(arrivo));
  /* più cose da fare che preparano lo stesso passo: escono insieme e rientrano lì */
  const prepara = new Set(aperti.filter((p) => p.anche.length > 1).flatMap((p) => p.anche));
  for (const p of tutti) if (!su(p) || (p.futuro && su(p) === arrivo && !prepara.has(p.id))) strada.add(p.id);
  /* una cosa da fare in cui confluiscono degli esami sta sulla linea anche se la storia è già andata avanti: se no il filo si perde */
  for (const p of aperti) { const s = su(p); if (s && strada.has(s) && p.anche.some((x) => x !== s && per.has(x)) && !prepara.has(p.id)) strada.add(p.id); }
  for (let n = -1; n !== strada.size;) { n = strada.size; for (const p of aperti) { const s = su(p); if (s && strada.has(s) && per.get(s)!.futuro) strada.add(p.id); } }
  const linea = [...strada].map((id) => per.get(id)!).sort(ord).map((p) => p.id);
  /* i rami: chi non ha seguito dalla stessa fermata sta in un ramo solo (chiesti insieme); chi ne ha, nel suo */
  const giu = (p: PassoR, visto: Set<string>): PassoR[] => (visto.has(p.id) ? [] : (visto.add(p.id), [p, ...(figli.get(p.id) ?? []).flatMap((f) => giu(f, visto))]));
  const rami: Ramo[] = [], messi = new Set(strada);
  const confluenze = (ids: string[]) => linea.flatMap((t) => ids.filter((id) => per.get(t)!.anche.includes(id) || per.get(t)!.su === id).map((id) => ({ da: id, in: t })));
  const rientro = (ids: string[]) => confluenze(ids)[0]?.in ?? null;
  const ramo = (da: string, ids: string[]): Ramo => ({ da, passi: ids, su: Object.fromEntries(ids.map((id) => [id, su(per.get(id)!) ?? da])), entrano: confluenze(ids), rientra: rientro(ids) });
  for (const da of [...linea].reverse()) {
    const fuori = (figli.get(da) ?? []).filter((f) => !messi.has(f.id));
    const foglie: PassoR[] = [];
    for (const f of fuori) { const l = giu(f, messi).sort(ord); if (l.length > 1) { const ids = l.map((x) => x.id); rami.push(ramo(da, ids)); } else foglie.push(...l); }
    /* fra chi non ha seguito, chi è stato guardato da una visita rientra; gli altri no: sono due rami */
    const con = new Map<string | null, string[]>();
    for (const f of foglie.sort(ord)) { const r = rientro([f.id]); con.set(r, [...(con.get(r) ?? []), f.id]); }
    for (const [, ids] of con) rami.push(ramo(da, ids));
  }
  /* se i dati fossero rovinati (un giro senza inizio) il passo sta sulla linea: niente sparisce mai */
  const persi = tutti.filter((p) => !messi.has(p.id));
  return { linea: persi.length ? [...linea.map((id) => per.get(id)!), ...persi].sort(ord).map((p) => p.id) : linea, rami };
}
