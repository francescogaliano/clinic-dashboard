/*
 * La scheda anagrafica di una persona, in un foglio sopra il quadro, e l'avatar.
 * Famiglie, persone, inviti e account stanno nella pagina di gestione (Gestione.tsx).
 */
import { useState, type ReactNode } from 'react';
import type { BaseGiuridica, PersonaSeguita } from '@quadro/shared';
import { z } from 'zod';
import { chiama, messaggio } from '../api';
import { anni, corto } from './comuni';
import type { Dati } from './dati';
import { ImportaVecchiaApp } from './Importa';

export const COSE_CHI = ['scheda'] as const;
export type CosaChi = (typeof COSE_CHI)[number];

const ETICHETTA_BASE: Record<BaseGiuridica, string> = {
  se_stesso: 'sono io', consenso_interessato: 'con il suo consenso', rappresentante_legale: 'rappresentanza legale',
};

const COLORI = ['#2E5FA3', '#B4562E', '#4D7C4A', '#8B5CF6', '#0E7490', '#B45309', '#BE185D', '#475569'];
const colore = (id: string) => COLORI[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORI.length]!;
export function Avatar({ id, nome, grande }: { id: string; nome: string; grande?: boolean }) {
  return <span className={`av${grande ? ' av-g' : ''}`} style={{ background: colore(id) }} aria-hidden="true">{(nome.trim()[0] ?? '?').toUpperCase()}</span>;
}
type Props = {
  seguita: PersonaSeguita; d: Dati | null; chiudi: () => void; apriModulo: (cosa: string) => void; cronologia?: () => void;
  ricaricaSeguite: () => Promise<void>; ricaricaQuadro: () => Promise<void>;
};

export function Chi(p: Props) {
  const tit = `${p.seguita.nome} ${p.seguita.cognome}`.trim();
  return (
    <div className="ov" onClick={(e) => { if (e.target === e.currentTarget) p.chiudi(); }} role="dialog" aria-modal="true" aria-label={tit}>
      <div className="modal chi" style={{ maxWidth: 560 }}>
        <div className="mhead"><h2>{tit}</h2><button type="button" className="icon" onClick={p.chiudi} aria-label="chiudi" title="chiudi">✕</button></div>
        <div className="mbody"><Scheda {...p} /></div>
      </div>
    </div>
  );
}

function Riga({ sinistra, tit, sotto, destra, onClick }: { sinistra?: ReactNode; tit: ReactNode; sotto?: ReactNode; destra?: ReactNode; onClick?: () => void }) {
  const dentro = <>{sinistra}<span className="chi-t"><b>{tit}</b>{sotto && <span>{sotto}</span>}</span>{destra ?? (onClick && <span className="chi-vai" aria-hidden="true">›</span>)}</>;
  return onClick ? <button type="button" className="chi-riga" onClick={onClick}>{dentro}</button> : <div className="chi-riga">{dentro}</div>;
}

/* ----------------------------------------------------------------- scheda */
function Scheda({ seguita, d, apriModulo, ricaricaSeguite, ricaricaQuadro, chiudi, cronologia }: Props) {
  const resp = seguita.ruolo === 'titolare';
  const [errore, setErrore] = useState<string>();
  if (!d) return <p className="chi-nota">Carico…</p>;
  const p = d.profilo;
  const vuota = !d.eventi.length && !d.agenda.length && !d.farmaci.length && !d.misure.length && !d.condizioni.length;
  const campi: [string, string, string?][] = [
    ['Nato il', [p.nato ? corto(p.nato) : '', p.luogo_nascita].filter(Boolean).join(' · ')],
    ['Codice fiscale', p.codice_fiscale], ['Residenza', p.indirizzo], ['Domicilio', p.domicilio, 'uguale alla residenza'],
    ['Telefono', p.telefono], ['Gruppo sanguigno · allergie', [p.gruppo_sanguigno, p.allergie].filter(Boolean).join(' · ')],
    ['Medico di base', [p.mdb_nome, p.mdb_telefono].filter(Boolean).join(' · ')],
    ["Contatti d'emergenza", p.emergenza.map((e) => [e.nome, e.tel].filter(Boolean).join(' ')).join(' · ')],
  ];
  async function elimina() {
    const scritto = window.prompt(`Eliminare ${seguita.nome} ${seguita.cognome}? Spariscono per sempre visite, valori, medicine, agenda e documenti.\n\nPer confermare scrivi il nome: ${seguita.nome}`);
    if (scritto === null) return;
    try {
      await chiama(z.unknown(), `/api/persone/${seguita.id}`, { method: 'DELETE', body: JSON.stringify({ conferma: scritto }) });
      chiudi(); await ricaricaSeguite();
    } catch (x) { setErrore(messaggio(x)); }
  }
  return (
    <>
      <p className="chi-nota" style={{ marginTop: 0 }}>{anni(p.nato) !== null ? `${anni(p.nato)} anni · ` : ''}scheda anagrafica
        {seguita.ruolo !== 'lettore' && <button type="button" className="mini" style={{ marginLeft: 10 }} onClick={() => apriModulo('profilo')}>Modifica</button>}</p>
      <div className="chi-lista">
        {campi.map(([l, v, vuoto]) => (
          <div key={l} className="chi-campo"><span>{l}</span><b className={v ? '' : 'vuoto'}>{v || vuoto || 'non indicato'}</b></div>
        ))}
      </div>
      <p className="chi-sez">Dati e consenso</p>
      <div className="chi-lista">
        {seguita.ruolo !== 'lettore' && <Riga sinistra={<span className="chi-ico">🗂</span>} tit="Aree e discipline" sotto="rinomina un'area (anche «multi»), cambia colore, aggiungi specialità" onClick={() => apriModulo('aree')} />}
        {cronologia && <Riga sinistra={<span className="chi-ico">🕘</span>} tit="Cosa è cambiato" sotto="ogni modifica, chi l'ha fatta e quando; le ultime si annullano" onClick={cronologia} />}
        <Riga sinistra={<span className="chi-ico">📄</span>} tit="Base del trattamento" sotto={seguita.base_giuridica ? ETICHETTA_BASE[seguita.base_giuridica] : 'non indicata'} />
        {resp && vuota && <div className="chi-riga" style={{ display: 'block' }}><ImportaVecchiaApp personaId={seguita.id} nome={seguita.nome} fatto={async () => { await ricaricaQuadro(); chiudi(); }} /></div>}
      </div>
      {resp && <div className="chi-pericolo">
        <b>Elimina {seguita.nome} e tutti i suoi dati</b>
        <span>referti, valori, documenti: non si torna indietro. Lo può fare solo il responsabile.</span>
        <button type="button" className="mini" onClick={() => void elimina()}>Elimina…</button>
      </div>}
      {errore && <p role="alert" className="chi-errore">{errore}</p>}
    </>
  );
}

