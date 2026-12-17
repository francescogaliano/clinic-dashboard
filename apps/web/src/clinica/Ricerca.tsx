/*
 * Ricerca in tutto il quadro (vecchia app: ricerca): referti, impegni,
 * medicine, parametri, condizioni, medici. Si apre la voce nella sua sezione.
 */
import { titoloDoc } from './Documenti';
import { normalizzaNome } from '@quadro/shared';
import { corto, oggiIso, cortoEv, daFissare } from './comuni';
import { doseIl } from './scorte';
import type { Comuni } from './Quadro';

export function Ricerca({ d, vai, testo }: Comuni & { testo: string }) {
  const q = normalizzaNome(testo);
  const c = (...t: (string | null | undefined)[]) => normalizzaNome(t.filter(Boolean).join(' ')).includes(q);
  const gruppi: [string, { id: string; tit: string; sotto: string; dove: string }[]][] = [
    ['Eventi e referti', d.eventi.filter((e) => c(e.tit, e.testo, e.dove, e.chi, e.disciplina)).map((e) => ({ id: e.id, tit: e.tit, sotto: `${cortoEv(e)}${e.dove ? ` · ${e.dove}` : ''}`, dove: 'storia' }))],
    ['Agenda', d.agenda.filter((s) => c(s.tit, s.note, s.dove, s.chi, s.porta)).map((s) => ({ id: s.id, tit: s.tit, sotto: s.data ? cortoEv(s) : daFissare(s), dove: 'agenda' }))],
    ['Medicine', d.farmaci.filter((f) => c(f.nome, f.principio, f.perche)).map((f) => ({ id: f.id, tit: f.nome, sotto: (() => { const x = doseIl(f, oggiIso()); return [x.dose, x.freq].filter(Boolean).join(' · '); })() /* la dose di oggi, non quella di partenza (B29) */, dove: 'cure' }))],
    ['Valori', d.analiti.filter((a) => a.misure > 0 && c(a.nome, a.comune, ...a.alias)).map((a) => ({ id: a.aree[0] ?? '', tit: a.comune || a.nome, sotto: `${a.misure} misure`, dove: 'valori' }))],
    ['Diagnosi', d.condizioni.filter((p) => c(p.nome, p.note)).map((p) => ({ id: p.id, tit: p.nome, sotto: p.stato, dove: 'oggi' }))],
    ['Documenti', d.documenti.filter((x) => c(x.etichetta, x.emesso_da, x.note, x.nome_file)).map((x) => ({ id: x.id, tit: titoloDoc(x), sotto: `${corto(x.data_doc)}${x.emesso_da ? ` · ${x.emesso_da}` : ''}`, dove: 'documenti' }))],
    ['Medici', d.medici.filter((m) => c(m.nome, m.specialita, m.struttura)).map((m) => ({ id: m.id, tit: m.nome, sotto: m.specialita, dove: 'esami' }))],
    ['Non si farà', d.nonSiFa.filter((s) => c(s.tit, s.note, s.non_si_fa_nota)).map((s) => ({ id: s.id, tit: s.tit, sotto: 'non si farà', dove: 'agenda' }))],
    /* le pagine dell'app: chi cerca «cronologia» o «modifiche» la trova (prova del 13/12) */
    ['Pagine', [
      ...(/cronolog|modific|cambiat|annull|storico|cosa è cambiato|chi ha/.test(q) ? [{ id: '', tit: '🕘 Cosa è cambiato', sotto: 'la cronologia: chi ha fatto cosa, e annulla', dove: 'cronologia' }] : []),
      ...(/riepilog|medico|stampa/.test(q) ? [{ id: '', tit: '🖨 Riepilogo per il medico', sotto: 'da mostrare o stampare', dove: 'riepilogo' }] : []),
    ]],
  ];
  const tot = gruppi.reduce((n, [, l]) => n + l.length, 0);
  return (
    <>
      <p className="lead" style={{ marginTop: 0 }}>{tot} risultat{tot === 1 ? 'o' : 'i'} per «{testo}»</p>
      {!tot && <p className="empty">Niente. Prova con un'altra parola.</p>}
      {gruppi.filter(([, l]) => l.length).map(([tit, l]) => (
        <div key={tit}>
          <p style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '.06em', margin: '16px 0 6px' }}>{tit}</p>
          <div className="box" style={{ padding: 0, overflow: 'hidden' }}><div className="righe" style={{ padding: 0 }}>
            {l.slice(0, 20).map((x, i) => (
              <button key={`${x.id}-${i}`} className="r" style={{ padding: '10px 14px', width: '100%', textAlign: 'left' }} onClick={() => vai(x.dove, x.id)}>
                <span className="m"><b>{x.tit}</b><small>{x.sotto}</small></span><span className="z">›</span></button>
            ))}
          </div></div>
        </div>
      ))}
    </>
  );
}
