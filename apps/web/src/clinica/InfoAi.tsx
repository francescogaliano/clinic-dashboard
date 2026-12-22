/*
 * Doc 26 (18/12/2026, canvas RL8–RL9): la lettura con AI spiegata in breve, con un'animazione, e «Come trattiamo i dati».
 * Ogni frase deve essere vera quanto i testi legali (CLAUDE.md): Bedrock nelle Region UE con conservazione zero controllata
 * prima di ogni chiamata, nessun addestramento, dati della persona tolti, consenso della persona, registro senza contenuto,
 * niente si salva senza conferma, nessuna interpretazione clinica.
 */
import { useState } from 'react';

/** Lo stesso avviso ovunque si parli della lettura con AI (＋, guida), finché non è attiva per tutti. */
export const AI_NON_ATTIVA = 'non è ancora attiva · arriva più avanti';
export function AvvisoAi() {
  return <div className="ai-presto" role="status"><span aria-hidden="true">⏳</span><p><b>Non è ancora attiva</b><small>Arriverà più avanti, con Quadro Pro. Intanto puoi scrivere tutto a mano e caricare i tuoi documenti.</small></p></div>;
}

/** Il foglio passato allo scanner, da cui escono i passi del percorso (si ferma con «riduci movimento»). */
export function ScenaAi() {
  return (
    <div className="ai-scena" aria-hidden="true">
      <div className="ai-foglio">{[0, 1, 2, 3, 4, 5, 6].map((i) => <i key={i} style={{ top: 14 + i * 14, right: 14 + ((i * 7) % 30) }} />)}<b className="ai-scan" /></div>
      <span className="ai-freccia">→</span>
      <div className="ai-passi">
        <span className="ai-p ai-p1" style={{ ['--c' as string]: 'var(--visita)' }}><em>🩺</em>Visita neurologica</span>
        <span className="ai-p ai-p2" style={{ ['--c' as string]: 'var(--esame)' }}><em>🩸</em>Esami · TSH, B12</span>
        <span className="ai-p ai-p3" style={{ ['--c' as string]: 'var(--terapia)' }}><em>💊</em>ASA 100 mg</span>
      </div>
    </div>);
}

/** Come vengono trattati i dati: si apre con un tocco. */
export function DatiAi() {
  const [aperto, setAperto] = useState(false);
  return (
    <div className="ai-dati">
      <button type="button" className="ai-dati-btn" aria-expanded={aperto} onClick={() => setAperto(!aperto)}><span aria-hidden="true">🔒</span><b>Come trattiamo i dati</b><i aria-hidden="true">{aperto ? '▾' : '›'}</i></button>
      {aperto && <ul>
        <li><b>I dati della persona si tolgono prima dell’invio.</b> Dal testo del referto si tolgono nome, cognome, codice fiscale e data di nascita; nelle foto si coprono le righe con il nome e il codice fiscale.</li>
        <li><b>Server in Europa, nessuna conservazione.</b> La lettura la fa Claude di Anthropic su Amazon Bedrock, nelle Region dell’Unione Europea, con la conservazione dei dati a zero: prima di ogni lettura l’app controlla che sia così, altrimenti non manda niente.</li>
        <li><b>Nessun addestramento.</b> I documenti non servono ad addestrare modelli.</li>
        <li><b>Serve il permesso della persona.</b> Si dà una volta e si toglie quando si vuole: da quel momento nessuna lettura parte.</li>
        <li><b>Ogni lettura è registrata, senza contenuto:</b> chi, quando, quanti dati, se è andata bene.</li>
        <li><b>Niente si salva da solo.</b> L’AI trascrive soltanto: non giudica i valori e non fa diagnosi. Tu controlli ogni passo prima di salvare.</li>
        <li><a href="https://www.quadroclinico.it/privacy" target="_blank" rel="noreferrer">Informativa privacy, «La trascrizione con l’intelligenza artificiale» ›</a></li>
      </ul>}
    </div>);
}
