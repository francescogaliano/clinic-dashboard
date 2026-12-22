/*
 * Invito alla passkey per chi è responsabile (DPIA, R1): l'email rubata da sola è il punto più debole. Non è un obbligo:
 * con una passkey il codice via email non basta più a entrare (0062). Si mostra solo a chi è responsabile di almeno una scheda, non ha nessuna passkey e usa un dispositivo che la sa fare.
 * «Non ora» lo nasconde per 30 giorni su questo dispositivo.
 */
import { useEffect, useState } from 'react';
import type { PersonaSeguita } from '@quadro/shared';
import { api } from '../api';
import * as passkey from '../accesso/passkey';

export function InvitoPasskey({ seguite }: { seguite: PersonaSeguita[] }) {
  const responsabile = seguite.some((p) => p.ruolo === 'titolare');
  const [mostra, setMostra] = useState(false);
  const [stato, setStato] = useState<'' | 'attivo' | 'fatto' | 'errore'>('');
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
  if (!mostra) return null;
  const sblocco = passkey.nomeSblocco();
  if (stato === 'fatto') return <div className="cs-avviso pk-ok" role="status"><b>✓ {sblocco} attivo su questo dispositivo</b><span>Da ora le azioni importanti si confermano con {sblocco}.</span></div>;
  return <div className="cs-avviso pk-invito">
    <b>🔐 Proteggi le schede di cui sei delegato</b>
    <span>Con {sblocco} su questo dispositivo, chi riuscisse a leggere la tua email non potrebbe entrare: servirebbe anche il tuo telefono.</span>
    <span className="pk-tasti">
      <button type="button" className="cs-cta" disabled={stato === 'attivo'} onClick={async () => {
        setStato('attivo');
        try { await passkey.attiva(); setStato('fatto'); } catch (x) { setStato(passkey.annullato(x) ? '' : 'errore'); }
      }}>Attiva {sblocco}</button>
      <button type="button" className="pk-no" onClick={() => { passkey.nonOra(); setMostra(false); }}>Non ora</button>
    </span>
    {stato === 'errore' && <small role="alert">Non sono riuscito ad attivarlo: puoi riprovare da «Il tuo account».</small>}
  </div>;
}
