/*
 * L'involucro di accesso e registrazione: a sinistra (schermo largo) il
 * marchio e il perche' fidarsi, a destra il passo da fare. Sul telefono una
 * barra in alto con il marchio e l'aiuto. Stessa identita' del sito www.
 */
import type { ReactNode } from 'react';
import '@fontsource/fraunces/600.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import './accesso.css';

export const SITO = 'https://www.quadroclinico.it';
export const AIUTO = 'mailto:supporto@quadroclinico.it';

export function Logo() {
  return <a className="acc-logo" href={SITO}><i aria-hidden="true">Q</i><b>Quadro Clinico</b></a>;
}

/** Indicatore dei passi: quelli prima di `ora` sono fatti. */
export function Passi({ nomi, ora }: { nomi: string[]; ora: number }) {
  return (
    <ol className="acc-passi" aria-label={`Passo ${ora + 1} di ${nomi.length}`}>
      {nomi.map((n, i) => <li key={n} className={i < ora ? 'fatto' : i === ora ? 'ora' : ''} aria-current={i === ora ? 'step' : undefined}>{n}</li>)}
    </ol>
  );
}

export function Guscio({ children }: { children: ReactNode }) {
  return (
    <div className="acc">
      <aside className="acc-marchio" aria-label="Quadro Clinico">
        <Logo />
        <h1 className="tit">La salute di chi ami,<br />in un posto solo.</h1>
        <p className="lead">Referti, esami, medicine e appuntamenti di tuo padre, di tua madre o di chi segui. In ordine, e condivisi con chi ti da' una mano.</p>
        <div className="rassic">
          <div><i aria-hidden="true">🇪🇺</i><span><b>I dati restano in Europa</b><small>Server nell'Unione europea, nessuna pubblicita', niente venduto a nessuno.</small></span></div>
          <div><i aria-hidden="true">🔑</i><span><b>Niente password da ricordare</b><small>Entri con un codice che arriva alla tua email.</small></span></div>
          <div><i aria-hidden="true">👥</i><span><b>Vede solo chi inviti tu</b><small>E ogni lettura resta registrata.</small></span></div>
        </div>
        {/* un esempio con dati inventati, per far capire cosa c'e' dentro */}
        <div className="acc-anteprima" aria-hidden="true">
          <div className="k">Oggi · per esempio</div>
          <div className="r"><span>08:00 Ramipril 5 mg</span><span style={{ color: '#7FD1AE' }}>presa</span></div>
          <div className="r"><span>Mar 16 · Visita cardiologica</span><span style={{ color: '#8E9894' }}>porta l'ECG</span></div>
          <div className="r"><span>Piano terapeutico</span><span style={{ color: '#F4B08F' }}>scade tra 12 giorni</span></div>
        </div>
      </aside>
      <main className="acc-lato">
        <div className="acc-sopra"><Logo /><a href={AIUTO}>Aiuto</a></div>
        <div className="acc-passo"><div className="acc-carta">{children}</div></div>
      </main>
    </div>
  );
}

export function Piede() {
  return (
    <p className="acc-piede">
      <a href={`${SITO}/privacy`}>Privacy e sicurezza</a>
      <a href={AIUTO}>Aiuto: supporto@quadroclinico.it</a>
    </p>
  );
}
