/*
 * La scheda anagrafica di una persona, in un foglio sopra il quadro, e l'avatar.
 * Famiglie, persone, inviti e account stanno nella pagina di gestione (Gestione.tsx).
 */
import { useState, type ReactNode } from 'react';
import type { BaseGiuridica, Io, PersonaSeguita } from '@quadro/shared';
import { z } from 'zod';
import { chiama, messaggio } from '../api';
import { anni, corto } from './comuni';
import type { Dati } from './dati';
import { ImportaVecchiaApp } from './Importa';
import { ChiediEliminazione, Cestino } from './Decisioni';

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
  seguita: PersonaSeguita; io: Io; d: Dati | null; chiudi: () => void; apriModulo: (cosa: string) => void; cronologia?: () => void;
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
function Scheda({ seguita, io, d, apriModulo, ricaricaSeguite, ricaricaQuadro, chiudi, cronologia }: Props) {
  const resp = seguita.ruolo === 'titolare';
  const [errore] = useState<string>();
  const [elimina, setElimina] = useState(false);
  const [cestino, setCestino] = useState(false);
  if (!d) return <p className="chi-nota">Carico…</p>;
  const p = d.profilo;
  const vuota = !d.eventi.length && !d.agenda.length && !d.farmaci.length && !d.misure.length && !d.condizioni.length;
  const campi: [string, string, string?][] = [
    ['Nato il', [p.nato ? corto(p.nato) : '', p.luogo_nascita].filter(Boolean).join(' · ')],
    ['Codice fiscale', p.codice_fiscale], ['Residenza', p.indirizzo], ['Domicilio', p.domicilio, 'uguale alla residenza'],
    ['Telefono', p.telefono], ['Gruppo sanguigno · allergie', [p.gruppo_sanguigno, p.allergie].filter(Boolean).join(' · ')],
    ['Medico di base', [p.mdb_nome, p.mdb_cellulare || p.mdb_telefono, d.medici.find((m) => m.di_base)?.orari].filter(Boolean).join('\n')],
    ['Altri medici di riferimento', d.medici.filter((m) => m.preferito && !m.di_base).map((m) => [m.nome, m.specialita].filter(Boolean).join(', ')).join('\n')],
    ['Chi chiamare in emergenza', p.emergenza.map((e) => [[e.nome, e.legame].filter(Boolean).join(', '), e.tel, e.tel2].filter(Boolean).join(' · ')).join('\n')],
  ];
  /* 19 · blocco 2 bis: eliminare è una richiesta (conferma chi sei, un altro responsabile, 7 giorni): Del2–Del4 */
  return (
    <>
      <p className="chi-nota" style={{ marginTop: 0 }}>{anni(p.nato) !== null ? `${anni(p.nato)} anni · ` : ''}scheda anagrafica
        {seguita.ruolo !== 'lettore' && <button type="button" className="mini" style={{ marginLeft: 10 }} onClick={() => apriModulo('profilo')}>Modifica</button>}</p>
      <div className="chi-lista">
        {campi.map(([l, v, vuoto]) => (
          <div key={l} className="chi-campo"><span>{l}</span><b className={v ? '' : 'vuoto'} style={{ whiteSpace: 'pre-line' }}>{v || vuoto || 'non indicato'}</b></div>
        ))}
      </div>
      <p className="chi-sez">Da avere pronto</p>
      <div className="chi-lista">
        <Riga sinistra={<span className="chi-ico">🚨</span>} tit="Foglio d’emergenza" sotto="allergie, medicine, diagnosi, medici e chi chiamare: da mostrare o da stampare" onClick={() => apriModulo('emergenza')} />
      </div>
      <p className="chi-sez">Dati e consenso</p>
      <div className="chi-lista">
        {seguita.ruolo !== 'lettore' && <Riga sinistra={<span className="chi-ico">🗂</span>} tit="Aree e discipline" sotto="rinomina un'area (anche «multi»), cambia colore, aggiungi specialità" onClick={() => apriModulo('aree')} />}
        {cronologia && <Riga sinistra={<span className="chi-ico">🕘</span>} tit="Cosa è cambiato" sotto="ogni modifica, chi l'ha fatta e quando; le ultime si annullano" onClick={cronologia} />}
        <Riga sinistra={<span className="chi-ico">🗑️</span>} tit="Tolti di recente" sotto="ciò che è stato tolto negli ultimi 30 giorni: si può rimettere" onClick={() => setCestino(true)} />
        <Riga sinistra={<span className="chi-ico">📄</span>} tit="Base del trattamento" sotto={seguita.base_giuridica ? ETICHETTA_BASE[seguita.base_giuridica] : 'non indicata'} />
        {resp && vuota && <div className="chi-riga" style={{ display: 'block' }}><ImportaVecchiaApp personaId={seguita.id} nome={seguita.nome} fatto={async () => { await ricaricaQuadro(); chiudi(); }} /></div>}
      </div>
      {resp && <div className="chi-pericolo">
        <b>Chiedi di eliminare {seguita.nome} e tutti i suoi dati</b>
        <span>{seguita.stato === 'bozza' ? 'La scheda è in bozza: si toglie subito.' : 'Se ci sono altri responsabili, uno conferma. Poi ci sono 7 giorni in cui chiunque può fermarla.'}</span>
        <button type="button" className="mini" onClick={() => setElimina(true)}>Chiedi…</button>
      </div>}
      {elimina && <ChiediEliminazione persona={seguita} io={io} chiudi={() => setElimina(false)} fatto={async () => { await ricaricaSeguite(); }} />}
      {cestino && <Cestino personaId={seguita.id} nome={`${seguita.nome} ${seguita.cognome}`.trim()} puoScrivere={seguita.ruolo !== 'lettore'} chiudi={() => setCestino(false)} rimesso={ricaricaQuadro} />}
      {errore && <p role="alert" className="chi-errore">{errore}</p>}
    </>
  );
}

