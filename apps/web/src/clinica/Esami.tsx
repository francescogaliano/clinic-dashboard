/*
 * Esami e visite (vecchia app: vistaEsami, _sezioneMediaci) (i documenti stanno in Documenti.tsx)
 * (vistaDocumenti): stessi eventi, raggruppati per tipo, con fascia colorata dell'area.
 */
import { useEffect, useState } from 'react';
import type { Evento } from '@quadro/shared';
import { TIPI_EVENTO, cortoEv } from './comuni';
import type { Comuni } from './Quadro';
import { TondoMedico, areaMedico } from './Medico';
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
          <span style={{ fontSize: 12, color: 'var(--ink-3)', minWidth: 64, flexShrink: 0 }}>{cortoEv(e)}{e.ora && <><br />{e.ora}</>}</span>
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
            <b style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', fontSize: 13.5, lineHeight: 1.3 }}>{e.tit || TIPI_EVENTO[e.tipo]?.eti}</b>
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
  const { d, aree, nuovo, modifica, fuoco, puoScrivere } = c;
  const [aperto, setAperto] = useState<string | null>(fuoco ?? null);
  useEffect(() => { if (fuoco) setAperto(fuoco); }, [fuoco]);
  /* 0044: il medico di base sta in rubrica; il testo nel profilo resta solo per una scheda in bozza */
  const soloTesto = d.profilo.mdb_nome && !d.medici.some((m) => m.di_base) ? 1 : 0;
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

      {/* medici: una scheda ciascuno, come il resto (13/12/2026); contatti come pulsanti che non si spezzano */}
      <p className="lista-sez" style={{ ['--c' as string]: 'var(--visita)' }}><span aria-hidden="true">👨‍⚕️</span>Medici
        {d.medici.length + soloTesto > 0 && <em>{d.medici.length + soloTesto}</em>}
        {puoScrivere && <button type="button" className="tf-link md-agg" onClick={() => nuovo('medici')}>＋ aggiungi</button>}</p>
      {!d.medici.length && !d.profilo.mdb_nome ? <p className="empty">Nessun medico in rubrica. Aggiungi chi segue la persona: specialità, struttura, telefono e orari.</p> : <>
        {soloTesto > 0 && (
          <div className="dr" style={{ ['--c' as string]: aree.colore('generale') }}>
            <div className="dr-testa"><TondoMedico nome={d.profilo.mdb_nome} area="generale" aree={aree} grande /><span className="dr-chi"><span className="dr-spec">Medico di base</span>
            <b className="dr-nome">{d.profilo.mdb_nome}</b></span></div>
            {d.profilo.mdb_indirizzo && <small className="dr-dove">📍 {d.profilo.mdb_indirizzo}</small>}
            <div className="dr-contatti">{[d.profilo.mdb_telefono, d.profilo.mdb_cellulare].filter(Boolean).map((t) => <a key={t} href={`tel:${t!.replace(/\s/g, '')}`}>📞 {t}</a>)}</div>
          </div>)}
        {d.medici.map((m) => { const area = areaMedico(m.id, m.specialita, d); return (
          <div key={m.id} className="dr" style={{ ['--c' as string]: aree.colore(area) }}>
            <div className="dr-testa">
              <TondoMedico nome={m.nome} area={area} aree={aree} grande />
              <span className="dr-chi">{(m.di_base || m.preferito || m.specialita) && <span className="dr-spec">{m.di_base ? '🩺 Medico di base' : [m.preferito && '⭐', m.specialita || 'di riferimento'].filter(Boolean).join(' ')}</span>}<b className="dr-nome">{m.nome}</b></span>
              {puoScrivere && <button type="button" className="dr-mod" onClick={() => modifica('medici', m.id)} aria-label={`Modifica ${m.nome}`}>✎</button>}
            </div>
            {m.eventi + m.impegni > 0 && <small className="dr-conta">{[m.eventi && `${m.eventi} ${m.eventi === 1 ? 'visita o esame' : 'visite ed esami'}`, m.impegni && `${m.impegni} da fare`].filter(Boolean).join(' · ')}</small>}
            {(m.struttura || m.indirizzo || m.struttura_indirizzo) && <small className="dr-dove">📍 {[m.struttura, m.indirizzo || m.struttura_indirizzo].filter(Boolean).join(' · ')}</small>}
            {(m.tel || m.cell || m.struttura_tel || m.email) && <div className="dr-contatti">
              {[m.tel, m.cell, m.struttura_tel].filter(Boolean).map((t) => <a key={t} href={`tel:${t!.replace(/\s/g, '')}`}>📞 {t}</a>)}
              {m.email && <a href={`mailto:${m.email}`}>✉ Email</a>}</div>}
            {m.orari && <small className="dr-dove" style={{ whiteSpace: 'pre-line' }}>🕒 {m.orari}</small>}
          </div>
        ); })}
      </>}
    </>
  );
}
