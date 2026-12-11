/*
 * L'esito che non arriva subito. Un esame (o un'immagine) fatto ma ancora senza esito ha una fase in
 * piu': «Esito da ricevere». Non e' un oggetto nuovo: e' una fase dello stesso esame, mostrata come
 * passo successivo tratteggiato finche' l'esito non c'e'.
 * Prima versione: regole semplici per tipo. Poi imparera' dalla storia della persona (quanto ci mette
 * di solito quel laboratorio). Mai un giudizio sui valori (regola 5): e' solo organizzazione.
 */
import { useState } from 'react';
import type { Evento } from '@quadro/shared';
import { corto, gg } from './comuni';
import { azioni, type Dati } from './dati';
import type { Comuni } from './Quadro';
import { FoglioBasso } from './Telefono';

const TIPI_CON_ESITO = ['esame', 'imaging'];
/* quanto si aspetta di solito, finche' non c'e' una storia da cui impararlo */
const GIORNI_TIPICI: Record<string, number> = { esame: 7, imaging: 10 };
/* quanti esiti servono per fidarsi della storia: dallo stesso posto, o dello stesso tipo in generale */
const MIN_LUOGO = 2, MIN_TIPO = 3;
/* oltre questo, il referto e' stato caricato molto dopo (per esempio importando l'archivio): non conta */
const MAX_GIORNI_UTILI = 60;

export type Attesa = { e: Evento; giorni: number; tipici: number; ritardo: boolean;
  /** da dove viene «di solito»: lo stesso posto, lo stesso tipo di esame, o la regola fissa */
  fonte: 'luogo' | 'tipo' | 'regola'; campioni: number };

const chiaveLuogo = (e: Evento) => `${e.tipo}|${e.dove.trim().toLowerCase()}`;
const giorniFra = (da: string, a: string) => Math.round((Date.parse(a.slice(0, 10)) - Date.parse(da.slice(0, 10))) / 86400000);
const mediana = (xs: number[]) => { const o = [...xs].sort((a, b) => a - b); const m = o.length >> 1; return o.length % 2 ? o[m]! : Math.round((o[m - 1]! + o[m]!) / 2); };

/**
 * I tempi di questa persona: per ogni esame con un esito, quanti giorni dopo e' arrivato. Arrivo =
 * la data stampata sul referto (se c'e'), altrimenti il giorno in cui e' stato caricato, altrimenti il
 * giorno in cui e' stato segnato «arrivato». Solo conti sui dati gia' inseriti: niente AI.
 */
const tempiCache = new WeakMap<Dati, { luogo: Map<string, number[]>; tipo: Map<string, number[]> }>();
function tempi(d: Dati) {
  const c = tempiCache.get(d); if (c) return c;
  const luogo = new Map<string, number[]>(), tipo = new Map<string, number[]>();
  for (const e of d.eventi) {
    if (!TIPI_CON_ESITO.includes(e.tipo)) continue;
    const docs = [...e.allegati, ...d.documenti.filter((x) => x.evento_id === e.id)];
    const date = docs.map((x) => x.data_doc ?? x.caricato).filter((x): x is string => Boolean(x));
    const segnato = d.statoPercorsi.esiti.find((x) => x.evento_id === e.id && x.stato === 'ricevuto')?.segnato;
    if (segnato) date.push(segnato);
    if (!date.length) continue;
    const g = Math.min(...date.map((x) => giorniFra(e.data, x)));
    if (g < 0 || g > MAX_GIORNI_UTILI) continue;
    for (const [m, k] of [[luogo, chiaveLuogo(e)], [tipo, e.tipo]] as const) { const l = m.get(k) ?? []; l.push(g); m.set(k, l); }
  }
  const r = { luogo, tipo }; tempiCache.set(d, r); return r;
}

/** Quanto ci mette di solito l'esito di un esame come questo, e da dove viene la stima. */
export function giorniTipici(e: Evento, d: Dati): Pick<Attesa, 'tipici' | 'fonte' | 'campioni'> {
  const t = tempi(d);
  const l = e.dove.trim() ? t.luogo.get(chiaveLuogo(e)) ?? [] : [];
  if (l.length >= MIN_LUOGO) return { tipici: Math.max(1, mediana(l)), fonte: 'luogo', campioni: l.length };
  const p = t.tipo.get(e.tipo) ?? [];
  if (p.length >= MIN_TIPO) return { tipici: Math.max(1, mediana(p)), fonte: 'tipo', campioni: p.length };
  return { tipici: GIORNI_TIPICI[e.tipo] ?? 7, fonte: 'regola', campioni: 0 };
}

/** L'esito di questo evento e' ancora da ricevere? (valori o un documento lo chiudono, o chi segue la persona) */
export function esitoAtteso(e: Evento, d: Dati): Attesa | null {
  if (!TIPI_CON_ESITO.includes(e.tipo)) return null;
  const giorni = -gg(e.data);
  if (giorni < 0 || giorni > 120) return null; // data futura: non e' ancora fatto, niente attesa
  if (d.misure.some((m) => m.evento_id === e.id)) return null;
  /* un'immagine con il referto gia' trascritto nel testo ha il suo esito */
  if (e.tipo === 'imaging' && e.testo.trim()) return null;
  if (e.allegati.length > 0 || d.documenti.some((x) => x.evento_id === e.id)) return null;
  if (d.statoPercorsi.esiti.some((x) => x.evento_id === e.id)) return null;
  const t = giorniTipici(e, d);
  return { e, giorni, ...t, ritardo: giorni > t.tipici };
}

export function testoAttesa(a: Attesa): string {
  const fatto = a.giorni === 0 ? 'fatto oggi' : a.giorni === 1 ? 'fatto ieri' : `fatto ${a.giorni} giorni fa`;
  const quanto = `${a.tipici} ${a.tipici === 1 ? 'giorno' : 'giorni'}`;
  const solito = a.fonte === 'luogo' ? `di solito da ${a.e.dove.trim()} arriva in circa ${quanto}`
    : a.fonte === 'tipo' ? `di solito arriva in circa ${quanto}` : `di solito arriva in circa ${quanto}`;
  return `${fatto} · ${solito}${a.ritardo ? ": e' in ritardo" : ''}`;
}

/** Da dove viene la stima, detto per esteso (nel foglio). */
export function fonteAttesa(a: Attesa): string {
  if (a.fonte === 'luogo') return `Calcolato dagli ultimi ${a.campioni} esiti arrivati da ${a.e.dove.trim()}.`;
  if (a.fonte === 'tipo') return `Calcolato dagli ultimi ${a.campioni} esiti di ${a.e.tipo === 'imaging' ? 'immagini' : 'esami'} arrivati.`;
  return `Stima iniziale per ${a.e.tipo === 'imaging' ? 'le immagini' : 'gli esami'}: si aggiusta da sola man mano che carichi i referti.`;
}

/** Il passo tratteggiato «Esito da ricevere», attaccato all'esame (Schede, pagina del percorso). */
export function PassoEsito({ a, c }: { a: Attesa; c: Comuni }) {
  const [foglio, setFoglio] = useState(false);
  return (
    <>
      <button type="button" className={`esito-passo${a.ritardo ? ' tardi' : ''}`} onClick={(e) => { e.stopPropagation(); setFoglio(true); }}>
        <span className="esito-ico" aria-hidden="true">📄</span>
        <span className="esito-t"><b>Esito da ricevere</b><small>{testoAttesa(a)}</small></span>
        <span className="esito-vai" aria-hidden="true">›</span>
      </button>
      {foglio && <FoglioEsito a={a} c={c} chiudi={() => setFoglio(false)} />}
    </>
  );
}

/** Toccando il passo: e' arrivato (carico il referto), arrivato senza niente da caricare, non arrivera'. */
export function FoglioEsito({ a, c, chiudi }: { a: Attesa; c: Comuni; chiudi: () => void }) {
  return (
    <FoglioBasso titolo="Esito da ricevere" chiudi={chiudi}>
      <p className="tf-foglio-sotto"><b>{a.e.tit}</b> del {corto(a.e.data)}{a.e.dove ? `, ${a.e.dove}` : ''}<br />{testoAttesa(a).replace(/^f/, 'F')}.<br /><small className="esito-fonte">{fonteAttesa(a)}</small></p>
      <div className="esito-scelte">
        <button type="button" className="tf-riga" onClick={() => { chiudi(); c.modifica('eventi', a.e.id); }}>
          <span className="tf-ico" aria-hidden="true">📄</span><span className="tf-t"><b>E' arrivato: carico il referto</b><small>valori e documento finiscono sotto questo esame</small></span><span className="tf-vai" aria-hidden="true">›</span>
        </button>
        <button type="button" className="tf-riga" disabled={!c.puoScrivere} onClick={() => { chiudi(); void c.esegui(azioni.esito(c.d.profilo.id, a.e.id, 'ricevuto')); }}>
          <span className="tf-ico" aria-hidden="true">✓</span><span className="tf-t"><b>Arrivato, niente da caricare</b><small>il passo sparisce</small></span>
        </button>
        <button type="button" className="tf-riga" disabled={!c.puoScrivere} onClick={() => { chiudi(); void c.esegui(azioni.esito(c.d.profilo.id, a.e.id, 'non_arriva')); }}>
          <span className="tf-ico" aria-hidden="true">✕</span><span className="tf-t"><b>Non arrivera'</b><small>per esempio un esame annullato</small></span>
        </button>
      </div>
    </FoglioBasso>
  );
}
