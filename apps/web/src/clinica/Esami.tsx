/*
 * Esami e visite (vecchia app: vistaEsami, _sezioneMediaci) (i documenti stanno in Documenti.tsx)
 * (vistaDocumenti): stessi eventi, raggruppati per tipo, con fascia colorata dell'area.
 */
import { useEffect, useRef, useState } from 'react';
import type { Evento } from '@quadro/shared';
import { TIPI_EVENTO, cortoEv, daFissare } from './comuni';
import type { Comuni } from './Quadro';
import { COSE } from './cose';
import { TondoMedico, areaMedico } from './Medico';
import { Premibile } from './MenuCosa';

/** L'icona di un passo: quella della cosa scelta dal ＋ (un vaccino 💉, un intervento 🔧), poi quella del tipo. */
const icoPasso = (e: Evento) => (e.genere && COSE.find((x) => x.k === e.genere)?.ico) || TIPI_EVENTO[e.tipo]?.icona;
const OSPEDALE = ['pronto_soccorso', 'ricovero', 'intervento'];
/* 17/12/2026: un intervento o un vaccino non è una visita specialistica; terapie, sintomi e certificati prima qui non comparivano.
   Ogni passo sta in un gruppo solo; le prime tre ci sono sempre, le altre quando hanno qualcosa. */
const CATEGORIE: { k: string; tipo: string; eti: string; icona: string; sempre?: boolean; sua: (e: Evento) => boolean }[] = [
  { k: 'visite', tipo: 'visita', eti: 'Visite', icona: '🏥', sempre: true, sua: (e) => e.tipo === 'visita' && !OSPEDALE.includes(e.genere) && !['vaccino', 'certificato', 'fisioterapia'].includes(e.genere) },
  { k: 'esami', tipo: 'esame', eti: 'Esami di laboratorio', icona: '🔬', sempre: true, sua: (e) => e.tipo === 'esame' && e.genere !== 'vaccino' },
  { k: 'imaging', tipo: 'imaging', eti: 'Imaging e radiologia', icona: '📡', sempre: true, sua: (e) => e.tipo === 'imaging' },
  { k: 'ospedale', tipo: 'visita', eti: 'Pronto soccorso, ricoveri e interventi', icona: '🚑', sua: (e) => OSPEDALE.includes(e.genere) },
  { k: 'terapie', tipo: 'terapia', eti: 'Terapie e riabilitazione', icona: '🦶', sua: (e) => e.genere === 'fisioterapia' || (e.tipo === 'terapia' && !['vaccino', 'certificato', ...OSPEDALE].includes(e.genere)) },
  { k: 'vaccini', tipo: 'vaccino', eti: 'Vaccini', icona: '💉', sua: (e) => e.genere === 'vaccino' },
  { k: 'altro', tipo: 'nota', eti: 'Sintomi, note e certificati', icona: '📝', sua: (e) => e.genere === 'certificato' || (e.tipo === 'nota' && !['vaccino', 'fisioterapia', ...OSPEDALE].includes(e.genere)) },
];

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
          <span className="ev-tile" style={{ ['--c' as string]: TIPI_EVENTO[e.tipo]?.colore ?? 'var(--nota)' }} aria-hidden="true">{icoPasso(e)}{area && <i title={aree.nome(area)}>{aree.icona(area)}</i>}</span>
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
  /* dalla ricerca: il medico si apre con le sue visite, e ci si va sopra */
  const suo = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!fuoco) return; setAperto(fuoco); const t = setTimeout(() => suo.current?.scrollIntoView({ block: 'center' }), 80); return () => clearTimeout(t); }, [fuoco]);
  /* 0044: il medico di base sta in rubrica; il testo nel profilo resta solo per una scheda in bozza */
  const soloTesto = d.profilo.mdb_nome && !d.medici.some((m) => m.di_base) ? 1 : 0;
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        <p className="lead" style={{ margin: 0, flex: 1 }}>Esami e visite</p>
        {puoScrivere && <><button className="act" onClick={() => nuovo('visita')}>+ visita</button><button className="act" onClick={() => nuovo('esame')}>+ esame</button></>}
      </div>
      {CATEGORIE.map((cat) => {
        const lista = d.eventi.filter(cat.sua).sort((a, b) => (a.data < b.data ? 1 : -1));
        if (!lista.length && !cat.sempre) return null;
        return (
          <div key={cat.k}>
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
        {d.medici.map((m) => { const area = areaMedico(m.id, m.specialita, d), su = aperto === m.id;
          const sue = d.eventi.filter((e) => e.medico_id === m.id || e.altri_medici.includes(m.id)).sort((a, b) => b.data.localeCompare(a.data)), dopo = d.agenda.filter((s) => !s.fatto && s.medico_id === m.id);
          return (
          <div key={m.id} ref={fuoco === m.id ? suo : undefined} className="dr" style={{ ['--c' as string]: aree.colore(area) }}>
            <div className="dr-testa">
              <TondoMedico nome={m.nome} area={area} aree={aree} grande />
              <span className="dr-chi">{(m.di_base || m.preferito || m.specialita) && <span className="dr-spec">{m.di_base ? '🩺 Medico di base' : [m.preferito && '⭐', m.specialita || 'di riferimento'].filter(Boolean).join(' ')}</span>}<b className="dr-nome">{m.nome}</b></span>
              {puoScrivere && <button type="button" className="dr-mod" onClick={() => modifica('medici', m.id)} aria-label={`Modifica ${m.nome}`}>✎</button>}
            </div>
            {sue.length + dopo.length > 0 && <button type="button" className="dr-conta" aria-expanded={su} onClick={() => setAperto(su ? null : m.id)}>
              {[sue.length && `${sue.length} ${sue.length === 1 ? 'visita o esame' : 'visite ed esami'}`, dopo.length && `${dopo.length} da fare`].filter(Boolean).join(' · ')}<span aria-hidden="true">{su ? '▴' : '▾'}</span></button>}
            {su && <div className="dr-sue">
              {dopo.map((s) => <button key={s.id} type="button" onClick={() => c.vai('agenda', s.id)}><span aria-hidden="true">🗓️</span><span><b>{s.tit}</b><small>da fare · {s.data ? cortoEv(s) : daFissare(s)}</small></span><span aria-hidden="true">›</span></button>)}
              {sue.map((e) => <button key={e.id} type="button" onClick={() => c.vai('storia', e.id)}><span aria-hidden="true">{icoPasso(e)}</span><span><b>{e.tit || TIPI_EVENTO[e.tipo]?.eti}</b><small>{cortoEv(e)}{e.dove && ` · ${e.dove}`}</small></span><span aria-hidden="true">›</span></button>)}
            </div>}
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
