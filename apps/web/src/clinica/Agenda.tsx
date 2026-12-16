/*
 * Agenda (vecchia app: vistaImpegni): in ritardo, entro un mese, più avanti,
 * da fissare, fatti. Un impegno che ne prepara un altro nello stesso blocco
 * compare annidato sotto di lui (un solo livello, mai catene).
 */
import { nomeFatto } from './Impegno';
import { Modifichi } from './Apri';
import { CollegatoA } from './Legami';
import { LinkDoc } from './Documenti';
import { useEffect, useState } from 'react';
import type { Impegno } from '@quadro/shared';
import { TIPI_EVENTO, corto, fraQuanto, gg, mese, oggiIso, cortoEv, delEv } from './comuni';
import type { Comuni } from './Quadro';
import { Premibile } from './MenuCosa';
import { azioni } from './dati';
import { inBreve } from './cartellina';
import { impegniAperti } from './Panoramica';
import { Passaggi, prossimaMossa } from './Passaggi';
import { Data, FoglioBasso, useTelefono } from './Telefono';
import { coloreDi, nomeDi, percorsi, percorsoDi } from './Percorsi';

export function ics(s: Impegno, d: Comuni['d']) {
  const giorno = s.data!.replace(/-/g, '');
  const esc = (t: string) => t.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
  const inizio = s.ora ? `DTSTART:${giorno}T${s.ora.replace(':', '')}00` : `DTSTART;VALUE=DATE:${giorno}`;
  const testo = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Quadro//IT', 'BEGIN:VEVENT', `UID:${s.id}@quadro`, inizio, `SUMMARY:${esc(s.tit)}`,
    s.dove ? `LOCATION:${esc(s.dove)}` : '', inBreve(s, d) ? `DESCRIPTION:${esc(`Da portare: ${inBreve(s, d)}`)}` : '', 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([testo], { type: 'text/calendar' }));
  a.download = 'appuntamento.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function Agenda(c: Comuni) {
  const telefono = useTelefono();
  return telefono ? <AgendaTelefono {...c} /> : <AgendaLarga {...c} />;
}

function AgendaLarga(c: Comuni) {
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
                  <span className="w">{s.fatto_il && s.fatto_il <= oggiIso() ? corto(s.fatto_il) : '✓'}</span>
                  <span className="m">{s.tit}{ev && <small>✓ {ev.tit} {delEv(ev)}</small>}</span>
                  {c.puoScrivere && <button className="mini" onClick={() => void c.esegui(azioni.nonFatto(s))}>↩ non è stato fatto</button>}
                </div>
              );
            })}
          </div></div>}
        </>
      )}
    </>
  );
}

/* ------------------------------------------------------------ telefono
   Una riga per impegno: titolo, tipo e quando, e solo il prossimo passo. Tutto il resto
   (passaggi, canale, cosa portare, «fatto») sta nel foglio che si apre toccando la riga. */

/** Il prossimo passo in poche parole: «prenotare», «chiedere l'impegnativa»… (null se non c'è niente da fare ora). */
export function passoBreve(s: Impegno): string | null {
  const m = prossimaMossa(s);
  if (!m) return s.fatto ? null : !s.data ? (s.tipo === 'sentire' ? 'chiamare o scrivere al medico' : ['visita', 'esame', 'imaging'].includes(s.tipo) ? 'prendere appuntamento' : s.entro ? `entro il ${corto(s.entro)}` : null) : gg(s.data) < 0 ? 'segnare se è stato fatto' : null;
  switch (m.p.chiave) {
    case 'impegnativa': return "chiedere l'impegnativa";
    case 'prenotazione': return 'prenotare';
    case 'ticket': return 'pagare il ticket';
    case 'fatto': return s.data && gg(s.data) >= 0 ? null : 'segnare se è stato fatto';
    case 'referto': return 'ritirare il referto';
    case 'riportato': return 'portare il referto allo specialista';
    case 'fattura': return 'allegare la fattura';
    default: return m.p.etichetta.toLowerCase() || null;
  }
}

function AgendaTelefono(c: Comuni) { return <AgendaRighe c={c} area="tutte" conFatti />; }

/**
 * L'agenda a righe: in ritardo, entro un mese, più avanti, da fissare. È la parte «da fare» della
 * scheda «Calendario» (sopra la riga «oggi»): ogni riga dice anche a quale percorso appartiene.
 */
export function AgendaRighe({ c, area, conFatti = false }: { c: Comuni; area: string; conFatti?: boolean }) {
  const { d, aree, nuovo, fuoco, vai, puoScrivere } = c;
  const [mostraFatti, setMostraFatti] = useState(false);
  useEffect(() => { if (fuoco) document.getElementById(`imp-${fuoco}`)?.scrollIntoView({ block: 'center' }); }, [fuoco]);
  const di = percorsoDi(percorsi(d));
  const percorsoDel = (s: Impegno) => { const q = s.origine_id ? di.get(s.origine_id) : undefined; return q && q.membri.length > 1 ? q : null; };
  const ap = impegniAperti(d.agenda).filter((s) => area === 'tutte' || s.aree.includes(area));
  const blocco = (s: Impegno) => (!s.data ? 'dafissare' : gg(s.data) < 0 ? 'late' : gg(s.data) <= 30 ? 'm1' : 'dopo');
  /* chi serve per un altro impegno dello stesso blocco gli sta sotto, rientrato (un livello solo) */
  const padre = (s: Impegno) => { const p = s.per_id ? ap.find((x) => x.id === s.per_id) : null; return p && blocco(p) === blocco(s) && !p.per_id ? p : null; };
  const figli = (p: Impegno) => ap.filter((s) => padre(s)?.id === p.id);
  const blocchi: [string, Impegno[]][] = [
    ['In ritardo', ap.filter((s) => blocco(s) === 'late')],
    ['Entro un mese', ap.filter((s) => blocco(s) === 'm1')],
    ['Più avanti', ap.filter((s) => blocco(s) === 'dopo')],
    ['Da fissare', ap.filter((s) => !s.data).sort((a, b) => (a.entro ?? '9999').localeCompare(b.entro ?? '9999'))],
  ];
  const inArea = (s: Impegno) => area === 'tutte' || s.aree.includes(area);
  const fatti = [...d.agenda.filter((s) => s.fatto), ...d.nonSiFa].filter(inArea).sort((a, b) => ((b.non_si_fa ?? b.fatto_il ?? b.data ?? b.entro ?? '') < (a.non_si_fa ?? a.fatto_il ?? a.data ?? a.entro ?? '') ? -1 : 1));

  const Riga = ({ s, rientro }: { s: Impegno; rientro?: boolean }) => {
    const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!;
    const area = s.aree[0];
    const g = gg(s.data);
    const passo = passoBreve(s);
    const per = s.per_id ? d.agenda.find((x) => x.id === s.per_id) : null;
    const quando = !s.data ? (s.entro ? `entro ${mese(s.entro)} · ${fraQuanto(s.entro)}` : 'senza data')
      : [s.ora, s.dove].filter(Boolean).join(' · ') || fraQuanto(s.data);
    const sotto = [inBreve(s, d) && `Da portare: ${inBreve(s, d)}`, s.allegati.length > 0 && `📎 ${s.allegati.length === 1 ? '1 documento' : `${s.allegati.length} documenti`}`, per && `serve per ${per.tit}`].filter(Boolean).join(' · ');
    /* stessa veste dell'archivio (13/12/2026): banda e riquadro del tipo, l'area come etichetta, la data a parte */
    const ritardo = Boolean(s.data && g < 0);
    return (
      <Premibile cosa={{ tipo: 'impegno', id: s.id }} c={c} id={`imp-${s.id}`} className={`ag-riga${rientro ? ' rientro' : ''}${ritardo ? ' tardi' : ''}`}
        style={{ ['--c' as string]: t.colore }} onClick={() => vai('agenda', s.id)}>
        <span className="ev-tile" style={{ ['--c' as string]: t.colore }} aria-hidden="true">{t.icona}{area && <i title={aree.nome(area)}>{aree.icona(area)}</i>}</span>
        <span className="ag-quando">{s.data ? <><b>{Number(s.data.slice(8, 10))}</b><small>{new Date(`${s.data}T12:00:00`).toLocaleDateString('it-IT', { month: 'short' })}</small></> : <small>da<br />fissare</small>}</span>
        <span className="ag-t">
          <b>{s.tit}</b>
          <small>{ritardo ? <span className="ag-rit">in ritardo di {-g} {-g === 1 ? 'giorno' : 'giorni'}</span> : <>{t.eti} · {quando}</>}</small>
          {sotto && <em>{sotto}</em>}
          {passo && <span className="ag-passo">→ {passo}</span>}
          {(() => { const q = percorsoDel(s); return q ? <span className="tf-perc" style={{ ['--p' as string]: coloreDi(q, c) }}><i />{nomeDi(q, d)}</span> : null; })()}
        </span>
        <span className="tf-vai" aria-hidden="true">›</span>
      </Premibile>
    );
  };

  return (
    <div className="tf">
      {!ap.length && <p className="empty">Nessun impegno in programma.</p>}
      {blocchi.map(([tit, lista], i) => {
        const radici = lista.filter((s) => !padre(s));
        if (!radici.length) return null;
        return (
          <section key={tit}>
            <div className="tf-sez"><span className="tf-lab" style={tit === 'In ritardo' ? { color: 'var(--male)' } : undefined}>{tit} · {lista.length}</span>
              {i === 0 || (puoScrivere && blocchi.slice(0, i).every(([, l]) => !l.length)) ? puoScrivere && <button type="button" className="tf-link" onClick={() => nuovo('agenda')}>＋ impegno</button> : null}</div>
            {radici.map((s) => <div key={s.id}><Riga s={s} />{figli(s).map((f) => <Riga key={f.id} s={f} rientro />)}</div>)}
          </section>
        );
      })}
      {conFatti && fatti.length > 0 && <>
        <button type="button" className="tf-riga tf-fatti" aria-expanded={mostraFatti} onClick={() => setMostraFatti(!mostraFatti)}>
          <span className="tf-ico" aria-hidden="true">✓</span><span className="tf-t"><b>Impegni chiusi · {fatti.length}</b><small>fatti o «non si farà»; visite ed esami registrati sono in Archivio</small></span><span className="tf-vai" aria-hidden="true">{mostraFatti ? '▾' : '›'}</span>
        </button>
        {mostraFatti && fatti.map((s) => (
          <button type="button" key={s.id} className="tf-riga tf-spento" onClick={() => vai('agenda', s.id)}>
            <span className="tf-ico" aria-hidden="true">{(TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!).icona}</span>
            <span className="tf-t"><b style={s.non_si_fa ? { textDecoration: 'line-through' } : undefined}>{s.tit}</b><small>{s.non_si_fa ? `non si farà · segnato il ${corto(s.non_si_fa)}` : s.fatto_il && s.fatto_il <= oggiIso() ? `fatto il ${corto(s.fatto_il)}` : 'fatto'}</small></span><span className="tf-vai" aria-hidden="true">›</span>
          </button>
        ))}
      </>}
    </div>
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
  const q1 = noData ? <b>da prenotare</b> : <>{cortoEv(s)}{s.ora && ` · ore ${s.ora}`}</>;
  const q2 = noData ? (s.entro ? `entro ${mese(s.entro)} · ${fraQuanto(s.entro)}` : 'quando non indicato') : g < 0 ? `in ritardo di ${-g} gg` : fraQuanto(s.data);
  const parti = [s.dove, medico, s.note].filter(Boolean) as string[];
  const gruppo = (t: string) => (t === 'esame' || t === 'imaging' ? 'e' : t);
  // anche le registrazioni che chiudono già un altro impegno (un doppione, o due cose fatte in una volta)
  const candidati = d.eventi.filter((e) => gg(e.data) >= -60 && gg(e.data) <= 0 && (!['visita', 'esame', 'imaging'].includes(s.tipo) || gruppo(e.tipo) === gruppo(s.tipo)))
    .sort((a, b) => (a.data < b.data ? 1 : -1)).slice(0, 12);
  return (
    <div id={`imp-${s.id}`} className={`evbox scbox${noData ? ' dafissare' : cl ? ` ${cl}` : ''}`} style={figlio ? { marginLeft: 22 } : undefined}>
      <span className="evbox-band" style={{ background: area ? aree.colore(area) : t.colore }} title={aree.nome(area) || t.eti} />
      <div className="evbox-body sc-body">
        <div className="sc-main">
          <span className="sc-ico">{area ? aree.icona(area) : t.icona}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3>{figlio && <span style={{ color: 'var(--ink-3)', fontWeight: 400 }}>↳ </span>}{s.tit}<span className="sc-tipo" style={{ color: t.colore }}>{t.eti}</span></h3>
            {(parti.length > 0 || inBreve(s, d) || (per && !figlio)) && (
              <p className="s">{parti.join(' · ')}{inBreve(s, d) && <>{parti.length ? ' · ' : ''}<span style={{ color: 'var(--ink-2)' }}>da portare:</span> {inBreve(s, d)}</>}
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
              {candidati.map((e) => <button key={e.id} className="mini" onClick={() => void esegui(azioni.fatto(s.id, e.id))}>{cortoEv(e)} · {e.tit}</button>)}
              <button className="mini" onClick={() => void esegui(azioni.fatto(s.id))}>senza collegamento</button>
              <button className="icon" onClick={() => setChiudi(false)}>annulla</button>
            </div>
          </div>
        )}
        {puoScrivere && !fissa && !chiudi && (
          <div className="sc-az">
            {noData ? <button className="mini" onClick={() => setFissa(true)}>📌 ho preso appuntamento</button> : <>
              <button className="mini" onClick={() => ics(s, d)}>+ cal</button>
              <button className="mini" onClick={() => void esegui(azioni.sfissa(s.id))}>non è ancora fissata</button>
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

/* ------------------------------------------------------------------ dettaglio
   La scheda di un impegno nel foglio sopra la pagina, con la stessa impostazione di quella degli
   eventi: testata (tipo, quando, titolo, dove e chi), poi sezioni con etichetta (passaggi e prossima
   mossa, cosa serve, documenti, da dove viene e cosa prepara), le azioni in fondo. */
export function DettaglioImpegno({ s, c, chiudiFoglio }: { s: Impegno; c: Comuni; chiudiFoglio: () => void }) {
  const { d, aree, esegui, modifica, puoScrivere, vai } = c;
  const [fissa, setFissa] = useState(false);
  const [chiudi, setChiudi] = useState(false);
  const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!;
  const medico = s.medico_id ? d.medici.find((m) => m.id === s.medico_id)?.nome : s.chi;
  const g = gg(s.data);
  const quando = s.fatto ? `fatto${s.data ? ` · ${cortoEv(s)}` : ''}`
    : !s.data ? (s.entro ? `da prenotare · entro ${mese(s.entro)} · ${fraQuanto(s.entro)}` : 'da prenotare')
    : `${cortoEv(s)}${s.ora ? ` · ore ${s.ora}` : ''} · ${g < 0 ? `in ritardo di ${-g} gg` : fraQuanto(s.data)}`;
  const origine = s.origine_id ? d.eventi.find((e) => e.id === s.origine_id) : null;
  const prepara = s.per_id ? d.agenda.find((x) => x.id === s.per_id) : null;
  const preparatoDa = d.agenda.filter((x) => x.per_id === s.id);
  const chiusoCon = s.evento_id ? d.eventi.find((e) => e.id === s.evento_id) : null;
  const candidati = d.eventi.filter((e) => gg(e.data) >= -60).sort((a, b) => (a.data < b.data ? 1 : -1)).slice(0, 12);
  const Rimando = ({ ico, col, tit, sotto, onClick }: { ico: string; col?: string; tit: string; sotto?: string; onClick: () => void }) => (
    <button className="dt-rim" onClick={onClick} style={{ ['--r' as string]: col ?? 'var(--ink-3)' }}>
      <span className="dt-rim-ico">{ico}</span><span className="dt-rim-t"><b>{tit}</b>{sotto && <small>{sotto}</small>}</span><span className="dt-vai">›</span>
    </button>
  );
  const cosaServe: [string, string][] = ([['Motivo', s.note], ['Da portare', inBreve(s, d)], ['Domande per il medico', s.domande]] as [string, string][]).filter(([, v]) => v);
  return (
    <div className="dt" style={{ ['--t' as string]: t.colore }}>
      <div className="dt-testa">
        <span className="dt-ico" style={s.fatto ? undefined : { background: 'var(--panel)', border: `2.5px dashed ${t.colore}`, color: 'var(--ink)' }} aria-hidden="true">{t.icona}</span>
        <div className="dt-tt">
          <span className="dt-q"><b>{t.eti}</b> · <span style={!s.fatto && s.data && g < 0 ? { color: 'var(--male)', fontWeight: 600 } : undefined}>{quando}</span></span>
          <h2>{s.tit}</h2>
          {(s.dove || medico || s.disciplina) && <span className="dt-sotto">{[s.dove, medico, s.disciplina].filter(Boolean).join(' · ')}</span>}
        </div>
        <div className="dt-az">
          {puoScrivere && <button className="mini" onClick={() => modifica('agenda', s.id)}>✎ modifica</button>}
          <button className="icon" onClick={chiudiFoglio} aria-label="chiudi">✕</button>
        </div>
      </div>
      {s.aree.length > 0 && <div className="dt-aree">{s.aree.map((a) => <span key={a} className="fchip a" style={{ ['--c' as string]: aree.colore(a) }}>{aree.icona(a)} {aree.nome(a)}</span>)}</div>}

      {(s.passaggi.length > 0 || (!s.fatto && ['visita', 'esame', 'imaging'].includes(s.tipo))) && <section className="dt-sez"><h3>Passaggi</h3>
        <Passaggi s={s} c={c} prenota={() => setFissa(true)} chiudi={() => setChiudi(true)} />
      </section>}

      {cosaServe.length > 0 && <section className="dt-sez"><h3>Cosa serve</h3>
        {cosaServe.map(([l, v]) => <div key={l} className="dt-campo"><span>{l}</span><p>{v}</p></div>)}
      </section>}

      {s.allegati.length > 0 && <section className="dt-sez"><h3>Documenti</h3><div className="dt-lista">
        {s.allegati.map((a) => <LinkDoc key={a.id} a={a} className="dt-doc" />)}
      </div></section>}

      {(origine || prepara || preparatoDa.length > 0 || chiusoCon) && <section className="dt-sez"><h3>Collegamenti</h3><div className="dt-lista">
        {origine && <Rimando ico={TIPI_EVENTO[origine.tipo]?.icona ?? '•'} col={TIPI_EVENTO[origine.tipo]?.colore} tit={origine.tit} sotto={`l'ha prescritto · ${cortoEv(origine)}`} onClick={() => vai('storia', origine.id)} />}
        {chiusoCon && <Rimando ico="✅" col="var(--esame)" tit={chiusoCon.tit} sotto={`fatto · ${cortoEv(chiusoCon)}`} onClick={() => vai('storia', chiusoCon.id)} />}
        {prepara && <Rimando ico="➡️" tit={prepara.tit} sotto="questo impegno serve per" onClick={() => vai('agenda', prepara.id)} />}
        {preparatoDa.map((x) => <Rimando key={x.id} ico="⬅️" tit={x.tit} sotto={`da fare prima${x.data ? ` · ${cortoEv(x)}` : ''}`} onClick={() => vai('agenda', x.id)} />)}
      </div></section>}

      <CollegatoA x={{ tipo: 'impegno', id: s.id }} c={c} propri={s.allegati.map((a) => `documento:${a.id}`)} />

      {puoScrivere && !s.fatto && fissa && (
        <section className="dt-sez"><h3>Ho preso appuntamento</h3>
          <form className="sc-az" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void esegui(azioni.fissa(s.id, String(f.get('data')), String(f.get('ora') ?? ''))).then(() => setFissa(false)); }}>
            <label style={{ fontSize: 12 }}>Giorno <input type="date" name="data" required style={{ width: 'auto', padding: '4px 8px' }} /></label>
            <label style={{ fontSize: 12 }}>Ora <input type="time" name="ora" style={{ width: 'auto', padding: '4px 8px' }} /></label>
            <button className="mini">conferma</button><button type="button" className="icon" onClick={() => setFissa(false)}>annulla</button>
          </form>
        </section>
      )}
      {puoScrivere && !s.fatto && chiudi && <FoglioFatto s={s} c={c} chiudi={() => setChiudi(false)} />}
      {puoScrivere && (
        <section className="dt-sez dt-piede">
          {s.fatto ? <button className="mini" onClick={() => void esegui(azioni.nonFatto(s))}>↩ non è stato fatto</button> : <>
            {!s.data ? <button className="mini" onClick={() => setFissa(true)}>📌 ho preso appuntamento</button> : <>
              <button className="mini" onClick={() => ics(s, d)}>📅 aggiungi al calendario</button>
              <button className="mini" onClick={() => void esegui(azioni.sfissa(s.id))}>l'appuntamento è saltato</button>
            </>}
            {(s.tipo === 'visita' || s.tipo === 'esame' || s.tipo === 'imaging') && <button className="mini" onClick={() => c.nuovo(`foglio:${s.id}`)}>🖨 foglio da portare</button>}
            <button className="mini" onClick={() => c.nuovo(`agenda:per:${s.id}`)}>＋ cosa serve prima</button>
            <button className="mini" onClick={() => setChiudi(true)}>✓ fatto</button>
          </>}
        </section>
      )}
    </div>
  );
}

/**
 * «Fatto»: un foglio dal basso, subito in vista. Quando (oggi già scelto), poi un solo pulsante.
 * Se nell'archivio c'è già la visita o l'esame, si può collegare: solo quelli plausibili (stesso
 * tipo, date vicine), non tutto l'archivio.
 */
export function FoglioFatto({ s, c, chiudi }: { s: Impegno; c: Comuni; chiudi: () => void }) {
  const oggi = oggiIso();
  const fissata = s.data && s.data !== oggi && s.data < oggi ? s.data : null;
  // un appuntamento già passato: di solito è stato fatto quel giorno
  const [quando, setQuando] = useState<'oggi' | 'fissata' | 'altro'>(fissata ? 'fissata' : 'oggi');
  const [altro, setAltro] = useState(oggi);
  const data = quando === 'oggi' ? oggi : quando === 'fissata' ? fissata! : altro;
  const vicino = (x: string) => Math.abs((Date.parse(x) - Date.parse(data)) / 86400000) <= 14;
  // una registrazione che chiude già un altro impegno si può collegare lo stesso (un doppione): si dice quale
  const chiudeGia = (evId: string) => c.d.agenda.find((x) => x.evento_id === evId && x.id !== s.id);
  const gruppo = (t: string) => (t === 'visita' || t === 'sentire' ? 'v' : t === 'esame' || t === 'imaging' ? 'e' : t);
  const prescritto = s.origine_id ? c.d.eventi.find((e) => e.id === s.origine_id)?.data ?? '' : '';
  const giaFatti = c.d.eventi.filter((e) => gruppo(e.tipo) === gruppo(s.tipo) && e.data <= oggi && e.data >= prescritto && vicino(e.data)).sort((a, b) => (a.data < b.data ? 1 : -1)).slice(0, 4);
  const t = TIPI_EVENTO[s.tipo];
  const [errore, setErrore] = useState<string>();
  // avviso (non blocca): la ricetta o la prenotazione risultano segnate dopo il giorno scelto
  const dopoIl = (() => {
    if (!data) return null;
    const p = s.passaggi.filter((x) => (x.chiave === 'prenotazione' || x.chiave === 'impegnativa') && x.stato === 'fatto' && x.fatto_il && x.fatto_il > data)
      .sort((x, y) => (x.fatto_il! > y.fatto_il! ? -1 : 1))[0];
    return p ? { cosa: p.chiave === 'prenotazione' ? 'prenotato' : 'chiesta la ricetta', il: p.fatto_il! } : null;
  })();
  const fai = (evento?: string) => {
    if (!evento && (!data || data > oggi)) { setErrore(!data ? 'Scegli il giorno in cui è stato fatto.' : 'Il giorno è nel futuro: se non è ancora fatto, lascialo in agenda.'); return; }
    chiudi(); void c.esegui(evento ? azioni.fatto(s.id, evento) : azioni.fatto(s.id, null, { data }));
  };
  return (
    <FoglioBasso titolo={nomeFatto(s.tipo)} chiudi={chiudi}>
      <Modifichi di={s.tit} cosa="che è stato fatto, e in che giorno" />
      <div className="ff-quando" role="radiogroup" aria-label="Quando">
        <span className="tf-lab">Quando</span>
        <button type="button" role="radio" aria-checked={quando === 'oggi'} className={quando === 'oggi' ? 'on' : ''} onClick={() => setQuando('oggi')}>Oggi</button>
        {fissata && <button type="button" role="radio" aria-checked={quando === 'fissata'} className={quando === 'fissata' ? 'on' : ''} onClick={() => setQuando('fissata')}>Il {corto(fissata)}<small>giorno fissato</small></button>}
        <button type="button" role="radio" aria-checked={quando === 'altro'} className={quando === 'altro' ? 'on' : ''} onClick={() => setQuando('altro')}>Un altro giorno</button>
        {quando === 'altro' && <input type="date" value={altro} max={oggi} onChange={(e) => { setAltro(e.target.value); setErrore(undefined); }} aria-label="Giorno" />}
      </div>
      {errore && <p className="im-err" role="alert">{errore}</p>}
      {dopoIl && <p className="im-nota" role="note">⚠ Risulta {dopoIl.cosa} il {corto(dopoIl.il)}, dopo il {corto(data)}. Se il giorno è giusto va bene così; se no, correggilo qui sopra.</p>}
      {giaFatti.length > 0 && <div className="ff-gia">
        <span className="tf-lab">È già nell'archivio? Se è una di queste, collegala (così non nasce un doppione)</span>
        {giaFatti.map((e) => <button key={e.id} type="button" className="tf-riga" onClick={() => fai(e.id)}>
          <span className="tf-ico" aria-hidden="true">{t?.icona ?? '•'}</span><span className="tf-t"><b>{e.tit}</b><small>{cortoEv(e)}{e.dove ? ` · ${e.dove}` : ''}{chiudeGia(e.id) ? ` · chiude già «${chiudeGia(e.id)!.tit}»: collegalo se è la stessa cosa` : ' · collega questo'}</small></span>
        </button>)}
      </div>}
      <button type="button" className="ff-ok" onClick={() => fai()}>✓ Segna fatto {data ? `il ${corto(data)}` : ''}{giaFatti.length > 0 ? ' (una registrazione nuova)' : ''}
        <small>{['esame', 'imaging'].includes(s.tipo) ? "va nell'archivio e nel percorso; poi aspetta l'esito"
          : ['visita', 'sentire'].includes(s.tipo) ? "va nell'archivio e nel percorso"
          : 'resta fra i fatti dell\'agenda, con il giorno'}</small></button>
    </FoglioBasso>
  );
}
