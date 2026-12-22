/*
 * Il ＋, uguale da ogni schermata (16/12/2026): prima che genere di cosa è (è già successo, c'è da fare, una medicina, la sua
 * scheda), poi quale. Le voci e i percorsi sono gli stessi delle Linee (cose.ts). Da un giorno del calendario, la data va già scritta.
 */
import { useEffect, useState } from 'react';
import { AI_NON_ATTIVA, AvvisoAi, DatiAi, ScenaAi } from './InfoAi';
import { oggiIso } from './comuni';
import { percorsoPer, vociCose } from './cose';
import { GRUPPO_PRIMA, ordinaPerSegue } from './fenotipi';
import { GuideInFoglio } from './Guide';
import type { Props } from './Modulo';
import { Lista, Testata, type Opz } from './PezziVisita';
import { usePasso } from './ritorno';

const SCHEDA: Opz[] = [
  { k: 'documento', t: 'Un documento', s: 'referto, impegnativa, esenzione, tessera', ico: '📄', gruppo: 'Dalle carte' }, { k: 'valore', t: 'Un valore', s: 'pressione, peso, una misura sola', ico: '📊', gruppo: 'Dalle carte' },
  { k: 'condizioni', t: 'Una diagnosi già nota', s: 'quelle nuove si scrivono con la visita', ico: '🏷️', gruppo: 'Salute' }, { k: 'presidi', t: 'Un apparecchio o ausilio', s: 'occhiali, apparecchio acustico', ico: '🦻', gruppo: 'Salute' },
  { k: 'medici', t: 'Un medico', s: 'nella rubrica', ico: '👨‍⚕️', gruppo: 'Persone' }, { k: 'profilo', t: 'Profilo e sintesi', s: 'allergie, gruppo sanguigno, medico di base', ico: '👤', gruppo: 'Persone' },
  { k: 'aree', t: 'Le parti del corpo', s: 'nomi e colori', ico: '🗂️', gruppo: 'Persone' },
];
type Tempo = '' | 'fatto' | 'dafare' | 'scheda' | 'ai';

export function Aggiungi({ richiesta, chiudi, cambia, passaA, d }: Props) {
  const [tempo, setTempo] = useState<Tempo>(richiesta.tempo ?? '');
  const [guide, setGuide] = useState(false);
  /* doc 26: la lettura con AI per ora solo per l'amministratore; gli altri vedono cosa fa e che arriva con Pro */
  const [amm, setAmm] = useState(false);
  useEffect(() => { void fetch('/api/ammessi/io').then((r) => (r.ok ? r.json() : null)).then((x: { amministratore?: boolean } | null) => setAmm(Boolean(x?.amministratore))).catch(() => undefined); }, []);
  const conAi = () => {
    if (!amm) { setTempo('ai'); return; }
    /* chiudere il pannello torna indietro nella cronologia (history.back, asincrono): l'indirizzo nuovo va messo dopo,
       altrimenti il ritorno lo cancella e «non succede nulla» (19/12) */
    const vai = () => { location.hash = '#/prova-lettura'; };
    if ((history.state as { modulo?: boolean } | null)?.modulo) { addEventListener('popstate', () => setTimeout(vai, 0), { once: true }); chiudi(); }
    else { chiudi(); vai(); }
  };
  const giorno = richiesta.giorno, oggi = oggiIso();
  const quando = giorno ? new Date(`${giorno}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  usePasso(() => { if (!tempo) return false; setTempo(''); return true; });
  const apri = (cosa: string, conData: boolean) => { const r = { cosa, id: null, ...(conData && giorno ? { giorno } : {}) };
    if (passaA) passaA(r, { ...richiesta, ...(tempo && tempo !== 'ai' ? { tempo } : {}) }); else cambia(r); };
  const primo: Opz[] = [
    { k: 'fatto', t: 'È già successo', s: giorno && giorno > oggi ? 'oggi o prima: questa data non vale' : 'visita, esame, ricovero, un sintomo…', ico: '✅' },
    { k: 'dafare', t: 'C’è da fare', s: giorno && giorno < oggi ? 'da oggi in poi: questa data non vale' : 'prenotato o da prenotare, un promemoria…', ico: '📅' },
    { k: 'farmaci', t: 'Una medicina o una medicazione', s: giorno ? `che comincia ${quando}` : 'compresse, gocce, pomate, cerotti, garze: come, da quando', ico: '💊' },
    { k: 'scheda', t: 'Qualcosa per la sua scheda', s: 'un documento, un valore, un medico, una diagnosi…', ico: '🗂️' }];
  return (
    <div className="pv">
      <Testata ico={tempo === 'ai' ? '✨' : tempo === 'fatto' ? '✅' : tempo === 'dafare' ? '📅' : tempo === 'scheda' ? '🗂️' : '＋'} tit={tempo === 'ai' ? 'Con l’AI' : tempo === 'fatto' ? 'Cosa è successo?' : tempo === 'dafare' ? 'Cosa c’è da fare?' : tempo === 'scheda' ? 'Cosa aggiungi alla scheda?' : 'Cosa vuoi aggiungere?'}
        sub={tempo === 'ai' ? 'leggere un documento' : quando || undefined} indietro={Boolean(tempo)} chiudi={chiudi} cima={tempo} aiuto={() => setGuide(true)} />
      {guide && <GuideInFoglio chiudi={() => setGuide(false)} primo={tempo === 'ai' ? 'ai' : tempo === 'dafare' ? 'esame' : tempo === 'fatto' ? 'visita' : undefined} />}
      <div className="mbody pv-corpo">
        {tempo === 'ai' ? <div className="ai-pro">
            <AvvisoAi />
            <ScenaAi />
            <ul className="ai-tre"><li><span aria-hidden="true">📸</span>Farai una foto o sceglierai il PDF del referto.</li><li><span aria-hidden="true">✨</span>L’AI lo leggerà e preparerà il percorso: visita, esami, medicine, cose da fare.</li><li><span aria-hidden="true">✅</span>Tu controllerai passo per passo e salverai. Niente entrerà senza di te.</li></ul>
            <DatiAi />
            <button type="button" className="pv-avanti" onClick={() => setTempo('')}>Ho capito</button>
            <div className="pv-sotto"><button type="button" onClick={() => setTempo('fatto')}>intanto scrivilo a mano: «È già successo»</button></div></div>
        : !tempo ? <><Lista nome="Il modo più veloce" val="" scegli={conAi} gruppi={{ 'Il modo più veloce': { col: 'var(--imaging)', ico: '✨' } }}
            opz={[{ k: 'ai', t: 'Da un documento, con l’AI', s: amm ? 'foto o PDF: leggo e preparo il percorso già compilato' : AI_NON_ATTIVA, ico: '✨', gruppo: 'Il modo più veloce' }]} />
          <Lista nome="Cosa vuoi aggiungere" val="" gruppi={{ 'Oppure, a mano': { col: 'var(--ink-3)', ico: '✎' } }} scegli={(k) => (k === 'farmaci' ? apri('farmaci', true) : setTempo(k as Tempo))} opz={primo.map((o) => ({ ...o, gruppo: 'Oppure, a mano' }))} /></>
          : tempo === 'scheda' ? <Lista nome="La sua scheda" val="" scegli={(k) => apri(k, false)} opz={SCHEDA} />
          : <Lista nome="Che cosa" val="" scegli={(k) => apri(percorsoPer(tempo, k), tempo === 'fatto' ? !giorno || giorno <= oggi : !giorno || giorno >= oggi)} opz={ordinaPerSegue(vociCose(tempo), d.segue)} gruppi={{ [GRUPPO_PRIMA]: { col: 'var(--visita)', ico: '🧭' } }} />}
      </div>
    </div>);
}
