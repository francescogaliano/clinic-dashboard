/*
 * Il tab «Percorsi», prima scheda: cosa c'e' da fare adesso, i percorsi aperti
 * (ognuno con la sua mini-linea della metro) e quelli chiusi. Toccando un percorso
 * si apre la sua pagina: la linea in verticale, i passi fatti sopra, «oggi», i passi
 * da fare sotto. Il nome di un percorso e' facoltativo.
 */
import { useEffect, useState, type FormEvent } from 'react';
import type { Evento, Impegno } from '@quadro/shared';
import { TIPI_EVENTO, corto, fraQuanto, gg } from './comuni';
import type { Comuni } from './Quadro';
import { azioni, type Dati } from './dati';
import { Percorsi, albero, nomeDi, percorsi, percorsoDi, stato, tutti, coloreDi, type Percorso } from './Percorsi';
import { passoBreve } from './Agenda';
import { BarraVista, Data } from './Telefono';


/**
 * I passi di un percorso in ordine: eventi (fatti) per data, poi gli impegni aperti. Ci sono anche
 * i passi che stanno in un altro percorso ma nascono «anche» da questo (un esame chiesto da due
 * medici): un esame solo, in tutti e due i percorsi.
 */
export function passiDi(p: Percorso, d: Dati): { eventi: Evento[]; aperti: Impegno[] } {
  const dentro = new Set(p.membri.map((m) => m.ev.id));
  const ospiti = d.eventi.filter((e) => !dentro.has(e.id) && e.anche_da.some((x) => dentro.has(x)));
  const eventi = [...p.membri.map((m) => m.ev), ...ospiti].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  const nelTronco = tutti(albero(d, p.radice)).flatMap((n) => (n.tipo === 'impegno' ? [n.s] : []))
    .filter((s, i, a) => !s.fatto && a.findIndex((x) => x.id === s.id) === i)
    .sort((a, b) => ((a.data ?? a.entro ?? '9999') < (b.data ?? b.entro ?? '9999') ? -1 : 1));
  // anche gli impegni aperti che nascono «anche» da un passo di qui (un controllo chiesto da due medici)
  const ospitiImp = d.agenda.filter((x) => !x.fatto && !nelTronco.some((y) => y.id === x.id) && x.anche_da.some((o) => dentro.has(o)));
  const aperti = [...nelTronco, ...ospitiImp].sort((a, b) => ((a.data ?? a.entro ?? '9999') < (b.data ?? b.entro ?? '9999') ? -1 : 1));
  return { eventi, aperti };
}


/**
 * La linea di un percorso, in orizzontale: i passi fatti (pallini pieni, colore del tipo), «oggi»
 * (tratteggio), il prossimo passo (cerchio giallo, rosso se in ritardo) e quelli dopo (vuoti).
 * Sotto: l'ultimo passo e il prossimo, cosi' lo stato si legge senza aprire niente.
 */
function LineaMetro({ p, c, apri, spento }: { p: Percorso; c: Comuni; apri: (id: string) => void; spento?: boolean }) {
  const { d } = c;
  const { eventi, aperti } = passiDi(p, d);
  const nome = d.nomiPercorso.get(p.radice.id);
  const ultimo = eventi.at(-1);
  const prossimo = aperti[0];
  const tardi = prossimo?.data ? gg(prossimo.data) < 0 : false;
  const fatti = eventi.length > 6 ? eventi.slice(-5) : eventi;
  const prima = eventi.length - fatti.length;
  const di = percorsoDi(percorsi(d));
  /* gli incroci: passi in comune con altri percorsi (nasce anche da, o fa nascere anche li') */
  const incroci = new Set<string>();
  // percorsi() rifa' gli oggetti a ogni chiamata: si confronta la radice, non l'oggetto
  const altro = (q?: Percorso): q is Percorso => Boolean(q && q.radice.id !== p.radice.id && q.membri.length > 1);
  for (const e of eventi) for (const o of [e.origine_id, ...e.anche_da]) { const q = o ? di.get(o) : undefined; if (altro(q)) incroci.add(nomeDi(q, d)); }
  for (const x of d.eventi) if (eventi.some((e) => x.anche_da.includes(e.id))) { const q = di.get(x.id); if (altro(q)) incroci.add(nomeDi(q, d)); }
  const quando = (x: Impegno) => (x.data ? `${corto(x.data)} · ${tardi ? `in ritardo di ${-gg(x.data)} ${-gg(x.data) === 1 ? 'giorno' : 'giorni'}` : fraQuanto(x.data)}`
    : x.entro ? `verso ${corto(x.entro)} · da fissare` : 'da fissare');
  const colTipo = (t: string) => TIPI_EVENTO[t]?.colore ?? 'var(--ink-3)';
  return (
    <button type="button" className={`ml${spento ? ' spento' : ''}`} style={{ ['--c' as string]: coloreDi(p, c) }} onClick={() => apri(p.radice.id)}>
      <span className="ml-testa">{nome ? <b>{nome}</b> : <b className="tf-senzanome">Senza nome · nasce da {p.radice.tit}</b>}
        <small>{eventi.length + aperti.length} passi · dal {corto(p.dal)} ›</small></span>
      <span className="ml-linea" aria-hidden="true">
        {prima > 0 && <><em>…{prima}</em><u /></>}
        {fatti.map((e, i) => <span key={e.id} className="ml-tr">{i > 0 && <u />}<i style={{ ['--s' as string]: colTipo(e.tipo) }} /></span>)}
        {aperti.length > 0 && <><u className="f" /><span className="ml-oggi" /><u className="f" /></>}
        {aperti.slice(0, 3).map((x, i) => <span key={x.id} className="ml-tr">{i > 0 && <u className="f" />}<i className={i === 0 ? (tardi ? 'ora rit' : 'ora') : 'v'} style={{ ['--s' as string]: colTipo(x.tipo) }} /></span>)}
        {aperti.length > 3 && <><u className="f" /><em>+{aperti.length - 3}</em></>}
      </span>
      <span className="ml-cap">
        <span>{ultimo ? <>ultimo<b>{ultimo.tit || TIPI_EVENTO[ultimo.tipo]?.eti} · {corto(ultimo.data)}</b></> : null}</span>
        {prossimo ? <span className={tardi ? 'rit' : 'pr'}>prossimo<b>{prossimo.tit} · {quando(prossimo)}</b></span> : !spento ? <span>niente in programma</span> : <span />}
      </span>
      {incroci.size > 0 && <span className="ml-inc">⇄ incrocia {[...incroci].map((x) => `«${x}»`).join(', ')}</span>}
    </button>
  );
}

/** Un impegno che non sta in nessun percorso: quando, cosa manca (il prossimo passo). */
function RigaImpegno({ s, c }: { s: Impegno; c: Comuni }) {
  const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!;
  const g = s.data ? gg(s.data) : null;
  const passo = passoBreve(s);
  const quando = s.data ? (g! < 0 ? `in ritardo di ${-g!} ${g === -1 ? 'giorno' : 'giorni'}` : [s.ora, s.dove].filter(Boolean).join(' · ') || fraQuanto(s.data))
    : s.entro ? `da fissare, verso ${corto(s.entro)}` : 'da fissare';
  return (
    <button type="button" className="tf-riga" style={{ ['--c' as string]: g !== null && g < 0 ? 'var(--male)' : t.colore }} onClick={() => c.vai('agenda', s.id)}>
      {s.data ? <Data iso={s.data} rosso={g! < 0} /> : <span className="tf-ico" aria-hidden="true">{t.icona}</span>}
      <span className="tf-t"><b>{s.tit}</b>
        <small>{t.eti} · {g !== null && g < 0 ? <span style={{ color: 'var(--male)' }}>{quando}</span> : quando}</small>
        {passo && <span className="tf-passo">Prossimo passo: <b>{passo}</b></span>}</span>
      <span className="tf-vai" aria-hidden="true">›</span>
    </button>
  );
}

/** La scheda «Percorsi»: le linee della metropolitana; «Mappa» e' la vista d'insieme di prima. */
export type ModoPercorsi = 'linee' | 'cascata' | 'metro';
export function PercorsiElenco({ c, apri, modo, scegli }: { c: Comuni; apri: (radice: string) => void; modo: ModoPercorsi; scegli: (m: ModoPercorsi) => void }) {
  const { d, vai } = c;
  const [chiusiAperti, setChiusiAperti] = useState(false);
  const [tuttiFuori, setTuttiFuori] = useState(false);
  const ps = percorsi(d).filter((p) => p.membri.length > 1 || p.attesa.length > 0 || p.ter.length > 0);
  const conStato = ps.map((p) => ({ p, st: stato(p, albero(d, p.radice)) }));
  const aperti = conStato.filter((x) => x.st.daFare > 0).map((x) => x.p);
  const chiusi = conStato.filter((x) => x.st.daFare === 0).map((x) => x.p);
  /* gli impegni che non stanno in nessun percorso: stanno nel «Calendario» e qui sotto */
  const dentro = new Set(ps.flatMap((p) => passiDi(p, d).aperti.map((x) => x.id)));
  /* in ritardo prima, poi per data; quelli da fissare in fondo */
  const quando = (x: Impegno) => x.data ?? x.entro ?? '9999';
  const fuori = d.agenda.filter((x) => !x.fatto && !dentro.has(x.id)).sort((a, b) => (quando(a) < quando(b) ? -1 : 1));
  /* un solo interruttore per tre modi di vedere: le linee (stato di ogni percorso), le schede a
     cascata e la mappa della metro con gli incroci (le due viste d'insieme di prima) */
  const barra = (
    <BarraVista eti="Come vedere i percorsi" valore={modo} scegli={scegli}
      opzioni={[['linee', '🚇', 'Linee'], ['cascata', '🗂', 'Schede'], ['metro', '🗺', 'Mappa']]} />
  );
  if (modo !== 'linee') return <>{barra}<div className="cammino-insieme"><Percorsi {...c} modo={modo} /></div></>;
  return (
    <>{barra}
    <div className="tf cammino">
      <section>
        <div className="tf-sez"><span className="tf-lab">Aperti · {aperti.length}</span></div>
        {!aperti.length && <p className="empty">Nessun percorso aperto. Un percorso nasce quando un passo «nasce da» un altro: per esempio un esame prescritto da una visita.</p>}
        {aperti.map((p) => <LineaMetro key={p.radice.id} p={p} c={c} apri={apri} />)}
      </section>
      {fuori.length > 0 && <section>
        <div className="tf-sez"><span className="tf-lab">Fuori dai percorsi · {fuori.length}</span></div>
        {fuori.slice(0, tuttiFuori ? undefined : 6).map((x) => <RigaImpegno key={x.id} s={x} c={c} />)}
        {fuori.length > 6 && !tuttiFuori && <button type="button" className="tf-riga tf-fatti" onClick={() => setTuttiFuori(true)}>
          <span className="tf-t"><b>Mostra gli altri {fuori.length - 6}</b></span><span className="tf-vai" aria-hidden="true">▾</span></button>}
      </section>}
      {chiusi.length > 0 && <section>
        <button type="button" className="tf-riga tf-fatti" aria-expanded={chiusiAperti} onClick={() => setChiusiAperti(!chiusiAperti)}>
          <span className="tf-ico" aria-hidden="true">✓</span><span className="tf-t"><b>Chiusi · {chiusi.length}</b></span><span className="tf-vai" aria-hidden="true">{chiusiAperti ? '▾' : '›'}</span>
        </button>
        {chiusiAperti && chiusi.map((p) => <LineaMetro key={p.radice.id} p={p} c={c} apri={apri} spento />)}
      </section>}
    </div></>
  );
}

/** La pagina di un percorso: nome, linea verticale, «oggi», «＋ prossimo passo». */
export function PercorsoPagina({ c, radice, chiudi }: { c: Comuni; radice: string; chiudi: () => void }) {
  const { d, vai, modifica, esegui, puoScrivere } = c;
  const ps = percorsi(d);
  const p = ps.find((x) => x.radice.id === radice);
  const [nome, setNome] = useState<string | null>(null);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [radice]);
  if (!p) return <div className="tf tf-pagina"><button type="button" className="tf-link" onClick={chiudi}>‹ Percorsi</button><p className="empty">Questo percorso non c'e' piu'.</p></div>;
  const di = percorsoDi(ps);
  const { eventi, aperti } = passiDi(p, c.d);
  const dato = d.nomiPercorso.get(p.radice.id);
  const col = coloreDi(p, c);
  const nodi = new Map(tutti(albero(d, p.radice)).concat([albero(d, p.radice)]).flatMap((n) => (n.tipo === 'evento' ? [[n.ev.id, n] as const] : [])));

  async function salva(ev: FormEvent) {
    ev.preventDefault();
    if (nome === null) return;
    await esegui(azioni.nomePercorso(d.profilo.id, p!.radice.id, nome.trim()));
    setNome(null);
  }
  /* un passo che sta anche in altri percorsi: nasce anche da loro, o ne fa nascere un passo */
  const anche = (e: Evento): string[] => {
    const altri = new Set<Percorso>();
    for (const o of [e.origine_id, ...e.anche_da]) { const q = o ? di.get(o) : undefined; if (q && q !== p) altri.add(q); }
    for (const x of d.eventi) if (x.anche_da.includes(e.id) || x.origine_id === e.id) { const q = di.get(x.id); if (q && q !== p) altri.add(q); }
    return [...altri].map((q) => nomeDi(q, d));
  };
  const ultimo = eventi.at(-1);

  return (
    <div className="tf tf-pagina perc-pag" style={{ ['--c' as string]: col }}>
      <div className="tf-pagina-testa">
        <button type="button" className="tf-link" onClick={chiudi}>‹ Percorsi</button>
        <button type="button" className="tf-link tf-grigio" onClick={() => vai('percorsi', 'vista:mappa')}>sulla mappa</button>
      </div>
      <span className="tf-lab">Percorso · {eventi.length + aperti.length} passi · dal {corto(p.dal)}</span>
      {nome === null ? <>
        <h2 className="tf-titolo">{dato ?? p.radice.tit}</h2>
        {!dato && <p className="tf-nota" style={{ marginTop: 0 }}>senza nome: si presenta con il passo da cui parte</p>}
        {puoScrivere && <button type="button" className="tf-link" onClick={() => setNome(dato ?? '')}>✎ {dato ? 'cambia nome' : 'dai un nome'}</button>}
      </> : (
        <form onSubmit={salva} className="perc-nome">
          <label className="tf-lab" htmlFor="perc-nome">Nome del percorso (facoltativo)</label>
          <input id="perc-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={80} placeholder={`es. Spalla destra, Memoria — se vuoto: «${p.radice.tit}»`} autoFocus />
          <div className="perc-nome-az"><button className="mini primary">Salva</button><button type="button" className="mini" onClick={() => setNome(null)}>Annulla</button></div>
        </form>
      )}

      <ol className="linea-v">
        {eventi.map((e) => {
          const t = TIPI_EVENTO[e.tipo] ?? TIPI_EVENTO.nota!;
          const n = nodi.get(e.id);
          const extra = n ? n.figli.flatMap((f) => (f.tipo === 'terapia' ? [`💊 ${f.come === 'avvio' ? 'avvia' : 'cambia'} ${f.f.nome}`] : f.tipo === 'condizione' ? [`⚕ ${f.c.nome}`] : [])) : [];
          const prescrive = d.eventi.filter((x) => x.origine_id === e.id && di.get(x.id) === p).length + d.agenda.filter((x) => x.origine_id === e.id && !x.evento_id).length;
          const docs = e.allegati.length, valori = d.misure.filter((m) => m.evento_id === e.id).length;
          const altri = anche(e);
          return (
            <li key={e.id} style={{ ['--p' as string]: t.colore }}>
              <button type="button" onClick={() => vai('storia', e.id)}>
                <b>{e.tit || t.eti}</b>
                <small>{[corto(e.data), t.eti, e.dove].filter(Boolean).join(' · ')}</small>
                {(prescrive > 0 || docs > 0 || valori > 0 || extra.length > 0) && <em>{[prescrive > 0 && `↳ ${prescrive === 1 ? '1 passo' : `${prescrive} passi`} da qui`, docs > 0 && `📎 ${docs}`, valori > 0 && `📊 ${valori} valori`, ...extra].filter(Boolean).join(' · ')}</em>}
                {altri.length > 0 && <span className="anche">anche in {altri.map((x) => `«${x}»`).join(', ')}</span>}
              </button>
            </li>
          );
        })}
        <li className="oggi" aria-label="oggi"><span>oggi</span></li>
        {aperti.map((s) => {
          const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!;
          const passo = passoBreve(s);
          const tardi = s.data ? gg(s.data) < 0 : false;
          return (
            <li key={s.id} className="fut" style={{ ['--p' as string]: t.colore }}>
              <button type="button" onClick={() => vai('agenda', s.id)}>
                <b>{s.tit}</b>
                <small className={tardi ? 'tardi' : 'ora'}>{s.data ? `${corto(s.data)}${s.ora ? ` · ${s.ora}` : ''} · ${tardi ? `in ritardo di ${-gg(s.data)} giorni` : fraQuanto(s.data)}` : s.entro ? `verso ${corto(s.entro)}` : 'da fissare'}</small>
                {passo && <em>prossimo passo: {passo}</em>}
              </button>
            </li>
          );
        })}
        {puoScrivere && <li className="fut piu">
          <button type="button" onClick={() => modifica('riunisci:' + p.radice.id, ultimo?.id ?? '')}>
            <b>＋ Prossimo passo</b><small>una visita, un esame, «ho sentito il medico»…</small>
          </button>
        </li>}
      </ol>
    </div>
  );
}
