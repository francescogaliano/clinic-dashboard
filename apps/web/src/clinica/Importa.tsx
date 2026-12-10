/*
 * Import dalla vecchia app e recupero dei file rimasti su Google Drive.
 * Il file non viene mai letto da nessun altro: va dal browser all'API della persona, e basta.
 */
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { chiama, messaggio, post } from '../api';

const Esito = z.object({ salvati: z.record(z.string(), z.number()), avvisi: z.array(z.string()), file_su_drive: z.number() });
const SuDrive = z.array(z.object({ id: z.string(), etichetta: z.string(), nome_file: z.string(), data_doc: z.string().nullable() }));

type Riepilogo = { testo: string; righe: [string, number][] };
const PAROLE: [string, string][] = [['eventi', 'visite, esami e note'], ['misure', 'valori'], ['farmaci', 'medicine'], ['scadenze', 'impegni'],
  ['problemi', 'condizioni'], ['medici', 'medici'], ['presidi', 'apparecchi'], ['allegati', 'documenti'], ['analiti', 'parametri'], ['pannelli', 'modelli di esame']];

function riepiloga(testo: string): Riepilogo {
  let f: Record<string, unknown>;
  try { f = JSON.parse(testo) as Record<string, unknown>; } catch { throw new Error('Il file non e\' leggibile: usa quello di «Esporta tutto (JSON)» della vecchia app'); }
  if (!f || !Array.isArray(f.eventi)) throw new Error('Non sembra un file della vecchia app: usa «Esporta tutto (JSON)»');
  const n = (k: string) => (Array.isArray(f[k]) ? (f[k] as unknown[]).length : 0);
  const allegati = (f.eventi as { allegati?: unknown[]; driveUrl?: string }[]).reduce((t, e) => t + (e.allegati?.length ?? (e.driveUrl ? 1 : 0)), 0);
  const righe = PAROLE.filter(([k]) => k !== 'analiti' && k !== 'pannelli').map(([k, p]) => [p, k === 'allegati' ? allegati : n(k)] as [string, number]).filter(([, v]) => v > 0);
  return { testo, righe };
}

export function ImportaVecchiaApp({ personaId, nome, fatto }: { personaId: string; nome: string; fatto: () => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const [pronto, setPronto] = useState<Riepilogo | null>(null);
  const [stato, setStato] = useState<'scegli' | 'invio' | 'fatto'>('scegli');
  const [esito, setEsito] = useState<z.infer<typeof Esito> | null>(null);
  const [errore, setErrore] = useState('');

  const scelto = async (file: File | undefined) => {
    setErrore(''); setPronto(null);
    if (!file) return;
    try { setPronto(riepiloga(await file.text())); } catch (e) { setErrore(e instanceof Error ? e.message : 'File non leggibile'); }
    if (input.current) input.current.value = '';
  };
  const importa = async () => {
    if (!pronto) return;
    setStato('invio'); setErrore('');
    try {
      const r = await chiama(Esito, `/api/persone/${personaId}/importa`, { method: 'POST', body: pronto.testo });
      setEsito(r); setStato('fatto'); setPronto(null);
    } catch (e) { setErrore(messaggio(e)); setStato('scegli'); }
  };

  if (stato === 'fatto' && esito) return (
    <div>
      <p style={{ margin: '0 0 6px' }}><b>✓ Importato.</b> {Object.entries(esito.salvati).filter(([k, v]) => v > 0 && k !== 'aree')
        .map(([k, v]) => `${v} ${PAROLE.find(([x]) => x === k)?.[1] ?? k}`).join(' · ')}</p>
      {esito.avvisi.length > 0 && <ul style={{ margin: '6px 0', paddingLeft: 18, fontSize: 13, color: 'var(--ink-2)' }}>{esito.avvisi.map((a, i) => <li key={i}>{a}</li>)}</ul>}
      {/* qui il quadro si ricarica solo con «Apri»: l'esito del recupero resta leggibile */}
      {esito.file_su_drive > 0 && <RecuperaDrive personaId={personaId} fatto={async () => undefined} />}
      <p style={{ margin: '10px 0 0' }}><button className="mini" onClick={() => void fatto()}>Apri il quadro di {nome}</button></p>
    </div>
  );

  return (
    <div>
      <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => void scelto(e.target.files?.[0])} />
      {!pronto && <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-3)' }}>
        Hai gia' i dati nella vecchia app? Lì apri <b>Impostazioni › Esporta tutto (JSON)</b>, poi{' '}
        <button className="mini" onClick={() => input.current?.click()}>📥 importa il file</button>
      </p>}
      {pronto && <div>
        <p style={{ margin: '0 0 8px' }}>Nel file: {pronto.righe.map(([p, v]) => `${v} ${p}`).join(' · ')}.</p>
        <p style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--ink-3)' }}>Va tutto nel quadro di {nome}, in un colpo solo: o entra tutto o niente.</p>
        <button className="mini" disabled={stato === 'invio'} onClick={() => void importa()}>{stato === 'invio' ? 'Importo…' : `Importa in ${nome}`}</button>{' '}
        <button className="mini" disabled={stato === 'invio'} onClick={() => setPronto(null)}>annulla</button>
      </div>}
      {errore && <p role="alert" style={{ margin: '8px 0 0', color: 'var(--danger, #b42318)', fontSize: 13 }}>{errore}</p>}
    </div>
  );
}

/** Documenti importati il cui file e' ancora su Google Drive: si portano nell'archivio uno per volta. */
export function RecuperaDrive({ personaId, fatto }: { personaId: string; fatto: () => Promise<void> }) {
  const [lista, setLista] = useState<z.infer<typeof SuDrive> | null>(null);
  const [fatti, setFatti] = useState(0);
  const [inCorso, setInCorso] = useState(false);
  const [falliti, setFalliti] = useState<{ eti: string; perche: string }[]>([]);
  useEffect(() => { chiama(SuDrive, `/api/persone/${personaId}/file-su-drive`).then(setLista).catch(() => setLista([])); }, [personaId]);
  if (!lista || lista.length === 0) return null;

  const recupera = async () => {
    setInCorso(true); setFalliti([]); setFatti(0);
    const ko: { eti: string; perche: string }[] = [];
    for (const a of lista) { // uno per volta: Drive non ama le raffiche, e un errore non ferma gli altri
      try { await chiama(z.unknown(), `/api/allegati/${a.id}/da-drive`, post()); } catch (e) { ko.push({ eti: a.etichetta || a.nome_file || 'Documento', perche: messaggio(e) }); }
      setFatti((n) => n + 1);
    }
    setFalliti(ko); setInCorso(false);
    setLista(await chiama(SuDrive, `/api/persone/${personaId}/file-su-drive`).catch(() => []));
    await fatto();
  };

  return (
    <div className="box" style={{ margin: '10px 0', borderLeft: '4px solid #2E5FA3' }}>
      <p style={{ margin: 0 }}>☁️ <b>{lista.length} {lista.length === 1 ? 'documento e\' ancora' : 'documenti sono ancora'} su Google Drive.</b>{' '}
        Portali nell'archivio, cosi' restano anche se un giorno il link smette di funzionare.</p>
      <p style={{ margin: '8px 0 0' }}>
        <button className="mini" disabled={inCorso} onClick={() => void recupera()}>{inCorso ? `Recupero ${fatti} di ${lista.length}…` : 'Recupera i file'}</button>
      </p>
      {falliti.length > 0 && <>
        <p style={{ margin: '10px 0 4px', fontSize: 13 }}>Non recuperati ({falliti.length}): caricali a mano dal documento.</p>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: 'var(--ink-2)' }}>{falliti.map((f, i) => <li key={i}>{f.eti} — {f.perche}</li>)}</ul>
      </>}
    </div>
  );
}
