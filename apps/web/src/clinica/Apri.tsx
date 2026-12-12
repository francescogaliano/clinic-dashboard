/*
 * Una parte del pannello che si apre toccandola, come le righe di Read Geopolitics: icona, titolo,
 * una riga che dice cosa c'è dentro, il numero a destra e la freccia. Chiusa, non ingombra; aperta,
 * mostra il contenuto sotto, nello stesso posto (niente pagine nuove, ci si ritrova sempre).
 */
import { useState, type ReactNode } from 'react';
import { FoglioBasso } from './Telefono';

/*
 * Regole (12/12/2026, dopo «con tutto aperto è un accrocchio»): le parti partono SEMPRE chiuse; se ne
 * apre una alla volta (aprendone una, le altre dello stesso pannello si chiudono); aperta, il
 * contenuto sta in un riquadro rientrato sotto la sua riga, così si vede che ne fa parte.
 * `aperto` resta per compatibilità ma non apre più niente da solo.
 */
export function Apri({ ico, tit, sotto, n, id, children }: { ico: string; tit: string; sotto?: ReactNode; n?: number; aperto?: boolean; id?: string; children: ReactNode }) {
  return (
    <details className="ap" id={id} onToggle={(e) => {
      const el = e.currentTarget;
      if (el.open) el.parentElement?.querySelectorAll<HTMLDetailsElement>(':scope > details.ap[open]').forEach((x) => { if (x !== el) x.open = false; });
    }}>
      <summary>
        <i aria-hidden="true">{ico}</i>
        <span className="ap-t"><b>{tit}</b>{sotto && <small>{sotto}</small>}</span>
        {n !== undefined && n > 0 && <em className="ap-n">{n}</em>}
        <span className="ap-v" aria-hidden="true">›</span>
      </summary>
      <div className="ap-c">{children}</div>
    </details>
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

/** Apre una riga (per id) e ci porta lo sguardo; false se non c'è. */
export function apriEVai(id: string): boolean {
  const el = document.getElementById(id) as HTMLDetailsElement | null;
  if (!el) return false;
  el.open = true;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
