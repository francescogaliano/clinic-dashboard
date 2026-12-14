/*
 * Note di sviluppo (solo fuori da produzione, 0033): «✎ nota» sempre a portata, scrivi cosa non va
 * dal punto in cui sei. Niente tipo da scegliere; dove sei, le misure dello schermo e un'immagine di
 * quello che vedi li salva l'app. Sotto, le note già scritte su questo stesso punto.
 */
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { chiama, post } from '../api';
import { demoDisponibile } from './demo';

const Nota = z.object({ id: z.string(), dove: z.string(), testo: z.string(), stato: z.enum(['aperta', 'in_lavoro', 'fatta']), commit_fatta: z.string(), creata: z.string(), immagine: z.boolean() }).passthrough();
const Note = z.array(Nota);
type Nota = z.infer<typeof Nota>;

const visibile = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
const testoDi = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);

/** Il punto dell'app in primo piano: l'ultimo foglio o pannello aperto, altrimenti la vista. */
export function doveSono(): { dove: string; titolo: string; el: HTMLElement } {
  const aperti = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].filter((e) => !e.closest('.ns') && visibile(e));
  const su = aperti[aperti.length - 1];
  if (su) {
    const marca = su.closest<HTMLElement>('[data-dove]')?.dataset.dove;
    const tit = su.getAttribute('aria-label') || testoDi(su.querySelector('h1, h2, h3, .pn-t'));
    return { dove: (marca || `foglio:${tit}`).slice(0, 200), titolo: tit, el: su };
  }
  const tab = document.querySelector('.barra-sotto [aria-current="page"], .sezioni-alto [aria-selected="true"]');
  const vista = testoDi(tab).replace(/^\W+/u, '') || 'pagina';
  return { dove: `vista:${vista.toLowerCase()}`, titolo: vista, el: document.querySelector('main') ?? document.body };
}

async function immagineDi(el: HTMLElement): Promise<string | null> {
  try {
    const { toJpeg } = await import('html-to-image');
    const alto = el.scrollHeight;
    return await toJpeg(el, { quality: 0.6, pixelRatio: Math.min(1, 3000 / Math.max(alto, 1)), backgroundColor: getComputedStyle(document.body).backgroundColor, filter: (n) => !(n instanceof Element && n.classList.contains('ns')) });
  } catch { return null; }
}

const quando = (iso: string) => new Date(iso).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const STATO = { aperta: 'aperta', in_lavoro: 'in lavoro', fatta: 'fatta' } as const;

export function NoteSviluppo() {
  const [tutte, setTutte] = useState<Nota[]>([]);
  const [qui, setQui] = useState(() => (typeof document === 'undefined' ? '' : doveSono().dove));
  const [foglio, setFoglio] = useState<{ dove: string; titolo: string; immagine: string | null } | null>(null);
  const [testo, setTesto] = useState('');
  const [invio, setInvio] = useState(false);
  const [errore, setErrore] = useState('');
  const carica = () => chiama(Note, '/api/sviluppo/note').then(setTutte).catch(() => undefined);
  useEffect(() => { void carica(); const t = setInterval(() => setQui(doveSono().dove), 800); return () => clearInterval(t); }, []);

  const aperte = tutte.filter((n) => n.dove === qui && n.stato !== 'fatta').length;
  const apri = async () => {
    const d = doveSono();
    setErrore(''); setTesto('');
    setFoglio({ dove: d.dove, titolo: d.titolo, immagine: null });
    const im = await immagineDi(d.el);
    setFoglio((f) => (f && f.dove === d.dove ? { ...f, immagine: im } : f));
  };
  const salva = async () => {
    if (!foglio || !testo.trim()) return;
    setInvio(true); setErrore('');
    try {
      await chiama(Nota, '/api/sviluppo/note', post({
        dove: foglio.dove, testo, immagine: foglio.immagine,
        contesto: { titolo: foglio.titolo.slice(0, 120), indirizzo: (location.pathname + location.hash).slice(0, 200), largo: innerWidth, alto: innerHeight,
          tema: matchMedia('(prefers-color-scheme: dark)').matches ? 'scuro' : 'chiaro', tocco: matchMedia('(pointer: coarse)').matches },
      }));
      setTesto(''); await carica();
    } catch (x) { setErrore(x instanceof Error ? x.message : 'Non salvata'); } finally { setInvio(false); }
  };
  const diQui = foglio ? tutte.filter((n) => n.dove === foglio.dove) : [];
  const gruppi: [string, Nota[]][] = [['Aperte', diQui.filter((n) => n.stato !== 'fatta')], ['Fatte', diQui.filter((n) => n.stato === 'fatta')]];

  return (
    <div className="ns">
      <button type="button" className="ns-tasto" onClick={() => void apri()} aria-label={`Nota di sviluppo${aperte ? `, ${aperte} aperte qui` : ''}`}>✎{aperte ? <b>{aperte}</b> : null}</button>
      {foglio && (
        <div className="ns-ov" onClick={(e) => { if (e.target === e.currentTarget) setFoglio(null); }}>
          <div className="ns-f" role="dialog" aria-label="Nota di sviluppo">
            <div className="ns-testa"><b>Nota di sviluppo</b><small>{foglio.titolo || foglio.dove}</small>
              <button type="button" className="icon" onClick={() => setFoglio(null)} aria-label="chiudi">✕</button></div>
            <textarea autoFocus value={testo} onChange={(e) => setTesto(e.target.value)} placeholder="Cosa non va, cosa cambieresti, o chiedimi un parere…" rows={5} maxLength={4000} />
            <p className="ns-auto">Salvo anche, da solo: 📍 {foglio.dove} · 📱 {innerWidth}×{innerHeight} · {foglio.immagine ? '🖼 l’immagine di quello che vedi' : '🖼 preparo l’immagine…'}</p>
            {errore && <p className="ns-err" role="alert">{errore}</p>}
            <button type="button" className="primary ns-salva" disabled={invio || !testo.trim()} onClick={() => void salva()}>{invio ? 'Salvo…' : 'Salva la nota'}</button>
            {gruppi.map(([t, xs]) => xs.length > 0 && (
              <div key={t}><p className="ns-sez">{t} qui · {xs.length}</p>
                {xs.map((n) => <div key={n.id} className={`ns-n ns-${n.stato}`}><span><b>{n.testo}</b><small>{quando(n.creata)}{n.immagine ? ' · con immagine' : ''}{n.commit_fatta ? ` · in ${n.commit_fatta}` : ''}</small></span><em>{STATO[n.stato]}</em></div>)}
              </div>))}
          </div>
        </div>
      )}
    </div>
  );
}

export const noteDisponibili = demoDisponibile;
