/*
 * Il pannello di una visita o di un esame DA FARE, pensato per chi apre e non sa niente:
 *   testata a banda (colore, icona, titolo, stato in un'etichetta)
 *   → la linea delle fasi (ricetta → prenotato → fatto → esito)
 *   → «quando e dove» (giorno grande, ora, posto, mappa, telefono)
 *   → «Adesso»: una frase e UN pulsante, secondo la fase
 *   → da sapere (preparazione, da portare da spuntare, perche', chi accompagna, ricetta, costo)
 *   → poi, collegato a, documenti
 *   → dettagli chiusi (passaggi per esteso, aree, comandi di modifica).
 * Vedi doc 10 (mappatura dei pannelli), sezione 2a. Regola 5: solo organizzazione.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import type { Evento, Impegno } from '@quadro/shared';
import { TIPI_EVENTO, corto, fraQuanto, gg, oggiIso } from './comuni';
import { azioni } from './dati';
import type { Comuni } from './Quadro';
import type { Banda } from './Pannello';
import { FoglioBasso } from './Telefono';
import { esitoAtteso, testoAttesa } from './Esito';
import { Passaggi, limitePriorita } from './Passaggi';
import { FoglioFatto, ics } from './Agenda';
import { CollegatoA } from './Legami';
import { LinkDoc } from './Documenti';
import { coloreDi, iconaDi, nomeDi, percorsi, percorsoDi } from './Percorsi';

export const TIPI_SCHEDA = ['visita', 'esame', 'imaging'];

const giorno = (x: string, anno = false) => new Date(`${x.slice(0, 10)}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', ...(anno ? { year: 'numeric' } : {}) });
const quest = (x: string) => new Date(`${x}T12:00:00`).getFullYear() === new Date().getFullYear();

type Fase = 'ricetta' | 'prenotare' | 'prenotato' | 'domani' | 'oggi' | 'ritardo' | 'esito' | 'fatto';

/** In che fase e' l'impegno, detto come lo direbbe una persona. */
export function faseImpegno(s: Impegno, d: Comuni['d']): { fase: Fase; chip: NonNullable<Banda['chip']>; ev: Evento | null } {
  const ev = s.evento_id ? d.eventi.find((e) => e.id === s.evento_id) ?? null : null;
  if (s.fatto && ev && s.tipo === 'visita' && !(ev.testo.trim() || d.eventi.some((x) => x.origine_id === ev.id || x.anche_da.includes(ev.id)) || d.agenda.some((x) => x.origine_id === ev.id)))
    return { fase: 'fatto', chip: { t: 'Cosa ha detto?', cl: 'attesa' }, ev };
  if (s.fatto) return ev && esitoAtteso(ev, d) ? { fase: 'esito', chip: { t: "Aspetta l'esito", cl: 'esito' }, ev } : { fase: 'fatto', chip: { t: 'Fatto', cl: 'ok' }, ev };
  if (s.passaggi.some((p) => p.chiave === 'impegnativa' && p.stato === 'da_fare')) return { fase: 'ricetta', chip: { t: 'Serve la ricetta', cl: 'attesa' }, ev };
  if (!s.data) return s.entro && s.entro < oggiIso() ? { fase: 'prenotare', chip: { t: 'Da prenotare, in ritardo', cl: 'tardi' }, ev } : { fase: 'prenotare', chip: { t: 'Da prenotare', cl: 'attesa' }, ev };
  const g = gg(s.data);
  if (g < 0) return { fase: 'ritardo', chip: { t: 'Fatto?', cl: 'tardi' }, ev };
  if (g === 0) return { fase: 'oggi', chip: { t: 'Oggi', cl: 'attesa' }, ev };
  if (g === 1) return { fase: 'domani', chip: { t: 'Domani', cl: 'attesa' }, ev };
  return { fase: 'prenotato', chip: { t: 'Prenotato', cl: 'ok' }, ev };
}

/** La testata del pannello per un impegno: banda nel colore del percorso (o del tipo). */
export function bandaImpegno(s: Impegno, c: Comuni): { titolo: string; sotto: string; banda: Banda } {
  const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!;
  const p = s.origine_id ? percorsoDi(percorsi(c.d)).get(s.origine_id) : undefined;
  const { chip } = faseImpegno(s, c.d);
  const cosa = s.fatto ? t.eti : `${t.eti} da fare`;
  return { titolo: s.tit, sotto: cosa,
    banda: { colore: p ? coloreDi(p, c) : t.colore, icona: p ? iconaDi(p, c) : t.icona, chip } };
}

function Riga({ ico, tit, sotto, dopo, onClick, cl }: { ico: string; tit: ReactNode; sotto?: ReactNode; dopo?: ReactNode; onClick?: () => void; cl?: string }) {
  const dentro = <><i aria-hidden="true">{ico}</i><span><b>{tit}</b>{sotto && <span className="im-s">{sotto}</span>}</span>{dopo ?? (onClick ? <em aria-hidden="true">›</em> : <span />)}</>;
  return onClick ? <button type="button" className={`im-r${cl ? ` ${cl}` : ''}`} onClick={onClick}>{dentro}</button> : <div className={`im-r${cl ? ` ${cl}` : ''}`}>{dentro}</div>;
}

export function SchedaImpegno({ s, c, chiudiFoglio }: { s: Impegno; c: Comuni; chiudiFoglio: () => void }) {
  const { d, esegui, modifica, puoScrivere, vai } = c;
  const [prenota, setPrenota] = useState(false);
  const [fatto, setFatto] = useState(false);
  const t = TIPI_EVENTO[s.tipo] ?? TIPI_EVENTO.altro!;
  const { fase, ev } = faseImpegno(s, d);
  const medico = s.medico_id ? d.medici.find((m) => m.id === s.medico_id) : undefined;
  const telefono = s.telefono || medico?.struttura_tel || '';
  const indirizzo = s.indirizzo || medico?.struttura_indirizzo || medico?.indirizzo || '';
  const origine = s.origine_id ? d.eventi.find((e) => e.id === s.origine_id) : undefined;
  const chiDiOrigine = origine?.medico_id ? d.medici.find((m) => m.id === origine.medico_id)?.nome : origine?.chi;
  const p = s.origine_id ? percorsoDi(percorsi(d)).get(s.origine_id) : undefined;
  const serve = s.per_id ? d.agenda.find((x) => x.id === s.per_id) : undefined;
  const prima = d.agenda.filter((x) => x.per_id === s.id);
  const att = ev ? esitoAtteso(ev, d) : null;
  const conEsito = s.tipo !== 'visita';
  const lim = limitePriorita(s);

  /* la linea delle fasi: TUTTI i passi fino in fondo, e ognuno si tocca per farlo */
  const haRicetta = s.passaggi.some((x) => x.chiave === 'impegnativa' && x.stato !== 'saltato');
  const ricetta = () => { const x = s.passaggi.find((q) => q.chiave === 'impegnativa'); if (x) void esegui(azioni.passaggio(x.id, { stato: 'fatto' })); };
  const scritto = Boolean(ev && (ev.testo.trim() || d.eventi.some((x) => x.origine_id === ev.id || x.anche_da.includes(ev.id)) || d.agenda.some((x) => x.origine_id === ev.id)));
  type Passo = { n: string; st: 'ok' | 'ora' | ''; fai?: () => void; aiuto: string };
  const passi: Passo[] = [
    ...(haRicetta ? [{ n: 'Ricetta', st: fase === 'ricetta' ? 'ora' : 'ok', fai: fase === 'ricetta' ? ricetta : undefined, aiuto: "l'impegnativa del medico" } as Passo] : []),
    { n: 'Prenotato', st: fase === 'prenotare' ? 'ora' : fase === 'ricetta' ? '' : 'ok', fai: !s.fatto ? () => setPrenota(true) : undefined, aiuto: s.data ? 'cambia giorno o ora' : 'segna giorno e ora' },
    { n: s.tipo === 'visita' ? 'Visita fatta' : 'Esame fatto', st: s.fatto ? 'ok' : ['prenotato', 'domani', 'oggi', 'ritardo'].includes(fase) ? 'ora' : '',
      fai: !s.fatto ? () => setFatto(true) : ev ? () => vai('storia', ev.id) : undefined, aiuto: s.fatto ? 'apri' : 'segnalo quando è fatto' },
    ...(conEsito
      ? [{ n: 'Esito', st: fase === 'fatto' ? 'ok' : fase === 'esito' ? 'ora' : '', fai: ev ? () => modifica('eventi', ev.id) : undefined, aiuto: 'carica il referto' } as Passo]
      : [{ n: 'Cosa ha detto', st: scritto ? 'ok' : s.fatto ? 'ora' : '', fai: ev ? () => modifica('prescrizioni', ev.id) : undefined, aiuto: 'esami, medicine, controlli' } as Passo]),
  ];

  /* «Adesso»: una frase e un pulsante; sempre anche «è già fatto?» se il giorno non e' ancora arrivato */
  const ora = s.ora ? ` alle ${s.ora}` : '';
  const giaFatto: [string, () => void] = [s.tipo === 'visita' ? '✓ la visita è già stata fatta' : '✓ l\'esame è già stato fatto', () => setFatto(true)];
  const adesso: { cl: string; tit: string; nota?: string; btn?: [string, () => void]; altri?: [string, () => void][] } | null =
    fase === 'ricetta' ? { cl: 'ambra', tit: 'Serve la ricetta del medico', nota: "l'impegnativa: senza, non si può prenotare. Di solito la fa il medico di base.", btn: ['📝 Ho la ricetta', ricetta] }
    : fase === 'prenotare' ? { cl: s.entro && s.entro < oggiIso() ? 'rosso' : 'ambra',
      tit: s.entro ? `Da prenotare entro ${giorno(s.entro, !quest(s.entro))}` : 'Da prenotare',
      nota: s.priorita ? `priorità ${s.priorita} sulla ricetta${lim ? `: va fatto entro il ${corto(lim)}` : ''}` : s.canale === 'privato' ? 'privatamente: chiama il centro' : 'al CUP, in farmacia o dal centro',
      btn: ['📌 Ho prenotato', () => setPrenota(true)], altri: [giaFatto] }
    : fase === 'prenotato' ? { cl: 'verde', tit: `È prenotato: ${fraQuanto(s.data)}`, nota: `mettilo nel calendario del telefono, così arriva il promemoria${s.codice ? ` · codice ${s.codice}` : ''}`,
      btn: ['📅 Aggiungi al calendario del telefono', () => ics(s)], altri: [giaFatto, ['cambia giorno o ora', () => setPrenota(true)]] }
    : fase === 'domani' ? { cl: 'ambra', tit: `Domani${ora}: prepararsi`, nota: s.preparazione ? 'guarda la preparazione e cosa portare qui sotto' : 'guarda cosa portare qui sotto',
      btn: ['📅 Aggiungi al calendario del telefono', () => ics(s)], altri: [giaFatto] }
    : fase === 'oggi' ? { cl: 'ambra', tit: `Oggi${ora}`, nota: 'quando è fatto, segnalo qui', btn: [s.tipo === 'visita' ? '✓ La visita è fatta' : '✓ L\'esame è fatto', () => setFatto(true)] }
    : fase === 'ritardo' ? { cl: 'rosso', tit: `Era ${giorno(s.data!)}: com'è andata?`, nota: 'se è stato fatto, segnalo; se è saltato, sposta la data',
      btn: ['✓ Sì, è stato fatto', () => setFatto(true)], altri: [['sposta la data', () => setPrenota(true)]] }
    : fase === 'esito' && att ? { cl: att.ritardo ? 'rosso' : 'ambra', tit: 'Esito da ricevere', nota: testoAttesa(att), btn: ['📄 Carica il referto', () => modifica('eventi', ev!.id)],
      altri: [["arrivato, niente da caricare", () => void esegui(azioni.esito(d.profilo.id, ev!.id, 'ricevuto'))]] }
    : ev && !conEsito && !scritto ? { cl: 'ambra', tit: `Visita fatta ${giorno(ev.data, !quest(ev.data))}: cosa ha detto il medico?`,
      nota: 'scrivi gli esami, le medicine e i controlli che ha chiesto: diventano i prossimi passi', btn: ['✍ Scrivi cosa ha detto il medico', () => modifica('prescrizioni', ev.id)] }
    : ev ? { cl: 'verde', tit: `Fatto ${giorno(ev.data, !quest(ev.data))}`, nota: conEsito ? "c'è l'esito: lo trovi nell'esame" : 'i prossimi passi sono nel percorso', btn: [conEsito ? "📄 Apri l'esame" : '📄 Apri la visita', () => vai('storia', ev.id)] }
    : { cl: 'verde', tit: 'Fatto' };

  /* da portare: una riga per cosa, «✓ » davanti = gia' preso */
  const righePorta = s.porta.split(/\n|;|,(?![^(]*\))/).map((x) => x.trim()).filter(Boolean);
  const spunta = (i: number) => {
    const nuove = righePorta.map((x, j) => (j !== i ? x : x.startsWith('✓ ') ? x.slice(2) : `✓ ${x}`));
    void esegui(azioni.modifica('agenda', s.id, { porta: nuove.join('\n') }));
  };
  const nreScaduta = s.nre_scade ? s.nre_scade < oggiIso() : false;

  return (
    <div className="im" style={{ ['--t' as string]: t.colore }}>
      <ol className="im-fasi" aria-label="A che punto è">
        {passi.map((x) => <li key={x.n} className={x.st}>
          <button type="button" disabled={!puoScrivere || !x.fai} onClick={x.fai} title={x.aiuto}><i aria-hidden="true">{x.st === 'ok' ? '✓' : ''}</i>{x.n}</button></li>)}
      </ol>

      {s.data && !s.fatto && (
        <div className="im-quando">
          <span className="im-cal" aria-hidden="true"><small>{new Date(`${s.data}T12:00:00`).toLocaleDateString('it-IT', { month: 'short' })}</small><b>{Number(s.data.slice(8, 10))}</b>
            <span>{new Date(`${s.data}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'short' })}</span></span>
          <span className="im-q">
            <b>{gg(s.data) === 0 ? 'Oggi' : gg(s.data) === 1 ? 'Domani' : giorno(s.data, !quest(s.data))}{ora}</b>
            {s.dove && <span>{s.dove}</span>}
            {(indirizzo || telefono) && <span className="im-q-az">
              {indirizzo && <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(indirizzo)}`} target="_blank" rel="noreferrer">🗺 {indirizzo}</a>}
              {telefono && <a href={`tel:${telefono.replace(/\s/g, '')}`}>☎ {telefono}</a>}</span>}
          </span>
        </div>
      )}

      {adesso && (
        <div className={`im-adesso ${adesso.cl}`}>
          <small>Adesso</small><b>{adesso.tit}</b>{adesso.nota && <span>{adesso.nota}</span>}
          {puoScrivere && adesso.btn && <button type="button" className="im-btn" onClick={adesso.btn[1]}>{adesso.btn[0]}</button>}
          {puoScrivere && adesso.altri?.map(([n, f]) => <button key={n} type="button" className="tf-link im-altro" onClick={f}>{n}</button>)}
        </div>
      )}

      {!s.fatto && (s.preparazione || righePorta.length > 0 || s.note || s.domande || s.accompagna || s.nre || s.codice || s.costo_cent !== null || medico) && (
        <section className="im-sez"><h3>Da sapere</h3>
          {s.preparazione && <Riga ico="🍽️" tit="Preparazione" sotto={s.preparazione} cl="forte" />}
          {righePorta.length > 0 && <div className="im-porta"><span className="im-porta-t">🎒 Da portare</span>
            {righePorta.map((x, i) => { const si = x.startsWith('✓ '); return (
              <button key={i} type="button" className={`im-check${si ? ' si' : ''}`} role="checkbox" aria-checked={si} disabled={!puoScrivere} onClick={() => spunta(i)}>
                <i aria-hidden="true">{si ? '✓' : ''}</i>{si ? x.slice(2) : x}</button>); })}</div>}
          {s.note && <Riga ico="🩺" tit="Perché" sotto={s.note} />}
          {s.domande && <Riga ico="❓" tit="Domande da fare" sotto={s.domande} />}
          {s.accompagna && <Riga ico="🚗" tit="Chi accompagna" sotto={s.accompagna} />}
          {medico && <Riga ico="👨‍⚕️" tit={medico.nome} sotto={[medico.specialita, medico.struttura].filter(Boolean).join(' · ') || undefined}
            dopo={medico.cell || medico.tel ? <a className="im-tel" href={`tel:${(medico.cell || medico.tel).replace(/\s/g, '')}`} onClick={(e) => e.stopPropagation()}>☎</a> : undefined} />}
          {s.nre && <Riga ico="🧾" tit={`Ricetta ${s.nre}`} sotto={s.nre_scade ? <span className={nreScaduta ? 'im-rosso' : undefined}>{nreScaduta ? 'scaduta il' : 'vale fino al'} {corto(s.nre_scade)}</span> : undefined} />}
          {s.codice && <Riga ico="🎫" tit={`Codice prenotazione ${s.codice}`} />}
          {s.costo_cent !== null && <Riga ico="💶" tit={`Costo ${(s.costo_cent / 100).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })}`} sotto={s.canale === 'privato' ? 'privato' : s.canale === 'pubblico' ? 'ticket, servizio pubblico' : undefined} />}
        </section>
      )}

      {conEsito && origine && fase !== 'fatto' && (
        <section className="im-sez"><h3>Poi</h3>
          <Riga ico="↪" tit={`Porta l'esito a ${chiDiOrigine || 'chi l\'ha chiesto'}`} sotto={`l'aveva chiesto in «${origine.tit}» del ${corto(origine.data)}`} />
        </section>
      )}

      {(p || origine || serve || prima.length > 0 || ev) && (
        <section className="im-sez"><h3>Collegato a</h3>
          {p && <Riga ico={iconaDi(p, c)} tit={`Percorso «${nomeDi(p, d)}»`} sotto="tutti i passi, dall'inizio" onClick={() => vai('percorso', p.radice.id)} />}
          {origine && <Riga ico={TIPI_EVENTO[origine.tipo]?.icona ?? '•'} tit={`Prescritto in: ${origine.tit}`} sotto={`${corto(origine.data)}${chiDiOrigine ? ` · ${chiDiOrigine}` : ''}`} onClick={() => vai('storia', origine.id)} />}
          {serve && <Riga ico="📋" tit={`Serve per: ${serve.tit}`} sotto={serve.data ? corto(serve.data) : 'da fissare'} onClick={() => vai('agenda', serve.id)} />}
          {prima.map((x) => <Riga key={x.id} ico="⬅" tit={`Da fare prima: ${x.tit}`} sotto={x.fatto ? 'fatto' : x.data ? corto(x.data) : 'da fissare'} onClick={() => vai('agenda', x.id)} />)}
          {ev && <Riga ico={TIPI_EVENTO[ev.tipo]?.icona ?? '•'} tit={`Registrato: ${ev.tit}`} sotto={corto(ev.data)} onClick={() => vai('storia', ev.id)} />}
        </section>
      )}

      {s.allegati.length > 0 && <section className="im-sez"><h3>Documenti</h3><div className="dt-lista">{s.allegati.map((a) => <LinkDoc key={a.id} a={a} className="dt-doc" />)}</div></section>}

      <details className="im-det">
        <summary>Dettagli e modifiche</summary>
        {(s.passaggi.length > 0 || !s.fatto) && <div className="im-det-sez"><Passaggi s={s} c={c} prenota={() => setPrenota(true)} chiudi={() => setFatto(true)} /></div>}
        <CollegatoA x={{ tipo: 'impegno', id: s.id }} c={c} propri={s.allegati.map((a) => `documento:${a.id}`)} />
        {puoScrivere && <div className="im-det-az">
          <button type="button" className="mini" onClick={() => modifica('agenda', s.id)}>✎ modifica</button>
          {!s.fatto && <button type="button" className="mini" onClick={() => c.nuovo(`foglio:${s.id}`)}>🖨 foglio da portare</button>}
          {!s.fatto && <button type="button" className="mini" onClick={() => c.nuovo(`agenda:per:${s.id}`)}>＋ cosa serve prima</button>}
          {!s.fatto && s.data && <button type="button" className="mini" onClick={() => void esegui(azioni.modifica('agenda', s.id, { data: null }))}>la data non è più valida</button>}
          {s.fatto && <button type="button" className="mini" onClick={() => void esegui(azioni.riapri(s.id))}>riapri</button>}
          <button type="button" className="mini" onClick={chiudiFoglio}>chiudi</button>
        </div>}
      </details>

      {prenota && <FoglioPrenotato s={s} c={c} chiudi={() => setPrenota(false)} />}
      {fatto && <FoglioFatto s={s} c={c} chiudi={() => setFatto(false)} />}
    </div>
  );
}

/** «Ho prenotato»: giorno, ora, dove e codice in un foglio solo. */
function FoglioPrenotato({ s, c, chiudi }: { s: Impegno; c: Comuni; chiudi: () => void }) {
  const [errore, setErrore] = useState<string>();
  async function salva(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const data = String(f.get('data') ?? ''), ora = String(f.get('ora') ?? '');
    if (!data) { setErrore('Serve il giorno'); return; }
    const extra = { dove: String(f.get('dove') ?? '').trim(), codice: String(f.get('codice') ?? '').trim() };
    await c.esegui(azioni.fissa(s.id, data, ora));
    if (extra.dove !== s.dove || extra.codice !== s.codice) await c.esegui(azioni.modifica('agenda', s.id, extra));
    chiudi();
  }
  return (
    <FoglioBasso titolo="Ho prenotato" chiudi={chiudi}>
      <form className="im-form" onSubmit={(e) => void salva(e)}>
        <p className="tf-foglio-sotto"><b>{s.tit}</b></p>
        <label>Che giorno<input type="date" name="data" defaultValue={s.data ?? ''} required /></label>
        <label>A che ora<input type="time" name="ora" defaultValue={s.ora} /></label>
        <label>Dove<input name="dove" defaultValue={s.dove} placeholder="es. Centro cardiologico Verdi" /></label>
        <label>Codice della prenotazione<input name="codice" defaultValue={s.codice} placeholder="facoltativo" /></label>
        {errore && <p className="err">{errore}</p>}
        <button className="im-btn">Salva</button>
      </form>
    </FoglioBasso>
  );
}
