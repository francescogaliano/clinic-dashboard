/*
 * Agenda (vecchia app: vistaImpegni): in ritardo, entro un mese, piu' avanti,
 * da fissare, fatti. Un impegno che ne prepara un altro nello stesso blocco
 * compare annidato sotto di lui (un solo livello, mai catene).
 */
import { LinkDoc } from './Documenti';
import { useEffect, useState } from 'react';
import type { Impegno } from '@quadro/shared';
import { TIPI_EVENTO, corto, fraQuanto, gg, mese, oggiIso } from './comuni';
import type { Comuni } from './Quadro';
import { azioni } from './dati';
import { impegniAperti } from './Panoramica';
import { Passaggi } from './Passaggi';

function ics(s: Impegno) {
  const giorno = s.data!.replace(/-/g, '');
  const esc = (t: string) => t.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
  const inizio = s.ora ? `DTSTART:${giorno}T${s.ora.replace(':', '')}00` : `DTSTART;VALUE=DATE:${giorno}`;
  const testo = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Quadro//IT', 'BEGIN:VEVENT', `UID:${s.id}@quadro`, inizio, `SUMMARY:${esc(s.tit)}`,
    s.dove ? `LOCATION:${esc(s.dove)}` : '', s.porta ? `DESCRIPTION:${esc(`Da portare: ${s.porta}`)}` : '', 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([testo], { type: 'text/calendar' }));
  a.download = 'appuntamento.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function Agenda(c: Comuni) {
  const { d, nuovo, fuoco } = c;
  const [mostraFatti, setMostraFatti] = useState(false);
  useEffect(() => { if (fuoco) document.getElementById(`imp-${fuoco}`)?.scrollIntoView({ block: 'center' }); }, [fuoco]);
  const ap = impegniAperti(d.agenda);
  const blocco = (s: Impegno) => (!s.data ? 'dafissare' : gg(s.data) < 0 ? 'late' : gg(s.data) <= 30 ? 'm1' : 'dopo');
  const padreDi = new Map<string, Impegno>();
  ap.forEach((s) => { const p = s.per_id ? ap.find((x) => x.id === s.per_id) : null; if (p && blocco(p) === blocco(s)) padreDi.set(s.id, p); });
  const figliDi = new Map<string, Impegno[]>(), annidati = new Set<string>();
  ap.forEach((s) => { const p = padreDi.get(s.id); if (!p || padreDi.has(p.id)) return; figliDi.set(p.id, [...(figliDi.get(p.id) ?? []), s]); annidati.add(s.id); });
  const da = ap.filter((s) => !s.data).sort((a, b) => (a.entro ?? '9999').localeCompare(b.entro ?? '9999'));
  const blocchi: [string, Impegno[], string, string?][] = [
    ['In ritardo', ap.filter((s) => blocco(s) === 'late'), 'late'],
    ['Entro un mese', ap.filter((s) => blocco(s) === 'm1'), 'soon'],
    ['Appuntamenti presi più avanti', ap.filter((s) => blocco(s) === 'dopo'), ''],
    ['Da fissare', da, 'dafissare', 'Controlli consigliati ma senza appuntamento: quando lo prendi, segna data e ora.'],
  ];
  const fatti = d.agenda.filter((s) => s.fatto);
  return (
    <>
      <p className="lead">{ap.length} in programma{c.puoScrivere && <button className="act" onClick={() => nuovo('agenda')}>+ aggiungi</button>}</p>
      {!ap.length && <p className="empty">Nessun impegno in programma.</p>}
      {blocchi.map(([tit, lista, cl, sub]) => {
        const l = lista.filter((s) => !annidati.has(s.id));
        if (!l.length) return null;
        return (
          <div key={tit}>
            <p className="dom">{tit}</p>
            {sub && <p style={{ fontSize: 12, color: 'var(--ink-3)', margin: '-4px 0 8px' }}>{sub}</p>}
            <div className="due">
              {l.map((s) => <div key={s.id}><Carta s={s} cl={cl} c={c} />{(figliDi.get(s.id) ?? []).map((f) => <Carta key={f.id} s={f} cl={cl} c={c} figlio />)}</div>)}
            </div>
          </div>
        );
      })}
      {fatti.length > 0 && (
        <>
          <p className="lead" style={{ marginTop: 28 }}><button className="icon" onClick={() => setMostraFatti(!mostraFatti)} aria-expanded={mostraFatti}>{mostraFatti ? '▾' : '▸'} {fatti.length} fatti</button></p>
          {mostraFatti && <div className="box" style={{ padding: 0, overflow: 'hidden' }}><div className="righe" style={{ padding: 0 }}>
            {fatti.map((s) => {
              const ev = s.evento_id ? d.eventi.find((e) => e.id === s.evento_id) : null;
              return (
                <div key={s.id} className="r" style={{ padding: '8px 14px', opacity: 0.75 }}>
                  <span className="w">{corto(s.data ?? s.entro)}</span>
                  <span className="m">{s.tit}{ev && <small>✓ {ev.tit} del {corto(ev.data)}</small>}</span>
                  {c.puoScrivere && <button className="mini" onClick={() => void c.esegui(azioni.riapri(s.id))}>riapri</button>}
                </div>
              );
            })}
          </div></div>}
        </>
      )}
    </>
  );
}

export function Carta({ s, cl, c, figlio = false }: { s: Impegno; cl: string; c: Comuni; figlio?: boolean }) {
  const { d, aree, esegui, modifica, puoScrivere } = c;
  const [fissa, setFissa] = useState(false);
  const [chiudi, setChiudi] = useState(false);
  const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!;
  const area = s.aree[0];
  const per = s.per_id ? d.agenda.find((x) => x.id === s.per_id) : null;
  const medico = s.medico_id ? d.medici.find((m) => m.id === s.medico_id)?.nome : s.chi;
  const noData = !s.data;
  const g = gg(s.data);
  const q1 = noData ? <b>da fissare</b> : <>{corto(s.data)}{s.ora && ` · ore ${s.ora}`}</>;
  const q2 = noData ? (s.entro ? `verso ${mese(s.entro)} · ${fraQuanto(s.entro)}` : 'quando non indicato') : g < 0 ? `in ritardo di ${-g} gg` : fraQuanto(s.data);
  const parti = [s.dove, medico, s.note].filter(Boolean) as string[];
  const candidati = d.eventi.filter((e) => gg(e.data) >= -60).sort((a, b) => (a.data < b.data ? 1 : -1)).slice(0, 12);
  return (
    <div id={`imp-${s.id}`} className={`evbox scbox${noData ? ' dafissare' : cl ? ` ${cl}` : ''}`} style={figlio ? { marginLeft: 22 } : undefined}>
      <span className="evbox-band" style={{ background: area ? aree.colore(area) : t.colore }} title={aree.nome(area) || t.eti} />
      <div className="evbox-body sc-body">
        <div className="sc-main">
          <span className="sc-ico">{area ? aree.icona(area) : t.icona}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3>{figlio && <span style={{ color: 'var(--ink-3)', fontWeight: 400 }}>↳ </span>}{s.tit}<span className="sc-tipo" style={{ color: t.colore }}>{t.eti}</span></h3>
            {(parti.length > 0 || s.porta || (per && !figlio)) && (
              <p className="s">{parti.join(' · ')}{s.porta && <>{parti.length ? ' · ' : ''}<span style={{ color: 'var(--ink-2)' }}>da portare:</span> {s.porta}</>}
                {per && !figlio && <> · <b>serve per:</b> {per.tit}</>}</p>
            )}
            {s.domande && <p className="s" style={{ whiteSpace: 'pre-line' }}>❓ {s.domande}</p>}
          </div>
          <div className="sc-when"><span className="q1">{q1}</span><span className="q2">{q2}</span></div>
        </div>
        {s.allegati.length > 0 && <div className="sc-doc">{s.allegati.map((a) => <LinkDoc key={a.id} a={a} />)}</div>}
        <Passaggi s={s} c={c} prenota={() => setFissa(true)} chiudi={() => setChiudi(true)} />
        {puoScrivere && fissa && (
          <form className="sc-az" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void esegui(azioni.fissa(s.id, String(f.get('data')), String(f.get('ora') ?? ''))).then(() => setFissa(false)); }}>
            <label style={{ fontSize: 12 }}>Giorno <input type="date" name="data" required min={oggiIso()} style={{ width: 'auto', padding: '4px 8px' }} /></label>
            <label style={{ fontSize: 12 }}>Ora <input type="time" name="ora" style={{ width: 'auto', padding: '4px 8px' }} /></label>
            <button className="mini">conferma</button><button type="button" className="icon" onClick={() => setFissa(false)}>annulla</button>
          </form>
        )}
        {puoScrivere && chiudi && (
          <div className="sc-az" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <span style={{ fontSize: 12.5, color: 'var(--ink-2)' }}>Fatto. Collegalo alla visita o all'esame registrato, se c'è:</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {candidati.map((e) => <button key={e.id} className="mini" onClick={() => void esegui(azioni.fatto(s.id, e.id))}>{corto(e.data)} · {e.tit}</button>)}
              <button className="mini" onClick={() => void esegui(azioni.fatto(s.id))}>senza collegamento</button>
              <button className="icon" onClick={() => setChiudi(false)}>annulla</button>
            </div>
          </div>
        )}
        {puoScrivere && !fissa && !chiudi && (
          <div className="sc-az">
            {noData ? <button className="mini" onClick={() => setFissa(true)}>📌 ho preso appuntamento</button> : <>
              <button className="mini" onClick={() => ics(s)}>+ cal</button>
              <button className="mini" onClick={() => void esegui(azioni.modifica('agenda', s.id, { data: null }))}>non è ancora fissata</button>
            </>}
            {(s.tipo === 'visita' || s.tipo === 'esame') && <button className="mini" onClick={() => c.nuovo(`foglio:${s.id}`)}>foglio da portare</button>}
            <button className="mini" onClick={() => c.nuovo(`agenda:per:${s.id}`)}>+ esame da portare</button>
            <button className="mini" onClick={() => setChiudi(true)}>fatto</button>
            <button className="icon" onClick={() => modifica('agenda', s.id)}>modifica</button>
          </div>
        )}
      </div>
    </div>
  );
}
