/*
 * Una parte del pannello che si apre toccandola, come le righe di Read Geopolitics: icona, titolo,
 * una riga che dice cosa c'è dentro, il numero a destra e la freccia. Chiusa, non ingombra; aperta,
 * mostra il contenuto sotto, nello stesso posto (niente pagine nuove, ci si ritrova sempre).
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { FoglioBasso } from './Telefono';

/*
 * Regole (12/12/2026, «i pannelli sono piatti»): una parte del pannello è un RIQUADRO colorato
 * (icona su fondo del suo colore, titolo, una riga, numero) in una griglia a due colonne; toccandolo
 * il contenuto sale in un foglio dal basso, senza allungare il pannello. Toccando una voce dentro il
 * foglio (che porta altrove) il foglio si chiude; le spunte e le scelte no.
 * Il colore dice che cosa è: prossimi passi = ambra, da sapere = blu, documenti = grigio,
 * collegamenti = viola, diagnosi = rosa. Un riquadro «da sistemare» ha il bordo tratteggiato.
 * `aperto` resta per compatibilità ma non apre più niente da solo.
 */
const COLORI: Record<string, string> = {
  'Prossimi passi': 'var(--terapia)', 'Da sapere': 'var(--visita)', Documenti: 'var(--nota)', 'Collegato a': 'var(--imaging)',
  'Di quali diagnosi è': 'var(--diagnosi)',
};
const SEZIONE = 'apri-sezione';
export function Apri({ ico, tit, sotto, n, id, col, att, children }: { ico: string; tit: string; sotto?: ReactNode; n?: number; aperto?: boolean; id?: string; col?: string; att?: boolean; children: ReactNode }) {
  const [aperto, setAperto] = useState(false);
  useEffect(() => {
    if (!id) return;
    const f = (e: Event) => { if ((e as CustomEvent<string>).detail === id) setAperto(true); };
    window.addEventListener(SEZIONE, f);
    return () => window.removeEventListener(SEZIONE, f);
  }, [id]);
  return (
    <>
      <button type="button" id={id} className={`ap-tile${att ? ' att' : ''}`} style={{ ['--c' as string]: col ?? COLORI[tit] ?? 'var(--visita)' } as CSSProperties}
        onClick={() => setAperto(true)} aria-haspopup="dialog">
        <span className="ap-tile-i" aria-hidden="true">{ico}</span>
        {n !== undefined && n > 0 && <em className="ap-tile-n">{n}</em>}
        <b>{tit}</b>{sotto && <small>{sotto}</small>}
      </button>
      {aperto && (
        <FoglioBasso titolo={tit} chiudi={() => setAperto(false)}>
          <div className="ap-foglio-c" onClick={(e) => { const b = (e.target as HTMLElement).closest('button, a'); if (b && !b.matches('[role=checkbox], [role=radio], [aria-expanded]')) setAperto(false); }}>{children}</div>
        </FoglioBasso>)}
    </>
  );
}

/**
 * Come Apri, ma il contenuto sale in un foglio dal basso invece di allungare il pannello: per gli
 * elenchi lunghi (modifica, diagnosi). Toccando una voce il foglio si chiude, salvo `restaAperto`
 * (scelte da spuntare una dopo l'altra).
 */
export function ApriFoglio({ ico, tit, sotto, n, restaAperto, children }: { ico: string; tit: string; sotto?: ReactNode; n?: number; restaAperto?: boolean; children: ReactNode }) {
  const [aperto, setAperto] = useState(false);
  return (
    <div className="ap ap-foglio">
      <button type="button" className="ap-riga" onClick={() => setAperto(true)} aria-haspopup="dialog">
        <i aria-hidden="true">{ico}</i>
        <span className="ap-t"><b>{tit}</b>{sotto && <small>{sotto}</small>}</span>
        {n !== undefined && n > 0 && <em className="ap-n">{n}</em>}
        <span className="ap-v" aria-hidden="true">›</span>
      </button>
      {aperto && (
        <FoglioBasso titolo={tit} chiudi={() => setAperto(false)}>
          <div className="ap-foglio-c" onClick={restaAperto ? undefined : (e) => { if ((e.target as HTMLElement).closest('button')) setAperto(false); }}>{children}</div>
          {restaAperto && <div className="ap-foglio-fine"><button type="button" className="og-prim" onClick={() => setAperto(false)}>Fatto</button></div>}
        </FoglioBasso>)}
    </div>
  );
}

/** Apre la parte con quell'id (il suo foglio); false se nel pannello non c'è. */
export function apriEVai(id: string): boolean {
  if (!document.getElementById(id)) return false;
  window.dispatchEvent(new CustomEvent(SEZIONE, { detail: id }));
  return true;
}

/**
 * In cima a ogni foglio di modifica: che cosa si sta cambiando, di quale visita o esame, e che il
 * resto si cambia altrove. Così non ci si chiede mai «sto toccando il fatto o l'esito?».
 */
export function Modifichi({ di, cosa, solo }: { di: string; cosa: string; solo?: string }) {
  return (
    <div className="im-cosa">
      <small>Stai modificando</small>
      <b>{cosa}</b>
      <span>di «{di}»</span>
      {solo && <em>Qui cambi solo {solo}. Il resto è in «✎ Modifica o aggiungi», in fondo al pannello.</em>}
    </div>
  );
}
