/*
 * «Da sistemare»: le proposte del catalogo sui parametri della persona
 * (collegare, unire i doppioni, separare grandezze diverse). Quadro propone,
 * l'utente conferma: niente si applica da solo (CLAUDE.md).
 * «Non sono lo stesso» / «lascia così» si ricordano solo in questo browser.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Analita, DaSistemare, FusioneFatta, GIORNI_ANNULLA_FUSIONE, GRANDEZZE, VOCI, grandezzaDi, type Grandezza, type Misura } from '@quadro/shared';
import { z } from 'zod';
import { chiama, messaggio, post } from '../api';
import { corto, numero, giornoDi } from './comuni';
import type { Comuni } from './Quadro';

const Ok = z.unknown();
const chiaveChiara = (x: DaSistemare) => x.tipo === 'fondi' ? `fondi:${[...x.analiti].sort().join('+')}` : `${x.tipo}:${x.analita_id}:${x.tipo === 'collega' ? x.catalogo : ''}`;
/** Nel browser solo un'impronta (FNV-1a): niente nomi di parametri, così la memoria del browser non contiene dati sulla salute (informativa, «Cookie e memoria del browser»). */
const chiave = (x: DaSistemare) => { let h = 0x811c9dc5; for (const ch of chiaveChiara(x)) { h ^= ch.codePointAt(0)!; h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); };

function ignorati(personaId: string): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem('quadro-ignorati-' + personaId) ?? '[]') as string[]); } catch { return new Set(); }
}
function ignora(personaId: string, k: string) {
  try { localStorage.setItem('quadro-ignorati-' + personaId, JSON.stringify([...ignorati(personaId), k])); } catch { /* solo comodita' */ }
}

/** Carica la coda quando cambiano i dati (dopo ogni modifica la vista li ricarica). */
export function useDaSistemare(c: Comuni) {
  const personaId = c.d.profilo.id;
  const [coda, setCoda] = useState<DaSistemare[]>([]);
  const [giro, setGiro] = useState(0);
  useEffect(() => {
    let vivo = true;
    chiama(DaSistemare.array(), `/api/persone/${personaId}/analiti/da-sistemare`)
      .then((r) => { if (vivo) { const no = ignorati(personaId); setCoda(r.filter((x) => !no.has(chiave(x)))); } })
      .catch(() => { if (vivo) setCoda([]); });
    return () => { vivo = false; };
  }, [personaId, c.d.analiti, c.d.misure, giro]);
  return { coda, ignora: (x: DaSistemare) => { ignora(personaId, chiave(x)); setGiro((g) => g + 1); } };
}

export function AvvisoSistemare({ n, apri }: { n: number; apri: () => void }) {
  if (!n) return null;
  return (
    <button className="coda-avviso" onClick={apri}>
      <span aria-hidden="true">🧩</span>
      <span className="t"><b>{n === 1 ? '1 cosa da sistemare' : `${n} cose da sistemare`}</b><small>nomi doppi e unità da mettere in ordine</small></span>
      <span className="vai" aria-hidden="true">›</span>
    </button>
  );
}

const nomeVoce = (id: string | null) => (id ? VOCI.get(id)?.nome ?? id : '');
const loincVoce = (id: string) => VOCI.get(id)?.loinc[0];
const quante = (n: number) => (n === 1 ? '1 misura' : `${n} misure`);

/* resta il parametro con più misure (poi quello già collegato): il nome che si vede è quello che ha i valori */
function ordinaPerResta(ids: string[], per: Map<string, Analita>): Analita[] {
  return ids.map((id) => per.get(id)).filter((a): a is Analita => Boolean(a))
    .sort((a, b) => b.misure - a.misure || Number(Boolean(b.catalogo)) - Number(Boolean(a.catalogo)));
}

/** Le misure di un parametro, dalla più recente. */
function misureDi(c: Comuni, id: string): Misura[] {
  return c.d.misure.filter((m) => m.analita_id === id).sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
}

function Colonna({ c, a }: { c: Comuni; a: Analita }) {
  const ms = misureDi(c, a.id);
  const anni = [...new Set(ms.map((m) => m.data.slice(0, 4)))].sort();
  const lab = Object.entries(ms.reduce<Record<string, number>>((t, m) => (m.lab ? { ...t, [m.lab]: (t[m.lab] ?? 0) + 1 } : t), {})).sort((x, y) => y[1] - x[1])[0]?.[0];
  const ultimi = ms.slice(0, 3).map((m) => (m.valore !== null ? numero(m.valore) : m.testo)).join(' · ');
  return (
    <div className="cf-col">
      <b>{a.nome}</b>
      <span><small>misure</small>{ms.length}{anni.length ? `, ${anni.length > 1 ? `dal ${anni[0]} al ${anni.at(-1)}` : `nel ${anni[0]}`}` : ''}</span>
      {ultimi && <span><small>ultimi valori</small>{ultimi} {ms[0]?.um}</span>}
      {lab && <span><small>laboratorio</small>{lab}</span>}
    </div>
  );
}

export function FoglioSistemare({ c, coda, ignora, chiudi }: { c: Comuni; coda: DaSistemare[]; ignora: (x: DaSistemare) => void; chiudi: () => void }) {
  const per = useMemo(() => new Map(c.d.analiti.map((a) => [a.id, a])), [c.d.analiti]);
  type Fondi = Extract<DaSistemare, { tipo: 'fondi' }>;
  const fondi = coda.filter((x): x is Fondi => x.tipo === 'fondi');
  const sicuri = fondi.filter((x) => x.sicuro);
  const daGuardare = fondi.filter((x) => !x.sicuro);
  const separa = coda.filter((x): x is Extract<DaSistemare, { tipo: 'separa' }> => x.tipo === 'separa');
  const collega = coda.filter((x): x is Extract<DaSistemare, { tipo: 'collega' }> => x.tipo === 'collega');
  /* tutte selezionate per partire, anche quelle che compaiono dopo un'unione o una separazione */
  const [esclusi, setEsclusi] = useState<Set<string>>(new Set());
  const scelti = new Set(collega.map((x) => x.analita_id).filter((id) => !esclusi.has(id)));
  const [elenco, setElenco] = useState(false);
  const [errore, setErrore] = useState<string>();
  const [lavoro, setLavoro] = useState(false);
  /* l'ultima unione fatta qui, per poterla annullare subito */
  const [appena, setAppena] = useState<{ testo: string; fusioni: string[] } | null>(null);
  const personaId = c.d.profilo.id;
  const fai = async (p: () => Promise<unknown>) => {
    setErrore(undefined); setLavoro(true);
    try { await p(); } catch (x) { setErrore(messaggio(x)); }
    await c.esegui(Promise.resolve()); // ricarica i dati anche dopo un errore a metà
    setLavoro(false);
  };

  const unisciUno = async (x: Fondi) => {
    const [resta, ...altri] = ordinaPerResta(x.analiti, per);
    for (const a of altri) await chiama(Ok, `/api/analiti/${a.id}/fondi`, post({ in: resta!.id }));
    const dopo = await chiama(Analita.array(), `/api/persone/${personaId}/analiti`);
    if (!dopo.find((a) => a.id === resta!.id)?.catalogo)
      await chiama(Ok, `/api/persone/${personaId}/analiti/collega`, post({ coppie: [{ analita_id: resta!.id, catalogo: x.catalogo }] }));
    return { resta: resta!, altri };
  };
  const ricordaUnione = async (testo: string, coppie: { resta: Analita; altri: Analita[] }[]) => {
    const fatte = await chiama(FusioneFatta.array(), `/api/persone/${personaId}/fusioni`);
    const ids = coppie.flatMap((p) => p.altri.map((a) => fatte.find((f) => f.verso_id === p.resta.id && f.origine_id === a.id)?.id)).filter((x): x is string => Boolean(x));
    setAppena({ testo, fusioni: ids });
  };
  const unisci = (x: Fondi) => fai(async () => {
    const r = await unisciUno(x);
    await ricordaUnione(`Uniti ${[r.resta, ...r.altri].map((a) => `«${a.nome}»`).join(' e ')}`, [r]);
  });
  const mettiInOrdine = () => fai(async () => {
    const fatti = [];
    for (const x of sicuri) fatti.push(await unisciUno(x));
    await ricordaUnione(`Messi in ordine ${fatti.length === 1 ? '1 nome doppio' : `${fatti.length} nomi doppi`}`, fatti);
  });
  const annulla = () => fai(async () => {
    for (const id of appena?.fusioni ?? []) await chiama(Ok, `/api/fusioni/${id}/annulla`, post({}));
    setAppena(null);
  });

  /* separa: resta la grandezza della voce già collegata, altrimenti quella con più misure; le altre si spostano */
  const restaDi = (x: (typeof separa)[number]) => {
    const a = per.get(x.analita_id);
    const propria = a?.catalogo ? VOCI.get(a.catalogo)?.grandezza : undefined;
    return x.gruppi.find((g) => g.grandezza === propria) ?? [...x.gruppi].sort((p, q) => q.misure - p.misure)[0]!;
  };
  const separale = (x: (typeof separa)[number]) => {
    const a = per.get(x.analita_id)!;
    const resta = restaDi(x);
    return fai(async () => {
      for (const g of x.gruppi.filter((g) => g !== resta))
        await chiama(Ok, `/api/analiti/${a.id}/separa`, post(g.catalogo ? { grandezza: g.grandezza, catalogo: g.catalogo } : { grandezza: g.grandezza, nome: `${a.nome} (${g.unita[0]})` }));
    });
  };
  const collegaScelti = () => fai(() => chiama(Ok, `/api/persone/${personaId}/analiti/collega`,
    post({ coppie: collega.filter((x) => scelti.has(x.analita_id)).map((x) => ({ analita_id: x.analita_id, catalogo: x.catalogo })) })));

  const unitaUguali = (xs: Analita[]) => {
    const us = [...new Set(xs.flatMap((a) => a.unita))];
    if (us.length <= 1) return us[0] ? `Stessa unità (${us[0]})` : null;
    const gs = new Set(us.map((u) => grandezzaDi(u)));
    return gs.size === 1 && !gs.has(null) ? `Unità diverse ma convertibili (${us.join(', ')})` : null;
  };

  return (
    <div className="ov" onClick={(e) => { if (e.target === e.currentTarget) chiudi(); }} role="dialog" aria-modal="true" aria-label="Da sistemare">
      <div className="modal sistemare" style={{ maxWidth: 640 }}>
        <div className="mhead"><h2>Da sistemare</h2><button className="icon" onClick={chiudi} aria-label="Chiudi">✕</button></div>
        <div className="mbody">
          <p className="sis-nota">Quadro raccoglie in un tocco solo ciò che è sicuro e ti chiede solo i casi veri, con le prove davanti. Nel dubbio lascia così: non succede niente di male.</p>
          {appena && <div className="sis-toast" role="status"><span>{appena.testo}</span>{appena.fusioni.length > 0 && <button disabled={lavoro} onClick={annulla}>annulla</button>}</div>}
          {!coda.length && <p className="empty">Tutto in ordine.</p>}
          {errore && <p className="alrt" role="alert">{errore}</p>}

          {sicuri.length > 0 && <section className="dt-sez"><h3>Sicuro · basta un tocco</h3>
            <div className="sis-sicuro">
              <b className="sis-tit">{sicuri.length === 1 ? '1 nome doppio senza misure' : `${sicuri.length} nomi doppi senza misure`}</b>
              <div className="sis-q">Erano contenitori vuoti con un altro nome. Nessuna misura si sposta: il nome vuoto diventa solo un altro modo di chiamare lo stesso esame.</div>
              <ul className="sis-nomi">{sicuri.slice(0, elenco ? undefined : 6).map((x) => { const [resta, ...altri] = ordinaPerResta(x.analiti, per); return (
                <li key={chiave(x)}>{altri.map((a) => <s key={a.id}>{a.nome}</s>).reduce<ReactNode[]>((t, n, i) => (i ? [...t, ', ', n] : [n]), [])} → {resta?.nome}</li>); })}
                {!elenco && sicuri.length > 6 && <li><button className="sis-altri" onClick={() => setElenco(true)}>… e altri {sicuri.length - 6}</button></li>}</ul>
              <div className="sis-az"><button className="primary" disabled={lavoro} onClick={mettiInOrdine}>{sicuri.length === 1 ? 'Mettilo in ordine' : `Metti in ordine i ${sicuri.length}`}</button></div>
            </div>
          </section>}

          {daGuardare.length > 0 && <section className="dt-sez"><h3>Da guardare tu · {daGuardare.length}</h3>
            {daGuardare.map((x) => {
              const as = ordinaPerResta(x.analiti, per);
              const u = unitaUguali(as);
              return (
                <div key={chiave(x)} className="sis-blocco">
                  <b className="sis-tit">Sono lo stesso esame?</b>
                  <div className="confronto">{as.map((a) => <Colonna key={a.id} c={c} a={a} />)}</div>
                  <div className="prova">✓ <span>Non compaiono mai nello stesso referto</span></div>
                  {u && <div className="prova">✓ <span>{u}</span></div>}
                  <div className="prova">✓ <span>Per il catalogo sono lo stesso esame: {nomeVoce(x.catalogo)} {loincVoce(x.catalogo) && <span className="lo">LOINC {loincVoce(x.catalogo)}</span>}</span></div>
                  <div className="sis-az"><button className="primary" disabled={lavoro} onClick={() => unisci(x)}>Si', uniscili</button><button className="sis-no" onClick={() => ignora(x)}>Lascia separati</button></div>
                  <div className="sis-q">Se li unisci, per {GIORNI_ANNULLA_FUSIONE} giorni puoi separarli di nuovo com'erano.</div>
                </div>
              );
            })}
          </section>}

          {separa.length > 0 && <section className="dt-sez"><h3>Due grandezze nello stesso posto · {separa.length}</h3>
            {separa.map((x) => {
              const a = per.get(x.analita_id);
              if (!a) return null;
              const resta = restaDi(x);
              return (
                <div key={chiave(x)} className="sis-blocco">
                  <b className="sis-tit">{a.nome}</b>
                  <div className="sis-q">Misure in {x.gruppi.map((g) => GRANDEZZE[g.grandezza as Grandezza] ?? g.grandezza).join(' e ')}: sulla stessa linea non hanno senso.</div>
                  {x.gruppi.map((g) => (
                    <div key={g.grandezza} className="sis-gr"><span className="n">{quante(g.misure)}</span>
                      <span>in {g.unita.join(', ')} → {g === resta ? <>restano in <b>{a.nome}</b></> : <>vanno in <b>{g.catalogo ? nomeVoce(g.catalogo) : `${a.nome} (${g.unita[0]})`}</b></>}</span></div>
                  ))}
                  <div className="sis-az"><button className="primary" disabled={lavoro} onClick={() => separale(x)}>Separale</button><button className="sis-no" onClick={() => ignora(x)}>Lascia così</button></div>
                </div>
              );
            })}
          </section>}

          {collega.length > 0 && <section className="dt-sez"><h3>Riconosciuti dal catalogo · {collega.length}</h3>
            <p className="sis-q" style={{ margin: '0 0 6px' }}>Collegarli non sposta niente: serve solo a riconoscere da soli i nomi dei prossimi referti e a mettere in fila le unità convertibili.</p>
            {elenco && collega.map((x) => {
              const a = per.get(x.analita_id);
              if (!a) return null;
              return (
                <label key={chiave(x)} className="sis-riga">
                  <input type="checkbox" checked={scelti.has(x.analita_id)} onChange={(e) => { const n = new Set(esclusi); if (e.target.checked) n.delete(x.analita_id); else n.add(x.analita_id); setEsclusi(n); }} />
                  <span className="t"><b>{a.nome}</b>{a.nome !== nomeVoce(x.catalogo) && <><span className="freccia">→</span><b>{nomeVoce(x.catalogo)}</b></>}
                    <small>{quante(a.misure)}{a.unita.length ? ` · ${a.unita.join(' e ')}` : ''} {loincVoce(x.catalogo) && <span className="lo">{loincVoce(x.catalogo)}</span>}</small></span>
                </label>
              );
            })}
            <div className="sis-az"><button className="primary" disabled={lavoro || !scelti.size} onClick={collegaScelti}>
              {scelti.size === collega.length ? (collega.length === 1 ? 'Collegalo' : `Collega tutti e ${collega.length}`) : `Collega i ${scelti.size} selezionati`}</button>
              <button className="sis-no" onClick={() => setElenco(!elenco)}>{elenco ? 'nascondi l\'elenco' : 'vedi l\'elenco'}</button></div>
          </section>}
        </div>
      </div>
    </div>
  );
}

/** Le unioni recenti, per «separa di nuovo» nel dettaglio di un parametro. */
export function useFusioni(c: Comuni) {
  const personaId = c.d.profilo.id;
  const [fatte, setFatte] = useState<FusioneFatta[]>([]);
  useEffect(() => {
    let vivo = true;
    chiama(FusioneFatta.array(), `/api/persone/${personaId}/fusioni`).then((r) => { if (vivo) setFatte(r); }).catch(() => { if (vivo) setFatte([]); });
    return () => { vivo = false; };
  }, [personaId, c.d.analiti]);
  return fatte;
}

export function SeparaDiNuovo({ c, f }: { c: Comuni; f: FusioneFatta }) {
  const [errore, setErrore] = useState<string>();
  const vai = async () => {
    try { await chiama(Ok, `/api/fusioni/${f.id}/annulla`, post({})); await c.esegui(Promise.resolve()); } catch (x) { setErrore(messaggio(x)); }
  };
  return (
    <p className="unito">Unito il {corto(giornoDi(f.creato))} con «{f.nome}», {quante(f.misure)} · <button onClick={vai}>separa di nuovo</button>
      {errore && <span className="alrt" role="alert"> {errore}</span>}</p>
  );
}
