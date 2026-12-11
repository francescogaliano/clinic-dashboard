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
