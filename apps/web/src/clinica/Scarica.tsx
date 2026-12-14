/*
 * Scaricare i propri dati (doc 19, blocco 3). Lo ZIP si costruisce qui nel browser: l'API dà il JSON di ogni scheda e
 * i file uno per uno (ogni esportazione resta nel registro e gli altri responsabili ricevono un avviso).
 */
import { useState } from 'react';
import { zipSync, strToU8 } from 'fflate';
import { z } from 'zod';
import type { PersonaSeguita } from '@quadro/shared';
import { chiama, messaggio } from '../api';

const Esportazione = z.object({ tabelle: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
  file: z.array(z.object({ id: z.string(), nome_file: z.string().nullable().optional(), etichetta: z.string().nullable().optional(), scarica: z.string() })) });
const pulito = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'senza nome';
const json = (x: unknown) => strToU8(JSON.stringify(x, null, 2));

const LEGGIMI = `Questi sono i tuoi dati di Quadro Clinico.

- account.json: il tuo account (email, nome, consensi, famiglie, dispositivi, cosa hai fatto e quando).
- Una cartella per ogni persona di cui sei responsabile:
  - dati.json: tutto ciò che Quadro tiene di lei, una sezione per tabella (visite, esami, valori, medicine,
    impegni, documenti, il permesso e la sua prova, chi ha visto cosa).
  - documenti/: i file originali, così come sono stati caricati.

Il formato è JSON: si apre con qualsiasi editor di testo e si può importare in un altro programma.
Conserva questo file con cura: contiene dati sulla salute.
`;

export function ScaricaDati({ seguite }: { seguite: PersonaSeguita[] }) {
  const mie = seguite.filter((x) => x.ruolo === 'titolare' && !x.sospesa);
  const [stato, setStato] = useState('');
  const [errore, setErrore] = useState('');
  const [invio, setInvio] = useState(false);
  async function scarica(quali: PersonaSeguita[], conAccount: boolean, nomeZip: string) {
    setErrore(''); setInvio(true);
    try {
      const zip: Record<string, Uint8Array> = { 'leggimi.txt': strToU8(LEGGIMI) };
      if (conAccount) { setStato('Il tuo account…'); zip['account.json'] = json(await chiama(z.unknown(), '/api/auth/esporta')); }
      for (const p of quali) {
        const cartella = pulito(`${p.nome} ${p.cognome}`);
        setStato(`${p.nome}: i dati…`);
        const e = await chiama(Esportazione, `/api/persone/${p.id}/esporta`);
        zip[`${cartella}/dati.json`] = json(e);
        const usati = new Set<string>();
        for (const [i, f] of e.file.entries()) {
          setStato(`${p.nome}: documento ${i + 1} di ${e.file.length}…`);
          const r = await fetch(f.scarica, { credentials: 'same-origin' });
          if (!r.ok) continue;
          let nome = pulito(f.nome_file || f.etichetta || f.id);
          while (usati.has(nome)) nome = `${i + 1} ${nome}`;
          usati.add(nome);
          zip[`${cartella}/documenti/${nome}`] = new Uint8Array(await r.arrayBuffer());
        }
      }
      setStato('Preparo il file…');
      const byte = zipSync(zip, { level: 6 });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([byte.slice().buffer], { type: 'application/zip' }));
      a.download = nomeZip; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      setStato('Fatto: il file è nei download.');
    } catch (x) { setErrore(messaggio(x)); setStato(''); } finally { setInvio(false); }
  }
  const oggi = new Date().toISOString().slice(0, 10);
  return <>
    <p className="ges-sez">Scarica i tuoi dati</p>
    <p className="ges-nota">Un file ZIP con tutto, in un formato che si apre ovunque, compresi i documenti originali. Resta scritto in «Chi ha visto cosa» e gli altri responsabili ricevono un avviso.</p>
    <div className="ges-righe">
      <button type="button" className="ges-riga" disabled={invio} onClick={() => void scarica(mie, true, `quadro-${oggi}.zip`)}>
        <span className="ges-ico" aria-hidden="true">⬇️</span><span className="ges-t"><b>Scarica tutto</b><span>il tuo account e {mie.length === 1 ? 'la scheda' : `le ${mie.length} schede`} di cui sei responsabile</span></span><span aria-hidden="true">›</span></button>
      {mie.map((p) => <button key={p.id} type="button" className="ges-riga" disabled={invio} onClick={() => void scarica([p], false, `quadro-${pulito(p.nome)}-${oggi}.zip`)}>
        <span className="ges-ico" aria-hidden="true">📦</span><span className="ges-t"><b>Solo {`${p.nome} ${p.cognome}`.trim()}</b><span>i dati e i documenti di questa scheda</span></span><span aria-hidden="true">›</span></button>)}
    </div>
    {stato && <p className="ges-ok" role="status">{stato}</p>}
    {errore && <p className="acc-err" role="alert">{errore}</p>}
  </>;
}
