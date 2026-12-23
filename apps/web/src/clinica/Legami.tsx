/*
 * Percorsi, secondo rilascio.
 * - «Richiesto da»: un esame chiesto da più medici è un esame solo con più origini. Ogni
 *   richiesta dice cosa chiedeva quel medico; i valori in comune compaiono in tutte.
 * - «Collegato a»: un passo collegato a cose già registrate (visite ed esami, impegni anche fatti,
 *   documenti, medicine). Non è «nasce da»: dice solo che le cose vanno insieme.
 */
import { icoCura } from './scorte';
import { Modifichi } from './Apri';
import { useMemo, useState } from 'react';
import { curaIl, TIPI_DOCUMENTO, type Evento, type TipoDocumento } from '@quadro/shared';
import { TIPI_EVENTO, corto, numero, cortoEv, delEv, ilEv, daFissare, oggiIso } from './comuni';
import { azioni, type Cosa, type Dati } from './dati';
import { DocInScheda, ICONA_DOC, quandoDoc } from './Documenti';
import { nomeDi, percorsi, percorsoDi } from './Percorsi';
import type { Comuni } from './Quadro';
import { FoglioBasso } from './Telefono';
import { SceltaOrigini } from './Origini';

/* ------------------------------------------------------------------ richieste */

/** Chi ha chiesto l'esame: il medico della visita d'origine (o chi c'era scritto, o il titolo). */
function chiDi(d: Dati, o: Evento): string {
  const m = o.medico_id ? d.medici.find((x) => x.id === o.medico_id) : null;
  return m ? `${m.nome}${m.specialita ? `, ${m.specialita}` : ''}` : o.chi || o.tit;
}
const breve = (d: Dati, o: Evento) => {
  const m = o.medico_id ? d.medici.find((x) => x.id === o.medico_id) : null;
  return m?.nome || o.chi || o.tit;
};

export function origini(e: Evento): string[] { return [...new Set([...(e.origine_id ? [e.origine_id] : []), ...e.anche_da])]; }

/** «Richiesto da · N»: per un esame con una o più origini. */
export function RichiestoDa({ e, c }: { e: Evento; c: Comuni }) {
  const { d, vai, puoScrivere, esegui } = c;
  const [scegli, setScegli] = useState<string | null>(null);
  const [aggiungi, setAggiungi] = useState(false);
  const di = useMemo(() => percorsoDi(percorsi(d)), [d]);
  const orig = origini(e).map((id) => d.eventi.find((x) => x.id === id)).filter((x): x is Evento => Boolean(x));
  const rich = d.richieste.filter((r) => r.evento_id === e.id);
  const chiesti = (da: string) => rich.filter((r) => r.da_id === da).map((r) => r.analita_id);
  const quanti = (a: string) => rich.filter((r) => r.analita_id === a).length;
  const nome = (a: string) => d.analiti.find((x) => x.id === a)?.nome ?? '?';
  return (
    <section className="dt-sez">
      <div className="ri-testa"><h3>Richiesto da · {orig.length}</h3>
        {puoScrivere && <button type="button" className="tf-link" onClick={() => setAggiungi(true)}>＋ un'altra richiesta</button>}</div>
      {orig.map((o) => {
        const p = di.get(o.id);
        const a = chiesti(o.id);
        return (
          <div key={o.id} className="ri-riga">
            <span className="ri-ico" aria-hidden="true">{TIPI_EVENTO[o.tipo]?.icona ?? '🩺'}</span>
            <div className="ri-t">
              <button type="button" className="ri-chi" onClick={() => vai('storia', o.id)}><b>{chiDi(d, o)}</b>
                <small>{TIPI_EVENTO[o.tipo]?.eti ?? 'Passo'} {delEv(o)}{p && p.membri.length > 1 ? ` · percorso «${nomeDi(p, d)}»` : ''}</small></button>
              <div className="ri-valori">
                {a.map((x) => <span key={x} className={`ri-v${orig.length > 1 && quanti(x) === orig.length ? ' comune' : ''}`}>{nome(x)}</span>)}
                {puoScrivere && <button type="button" className="tf-link" onClick={() => setScegli(o.id)}>{a.length ? '✎ cosa chiedeva' : '＋ cosa chiedeva'}</button>}
              </div>
            </div>
          </div>
        );
      })}
      {orig.length > 1 && <p className="ri-nota">Un esame solo{new Set(orig.map((o) => di.get(o.id))).size > 1 ? ', in più percorsi' : ''}. Ogni richiesta dice cosa chiedeva quel medico; i valori in comune compaiono in tutte.</p>}
      {scegli && <FoglioRichiesta e={e} c={c} da={d.eventi.find((x) => x.id === scegli)!} chiudi={() => setScegli(null)} />}
      {aggiungi && <AggiungiRichiesta e={e} c={c} chiudi={() => setAggiungi(false)} esegui={esegui} />}
    </section>
  );
}

/** Aggiungere un'origine (un'altra richiesta) con la scelta guidata di «Nasce da». */
function AggiungiRichiesta({ e, c, chiudi, esegui }: { e: Evento; c: Comuni; chiudi: () => void; esegui: Comuni['esegui'] }) {
  const ora = origini(e);
  return (
    <FoglioBasso titolo="Un'altra richiesta" chiudi={chiudi}>
      <p className="tf-foglio-sotto">Da quale visita (o «ho sentito il medico») è stato chiesto anche questo esame?</p>
      <div style={{ padding: '0 18px 8px' }}>
        <SceltaOrigini d={c.d} scelti={ora} escludi={e.id} data={e.data}
          metti={(ids) => { void esegui(azioni.modifica('eventi', e.id, { origine_id: ids[0] ?? null, anche_da: ids.slice(1) })).then(chiudi); }} />
      </div>
    </FoglioBasso>
  );
}

/** Quali parametri chiedeva una richiesta: prima quelli misurati in questo esame, poi gli altri. */
function FoglioRichiesta({ e, c, da, chiudi }: { e: Evento; c: Comuni; da: Evento; chiudi: () => void }) {
  const { d, esegui } = c;
  const [scelti, setScelti] = useState(() => new Set(d.richieste.filter((r) => r.evento_id === e.id && r.da_id === da.id).map((r) => r.analita_id)));
  const [testo, setTesto] = useState('');
  const misurati = [...new Set(d.misure.filter((m) => m.evento_id === e.id).map((m) => m.analita_id))];
  const q = testo.trim().toLowerCase();
  const tutti = d.analiti.filter((a) => !misurati.includes(a.id) && q && a.nome.toLowerCase().includes(q)).slice(0, 20);
  const voce = (id: string) => {
    const a = d.analiti.find((x) => x.id === id); if (!a) return null;
    const on = scelti.has(id);
    return (
      <button key={id} type="button" role="checkbox" aria-checked={on} className="tf-radio co-voce" onClick={() => { const n = new Set(scelti); if (on) n.delete(id); else n.add(id); setScelti(n); }}>
        <i className="co-box" aria-hidden="true">{on ? '✓' : ''}</i><span>{a.nome}</span>
      </button>
    );
  };
  return (
    <FoglioBasso titolo={`Cosa chiedeva ${breve(d, da)}`} chiudi={chiudi}>
      <p className="tf-foglio-sotto">Solo per sapere chi ha chiesto cosa: i valori restano uno solo, nell'esame.</p>
      {misurati.length > 0 && <div className="tf-sez"><span className="tf-lab">In questo esame · {misurati.length}</span>
        <button type="button" className="tf-link" onClick={() => setScelti(new Set(scelti.size === misurati.length ? [] : misurati))}>{scelti.size === misurati.length ? 'nessuno' : 'tutti'}</button></div>}
      {misurati.map(voce)}
      <div className="origini-cerca" style={{ paddingTop: 10 }}><input value={testo} onChange={(x) => setTesto(x.target.value)} placeholder="🔍 Un altro parametro (non misurato qui)…" aria-label="Cerca un parametro" /></div>
      {tutti.map((a) => voce(a.id))}
      {[...scelti].filter((id) => !misurati.includes(id) && !tutti.some((a) => a.id === id)).map(voce)}
      <div className="co-piede"><button type="button" className="primary" onClick={() => void esegui(azioni.richieste(e.id, da.id, [...scelti])).then(chiudi)}>Fatto</button></div>
    </FoglioBasso>
  );
}

/** Per i valori di un esame chiesto da più medici: chi aveva chiesto quel parametro. */
export function chiHaChiesto(d: Dati, e: Evento, analita: string): string | null {
  const r = d.richieste.filter((x) => x.evento_id === e.id && x.analita_id === analita);
  if (!r.length) return null;
  const n = origini(e).length;
  if (r.length === n && n > 1) return n === 2 ? 'chiesto da tutti e due' : 'chiesto da tutti';
  return `chiesto da ${r.map((x) => { const o = d.eventi.find((y) => y.id === x.da_id); return o ? breve(d, o) : '?'; }).join(' e ')}`;
}

/** I valori dell'esame con chi li aveva chiesti (solo quando le richieste dicono qualcosa). */
export function ValoriRichiesti({ e, c }: { e: Evento; c: Comuni }) {
  const { d, vai } = c;
  if (!d.richieste.some((r) => r.evento_id === e.id)) return null;
  const misure = d.misure.filter((m) => m.evento_id === e.id);
  return (
    <section className="dt-sez">
      <div className="ri-testa"><h3>Valori · {misure.length}</h3><button type="button" className="tf-link" onClick={() => vai('valori', `evento:${e.id}`)}>tutti ›</button></div>
      {misure.map((m) => {
        const a = d.analiti.find((x) => x.id === m.analita_id);
        const chi = chiHaChiesto(d, e, m.analita_id);
        return (
          <div key={m.id} className="ri-val">
            <span className="ri-val-t"><b>{a?.nome ?? '?'}</b>{chi && <small>{chi}</small>}</span>
            <span className="ri-val-n"><b>{m.valore !== null ? numero(m.valore) : m.testo}</b> <small>{m.um}</small></span>
          </div>
        );
      })}
    </section>
  );
}

/* ------------------------------------------------------------------ collegamenti */

type Voce = { k: string; cosa: Cosa; tit: string; sotto: string; ico: string; col: string; gruppo: Gruppo };
type Gruppo = 'esami' | 'impegni' | 'documenti' | 'medicine';
const GRUPPI: [Gruppo | 'tutto', string][] = [['tutto', 'Tutto'], ['esami', 'Visite ed esami'], ['impegni', 'Impegni'], ['documenti', 'Documenti'], ['medicine', 'Medicine']];
const TITOLI_GRUPPO: Record<Gruppo, string> = { esami: 'Visite ed esami fatti', impegni: 'Impegni, anche già fatti', documenti: 'Documenti', medicine: 'Medicine' };
const chiave = (x: Cosa) => `${x.tipo}:${x.id}`;

function voci(d: Dati): Voce[] {
  const di = percorsoDi(percorsi(d));
  return [
    ...[...d.eventi].sort((a, b) => (a.data < b.data ? 1 : -1)).map((e): Voce => {
      const t = TIPI_EVENTO[e.tipo] ?? TIPI_EVENTO.nota!; const p = di.get(e.id);
      return { k: `evento:${e.id}`, cosa: { tipo: 'evento', id: e.id }, tit: e.tit || t.eti, ico: t.icona, col: t.colore, gruppo: 'esami',
        sotto: [cortoEv(e), t.eti, p && p.membri.length > 1 ? `già in «${nomeDi(p, d)}»` : ''].filter(Boolean).join(' · ') };
    }),
    ...[...d.agenda].sort((a, b) => ((a.data ?? a.entro ?? '') < (b.data ?? b.entro ?? '') ? 1 : -1)).map((s): Voce => {
      const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!;
      return { k: `impegno:${s.id}`, cosa: { tipo: 'impegno', id: s.id }, tit: s.tit, ico: t.icona, col: t.colore, gruppo: 'impegni',
        sotto: [s.fatto ? `fatto${s.data ? ` ${ilEv(s)}` : ''}` : s.data ? cortoEv(s) : daFissare(s), t.eti].join(' · ') };
    }),
    ...[...d.documenti].sort((a, b) => (quandoDoc(a) < quandoDoc(b) ? 1 : -1)).map((x): Voce => ({
      k: `documento:${x.id}`, cosa: { tipo: 'documento', id: x.id }, tit: x.etichetta || TIPI_DOCUMENTO[x.tipo_doc as TipoDocumento], ico: ICONA_DOC[x.tipo_doc as TipoDocumento] ?? '📄',
      col: 'var(--ink-3)', gruppo: 'documenti', sotto: [corto(quandoDoc(x)), TIPI_DOCUMENTO[x.tipo_doc as TipoDocumento]].filter(Boolean).join(' · ') })),
    ...[...d.farmaci].sort((a, b) => a.nome.localeCompare(b.nome, 'it')).map((f): Voce => {
      const m = f.origine_id ? d.eventi.find((e) => e.id === f.origine_id) : null;
      return { k: `medicina:${f.id}`, cosa: { tipo: 'medicina', id: f.id }, tit: [f.nome, curaIl(f, oggiIso()).dose].filter(Boolean).join(' '), ico: icoCura(f), col: 'var(--terapia)', gruppo: 'medicine',
        sotto: [f.sospeso ? `sospesa dal ${cortoEv(f.sospeso)}` : f.dal ? `in corso dal ${corto(f.dal)}` : 'in corso', m ? breve(d, m) : ''].filter(Boolean).join(' · ') };
    }),
  ];
}

/** Le cose collegate a un passo, in tutti e due i versi; per gli eventi anche gli eventi collegati. */
export function collegatiA(d: Dati, x: Cosa): { cosa: Cosa; id?: string }[] {
  const out: { cosa: Cosa; id?: string }[] = [];
  for (const k of d.collegamenti) {
    if (k.da.tipo === x.tipo && k.da.id === x.id) out.push({ cosa: k.a, id: k.id });
    else if (k.a.tipo === x.tipo && k.a.id === x.id) out.push({ cosa: k.da, id: k.id });
  }
  if (x.tipo === 'evento') for (const id of d.eventi.find((e) => e.id === x.id)?.collegati ?? []) out.push({ cosa: { tipo: 'evento', id } });
  return out;
}

/** «Collegato a»: la sezione nelle pagine di un evento o di un impegno. */
export function CollegatoA({ x, c, propri = [], soloElenco = false }: { x: Cosa; c: Comuni; propri?: string[]; soloElenco?: boolean }) {
  const { d, vai, puoScrivere } = c;
  const [apri, setApri] = useState(false);
  const tutte = useMemo(() => new Map(voci(d).map((v) => [v.k, v])), [d]);
  const legati = collegatiA(d, x).map((l) => tutte.get(chiave(l.cosa))).filter((v): v is Voce => Boolean(v));
  const vaiA = (v: Voce) => {
    if (v.cosa.tipo === 'evento') vai('storia', v.cosa.id);
    else if (v.cosa.tipo === 'impegno') vai('agenda', v.cosa.id);
    else if (v.cosa.tipo === 'documento') vai('documenti', v.cosa.id);
    else vai('cure', v.cosa.id);
  };
  const docDi = (v: Voce) => (v.cosa.tipo === 'documento' ? d.documenti.find((y) => y.id === v.cosa.id) : undefined);
  if (soloElenco) return legati.length ? <>{legati.map((v) => docDi(v) ? <DocInScheda key={v.k} a={docDi(v)!} c={c} /> : (
    <button key={v.k} type="button" className="im-r" onClick={() => vaiA(v)}><i aria-hidden="true">{v.ico}</i><span><b>{v.tit}</b><span className="im-s">{v.sotto}</span></span><em aria-hidden="true">›</em></button>))}</> : null;
  if (!legati.length && !puoScrivere) return null;
  return (
    <section className="dt-sez">
      <div className="ri-testa"><h3>Collegato a{legati.length ? ` · ${legati.length}` : ''}</h3>
        {puoScrivere && <button type="button" className="tf-link" onClick={() => setApri(true)}>＋ collega a qualcosa che c'è già</button>}</div>
      {legati.length > 0 && <div className="dt-lista">
        {legati.map((v) => (
          <button key={v.k} className="dt-rim" onClick={() => vaiA(v)} style={{ ['--r' as string]: v.col }}>
            <span className="dt-rim-ico">{v.ico}</span><span className="dt-rim-t"><b>{v.tit}</b><small>{v.sotto}</small></span><span className="dt-vai">›</span>
          </button>
        ))}
      </div>}
      {apri && <CollegaA x={x} c={c} propri={propri} chiudi={() => setApri(false)} />}
    </section>
  );
}

/** Il foglio «Collega a qualcosa che c'è già»: ricerca, schede, caselle; «Fatto» salva le differenze. */
export function CollegaA({ x, c, propri, chiudi }: { x: Cosa; c: Comuni; propri: string[]; chiudi: () => void }) {
  const { d, esegui } = c;
  const prima = useMemo(() => collegatiA(d, x), [d, x]);
  const [scelti, setScelti] = useState(() => new Set(prima.map((l) => chiave(l.cosa))));
  const [gruppo, setGruppo] = useState<Gruppo | 'tutto'>('tutto');
  const [testo, setTesto] = useState('');
  const [invio, setInvio] = useState(false);
  const q = testo.trim().toLowerCase();
  const tutte = voci(d).filter((v) => v.k !== chiave(x) && !propri.includes(v.k)
    && (gruppo === 'tutto' || v.gruppo === gruppo) && (!q || `${v.tit} ${v.sotto}`.toLowerCase().includes(q)));
  // in cima cio' che è già collegato; per gruppo al massimo 30 righe (la ricerca trova il resto)
  const perGruppo = (['esami', 'impegni', 'documenti', 'medicine'] as Gruppo[]).map((g) => {
    const l = tutte.filter((v) => v.gruppo === g);
    return [g, [...l.filter((v) => scelti.has(v.k)), ...l.filter((v) => !scelti.has(v.k)).slice(0, gruppo === 'tutto' ? 8 : 30)]] as const;
  }).filter(([, l]) => l.length);
  async function fatto() {
    setInvio(true);
    const lavori: Promise<unknown>[] = [];
    for (const k of scelti) if (!prima.some((l) => chiave(l.cosa) === k)) {
      const [tipo, id] = k.split(':') as [Cosa['tipo'], string];
      lavori.push(x.tipo === 'evento' && tipo === 'evento' ? azioni.collega(x.id, id) : azioni.collegaA(d.profilo.id, x, { tipo, id }));
    }
    for (const l of prima) if (!scelti.has(chiave(l.cosa))) {
      lavori.push(l.id ? azioni.scollegaA(l.id) : azioni.scollega(x.id, l.cosa.id));
    }
    await esegui(Promise.all(lavori));
    setInvio(false); chiudi();
  }
  return (
    <FoglioBasso titolo="Collega a qualcosa che c'è già" chiudi={chiudi}>
      <Modifichi di={(x.tipo === 'evento' ? d.eventi.find((e) => e.id === x.id)?.tit : x.tipo === 'impegno' ? d.agenda.find((s) => s.id === x.id)?.tit : '') || 'questa voce'}
        cosa="i collegamenti: a quali documenti, medicine, visite o esami è legata" />
      <div className="origini-cerca"><input value={testo} onChange={(e) => setTesto(e.target.value)} placeholder="🔍 Cerca: referto, esame, medicina…" aria-label="Cerca" /></div>
      <div className="co-schede" role="tablist">
        {GRUPPI.map(([g, eti]) => <button key={g} type="button" role="tab" aria-selected={gruppo === g} onClick={() => setGruppo(g)}>{eti}</button>)}
      </div>
      <div className="tf origini-lista">
        {!perGruppo.length && <p className="empty">Niente da collegare{q ? ' con questa ricerca' : ''}.</p>}
        {perGruppo.map(([g, l]) => (
          <section key={g}>
            <div className="tf-sez"><span className="tf-lab">{TITOLI_GRUPPO[g]}</span></div>
            {l.map((v) => {
              const on = scelti.has(v.k);
              return (
                <button key={v.k} type="button" role="checkbox" aria-checked={on} className="tf-riga co-riga" style={{ ['--c' as string]: v.col }}
                  onClick={() => { const n = new Set(scelti); if (on) n.delete(v.k); else n.add(v.k); setScelti(n); }}>
                  <i className="co-box" aria-hidden="true">{on ? '✓' : ''}</i>
                  <span className="tf-t"><b>{v.tit}</b><small>{v.sotto}</small></span>
                </button>
              );
            })}
          </section>
        ))}
        <p className="co-nota">Collegare non vuol dire «nasce da»: dice solo che le due cose vanno insieme. «Nasce da» resta per l'ordine nel percorso.</p>
      </div>
      <div className="co-piede"><button type="button" className="primary" disabled={invio} onClick={() => void fatto()}>{invio ? 'Salvo…' : 'Fatto'}</button>
        <button type="button" className="ghost" onClick={chiudi}>Annulla</button></div>
    </FoglioBasso>
  );
}
