/*
 * Scaricare i propri dati (doc 19, blocco 3). Lo ZIP si costruisce qui nel browser: l'API dà il JSON di ogni scheda e
 * i file uno per uno (ogni esportazione resta nel registro e gli altri delegati ricevono un avviso).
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
- Una cartella per ogni persona di cui sei delegato:
  - dati.json: tutto ciò che Quadro tiene di lei, una sezione per tabella (visite, esami, valori, medicine,
    impegni, documenti, il permesso e la sua prova, chi ha visto cosa).
  - documenti/: i file originali, così come sono stati caricati.

Il formato è JSON: si apre con qualsiasi editor di testo e si può importare in un altro programma.
Conserva questo file con cura: contiene dati sulla salute.
`;

/** Lo scarico, con il suo stato: la pagina «Privacy» lo usa per tutto e per ogni scheda. */
export function useScarica(seguite: PersonaSeguita[]) {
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
  return { mie, stato, errore, invio, tutto: () => scarica(mie, true, `quadro-${oggi}.zip`), una: (p: PersonaSeguita) => scarica([p], false, `quadro-${pulito(p.nome)}-${oggi}.zip`) };
}
