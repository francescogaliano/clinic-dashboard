/*
 * Oggi: a colpo d'occhio cosa succede, cosa fare e cosa serve (mockup approvato il 12/12/2026,
 * canvas «Quadro: il foglio del passo sul binario», quinta proposta).
 * Dall'alto: tre numeri grandi (16/12: la frase lunga non c'è più); la linea del tempo a fermate, con il calendario del mese che si
 * apre; la scheda di una cosa alla volta con le 5 W (cosa, quando, dove, chi, perché) e cosa serve;
 * le medicine della giornata; il riepilogo per il medico e il quadro clinico.
 * Colori come sul binario: rosso = in ritardo, giallo = oggi, tratteggiato nel colore del tipo = in
 * programma, verde = fatto. Niente giudizi sui valori (regola 5).
 */
import { CartePassata } from './Passata';
import { CarteDaScrivere, nomeDiagnosi } from './DaScrivere';
import { DomandeMedico } from './QuadroClinico';
import { inBreve } from './cartellina';
import { useMenuCosa } from './MenuCosa';
import { SegueInOggi } from './Segue';
import { TondoMedico, areaMedico } from './Medico';
import { CalendarioMese } from './Mese';
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import type { Farmaco, Impegno } from '@quadro/shared';
import { TIPI_EVENTO, corto, gg, oggiIso, delEv, ilEv, siPrenota } from './comuni';
import { azioni } from './dati';
import { autonomia, comeIl, comeSiPrende, doseAllOra, doseIl, icoCura, inRitardo, paroleCura, previsteIl, quanteFatte, residuo } from './scorte';
import { titoloDoc } from './Documenti';
import { ORIZZONTE, inFila, type Cosa, type Stato } from './oggi';
import type { Comuni } from './Quadro';
import { TerapieInOggi } from './Terapia';

type Props = Comuni & { fatto: (id: string) => void };

const COL_STATO: Record<Stato, string> = { ritardo: 'var(--male)', oggi: 'var(--terapia)', poi: 'var(--ink-2)' };
const giorno = (iso: string) => new Date(`${iso}T00:00:00`);
const breve = (iso: string) => giorno(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }).replace('.', '');
const lungo = (iso: string) => giorno(iso).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
/* i tipi che si fanno andando da qualche parte: lì «chi va» e «cosa portare» servono */
const FUORI = new Set(['visita', 'esame', 'imaging', 'vaccino', 'certificato']);
/* la parola corta sotto ogni fermata */
const PAROLA: Record<string, string> = { visita: 'visita', esame: 'esame', imaging: 'imaging', terapia: 'cura', nota: 'nota', certificato: 'certificato', vaccino: 'vaccino', sentire: 'telefonata', altro: 'promemoria' };

export function Oggi(props: Props) {
  const { d, vai, fatto } = props;
  const oggi = oggiIso();
  const dosi = useMemo(() => d.farmaci.flatMap((f) => previsteIl(f, oggi, d.farmaci).map((ora) => ({
    f, ora, presa: d.dosi.some((x) => x.farmaco_id === f.id && x.giorno === oggi && x.slot === ora),
  }))).sort((a, b) => a.ora.localeCompare(b.ora)), [d, oggi]);
  const cose = useMemo(() => inFila(d.agenda.map((s) => ({ id: s.id, data: s.data, entro: s.entro, ora: s.ora, fatto: s.fatto })),
    dosi.map((x) => ({ farmaco: x.f.id, ora: x.ora, presa: x.presa })), oggi), [d, dosi, oggi]);
  const [scelta, setScelta] = useState<string | null>(null);
  const [cal, setCal] = useState(false);
  /* 16/12/2026: le medicine di oggi stanno chiuse in una riga; toccando si apre il riquadro di sempre */
  const [med, setMed] = useState(false);
  /* la cosa scelta sparisce (fatta, presa): si passa alla prima */
  const i = Math.max(0, cose.findIndex((x) => x.k === scelta));
  const cosa = cose[i];
  useEffect(() => { if (scelta && !cose.some((x) => x.k === scelta)) setScelta(null); }, [cose, scelta]);

  const nRitardo = cose.filter((x) => x.stato === 'ritardo').length;
  const impOggi = cose.filter((x) => x.tipo === 'impegno' && x.stato === 'oggi').length;
  const dosiDaPrendere = dosi.filter((x) => !x.presa).length;
  const fra30 = cose.filter((x) => x.stato === 'poi' && gg(x.quando) <= 30).length;

  /* avvisi che non sono cose da fare ma vanno visti: allergie, documenti in scadenza, date sbagliate */
  const allergie = d.profilo.allergie && !/nessun/i.test(d.profilo.allergie) ? d.profilo.allergie : '';
  const scadono = d.documenti.filter((x) => x.valido_fino && gg(x.valido_fino) <= 30);
  const futuri = d.eventi.filter((e) => e.data > oggi);

  /* scegliere una cosa (dalla linea, dal calendario, dai numeri) porta alla sua scheda e la fa lampeggiare:
     altrimenti si tocca e sembra che non succeda niente */
  const vaiAScheda = (id: string) => setTimeout(() => {
    const el = document.getElementById(id); if (!el) return;
    /* la testata della scheda subito sotto la testata fissa della pagina */
    const sotto = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
    window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - sotto - 10, behavior: 'smooth' });
    el.classList.remove('lampo'); void el.offsetWidth; el.classList.add('lampo');
  }, 60);
  const scegli = (k: string) => { setScelta(k); vaiAScheda('og-scheda'); };
  const primaDi = (st: Stato, filtro?: (x: Cosa) => boolean) => cose.find((x) => x.stato === st && (!filtro || filtro(x)));
  const tocca = (quale: 'ritardo' | 'oggi' | 'poi') => {
    const x = quale === 'oggi' ? primaDi('oggi', (y) => y.tipo === 'impegno') ?? primaDi('oggi') : quale === 'poi' ? primaDi('poi') : primaDi('ritardo');
    if (quale === 'oggi' && !impOggi && dosiDaPrendere) { setMed(true); vaiAScheda('og-medicine'); return; }
    if (quale === 'poi') setCal(true);
    if (x) scegli(x.k);
  };
  return (
    <div className="og">
      <div className="og-testa">
        <div className="og-eti">{lungo(oggi)} · {d.profilo.nome || ''}</div>
        {/* 16/12/2026 (canvas NO1): al posto della frase lunga, tre numeri grandi da toccare */}
        <div className="og-num og-num-tre">
          <button type="button" className={nRitardo ? 'rit' : ''} disabled={!nRitardo} onClick={() => tocca('ritardo')}><b style={{ color: 'var(--male)' }}>{nRitardo}</b><span>in ritardo</span></button>
          <button type="button" disabled={!(impOggi + dosiDaPrendere)} onClick={() => tocca('oggi')}><b style={{ color: 'var(--terapia)' }}>{impOggi + dosiDaPrendere}</b><span>oggi</span></button>
          <button type="button" disabled={!fra30} onClick={() => tocca('poi')}><b>{fra30}</b><span>nei prossimi 30 giorni</span></button>
        </div>
      </div>

      <SegueInOggi c={props} />
      <QuadroInCima {...props} />
      <CarteDaScrivere c={props} />
      <CartePassata c={props} />
      <TerapieInOggi c={props} />

      {(allergie || scadono.length > 0) && (
        <div className="alrt">
          {allergie && <div><b>Allergie:</b> {allergie}</div>}
          {scadono.map((x) => <div key={x.id}><b>{titoloDoc(x)}</b> {gg(x.valido_fino) < 0 ? `scaduto il ${corto(x.valido_fino)}` : `scade il ${corto(x.valido_fino)}`}</div>)}
        </div>
      )}
      {futuri.map((e) => (
        <button key={e.id} type="button" className="coda-avviso futuro" onClick={() => vai('storia', e.id)}>
          <span aria-hidden="true">⚠</span>
          <span className="t"><b>{e.tit || TIPI_EVENTO[e.tipo]?.eti} · segnato fatto, ma la data è {ilEv(e)}</b>
            <small>aprilo: se è ancora da fare, spostalo in agenda; se è già fatto, correggi la data</small></span>
          <span className="vai" aria-hidden="true">›</span>
        </button>))}

      {cose.length === 0 ? (
        <section className="og-box"><p className="empty">Niente in programma nei prossimi {ORIZZONTE} giorni. Aggiungi visite, esami o promemoria dal ＋.</p></section>
      ) : <>
        <section className="og-box og-quando" aria-label="Le cose da fare">
          <div className="og-q-tit"><b>Le cose da fare</b><small>{cose.length} · tocca un giorno</small></div>
          <Linea cose={cose.slice(0, 6)} scelta={cosa?.k} scegli={scegli} c={props} />
          <div className="og-leg">
            <span><i className="og-pal-mini" style={{ borderColor: 'var(--male)', background: 'var(--male-bg)' }} />in ritardo</span>
            <span><i className="og-pal-mini" style={{ borderColor: 'var(--terapia)', borderWidth: 2.5 }} />oggi</span>
            <span><i className="og-pal-mini" style={{ borderStyle: 'dashed', borderColor: 'var(--ink-2)' }} />in programma</span>
          </div>
          <button type="button" className="og-cal-apri" aria-expanded={cal} onClick={() => setCal(!cal)}>
            <span style={{ flex: 1 }}>{cal ? 'Chiudi il calendario' : 'Apri il calendario: tocca un giorno per vedere cosa c’è'}</span>
            <span aria-hidden="true" style={{ transform: cal ? 'rotate(180deg)' : undefined }}>▾</span>
          </button>
          {cal && <CalendarioMese c={props} compatto />}
        </section>
        {/* la freccia lega il giorno scelto alla scheda sotto (canvas NO1) */}
        {cosa && i < 6 && <div className="og-freccia" aria-hidden="true"><i style={{ borderBottomColor: cosa.stato === 'poi' ? TIPI_EVENTO[aspetto(cosa, props).tipo]?.colore ?? 'var(--ink-2)' : COL_STATO[cosa.stato], left: `calc(13px + (100% - 26px) * ${(Math.min(6, cose.length) === 1 ? 50 : 8 + (i * 84) / (Math.min(6, cose.length) - 1)) / 100} - 11px)` }} /></div>}

        {cosa && <Scheda key={cosa.k} cosa={cosa} pos={i} n={cose.length} c={props} fatto={fatto}
          prima={() => setScelta(cose[(i + cose.length - 1) % cose.length]!.k)} dopo={() => setScelta(cose[(i + 1) % cose.length]!.k)} />}
      </>}

      {med ? <Medicine {...props} dosi={dosi} chiudi={() => setMed(false)} />
        : (dosi.length > 0 || d.farmaci.some((f) => !f.sospeso)) && (
          <button type="button" id="og-medicine" className="og-box og-med-riga" onClick={() => setMed(true)} aria-expanded={false}>
            <span className="og-med-ico" aria-hidden="true">💊</span>
            <span className="og-med-rt"><b>Medicine di oggi</b>
              <small>{dosi.length ? `${dosi.filter((x) => x.presa).length} ${quanteFatte(dosi.filter((x) => x.presa).length, dosi.map((x) => x.f))} su ${dosi.length} · ` : ''}tocca per aprire</small></span>
            <span aria-hidden="true" className="og-q-vai">›</span>
          </button>)}

    </div>
  );
}

/* ---- il quadro clinico, subito sotto la frase: i pallini delle aree e i nomi delle diagnosi */
function QuadroInCima({ d, aree, vai }: Props) {
  const inCorso = d.condizioni.filter((p) => p.stato !== 'risolto');
  const areeQui = aree.tutte.filter((a) => inCorso.some((p) => p.area === a.id)).slice(0, 4);
  return (
    <button type="button" className="og-quadro og-quadro-sfuma" onClick={() => vai('quadro')} aria-label="Apri il quadro clinico">
      {areeQui.length > 0 && <span className="og-q-pal" aria-hidden="true">{areeQui.map((a) => <i key={a.id} style={{ boxShadow: `inset 0 0 0 2px ${a.colore}, 0 0 0 2px var(--panel)` }}>{aree.icona(a.id)}</i>)}</span>}
      <span className="og-q-t"><b>Quadro clinico</b>
        <small>{inCorso.length ? inCorso.map(nomeDiagnosi).map((x) => x.charAt(0).toLowerCase() + x.slice(1)).join(' · ') : 'nessuna diagnosi registrata · riepilogo per il medico'}</small></span>
      <span aria-hidden="true" className="og-q-vai">›</span>
    </button>
  );
}

/* ---- come si disegna una cosa: icona e colore del tipo (come i pallini del binario) */
function aspetto(x: Cosa, c: Comuni): { ico: string; tipo: string; tit: string; eti: string } {
  if (x.tipo === 'dose') {
    const f = c.d.farmaci.find((y) => y.id === x.farmaco);
    return { ico: f?.aree[0] ? c.aree.icona(f.aree[0]) : f ? icoCura(f) : '💊', tipo: 'terapia', tit: f?.nome ?? 'Medicina', eti: 'medicina' };
  }
  const s = c.d.agenda.find((y) => y.id === x.id);
  const area = s?.aree[0];
  return { ico: area ? c.aree.icona(area) : TIPI_EVENTO[s?.tipo ?? '']?.icona ?? '📌', tipo: s?.tipo ?? 'altro', tit: s?.tit ?? '', eti: PAROLA[s?.tipo ?? ''] ?? 'promemoria' };
}
function stilePallino(x: Cosa, tipo: string, scelto: boolean): CSSProperties {
  const col = x.stato === 'poi' ? TIPI_EVENTO[tipo]?.colore ?? 'var(--nota)' : COL_STATO[x.stato];
  return {
    borderStyle: x.stato === 'poi' ? 'dashed' : 'solid', borderColor: col, borderWidth: x.stato === 'oggi' ? 2.5 : 2,
    background: x.stato === 'ritardo' ? 'var(--male-bg)' : 'var(--paper)',
    boxShadow: scelto ? `0 0 0 3px var(--panel), 0 0 0 5px ${col}` : '0 0 0 3px var(--panel)',
  };
}
const quandoBreve = (x: Cosa) => (x.stato === 'oggi' ? 'oggi' : breve(x.quando));

function Linea({ cose, scelta, scegli, c }: { cose: Cosa[]; scelta?: string; scegli: (k: string) => void; c: Comuni }) {
  const n = cose.length;
  const pos = (k: number) => (n === 1 ? 50 : 8 + (k * 84) / (n - 1));
  const ultimoRitardo = cose.map((x) => x.stato).lastIndexOf('ritardo');
  const primoOggi = cose.findIndex((x) => x.stato !== 'ritardo');
  const premuto = useMenuCosa(c);
  return (
    <>
    <div className="og-linea">
      {ultimoRitardo >= 0 && <i className="og-tratto rit" style={{ left: `${pos(0)}%`, width: `${pos(primoOggi < 0 ? ultimoRitardo : primoOggi) - pos(0)}%` }} />}
      <i className="og-tratto poi" style={{ left: `${pos(Math.max(0, primoOggi))}%`, right: `${100 - pos(n - 1)}%` }} />
      {cose.map((x, k) => {
        const a = aspetto(x, c), sc = x.k === scelta;
        return (
          <button key={x.k} type="button" className="og-fermata" style={{ left: `${pos(k)}%` }} aria-pressed={sc}
            aria-label={`${quandoBreve(x)}: ${a.tit}`} {...(x.tipo === 'impegno' ? premuto.gesti({ tipo: 'impegno', id: x.id }) : {})}
            onClick={() => { if (!premuto.eraLungo()) scegli(x.k); }}>
            <span className="og-pal" style={stilePallino(x, a.tipo, sc)} aria-hidden="true">{a.ico}</span>
            <b style={{ color: x.stato === 'poi' ? 'var(--ink)' : COL_STATO[x.stato] }}>{quandoBreve(x)}</b>
            <small>{a.eti}</small>
          </button>
        );
      })}
    </div>
    {premuto.menu}</>
  );
}

/* ---- la scheda: una cosa alla volta, con le 5 W */
function Scheda({ cosa, pos, n, c, fatto, prima, dopo }: { cosa: Cosa; pos: number; n: number; c: Props; fatto: (id: string) => void; prima: () => void; dopo: () => void }) {
  const col = COL_STATO[cosa.stato];
  const quanti = cosa.stato === 'ritardo' ? -gg(cosa.quando) : gg(cosa.quando);
  const stato = cosa.stato === 'ritardo' ? `In ritardo di ${quanti} ${quanti === 1 ? 'giorno' : 'giorni'}`
    : cosa.stato === 'oggi' ? (cosa.tipo === 'dose' ? `Oggi alle ${cosa.ora}` : 'Oggi') : quanti === 1 ? 'Domani' : `Fra ${quanti} giorni`;
  const contenuto = cosa.tipo === 'dose'
    ? <Dose5W cosa={cosa} c={c} />
    : (() => { const s = c.d.agenda.find((x) => x.id === cosa.id); return s ? <Impegno5W s={s} c={c} cosa={cosa} /> : null; })();
  const s = cosa.tipo === 'impegno' ? c.d.agenda.find((x) => x.id === cosa.id) : null;
  const f = cosa.tipo === 'dose' ? c.d.farmaci.find((x) => x.id === cosa.farmaco) : null;
  const daPrenotare = s && !s.data && siPrenota(s);
  return (
    <section id="og-scheda" className="og-scheda" aria-label="Da fare" style={{ ['--col' as string]: cosa.stato === 'poi' ? TIPI_EVENTO[aspetto(cosa, c).tipo]?.colore ?? 'var(--ink-2)' : col } as CSSProperties}>
      <div className="og-sc-testa">
        <span className="og-sc-stato" style={{ color: cosa.stato === 'poi' ? 'var(--ink-2)' : col }}><i aria-hidden="true" />{stato}</span>
        <span className="og-sc-pos">{pos + 1} di {n}</span>
        <button type="button" className="og-tondo" onClick={prima} aria-label="cosa precedente">‹</button>
        <button type="button" className="og-tondo" onClick={dopo} aria-label="cosa successiva">›</button>
      </div>
      <h2>{s ? s.tit : f ? [f.nome, doseIl(f, oggiIso()).dose].filter(Boolean).join(', ') : ''}</h2>
      {contenuto}
      <div className="og-sc-az">
        {s && c.puoScrivere && (daPrenotare
          ? <button type="button" className="og-prim" onClick={() => c.modifica('agenda:quando:giorno', s.id)}>📌 Ho prenotato</button>
          : <button type="button" className="og-prim" onClick={() => fatto(s.id)}>Segna fatto</button>)}
        {f && c.puoScrivere && cosa.tipo === 'dose' && <button type="button" className="og-prim" onClick={() => void c.esegui(azioni.presa(f.id, oggiIso(), cosa.ora))}>Segna {paroleCura(f).fatta}</button>}
        <button type="button" className="og-sec" onClick={() => (s ? c.vai('agenda', s.id) : f ? c.vai('farmaco', f.id) : undefined)}>Apri ›</button>
      </div>
      {s && daPrenotare && c.puoScrivere && <button type="button" className="tf-link og-gia" onClick={() => fatto(s.id)}>✓ È già stato fatto</button>}
    </section>
  );
}

function Riga5W({ w, ico, children, manca, azione }: { w: string; ico: ReactNode; children: ReactNode; manca?: boolean; azione?: { t: string; f: () => void } }) {
  return (
    <div className={`og-w${manca ? ' manca' : ''}`}>
      <span className="og-w-ico" aria-hidden="true">{ico}</span>
      <span className="og-w-t"><small>{w}</small><span>{children}</span></span>
      {azione && <button type="button" className="og-w-az" onClick={azione.f}>{azione.t}</button>}
    </div>
  );
}
/* icone di servizio delle 5 W, a tratto: non sono pallini, accompagnano il testo */
export const I = {
  quando: <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4.5" width="14" height="12.5" rx="2" /><path d="M3 8.5h14M7 2.8v3.4M13 2.8v3.4" /></svg>,
  dove: <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M10 17.5s-5.5-5.2-5.5-9.3a5.5 5.5 0 0 1 11 0c0 4.1-5.5 9.3-5.5 9.3Z" /><circle cx="10" cy="8.2" r="2" /></svg>,
  chi: <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><circle cx="10" cy="6.5" r="3.2" /><path d="M3.8 17c.8-3.3 3.3-5.2 6.2-5.2s5.4 1.9 6.2 5.2" /></svg>,
  serve: <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 7h10l-.8 9.2a1.5 1.5 0 0 1-1.5 1.3H7.3a1.5 1.5 0 0 1-1.5-1.3L5 7Z" /><path d="M7.5 7V5.5a2.5 2.5 0 0 1 5 0V7" /></svg>,
  perche: <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><circle cx="10" cy="10" r="7.2" /><path d="M10 9v4.5M10 6.4v.1" /></svg>,
};

function Impegno5W({ s, c, cosa }: { s: Impegno; c: Props; cosa: Cosa }) {
  const fuori = FUORI.has(s.tipo);
  const medico = s.medico_id ? c.d.medici.find((m) => m.id === s.medico_id) : null;
  const origine = s.origine_id ? c.d.eventi.find((e) => e.id === s.origine_id) : null;
  const per = s.per_id ? c.d.agenda.find((x) => x.id === s.per_id) : null;
  const serve = [inBreve(s, c.d), s.preparazione, s.nre && `ricetta NRE ${s.nre}`, s.codice && `codice ${s.codice}`].filter(Boolean).join(' · ');
  const dove = [s.dove, s.indirizzo].filter(Boolean).join(', ');
  const con = medico?.nome || s.chi;
  const quandoF = () => c.modifica('agenda:quando', s.id), doveF = () => c.modifica('agenda:dove', s.id);
  const prepara = (k: string) => () => c.nuovo(`prepararsi:${s.id}${k}`);
  const quando = s.data
    ? <>{cosa.stato === 'ritardo' ? 'Era ' : ''}{lungo(s.data)}{s.ora && ` alle ${s.ora}`}</>
    : s.entro ? <>{siPrenota(s) ? 'Da prenotare' : 'Da fare'}, entro {lungo(s.entro)}</> : <>{siPrenota(s) ? 'Da prenotare' : 'Da fare'}</>;
  const perche = origine ? <>Chiesto da «{origine.tit || TIPI_EVENTO[origine.tipo]?.eti}» {delEv(origine)}</>
    : per ? <>Serve per «{per.tit}»</> : s.note ? <>{s.note}</> : null;
  return (
    <div className="og-5w">
      <Riga5W w="Quando" ico={I.quando} azione={c.puoScrivere ? { t: s.data ? 'Cambia' : 'Fissa', f: quandoF } : undefined}>{quando}</Riga5W>
      {(dove || fuori) && <Riga5W w="Dove" ico={I.dove} manca={!dove} azione={c.puoScrivere ? { t: dove ? 'Cambia' : 'Aggiungi', f: doveF } : undefined}>
        {dove || 'Non è scritto dove'}{s.telefono && <> · <a href={`tel:${s.telefono.replace(/\s/g, '')}`} onClick={(e) => e.stopPropagation()}>📞 {s.telefono}</a></>}</Riga5W>}
      {(s.accompagna || con || fuori) && (
        <Riga5W w="Chi" ico={medico ? <TondoMedico nome={medico.nome} area={areaMedico(medico.id, medico.specialita, c.d)} aree={c.aree} /> : I.chi} manca={fuori && !s.accompagna} azione={fuori && !s.accompagna && c.puoScrivere ? { t: 'Decidi', f: prepara(':chi') } : undefined}>
          {s.accompagna ? (s.tipo === 'altro' ? `Se ne occupa ${s.accompagna}` : `Accompagna ${s.accompagna}`) : fuori ? 'Non è deciso chi va' : ''}{con && <>{s.accompagna || fuori ? ' · ' : ''}con {con}</>}
        </Riga5W>)}
      {(serve || fuori) && <Riga5W w="Cosa serve" ico={I.serve} manca={!serve} azione={c.puoScrivere ? { t: serve ? 'Cambia' : 'Prepara', f: prepara(serve ? ':cartellina' : '') } : undefined}>{serve || 'Non è scritto cosa portare'}</Riga5W>}
      {(s.tipo === 'visita' || s.tipo === 'sentire') && <button type="button" className="og-w og-w-riep" onClick={() => c.vai('riepilogo')}>
        <span className="og-w-ico" aria-hidden="true">{I.perche}</span><span className="og-w-t"><small>Da mostrare al medico</small><span>Riepilogo per il medico ›</span></span></button>}
      {(s.tipo === 'visita' || s.tipo === 'sentire') && <DomandeMedico c={c} />}
      {perche && <Riga5W w="Perché" ico={I.perche}>{perche}</Riga5W>}
    </div>
  );
}

function Dose5W({ cosa, c }: { cosa: Extract<Cosa, { tipo: 'dose' }>; c: Props }) {
  const f = c.d.farmaci.find((x) => x.id === cosa.farmaco);
  if (!f) return null;
  const r = residuo(f, c.d.dosi), a = autonomia(f, c.d.dosi);
  const serve = r === null ? '' : `Restano ${r} ${f.unita || 'dosi'}${a !== null ? `, circa ${a} ${a === 1 ? 'giorno' : 'giorni'}` : ''}`;
  return (
    <div className="og-5w">
      <Riga5W w="Quando" ico={I.quando}>Oggi alle {cosa.ora}: {doseAllOra(f, oggiIso(), cosa.ora) || 'la dose scritta'}{f.nota && ` · ${f.nota}`}</Riga5W>
      {f.modo && <Riga5W w={paroleCura(f).come} ico={I.quando}>{comeSiPrende(f, c.d.farmaci)}</Riga5W>}
      {serve && <Riga5W w="Cosa serve" ico={I.serve} manca={a !== null && a <= 7}>{serve}</Riga5W>}
      {f.perche && <Riga5W w="Perché" ico={I.perche}>{f.perche}</Riga5W>}
    </div>
  );
}

/* ---- le medicine della giornata: una linea da 0 a 24 e un riquadro per dose */
/** Le medicine di oggi anche nella pagina Cure (14/12/2026): le stesse righe di Oggi, al posto del vecchio elenco grigio. */
export function MedicineDiOggi(c: Comuni) {
  const oggi = oggiIso();
  const dosi = useMemo(() => c.d.farmaci.flatMap((f) => previsteIl(f, oggi, c.d.farmaci).map((ora) => ({
    f, ora, presa: c.d.dosi.some((x) => x.farmaco_id === f.id && x.giorno === oggi && x.slot === ora),
  }))).sort((a, b) => a.ora.localeCompare(b.ora)), [c.d, oggi]);
  return <Medicine {...c} fatto={() => undefined} dosi={dosi} inCure />;
}

function Medicine({ d, esegui, puoScrivere, vai, dosi, inCure, chiudi }: Props & { dosi: { f: Farmaco; ora: string; presa: boolean }[]; inCure?: boolean; chiudi?: () => void }) {
  /* 14/12/2026: «al bisogno» solo se è scritto così. Una medicina «ogni giorno» senza l'ora scritta non è al bisogno:
     va fra quelle senza orario, con la sua cadenza (prima finivano tutte in «al bisogno», in produzione) */
  const attive = d.farmaci.filter((f) => !f.sospeso && (!f.fine || f.fine >= oggiIso())).map((f) => comeIl(f));
  const alBisogno = (f: Farmaco) => f.modo === 'bisogno' || /bisogno|se serve|al occorrenza|all'occorrenza|all’occorrenza/i.test(f.freq);
  const bisogno = attive.filter(alBisogno);
  const senzaOra = attive.filter((f) => !alBisogno(f) && !f.orari.length);
  if (!dosi.length && !bisogno.length && !senzaOra.length) return null;
  const oggi = oggiIso();
  const adesso = new Date(), oraPos = ((adesso.getHours() * 60 + adesso.getMinutes()) / 1440) * 100;
  const pos = (ora: string) => { const [h, m] = ora.split(':').map(Number) as [number, number]; return ((h * 60 + m) / 1440) * 100; };
  const prese = dosi.filter((x) => x.presa).length;
  const finisce = (f: Farmaco) => { const a = autonomia(f, d.dosi); return a !== null && a <= 7; };
  return (
    <section id="og-medicine" className="og-box og-med" aria-label="Medicine di oggi">
      <div className="og-med-t"><b>Medicine di oggi</b>{dosi.length > 0 && <small>{prese} {quanteFatte(prese, dosi.map((x) => x.f))} su {dosi.length}</small>}
        {!inCure && <button type="button" className="tf-link" onClick={() => vai('cure')}>tutte le cure</button>}
        {chiudi && <button type="button" className="tf-link" onClick={chiudi} aria-label="Chiudi le medicine di oggi">chiudi ▴</button>}</div>
      {dosi.length > 0 && <>
        <div className="og-giorno" aria-hidden="true">
          <i className="og-g-base" /><i className="og-g-fin" style={{ width: `${oraPos}%` }} />
          {dosi.map((x) => <i key={`${x.f.id}|${x.ora}`} className={`og-g-dose${x.presa ? ' presa' : ''}`} style={{ left: `calc(${pos(x.ora)}% - 7px)` }} />)}
          <i className="og-g-ora" style={{ left: `${oraPos}%` }} />
          <small style={{ left: 0 }}>0</small><small className="ora" style={{ left: `${oraPos}%` }}>ora</small><small style={{ right: 0 }}>24</small>
        </div>
        {/* 14/12/2026 (mockup Ord4): una riga per dose in ordine d'ora, divise per parte della giornata; niente riquadri */}
        {(['Mattina', 'Pomeriggio', 'Sera'] as const).map((parte) => {
          const qui = dosi.filter((x) => { const h = Number(x.ora.slice(0, 2)); return parte === 'Mattina' ? h < 12 : parte === 'Pomeriggio' ? h >= 12 && h < 18 : h >= 18; })
            .sort((a, b) => a.ora.localeCompare(b.ora));
          if (!qui.length) return null;
          const adessoHM = `${String(adesso.getHours()).padStart(2, '0')}:${String(adesso.getMinutes()).padStart(2, '0')}`;
          return <div key={parte}><span className="og-bis-eti">{parte}</span>
            <div className="og-dosi-r">{qui.map(({ f, ora, presa }) => { const w = paroleCura(f), tardi = !presa && inRitardo(f, oggi, ora, adessoHM); return (
              <button key={`${f.id}|${ora}`} type="button" className={`og-dr${presa ? ' presa' : ''}${tardi ? ' tardi' : ''}`} aria-pressed={presa} disabled={!puoScrivere}
                aria-label={`${f.nome} delle ${ora}: ${presa ? `${w.fatta}, tocca per annullare` : `segna come ${w.fatta}`}`}
                onClick={() => void esegui(presa ? azioni.togliPresa(f.id, oggi, ora) : azioni.presa(f.id, oggi, ora))}>
                <b className="og-dr-ora">{ora}</b>
                <span className="og-dr-t"><b>{f.nome}</b><small>{[doseAllOra(f, oggi, ora), presa ? w.fatta : tardi ? 'in ritardo' : ''].filter(Boolean).join(' · ')}</small></span>
                <span className="og-dr-v" aria-hidden="true">{presa ? '✓' : ''}</span>
              </button>); })}</div></div>;
        })}
      </>}
      {senzaOra.length > 0 && (
        <div className="og-bisogno"><span className="og-bis-eti">Senza orario scritto</span>
          {senzaOra.map((f) => <button key={f.id} type="button" className="og-bis" onClick={() => vai('farmaco', f.id)}>
            <b>{f.nome}</b><small>{comeSiPrende(f, d.farmaci) || doseIl(f, oggiIso()).freq || 'come si prende? scrivilo'}{' · aggiungi l’ora per segnarla qui'}</small>{finisce(f) && <em>quasi finito</em>}<span aria-hidden="true">›</span></button>)}
        </div>
      )}
      {bisogno.length > 0 && (
        /* 14/12/2026 (prova caregiver B20): un tasto per medicina; prima era un tasto solo che apriva sempre la prima */
        <div className="og-bisogno"><span className="og-bis-eti">Al bisogno</span>
          {bisogno.map((f) => <button key={f.id} type="button" className="og-bis" onClick={() => vai('farmaco', f.id)}>
            <b>{f.nome}</b>{f.bisogno_se && <small>se {f.bisogno_se}</small>}{finisce(f) && <em>quasi finito</em>}<span aria-hidden="true">›</span></button>)}
        </div>
      )}
    </section>
  );
}
