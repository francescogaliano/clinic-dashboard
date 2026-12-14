/* «Chi ha visto cosa» (doc 19, blocco 4): il registro di una persona, giorno per giorno, per il responsabile. */
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { chiama, messaggio } from '../api';
import { corto, giornoDi } from './comuni';

const Voce = z.object({ quando: z.string(), azione: z.string(), esito: z.string(), tipo: z.string(), titolo: z.string(), chi: z.string() });
type Voce = z.infer<typeof Voce>;

const AZIONE: Record<string, [string, string]> = {
  lettura: ['👁', 'aperto'], creazione: ['＋', 'aggiunto'], modifica: ['✎', 'cambiato'], eliminazione: ['🗑️', 'tolto'],
  esportazione: ['⬇️', 'scaricato'], consenso: ['✍️', 'consenso:'], invito: ['✉️', 'invito:'], accesso: ['🔑', 'accesso:'],
};
const COSA: Record<string, string> = {
  scheda: 'il quadro', eventi: 'una visita o un esame', farmaci: 'una medicina', fasi: 'una dose', agenda: 'un impegno', allegati: 'un documento',
  misure: 'dei valori', analiti: 'un parametro', condizioni: 'una condizione', profilo: 'la scheda anagrafica', registro: '«chi ha visto cosa»',
  consenso: 'il permesso', richieste_gestione: 'una richiesta', percorsi: 'un percorso', passaggi: 'un passaggio', pannelli: 'un pannello',
  collegamenti: 'un collegamento', documenti: 'i documenti', parentela: 'la parentela', presidi: 'gli ausili', medici: 'i medici',
  dosi: 'le dosi segnate', aree: 'le aree', fusioni: 'un’unione di parametri',
};
const ora = (iso: string) => new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

export function ChiHaVisto({ personaId }: { personaId: string }) {
  const [voci, setVoci] = useState<Voce[] | null>(null);
  const [errore, setErrore] = useState('');
  useEffect(() => { chiama(z.array(Voce), `/api/persone/${personaId}/registro`).then(setVoci).catch((x) => setErrore(messaggio(x))); }, [personaId]);
  if (errore) return <p className="acc-err" role="alert">{errore}</p>;
  if (!voci) return <p className="ges-vuoto">Carico…</p>;
  /* raggruppate per giorno; le voci uguali di seguito si contano una volta */
  const giorni: [string, (Voce & { n: number })[]][] = [];
  for (const v of voci) {
    const g = giornoDi(v.quando);
    let gr = giorni.at(-1);
    if (!gr || gr[0] !== g) { gr = [g, []]; giorni.push(gr); }
    const prima = gr[1].at(-1);
    if (prima && prima.chi === v.chi && prima.azione === v.azione && prima.tipo === v.tipo && prima.titolo === v.titolo) prima.n++;
    else gr[1].push({ ...v, n: 1 });
  }
  return <>
    {!voci.length && <p className="ges-vuoto">Niente, per ora.</p>}
    {giorni.map(([g, vv]) => <div key={g}>
      <p className="ges-sez">{corto(g)}</p>
      <div className="ges-righe">
        {vv.map((v, i) => {
          const [ico, part] = AZIONE[v.azione] ?? ['•', v.azione];
          /* «hai aperto» per te, «ha aperto» per gli altri; consenso, invito e accesso restano come sono */
          const verbo = part.endsWith(':') ? part : `${v.chi === 'tu' ? 'hai' : 'ha'} ${part}`;
          return <div key={i} className="ges-riga"><span className="ges-ico" aria-hidden="true">{ico}</span>
            <span className="ges-t"><b>{v.chi === 'tu' ? 'Tu' : v.chi} {verbo} {COSA[v.tipo] ?? v.tipo}{v.n > 1 ? ` · ${v.n} volte` : ''}</b>
              <span>{[v.titolo, ora(v.quando), v.esito && v.esito !== 'ok' ? v.esito : ''].filter(Boolean).join(' · ')}</span></span></div>;
        })}
      </div>
    </div>)}
    <p className="ges-nota">Il registro tiene solo azioni e riferimenti, mai il contenuto. Resta 24 mesi. Anche aprire questa pagina resta scritto.</p>
  </>;
}
