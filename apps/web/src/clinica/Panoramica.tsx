/*
 * Panoramica: lo stato a colpo d'occhio, cosa c'è da fare e quando.
 * Stessa struttura della vecchia app (vistaOggi), senza i giudizi sui valori
 * (regola 5): niente «fuori norma», «in miglioramento», conteggi d'allarme.
 */
import { ProssimeMosse } from './Passaggi';
import { titoloDoc } from './Documenti';
import { useState, type ReactNode } from 'react';
import type { Condizione, Farmaco, Impegno } from '@quadro/shared';
import { TIPI_EVENTO, corto, fraQuanto, gg, mese, oggiIso, type Aree } from './comuni';
import type { Dati } from './dati';
import { autonomia, dosiPreviste, giorniIndietro, previsteIl, residuo } from './scorte';
import type { Comuni } from './Quadro';
import { azioni } from './dati';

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
  const { d, aree, vai, nuovo, modifica, fatto } = props;
  const [apTodo, setApTodo] = useState<string | null>(null);
  const [apArea, setApArea] = useState<string | null>(null);
  const ap = impegniAperti(d.agenda);
  const attivi = d.farmaci.filter((f) => !f.sospeso);
  const scorteBasse = attivi.filter((f) => { const a = autonomia(f, d.dosi); return a !== null && a <= 7; });
  const inRitardo = ap.filter((s) => s.data && gg(s.data) < 0);

  const avvisi: ReactNode[] = [];
  if (d.profilo.allergie && !/nessun/i.test(d.profilo.allergie)) avvisi.push(<><b>Allergie:</b> {d.profilo.allergie}</>);
  scorteBasse.forEach((f) => avvisi.push(<><b>{f.nome}</b> quasi finita: restano {residuo(f, d.dosi)} {f.unita}, circa {autonomia(f, d.dosi)} giorni</>));
  inRitardo.forEach((s) => avvisi.push(<><b>In ritardo:</b> {s.tit}</>));
  d.documenti.filter((x) => x.valido_fino && gg(x.valido_fino) <= 30).forEach((x) => avvisi.push(
    <><b>{titoloDoc(x)}</b> {gg(x.valido_fino) < 0 ? `scaduto il ${corto(x.valido_fino)}` : `scade il ${corto(x.valido_fino)}`}</>));

  // vicini (21 giorni) completati con i successivi fino ad almeno tre
  const vicini = ap.filter((s) => gg(quandoImpegno(s)) <= 21).slice(0, 5);
  for (const s of ap) { if (vicini.length >= 3) break; if (!vicini.includes(s)) vicini.push(s); }

  const inCorso = d.condizioni.filter((p) => p.stato !== 'risolto');
  const perArea = new Map<string, Condizione[]>();
  inCorso.forEach((p) => perArea.set(p.area, [...(perArea.get(p.area) ?? []), p]));
  const areeRilevanti = aree.tutte.filter((a) => perArea.has(a.id));

  const prossimi = ap.filter((s) => s.data && gg(s.data) >= 0);

  const oggi = oggiIso();
  const dosi = d.farmaci.flatMap((f) => previsteIl(f, oggi).map((ora) => ({ f, ora, presa: d.dosi.some((x) => x.farmaco_id === f.id && x.giorno === oggi && x.slot === ora) })));
  const restano = dosi.filter((x) => !x.presa).length;
  const oggiDaFare = ap.filter((s) => s.data === oggi).length;
  const prossimo = ap.find((s) => s.data && gg(s.data) >= 0);
  const frase = [oggiDaFare ? `${oggiDaFare} ${oggiDaFare === 1 ? 'impegno' : 'impegni'} oggi` : '', restano ? `${restano} ${restano === 1 ? 'medicina' : 'medicine'} da prendere` : '',
    inRitardo.length ? (inRitardo.length === 1 ? "1 cosa in ritardo" : `${inRitardo.length} cose in ritardo`) : ''].filter(Boolean).join(', ') || 'Niente da fare oggi';

  return (
    <>
      <section className="oggi-hero">
        <div className="q">Oggi, {new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        <div className="t">{frase.charAt(0).toUpperCase() + frase.slice(1)}</div>
        <div className="n">
          <button onClick={() => vai('cure')}><b>{dosi.length ? `${dosi.length} ${dosi.length === 1 ? 'dose' : 'dosi'}` : '—'}</b><span>medicine di oggi</span></button>
          <button onClick={() => (prossimo ? vai('agenda', prossimo.id) : vai('agenda'))}>
            <b>{prossimo ? new Date(prossimo.data + 'T00:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }) : '—'}</b>
            <span>{prossimo ? `prossimo: ${prossimo.tit.length > 26 ? `${prossimo.tit.slice(0, 24)}…` : prossimo.tit}` : 'nessun impegno'}</span></button>
        </div>
      </section>
      {avvisi.length > 0 && <div className="alrt">{avvisi.map((a, i) => <div key={i}>{a}</div>)}</div>}
      {/* cose segnate fatte con una data che deve ancora venire: un errore da sistemare, una per una */}
      {d.eventi.filter((e) => e.data > oggi).map((e) => (
        <button key={e.id} type="button" className="coda-avviso futuro" onClick={() => vai('storia', e.id)}>
          <span aria-hidden="true">⚠</span>
          <span className="t"><b>{e.tit || TIPI_EVENTO[e.tipo]?.eti} · segnato fatto, ma la data è il {corto(e.data)}</b>
            <small>aprilo: se è ancora da fare, spostalo in agenda; se è già fatto, correggi la data</small></span>
          <span className="vai" aria-hidden="true">›</span>
        </button>))}
      <ProssimeMosse c={props} />

      <p className="lead" style={{ marginTop: 0 }}>📋 Da fare
        <span style={{ fontWeight: 400, fontSize: 12.5, color: 'var(--ink-3)', marginLeft: 8 }}>
          {ap.length === 0 ? '' : vicini.length < ap.length ? `${vicini.length} di ${ap.length}` : `${ap.length} ${ap.length === 1 ? 'impegno' : 'impegni'}`}
        </span>
        {ap.length > 0 && <button className="act" onClick={() => vai('agenda')}>vedi tutto</button>}
        <button className="act" onClick={() => nuovo('agenda')}>+ aggiungi</button>
      </p>
      {ap.length === 0
        ? <div className="box"><p className="empty">Nessun impegno in programma. Aggiungi visite, esami o promemoria.</p></div>
        : <div>{vicini.map((s) => <VoceDaFare key={s.id} s={s} d={d} aree={aree} aperto={apTodo === s.id}
            apri={() => setApTodo(apTodo === s.id ? null : s.id)} vai={vai} modifica={modifica} fatto={fatto} nuovo={nuovo} />)}</div>}

      <MedicineOggi {...props} />

      {areeRilevanti.length > 0 && <>
        <p className="lead" style={{ marginTop: 28 }}>🗂 Quadro per area{props.puoScrivere && <button className="act" onClick={() => nuovo('aree')}>gestisci aree</button>}</p>
        {areeRilevanti.map((a) => {
          const prob = perArea.get(a.id)!;
          const aperto = apArea === a.id;
          return (
            <div key={a.id} className="evbox" style={{ marginBottom: 6 }}>
              <span className="evbox-band" style={{ background: a.colore }} title={a.nome} />
              <div className="evbox-body">
                <button style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', width: '100%', textAlign: 'left' }}
                  aria-expanded={aperto} onClick={() => setApArea(aperto ? null : a.id)}>
                  <span style={{ fontSize: 16, flexShrink: 0 }}>{aree.icona(a.id)}</span>
                  <span style={{ fontWeight: 600, fontSize: 13.5, flex: 1 }}>{a.nome}</span>
                  <span style={{ fontSize: 11, fontWeight: 600, flexShrink: 0, color: prob.some((p) => p.stato === 'attivo') ? 'var(--male)' : 'var(--ink-3)' }}>
                    {prob.length} {prob.length === 1 ? 'condizione' : 'condizioni'}</span>
                  <span style={{ fontSize: 12, color: 'var(--ink-3)', transition: 'transform .15s', transform: aperto ? 'rotate(180deg)' : undefined }}>▼</span>
                </button>
                {aperto && (
                  <div style={{ borderTop: '1px solid var(--line-soft)', padding: '10px 14px 12px', display: 'flex', flexDirection: 'column', gap: 5 }}>
                    {prob.map((p) => (
                      <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', borderBottom: '1px solid var(--line-soft)' }}>
                        <span style={{ fontSize: 11, color: 'var(--ink-3)' }}>⚕</span>
                        <span style={{ flex: 1, fontSize: 13, color: 'var(--ink-2)' }}>{p.nome}</span>
                        <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: p.stato === 'attivo' ? 'var(--male)' : 'var(--ink-3)' }}>{ETI_STATO[p.stato]}</span>
                        <button className="icon tocco" style={{ color: 'var(--ink-3)' }} onClick={() => modifica('condizioni', p.id)} title="modifica" aria-label="modifica">✏</button>
                      </div>
                    ))}
                    <div style={{ marginTop: 6 }}><button className="ghost" style={{ fontSize: 12, padding: '4px 10px' }} onClick={() => vai('valori', a.id)}>Vai ai valori di {a.nome} ›</button></div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </>}

      <details className="box" style={{ marginTop: 28 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 14, color: 'var(--ink-2)', minHeight: 44, display: 'flex', alignItems: 'center' }}>📋 Riepilogo da leggere al medico</summary>
        {comeStaAndando(d).map((x, i) => (
          <p key={i} style={{ fontSize: 14, lineHeight: 1.6, color: 'var(--ink-2)', margin: 0, borderTop: '1px solid var(--line-soft)', paddingTop: 10, marginTop: 10 }}>{x}</p>
        ))}
      </details>


      <p className="lead">⚕ Quadro clinico<button className="act" onClick={() => nuovo('condizioni')}>+ aggiungi</button></p>
      <ElencoCondizioni d={d} aree={aree} vai={vai} modifica={modifica} />
    </>
  );
}

const ETI_STATO: Record<Condizione['stato'], string> = { attivo: 'in corso', cronico: 'cronico', esito: 'esito', risolto: 'risolto' };

function VoceDaFare({ s, d, aree, aperto, apri, vai, modifica, fatto, nuovo }: { s: Impegno; d: Dati; aree: Aree; aperto: boolean; apri: () => void } & Pick<Props, 'vai' | 'modifica' | 'fatto' | 'nuovo'>) {
  const daFissare = !s.data;
  const giorni = gg(quandoImpegno(s));
  const stileData = !daFissare && giorni < 0 ? { color: 'var(--male)', fontWeight: 600 } : !daFissare && giorni <= 3 ? { color: 'var(--terapia)', fontWeight: 600 } : daFissare ? { color: 'var(--ink-3)' } : {};
  const relativo = daFissare ? (s.entro ? `da fissare · entro ${mese(s.entro)}` : 'da fissare') : giorni < 0 ? `⚠ ${-giorni}gg fa` : giorni === 0 ? 'oggi' : `fra ${giorni}gg`;
  const area = s.aree[0];
  const tipo = TIPI_EVENTO[s.tipo];
  const per = s.per_id ? d.agenda.find((x) => x.id === s.per_id) : null;
  const prima = d.agenda.filter((x) => x.per_id === s.id && !x.fatto);
  const origine = s.origine_id ? d.eventi.find((e) => e.id === s.origine_id) : null;
  const medico = s.medico_id ? d.medici.find((m) => m.id === s.medico_id) : null;
  const riga = (ico: string, testo: ReactNode) => <span style={{ fontSize: 12.5, color: 'var(--ink-2)' }}>{ico} {testo}</span>;
  return (
    <div className="evbox todo-card" style={{ marginBottom: 6 }}>
      <span className="evbox-band" style={{ background: area ? aree.colore(area) : tipo?.colore ?? 'var(--ink-3)' }} title={aree.nome(area) || tipo?.eti} />
      <div className="evbox-body r" style={{ flexDirection: 'column', alignItems: 'stretch', padding: '10px 14px' }}>
        <button style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left' }} aria-expanded={aperto} onClick={apri}>
          <span style={{ fontSize: 16, flexShrink: 0, lineHeight: 1 }}>{area ? aree.icona(area) : tipo?.icona ?? '📌'}</span>
          <span className="w" style={stileData}>{daFissare ? (s.entro ? `~${corto(s.entro)}` : '🗓') : corto(s.data)}
            <small style={{ display: 'block', fontSize: 10.5, fontWeight: 'normal', color: 'var(--ink-3)', marginTop: 1 }}>{relativo}</small></span>
          <span className="m">{s.tit}{s.dove && !aperto && <small>{s.dove}</small>}</span>
          <span style={{ fontSize: 12, color: 'var(--ink-3)', flexShrink: 0 }}>{aperto ? '▲' : '▼'}</span>
        </button>
        {aperto && (
          <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--line-soft)', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {riga('📅', daFissare
              ? <><b>Da fissare</b>{s.entro ? ` — entro ${mese(s.entro)} (${fraQuanto(s.entro)})` : ' — quando non indicato'}</>
              : <><b>{corto(s.data)}</b>{s.ora && ` alle ${s.ora}`} — {relativo}{tipo && ` · ${tipo.eti}`}</>)}
            {area && riga(aree.icona(area), <>{aree.nome(area)}{s.disciplina && ` · ${s.disciplina}`}</>)}
            {s.dove && riga('📍', s.dove)}
            {(s.chi || medico) && riga('👨‍⚕️', medico?.nome ?? s.chi)}
            {s.note && riga('📝', s.note)}
            {s.porta && riga('🎒', `Da portare: ${s.porta}`)}
            {s.domande && riga('❓', <span style={{ whiteSpace: 'pre-line' }}>{s.domande}</span>)}
            {s.allegati.length > 0 && riga('📎', s.allegati.map((a) => titoloDoc(a)).join(', '))}
            {origine && riga('↑', <>Nasce da: <b>{origine.tit}</b> del {corto(origine.data)}</>)}
            {per && riga('→', <>Serve per: <b>{per.tit}</b></>)}
            {prima.length > 0 && riga('↳', <>Prima serve: {prima.map((x) => <b key={x.id}>{x.tit} </b>)}</>)}
            <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
              <button className="mini" onClick={() => vai('agenda', s.id)}>📅 apri in agenda</button>
              <button className="mini" onClick={() => modifica('agenda', s.id)}>✏ modifica</button>
              <button className="mini" onClick={() => fatto(s.id)}>✓ fatto</button>
              <button className="mini" onClick={() => nuovo(`foglio:${s.id}`)}>📄 foglio</button>
            </div>
          </div>
        )}
      </div>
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
        <button className="icon tocco" onClick={() => modifica('condizioni', p.id)} title="modifica" aria-label="modifica">✏</button>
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

/** Cosa prendere oggi e a che ora. La spunta «presa» c'è, ma è secondaria: serve sapere cosa prendere. */
function MedicineOggi({ d, vai, esegui, puoScrivere }: Props) {
  const oggi = oggiIso();
  const dosi = d.farmaci.flatMap((f) => previsteIl(f, oggi).map((ora) => ({ f, ora, presa: d.dosi.some((x) => x.farmaco_id === f.id && x.giorno === oggi && x.slot === ora) })))
    .sort((a, b) => (a.ora < b.ora ? -1 : 1));
  const bisogno = d.farmaci.filter((f) => !f.sospeso && !f.orari.length);
  if (!dosi.length && !bisogno.length) return null;
  return (
    <>
      <p className="lead" style={{ marginTop: 28 }}>💊 Medicine di oggi<button className="act" onClick={() => vai('cure')}>tutte le cure</button></p>
      <div className="box" style={{ padding: 0, overflow: 'hidden' }}>
        {dosi.map(({ f, ora, presa }) => (
          <div key={`${f.id}|${ora}`} className={`dose-oggi${presa ? ' presa' : ''}`}>
            <span className="ora">{ora}</span>
            <span className="cosa"><b>{f.nome}{f.dose && ` · ${f.dose}`}</b><small>{[f.nota, f.perche].filter(Boolean).join(' — ') || f.freq}</small></span>
            {puoScrivere && <button className="spunta" aria-pressed={presa} title={presa ? 'Segnata come presa: tocca per annullare' : 'Segna come presa'}
              aria-label={`${f.nome} delle ${ora}: ${presa ? 'presa' : 'segna come presa'}`}
              onClick={() => void esegui(presa ? azioni.togliPresa(f.id, oggi, ora) : azioni.presa(f.id, oggi, ora))}>✓</button>}
          </div>
        ))}
        {bisogno.length > 0 && (
          <div className="dose-oggi">
            <span className="ora" style={{ fontSize: 12, color: 'var(--ink-3)' }}>se serve</span>
            <span className="cosa"><small>{bisogno.map((f) => `${f.nome}${f.freq ? ` (${f.freq})` : ''}`).join(' · ')}</small></span>
          </div>
        )}
      </div>
    </>
  );
}
