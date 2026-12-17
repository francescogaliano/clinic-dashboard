/*
 * Il ＋, uguale da ogni schermata (16/12/2026): prima che genere di cosa è (è già successo, c'è da fare, una medicina, la sua
 * scheda), poi quale. Le voci e i percorsi sono gli stessi delle Linee (cose.ts). Da un giorno del calendario, la data va già scritta.
 */
import { useState } from 'react';
import { oggiIso } from './comuni';
import { percorsoPer, vociCose } from './cose';
import type { Props } from './Modulo';
import { Lista, Testata, type Opz } from './PezziVisita';
import { usePasso } from './ritorno';

const SCHEDA: Opz[] = [
  { k: 'documento', t: 'Un documento', s: 'referto, impegnativa, esenzione, tessera', ico: '📄', gruppo: 'Dalle carte' }, { k: 'valore', t: 'Un valore', s: 'pressione, peso, una misura sola', ico: '📊', gruppo: 'Dalle carte' },
  { k: 'condizioni', t: 'Una diagnosi già nota', s: 'quelle nuove si scrivono con la visita', ico: '🏷️', gruppo: 'Salute' }, { k: 'presidi', t: 'Un apparecchio o ausilio', s: 'occhiali, apparecchio acustico', ico: '🦻', gruppo: 'Salute' },
  { k: 'medici', t: 'Un medico', s: 'nella rubrica', ico: '👨‍⚕️', gruppo: 'Persone' }, { k: 'profilo', t: 'Profilo e sintesi', s: 'allergie, gruppo sanguigno, medico di base', ico: '👤', gruppo: 'Persone' },
  { k: 'aree', t: 'Le parti del corpo', s: 'nomi e colori', ico: '🗂️', gruppo: 'Persone' },
];
type Tempo = '' | 'fatto' | 'dafare' | 'scheda';

export function Aggiungi({ richiesta, chiudi, cambia, passaA }: Props) {
  const [tempo, setTempo] = useState<Tempo>(richiesta.tempo ?? '');
  const giorno = richiesta.giorno, oggi = oggiIso();
  const quando = giorno ? new Date(`${giorno}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  usePasso(() => { if (!tempo) return false; setTempo(''); return true; });
  const apri = (cosa: string, conData: boolean) => { const r = { cosa, id: null, ...(conData && giorno ? { giorno } : {}) };
    if (passaA) passaA(r, { ...richiesta, ...(tempo ? { tempo } : {}) }); else cambia(r); };
  const primo: Opz[] = [
    { k: 'fatto', t: 'È già successo', s: giorno && giorno > oggi ? 'oggi o prima: questa data non vale' : 'visita, esame, ricovero, un sintomo…', ico: '✅' },
    { k: 'dafare', t: 'C’è da fare', s: giorno && giorno < oggi ? 'da oggi in poi: questa data non vale' : 'prenotato o da prenotare, un promemoria…', ico: '📅' },
    { k: 'farmaci', t: 'Una medicina o una medicazione', s: giorno ? `che comincia ${quando}` : 'compresse, gocce, pomate, cerotti, garze: come, da quando', ico: '💊' },
    { k: 'scheda', t: 'Qualcosa per la sua scheda', s: 'un documento, un valore, un medico, una diagnosi…', ico: '🗂️' }];
  return (
    <div className="pv">
      <Testata ico={tempo === 'fatto' ? '✅' : tempo === 'dafare' ? '📅' : tempo === 'scheda' ? '🗂️' : '＋'} tit={tempo === 'fatto' ? 'Cosa è successo?' : tempo === 'dafare' ? 'Cosa c’è da fare?' : tempo === 'scheda' ? 'Cosa aggiungi alla scheda?' : 'Cosa vuoi aggiungere?'}
        sub={quando || undefined} indietro={Boolean(tempo)} chiudi={chiudi} cima={tempo} />
      <div className="mbody pv-corpo">
        {!tempo ? <Lista nome="Cosa vuoi aggiungere" val="" scegli={(k) => (k === 'farmaci' ? apri('farmaci', true) : setTempo(k as Tempo))} opz={primo} />
          : tempo === 'scheda' ? <Lista nome="La sua scheda" val="" scegli={(k) => apri(k, false)} opz={SCHEDA} />
          : <Lista nome="Che cosa" val="" scegli={(k) => apri(percorsoPer(tempo, k), tempo === 'fatto' ? !giorno || giorno <= oggi : !giorno || giorno >= oggi)} opz={vociCose(tempo)} />}
      </div>
    </div>);
}
