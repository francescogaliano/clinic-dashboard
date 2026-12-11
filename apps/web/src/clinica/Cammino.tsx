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
import { albero, mossaDi, nomeDi, percorsi, percorsoDi, stato, tutti, coloreDi, type Percorso } from './Percorsi';
import { passoBreve } from './Agenda';
import { Data } from './Telefono';

type Fermata = { id: string; colore: string; fatto: boolean };

/**
 * I passi di un percorso in ordine: eventi (fatti) per data, poi gli impegni aperti. Ci sono anche
 * i passi che stanno in un altro percorso ma nascono «anche» da questo (un esame chiesto da due
 * medici): un esame solo, in tutti e due i percorsi.
 */
export function passiDi(p: Percorso, d: Dati): { eventi: Evento[]; aperti: Impegno[] } {
  const dentro = new Set(p.membri.map((m) => m.ev.id));
  const ospiti = d.eventi.filter((e) => !dentro.has(e.id) && e.anche_da.some((x) => dentro.has(x)));
  const eventi = [...p.membri.map((m) => m.ev), ...ospiti].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  const aperti = tutti(albero(d, p.radice)).flatMap((n) => (n.tipo === 'impegno' ? [n.s] : []))
    .filter((s, i, a) => !s.fatto && a.findIndex((x) => x.id === s.id) === i)
    .sort((a, b) => ((a.data ?? a.entro ?? '9999') < (b.data ?? b.entro ?? '9999') ? -1 : 1));
  return { eventi, aperti };
}

function MiniLinea({ f }: { f: Fermata[] }) {
  const viste = f.length > 8 ? [...f.slice(0, 3), null, ...f.slice(-4)] : f;
  return (
    <span className="mini-linea" aria-hidden="true">
      {viste.map((x, i) => x === null
        ? <em key={'…' + i}>…</em>
        : <span key={x.id}>{i > 0 && <u />}<i className={x.fatto ? '' : 'vuoto'} style={{ ['--c' as string]: x.colore }} /></span>)}
    </span>
  );
}

function fermate(p: Percorso, c: Comuni): Fermata[] {
  const { eventi, aperti } = passiDi(p, c.d);
  return [
    ...eventi.map((e) => ({ id: e.id, colore: TIPI_EVENTO[e.tipo]?.colore ?? 'var(--ink-3)', fatto: true })),
    ...aperti.map((s) => ({ id: s.id, colore: TIPI_EVENTO[s.tipo]?.colore ?? 'var(--terapia)', fatto: false })),
  ];
}

export function PercorsiElenco({ c, apri }: { c: Comuni; apri: (radice: string) => void }) {
  const { d, vai, nuovo, puoScrivere } = c;
  const [chiusiAperti, setChiusiAperti] = useState(false);
  const ps = percorsi(d).filter((p) => p.membri.length > 1 || p.attesa.length > 0 || p.ter.length > 0);
  const conStato = ps.map((p) => ({ p, st: stato(p, albero(d, p.radice)), m: mossaDi(albero(d, p.radice)) }));
  const aperti = conStato.filter((x) => x.st.daFare > 0);
  const chiusi = conStato.filter((x) => x.st.daFare === 0);
  const di = percorsoDi(percorsi(d));

  /* da fare adesso: gli impegni aperti piu' urgenti, di qualsiasi percorso (o di nessuno) */
  const urgenza = (s: Impegno) => (s.data ? gg(s.data) : s.entro ? gg(s.entro) + 1000 : 5000);
  const adesso = d.agenda.filter((s) => !s.fatto && (!s.data || gg(s.data) <= 30)).sort((a, b) => urgenza(a) - urgenza(b)).slice(0, 4);
  const altri = d.agenda.filter((s) => !s.fatto).length - adesso.length;

  const Riga = ({ p, st, m, spento }: (typeof conStato)[number] & { spento?: boolean }) => {
    const nome = d.nomiPercorso.get(p.radice.id);
    const prossimo = m ? passoBreve(m.s) ?? m.s.tit : null;
    const fp = passiDi(p, d); const n = fp.eventi.length + fp.aperti.length; void st;
    return (
      <button type="button" className={`tf-riga${spento ? ' tf-spento' : ''}`} style={{ ['--c' as string]: coloreDi(p, c) }} onClick={() => apri(p.radice.id)}>
        <span className="tf-t">
          {nome ? <b>{nome}</b> : <b className="tf-senzanome">Senza nome · nasce da {p.radice.tit}</b>}
          <small>{n} {n === 1 ? 'passo' : 'passi'} · dal {corto(p.dal)}{spento ? ` · ultimo ${corto(p.al)}` : prossimo ? ` · prossimo: ${prossimo}` : ''}</small>
          <MiniLinea f={fermate(p, c)} />
        </span>
        <span className="tf-vai" aria-hidden="true">›</span>
      </button>
    );
  };

  return (
    <div className="tf cammino">
      <section>
        <div className="tf-sez"><span className="tf-lab">Da fare adesso · {adesso.length}</span>
          {puoScrivere && <button type="button" className="tf-link" onClick={() => nuovo('agenda')}>＋ impegno</button>}</div>
        {!adesso.length && <p className="empty">Niente in scadenza.</p>}
        {adesso.map((s) => {
          const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!;
          const p = s.origine_id ? di.get(s.origine_id) : undefined;
          const passo = passoBreve(s);
          const tardi = s.data ? gg(s.data) < 0 : false;
          return (
            <button type="button" key={s.id} className="tf-riga" style={{ ['--c' as string]: tardi ? 'var(--male)' : t.colore }} onClick={() => vai('agenda', s.id)}>
              {s.data ? <Data iso={s.data} rosso={tardi} /> : <span className="tf-ico" aria-hidden="true">{t.icona}</span>}
              <span className="tf-t"><b>{s.tit}</b>
                <small>{t.eti} · {s.data ? (tardi ? `in ritardo di ${-gg(s.data)} giorni` : [s.ora, s.dove].filter(Boolean).join(' · ') || fraQuanto(s.data)) : passo ? `da fare: ${passo}` : 'da fissare'}</small>
                {p && <em>🧭 {nomeDi(p, d)}</em>}
              </span>
              <span className="tf-vai" aria-hidden="true">›</span>
            </button>
          );
        })}
        {altri > 0 && <button type="button" className="tf-riga tf-fatti" onClick={() => vai('agenda')}><span className="tf-t"><b>tutta l'agenda · altri {altri}</b></span><span className="tf-vai">›</span></button>}
      </section>
      <section>
        <div className="tf-sez"><span className="tf-lab">Percorsi aperti · {aperti.length}</span></div>
        {!aperti.length && <p className="empty">Nessun percorso aperto. Un percorso nasce quando un passo «nasce da» un altro: per esempio un esame prescritto da una visita.</p>}
        {aperti.map((x) => <Riga key={x.p.radice.id} {...x} />)}
      </section>
      {chiusi.length > 0 && <section>
        <button type="button" className="tf-riga tf-fatti" aria-expanded={chiusiAperti} onClick={() => setChiusiAperti(!chiusiAperti)}>
          <span className="tf-ico" aria-hidden="true">✓</span><span className="tf-t"><b>Percorsi chiusi · {chiusi.length}</b></span><span className="tf-vai" aria-hidden="true">{chiusiAperti ? '▾' : '›'}</span>
        </button>
        {chiusiAperti && chiusi.map((x) => <Riga key={x.p.radice.id} {...x} spento />)}
      </section>}
    </div>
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
