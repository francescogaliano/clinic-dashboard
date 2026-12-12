/*
 * La pagina di un percorso come binario: i passi in ordine di tempo, dall'alto in basso, ognuno su
 * una riga intera (il nome non si taglia mai); a sinistra la linea della strada principale e i rami,
 * ciascuno che esce dal pallino del passo che l'ha chiesto. Niente riquadri e niente scorrimento di
 * lato: i rami usano corsie strette che si liberano quando il ramo finisce.
 *
 * Le righe hanno altezza libera (un nome lungo va a capo), quindi il disegno è fatto riga per riga:
 * ogni riga disegna i pezzi di linea che la attraversano, l'uscita dei rami che nascono lì
 * (un gomito dal pallino alla corsia) e l'arrivo dei rami che finiscono lì.
 *
 * Toccando un passo sale un foglio basso (senza velo: il binario resta visibile e toccabile) con
 * «come ci si è arrivati» e «cosa portare al medico». La catena resta accesa sul binario, il resto
 * si spegne; un passo da portare resta acceso anche se sta su un ramo. Il pannello del passo si apre
 * dal foglio («Apri il passo»).
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { catenaDi, daPortare } from './catena';
import { DomandeMedico } from './QuadroClinico';
import { TIPI_EVENTO, corto, gg, oggiIso } from './comuni';
import type { Comuni } from './Quadro';
import { esitoAtteso } from './Esito';
import { albero, iconaNodo, nomeDi, passi, percorsi, type Nodo, type Percorso } from './Percorsi';
import { azioni } from './dati';
import { discendenti } from './Origini';
import { FoglioBasso } from './Telefono';
import { useTieniPremuto } from './premuto';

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

const ePasso = (r: Riga) => r.n?.tipo === 'evento' || r.n?.tipo === 'impegno';
/** Una visita (fatta o da fare) o una telefonata al medico: è lì che si portano gli esiti. */
const eVisita = (r: Riga) => (r.n?.tipo === 'evento' && r.n.ev.tipo === 'visita') || (r.n?.tipo === 'impegno' && (r.n.s.tipo === 'visita' || r.n.s.tipo === 'sentire'));
const colNodo = (n: Nodo) => (n.tipo === 'terapia' ? 'var(--terapia)' : colTipo(n.tipo === 'evento' ? n.ev.tipo : n.tipo === 'impegno' ? n.s.tipo : ''));

/** L'esito di un passo chiesto, così com'è registrato: mai un giudizio (regola 5). */
function esitoDi(n: Nodo, c: Comuni): { testo?: string; nota: string; aperto?: boolean } {
  if (n.tipo === 'impegno') return { nota: n.s.data ? `ancora da fare · il ${corto(n.s.data)}` : n.s.entro ? `ancora da fare · entro il ${corto(n.s.entro)}` : 'ancora da fare · da fissare', aperto: true };
  if (n.tipo !== 'evento') return { nota: '' };
  const e = n.ev, d = c.d;
  if (e.data > oggiIso()) return { nota: 'data nel futuro', aperto: true };
  const docs = [...e.allegati, ...d.documenti.filter((x) => x.evento_id === e.id && !e.allegati.some((a) => a.id === x.id))];
  const valori = d.misure.filter((m) => m.evento_id === e.id).length;
  const parti = [
    docs.length ? (docs.length === 1 ? `documento: ${docs[0]!.etichetta || docs[0]!.nome_file}` : `${docs.length} documenti`) : null,
    valori ? `${valori} ${valori === 1 ? 'valore registrato' : 'valori registrati'}` : null,
  ].filter(Boolean);
  if (esitoAtteso(e, d)) return { nota: 'esito da ricevere', aperto: true };
  return { testo: e.testo.trim() || undefined, nota: parti.join(' · ') || (e.testo.trim() ? '' : 'nessun esito registrato') };
}

/** Il foglio del passo: basso e senza velo, così la catena accesa sul binario si vede ancora. */
function FoglioPasso({ r, catena, visita, chiesti, c, scegli, apri, chiudi, azioni: az }: {
  r: Riga; catena: Riga[]; visita: Riga | null; chiesti: Riga[]; c: Comuni;
  scegli: (k: string) => void; apri: (n: Nodo) => void; chiudi: () => void;
  azioni: { menu: () => void; sposta: () => void } | null;
}) {
  useEffect(() => {
    const tasto = (e: KeyboardEvent) => { if (e.key === 'Escape') chiudi(); };
    window.addEventListener('keydown', tasto);
    window.addEventListener('foglio-indietro', chiudi);
    return () => { window.removeEventListener('keydown', tasto); window.removeEventListener('foglio-indietro', chiudi); };
  }, [chiudi]);
  const n = r.n!;
  const s = sotto(r, c);
  const dove = n.tipo === 'evento' ? n.ev.dove : n.tipo === 'impegno' ? n.s.dove : '';
  /* «Scritto da te»: i documenti da portare segnati sull'impegno (anche su quello che la visita ha chiuso) */
  const imp = n.tipo === 'impegno' ? n.s : n.tipo === 'evento' ? c.d.agenda.find((x) => x.evento_id === n.ev.id) : undefined;
  const tuoi = (imp?.porta ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
  const daFare = n.tipo === 'impegno' || r.futuro;
  const pn = visita?.n?.tipo === 'evento' ? visita.n.ev : null;
  const portare = eVisita(r) && (visita !== null || tuoi.length > 0);
  /* i gesti del pannello sotto (di lato, giù) non partono da qui */
  const ferma = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return createPortal(
    <div className="tf-foglio bin-foglio" role="dialog" aria-label={titolo(n)} onTouchStart={ferma} onTouchMove={ferma} onTouchEnd={ferma}>
      <div className="tf-maniglia" aria-hidden="true" />
      <div className="tf-foglio-testa"><h2>{titolo(n)}</h2><button type="button" className="icon bin-f-x" onClick={chiudi} aria-label="chiudi">✕</button></div>
      <p className="tf-foglio-sotto">{[s.testo, dove].filter(Boolean).join(' · ')}{s.stato && <em className="bin-stato"> · {s.stato}</em>}</p>

      <section className="bin-f-sez">
        <span className="tf-lab">Come ci si è arrivati</span>
        {catena.length === 1 ? <p className="bin-f-nota">Il percorso parte da qui: non nasce da un altro passo.</p> : (
          <ol className="bin-cat">
            {catena.map((x, i) => { const ult = i === catena.length - 1; return (
              <li key={x.k} className={ult ? 'qui' : undefined} style={{ ['--col' as string]: colNodo(x.n!) } as CSSProperties}>
                <button type="button" onClick={() => scegli(x.k)} aria-current={ult ? 'step' : undefined}>
                  <i aria-hidden="true" />
                  <span><b>{titolo(x.n!)}</b><small>{sotto(x, c).testo}{ult ? ' · questo passo' : ' · ha chiesto il passo dopo'}</small></span>
                </button>
              </li>); })}
          </ol>)}
      </section>

      {portare && (
        <section className="bin-f-sez">
          <span className="tf-lab">{daFare ? 'Cosa portare al medico' : 'Cosa c\'era da portare'}</span>
          {pn && <p className="bin-f-nota">Gli esiti dei passi chiesti {pn.tipo === 'visita' ? 'alla visita' : `da «${pn.tit}»`} del {corto(pn.data)}</p>}
          {chiesti.map((x) => { const e = esitoDi(x.n!, c); return (
            <button type="button" key={x.k} className="bin-port" onClick={() => apri(x.n!)}>
              <span className="bin-port-t"><b>{titolo(x.n!)}</b>
                {e.testo && <span className="bin-port-esito">«{e.testo}»</span>}
                {e.nota && <small className={e.aperto ? 'bin-stato' : undefined}>{e.nota}</small>}</span>
              <span className="tf-vai" aria-hidden="true">›</span>
            </button>); })}
          {pn && !chiesti.length && <p className="bin-f-nota">Da quella visita non è nato nessun altro passo.</p>}
          {tuoi.length > 0 && <p className="bin-f-tuoi"><small>Scritto da te</small>{tuoi.join(' · ')}</p>}
          {daFare && <DomandeMedico c={c} chiudi={chiudi} />}
          {daFare && <button type="button" className="bin-port" onClick={() => { chiudi(); c.vai('riepilogo'); }}>
            <span className="bin-port-t"><b>Riepilogo per il medico</b><small>diagnosi, cure e ultimi 30 giorni, da leggere o mostrare</small></span>
            <span className="tf-vai" aria-hidden="true">›</span></button>}
        </section>
      )}

      {az && (
        <div className="bin-rapide" role="group" aria-label="Azioni">
          <button type="button" onClick={az.sposta}><span aria-hidden="true">↪</span>Sposta</button>
          <button type="button" onClick={() => { chiudi(); modificaNodo(n, c); }}><span aria-hidden="true">✎</span>Modifica</button>
          <button type="button" onClick={az.menu}><span aria-hidden="true">⋯</span>Altro</button>
        </div>)}
      <div className="bin-f-az"><button type="button" className="bin-f-apri" onClick={() => apri(n)}>Apri il passo ›</button></div>
    </div>,
    document.body,
  );
}

export function Binario({ p, c }: { p: Percorso; c: Comuni }) {
  const [scelto, setScelto] = useState<string | null>(null);
  /* tenendo premuto un passo: il menu delle azioni; «Sposta»: da quale passo nasce */
  const [menu, setMenu] = useState<string | null>(null);
  const [sposta, setSposta] = useState<string | null>(null);
  const lista = useRef<HTMLOListElement>(null);
  /* un altro percorso: il foglio si chiude */
  useEffect(() => { setScelto(null); }, [p.radice.id]);
  /* il passo scelto resta in vista sopra il foglio */
  useEffect(() => {
    if (!scelto) return;
    const fermo = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    lista.current?.querySelector('.bin-r.bin-qui')?.scrollIntoView({ block: 'nearest', behavior: fermo ? 'auto' : 'smooth' });
  }, [scelto]);
  const radice = albero(c.d, p.radice);
  if (!passi(radice).length && !radice.figli.some((f) => f.tipo === 'terapia')) return null;
  const { righe, corsie } = righeBinario(radice);
  const passo = Math.min(PASSO, Math.floor(96 / Math.max(1, corsie - 1)));
  const xDi = (corsia: number) => X0 + corsia * passo;
  const larga = xDi(corsie - 1) + 18;
  const ultimaPrincipale = righe.map((r) => r.corsia === 0 && r.n !== null).lastIndexOf(true);
  const prossimo = righe.find((r) => r.n?.tipo === 'impegno');
  /* il passo scelto, la sua catena e cosa portare */
  const sel = scelto ? righe.find((r) => r.k === scelto && r.n !== null) ?? null : null;
  const menuR = menu ? righe.find((r) => r.k === menu) ?? null : null;
  const spostaR = sposta ? righe.find((r) => r.k === sposta) ?? null : null;
  const catena = sel ? catenaDi(sel) : [];
  const dentro = new Set(catena);
  const { visita, chiesti } = sel && eVisita(sel) ? daPortare(righe, sel, eVisita, ePasso) : { visita: null, chiesti: [] as Riga[] };
  /* la strada principale è accesa fino all'ultimo passo della catena che ci sta sopra */
  const selI = Math.max(-1, ...catena.filter((r) => r.corsia === 0).map((r) => righe.indexOf(r)));
  const apri = (n: Nodo) => {
    if (n.tipo === 'evento') c.vai('storia', n.ev.id);
    else if (n.tipo === 'impegno') c.vai('agenda', n.s.id);
    else if (n.tipo === 'terapia') c.vai('cure', n.f.id);
  };

  return (
    <>
    <ol ref={lista} className={`bin${sel ? ' bin-sel' : ''}`} style={{ ['--bin-w' as string]: `${larga}px` } as CSSProperties} aria-label="I passi del percorso, in ordine di tempo">
      {righe.map((r, i) => {
        /* i pezzi di linea di questa riga */
        const pezzi: ReactNode[] = [];
        // strada principale: dalla prima riga all'ultima della corsia 0
        if (i <= ultimaPrincipale) {
          const futuro = righe.slice(0, i + 1).some((x) => x.n === null); // dopo «oggi» la linea è tratteggiata
          const cl = (acceso: boolean) => `bin-v principale${futuro ? ' futuro' : ''}${acceso ? '' : ' bin-buio'}`;
          /* sopra e sotto il pallino sono due pezzi: la catena può finire proprio qui */
          if (r.corsia !== 0) pezzi.push(<i key="p" className={cl(!sel || i < selI)} style={{ left: xDi(0), top: 0, bottom: 0 }} />);
          else {
            if (i > 0) pezzi.push(<i key="pa" className={cl(!sel || i <= selI)} style={{ left: xDi(0), top: 0, height: DOT_Y }} />);
            if (i < ultimaPrincipale) pezzi.push(<i key="pb" className={cl(!sel || i < selI)} style={{ left: xDi(0), top: DOT_Y, bottom: 0 }} />);
          }
        }
        // i rami: chi passa di qui, chi nasce qui, chi arriva qui
        righe.forEach((b, j) => {
          if (!b.n || b.corsia <= 0 || !b.padre) return;
          const da = righe.indexOf(b.padre);
          const col = b.n.tipo === 'terapia' ? 'var(--terapia)' : colTipo(b.n.tipo === 'evento' ? b.n.ev.tipo : b.n.tipo === 'impegno' ? b.n.s.tipo : '');
          const buio = sel && !dentro.has(b) ? ' bin-buio' : '';
          const cls = `bin-v${b.futuro ? ' futuro' : ''}${buio}`;
          const st = { ['--col' as string]: col } as CSSProperties;
          if (i === da) {
            const x0 = xDi(b.padre.corsia), x1 = xDi(b.corsia);
            if (x1 === x0) pezzi.push(<i key={'n' + b.k} className={cls} style={{ ...st, left: x1, top: DOT_Y, bottom: 0 }} />);
            else pezzi.push(<i key={'n' + b.k} className={`bin-gomito${b.futuro ? ' futuro' : ''}${buio}`} style={{ ...st, left: x0, width: x1 - x0, top: DOT_Y, bottom: 0 }} />);
          } else if (i > da && i < j) pezzi.push(<i key={'t' + b.k} className={cls} style={{ ...st, left: xDi(b.corsia), top: 0, bottom: 0 }} />);
          else if (i === j) pezzi.push(<i key={'a' + b.k} className={cls} style={{ ...st, left: xDi(b.corsia), top: 0, height: DOT_Y }} />);
        });

        if (!r.n) return (
          <li key="oggi" className={`bin-r bin-oggi${sel ? ' bin-buio' : ''}`} aria-label="oggi">
            <span className="bin-rotaia" aria-hidden="true">{pezzi}</span>
            <span className="bin-oggi-t">oggi</span>
          </li>
        );
        const n = r.n;
        const s = sotto(r, c);
        const aperto = n.tipo === 'impegno' || r.futuro;
        const ilProssimo = r === prossimo;
        const col = colNodo(n);
        const eScelto = r === sel, daPort = chiesti.includes(r);
        const spento = sel !== null && !dentro.has(r) && !daPort;
        return (
          <li key={r.k} className={`bin-r${ilProssimo ? ' prossimo' : ''}${eScelto ? ' bin-qui' : ''}${spento ? ' bin-buio' : ''}`}>
            <TastoPasso premuto={eScelto} tocco={() => setScelto(eScelto ? null : r.k)} lungo={() => c.puoScrivere && setMenu(r.k)}>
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
                {daPort && <small className="bin-porta">da portare alla visita</small>}
              </span>
            </TastoPasso>
          </li>
        );
      })}
    </ol>
    {sel && !menu && !sposta && <FoglioPasso r={sel} catena={catena} visita={visita} chiesti={chiesti} c={c} scegli={setScelto} apri={apri} chiudi={() => setScelto(null)}
      azioni={c.puoScrivere ? { menu: () => setMenu(sel.k), sposta: () => setSposta(sel.k) } : null} />}
    {menuR?.n && <MenuAzioni n={menuR.n} c={c} chiudi={() => setMenu(null)} apri={() => { setMenu(null); apri(menuR.n!); }}
      sposta={() => { setMenu(null); setSposta(menuR.k); }} />}
    {spostaR?.n && <Sposta r={spostaR} righe={righe} p={p} c={c} chiudi={() => setSposta(null)} />}
    </>
  );
}

/* -------------------------------------------------------- azioni su un passo */

/** Il pulsante di un passo: tocco = foglio; tenendo premuto (o tasto destro) = menu delle azioni. */
function TastoPasso({ premuto, tocco, lungo, children }: { premuto: boolean; tocco: () => void; lungo: () => void; children: ReactNode }) {
  const g = useTieniPremuto(lungo);
  const { eraLungo, ...gesti } = g;
  return <button type="button" aria-pressed={premuto} {...gesti} onClick={() => { if (!eraLungo()) tocco(); }}>{children}</button>;
}

const percorsoApi = (n: Nodo) => (n.tipo === 'evento' ? ['eventi', n.ev.id] : n.tipo === 'impegno' ? ['agenda', n.s.id] : n.tipo === 'terapia' ? ['farmaci', n.f.id] : null);
function modificaNodo(n: Nodo, c: Comuni) {
  const x = percorsoApi(n);
  if (x) c.modifica(x[0]!, x[1]!);
}
const origineDi = (n: Nodo) => (n.tipo === 'evento' ? n.ev.origine_id : n.tipo === 'impegno' ? n.s.origine_id : n.tipo === 'terapia' ? n.f.origine_id : null);

/** Il menu di tutte le azioni possibili su un passo, tenendolo premuto. */
function MenuAzioni({ n, c, chiudi, apri, sposta }: { n: Nodo; c: Comuni; chiudi: () => void; apri: () => void; sposta: () => void }) {
  const x = percorsoApi(n);
  const fai = (p: Promise<unknown>) => { chiudi(); void c.esegui(p); };
  const voci: { ico: string; t: string; s?: string; f: () => void; rosso?: boolean }[] = [
    { ico: '↪', t: 'Sposta: nasce da un altro passo', s: 'se è nel posto sbagliato del percorso', f: sposta },
    { ico: '✎', t: 'Modifica', s: 'giorno, posto, medico, nome', f: () => { chiudi(); modificaNodo(n, c); } },
    ...(n.tipo === 'impegno' && !n.s.fatto ? [{ ico: '✓', t: 'Segna fatto', s: 'oggi', f: () => fai(azioni.fatto(n.s.id)) }] : []),
    ...(n.tipo === 'evento' ? [{ ico: '↩', t: n.ev.tipo === 'visita' ? 'Non è stata fatta' : 'Non è stato fatto', s: 'torna da fare, in agenda',
      f: () => { if (confirm(`«${n.ev.tit || 'Questo passo'}» torna da fare in agenda. Va bene?`)) fai(azioni.daFare(n.ev.id)); } }] : []),
    { ico: '›', t: 'Apri il passo', s: 'tutto quello che c’è, anche «è un doppione»', f: apri },
    ...(x ? [{ ico: '🗑', t: 'Elimina', s: 'chiede conferma', rosso: true, f: () => { if (confirm(`Eliminare «${titolo(n)}»? Non si può annullare.`)) fai(azioni.elimina(x[0]!, x[1]!)); } }] : []),
  ];
  return (
    <FoglioBasso titolo={titolo(n)} chiudi={chiudi}>
      <p className="tf-foglio-sotto">Cosa vuoi fare?</p>
      <div className="bin-menu">
        {voci.map((v) => (
          <button key={v.t} type="button" className={v.rosso ? 'rosso' : undefined} onClick={v.f}>
            <span className="bin-menu-i" aria-hidden="true">{v.ico}</span><span><b>{v.t}</b>{v.s && <small>{v.s}</small>}</span>
          </button>))}
      </div>
    </FoglioBasso>
  );
}

/**
 * «Sposta»: da quale passo nasce. Si sceglie fra i passi fatti di questo percorso che vengono prima
 * (mai un passo che nasce già da questo: si chiuderebbe un giro), un passo di un altro percorso, o
 * nessuno (il passo apre un percorso nuovo). Le stesse regole le controlla l'API.
 */
function Sposta({ r, righe, p, c, chiudi }: { r: Riga; righe: Riga[]; p: Percorso; c: Comuni; chiudi: () => void }) {
  const n = r.n!;
  const x = percorsoApi(n)!;
  const ora = origineDi(n) ?? '';
  const [scelta, setScelta] = useState<string>(ora);
  const [altri, setAltri] = useState(false);
  const proprio = n.tipo === 'evento' ? n.ev.id : null;
  const giu = proprio ? discendenti(c.d, proprio) : new Set<string>();
  const finoA = n.tipo === 'evento' ? n.ev.data : oggiIso();
  const ok = (e: { id: string; data: string }) => e.id !== proprio && !giu.has(e.id) && e.data <= finoA;
  const qui = righe.filter((y) => y.n?.tipo === 'evento' && ok(y.n.ev)).map((y) => (y.n as Extract<Nodo, { tipo: 'evento' }>).ev).sort((a, b) => b.data.localeCompare(a.data));
  const delPerc = new Set(qui.map((e) => e.id));
  const fuori = c.d.eventi.filter((e) => !delPerc.has(e.id) && ok(e) && ['visita', 'esame', 'imaging'].includes(e.tipo)).sort((a, b) => b.data.localeCompare(a.data)).slice(0, 12);
  const nomeP = (id: string) => { const pp = percorsi(c.d).find((y) => y.membri.some((m) => m.ev.id === id)); return pp && pp.radice.id !== p.radice.id ? ` · ${nomeDi(pp, c.d)}` : ''; };
  const riga = (e: (typeof qui)[number], perc = '') => (
    <button key={e.id} type="button" role="radio" aria-checked={scelta === e.id} className={scelta === e.id ? 'on' : undefined} onClick={() => setScelta(e.id)}>
      <span className="gd-l-t"><b>{e.tit || TIPI_EVENTO[e.tipo]?.eti}</b><small>{TIPI_EVENTO[e.tipo]?.eti} · {corto(e.data)}{e.id === ora ? ' · è qui adesso' : ''}{perc}</small></span>
      <i className="c" aria-hidden="true">{scelta === e.id ? '✓' : ''}</i>
    </button>);
  const salva = () => { chiudi(); if (scelta !== ora) void c.esegui(azioni.modifica(x[0]!, x[1]!, { origine_id: scelta || null })); };
  return (
    <FoglioBasso titolo={`Da quale passo nasce «${titolo(n)}»?`} chiudi={chiudi}>
      <div className="bin-sposta">
        <p className="gd-sotto">Chi l’ha chiesto. Si sposta sotto quel passo, nel suo percorso.</p>
        <div className="gd-lista" role="radiogroup" aria-label="Nasce da">
          {qui.map((e) => riga(e))}
          {!qui.length && <p className="gd-sotto" style={{ padding: '10px 0' }}>In questo percorso non c’è un passo fatto prima di questo.</p>}
        </div>
        <button type="button" className="tf-link" onClick={() => setAltri(!altri)}>{altri ? '− Nasconde gli altri percorsi' : '＋ Da un passo di un altro percorso'}</button>
        {altri && <div className="gd-lista" role="radiogroup" aria-label="Da un altro percorso">{fuori.map((e) => riga(e, nomeP(e.id)))}</div>}
        <div className="gd-lista" role="radiogroup" aria-label="Nessuno">
          <button type="button" role="radio" aria-checked={scelta === ''} className={scelta === '' ? 'on' : undefined} onClick={() => setScelta('')}>
            <span className="gd-l-t"><b>Non nasce da niente</b><small>apre un percorso nuovo</small></span><i className="c" aria-hidden="true">{scelta === '' ? '✓' : ''}</i></button>
        </div>
        <div className="gd-f-az">
          <button type="button" className="og-sec" onClick={chiudi}>Annulla</button>
          <button type="button" className="og-prim" disabled={scelta === ora} onClick={salva}>Sposta qui</button>
        </div>
      </div>
    </FoglioBasso>
  );
}
