/* Se una schermata si rompe: niente pagina bianca, un messaggio e «Ricarica»; l'errore va al server, ripulito. */
import { Component, type ReactNode } from 'react';
import { segnalaErrore } from './errori';

export class Rotto extends Component<{ children: ReactNode }, { rotto: boolean }> {
  override state = { rotto: false };
  static getDerivedStateFromError() { return { rotto: true }; }
  override componentDidCatch(e: unknown) { segnalaErrore(e); }
  override render() {
    if (!this.state.rotto) return this.props.children;
    return (
      <div role="alert" style={{ maxWidth: 420, margin: '15vh auto', padding: 24, textAlign: 'center', fontFamily: 'var(--sans)' }}>
        <p style={{ fontSize: 40, margin: 0 }} aria-hidden="true">🧩</p>
        <h1 style={{ fontFamily: 'var(--serif)', fontWeight: 600, fontSize: 24 }}>Qualcosa si è rotto in questa schermata</h1>
        <p style={{ color: 'var(--ink-3)', lineHeight: 1.5 }}>I tuoi dati sono al sicuro: niente è stato perso. Ce ne siamo accorti e lo sistemiamo.</p>
        <button type="button" onClick={() => location.reload()} style={{ minHeight: 48, padding: '0 28px', borderRadius: 12, border: 0, background: 'var(--ink)', color: 'var(--paper, #fff)', font: 'inherit', fontWeight: 600 }}>Ricarica</button>
      </div>);
  }
}
