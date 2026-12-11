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

export type Attesa = { e: Evento; giorni: number; tipici: number; ritardo: boolean };

/** L'esito di questo evento e' ancora da ricevere? (valori, un documento o il testo dell'esito lo chiudono) */
export function esitoAtteso(e: Evento, d: Dati): Attesa | null {
  if (!TIPI_CON_ESITO.includes(e.tipo)) return null;
  const giorni = -gg(e.data);
  if (giorni < 0 || giorni > 120) return null;
  if (d.misure.some((m) => m.evento_id === e.id)) return null;
  if (e.allegati.length > 0 || d.documenti.some((x) => x.evento_id === e.id)) return null;
  if (d.statoPercorsi.esiti.some((x) => x.evento_id === e.id)) return null;
  const tipici = GIORNI_TIPICI[e.tipo] ?? 7;
  return { e, giorni, tipici, ritardo: giorni > tipici };
}

export function testoAttesa(a: Attesa): string {
  const fatto = a.giorni === 0 ? 'fatto oggi' : a.giorni === 1 ? 'fatto ieri' : `fatto ${a.giorni} giorni fa`;
  return a.ritardo ? `${fatto} · di solito arriva in circa ${a.tipici}: e' in ritardo` : `${fatto} · di solito arriva in circa ${a.tipici} giorni`;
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
      <p className="tf-foglio-sotto"><b>{a.e.tit}</b> del {corto(a.e.data)}{a.e.dove ? `, ${a.e.dove}` : ''}<br />{testoAttesa(a).replace(/^f/, 'F')}.</p>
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
