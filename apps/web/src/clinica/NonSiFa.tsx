/*
 * «Non si farà più» (0026, mockup NS3–NS5). Al posto di segnare fatto una cosa non fatta, o di
 * eliminarla perdendo la traccia: resta nello storico, barrata, con il motivo. Se il motivo è il
 * referto che non arriverà, anche l'esame lo segna, e c'è UNA domanda sola su cosa fare adesso
 * (chiederne una copia, rifare l'esame, niente): crea solo cose che l'app sa già gestire.
 */
import { useState, type CSSProperties } from 'react';
import type { Impegno } from '@quadro/shared';
import { TIPI_EVENTO, corto, oggiIso, cortoEv, delEv, ilEv } from './comuni';
import { azioni } from './dati';
import { messaggio } from '../api';
import type { Comuni } from './Quadro';
import { FoglioBasso } from './Telefono';

export const MOTIVO_ETI: Record<string, string> = {
  referto_perso: 'Il referto non arriverà', non_serve: 'Il medico ha detto che non serve più', deciso: 'Abbiamo deciso di non farlo', altro: 'Altro',
};
const piu = (n: number) => { const t = new Date(`${oggiIso()}T12:00:00`); t.setDate(t.getDate() + n); return t.toISOString().slice(0, 10); };

/** L'esame da cui nasce il ritiro del referto (se c'è): l'origine, se è un esame o un'immagine. */
const esameDi = (s: Impegno, c: Comuni) => {
  const e = s.origine_id ? c.d.eventi.find((x) => x.id === s.origine_id) : undefined;
  return e && (e.tipo === 'esame' || e.tipo === 'imaging') ? e : undefined;
};

export function FoglioNonSiFa({ s, c, chiudi }: { s: Impegno; c: Comuni; chiudi: () => void }) {
  const [motivo, setMotivo] = useState(/referto/i.test(s.tit) ? 'referto_perso' : '');
  const [nota, setNota] = useState('');
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);
  const [poi, setPoi] = useState(false);
  const esame = esameDi(s, c);
  const nomeEsame = esame?.tit || (esame ? TIPI_EVENTO[esame.tipo]?.eti : '') || s.tit.replace(/^ritirare (il )?referto:?\s*/i, '');
  const personaId = c.d.profilo.id;
  async function salva() {
    if (!motivo) { setErrore('Scegli il motivo.'); return; }
    setInvio(true); setErrore(undefined);
    try {
      await azioni.nonSiFa(s.id, motivo, nota.trim());
      if (motivo === 'referto_perso' && esame) await azioni.esito(personaId, esame.id, 'non_arriva');
      /* il referto perso: prima la domanda su cosa fare (il pannello si aggiorna dopo, se no questo foglio sparirebbe) */
      if (motivo === 'referto_perso') setPoi(true); else { await c.esegui(Promise.resolve()); chiudi(); }
    } catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
  }
  async function dopo(cosa: 'copia' | 'rifare') {
    setInvio(true);
    try {
      const corpo = cosa === 'copia'
        ? { tit: `Chiedere una copia del referto: ${nomeEsame}`, tipo: 'altro', entro: piu(14), dove: esame?.dove ?? s.dove, telefono: s.telefono, origine_id: esame?.id ?? s.origine_id, aree: s.aree }
        : { tit: nomeEsame || 'Rifare l\'esame', tipo: esame?.tipo === 'imaging' ? 'imaging' : 'esame', origine_id: esame?.id ?? s.origine_id, aree: s.aree };
      await c.esegui(azioni.nuovoImpegno(personaId, corpo));
      chiudi();
    } catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
  }
  if (poi) return (
    <FoglioBasso titolo="E adesso?" chiudi={() => void c.esegui(Promise.resolve()).then(chiudi)}>
      <div className="ns-corpo">
        <p className="ns-nota">Segnato: il referto{nomeEsame ? ` di «${nomeEsame}»` : ''} non arriverà{esame ? ', anche nell’esame' : ''}. Vuoi fare qualcosa per recuperarlo?</p>
        <button type="button" className="ns-opz" disabled={invio} onClick={() => void dopo('copia')}><b>Chiederne una copia</b><small>diventa un promemoria, entro due settimane</small></button>
        <button type="button" className="ns-opz" disabled={invio} onClick={() => void dopo('rifare')}><b>Rifare l’esame</b><small>diventa un esame da prenotare, collegato a questo</small></button>
        <button type="button" className="ns-opz" disabled={invio} onClick={() => void c.esegui(Promise.resolve()).then(chiudi)}><b>Va bene così</b><small>non serve recuperarlo</small></button>
        {errore && <p className="im-err" role="alert">{errore}</p>}
      </div>
    </FoglioBasso>
  );
  return (
    <FoglioBasso titolo="Perché non si farà?" chiudi={chiudi}>
      <div className="ns-corpo">
        <div className="ns-lista" role="radiogroup" aria-label="Il motivo">
          {Object.entries(MOTIVO_ETI).map(([k, t]) => (
            <button key={k} type="button" role="radio" aria-checked={motivo === k} className={`ns-opz${motivo === k ? ' on' : ''}`} onClick={() => setMotivo(k)}>
              <b>{t}</b>{k === 'referto_perso' && <small>il centro l’ha perso, o non lo rilascia</small>}</button>))}
        </div>
        <label className="ns-campo"><span>Con parole tue (se vuoi)</span>
          <textarea rows={2} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="per esempio: chiesto due volte, l’hanno perso" /></label>
        <p className="ns-nota">{motivo === 'referto_perso' && esame ? `Anche «${nomeEsame}» ${delEv(esame)} diventa «referto che non arriverà». ` : ''}Resta nello storico, barrato, e si può rimettere da fare.</p>
        {errore && <p className="im-err" role="alert">{errore}</p>}
        <button type="button" className="ns-salva" disabled={invio || !motivo} onClick={() => void salva()}>{invio ? 'Salvo…' : 'Segna «non si farà»'}</button>
      </div>
    </FoglioBasso>
  );
}

/** Il pannello di un impegno chiuso come «non si farà»: il motivo, chi e quando, e la strada per tornare indietro. */
export function SchedaNonSiFa({ s, c }: { s: Impegno; c: Comuni }) {
  const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!;
  const origine = s.origine_id ? c.d.eventi.find((e) => e.id === s.origine_id) : undefined;
  return (
    <div className="im" style={{ ['--t' as string]: t.colore } as CSSProperties}>
      <section className="ns-card">
        <div className="ns-testa"><span aria-hidden="true">⊘</span><b>Non si farà</b><small>segnato il {corto(s.non_si_fa!)}</small></div>
        <p className="ns-motivo">{MOTIVO_ETI[s.non_si_fa_motivo] ?? 'Non si farà'}{s.non_si_fa_nota && <> · «{s.non_si_fa_nota}»</>}</p>
        <p className="ns-nota">Non compare più in Oggi né fra le cose da fare. Prima era {s.data ? `prenotato ${ilEv(s)}` : s.entro ? `da prenotare entro il ${corto(s.entro)}` : 'da fare'}.</p>
        {c.puoScrivere && <button type="button" className="ns-salva" onClick={() => void c.esegui(azioni.siFa(s.id))}>↩ Rimettilo da fare</button>}
      </section>
      {origine && <button type="button" className="ns-orig" onClick={() => c.vai('storia', origine.id)}>Nasce da «{origine.tit || TIPI_EVENTO[origine.tipo]?.eti}», {cortoEv(origine)} ›</button>}
      {c.puoScrivere && <button type="button" className="tf-link im-tutto" onClick={() => c.modifica('agenda', s.id)}>Inserito per errore? Apri il modulo completo per eliminarlo</button>}
    </div>
  );
}
