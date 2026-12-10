/*
 * Panoramica: lo stato a colpo d'occhio, cosa c'e' da fare e quando.
 * Stessa struttura della vecchia app (vistaOggi), senza i giudizi sui valori
 * (regola 5): niente «fuori norma», «in miglioramento», conteggi d'allarme.
 */
import { useState, type ReactNode } from 'react';
import type { Condizione, Farmaco, Impegno } from '@quadro/shared';
import { TIPI_EVENTO, corto, fraQuanto, gg, mese, oggiIso, type Aree } from './comuni';
import { azioni, type Dati } from './dati';
import { autonomia, dosiPreviste, giorniIndietro, previsteIl, residuo } from './scorte';
import type { Comuni } from './Quadro';

type Props = Comuni & { fatto: (id: string) => void };

export const quandoImpegno = (s: Impegno) => s.data ?? s.entro ?? '';
export function impegniAperti(agenda: Impegno[]) {
  return agenda.filter((s) => !s.fatto).sort((a, b) => {
    const x = gg(quandoImpegno(a)), y = gg(quandoImpegno(b));
    if (Number.isNaN(x) && Number.isNaN(y)) return 0;
    if (Number.isNaN(x)) return 1;
    if (Number.isNaN(y)) return -1;
    return x - y;
  });
}

export function Panoramica(props: Props) {
  const { d, aree, vai, nuovo, modifica, fatto, esegui, puoScrivere, nomi } = props;
  const [apTodo, setApTodo] = useState<string | null>(null);
  const ap = impegniAperti(d.agenda);
  const attivi = d.farmaci.filter((f) => !f.sospeso);
  const scorteBasse = attivi.filter((f) => { const a = autonomia(f, d.dosi); return a !== null && a <= 7; });
  const inRitardo = ap.filter((s) => s.data && gg(s.data) < 0);
  const oggi = oggiIso();

  const avvisi: ReactNode[] = [];
  if (d.profilo.allergie && !/nessun/i.test(d.profilo.allergie)) avvisi.push(<><b>Allergie:</b> {d.profilo.allergie}</>);
  scorteBasse.forEach((f) => avvisi.push(<><b>{f.nome}</b> quasi finita: circa {autonomia(f, d.dosi)} giorni ({residuo(f, d.dosi)} {f.unita})</>));
  inRitardo.forEach((s) => avvisi.push(<><b>In ritardo:</b> {s.tit}</>));
  d.documenti.filter((x) => x.valido_fino && gg(x.valido_fino) <= 30).forEach((x) => avvisi.push(
    <><b>{x.etichetta || 'Documento'}</b> {gg(x.valido_fino) < 0 ? `scaduto il ${corto(x.valido_fino)}` : `scade il ${corto(x.valido_fino)}`}</>));

  // vicini (21 giorni) completati con i successivi fino ad almeno tre
  const vicini = ap.filter((s) => gg(quandoImpegno(s)) <= 21).slice(0, 5);
  for (const s of ap) { if (vicini.length >= 3) break; if (!vicini.includes(s)) vicini.push(s); }

  const dosi = d.farmaci.flatMap((f) => previsteIl(f, oggi).map((ora) => ({ f, ora, presa: d.dosi.find((x) => x.farmaco_id === f.id && x.giorno === oggi && x.slot === ora) })))
    .sort((x, y) => (x.ora < y.ora ? -1 : 1));
  const daPrendere = dosi.filter((x) => !x.presa).length;
  const oggiDaFare = ap.filter((s) => s.data === oggi).length + daPrendere;
  const prossimo = ap.find((s) => s.data && gg(s.data) >= 0);
  const titoloOggi = oggiDaFare + inRitardo.length === 0 ? 'Niente da fare oggi'
    : [oggiDaFare ? `${oggiDaFare} ${oggiDaFare === 1 ? 'cosa' : 'cose'} da fare` : '', inRitardo.length ? `${inRitardo.length} in ritardo` : ''].filter(Boolean).join(', ');

  const inCorso = d.condizioni.filter((p) => p.stato !== 'risolto');
  const perArea = new Map<string, Condizione[]>();
  inCorso.forEach((p) => perArea.set(p.area, [...(perArea.get(p.area) ?? []), p]));
  const areeRilevanti = aree.tutte.filter((a) => perArea.has(a.id));
  const ultimo = [...d.eventi].filter((e) => e.tipo !== 'nota').sort((x, y) => (x.data < y.data ? 1 : -1))[0];

  return (
    <div className="a">
      <section className="a-hero">
        <div className="a-hero-q">Oggi, {new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        <div className="a-hero-t">{titoloOggi}</div>
        <div className="a-hero-n">
          <button onClick={() => vai('cure')}><b>{dosi.length ? `${dosi.length - daPrendere}/${dosi.length}` : '—'}</b><span>medicine prese</span></button>
          <button onClick={() => (prossimo ? vai('agenda', prossimo.id) : vai('agenda'))}><b>{prossimo ? new Date(prossimo.data + 'T00:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }) : '—'}</b><span>{prossimo ? 'prossimo impegno' : 'nessun impegno'}</span></button>
        </div>
      </section>

      {avvisi.length > 0 && <section className="a-avviso" role="status"><span aria-hidden="true">⚠️</span><div>{avvisi.map((x, i) => <div key={i}>{x}</div>)}</div></section>}

      <div className="a-sez"><h2>Da fare</h2><span>{puoScrivere && <button onClick={() => nuovo('agenda')}>+ aggiungi</button>}<button onClick={() => vai('agenda')}>Agenda ›</button></span></div>
      {ap.length === 0
        ? <section className="a-card a-vuoto">Nessun impegno in programma. Aggiungi visite, esami o promemoria.</section>
        : <section className="a-card">{vicini.map((s) => <VoceDaFare key={s.id} s={s} d={d} aree={aree} aperto={apTodo === s.id}
            apri={() => setApTodo(apTodo === s.id ? null : s.id)} vai={vai} modifica={modifica} fatto={fatto} nuovo={nuovo} />)}</section>}

      {dosi.length > 0 && <>
        <div className="a-sez"><h2>Medicine di oggi</h2><span><button onClick={() => vai('cure')}>Cure ›</button></span></div>
        <section className="a-card">
          {dosi.map(({ f, ora, presa }) => {
            const area = f.aree[0];
            return (
              <div key={`${f.id}|${ora}`} className="a-riga">
                <span className="a-ico" style={presa ? { background: 'var(--buono-bg)', color: 'var(--buono)' } : { background: tinta(area ? aree.colore(area) : '#B07A12') }}>{presa ? '✓' : area ? aree.icona(area) : '💊'}</span>
                <div className="a-testo"><b>{f.nome}{f.dose && ` ${f.dose.split(',')[0]}`}</b>
                  <small>{ora} · {presa ? `presa alle ${new Date(presa.quando).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}${nomi.get(presa.chi) ? ` da ${nomi.get(presa.chi)}` : ''}` : f.nota || f.freq}</small></div>
                {puoScrivere && (presa
                  ? <button className="a-pill a-pill-chiaro" onClick={() => void esegui(azioni.togliPresa(f.id, oggi, ora))}>annulla</button>
                  : <button className="a-pill" onClick={() => void esegui(azioni.presa(f.id, oggi, ora))}>Presa</button>)}
              </div>
            );
          })}
        </section>
      </>}

      <div className="a-sez"><h2>Il quadro</h2><span>{puoScrivere && <button onClick={() => nuovo('aree')}>aree</button>}<button onClick={() => vai('valori')}>Valori ›</button></span></div>
      <section className="a-griglia">
        {areeRilevanti.map((a) => (
          <button key={a.id} className="a-card a-tessera" onClick={() => vai('valori', a.id)}>
            <span className="a-ico" style={{ background: tinta(a.colore) }}>{aree.icona(a.id)}</span>
            <b>{a.nome}</b>
            <small>{perArea.get(a.id)!.map((p) => p.nome).join(' · ')}</small>
          </button>
        ))}
        {ultimo && (
          <button className="a-card a-tessera" onClick={() => vai('storia', ultimo.id)}>
            <span className="a-ico" style={{ background: '#EFF2F1' }}>📄</span>
            <b>Ultimo referto</b>
            <small>{ultimo.tit} · {corto(ultimo.data)}{d.misure.some((m) => m.evento_id === ultimo.id) && ` · ${d.misure.filter((m) => m.evento_id === ultimo.id).length} valori`}</small>
          </button>
        )}
        {!areeRilevanti.length && !ultimo && <div className="a-card a-vuoto" style={{ gridColumn: '1 / -1' }}>Ancora niente: aggiungi una condizione o un referto.</div>}
      </section>

      <div className="a-sez"><h2>Condizioni</h2><span>{puoScrivere && <button onClick={() => nuovo('condizioni')}>+ aggiungi</button>}</span></div>
      <ElencoCondizioni d={d} aree={aree} vai={vai} modifica={modifica} />

      <details className="a-card a-riassunto">
        <summary>Riepilogo da copiare o leggere al medico</summary>
        {comeStaAndando(d).map((x, i) => <p key={i}>{x}</p>)}
      </details>
    </div>
  );
}

/** Colore dell'area schiarito per lo sfondo delle icone (come nella bozza A). */
export function tinta(colore: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(colore);
  if (!m) return 'var(--line-soft)';
  const n = parseInt(m[1]!, 16);
  const mix = (c: number) => Math.round(c + (255 - c) * 0.86);
  return `rgb(${mix(n >> 16)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
}

function VoceDaFare({ s, d, aree, aperto, apri, vai, modifica, fatto, nuovo }: { s: Impegno; d: Dati; aree: Aree; aperto: boolean; apri: () => void } & Pick<Props, 'vai' | 'modifica' | 'fatto' | 'nuovo'>) {
  const daFissare = !s.data;
  const giorni = gg(quandoImpegno(s));
  const colData = !daFissare && giorni < 0 ? 'var(--male)' : !daFissare && giorni <= 3 ? 'var(--terapia)' : daFissare ? 'var(--ink-3)' : 'var(--ink)';
  const relativo = daFissare ? (s.entro ? `verso ${mese(s.entro)}` : 'da fissare') : giorni < 0 ? `${-giorni} gg fa` : giorni === 0 ? 'oggi' : `fra ${giorni} gg`;
  const area = s.aree[0];
  const tipo = TIPI_EVENTO[s.tipo];
  const per = s.per_id ? d.agenda.find((x) => x.id === s.per_id) : null;
  const prima = d.agenda.filter((x) => x.per_id === s.id && !x.fatto);
  const origine = s.origine_id ? d.eventi.find((e) => e.id === s.origine_id) : null;
  const medico = s.medico_id ? d.medici.find((m) => m.id === s.medico_id) : null;
  const riga = (ico: string, testo: ReactNode) => <span>{ico} {testo}</span>;
  const quando = daFissare ? (s.entro ? `entro ${new Date(s.entro + 'T00:00:00').toLocaleDateString('it-IT', { month: 'short' })}` : 'da fissare')
    : new Date(s.data + 'T00:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
  return (
    <div className="a-voce">
      <button className="a-riga" aria-expanded={aperto} onClick={apri}>
        <span className="a-ico" style={{ background: tinta(area ? aree.colore(area) : '#8B9490') }}>{area ? aree.icona(area) : tipo?.icona ?? '📌'}</span>
        <span className="a-testo"><b>{s.tit}</b><small>{[s.dove, daFissare ? 'da prenotare' : ''].filter(Boolean).join(' · ') || tipo?.eti}</small></span>
        <span className="a-quando"><b style={{ color: colData }}>{quando}</b><small>{relativo}</small></span>
      </button>
      {aperto && (
        <div className="a-dettaglio">
          {riga('📅', daFissare
            ? <><b>Da fissare</b>{s.entro ? ` — verso ${mese(s.entro)} (${fraQuanto(s.entro)})` : ' — quando non indicato'}</>
            : <><b>{corto(s.data)}</b>{s.ora && ` alle ${s.ora}`}{tipo && ` · ${tipo.eti}`}</>)}
          {area && riga(aree.icona(area), <>{aree.nome(area)}{s.disciplina && ` · ${s.disciplina}`}</>)}
          {(s.chi || medico) && riga('👨‍⚕️', medico?.nome ?? s.chi)}
          {s.note && riga('📝', s.note)}
          {s.porta && riga('🎒', `Da portare: ${s.porta}`)}
          {s.domande && riga('❓', <span style={{ whiteSpace: 'pre-line' }}>{s.domande}</span>)}
          {s.allegati.length > 0 && riga('📎', s.allegati.map((a) => a.etichetta || a.nome_file).join(', '))}
          {origine && riga('↑', <>Nasce da: <b>{origine.tit}</b> del {corto(origine.data)}</>)}
          {per && riga('→', <>Serve per: <b>{per.tit}</b></>)}
          {prima.length > 0 && riga('↳', <>Prima serve: {prima.map((x) => <b key={x.id}>{x.tit} </b>)}</>)}
          <div className="a-azioni">
            <button className="a-pill" onClick={() => fatto(s.id)}>✓ Fatto</button>
            {(s.tipo === 'visita' || s.tipo === 'esame') && <button className="a-pill a-pill-chiaro" onClick={() => nuovo(`foglio:${s.id}`)}>📄 Foglio</button>}
            <button className="a-pill a-pill-chiaro" onClick={() => vai('agenda', s.id)}>In agenda</button>
            <button className="a-pill a-pill-chiaro" onClick={() => modifica('agenda', s.id)}>Modifica</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ElencoCondizioni({ d, aree, vai, modifica }: Pick<Props, 'd' | 'aree' | 'vai' | 'modifica'>) {
  const gruppi: [Condizione['stato'], string, string][] = [['attivo', 'In corso', 'var(--male)'], ['cronico', 'Croniche / stabili', 'var(--ink-2)'], ['esito', 'Esiti e sequele', 'var(--ink-3)']];
  const risolte = d.condizioni.filter((p) => p.stato === 'risolto');
  const riga = (p: Condizione, attenuata = false) => {
    const origine = p.origine_id ? d.eventi.find((e) => e.id === p.origine_id) : null;
    return (
      <div key={p.id} className="r" style={{ padding: '10px 14px', opacity: attenuata ? 0.6 : 1 }}>
        <span className="w" style={{ fontSize: 12, minWidth: 56 }}>{corto(p.dal)}</span>
        <span className="m"><b>{p.nome}</b>
          <small>{aree.icona(p.area)} {aree.nome(p.area)}{p.disciplina && ` › ${p.disciplina}`}
            {p.tipo_esito && <span style={{ fontSize: 10, fontWeight: 700, background: 'var(--ink-3)', color: 'var(--bg)', borderRadius: 10, padding: '1px 6px', marginLeft: 4, opacity: 0.75 }}>{p.tipo_esito}</span>}
            {p.note && ` — ${p.note}`}</small>
          {origine && <small style={{ display: 'block', marginTop: 1 }}><button className="icon" style={{ fontSize: 11, color: 'var(--acc)', textDecoration: 'underline' }} onClick={() => vai('storia', origine.id)}>🔗 origine: {origine.tit} ({corto(origine.data)})</button></small>}
        </span>
        <button className="icon" onClick={() => modifica('condizioni', p.id)} title="modifica">✏</button>
      </div>
    );
  };
  const presenti = gruppi.filter(([s]) => d.condizioni.some((p) => p.stato === s));
  return (
    <>
      {presenti.map(([s, eti, col]) => (
        <div key={s}>
          <p style={{ fontSize: 11, fontWeight: 700, color: col, textTransform: 'uppercase', letterSpacing: '.06em', margin: '8px 0 4px' }}>{eti}</p>
          <div className="box" style={{ padding: 0, overflow: 'hidden' }}><div className="righe" style={{ padding: 0 }}>
            {d.condizioni.filter((p) => p.stato === s).map((p) => riga(p))}
          </div></div>
        </div>
      ))}
      {presenti.length === 0 && <p className="empty">Nessuna condizione registrata.</p>}
      {risolte.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary style={{ fontSize: 12, color: 'var(--ink-3)', cursor: 'pointer', listStyle: 'none', padding: '4px 0' }}>▸ {risolte.length} risolte nella storia</summary>
          <div className="box" style={{ padding: 0, overflow: 'hidden', marginTop: 6 }}><div className="righe" style={{ padding: 0 }}>{risolte.map((p) => riga(p, true))}</div></div>
        </details>
      )}
    </>
  );
}

/** «Come sta andando»: solo fatti registrati, nessun giudizio sui valori (regola 5). */
function comeStaAndando(d: Dati): string[] {
  const elenco = (a: string[], max = 3) => (a.length > max ? `${a.slice(0, max).join(', ')} e altri ${a.length - max}` : a.join(', '));
  const out: string[] = [];
  if (d.profilo.riassunto) out.push(d.profilo.riassunto);
  const att = d.condizioni.filter((p) => p.stato === 'attivo'), cro = d.condizioni.filter((p) => p.stato === 'cronico' || p.stato === 'esito');
  const parti = [cro.length ? `condizioni croniche/esiti: ${elenco(cro.map((x) => x.nome), 4)}` : '', att.length ? `in corso: ${elenco(att.map((x) => x.nome), 4)}` : ''].filter(Boolean);
  if (parti.length) out.push(`Condizioni registrate — ${parti.join(' · ')}.`);
  const far = d.farmaci.filter((f) => !f.sospeso);
  if (far.length) out.push(`In terapia con ${elenco(far.map((f: Farmaco) => [f.nome, f.dose, f.freq].filter(Boolean).join(' ')), 4)}.`);
  const recenti = d.eventi.filter((e) => gg(e.data) >= -30);
  if (!recenti.length) out.push("Nell'ultimo mese non è stato registrato nulla di nuovo.");
  else out.push(`Negli ultimi 30 giorni: ${recenti.slice(0, 4).map((e) => `${e.tit}${e.dove ? ` @ ${e.dove}` : ''} (${corto(e.data)})`).join('; ')}${recenti.length > 4 ? ` e altri ${recenti.length - 4}` : ''}.`);
  const prev = dosiPreviste(d.farmaci, 30);
  if (prev > 0) {
    const prese = d.dosi.filter((x) => !x.slot.startsWith('bisogno') && x.giorno >= giorniIndietro(30)[0]!).length;
    out.push(`Dosi segnate come prese negli ultimi 30 giorni: ${Math.min(prese, prev)} di ${prev} previste.`);
  }
  const ap = impegniAperti(d.agenda);
  const late = ap.filter((s) => s.data && gg(s.data) < 0);
  if (late.length) out.push(`${late.length === 1 ? '1 impegno in ritardo' : `${late.length} impegni in ritardo`}: ${late.map((s) => `${s.tit} (${corto(s.data)})`).join(', ')}.`);
  const pross = ap.filter((s) => s.data && gg(s.data) >= 0 && gg(s.data) <= 30);
  if (pross.length) out.push(`Prossimi impegni: ${pross.slice(0, 4).map((s) => `${s.tit} il ${corto(s.data)}`).join(', ')}.`);
  return out;
}
