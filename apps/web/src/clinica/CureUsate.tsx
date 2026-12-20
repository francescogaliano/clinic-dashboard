/*
 * «Cosa hai usato?» (17/12/2026): per un sintomo si segnano tutte le cose date o messe, non una sola, e non solo compresse: pomate, medicazioni,
 * cerotti, gocce, spray. Prima quelle che ha già, divise per dove vanno; poi se ne scrive una nuova dicendo che cos'è. Se ne possono aggiungere quante se ne vuole.
 */
import type { Farmaco } from '@quadro/shared';
import { Lista } from './PezziVisita';
import { FAMIGLIE, famigliaCura, icoCura, unitaNota } from './scorte';
import { chiudi, proposta, type Usate } from './usate';

const CHE: [string, string, string][] = [['compresse', 'Compresse, capsule o bustine', '💊'], ['gocce', 'Gocce', '💧'], ['ml', 'Sciroppo', '🧪'], ['applicazioni', 'Pomata, crema o gel', '🧴'], ['medicazioni', 'Medicazione', '🩹'], ['cerotti', 'Cerotto con la medicina', '🩹'],
  ['spruzzi', 'Spray o aerosol', '🌬️'], ['supposte', 'Supposta', '💊'], ['fiale', 'Iniezione', '💉'], ['', 'Non lo so', '🤷']];

export function CureUsate({ farmaci, val, metti }: { farmaci: Farmaco[]; val: Usate; metti: (u: Usate) => void }) {
  const scrivi = val.bozza !== undefined, nome = val.bozza?.nome ?? '', che = val.bozza?.che ?? null, adesso = che ?? proposta(nome);
  const scriviB = (b: Partial<NonNullable<Usate['bozza']>>) => metti({ ...val, bozza: { nome, che, ...b } }), annulla = () => { const { bozza: _, ...v } = val; metti(v); };
  const gruppo = (f: Farmaco) => (f.sospeso ? 'Usate in passato' : famigliaCura(f));
  const ordine = [...FAMIGLIE, 'Usate in passato'], fila = [...farmaci].sort((a, b) => ordine.indexOf(gruppo(a)) - ordine.indexOf(gruppo(b)) || Number(a.orari.length > 0) - Number(b.orari.length > 0) || a.nome.localeCompare(b.nome));
  const scelte = [...val.gia, ...val.nuove.map((n) => `n:${n.nome}`)];
  return <>
    <Lista nome="Cosa hai usato" eti={`Cosa hai usato? Anche più di una${scelte.length ? ` · ${scelte.length} ${scelte.length === 1 ? 'scelta' : 'scelte'}` : ''}`} multi val={scelte}
      scegli={(k) => metti(k.startsWith('n:') ? { ...val, nuove: val.nuove.filter((n) => `n:${n.nome}` !== k) } : { ...val, gia: val.gia.includes(k) ? val.gia.filter((x) => x !== k) : [...val.gia, k] })}
      opz={[...val.nuove.map((n) => ({ k: `n:${n.nome}`, t: n.nome, s: [unitaNota(n.unita) && CHE.find(([k]) => k === n.unita)?.[1], 'nuova: entra nelle cure, al bisogno'].filter(Boolean).join(' · '), ico: unitaNota(n.unita)?.ico ?? '💊', gruppo: 'Aggiunte adesso' })),
        ...fila.map((f) => ({ k: f.id, t: f.nome, s: f.sospeso ? 'non più in corso' : f.orari.length ? `una dose in più · di solito ${f.freq || f.orari.join(', ')}` : f.freq || (f.modo === 'bisogno' ? 'al bisogno' : 'senza orario scritto'), ico: icoCura(f), gruppo: gruppo(f) }))]} />
    {/* 0056: la dose presa per il sintomo, che può essere diversa da quella della cura */}
    {[...val.gia.map((id) => farmaci.find((f) => f.id === id)?.nome ?? ''), ...val.nuove.map((n) => n.nome)].filter(Boolean).map((nome) => <label key={nome} className="gd-campo"><span>Quanto · {nome}</span>
      <input value={val.dosi?.[nome.toLowerCase()] ?? ''} maxLength={100} placeholder="per esempio 1 compressa, se vuoi" onChange={(e) => metti({ ...val, dosi: { ...val.dosi, [nome.toLowerCase()]: e.target.value } })} /></label>)}
    {!scrivi ? <button type="button" className="pv-r piana pv-agg cu-agg" onClick={() => scriviB({})}><span className="pv-ico nuda" aria-hidden="true">＋</span><span className="pv-t"><b>{val.nuove.length ? 'Ancora un’altra' : 'Un’altra cosa'}</b><small>una pomata, una medicazione, una medicina che non c’è</small></span></button>
      : <section className="cu-nuova"><label className="gd-campo"><span>Come si chiama</span><input autoFocus value={nome} placeholder="per esempio Tachipirina 1000, o garza e Betadine" onChange={(e) => scriviB({ nome: e.target.value })} /></label>
        <Lista nome="Che cos’è" eti="Che cos’è?" chiude val={adesso ?? '-'} scegli={(k) => scriviB({ che: k })} opz={CHE.map(([k, t, ico]) => ({ k, t, ico, ...(che === null && k === adesso ? { s: 'proposto dal nome' } : k === 'medicazioni' ? { s: 'garza, benda, disinfettante' } : {}) }))} />
        <div className="cu-az"><button type="button" className="tf-link" onClick={annulla}>annulla</button><button type="button" className="pv-avanti" disabled={!nome.trim() || adesso === null} onClick={() => metti(chiudi(val, farmaci))}>Aggiungi</button></div></section>}
  </>;
}
