import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './stile.css';

const radice = document.getElementById('root');
if (!radice) throw new Error('Elemento #root mancante');
createRoot(radice).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
