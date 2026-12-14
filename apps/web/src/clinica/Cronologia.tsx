/*
 * Cronologia e annulla (12/12/2026).
 * - La barra in basso: dopo ogni azione che si può invertire, per 8 secondi, «… · Annulla».
 * - La pagina «Cosa è cambiato»: in cima le azioni di questa sessione, ognuna con Annulla;
 *   sotto tutto quello che è cambiato (chi, quando, cosa), letto dal registro, che non ha dati clinici:
 *   i nomi li mette l'app con i dati che ha già, e una cosa eliminata resta «eliminata».
 */
import { MOTIVO_ETI } from './NonSiFa';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { z } from 'zod';
import { chiama, messaggio } from '../api';
import { annullabili, esegui as annullaUna, esiste, iscriviti } from './annulla';
import { TIPI_EVENTO, corto, giornoDi } from './comuni';
import type { Comuni } from './Quadro';
import { Info } from './Parti';

const usaPila = () => useSyncExternalStore(iscriviti, annullabili);

export function BarraAnnulla({ ricarica, vai }: { ricarica: () => Promise<void>; vai: (t: string) => void }) {
  const pila = usaPila();
  const ultima = pila[0];
  const [visibile, setVisibile] = useState<number | null>(null);
  const [errore, setErrore] = useState<string>();
  useEffect(() => {
    if (!ultima || ultima.fatto) return;
    setVisibile(ultima.id); setErrore(undefined);
    const t = setTimeout(() => setVisibile(null), 8000);
    return () => clearTimeout(t);
  }, [ultima?.id, ultima?.quando]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ultima || visibile !== ultima.id) return null;
  return (
    <div className="ann-barra" role="status">
      <span className="ann-t">{errore ?? (ultima.fatto ? `Annullato: ${ultima.testo.charAt(0).toLowerCase()}${ultima.testo.slice(1)}` : ultima.testo)}</span>
      {!ultima.fatto && esiste(ultima.chiave) && <button type="button" className="ann-btn" onClick={() => { void annullaUna(ultima.id).then(ricarica).catch((x) => setErrore(`Non si è potuto annullare: ${messaggio(x)}`)); }}>Annulla</button>}
      <button type="button" className="ann-storia" onClick={() => { setVisibile(null); vai('cronologia'); }} aria-label="Cronologia">🕘</button>
    </div>
  );
}

const Voce = z.object({ quando: z.string(), utente_id: z.string().nullable(), azione: z.string(), risorsa: z.string(), dettaglio: z.record(z.string(), z.unknown()) });
const AZIONE: Record<string, string> = { creazione: 'aggiunto', modifica: 'cambiato', eliminazione: 'eliminato' };
const COSA: Record<string, [string, string]> = {
  eventi: ['📄', 'registrazione'], agenda: ['📅', 'cosa da fare'], farmaci: ['💊', 'medicina'], condizioni: ['⚕', 'diagnosi'], documenti: ['📎', 'documento'],
  misure: ['📊', 'valore'], medici: ['👨‍⚕️', 'medico'], presidi: ['🦯', 'presidio'], passaggi: ['☑', 'passo'], collegamenti: ['🔗', 'collegamento'], persone: ['👤', 'scheda'],
  pannelli: ['📊', 'gruppo di valori'], analiti: ['📊', 'parametro'], aree: ['🗂', 'area del corpo'], esiti: ['📄', 'esito di un esame'],
};

export function CronologiaPagina({ c }: { c: Comuni }) {
  const pila = usaPila();
  const [voci, setVoci] = useState<z.infer<typeof Voce>[] | null>(null);
  const [errore, setErrore] = useState<string>();
  useEffect(() => {
    chiama(Voce.array(), `/api/persone/${c.d.profilo.id}/cronologia?limite=150`).then(setVoci).catch((x) => setErrore(messaggio(x)));
  }, [c.d]);
  const nomeDi = (risorsa: string) => {
    const [t, id] = risorsa.split('/');
    if (!id) return null;
    const ev = t === 'eventi' ? c.d.eventi.find((x) => x.id === id) : null;
    if (ev) return ev.tit || TIPI_EVENTO[ev.tipo]?.eti || '';
    const r = t === 'agenda' ? (c.d.agenda.find((x) => x.id === id) ?? c.d.nonSiFa.find((x) => x.id === id)) : t === 'farmaci' ? c.d.farmaci.find((x) => x.id === id)
      : t === 'condizioni' ? c.d.condizioni.find((x) => x.id === id) : t === 'documenti' ? c.d.documenti.find((x) => x.id === id) : null;
    return r ? ('tit' in r ? r.tit : 'nome' in r ? r.nome : 'etichetta' in r ? (r as { etichetta: string }).etichetta : '') || null : null;
  };
  const apri = (risorsa: string) => {
    const [t, id] = risorsa.split('/');
    if (!id) return undefined;
    if (t === 'eventi' && c.d.eventi.some((x) => x.id === id)) return () => c.vai('storia', id);
    if (t === 'agenda' && (c.d.agenda.some((x) => x.id === id) || c.d.nonSiFa.some((x) => x.id === id))) return () => c.vai('agenda', id);
    if (t === 'farmaci' && c.d.farmaci.some((x) => x.id === id)) return () => c.vai('farmaco', id);
    if (t === 'condizioni' && c.d.condizioni.some((x) => x.id === id)) return () => c.vai('condizione', id);
    return undefined;
  };
  const giorni = new Map<string, z.infer<typeof Voce>[]>();
  /* tante aggiunte di fila dalla stessa persona in pochi istanti (il profilo dimostrativo, un import) diventano una riga sola */
  const compatte: (z.infer<typeof Voce> & { blocco?: number })[] = [];
  for (const v of voci ?? []) {
    const p = compatte.at(-1);
    if (p && v.azione === 'creazione' && p.azione === 'creazione' && v.utente_id === p.utente_id && Math.abs(+new Date(p.quando) - +new Date(v.quando)) < 120_000) {
      compatte[compatte.length - 1] = { ...p, blocco: (p.blocco ?? 1) + 1 };
    } else compatte.push(v);
  }
  for (const v of compatte) { const g = giornoDi(v.quando); giorni.set(g, [...(giorni.get(g) ?? []), v]); }
  const ora = (iso: string) => new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="im cr">
      {c.puoScrivere && pila.length > 0 && (
        <section className="pt" style={{ ['--c' as string]: 'var(--visita)' }}>
          <div className="pt-testa"><span className="pt-i" aria-hidden="true">↺</span><h3><span>Fatte adesso, si possono annullare</span></h3></div>
          <div className="pt-corpo">
            {pila.slice(0, 10).map((x) => (
              <div key={x.id} className="cr-riga">
                <span className="cr-t"><b className={x.fatto ? 'annullata' : undefined}>{x.testo}</b><small>{ora(new Date(x.quando).toISOString())}{x.fatto ? ' · annullata' : x.superata ? ' · poi cambiata di nuovo' : !esiste(x.chiave) ? ' · non c’è più' : ''}</small></span>
                {!x.fatto && !x.superata && esiste(x.chiave) && <button type="button" className="pt-az" onClick={() => void c.esegui(annullaUna(x.id))}>Annulla</button>}
              </div>))}
          </div>
        </section>)}
      <p className="pt-spiega">Tutto quello che è cambiato <Info titolo="Cosa è cambiato">Qui c'è ogni modifica, chi l'ha fatta e quando. Le azioni appena fatte si annullano dal riquadro in alto o dalla barra in basso. Eliminare e «non è stata fatta» non si annullano: per questo chiedono conferma prima.</Info></p>
      {errore && <p className="alrt">{errore}</p>}
      {!voci && !errore && <p className="pt-vuoto">Carico…</p>}
      {voci && !voci.length && <p className="pt-vuoto">Ancora nessuna modifica.</p>}
      {[...giorni].map(([g, vv]) => (
        <section key={g} className="cr-giorno">
          <h3>{corto(g)}</h3>
          {vv.map((v, i) => {
            const parti = v.risorsa.split('/'); const t = parti[0]!; const [ico, cosa] = COSA[t] ?? ['•', t || 'voce'];
            const n = nomeDi(v.risorsa); const f = apri(v.risorsa);
            const chi = v.utente_id ? c.nomi.get(v.utente_id) ?? 'qualcuno' : 'il sistema';
            const q = n ? `«${n}»` : cosa; const dt = v.dettaglio;
            /* cosa è successo, in parole: il dettaglio tecnico del registro dice che tipo di cambiamento era */
            const blocco = (v as { blocco?: number }).blocco ?? 1;
            const cosaE = blocco >= 6 ? `aggiunte ${blocco} cose insieme (per esempio il profilo dimostrativo o un import)` : parti[2] === 'dosi' ? (v.azione === 'creazione' ? `segnata una dose di ${q}` : `tolta una dose di ${q}`)
              : parti[2] === 'richieste' ? `cambiati i valori richiesti di ${q}`
              : dt.fatto ? `segnato fatto ${q}` : dt.fissato ? `fissato il giorno di ${q}` : dt.sfissato ? `${q} torna da prenotare`
              : dt.riaperto ? `${q} torna da fare` : dt.scollegato ? `${q} staccato dalla registrazione` : dt.torna_da_fare ? `${q} non era stato fatto: tolta la registrazione`
              : dt.non_si_fa ? `${q} non si farà (${(MOTIVO_ETI[String(dt.non_si_fa)] ?? '').toLowerCase()})` : dt.si_fa ? `${q} rimesso da fare`
              : dt.da_impegno ? `registrato ${q}` : dt.da_evento ? `${q} rimesso in agenda` : dt.sospeso ? `sospesa ${q}` : dt.ripreso ? `ripresa ${q}` : dt.unito ? `unito un doppione in ${q}`
              : v.azione === 'eliminazione' ? `eliminato: ${cosa} (il nome non si tiene nel registro, per riservatezza)`
              : `${AZIONE[v.azione] ?? v.azione} ${q}`;
            const dentro = <><span className="cr-ico" aria-hidden="true">{parti[2] === 'dosi' ? '💊' : ico}</span>
              <span className="cr-t"><b>{cosaE.charAt(0).toUpperCase() + cosaE.slice(1)}</b>
                <small>{ora(v.quando)} · {chi}{!n && v.azione !== 'eliminazione' && t !== 'collegamenti' && t !== 'passaggi' ? ' · non c’è più' : ''}</small></span>
              {f && <em aria-hidden="true">›</em>}</>;
            return f ? <button key={i} type="button" className="cr-riga" onClick={f}>{dentro}</button> : <div key={i} className="cr-riga">{dentro}</div>;
          })}
        </section>))}
    </div>
  );
}
