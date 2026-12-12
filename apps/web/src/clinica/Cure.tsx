/*
 * Cure (vecchia app: vistaCure, rigaFarmaco, _percorsoPosologico) e le dosi
 * di oggi da spuntare. Regola 5: si registra cio' che è stato prescritto e
 * preso; nessun calcolo di dose, nessun consiglio («parlane col medico»).
 */

import { PerQualeDiagnosi } from './QuadroClinico';
import type { Farmaco } from '@quadro/shared';
import { corto, oggiIso } from './comuni';
import type { Comuni } from './Quadro';
import { azioni } from './dati';
import { autonomia, dosiPreviste, giorniIndietro, previsteIl, residuo } from './scorte';

/** Dose in vigore: l'ultima fase, o quella iniziale. */
function doseCorrente(f: Farmaco) {
  const fasi = [...f.fasi].sort((a, b) => (a.dal < b.dal ? -1 : 1));
  const u = fasi.at(-1);
  if (u?.sospesa) return { interrotta: true, testo: `⏸ interrotta${u.causa ? ` — ${u.causa}` : ''}`, dose: '', freq: '' };
  const dose = u?.dose || f.dose, freq = u?.freq || f.freq;
  return { interrotta: false, testo: [dose, freq].filter(Boolean).join(' · '), dose, freq };
}

export function DoseOggi({ c, compatta = false }: { c: Comuni; compatta?: boolean }) {
  const { d, esegui, puoScrivere } = c;
  const oggi = oggiIso();
  const voci = d.farmaci.flatMap((f) => previsteIl(f, oggi).map((ora) => ({ f, ora, presa: d.dosi.some((x) => x.farmaco_id === f.id && x.giorno === oggi && x.slot === ora) })))
    .sort((a, b) => (a.ora < b.ora ? -1 : 1));
  if (!voci.length) return null;
  const prese = voci.filter((v) => v.presa).length;
  return (
    <>
      <p className="lead" style={compatta ? { marginTop: 28 } : { marginTop: 0 }}>💊 Medicine di oggi
        <span style={{ fontWeight: 400, fontSize: 12.5, color: 'var(--ink-3)', marginLeft: 8 }}>{prese} di {voci.length} prese</span>
        {compatta && <button className="act" onClick={() => c.vai('cure')}>vedi tutte</button>}</p>
      <div className="box" style={{ padding: 0, overflow: 'hidden' }}><div className="righe" style={{ padding: 0 }}>
        {voci.map(({ f, ora, presa }) => (
          <div key={`${f.id}|${ora}`} className="r" style={{ padding: '8px 14px', alignItems: 'center' }}>
            <span className="w" style={{ minWidth: 48 }}>{ora}</span>
            <span className="m" style={{ opacity: presa ? 0.6 : 1 }}><b>{f.nome}</b><small>{doseCorrente(f).testo}</small></span>
            {puoScrivere
              ? <button className={presa ? 'mini' : 'ghost'} style={presa ? { color: 'var(--buono)', borderColor: 'var(--buono)' } : { fontSize: 13, padding: '6px 14px', minHeight: 36 }}
                  onClick={() => void esegui(presa ? azioni.togliPresa(f.id, oggi, ora) : azioni.presa(f.id, oggi, ora))}
                  aria-pressed={presa}>{presa ? '✓ presa' : 'segna presa'}</button>
              : <span className="z">{presa ? '✓ presa' : 'da prendere'}</span>}
          </div>
        ))}
      </div></div>
    </>
  );
}

export function Cure(c: Comuni) {
  const { d, nuovo, modifica, puoScrivere } = c;
  const prev = dosiPreviste(d.farmaci, 30);
  const prese = d.dosi.filter((x) => !x.slot.startsWith('bisogno') && x.giorno >= giorniIndietro(30)[0]!).length;
  const attivi = d.farmaci.filter((f) => !f.sospeso).sort((a, b) => a.nome.localeCompare(b.nome, 'it'));
  const gruppi = [...new Set(attivi.map((f) => f.trattamento.trim()))].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b, 'it')));
  const sospese = d.farmaci.filter((f) => f.sospeso);
  /* il dettaglio di un farmaco si apre nel pannello, come tutto il resto */
  const scheda = (f: Farmaco) => <Scheda key={f.id} f={f} c={c} aperta={false} apri={() => c.vai('farmaco', f.id)} />;
  return (
    <>
      <DoseOggi c={c} />
      <p className="lead">{prev ? <>Dosi segnate come prese: <b>{Math.min(prese, prev)}</b> di {prev} negli ultimi 30 giorni</> : 'Nessuna dose a orario fisso'}
        {puoScrivere && <button className="act" onClick={() => nuovo('farmaci')}>+ aggiungi</button>}</p>
      {!attivi.length && <p className="empty">Nessuna terapia in corso.</p>}
      {gruppi.map((g) => (
        <div key={g || '_'}>
          {(g || gruppi.length > 1) && <p style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--ink-3)', margin: '16px 0 6px' }}>{g ? `💊 ${g}` : 'Senza trattamento'}</p>}
          {attivi.filter((f) => f.trattamento.trim() === g).map(scheda)}
        </div>
      ))}
      {sospese.length > 0 && <><p className="lead">Non le prende più</p>{sospese.map(scheda)}</>}

      <RegistroDosi c={c} />

      <p className="lead">Apparecchi e ausili{puoScrivere && <button className="act" onClick={() => nuovo('presidi')}>+ aggiungi</button>}</p>
      {d.presidi.length ? d.presidi.map((p) => (
        <div key={p.id} className="med"><div className="r1">
          <div><h3>{p.nome}</h3><p className="pa">{[p.tipo, p.lato].filter(Boolean).join(' · ')}</p></div>
          <div className="dz">{p.fornitore}<small>{[p.dal && `in uso dal ${corto(p.dal)}`, p.garanzia && `garanzia fino al ${corto(p.garanzia)}`].filter(Boolean).join(' · ')}</small></div>
          <div className="sc">{p.note}</div>
          {puoScrivere && <button className="icon" onClick={() => modifica('presidi', p.id)}>modifica</button>}
        </div></div>
      )) : <p className="empty">Niente qui. Vanno messi apparecchio acustico, occhiali, protesi, deambulatore: con fornitore, garanzia e manutenzione.</p>}
    </>
  );
}

/** Il farmaco nel pannello dei dettagli: la stessa scheda, già aperta, senza la freccia. */
export function FarmacoPagina({ f, c }: { f: Farmaco; c: Comuni }) {
  return <div className="fcard-pannello"><Scheda f={f} c={c} aperta apri={() => undefined} nelPannello /></div>;
}

function Scheda({ f, c, aperta, apri, nelPannello }: { f: Farmaco; c: Comuni; aperta: boolean; apri: () => void; nelPannello?: boolean }) {
  const { d, aree, modifica, esegui, puoScrivere } = c;
  const r = residuo(f, d.dosi), aut = autonomia(f, d.dosi);
  const bassa = !f.sospeso && aut !== null && aut <= 7;
  const cur = doseCorrente(f);
  const sotto = [cur.testo, f.perche].filter(Boolean).join(' — ');
  const origine = f.origine_id ? d.eventi.find((e) => e.id === f.origine_id) : null;
  const fisso = f.orari.length > 0;
  const dl: [string, string][] = [];
  if (f.perche) dl.push(['A cosa serve', f.perche]);
  if (!cur.interrotta && cur.dose) dl.push(['Dose attuale', cur.dose]);
  if (!cur.interrotta && cur.freq) dl.push(['Frequenza', cur.freq]);
  if (f.dose && f.dose !== cur.dose) dl.push(['Dose iniziale', f.dose]);
  if (f.nota) dl.push(['Come prenderla', f.nota]);
  if (f.principio) dl.push(['Principio attivo', f.principio]);
  if (f.dal) dl.push(['Dal', corto(f.dal)]);
  if (fisso) dl.push(['Orari fissi', `${f.orari.join(', ')}${f.sett ? ` · ${f.sett}` : ''}`]);
  if (origine) dl.push(['Visita di origine', `${corto(origine.data)} — ${origine.tit}`]);
  if (f.trattamento) dl.push(['Gruppo di cura', f.trattamento]);
  if (f.fine) dl.push(['Fine programmata', corto(f.fine)]);
  const pct = aut === null ? 100 : Math.max(4, Math.min(100, Math.round((aut / 30) * 100)));
  const usi = d.dosi.filter((x) => x.farmaco_id === f.id && x.giorno >= giorniIndietro(30)[0]!).length;
  const fasi = [...f.fasi].sort((a, b) => (a.dal < b.dal ? -1 : 1));
  return (
    <div className={`fcard${f.sospeso ? ' sosp' : ''}`}>
      <button type="button" className="fcard-head" onClick={apri} aria-expanded={nelPannello ? undefined : aperta} disabled={nelPannello} style={{ width: '100%', textAlign: 'left' }}>
        <div className="fcard-ico">{f.aree[0] ? aree.icona(f.aree[0]) : '💊'}</div>
        <div className="fcard-main"><h3>{f.nome}</h3>{sotto && <div className="fcard-sub">{sotto}</div>}</div>
        {f.sospeso ? <span className="fcard-bdg" style={{ background: 'var(--line-soft)', color: 'var(--ink-3)' }}>sospesa</span>
          : bassa && <span className="fcard-bdg" style={{ background: 'var(--male-bg)', color: 'var(--male)' }}>scorta bassa</span>}
        {nelPannello ? null : <span className="fcard-chev">›</span>}
      </button>
      {aperta && (
        <div className="fcard-body">
          {dl.length > 0 && <dl className="fcard-dl">{dl.map(([t, v]) => <div key={t}><dt>{t}</dt><dd>{v}</dd></div>)}</dl>}
          {!f.sospeso && <PerQualeDiagnosi f={f} c={c} />}
          {fasi.length > 0 && (
            <div style={{ margin: '2px 0 12px' }}>
              <p style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.05em', color: 'var(--ink-3)', marginBottom: 6 }}>Percorso della dose</p>
              {[{ dal: f.dal, dose: f.dose, freq: f.freq, sospesa: false, causa: '', id: 'inizio' }, ...fasi].map((p) => (
                <p key={p.id} style={{ fontSize: 13, color: 'var(--ink-2)', margin: '2px 0' }}><b>{p.dal ? corto(p.dal) : '—'}</b> · {p.sospesa ? `⏸ interrotta${p.causa ? ` (${p.causa})` : ''}` : [p.dose, p.freq].filter(Boolean).join(' · ')}</p>
              ))}
            </div>
          )}
          {f.sospeso ? <p style={{ fontSize: 13, color: 'var(--ink-3)', marginBottom: 10 }}>Sospesa il {corto(f.sospeso.data)}{f.sospeso.motivo && ` · Motivo: ${f.sospeso.motivo}`}</p>
            : r !== null && (
              <div style={{ marginBottom: 12 }}>
                <div className="bar"><i className={bassa ? 'bad' : aut !== null && aut <= 14 ? 'warn' : ''} style={{ width: `${pct}%` }} /></div>
                <p className={`sc${bassa ? ' bad' : ''}`}><b>{r}</b> {f.unita}{aut !== null && ` — bastano ${aut} giorni${bassa ? ', da comprare' : ''}`}
                  <span style={{ color: 'var(--ink-3)' }}> (contate il {corto(f.scorta_data)})</span></p>
              </div>
            )}
          {!f.sospeso && !fisso && <p style={{ fontSize: 13, color: 'var(--ink-2)', margin: '0 0 10px' }}>Usata <b>{usi}</b> volte nell'ultimo mese</p>}
          <div className="fcard-acts">
            {puoScrivere && !f.sospeso && !fisso && (
              <button className="mini" onClick={() => void esegui(azioni.presa(f.id, oggiIso(), `bisogno${Date.now()}`))}>+ segna assunzione</button>
            )}
            {puoScrivere && <button className="ghost" style={{ fontSize: 12.5, padding: '3px 14px' }} onClick={() => modifica('farmaci', f.id)}>✏ modifica</button>}
          </div>
        </div>
      )}
    </div>
  );
}

/** Chi ha segnato cosa: le ultime dosi registrate, con chi e quando (vecchia app: registro in Cure). */
function RegistroDosi({ c }: { c: Comuni }) {
  const { d, nomi } = c;
  const nome = new Map(d.farmaci.map((f) => [f.id, f.nome]));
  const ultime = [...d.dosi].sort((a, b) => (a.quando < b.quando ? 1 : -1)).slice(0, 12);
  if (!ultime.length) return null;
  return (
    <>
      <p className="lead">Chi ha segnato cosa</p>
      <div className="log">
        {ultime.map((x) => (
          <div key={`${x.farmaco_id}|${x.giorno}|${x.slot}`}>
            <span className="dd">{corto(x.giorno)} · {new Date(x.quando).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</span>
            <span className="ff">{nome.get(x.farmaco_id) ?? 'medicina eliminata'} <span className="tag">{x.slot.startsWith('bisogno') ? 'al bisogno' : x.slot}</span></span>
            <span className="cc">{nomi.get(x.chi) ?? 'un familiare'}</span>
          </div>
        ))}
      </div>
    </>
  );
}
