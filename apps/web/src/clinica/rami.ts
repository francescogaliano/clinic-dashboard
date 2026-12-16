/*
 * Come si divide la linea di un percorso (16/12/2026, canvas BR1–BR8). Logica pura: prove in test/rami.test.ts.
 * Sulla linea sta la strada che porta al prossimo passo (o, se non c'è niente in programma, all'ultimo); tutto il resto esce di
 * lato, dalla fermata che l'ha chiesto. Se una visita nasce anche da un passo del ramo, il ramo rientra lì.
 */
export type PassoR = { id: string; /** sotto quale passo sta (null = è l'inizio) */ su: string | null; /** nasce anche da */ anche: string[]; data: string; futuro: boolean; visita: boolean };
export type Ramo = { da: string; passi: string[]; /** la fermata della linea che guarda anche questi risultati */ rientra: string | null };

export function dividi(tutti: PassoR[]): { linea: string[]; rami: Ramo[] } {
  if (!tutti.length) return { linea: [], rami: [] };
  const per = new Map(tutti.map((p) => [p.id, p]));
  const ord = (a: PassoR, b: PassoR) => Number(a.futuro) - Number(b.futuro) || (a.data < b.data ? -1 : a.data > b.data ? 1 : 0);
  /* un passo che qui nasce solo «anche» (un esame chiesto da due medici) sta sotto quella fermata */
  const su = (p: PassoR) => [p.su, ...p.anche].find((x): x is string => Boolean(x && x !== p.id && per.has(x))) ?? null;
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
  for (const p of tutti) if (!su(p) || (p.futuro && su(p) === arrivo)) strada.add(p.id);
  const linea = [...strada].map((id) => per.get(id)!).sort(ord).map((p) => p.id);
  /* i rami: chi non ha seguito dalla stessa fermata sta in un ramo solo (chiesti insieme); chi ne ha, nel suo */
  const giu = (p: PassoR, visto: Set<string>): PassoR[] => (visto.has(p.id) ? [] : (visto.add(p.id), [p, ...(figli.get(p.id) ?? []).flatMap((f) => giu(f, visto))]));
  const rami: Ramo[] = [], messi = new Set(strada);
  const rientro = (ids: string[]) => linea.find((id) => per.get(id)!.anche.some((x) => ids.includes(x)) || ids.includes(per.get(id)!.su ?? '')) ?? null;
  for (const da of [...linea].reverse()) {
    const fuori = (figli.get(da) ?? []).filter((f) => !messi.has(f.id));
    const foglie: PassoR[] = [];
    for (const f of fuori) { const l = giu(f, messi).sort(ord); if (l.length > 1) { const ids = l.map((x) => x.id); rami.push({ da, passi: ids, rientra: rientro(ids) }); } else foglie.push(...l); }
    /* fra chi non ha seguito, chi è stato guardato da una visita rientra; gli altri no: sono due rami */
    const con = new Map<string | null, string[]>();
    for (const f of foglie.sort(ord)) { const r = rientro([f.id]); con.set(r, [...(con.get(r) ?? []), f.id]); }
    for (const [r, ids] of con) rami.push({ da, passi: ids, rientra: r });
  }
  /* se i dati fossero rovinati (un giro senza inizio) il passo sta sulla linea: niente sparisce mai */
  const persi = tutti.filter((p) => !messi.has(p.id));
  return { linea: persi.length ? [...linea.map((id) => per.get(id)!), ...persi].sort(ord).map((p) => p.id) : linea, rami };
}
