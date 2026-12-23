/*
 * Pezzi comuni delle viste da telefono (Agenda, Storia, Documenti, Valori):
 * capire se lo schermo è stretto, il foglio che sale dal basso, il filtro per area.
 * Regola delle viste da telefono: una riga per cosa, un filtro solo, i dettagli
 * si aprono toccando la riga invece di stare tutti in vista.
 */
import { useCallback, useRef, useEffect, useState, type ReactNode } from 'react';
import type { Aree } from './comuni';

const STRETTO = '(max-width: 640px)';

/** true sui telefoni (schermo fino a 640 px); segue la rotazione e il ridimensionamento. */
export function useTelefono(): boolean {
  const [si, setSi] = useState(() => typeof window !== 'undefined' && window.matchMedia(STRETTO).matches);
  useEffect(() => {
    const m = window.matchMedia(STRETTO);
    const cambia = () => setSi(m.matches);
    m.addEventListener('change', cambia);
    return () => m.removeEventListener('change', cambia);
  }, []);
  return si;
}

/** Un foglio che sale dal basso, sopra la pagina; si chiude toccando fuori o con Esc. */
export function FoglioBasso({ titolo, chiudi, children }: { titolo: string; chiudi: () => void; children: ReactNode }) {
  /* se dentro è stato scritto o scelto qualcosa, chiudere (✕, Esc, fuori, indietro) prima chiede */
  const [sporco, setSporco] = useState(false);
  const [chiedi, setChiedi] = useState(false);
  /* fuori si chiude solo con un tocco cominciato fuori: il menu della pressione lunga si apre sotto il
     dito ancora giù, e il clic che arriva alzandolo lo richiudeva subito */
  const daFuori = useRef(false);
  const prova = useCallback(() => { if (sporco) setChiedi(true); else chiudi(); }, [sporco, chiudi]);
  useEffect(() => {
    const tasto = (e: KeyboardEvent) => { if (e.key === 'Escape') prova(); };
    window.addEventListener('keydown', tasto);
    window.addEventListener('foglio-indietro', prova);
    return () => { window.removeEventListener('keydown', tasto); window.removeEventListener('foglio-indietro', prova); };
  }, [prova]);
  /* trascinato in giù (dalla maniglia, dal titolo, o dal contenuto quando è già in cima) si chiude;
     i tocchi non arrivano al pannello sotto, che altrimenti scorrerebbe o si chiuderebbe lui */
  const { ref: foglio, tocco } = useTrascinaGiu(prova, '.tf-maniglia, .tf-foglio-testa');
  return (
    <div className="tf-ov" onPointerDown={(e) => { daFuori.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (e.target === e.currentTarget && daFuori.current) prova(); daFuori.current = false; }} role="dialog" aria-modal="true" aria-label={titolo} {...tocco}>
      <div className="tf-foglio" ref={foglio} data-sporco={sporco ? '1' : undefined}
        onInput={(e) => { const t = e.target as HTMLElement; if (t.matches('input:not([type=file]):not([type=search]), textarea, select')) setSporco(true); }}
        onClick={(e) => { if ((e.target as HTMLElement).closest('[role=radio], [role=checkbox]')) setSporco(true); }}>
        <div className="tf-maniglia" aria-hidden="true" />
        <div className="tf-foglio-testa"><h2>{titolo}</h2><button type="button" className="icon" onClick={prova} aria-label="chiudi">✕</button></div>
        {chiedi && <div className="tf-chiedi" role="alert"><b>Non è ancora salvato.</b>
          <span><button type="button" className="tf-link" onClick={() => setChiedi(false)}>Continua a scrivere</button>
            <button type="button" className="tf-link rosso" onClick={chiudi}>Esci senza salvare</button></span></div>}
        {children}
      </div>
    </div>
  );
}

/** «Area: tutte ▾»: un tasto solo; le aree (solo quelle con qualcosa, con quante cose) in un foglio dal basso. */
export function FiltroArea({ aree, conta, valore, scegli, compatto }: { aree: Aree; conta: Map<string, number>; valore: string; scegli: (id: string) => void; compatto?: boolean }) {
  const [aperto, setAperto] = useState(false);
  const usate = aree.tutte.filter((a) => (conta.get(a.id) ?? 0) > 0);
  const totale = [...conta.values()].reduce((n, x) => n + x, 0);
  const nome = valore === 'tutte' ? 'tutte' : `${aree.icona(valore)} ${aree.nome(valore)}`;
  return (
    <>
      {compatto
        /* un bottone quadrato accanto alla vista: l'imbuto, o l'icona dell'area scelta (con un punto) */
        ? <button type="button" className={`filtro-q${valore !== 'tutte' ? ' attivo' : ''}`} onClick={() => setAperto(true)} aria-haspopup="dialog"
            aria-label={`Filtra per area: ${valore === 'tutte' ? 'tutte' : aree.nome(valore)}`} title={`Area: ${valore === 'tutte' ? 'tutte' : aree.nome(valore)}`}>
            {valore === 'tutte'
              ? <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 4.5h14l-5.3 6.4v4.6l-3.4 1.8v-6.4L3 4.5Z" /></svg>
              : <span aria-hidden="true">{aree.icona(valore)}</span>}
          </button>
        : <button type="button" className="tf-sel" onClick={() => setAperto(true)} aria-haspopup="dialog">Area: <b>{nome}</b></button>}
      {aperto && (
        <FoglioBasso titolo="Mostra l'area" chiudi={() => setAperto(false)}>
          <div role="radiogroup" aria-label="Area">
            {[{ id: 'tutte', nome: 'Tutte', n: totale }, ...usate.map((a) => ({ id: a.id, nome: `${aree.icona(a.id)} ${a.nome}`, n: conta.get(a.id) ?? 0 }))].map((a) => (
              <button type="button" key={a.id} role="radio" aria-checked={valore === a.id} className="tf-radio" onClick={() => { scegli(a.id); setAperto(false); }}>
                <i aria-hidden="true" /><span>{a.nome}</span><small>{a.n}</small>
              </button>
            ))}
          </div>
        </FoglioBasso>
      )}
    </>
  );
}

/** Una tendina nativa vestita come «Tipo: tutti ▾» (sul telefono si apre la scelta del sistema). */
export function Tendina({ eti, valore, testo, opzioni, scegli }: { eti: string; valore: string; testo: string; opzioni: [string, string][]; scegli: (v: string) => void }) {
  return (
    <label className="tf-sel tf-tendina">{eti}: <b>{testo}</b>
      <select value={valore} onChange={(e) => scegli(e.target.value)} aria-label={eti}>
        {opzioni.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  );
}

/** La data come blocco: «18» sopra «dic». */
export function Data({ iso, rosso }: { iso: string; rosso?: boolean }) {
  const d = new Date(`${iso}T12:00:00`);
  return (
    <span className="tf-data" style={rosso ? { color: 'var(--male)' } : undefined}>
      <b>{d.getDate()}</b><small>{d.toLocaleDateString('it-IT', { month: 'short' }).replace('.', '')}</small>
    </span>
  );
}

/**
 * Come guardare una scheda: un interruttore a segmenti con icona e nome («🚇 Linee · 🗂 Schede ·
 * 🗺 Mappa»), largo quanto la pagina. Se serve, sopra c'è cosa si guarda (es. il filtro per area).
 */
export function BarraVista<T extends string>({ sinistra, accanto, valore, opzioni, scegli, eti, piccolo }: {
  sinistra?: ReactNode; accanto?: ReactNode; valore: T; opzioni: [T, string, string][]; scegli: (v: T) => void; eti: string; piccolo?: boolean;
}) {
  return (
    <div className={`barra-vista${piccolo ? ' piccola' : ''}`}>
      {sinistra && <div className="bv-sopra">{sinistra}</div>}
      <div className="bv-riga">
        <div className="segmenti" role="tablist" aria-label={eti}>
          {opzioni.map(([v, ico, t]) => (
            <button key={v} type="button" role="tab" aria-selected={valore === v} onClick={() => scegli(v)}><span aria-hidden="true">{ico}</span>{t}</button>
          ))}
        </div>
        {accanto}
      </div>
    </div>
  );
}

/**
 * Un foglio trascinato in giù si chiude: dalla maniglia o dal titolo sempre, dal contenuto solo se è già
 * in cima. I tocchi si fermano qui, così il pannello sotto non scorre e non si chiude lui.
 */
export function useTrascinaGiu(chiudi: () => void, presa: string) {
  const ref = useRef<HTMLDivElement>(null);
  const g = useRef<{ y0: number; t0: number; dy: number; testa: boolean; va: boolean | null } | null>(null);
  const tocco = {
    onTouchStart: (e: React.TouchEvent) => {
      e.stopPropagation();
      g.current = { y0: e.touches[0]!.clientY, t0: Date.now(), dy: 0, testa: Boolean((e.target as HTMLElement).closest(presa)), va: null };
    },
    onTouchMove: (e: React.TouchEvent) => {
      e.stopPropagation();
      const s = g.current, f = ref.current; if (!s || !f) return;
      s.dy = e.touches[0]!.clientY - s.y0;
      if (s.va === null) {
        if (Math.abs(s.dy) < 8) return;
        s.va = s.dy > 0 && (s.testa || f.scrollTop <= 0);
      }
      if (!s.va) return;
      f.style.transition = 'none';
      f.style.transform = `translateY(${Math.max(0, s.dy)}px)`;
    },
    onTouchEnd: (e: React.TouchEvent) => {
      e.stopPropagation();
      const s = g.current, f = ref.current; g.current = null; if (!s?.va || !f) return;
      f.style.transition = 'transform .18s ease-out';
      if (s.dy > 110 || (Date.now() - s.t0 < 400 && s.dy > 60)) {
        f.style.transform = 'translateY(100%)';
        setTimeout(chiudi, 150); setTimeout(() => { if (f.isConnected) f.style.transform = ''; }, 400);
      } else f.style.transform = '';
    },
  };
  return { ref, tocco };
}
