/*
 * «Non si farà più» (0026, mockup NS3–NS5). Al posto di segnare fatto una cosa non fatta, o di
 * eliminarla perdendo la traccia: resta nello storico, barrata, con il motivo. Se il motivo è il
 * referto che non arriverà, anche l'esame lo segna, e c'è UNA domanda sola su cosa fare adesso
 * (chiederne una copia, rifare l'esame, niente): crea solo cose che l'app sa già gestire.
 */
import { useState, type CSSProperties } from 'react';
import type { Impegno } from '@quadro/shared';
import { TIPI_EVENTO, corto, oggiIso, cortoEv, delEv, ilEv } from './comuni';
import { azioni } from './dati';
import { messaggio } from '../api';
import type { Comuni } from './Quadro';
import { FoglioBasso } from './Telefono';

export const MOTIVO_ETI: Record<string, string> = {
  referto_perso: 'Il referto non arriverà', non_serve: 'Il medico ha detto che non serve più', deciso: 'Abbiamo deciso di non farlo', altro: 'Altro',
};
const piu = (n: number) => { const t = new Date(`${oggiIso()}T12:00:00`); t.setDate(t.getDate() + n); return t.toISOString().slice(0, 10); };

/** L'esame da cui nasce il ritiro del referto (se c'è): l'origine, se è un esame o un'immagine. */
const esameDi = (s: Impegno, c: Comuni) => {
  const e = s.origine_id ? c.d.eventi.find((x) => x.id === s.origine_id) : undefined;
  return e && (e.tipo === 'esame' || e.tipo === 'imaging') ? e : undefined;
};

/** Il pannello di un impegno chiuso come «non si farà»: il motivo, chi e quando, e la strada per tornare indietro. */
export function SchedaNonSiFa({ s, c }: { s: Impegno; c: Comuni }) {
  const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!;
  const origine = s.origine_id ? c.d.eventi.find((e) => e.id === s.origine_id) : undefined;
  return (
    <div className="im" style={{ ['--t' as string]: t.colore } as CSSProperties}>
      <section className="ns-card">
        <div className="ns-testa"><span aria-hidden="true">⊘</span><b>Non si farà</b><small>segnato il {corto(s.non_si_fa!)}</small></div>
        <p className="ns-motivo">{MOTIVO_ETI[s.non_si_fa_motivo] ?? 'Non si farà'}{s.non_si_fa_nota && <> · «{s.non_si_fa_nota}»</>}</p>
        <p className="ns-nota">Non compare più in Oggi né fra le cose da fare. Prima era {s.data ? `prenotato ${ilEv(s)}` : s.entro ? `da prenotare entro il ${corto(s.entro)}` : 'da fare'}.</p>
        {c.puoScrivere && <button type="button" className="ns-salva" onClick={() => void c.esegui(azioni.siFa(s.id))}>↩ Rimettilo da fare</button>}
      </section>
      {origine && <button type="button" className="ns-orig" onClick={() => c.vai('storia', origine.id)}>Nasce da «{origine.tit || TIPI_EVENTO[origine.tipo]?.eti}», {cortoEv(origine)} ›</button>}
      {c.puoScrivere && <button type="button" className="tf-link im-tutto" onClick={() => c.modifica('agenda', s.id)}>Inserito per errore? Apri il modulo completo per eliminarlo</button>}
    </div>
  );
}
