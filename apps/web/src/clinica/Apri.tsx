/*
 * Una parte del pannello che si apre toccandola, come le righe di Read Geopolitics: icona, titolo,
 * una riga che dice cosa c'e' dentro, il numero a destra e la freccia. Chiusa, non ingombra; aperta,
 * mostra il contenuto sotto, nello stesso posto (niente pagine nuove, ci si ritrova sempre).
 */
import type { ReactNode } from 'react';

export function Apri({ ico, tit, sotto, n, aperto = false, children }: { ico: string; tit: string; sotto?: ReactNode; n?: number; aperto?: boolean; children: ReactNode }) {
  return (
    <details className="ap" open={aperto || undefined}>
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
 * In cima a ogni foglio di modifica: che cosa si sta cambiando, di quale visita o esame, e che il
 * resto si cambia altrove. Cosi' non ci si chiede mai «sto toccando il fatto o l'esito?».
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
