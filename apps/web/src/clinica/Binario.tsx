/*
 * La pagina di un percorso come binario: i passi in ordine di tempo, dall'alto in basso, ognuno su
 * una riga intera (il nome non si taglia mai); a sinistra la linea della strada principale e i rami,
 * ciascuno che esce dal pallino del passo che l'ha chiesto. Niente riquadri e niente scorrimento di
 * lato: i rami usano corsie strette che si liberano quando il ramo finisce.
 *
 * Le righe hanno altezza libera (un nome lungo va a capo), quindi il disegno è fatto riga per riga:
 * ogni riga disegna i pezzi di linea che la attraversano, l'uscita dei rami che nascono lì
 * (un gomito dal pallino alla corsia) e l'arrivo dei rami che finiscono lì.
 */
import type { CSSProperties, ReactNode } from 'react';
import { TIPI_EVENTO, corto, gg, oggiIso } from './comuni';
import type { Comuni } from './Quadro';
import { esitoAtteso } from './Esito';
import { albero, iconaNodo, passi, type Nodo, type Percorso } from './Percorsi';

type Riga = {
  k: string;
  n: Nodo | null;          // null: la riga «oggi»
  padre: Riga | null;
  quando: string;          // per ordinare
  futuro: boolean;
  corsia: number;          // 0 = strada principale
};

const PASSO = 30;          // distanza fra le corsie
const X0 = 18;             // centro della corsia principale
const DOT_Y = 18;          // centro del pallino dall'alto della riga

const colTipo = (t: string) => TIPI_EVENTO[t as keyof typeof TIPI_EVENTO]?.colore ?? 'var(--nota)';

/** Quando sta un passo, per metterlo in fila: gli eventi alla loro data, gli impegni al giorno fissato o alla scadenza. */
function quando(n: Nodo, padre: Riga | null): { q: string; futuro: boolean } {
  if (n.tipo === 'evento') return { q: n.ev.data, futuro: n.ev.data > oggiIso() };
  if (n.tipo === 'impegno') return { q: n.s.data ?? n.s.entro ?? '9999-12-31', futuro: true };
  if (n.tipo === 'terapia') return { q: padre?.quando ?? '0000', futuro: false };
  return { q: padre?.quando ?? '0000', futuro: false };
}

/** Le righe in ordine e la corsia di ciascuna. Esportata per le prove. */
export function righeBinario(radice: Nodo): { righe: Riga[]; corsie: number } {
  const tutte: Riga[] = [];
  const giro = (n: Nodo, padre: Riga | null) => {
    const { q, futuro } = quando(n, padre);
    const r: Riga = { k: n.k, n, padre, quando: q, futuro, corsia: -1 };
    tutte.push(r);
    // le cure nate da un passo sono rami anche loro; condizioni e altre etichette no
    for (const f of n.figli) if (f.tipo === 'evento' || f.tipo === 'impegno' || f.tipo === 'terapia') giro(f, r);
  };
  giro(radice, null);
  // in ordine di tempo; a pari giorno il genitore prima del figlio (l'ordine della visita lo garantisce)
  const pos = new Map(tutte.map((r, i) => [r, i]));
  const ordinate = [...tutte].sort((a, b) => (a.quando < b.quando ? -1 : a.quando > b.quando ? 1 : pos.get(a)! - pos.get(b)!));
  // un figlio non sta mai sopra il genitore (date sbagliate): lo si sposta subito sotto
  for (let i = 0; i < ordinate.length; i++) {
    const r = ordinate[i]!, pi = r.padre ? ordinate.indexOf(r.padre) : -1;
    if (pi > i) { ordinate.splice(i, 1); ordinate.splice(pi, 0, r); i = -1; }
  }
  // la strada principale: dalla radice al prossimo passo da fare (o all'ultimo passo, se non c'è niente da fare)
  const meta = ordinate.find((r) => r.n?.tipo === 'impegno') ?? ordinate.at(-1)!;
  const principale = new Set<Riga>();
  for (let x: Riga | null = meta; x; x = x.padre) principale.add(x);
  // la riga «oggi», prima del primo passo futuro
  const primoFuturo = ordinate.findIndex((r) => r.futuro);
  const righe: Riga[] = primoFuturo >= 0 && primoFuturo > 0
    ? [...ordinate.slice(0, primoFuturo), { k: 'oggi', n: null, padre: null, quando: oggiIso(), futuro: false, corsia: -1 }, ...ordinate.slice(primoFuturo)]
    : ordinate;
  // corsie: la principale è la 0; ogni ramo occupa la sua corsia dal genitore fino a sé
  const occupate: { corsia: number; da: number; a: number }[] = [];
  let corsie = 1;
  righe.forEach((r, i) => {
    if (!r.n) return;
    if (principale.has(r)) { r.corsia = 0; return; }
    const da = r.padre ? righe.indexOf(r.padre) : i;
    // la stessa corsia del genitore, se è libera fino a qui (un ramo che continua dritto)
    const libera = (c: number) => c > 0 && !occupate.some((o) => o.corsia === c && o.a > da && o.da < i);
    let c = r.padre && r.padre.corsia > 0 && libera(r.padre.corsia) ? r.padre.corsia : 1;
    while (!libera(c)) c++;
    r.corsia = c;
    occupate.push({ corsia: c, da, a: i });
    corsie = Math.max(corsie, c + 1);
  });
  return { righe, corsie };
}

function titolo(n: Nodo): string {
  if (n.tipo === 'evento') return n.ev.tit;
  if (n.tipo === 'impegno') return n.s.tit;
  if (n.tipo === 'terapia') return `${n.come === 'avvio' ? 'Inizia' : 'Cambia'} ${n.f.nome}${n.testo ? ` · ${n.testo}` : ''}`;
  return '';
}

/** La riga sotto il nome: tipo, giorno, stato, e da dove viene se è un ramo. */
function sotto(r: Riga, c: Comuni): { testo: string; da?: string; stato?: string } {
  const n = r.n!;
  const pn = r.corsia > 0 ? r.padre?.n : undefined;
  const da = !pn ? undefined
    : pn.tipo === 'evento' ? (pn.ev.tipo === 'visita' ? `dalla visita del ${corto(pn.ev.data)}` : `da «${pn.ev.tit}» del ${corto(pn.ev.data)}`)
    : pn.tipo === 'impegno' ? `da «${pn.s.tit}»` : undefined;
  if (n.tipo === 'evento') {
    const t = TIPI_EVENTO[n.ev.tipo]?.eti.toLowerCase() ?? '';
    const att = esitoAtteso(n.ev, c.d);
    return { testo: `${t} · ${corto(n.ev.data)}`, da, stato: n.ev.data > oggiIso() ? 'data nel futuro' : att ? 'esito da ricevere' : undefined };
  }
  if (n.tipo === 'impegno') {
    const s = n.s, t = TIPI_EVENTO[s.tipo]?.eti.toLowerCase() ?? '';
    const q = s.data ? `${gg(s.data) < 0 ? 'era il' : 'il'} ${corto(s.data)}` : s.entro ? `entro il ${corto(s.entro)}` : 'da fissare';
    return { testo: `${t} · ${q}`, da, stato: s.data && gg(s.data) < 0 ? 'in ritardo' : undefined };
  }
  if (n.tipo === 'terapia') return { testo: 'cura', da };
  return { testo: '' };
}

export function Binario({ p, c }: { p: Percorso; c: Comuni }) {
  const radice = albero(c.d, p.radice);
  if (!passi(radice).length && !radice.figli.some((f) => f.tipo === 'terapia')) return null;
  const { righe, corsie } = righeBinario(radice);
  const passo = Math.min(PASSO, Math.floor(96 / Math.max(1, corsie - 1)));
  const xDi = (corsia: number) => X0 + corsia * passo;
  const larga = xDi(corsie - 1) + 18;
  const ultimaPrincipale = righe.map((r) => r.corsia === 0 && r.n !== null).lastIndexOf(true);
  const prossimo = righe.find((r) => r.n?.tipo === 'impegno');
  const apri = (n: Nodo) => {
    if (n.tipo === 'evento') c.vai('storia', n.ev.id);
    else if (n.tipo === 'impegno') c.vai('agenda', n.s.id);
    else if (n.tipo === 'terapia') c.vai('cure', n.f.id);
  };

  return (
    <ol className="bin" style={{ ['--bin-w' as string]: `${larga}px` } as CSSProperties} aria-label="I passi del percorso, in ordine di tempo">
      {righe.map((r, i) => {
        /* i pezzi di linea di questa riga */
        const pezzi: ReactNode[] = [];
        // strada principale: dalla prima riga all'ultima della corsia 0
        if (i <= ultimaPrincipale) {
          const futuro = righe.slice(0, i + 1).some((x) => x.n === null); // dopo «oggi» la linea è tratteggiata
          const top = i === 0 ? DOT_Y : 0;
          const fine = i === ultimaPrincipale;
          pezzi.push(<i key="p" className={`bin-v principale${futuro ? ' futuro' : ''}`} style={{ left: xDi(0), top, ...(fine ? { height: DOT_Y - top } : { bottom: 0 }) }} />);
        }
        // i rami: chi passa di qui, chi nasce qui, chi arriva qui
        righe.forEach((b, j) => {
          if (!b.n || b.corsia <= 0 || !b.padre) return;
          const da = righe.indexOf(b.padre);
          const col = b.n.tipo === 'terapia' ? 'var(--terapia)' : colTipo(b.n.tipo === 'evento' ? b.n.ev.tipo : b.n.tipo === 'impegno' ? b.n.s.tipo : '');
          const cls = `bin-v${b.futuro ? ' futuro' : ''}`;
          const st = { ['--col' as string]: col } as CSSProperties;
          if (i === da) {
            const x0 = xDi(b.padre.corsia), x1 = xDi(b.corsia);
            if (x1 === x0) pezzi.push(<i key={'n' + b.k} className={cls} style={{ ...st, left: x1, top: DOT_Y, bottom: 0 }} />);
            else pezzi.push(<i key={'n' + b.k} className={`bin-gomito${b.futuro ? ' futuro' : ''}`} style={{ ...st, left: x0, width: x1 - x0, top: DOT_Y, bottom: 0 }} />);
          } else if (i > da && i < j) pezzi.push(<i key={'t' + b.k} className={cls} style={{ ...st, left: xDi(b.corsia), top: 0, bottom: 0 }} />);
          else if (i === j) pezzi.push(<i key={'a' + b.k} className={cls} style={{ ...st, left: xDi(b.corsia), top: 0, height: DOT_Y }} />);
        });

        if (!r.n) return (
          <li key="oggi" className="bin-r bin-oggi" aria-label="oggi">
            <span className="bin-rotaia" aria-hidden="true">{pezzi}</span>
            <span className="bin-oggi-t">oggi</span>
          </li>
        );
        const n = r.n;
        const s = sotto(r, c);
        const aperto = n.tipo === 'impegno' || r.futuro;
        const ilProssimo = r === prossimo;
        const col = n.tipo === 'terapia' ? 'var(--terapia)' : colTipo(n.tipo === 'evento' ? n.ev.tipo : n.tipo === 'impegno' ? n.s.tipo : '');
        return (
          <li key={r.k} className={`bin-r${ilProssimo ? ' prossimo' : ''}`}>
            <button type="button" onClick={() => apri(n)}>
              <span className="bin-rotaia" aria-hidden="true">
                {pezzi}
                <span className={`bin-pallino${aperto ? ' aperto' : ''}${ilProssimo ? ' grande' : ''}`} style={{ left: xDi(r.corsia), ['--col' as string]: ilProssimo ? 'var(--terapia)' : col } as CSSProperties}>
                  {n.tipo === 'terapia' ? '💊' : iconaNodo(n, c)}
                </span>
              </span>
              <span className="bin-t">
                <b>{titolo(n)}</b>
                <small>
                  {s.testo}
                  {s.stato && <em className="bin-stato"> · {s.stato}</em>}
                  {s.da && <em className="bin-da" style={{ ['--col' as string]: col } as CSSProperties}> · {s.da}</em>}
                </small>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
