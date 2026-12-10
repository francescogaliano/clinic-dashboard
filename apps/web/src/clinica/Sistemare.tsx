/*
 * «Da sistemare»: le proposte del catalogo sui parametri della persona
 * (collegare, unire i doppioni, separare grandezze diverse). Quadro propone,
 * l'utente conferma: niente si applica da solo (CLAUDE.md).
 * «Non sono lo stesso» / «lascia cosi'» si ricordano solo in questo browser.
 */
import { useEffect, useMemo, useState } from 'react';
import { DaSistemare, GRANDEZZE, VOCI, type Analita, type Grandezza } from '@quadro/shared';
import { z } from 'zod';
import { chiama, messaggio, post } from '../api';
import type { Comuni } from './Quadro';

const Ok = z.unknown();
const chiave = (x: DaSistemare) => x.tipo === 'fondi' ? `fondi:${[...x.analiti].sort().join('+')}` : `${x.tipo}:${x.analita_id}:${x.tipo === 'collega' ? x.catalogo : ''}`;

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
      <span className="t"><b>{n === 1 ? '1 cosa da sistemare' : `${n} cose da sistemare`}</b><small>nomi doppi e unita' da mettere in ordine</small></span>
      <span className="vai" aria-hidden="true">›</span>
    </button>
  );
}

const nomeVoce = (id: string | null) => (id ? VOCI.get(id)?.nome ?? id : '');
const loincVoce = (id: string) => VOCI.get(id)?.loinc[0];
const quante = (n: number) => (n === 1 ? '1 misura' : `${n} misure`);

export function FoglioSistemare({ c, coda, ignora, chiudi }: { c: Comuni; coda: DaSistemare[]; ignora: (x: DaSistemare) => void; chiudi: () => void }) {
  const per = useMemo(() => new Map(c.d.analiti.map((a) => [a.id, a])), [c.d.analiti]);
  const fondi = coda.filter((x): x is Extract<DaSistemare, { tipo: 'fondi' }> => x.tipo === 'fondi');
  const separa = coda.filter((x): x is Extract<DaSistemare, { tipo: 'separa' }> => x.tipo === 'separa');
  const collega = coda.filter((x): x is Extract<DaSistemare, { tipo: 'collega' }> => x.tipo === 'collega');
  /* tutte selezionate per partire, anche quelle che compaiono dopo un'unione o una separazione */
  const [esclusi, setEsclusi] = useState<Set<string>>(new Set());
  const scelti = new Set(collega.map((x) => x.analita_id).filter((id) => !esclusi.has(id)));
  const [tutti, setTutti] = useState(false);
  const [errore, setErrore] = useState<string>();
  const [lavoro, setLavoro] = useState(false);
  const fai = async (p: () => Promise<unknown>) => {
    setErrore(undefined); setLavoro(true);
    try { await p(); } catch (x) { setErrore(messaggio(x)); }
    await c.esegui(Promise.resolve()); // ricarica i dati anche dopo un errore a meta'
    setLavoro(false);
  };
  const personaId = c.d.profilo.id;

  /* fondi: resta quello gia' collegato o quello con piu' misure */
  const unisci = (x: (typeof fondi)[number]) => {
    const [resta, ...altri] = x.analiti.map((id) => per.get(id)).filter((a): a is Analita => Boolean(a))
      .sort((a, b) => Number(Boolean(b.catalogo)) - Number(Boolean(a.catalogo)) || b.misure - a.misure);
    return fai(async () => {
      for (const a of altri) await chiama(Ok, `/api/analiti/${a.id}/fondi`, post({ in: resta!.id }));
      if (!resta!.catalogo) await chiama(Ok, `/api/persone/${personaId}/analiti/collega`, post({ coppie: [{ analita_id: resta!.id, catalogo: x.catalogo }] }));
    });
  };
  /* separa: resta la grandezza della voce gia' collegata, altrimenti quella con piu' misure; le altre si spostano */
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

  const visibili = tutti ? collega : collega.slice(0, 6);
  return (
    <div className="ov" onClick={(e) => { if (e.target === e.currentTarget) chiudi(); }} role="dialog" aria-modal="true" aria-label="Da sistemare">
      <div className="modal sistemare" style={{ maxWidth: 640 }}>
        <div className="mhead"><h2>Da sistemare</h2><button className="icon" onClick={chiudi} aria-label="Chiudi">✕</button></div>
        <div className="mbody">
          <p className="sis-nota">Quadro propone, tu confermi. Niente cambia da solo e niente si perde: il valore stampato sul referto resta sempre salvato.</p>
          {!coda.length && <p className="empty">Tutto in ordine.</p>}
          {errore && <p className="alrt" role="alert">{errore}</p>}

          {fondi.length > 0 && <section className="dt-sez"><h3>Stesso esame, due nomi · {fondi.length}</h3>
            {fondi.map((x) => (
              <div key={chiave(x)} className="sis-blocco">
                <b className="sis-tit">{nomeVoce(x.catalogo)}</b>
                <div className="sis-q">Per il catalogo sono lo stesso esame <span className="lo">LOINC {loincVoce(x.catalogo)}</span></div>
                <ul className="sis-nomi">{x.analiti.map((id) => { const a = per.get(id); return a && <li key={id}>«{a.nome}» <small>· {quante(a.misure)}{a.unita.length ? ` in ${a.unita.join(', ')}` : ''}</small></li>; })}</ul>
                <div className="sis-az"><button className="primary" disabled={lavoro} onClick={() => unisci(x)}>Uniscili</button><button className="sis-no" onClick={() => ignora(x)}>non sono lo stesso</button></div>
              </div>
            ))}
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
                  <div className="sis-az"><button className="primary" disabled={lavoro} onClick={() => separale(x)}>Separale</button><button className="sis-no" onClick={() => ignora(x)}>lascia cosi'</button></div>
                </div>
              );
            })}
          </section>}

          {collega.length > 0 && <section className="dt-sez"><h3>Riconosciuti dal catalogo · {collega.length}</h3>
            <p className="sis-q" style={{ margin: '0 0 6px' }}>Collegarli fa riconoscere da soli i nomi diversi dei prossimi referti e mette in fila le unita' convertibili.</p>
            {visibili.map((x) => {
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
            {!tutti && collega.length > 6 && <button className="sis-altri" onClick={() => setTutti(true)}>… e altri {collega.length - 6}</button>}
            <div className="sis-az"><button className="primary" disabled={lavoro || !scelti.size} onClick={collegaScelti}>
              {scelti.size === 1 ? 'Collega quello selezionato' : `Collega i ${scelti.size} selezionati`}</button></div>
          </section>}
        </div>
      </div>
    </div>
  );
}
