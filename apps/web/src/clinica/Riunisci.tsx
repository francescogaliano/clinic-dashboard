/*
 * Un passo che nasce da più cose insieme (i risultati di due esami portati al medico), o da percorsi diversi che lì si
 * uniscono. Da un passo solo si va dritti al percorso di sempre, quello del ＋ sulla linea.
 * cosa = riunisci:<radice del percorso, o vuoto>, id = il passo o i passi da cui si parte, separati da virgole.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Props } from './Modulo';
import { FoglioNasceDa } from './Origini';
import { percorsi, percorsoDi } from './Percorsi';
import { Frase, Riga, Sezione, Testata } from './PezziVisita';
import { cortoEv, TIPI_EVENTO } from './comuni';

export function Riunisci({ richiesta, d, chiudi, cambia }: Props) {
  const partenza = (richiesta.id ?? '').split(',').filter((x) => d.eventi.some((e) => e.id === x));
  const [scelti, setScelti] = useState(partenza), [apri, setApri] = useState(!partenza.length);
  const di = useMemo(() => percorsoDi(percorsi(d)), [d]);
  const vai = (l: string[]) => cambia({ cosa: `racconta:${l[0]}`, id: null, ...(l.length > 1 ? { anche: l.slice(1) } : {}) });
  const unico = partenza.length === 1;
  useEffect(() => { if (unico) vai(partenza); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (unico) return null;
  const linee = new Set(scelti.map((x) => di.get(x)?.radice.id).filter(Boolean)).size;
  return <div className="pv">
    <Testata ico="🚇" tit="Da dove nasce?" sub="un passo nuovo" senzaIndietro chiudi={chiudi} cima="r" />
    <div className="mbody pv-corpo">
      <Frase t={scelti.length > 1 ? `Un passo che nasce da ${scelti.length} cose insieme${linee > 1 ? ': lì le linee si uniscono' : ''}` : ''} />
      <Sezione eti="Nasce da">{scelti.map((id) => { const e = d.eventi.find((x) => x.id === id); return e && <Riga key={id} ico={TIPI_EVENTO[e.tipo]?.icona ?? '•'} t={e.tit || 'Passo'} s={cortoEv(e)} az="cambia" apri={() => setApri(true)} />; })}
        {!scelti.length && <Riga ico="🚇" t="Scegli da quale passo" s="uno, o più insieme" az="scegli" apri={() => setApri(true)} />}</Sezione>
      <p className="pv-nota">Di solito è uno solo. Più di uno serve quando, per esempio, porti al medico i risultati di due esami.</p>
    </div>
    <div className="mfoot pv-piede"><button type="button" className="pv-avanti" disabled={!scelti.length} onClick={() => vai(scelti)}>Avanti</button></div>
    {apri && <FoglioNasceDa d={d} titolo="Da dove nasce «Il passo nuovo»?" ico="＋" ora={scelti} escludi={null} data={null} primo={scelti[0] ? di.get(scelti[0])?.radice.id ?? null : richiesta.cosa.split(':')[1] || null} salva={setScelti} chiudi={() => setApri(false)} />}
  </div>;
}
