/* Tema chiaro o scuro (15/12/2026). Di predefinito scuro (23/12/2026, scelta di Francesco): il chiaro si sceglie in «Account».
   La scelta resta su questo dispositivo (non sul server): è una preferenza di vista, non un dato. */
export type Tema = 'chiaro' | 'scuro';
const CHIAVE = 'quadro-tema';

export function temaScelto(): Tema {
  try { return localStorage.getItem(CHIAVE) === 'chiaro' ? 'chiaro' : 'scuro'; } catch { return 'scuro'; }
}

export function applicaTema(t: Tema = temaScelto()) {
  const r = document.documentElement;
  r.dataset.theme = t === 'scuro' ? 'dark' : 'light';
  r.style.colorScheme = t === 'scuro' ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'scuro' ? '#141817' : '#F2F0EB');
}

export function scegliTema(t: Tema) {
  try { localStorage.setItem(CHIAVE, t); } catch { /* resta per questa visita */ }
  applicaTema(t);
}
