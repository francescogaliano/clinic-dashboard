import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './stile.css';
import './quadro.css';
import './aggiunte.css';
import { applicaTema } from './tema';
import { ascoltaErrori } from './errori';
import { Rotto } from './Rotto';

applicaTema();
ascoltaErrori();

const radice = document.getElementById('root');
if (!radice) throw new Error('Elemento #root mancante');
createRoot(radice).render(
  <StrictMode>
    <Rotto><App /></Rotto>
  </StrictMode>,
);
