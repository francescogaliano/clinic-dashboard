/*
 * Invito alla passkey per chi è responsabile (DPIA, R1): l'email rubata da sola è il punto più debole. Non è un obbligo:
 * con una passkey il codice via email non basta più a entrare (0062). Si mostra solo a chi è responsabile di almeno una scheda, non ha nessuna passkey e usa un dispositivo che la sa fare.
 * «Non ora» lo nasconde per 30 giorni su questo dispositivo.
 */
import { useEffect, useState } from 'react';
import type { PersonaSeguita } from '@quadro/shared';
import { api } from '../api';
import * as passkey from '../accesso/passkey';
import { altroCodice, FoglioCodice, primoCodice } from '../accesso/Riserva';

const NO_RISERVA = 'quadro-riserva-non-ora';
const messaDaParte = () => { try { return Date.now() - Number(localStorage.getItem(NO_RISERVA) ?? 0) < 30 * 86_400_000; } catch { return false; } };

export function InvitoPasskey({ seguite }: { seguite: PersonaSeguita[] }) {
  const responsabile = seguite.some((p) => p.ruolo === 'titolare');
  const [mostra, setMostra] = useState(false);
  const [stato, setStato] = useState<'' | 'attivo' | 'fatto' | 'errore'>('');
  const [riserva, setRiserva] = useState(false);
  const [codice, setCodice] = useState<string | null>(null);
  /* ha già la passkey ma non il codice di riserva (0063): con un telefono solo, perderlo vuol dire 3 giorni di attesa */
  useEffect(() => { if (!messaDaParte()) api.riserva().then((s) => setRiserva(s.ha_passkey && !s.creato)).catch(() => undefined); }, []);
  useEffect(() => {
    if (!responsabile) return;
    let vivo = true;
    (async () => {
      if (!(await passkey.daProporre())) return;
      const mie = await api.passkey().catch(() => null);
      if (vivo && mie && mie.length === 0) setMostra(true);
    })();
    return () => { vivo = false; };
  }, [responsabile]);
  if (codice) return <FoglioCodice codice={codice} fatto={() => { setCodice(null); setRiserva(false); }} />;
  if (riserva) return <div className="cs-avviso pk-invito">
    <b>🗝️ Salva il codice di riserva</b>
    <span>Se perdi il telefono, con questo rientri subito invece di aspettare 3 giorni.</span>
    <span className="pk-tasti">
      <button type="button" className="cs-cta" disabled={stato === 'attivo'} onClick={async () => {
        setStato('attivo');
        try { setCodice(await altroCodice()); setStato(''); } catch (x) { setStato(passkey.annullato(x) ? '' : 'errore'); }
      }}>Mostramelo</button>
      <button type="button" className="pk-no" onClick={() => { try { localStorage.setItem(NO_RISERVA, String(Date.now())); } catch { /* solo comodità */ } setRiserva(false); }}>Non ora</button>
    </span>
    {stato === 'errore' && <small role="alert">Non ci sono riuscito: riprova da «Account».</small>}
  </div>;
  if (!mostra) return null;
  const sblocco = passkey.nomeSblocco();
  if (stato === 'fatto') return <div className="cs-avviso pk-ok" role="status"><b>✓ {sblocco} attivo su questo dispositivo</b><span>Da ora le azioni importanti si confermano con {sblocco}.</span></div>;
  return <div className="cs-avviso pk-invito">
    <b>🔐 Proteggi le schede di cui sei delegato</b>
    <span>Con {sblocco} su questo dispositivo, chi riuscisse a leggere la tua email non potrebbe entrare: servirebbe anche il tuo telefono.</span>
    <span className="pk-tasti">
      <button type="button" className="cs-cta" disabled={stato === 'attivo'} onClick={async () => {
        setStato('attivo');
        try { await passkey.attiva(); setStato('fatto'); setCodice(await primoCodice()); } catch (x) { setStato(passkey.annullato(x) ? '' : 'errore'); }
      }}>Attiva {sblocco}</button>
      <button type="button" className="pk-no" onClick={() => { passkey.nonOra(); setMostra(false); }}>Non ora</button>
    </span>
    {stato === 'errore' && <small role="alert">Non sono riuscito ad attivarlo: puoi riprovare da «Il tuo account».</small>}
  </div>;
}
