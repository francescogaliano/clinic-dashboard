/*
 * «Non si farà più» (0026, mockup NS3–NS5). Al posto di segnare fatto una cosa non fatta, o di
 * eliminarla perdendo la traccia: resta nello storico, barrata, con il motivo. Se il motivo è il
 * referto che non arriverà, anche l'esame lo segna, e c'è UNA domanda sola su cosa fare adesso
 * (chiederne una copia, rifare l'esame, niente): crea solo cose che l'app sa già gestire.
 */
import { type CSSProperties } from 'react';
import type { Impegno } from '@quadro/shared';
import { TIPI_EVENTO, corto, ilEv } from './comuni';
import { azioni } from './dati';
import type { Comuni } from './Quadro';
import { chiedi } from './Conferma';
import { nomeDi, percorsi, percorsoDi } from './Percorsi';
import { daFare, DoveSta, Fondo, nodoEvento } from './Scheda';

export const MOTIVO_ETI: Record<string, string> = {
  referto_perso: 'Il referto non arriverà', non_serve: 'Il medico ha detto che non serve più', deciso: 'Abbiamo deciso di non farlo', altro: 'Altro',
};

/** Il pannello di un impegno chiuso come «non si farà»: il motivo, chi e quando, e la strada per tornare indietro. */
export function SchedaNonSiFa({ s, c }: { s: Impegno; c: Comuni }) {
  const { d, vai, puoScrivere } = c;
  const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!;
  const origine = s.origine_id ? d.eventi.find((e) => e.id === s.origine_id) : undefined;
  const p = origine ? percorsoDi(percorsi(d)).get(origine.id) : undefined;
  return (
    <div className="im sn" style={{ ['--t' as string]: t.colore } as CSSProperties}>
      <div className="im-adesso chiuso"><small>Adesso</small><b>{MOTIVO_ETI[s.non_si_fa_motivo] ?? 'Non si farà'}</b><span>segnato il {corto(s.non_si_fa!)} · prima era {s.data ? `prenotato ${ilEv(s)}` : daFare(s)}</span>
        {puoScrivere && <button type="button" className="im-btn" onClick={() => void c.esegui(azioni.siFa(s.id))}>↩ Rimettilo da fare</button>}</div>
      <DoveSta perc={p ? { nome: nomeDi(p, d), apri: () => vai('percorso', p.radice.id) } : null} prima={origine ? [nodoEvento(origine, c)] : []} qui={{ t: s.tit, s: 'non si farà', ico: '⊘', col: 'var(--nota)', futuro: true }} dopo={[]} cambia={null} vuoto="non nasceva da nessun passo" />
      {s.non_si_fa_nota && <section className="im-sez"><h3>Perché</h3><p className="ev-testo">{s.non_si_fa_nota}</p></section>}
      {puoScrivere && <Fondo><button type="button" className="sn-sec" onClick={() => { void chiedi(`Eliminare «${s.tit}»?`, 'Solo se è stata inserita per errore. La trovi per 30 giorni in «Tolti di recente».', { si: 'Elimina', rosso: true }).then((ok) => { if (ok) void c.esegui(azioni.elimina('agenda', s.id)); }); }}>Inserito per errore? Eliminalo</button></Fondo>}
    </div>
  );
}
