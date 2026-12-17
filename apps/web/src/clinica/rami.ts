/*
 * Il disegno di un percorso (16/12/2026, canvas SC1–SC12). Logica pura: prove in test/rami.test.ts.
 * Cinque regole, uguali per tutti i casi:
 *  1. sulla linea stanno solo le tappe (visite, telefonate col medico, ricoveri, interventi); gli esami stanno sempre sotto;
 *  2. ogni esame scende da chi l'ha chiesto e risale in chi l'ha guardato, sempre verso destra;
 *  3. se nessuno l'ha guardato, la sua linea si ferma lì;
 *  4. «oggi» vale per tutte le righe: a sinistra il fatto, a destra il da fare;
 *  5. gli esami chiesti insieme stanno uno sotto l'altro, al massimo quattro righe per tappa, poi «+N».
 * Colonne = tempo, righe = esami alla pari. Un binario non passa mai dietro una fermata che non c'entra: se serve, gira intorno.
 */
export type PassoR = { id: string; /** sotto quale passo sta (null = è l'inizio) */ su: string | null; /** nasce anche da */ anche: string[]; data: string; futuro: boolean;
  /** una tappa sta sulla linea, un esame sotto */ tappa: boolean; /** la prima area: una visita di un altro specialista, chiesta di lato, sta sotto */ area?: string | undefined };

/** Le cose che un impegno prepara: la prima, e le altre (0046). */
export const servePer = (a: { per_id: string | null; anche_per: string[] }) => [...(a.per_id ? [a.per_id] : []), ...a.anche_per];

export type Nodo = { id: string; futuro: boolean; /** sta sulla linea */ linea: boolean; /** chi l'ha chiesto (più d'uno se due medici) */ da: string[]; /** chi l'ha guardato, o lo aspetta */ a: string[];
  /** un gruppo «+N»: quali passi raccoglie */ altri?: string[] };

/** Chi sta sulla linea, chi sotto, da dove viene e dove va. Nessun passo si perde, anche con dati rovinati. */
export function dividi(tutti: PassoR[]): Nodo[] {
  const per = new Map(tutti.map((p) => [p.id, p]));
  const ord = (a: PassoR, b: PassoR) => Number(a.futuro) - Number(b.futuro) || (a.data < b.data ? -1 : a.data > b.data ? 1 : 0);
  const origini = (p: PassoR) => [...new Set([p.su, ...p.anche])].filter((x): x is string => Boolean(x && x !== p.id && per.has(x)));
  /* l'area di chi ha chiesto, contro l'area della visita: il cardiologo che manda dall'oculista e poi guarda il risultato */
  const diLato = new Set(tutti.filter((s) => s.tappa && s.area && tutti.some((t) => {
    if (!t.tappa || t.id === s.id || !t.area || t.area === s.area) return false;
    const o = origini(t); if (!o.includes(s.id)) return false;
    const chiede = origini(s).filter((x) => per.get(x)!.tappa && per.get(x)!.area === t.area);
    return chiede.some((c) => o.includes(c) || o.some((x) => x !== s.id && origini(per.get(x)!).includes(c)));
  })).map((s) => s.id));
  const ordinati = [...tutti].sort(ord), inizio = ordinati[0];
  /* il percorso può cominciare da un esame: allora è lui la prima fermata */
  const linea = new Set(ordinati.filter((p) => (p.tappa && !diLato.has(p.id)) || (p === inizio && !origini(p).length)).map((p) => p.id));
  /* chi l'ha chiesto deve venire prima, senza giri: se i dati dicono altro, il passo resta ma senza quel filo */
  const da = new Map<string, string[]>(), posto = new Map(ordinati.map((p, i) => [p.id, i]));
  const risale = (id: string, cerca: string, visti = new Set<string>()): boolean => id === cerca || (!visti.has(id) && (visti.add(id), (da.get(id) ?? []).some((x) => risale(x, cerca, visti))));
  const ramo = (id: string): number => (linea.has(id) ? posto.get(id)! : Math.max(-1, ...(da.get(id) ?? []).map(ramo)));
  for (const p of ordinati) {
    if (linea.has(p.id)) { da.set(p.id, []); continue; }
    const o = origini(p).filter((x) => !(per.get(x)!.futuro && !p.futuro) && !risale(x, p.id) && (!linea.has(x) || posto.get(x)! < posto.get(p.id)! || per.get(x)!.data <= p.data));
    /* se nasce da un esame e anche da chi ha chiesto quell'esame, basta l'esame */
    da.set(p.id, o.filter((x) => !o.some((y) => y !== x && risale(y, x))));
  }
  const lin = ordinati.filter((p) => linea.has(p.id));
  return ordinati.map((p) => ({ id: p.id, futuro: p.futuro, linea: linea.has(p.id), da: da.get(p.id)!,
    a: linea.has(p.id) ? [] : lin.filter((t) => origini(t).includes(p.id) && !(p.futuro && !t.futuro) && posto.get(t.id)! > ramo(p.id)).map((t) => t.id) }));
}

export type Tratto = { k: string; /** tratteggiato: da fare */ f: boolean; d: string; tenue?: boolean;
  /** per le prove: i punti per cui passa e le fermate che unisce */ punti: [number, number][]; di: string[] };
export type Disegno = { w: number; h: number; posti: (Nodo & { x: number; y: number })[]; tratti: Tratto[]; oggi: number; /** fermate vecchie raccolte in «…N» */ prima: number; /** e in fondo in «+N» */ dopo: number; riga: number };

const ALTA = 46, RIGA = 32, R = 8;

/** Mette le fermate al loro posto e calcola i binari, per la larghezza che c'è. `primo` = il prossimo passo: non finisce mai in «+N». */
export function disponi(tutti: Nodo[], largo: number, opz: { primo?: string | undefined; aperto?: boolean; piu?: boolean } = {}): Disegno {
  const fine = largo - (opz.piu === false ? 22 : 62);   // il posto del ＋ in fondo
  let nodi = tutti.map((n) => ({ ...n })), prima = 0, dopo = 0;
  const togli = (id: string) => { const giu = new Set([id]); for (const n of nodi) if (!n.linea && n.da.length && n.da.every((x) => giu.has(x))) giu.add(n.id);
    nodi = nodi.filter((n) => !giu.has(n.id)).map((n) => ({ ...n, da: n.da.filter((x) => !giu.has(x)), a: n.a.filter((x) => !giu.has(x)) })); return giu.size; };
  for (;;) {
    const sinistra = prima ? 46 : 24;
    let g = griglia(nodi, opz.aperto ? 99 : 4, opz.primo);
    if (!opz.aperto) for (const n of [3, 2]) if (g.righe > 6) g = griglia(nodi, n, opz.primo);
    const unita = Math.max(1, g.cols + (g.nodi.some((n) => n.futuro) ? 0.6 : 0.2)), passo = Math.min(58, (fine - (dopo ? 24 : 0) - sinistra) / unita);
    const fatte = nodi.filter((n) => n.linea && !n.futuro), dafare = nodi.filter((n) => n.linea && n.futuro);
    if (passo < 31) {
      if (dafare.length > 3 || (fatte.length < 2 && dafare.length > 1)) { dopo += togli(dafare.at(-1)!.id); continue; }
      if (fatte.length > 1) { prima += togli(fatte[0]!.id); continue; }
    }
    return traccia(g, Math.max(26, passo), sinistra, largo, fine, prima, dopo);
  }
}

type Griglia = { nodi: Nodo[]; col: Map<string, number>; riga: Map<string, number>; cols: number; maxFatto: number; righe: number };
/** Colonne e righe: dove stanno le fermate, prima di sapere quanto è larga la scheda. */
function griglia(tutti: Nodo[], maxRighe: number, primo?: string): Griglia {
  let nodi = tutti.map((n) => ({ ...n }));
  const col = new Map(nodi.map((n) => [n.id, 0])), linea = nodi.filter((n) => n.linea);
  const maxFattoDi = () => Math.max(-1, ...nodi.filter((n) => !n.futuro).map((n) => col.get(n.id)!));
  for (let cambia = true, giro = 0; cambia && giro < 400; giro++) {
    cambia = false; const m = maxFattoDi();
    for (const n of nodi) {
      let c = Math.max(0, ...n.da.map((x) => col.get(x)! + 1));
      if (n.linea) { const i = linea.indexOf(n); if (i > 0) c = Math.max(c, col.get(linea[i - 1]!.id)! + 1); for (const e of nodi) if (e.a.includes(n.id)) c = Math.max(c, col.get(e.id)! + 1); }
      if (n.futuro) c = Math.max(c, m + 1);
      if (c > col.get(n.id)!) { col.set(n.id, c); cambia = true; }
    }
  }
  /* un esame chiesto altrove e guardato qui non ha un inizio: sta subito prima di chi l'ha guardato */
  for (const n of nodi) if (!n.linea && !n.da.length && n.a.length && !nodi.some((x) => x.da.includes(n.id))) {
    const c = Math.min(...n.a.map((x) => col.get(x)!)) - 1; col.set(n.id, Math.max(col.get(n.id)!, n.futuro ? c : Math.min(c, maxFattoDi())));
  }
  const per = new Map(nodi.map((n) => [n.id, n])), arrivo = (n: Nodo) => Math.max(col.get(n.id)!, ...n.a.map((x) => col.get(x)!));
  const padre = (n: Nodo) => [...n.da].sort((a, b) => col.get(b)! - col.get(a)!)[0] ?? null;
  const utile = (n: Nodo) => (n.a.length ? arrivo(n) : 99);
  /* regola 5: i primi si vedono, gli altri in «+N»; fatti e da fare non si mescolano */
  const senza = (n: Nodo) => !nodi.some((m) => m.da.includes(n.id));
  for (const v of [null, ...nodi.map((n) => n.id)]) {
    const l = nodi.filter((n) => !n.linea && !n.altri && padre(n) === v).sort((a, b) => Number(b.id === primo) - Number(a.id === primo) || Number(senza(a)) - Number(senza(b)) || Number(a.futuro) - Number(b.futuro) || utile(a) - utile(b));
    if (l.length <= maxRighe) continue;
    const via = l.slice(maxRighe - 1).filter((n) => senza(n) && n.id !== primo);
    for (const f of [false, true]) {
      const g = via.filter((n) => n.futuro === f); if (g.length < 2) continue;
      const k = `+${v ?? ''}${f ? 'f' : ''}`, ids = new Set(g.map((n) => n.id));
      const n: Nodo = { id: k, futuro: f, linea: false, da: v ? [v] : [], a: [...new Set(g.flatMap((x) => x.a))], altri: [...ids] };
      nodi = [...nodi.filter((x) => !ids.has(x.id)), n]; per.set(k, n); col.set(k, Math.min(...g.map((x) => col.get(x.id)!)));
    }
  }
  const figli = new Map<string | null, Nodo[]>();
  for (const n of nodi) if (!n.linea) figli.set(padre(n), [...(figli.get(padre(n)) ?? []), n]);
  /* righe: si provano più ordini e si tiene il disegno più semplice. Nella stessa riga due passi non si toccano mai */
  type Posto = { id: string; r: number; c: number; da: number; a: number; su: string | null };
  let seme = 7; const caso = () => (seme = (seme * 48271) % 2147483647) / 2147483647;
  const prova = (mescola: boolean) => {
    const riga = new Map<string, number>(nodi.filter((n) => n.linea).map((n) => [n.id, 0])), occ: Posto[] = []; let giri = 0;
    const ordina = (l: Nodo[]) => { const o = [...l].sort((a, b) => utile(a) - utile(b)); if (mescola) for (let i = o.length - 1; i > 0; i--) { const q = Math.floor(caso() * (i + 1)); [o[i], o[q]] = [o[q]!, o[i]!]; } return o; };
    const metti = (n: Nodo) => {
      if (riga.has(n.id)) return;
      const su = padre(n), c = col.get(n.id)!, da = n.da.length ? Math.min(...n.da.map((x) => col.get(x)!)) : c - 0.4, a = arrivo(n), rp = su ? riga.get(su) ?? 0 : 0;
      /* una riga è libera se chi c'è già finisce prima, o comincia dopo. Un figlio continua sulla riga del padre solo se è lì che il padre finisce */
      const libera = (r: number) => occ.every((o) => o.r !== r || (o.id === su && n.da.length === 1 && o.a === o.c) || (o.a <= da && o.c < o.a && da < c) || (a <= o.da && c < a && o.da < o.c) || o.a < da || a < o.da);
      let meglio = { r: 0, g: Infinity };
      for (let r = Math.max(rp, 1); r < 99; r++) { if (!libera(r)) continue; const g = intralci(n, r, c, riga, occ); if (g < meglio.g) meglio = { r, g }; if (!g || r > occ.length + 1) break; }
      riga.set(n.id, meglio.r); giri += meglio.g; occ.push({ id: n.id, r: meglio.r, c, da, a, su });
      for (const m of ordina(figli.get(n.id) ?? [])) metti(m);
    };
    const teste: (string | null)[] = [null, ...nodi.filter((n) => n.linea).map((n) => n.id)]; if (mescola && caso() < 0.5) teste.reverse();
    for (const t of teste) ordina(figli.get(t) ?? []).forEach(metti);
    for (const n of nodi) metti(n);
    return { riga, righe: Math.max(0, ...riga.values()), costo: giri * 3 + Math.max(0, ...riga.values()), giri };
  };
  /* quante fermate stanno sulla strada dei montanti di n: quelle si aggirano, ma è meglio se non ce n'è */
  const intralci = (n: Nodo, r: number, c: number, riga: Map<string, number>, occ: Posto[]) => occ.filter((o) =>
    n.da.some((x) => col.get(x) === o.c && o.r > (riga.get(x) ?? 0) && o.r < r) || n.a.some((x) => col.get(x) === o.c && o.r < r)
    || (o.r > r && (per.get(o.id)!.a.some((x) => col.get(x) === c) || per.get(o.id)!.da.some((x) => col.get(x) === c && (riga.get(x) ?? 0) < r && x !== n.id)))).length;
  let m = prova(false);
  for (let i = 0; i < 40 && m.giri; i++) { const q = prova(true); if (q.costo < m.costo) m = q; }
  return { nodi, col, riga: m.riga, cols: Math.max(0, ...nodi.map((n) => col.get(n.id)!)), maxFatto: maxFattoDi(), righe: m.righe };
}

/** Dalle caselle ai punti: le fermate, i binari pieni e tratteggiati, «oggi». */
function traccia(g: Griglia, passo: number, sinistra: number, w: number, fine: number, prima: number, dopo: number): Disegno {
  const { nodi, col, riga, maxFatto } = g, per = new Map(nodi.map((n) => [n.id, n]));
  const xc = (c: number) => sinistra + (c + (c > maxFatto ? 0.6 : 0)) * passo, x = (id: string) => xc(col.get(id)!), y = (id: string) => (riga.get(id) ? ALTA + 9 + riga.get(id)! * RIGA : ALTA);
  const tratti: Tratto[] = [];
  const via = (k: string, f: boolean, di: string[], punti: [number, number][], tenue?: boolean) => {
    /* angoli tondi nei gomiti: nei tratti corti l'angolo si stringe */
    let d = `M${punti[0]![0]} ${punti[0]![1]}`;
    for (let i = 1; i < punti.length; i++) {
      const [px, py] = punti[i - 1]!, [qx, qy] = punti[i]!, n = punti[i + 1];
      if (!n) { d += ` L${qx} ${qy}`; continue; }
      const l1 = Math.hypot(qx - px, qy - py), l2 = Math.hypot(n[0] - qx, n[1] - qy), r = Math.min(R, l1 / (i > 1 ? 2 : 1), l2 / (i < punti.length - 2 ? 2 : 1));
      if (!l1 || !l2) continue;
      d += ` L${qx - ((qx - px) / l1) * r} ${qy - ((qy - py) / l1) * r} Q${qx} ${qy} ${qx + ((n[0] - qx) / l2) * r} ${qy + ((n[1] - qy) / l2) * r}`;
    }
    tratti.push({ k, f, di, d, punti, ...(tenue ? { tenue } : {}) });
  };
  const lin = nodi.filter((n) => n.linea), ultima = lin.at(-1);
  if (prima && lin[0]) via('…', false, [lin[0].id], [[30, ALTA], [x(lin[0].id), ALTA]]);
  lin.forEach((n, i) => { if (i) via(`l${n.id}`, n.futuro, [lin[i - 1]!.id, n.id], [[x(lin[i - 1]!.id), ALTA], [x(n.id), ALTA]]); });
  if (ultima) via('coda', true, [ultima.id], [[x(ultima.id), ALTA], [Math.max(fine + (dopo ? -16 : 10), x(ultima.id) + 8), ALTA]], true);
  /* i montanti in comune si disegnano una volta sola: pieni fin dove serve, tratteggiati il resto. Due tratteggi sovrapposti sembrerebbero pieni */
  type Montante = { X: number; y0: number; p: number; t: number; di: Set<string> };
  const montanti = new Map<string, Montante>();
  const sale = (X: number, y0: number, y1: number, f: boolean, di: string[]) => { const k = `${X}|${y0}`, m = montanti.get(k) ?? { X, y0, p: y0, t: y0, di: new Set<string>() }; if (f) m.t = Math.max(m.t, y1); else m.p = Math.max(m.p, y1); di.forEach((q) => m.di.add(q)); montanti.set(k, m); };
  const sotto = nodi.filter((n) => !n.linea);
  const inMezzo = (c: number, sopra: number, r: number) => sotto.some((o) => col.get(o.id) === c && riga.get(o.id)! > sopra && riga.get(o.id)! < r);
  const bassa = new Map<string, number>(), mete = (n: Nodo) => [...n.a].sort((a, b) => col.get(a)! - col.get(b)!);
  for (const n of sotto) if (n.a.length) bassa.set(mete(n).join(), Math.max(bassa.get(mete(n).join()) ?? 0, riga.get(n.id)!));
  for (const n of sotto) {
    const yn = y(n.id), xn = x(n.id), rn = riga.get(n.id)!;
    for (const d of n.da) {
      const rd = riga.get(d)!, xd = x(d);
      if (rd === rn) { via(`${d}>${n.id}`, n.futuro, [d, n.id], [[xd, yn], [xn, yn]]); continue; }
      const giu = rd < rn ? 1 : -1, libero = !inMezzo(col.get(d)!, Math.min(rd, rn), Math.max(rd, rn)), X = xd + (per.get(d)!.linea ? 4 : 0);
      if (libero && giu > 0) { sale(X, y(d), yn - R, n.futuro, [d, n.id]); via(`${d}>${n.id}`, n.futuro, [d, n.id], [[X, yn - R], [X, yn], [xn, yn]]); }
      /* gira intorno: scende nel varco fra due colonne */
      else { const v = xd + passo / 2; via(`${d}>${n.id}`, n.futuro, [d, n.id], per.get(d)!.linea ? [[X, y(d)], [X, ALTA + 19], [v, ALTA + 19], [v, yn], [xn, yn]] : [[xd, y(d)], [v, y(d)], [v, yn], [xn, yn]]); }
    }
    const m = mete(n); let da = xn;
    m.forEach((d, i) => {
      /* gli stessi esami per più visite: oltre la prima prosegue solo la riga più bassa, sotto il montante */
      if (i > 0 && rn !== bassa.get(m.join())) return;
      const f = per.get(d)!.futuro, X = x(d) - 4;
      if (!inMezzo(col.get(d)!, 0, rn)) { sale(X, ALTA, yn - R, f, [n.id, d]); via(`${n.id}>${d}`, f, [n.id, d], [[da, yn], [X, yn], [X, yn - R]]); da = X - R; }
      else { const v = x(d) - passo / 2; via(`${n.id}>${d}`, f, [n.id, d], [[da, yn], [v, yn], [v, ALTA + 19], [X, ALTA + 19], [X, ALTA]]); da = v - R; }
    });
  }
  for (const [k, m] of montanti) {
    if (m.p > m.y0) via(`m${k}`, false, [...m.di], [[m.X, m.y0], [m.X, m.p]]);
    if (m.t > m.p) via(`t${k}`, true, [...m.di], [[m.X, m.p], [m.X, m.t]]);
  }
  const h = ALTA + (g.righe ? 9 + g.righe * RIGA + 24 : 26);
  /* prima i tratteggiati: dove si toccano vince il pieno */
  return { w, h, posti: nodi.map((n) => ({ ...n, x: x(n.id), y: y(n.id) })), tratti: tratti.sort((a, b) => Number(b.f) - Number(a.f)), oggi: xc(maxFatto) + passo * (lin.some((n) => !n.futuro) || sotto.some((n) => !n.futuro) ? 0.8 : 0), prima, dopo, riga: ALTA };
}
