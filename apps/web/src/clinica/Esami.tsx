/*
 * Esami e visite (vecchia app: vistaEsami, _sezioneMediaci) (i documenti stanno in Documenti.tsx)
 * (vistaDocumenti): stessi eventi, raggruppati per tipo, con fascia colorata dell'area.
 */
import { useEffect, useState } from 'react';
import type { Evento } from '@quadro/shared';
import { TIPI_EVENTO, corto } from './comuni';
import type { Comuni } from './Quadro';
import { Premibile } from './MenuCosa';

const CATEGORIE = [
  { tipo: 'visita', eti: 'Visite specialistiche', icona: '🏥' },
  { tipo: 'esame', eti: 'Esami di laboratorio', icona: '🔬' },
  { tipo: 'imaging', eti: 'Imaging e radiologia', icona: '📡' },
] as const;

export function RigaEvento({ e, c, aperta, apri }: { e: Evento; c: Comuni; aperta: boolean; apri: () => void }) {
  const { d, aree } = c;
  const mis = d.misure.filter((m) => m.evento_id === e.id).length;
  const area = e.aree[0];
  const medico = e.medico_id ? d.medici.find((m) => m.id === e.medico_id)?.nome : e.chi;
  const sotto = [medico && !(e.tit || '').includes(medico) ? medico : '', e.dove].filter(Boolean).join(' · ');
  // si apre sempre nel pannello (lo stesso ovunque), mai la vecchia scheda in linea
  void aperta; void apri;
  return (
    <div className="evbox" style={{ marginBottom: 6 }}>
      <span className="evbox-band" style={{ background: TIPI_EVENTO[e.tipo]?.colore ?? 'var(--nota)' }} title={TIPI_EVENTO[e.tipo]?.eti} />
      <div className="evbox-body">
        <Premibile cosa={{ tipo: 'evento', id: e.id }} c={c} onClick={() => c.vai('storia', e.id)} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '11px 14px', width: '100%', textAlign: 'left' }}>
          <span className="ev-tile" style={{ ['--c' as string]: TIPI_EVENTO[e.tipo]?.colore ?? 'var(--nota)' }} aria-hidden="true">{TIPI_EVENTO[e.tipo]?.icona}{area && <i title={aree.nome(area)}>{aree.icona(area)}</i>}</span>
          <span style={{ fontSize: 12, color: 'var(--ink-3)', minWidth: 72, flexShrink: 0 }}>{corto(e.data)}{e.ora && <><br />{e.ora}</>}</span>
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
            <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 13.5 }}>{e.tit || TIPI_EVENTO[e.tipo]?.eti}</b>
            {sotto && <small style={{ display: 'block', color: 'var(--ink-3)', fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sotto}</small>}
          </span>
          <span style={{ display: 'flex', gap: 4, alignItems: 'center', flexShrink: 0 }}>
            {e.allegati.length > 0 && <span style={{ fontSize: 12 }} title="allegati">📎</span>}
            {mis > 0 && <span className="tag" style={{ whiteSpace: 'nowrap' }}>📊 {mis} val.</span>}
          </span>
        </Premibile>
      </div>
    </div>
  );
}

export function Esami(c: Comuni) {
  const { d, nuovo, modifica, fuoco, puoScrivere } = c;
  const [aperto, setAperto] = useState<string | null>(fuoco ?? null);
  useEffect(() => { if (fuoco) setAperto(fuoco); }, [fuoco]);
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        <p className="lead" style={{ margin: 0, flex: 1 }}>Esami e visite</p>
        {puoScrivere && <><button className="act" onClick={() => nuovo('visita')}>+ visita</button><button className="act" onClick={() => nuovo('esame')}>+ esame</button></>}
      </div>
      {CATEGORIE.map((cat) => {
        const lista = d.eventi.filter((e) => e.tipo === cat.tipo).sort((a, b) => (a.data < b.data ? 1 : -1));
        return (
          <div key={cat.tipo}>
            <p className="lista-sez" style={{ ['--c' as string]: TIPI_EVENTO[cat.tipo]?.colore ?? 'var(--nota)' }}><span aria-hidden="true">{cat.icona}</span>{cat.eti}{lista.length > 0 && <em>{lista.length}</em>}</p>
            {!lista.length ? <p className="empty">Niente ancora.</p> : lista.map((e) => (
              <RigaEvento key={e.id} e={e} c={c} aperta={aperto === e.id} apri={() => setAperto(aperto === e.id ? null : e.id)} />
            ))}
          </div>
        );
      })}

      <p className="lead" style={{ marginTop: 28 }}>👨‍⚕️ Medici{puoScrivere && <button className="act" onClick={() => nuovo('medici')}>+ aggiungi</button>}</p>
      {!d.medici.length && !d.profilo.mdb_nome ? <p className="empty">Nessun medico in rubrica. Aggiungi chi segue la persona: specialità, struttura, telefono e orari.</p> : (
        <div className="box" style={{ padding: 0, overflow: 'hidden' }}><div className="righe" style={{ padding: 0 }}>
          {d.profilo.mdb_nome && (
            <div className="r" style={{ padding: '10px 14px' }}><span className="w" style={{ minWidth: 56, fontSize: 12 }}>di base</span>
              <span className="m"><b>{d.profilo.mdb_nome}</b><small>{[d.profilo.mdb_indirizzo, d.profilo.mdb_telefono, d.profilo.mdb_cellulare].filter(Boolean).join(' · ')}</small></span></div>
          )}
          {d.medici.map((m) => (
            <div key={m.id} className="r" style={{ padding: '10px 14px' }}>
              <span className="w" style={{ minWidth: 56, fontSize: 12 }}>{m.specialita || '—'}</span>
              <span className="m"><b>{m.nome}</b>
                <small>{[m.struttura, m.indirizzo || m.struttura_indirizzo].filter(Boolean).join(' · ')}</small>
                {(m.tel || m.cell || m.struttura_tel || m.email) && <small>
                  {[m.tel, m.cell, m.struttura_tel].filter(Boolean).map((t) => <a key={t} className="drlink" href={`tel:${t.replace(/\s/g, '')}`} style={{ marginRight: 8 }}>📞 {t}</a>)}
                  {m.email && <a className="drlink" href={`mailto:${m.email}`}>✉ {m.email}</a>}</small>}
                {m.orari && <small>🕒 {m.orari}</small>}
              </span>
              <span className="z" style={{ fontSize: 11 }}>{m.eventi + m.impegni > 0 ? `${m.eventi} eventi · ${m.impegni} impegni` : ''}</span>
              {puoScrivere && <button className="icon" onClick={() => modifica('medici', m.id)} title="modifica">✏</button>}
            </div>
          ))}
        </div></div>
      )}
    </>
  );
}
