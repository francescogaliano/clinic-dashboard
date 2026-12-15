import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/instrument-sans/400.css';
import '@fontsource/instrument-sans/500.css';
import '@fontsource/instrument-sans/600.css';
import '@fontsource/newsreader/400.css';
import '@fontsource/newsreader/500.css';
import { App } from './App';
import './stile.css';
import './quadro.css';
import './aggiunte.css';
import { applicaTema } from './tema';

applicaTema();

const radice = document.getElementById('root');
if (!radice) throw new Error('Elemento #root mancante');
createRoot(radice).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
