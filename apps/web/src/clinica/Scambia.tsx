/*
 * Cambio di persona: si apre dal nome in alto. Le persone sono raggruppate per
 * famiglia o gruppo; in fondo, la gestione (famiglie, inviti) e il cambio di account.
 * È un menu, non una finestra: si chiude con Esc, toccando fuori o scegliendo.
 */
import { useEffect, useRef } from 'react';
import { tuo, type Io, type PersonaSeguita } from '@quadro/shared';
import { Avatar } from './Chi';
import { anni } from './comuni';

type Props = {
  io: Io; seguite: PersonaSeguita[]; persona: PersonaSeguita;
  chiudi: () => void; scegli: (id: string) => void; gestisci: (sezione: string) => void; scheda: () => void; emergenza: () => void; esci: () => void; cosaSegui: () => void; guide: () => void; segnala: () => void; assistenza?: (() => void) | undefined;
};

export function Scambia({ io, seguite, persona, chiudi, scegli, gestisci, scheda, emergenza, esci, cosaSegui, guide, segnala, assistenza }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tasto = (e: KeyboardEvent) => { if (e.key === 'Escape') chiudi(); };
    window.addEventListener('keydown', tasto);
    ref.current?.querySelector<HTMLElement>('[aria-current="true"]')?.focus();
    return () => window.removeEventListener('keydown', tasto);
  }, [chiudi]);

  const gruppi = new Map<string, { nome: string; persone: PersonaSeguita[] }>();
  for (const s of seguite) {
    /* una scheda in più famiglie compare in tutte */
    for (const f of s.famiglie.length ? s.famiglie : [{ id: '', nome: 'Schede che segui' }]) {
      const g = gruppi.get(f.id) ?? { nome: f.nome, persone: [] };
      g.persone.push(s);
      gruppi.set(f.id, g);
    }
  }
  return (
    <>
      <div className="scambia-fondo" onClick={chiudi} aria-hidden="true" />
      <div className="scambia" ref={ref} role="menu" aria-label="Cambia persona">
        {[...gruppi.entries()].map(([id, g]) => (
          <div key={id} className="scambia-gruppo">
            <p className="scambia-tit">{g.nome}</p>
            {g.persone.map((s) => {
              const eta = anni(s.nato);
              return (
                <button key={s.id} type="button" role="menuitem" className="scambia-riga" aria-current={s.id === persona.id ? 'true' : undefined} onClick={() => scegli(s.id)}>
                  <Avatar id={s.id} nome={s.nome} />
                  <span className="scambia-t"><b>{`${s.nome} ${s.cognome}`.trim()}</b>
                    <span>{[tuo(s.relazione), eta !== null ? `${eta} anni` : '', s.emergenze ? 'solo le emergenze' : s.ruolo === 'lettore' ? 'solo lettura' : ''].filter(Boolean).join(' · ')}</span></span>
                  {s.id === persona.id && <span className="scambia-ok" aria-label="aperto ora">✓</span>}
                </button>
              );
            })}
          </div>
        ))}
        {/* mockup CP1 (20/12/2026): prima le cose della persona aperta, poi le altre persone, poi l'aiuto */}
        <div className="scambia-piede">
          <p className="scambia-tit">{persona.mia ? 'La tua scheda' : persona.nome}</p>
          {!persona.emergenze && <button type="button" role="menuitem" onClick={scheda}>🪪 Scheda di {persona.nome}</button>}
          {!persona.prova && !persona.sospesa && <button type="button" role="menuitem" onClick={() => gestisci(`chi-vede:${persona.id}`)}>👁 Chi vede {persona.mia ? 'la tua scheda' : `la scheda di ${persona.nome}`}</button>}
          {!persona.sospesa && !persona.emergenze && <button type="button" role="menuitem" onClick={cosaSegui}>🧭 Cosa segui</button>}
          {!persona.sospesa && !persona.emergenze && <button type="button" role="menuitem" onClick={emergenza}>🚨 Foglio d’emergenza</button>}
        </div>
        {!io.ospite && <div className="scambia-piede">
          <p className="scambia-tit">Altre persone</p>
          <button type="button" role="menuitem" onClick={() => gestisci(persona.prova || !persona.famiglie[0] ? 'nuova-persona' : `nuova-persona:${persona.famiglie[0].id}`)}>＋ Segui un’altra persona <small>una scheda nuova</small></button>
          <button type="button" role="menuitem" onClick={() => gestisci('famiglie')}>👥 Famiglie, persone e inviti</button>
        </div>}
        <div className="scambia-piede">
          <button type="button" role="menuitem" onClick={guide}>❓ Come si fa</button>
          {!io.ospite && <button type="button" role="menuitem" onClick={segnala}>🛟 Segnala un problema</button>}
          {assistenza && !io.ospite && <button type="button" role="menuitem" onClick={assistenza}>🧑‍🔧 Chiedi aiuto all’assistenza</button>}
          {io.ospite ? <button type="button" role="menuitem" onClick={esci}>👋 Registrati o entra</button>
            : <button type="button" role="menuitem" onClick={esci} title={`Sei entrato come ${io.email}`}>↺ Cambia account <small>{io.email}</small></button>}
        </div>
      </div>
    </>
  );
}
