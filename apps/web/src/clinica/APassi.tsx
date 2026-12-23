/*
 * Il motore dei percorsi guidati per le schede (16/12/2026). Le stesse domande, nello stesso ordine, per inserire e per
 * cambiare: inserendo vengono una per volta (Avanti, Salta, «Basta così»); cambiando si parte dal riassunto con tutto già
 * scritto e si tocca solo quello che cambia. `da` apre una domanda sola, e si salva lì.
 * La visita ha il suo (`PercorsoVisita`), come le medicine (`PercorsoMedicina`): hanno diramazioni proprie.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { mappaAree, oggiIso } from './comuni';
import type { Dati } from './dati';
import { messaggio } from '../api';
import { NUOVO, nomeNuovo, Testo } from './Guidato';
import type { Props } from './Modulo';
import { Barra, Cerca, Frase, Lista, NelPercorso, Riga, ScegliMese, Sezione, Testata, type Opz } from './PezziVisita';
import { usePasso } from './ritorno';

export type PassoA = {
  k: string; nome: string; tit: string; ico: string; corpo: ReactNode;
  /** cosa c'è scritto, per il riassunto; vuoto = ancora niente */
  val: string;
  /** senza questo non si salva: il messaggio dice cosa manca */
  manca?: string | false | undefined;
  /** un dato scritto male: ferma Avanti e Salva */
  errore?: string | false | undefined;
};

export function APassi({ ico, tit, sub, passi, frase, cambia, da, sporco, salva, chiudi, uscita, fondo, etiSalva = 'Salva', col, dentro, prima }: {
  /** cosa c'era prima del primo passo (una scelta fatta fuori di qui): «indietro» ci torna */
  prima?: (() => void) | undefined;
  ico: string; tit: string; sub?: string | undefined; passi: PassoA[]; frase?: string | undefined; cambia: boolean; da?: string | undefined; sporco: boolean;
  /** una cosa aperta dentro la domanda (un contatto dell'elenco): «Fatto» e «indietro» chiudono prima lei */
  dentro?: { tit: string; ico: string; errore?: string | false; chiudi: () => void } | null;
  salva: () => Promise<void>; chiudi: () => void; uscita?: Props['uscita'] | undefined; fondo?: ReactNode; etiSalva?: string; col?: string;
}) {
  const diretta = da ? passi.findIndex((p) => p.k === da) : -1;
  const [fase, setFase] = useState(diretta >= 0 ? diretta : cambia ? passi.length : 0);
  const [daRiep, setDaRiep] = useState(false), [chiedi, setChiedi] = useState(false), [invio, setInvio] = useState(false), [errore, setErrore] = useState('');
  const riep = fase >= passi.length;
  const p = passi[Math.min(fase, passi.length - 1)]!;
  const vaiA = (i: number) => { setErrore(''); setFase(i); };
  const esci = () => { if (invio) return; if (sporco) setChiedi(true); else chiudi(); };
  useEffect(() => { if (uscita) uscita.current = esci; return () => { if (uscita) uscita.current = null; }; });
  usePasso(() => {
    if (chiedi) { setChiedi(false); return true; }
    if (dentro) { dentro.chiudi(); return true; }
    if (diretta >= 0 && !daRiep) return false;
    if (daRiep) { setDaRiep(false); vaiA(passi.length); return true; }
    if (!cambia && fase > 0) { vaiA(fase - 1); return true; }
    if (prima) { prima(); return true; }
    return false;
  });
  const prova = async () => {
    const i = passi.findIndex((x) => x.errore || x.manca);
    if (i >= 0) { setChiedi(false); if (diretta < 0 && i !== fase) setDaRiep(cambia || riep); setFase(i); setErrore(passi[i]!.errore || passi[i]!.manca || ''); return; }
    setInvio(true); setErrore('');
    try { await salva(); } catch (e) { setErrore(e instanceof TypeError ? 'La rete è caduta mentre salvavo. Quello che hai scritto è ancora qui: riprova così com’è, non si salva due volte.' : e instanceof Error && !('stato' in e) ? e.message : messaggio(e)); } finally { setInvio(false); }
  };
  const avanti = () => {
    if (dentro) { if (dentro.errore) setErrore(dentro.errore); else { setErrore(''); dentro.chiudi(); } return; }
    if (riep || diretta >= 0) { if (cambia && !sporco) chiudi(); else void prova(); return; }
    const m = p.errore || p.manca;
    if (m) { setErrore(m); return; }
    if (daRiep) { setDaRiep(false); vaiA(passi.length); } else vaiA(fase + 1);
  };
  /* corretto quello che mancava, l'avviso sparisce da solo */
  const avviso = useRef('');
  const adesso = p.errore || p.manca || '';
  useEffect(() => { if (avviso.current && avviso.current !== adesso) setErrore((x) => (x === avviso.current ? '' : x)); avviso.current = adesso; }, [adesso]);
  const oltre = dentro ? 'Fatto' : riep || diretta >= 0 ? (cambia && !sporco ? 'Chiudi' : etiSalva) : daRiep ? 'Fatto' : p.val || p.manca ? 'Avanti' : 'Salta, lo scrivo dopo';
  return <NelPercorso.Provider value>
    <div className="pv">
      <Testata ico={chiedi ? '⏸' : dentro ? dentro.ico : riep ? ico : p.ico} tit={chiedi ? 'Vuoi finire dopo?' : dentro ? dentro.tit : riep ? tit : p.tit} sub={chiedi ? (cambia ? 'ci sono modifiche non salvate' : 'stai uscendo a metà') : riep ? sub : cambia ? sub ?? tit : tit} {...(col ? { col } : {})}
        indietro={chiedi || Boolean(dentro) || daRiep || (!cambia && fase > 0) || Boolean(prima)} chiudi={esci} cima={`${fase}${chiedi}${Boolean(dentro)}`} />
      {chiedi ? <div className="mbody pv-corpo"><div className="pv-uscita"><Lista nome="Uscire" val="" scegli={(k) => { if (k === 'butta') chiudi(); else { setChiedi(false); if (k === 'salva') void prova(); } }} opz={[
        { k: 'salva', t: 'Salva quello che c’è', s: passi.find((x) => x.manca)?.manca ? 'prima ti chiedo solo quello che serve' : cambia ? undefined : 'il resto lo aggiungi quando vuoi', ico: '💾' }, { k: 'continua', t: 'Continua adesso', s: 'torni dove eri', ico: '▶️' },
        { k: 'butta', t: cambia ? 'Butta le modifiche' : 'Butta tutto', s: cambia ? 'resta com’era prima' : 'non resta niente', ico: '🗑️' }]} /></div></div>
      : <div className="mbody pv-corpo">
        {!cambia && !riep && !daRiep && <Barra nomi={passi.map((x) => x.nome)} n={fase} aggiunto={-1} />}
        {frase && !riep && <Frase t={frase} />}
        {riep ? <><Sezione eti={cambia ? 'Tocca quello che vuoi cambiare' : 'Quello che hai scritto'}>{passi.map((x, i) => <Riga key={x.k} ico={x.ico} sopra={x.nome} t={x.val || 'non scritto'} az={x.val ? 'cambia' : 'aggiungi'} apri={() => { setDaRiep(true); vaiA(i); }} />)}</Sezione>{fondo}</> : p.corpo}
      </div>}
      {!chiedi && <div className="mfoot pv-piede">{errore && <p className="pv-err" role="alert">{errore}</p>}
        <button type="button" className={`pv-avanti${oltre.startsWith('Salta') ? ' salta' : ''}`} disabled={invio} onClick={avanti}>{invio ? 'Salvo…' : oltre}</button>
        {!cambia && !dentro && !riep && !daRiep && diretta < 0 && <div className="pv-sotto">{fase > 0 ? <button type="button" onClick={() => vaiA(fase - 1)}>‹ indietro</button> : <span />}
          {fase > 0 && !passi.some((x) => x.manca) && <button type="button" disabled={invio} onClick={() => void prova()}>Basta così: salvo quello che c’è</button>}</div>}</div>}
    </div>
  </NelPercorso.Provider>;
}

/** Riprovando dopo un errore non si rifà ciò che è già entrato: niente doppioni. */
export function useUna() {
  const entrati = useRef(new Map<string, unknown>());
  return async <T,>(k: string, fai: () => Promise<T>): Promise<T> => { if (entrati.current.has(k)) return entrati.current.get(k) as T; const r = await fai(); entrati.current.set(k, r); return r; };
}

/* ---------------------------------------------------------------- domande che tornano uguali in più percorsi */
export const ieriIso = () => { const t = new Date(`${oggiIso()}T12:00:00`); t.setDate(t.getDate() - 1); return t.toISOString().slice(0, 10); };
export const diviso = (t: string) => t.split('\n').map((x) => x.trim()).filter(Boolean);

/** Un giorno già passato: oggi, ieri, un altro, o solo il mese. */
export type Giorno = { data: string; mese: boolean };
export function ScegliGiorno({ val, metti, conMese }: { val: Giorno; metti: (g: Giorno) => void; conMese?: boolean }) {
  const oggi = oggiIso(), ieri = ieriIso();
  const [k, setK] = useState(val.mese ? 'mese' : val.data === oggi ? 'oggi' : val.data === ieri ? 'ieri' : val.data ? 'altro' : '');
  return <><Lista nome="Quando" chiude val={k} scegli={(x) => { setK(x); metti(x === 'oggi' ? { data: oggi, mese: false } : x === 'ieri' ? { data: ieri, mese: false } : x === 'mese' ? { data: val.mese ? val.data : '', mese: true } : { data: val.mese ? '' : val.data, mese: false }); }}
    opz={[{ k: 'oggi', t: 'Oggi', ico: '📍' }, { k: 'ieri', t: 'Ieri', ico: '⏪' }, { k: 'altro', t: 'Un altro giorno', s: 'dal calendario', ico: '📅' }, ...(conMese ? [{ k: 'mese', t: 'So solo il mese', ico: '🗓️' }] : [])]} />
    {k === 'altro' && <label className="gd-campo"><span>Che giorno</span><input type="date" max={oggi} value={val.data} onChange={(e) => metti({ data: e.target.value, mese: false })} /></label>}
    {k === 'mese' && <ScegliMese val={val.data.slice(0, 7)} oggi={oggi} metti={(m) => metti({ data: m ? `${m}-01` : '', mese: true })} />}</>;
}

/** Un medico della rubrica, prima quelli di riferimento, poi i più visti; o uno nuovo, che entra in rubrica salvando. */
export function ScegliMedico({ d, val, metti, eti = 'Dalla rubrica' }: { d: Dati; val: string; metti: (id: string) => void; eti?: string }) {
  const [altri, setAltri] = useState(Boolean(nomeNuovo(val)));
  const tutti = [...d.medici].sort((a, b) => Number(b.id === val) - Number(a.id === val) || Number(b.di_base || b.preferito) - Number(a.di_base || a.preferito) || b.eventi + b.impegni - a.eventi - a.impegni);
  const opz = (l: typeof tutti): Opz[] => l.map((m) => ({ k: m.id, t: m.nome, s: [m.specialita, m.struttura].filter(Boolean).join(' · ') || undefined, ico: m.di_base || m.preferito ? '⭐' : '👨‍⚕️' }));
  return <>
    {tutti.length > 0 && <Cerca ph="Cerca un medico" eti={eti} mostra={tutti.length > 5}>{(q) => <Lista nome="Medico" val={val} scegli={(k) => { setAltri(false); metti(val === k ? '' : k); }}
      opz={opz(tutti.filter((m) => !q || `${m.nome} ${m.specialita} ${m.struttura}`.toLowerCase().includes(q)).slice(0, q ? 10 : 5))} />}</Cerca>}
    {!altri ? <Lista nome="Un altro" val="" scegli={() => { setAltri(true); metti(NUOVO); }} opz={[{ k: 'n', t: 'Un medico che non c’è ancora', s: 'entra anche in rubrica', ico: '＋' }]} />
      : <Testo eti="Come si chiama" val={nomeNuovo(val)} metti={(x) => metti(NUOVO + x)} ph="per esempio: Dott.ssa Anna Ferri" />}</>;
}
/** Il medico scelto come si legge: dalla rubrica, o il nome nuovo. */
export const nomeMedicoDi = (d: Dati, k: string) => nomeNuovo(k).trim() || d.medici.find((m) => m.id === k)?.nome || '';

/** I posti già scritti, o uno nuovo. */
export function ScegliPosto({ d, val, metti, prima = [], eti = 'Dove' }: { d: Dati; val: string; metti: (x: string) => void; prima?: string[]; eti?: string }) {
  const conta = new Map<string, number>();
  for (const x of [...d.eventi.map((e) => e.dove), ...d.agenda.map((a) => a.dove), ...d.medici.map((m) => m.struttura)]) if (x.trim()) conta.set(x.trim(), (conta.get(x.trim()) ?? 0) + 1);
  const luoghi = [...new Set([...prima.filter(Boolean), ...[...conta].sort((a, b) => b[1] - a[1]).map(([x]) => x)])].slice(0, 5);
  return <>{luoghi.length > 0 && <Lista nome={eti} eti={eti} val={val} scegli={(k) => metti(val === k ? '' : k)} opz={luoghi.map((t) => ({ k: t, t, ico: '📍' }))} />}
    <Testo eti={luoghi.length ? 'Un altro posto' : eti} val={luoghi.includes(val) ? '' : val} metti={metti} ph="per esempio: Ospedale San Carlo, ambulatorio 3" /></>;
}

/** Le parti del corpo: una o più, quelle proposte prima. */
export function ScegliAree({ d, val, metti, una, prima = [] }: { d: Dati; val: string[]; metti: (a: string[]) => void; una?: boolean; prima?: string[] }) {
  const m = mappaAree(d.aree);
  const ordine = [...new Set([...val, ...prima, ...d.aree.map((a) => a.id)])];
  const [tutte, setTutte] = useState(!val.length && !prima.length);
  /* 18/12 (appunto di Francesco): quelle in vista restano ferme; toccandone una le altre non spariscono più */
  const [ferme] = useState(() => ordine.slice(0, Math.max(3, val.length + 1)));
  const viste = tutte ? d.aree.map((a) => a.id) : [...ferme, ...val.filter((x) => !ferme.includes(x))];
  return <Lista nome="Parti del corpo" multi={!una} val={una ? val[0] ?? '' : val} scegli={(k) => (k === 'tutte' ? setTutte(true) : metti(una ? [k] : val.includes(k) ? val.filter((x) => x !== k) : [...val, k]))}
    opz={[...viste.filter((a) => d.aree.some((x) => x.id === a)).map((a) => ({ k: a, t: m.nome(a), ico: m.icona(a) })), ...(tutte ? [] : [{ k: 'tutte', t: 'Un’altra parte del corpo', ico: '🔎' }])]} />;
}
export const nomiAree = (d: Dati, a: string[]) => { const m = mappaAree(d.aree); return a.map((x) => m.nome(x).split(',')[0]).join(', '); };
