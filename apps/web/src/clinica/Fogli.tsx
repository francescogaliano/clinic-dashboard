/*
 * Fogli da stampare (vecchia app: schedaVisita, schedaEmergenza).
 * Regola 5: gli ultimi valori si riportano con la data e l'intervallo del
 * laboratorio, senza «fuori dai valori attesi».
 */
import { chiave, dettaglio, righeOggetti } from './cartellina';
import { nomeDiagnosi } from './DaScrivere';
import { titoloDoc } from './Documenti';
import type { Impegno, Misura } from '@quadro/shared';
import { corto, mese, numero, cortoEv, daFissare } from './comuni';
import type { Dati } from './dati';

const diverso = (a: string, b: string) => Boolean(a) && a.trim().toLowerCase() !== b.trim().toLowerCase();
const valore = (m: Misura) => `${m.valore !== null ? numero(m.valore) : m.testo}${m.um ? ` ${m.um}` : ''}`;
const rif = (m: Misura) => (m.min !== null && m.max !== null ? `rif. ${numero(m.min)}–${numero(m.max)}` : m.max !== null ? `rif. ≤ ${numero(m.max)}` : m.min !== null ? `rif. ≥ ${numero(m.min)}` : '');

function nomeCompleto(d: Dati) { return [d.profilo.nome, d.profilo.cognome].filter(Boolean).join(' '); }

/** Ultimo valore di ogni parametro pertinente alle aree dell'impegno (tutti, se l'impegno non ha aree). */
function ultimiValori(d: Dati, aree: string[]) {
  const per = new Map<string, Misura>();
  for (const m of [...d.misure].sort((a, b) => (a.data < b.data ? -1 : 1))) per.set(`${m.analita_id}|${m.spec}`, m);
  const an = new Map(d.analiti.map((a) => [a.id, a]));
  return [...per.values()].filter((m) => !aree.length || an.get(m.analita_id)?.aree.some((a) => aree.includes(a)))
    .map((m) => ({ m, a: an.get(m.analita_id)! })).filter((x) => x.a).sort((x, y) => x.a.nome.localeCompare(y.a.nome, 'it'));
}

export function FoglioVisita({ s, d }: { s: Impegno; d: Dati }) {
  const condizioni = d.condizioni.filter((p) => p.stato === 'attivo' || p.stato === 'cronico');
  const medicine = d.farmaci.filter((f) => !f.sospeso);
  const valori = ultimiValori(d, s.aree);
  const documenti = d.documenti.filter((x) => x.scadenza_id === s.id);
  return (
    <div className="sheet">
      <div className="hd">
        <h2 style={{ fontSize: 23 }}>{s.tit}</h2>
        <p style={{ color: 'var(--ink-3)', fontSize: 13.5 }}>{[nomeCompleto(d), s.data ? `${cortoEv(s)}${s.ora ? ` ore ${s.ora}` : ''}` : `${daFissare(s)}${s.entro ? ` — entro ${mese(s.entro)}` : ''}`, s.dove].filter(Boolean).join(' · ')}</p>
      </div>
      <h3>Allergie</h3><ul><li>{d.profilo.allergie || 'non indicate'}</li></ul>
      <h3>Problemi in corso</h3><ul>{condizioni.length ? condizioni.map((p) => <li key={p.id}>{nomeDiagnosi(p)}{p.dal && ` — dal ${corto(p.dal)}`}</li>) : <li>nessuno registrato</li>}</ul>
      <h3>Medicine che prende</h3><ul>{medicine.length ? medicine.map((f) => <li key={f.id}>{f.nome}{diverso(f.principio, f.nome) && ` (${f.principio})`}{[f.dose, f.freq].filter(Boolean).length > 0 && ` — ${[f.dose, f.freq].filter(Boolean).join(', ')}`}</li>) : <li>nessuna</li>}</ul>
      {d.presidi.length > 0 && <><h3>Apparecchi</h3><ul>{d.presidi.map((p) => <li key={p.id}>{p.nome}{p.lato && ` — ${p.lato}`}</li>)}</ul></>}
      {valori.length > 0 && <><h3>Ultimi valori{s.aree.length ? ' (aree della visita)' : ''}</h3><ul>
        {valori.map(({ m, a }) => <li key={m.id}>{a.nome}{diverso(a.comune, a.nome) && ` (${a.comune})`}{m.spec && ` · ${m.spec}`}: <b>{valore(m)}</b> · {cortoEv(m)}{rif(m) && ` · ${rif(m)}`}</li>)}
      </ul></>}
      {s.domande && <><h3>Domande da fare</h3><ul>{s.domande.split('\n').filter(Boolean).map((x, i) => <li key={i}>{x}</li>)}</ul></>}
      {(s.cartellina.length > 0 || s.porta) && <><h3>Da portare</h3><ul>{s.cartellina.map((v) => ({ v, x: dettaglio(v, d) })).map(({ v, x }) => x && <li key={chiave(v)}>{x.t}{v.genere !== 'medicine' && v.genere !== 'riepilogo' && x.s && ` — ${x.s}`}</li>)}{righeOggetti(s.porta).map((o) => <li key={o.t}>{o.t}</li>)}</ul></>}
      {s.note && <><h3>Motivo</h3><ul><li>{s.note}</li></ul></>}
      {documenti.length > 0 && <><h3>Documenti allegati</h3><ul>{documenti.map((x) => <li key={x.id}>{titoloDoc(x)}{x.valido_fino && ` — valido fino al ${corto(x.valido_fino)}`}</li>)}</ul></>}
    </div>
  );
}

/** Un numero che si tocca per chiamare; stampato resta un numero. */
const Tel = ({ n }: { n: string }) => <a href={`tel:${n.replace(/[^\d+]/g, '')}`}>{n}</a>;

export function FoglioEmergenza({ d }: { d: Dati }) {
  const p = d.profilo;
  const condizioni = d.condizioni.filter((c) => c.stato === 'attivo' || c.stato === 'cronico');
  const contatti = p.emergenza.filter((c) => c.nome || c.tel);
  const base = d.medici.find((m) => m.di_base), altri = d.medici.filter((m) => m.preferito && !m.di_base);
  return (
    <div className="sheet">
      <div className="hd">
        <h2 style={{ fontSize: 23 }}>{nomeCompleto(d)}</h2>
        <p style={{ color: 'var(--ink-3)', fontSize: 13.5 }}>{[p.nato && `nato il ${corto(p.nato)}`, p.codice_fiscale && `CF ${p.codice_fiscale}`, p.gruppo_sanguigno && `gruppo ${p.gruppo_sanguigno}`].filter(Boolean).join('  ·  ')}</p>
        {p.indirizzo && <p style={{ color: 'var(--ink-3)', fontSize: 13, marginTop: 4 }}>📍 {p.indirizzo}</p>}
        {p.telefono && <p style={{ color: 'var(--ink-3)', fontSize: 13 }}>📞 {p.telefono}</p>}
      </div>
      <h3>Chi chiamare</h3><ul>{contatti.length ? contatti.map((c, i) => <li key={i}><b>{c.nome || 'Contatto'}</b>{c.legame && `, ${c.legame}`}{[c.tel, c.tel2].filter(Boolean).map((t) => <span key={t}> · <Tel n={t} /></span>)}</li>) : <li>nessuno indicato</li>}</ul>
      <h3>Allergie</h3><ul><li>{p.allergie || 'non indicate'}</li></ul>
      <h3>Diagnosi in corso</h3><ul>{condizioni.length ? condizioni.map((c) => <li key={c.id}>{nomeDiagnosi(c)}{c.note && <small> ({c.note})</small>}</li>) : <li>nessuna registrata</li>}</ul>
      <h3>Terapia in corso</h3><ul>{d.farmaci.filter((f) => !f.sospeso).map((f) => <li key={f.id}>{f.nome}{f.dose && ` ${f.dose}`}{f.freq && ` — ${f.freq}`}{f.perche && <small> ({f.perche})</small>}</li>)}</ul>
      {d.presidi.length > 0 && <><h3>Apparecchi / presidi</h3><ul>{d.presidi.map((x) => <li key={x.id}>{x.nome}</li>)}</ul></>}
      <h3>Medico curante</h3><ul><li><b>{p.mdb_nome || '—'}</b>{p.mdb_indirizzo && ` · ${p.mdb_indirizzo}`}{[p.mdb_cellulare, p.mdb_telefono].filter(Boolean).map((t) => <span key={t}> · <Tel n={t} /></span>)}{base?.orari && <> · riceve {base.orari.split('\n').filter(Boolean).join(', ')}</>}</li></ul>
      {altri.length > 0 && <><h3>Altri medici di riferimento</h3><ul>{altri.map((m) => <li key={m.id}><b>{m.nome}</b>{m.specialita && `, ${m.specialita}`}{(m.cell || m.tel || m.struttura_tel) && <> · <Tel n={m.cell || m.tel || m.struttura_tel} /></>}</li>)}</ul></>}
      {p.contatti && <><h3>Note</h3><p style={{ fontSize: 13, whiteSpace: 'pre-line' }}>{p.contatti}</p></>}
    </div>
  );
}
