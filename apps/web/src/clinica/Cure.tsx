/*
 * Cure (vecchia app: vistaCure, rigaFarmaco, _percorsoPosologico) e le dosi
 * di oggi da spuntare. Regola 5: si registra cio' che è stato prescritto e
 * preso; nessun calcolo di dose, nessun consiglio («parlane col medico»).
 */

import { useState } from 'react';
import { PerQualeDiagnosi } from './QuadroClinico';
import type { Farmaco } from '@quadro/shared';
import { FoglioBasso } from './Telefono';
import { TIPI_EVENTO, corto, oggiIso, cortoEv, delEv, ilEv } from './comuni';
import type { Banda } from './Pannello';
import { CosaManca, Parte, vaiAParte, type Voce } from './Parti';
import type { Comuni } from './Quadro';
import { senzaCome } from './DaScrivere';
import { DoveSta, Fondo, nodoEvento } from './Scheda';
import { nomeDi, percorsi, percorsoDi } from './Percorsi';
import { azioni } from './dati';
import { FoglioScalare, StoriaDose } from './Dose';
import { PercorsoMedicina, togliCambio } from './PercorsoMedicina';
import type { Fase } from '@quadro/shared';
import { Scalini } from './Binario';
import { Asse, BarraCura, finestra } from './Tempo';
import { MedicineDiOggi } from './Oggi';
import { quandoDopo } from './parole';
import { LegataA, TerapieInCure } from './Terapia';
import { autonomia, comeIl, comeSiPrende, dosiPreviste, faseIl, giorniIndietro, previsteIl, residuo, icoCura, paroleCura, quanteFatte, siConta } from './scorte';

/** Dose in vigore OGGI: lo scalino con data fino a oggi (quelli futuri di un programma a scalare non ancora), o quella iniziale. */
function doseCorrente(f: Farmaco) {
  const u = faseIl(f, oggiIso());
  if (u?.sospesa) return { interrotta: true, testo: `⏸ interrotta${u.causa ? ` — ${u.causa}` : ''}`, dose: '', freq: '' };
  const dose = u?.dose || f.dose, freq = u?.freq || f.freq;
  return { interrotta: false, testo: [dose, freq].filter(Boolean).join(' · '), dose, freq };
}

export function DoseOggi({ c, compatta = false }: { c: Comuni; compatta?: boolean }) {
  const { d, esegui, puoScrivere } = c;
  const oggi = oggiIso();
  const voci = d.farmaci.flatMap((f) => previsteIl(f, oggi, d.farmaci).map((ora) => ({ f, ora, presa: d.dosi.some((x) => x.farmaco_id === f.id && x.giorno === oggi && x.slot === ora) })))
    .sort((a, b) => (a.ora < b.ora ? -1 : 1));
  if (!voci.length) return null;
  const prese = voci.filter((v) => v.presa).length;
  return (
    <>
      <p className="lead" style={compatta ? { marginTop: 28 } : { marginTop: 0 }}>💊 Medicine di oggi
        <span style={{ fontWeight: 400, fontSize: 12.5, color: 'var(--ink-3)', marginLeft: 8 }}>{prese} di {voci.length} {quanteFatte(2, voci.map((v) => v.f))}</span>
        {compatta && <button className="act" onClick={() => c.vai('cure')}>vedi tutte</button>}</p>
      <div className="box" style={{ padding: 0, overflow: 'hidden' }}><div className="righe" style={{ padding: 0 }}>
        {voci.map(({ f, ora, presa }) => (
          <div key={`${f.id}|${ora}`} className="r" style={{ padding: '8px 14px', alignItems: 'center' }}>
            <span className="w" style={{ minWidth: 48 }}>{ora}</span>
            <span className="m" style={{ opacity: presa ? 0.6 : 1 }}><b>{f.nome}</b><small>{doseCorrente(f).testo}</small></span>
            {puoScrivere
              ? <button className={presa ? 'mini' : 'ghost'} style={presa ? { color: 'var(--buono)', borderColor: 'var(--buono)' } : { fontSize: 13, padding: '6px 14px', minHeight: 36 }}
                  onClick={() => void esegui(presa ? azioni.togliPresa(f.id, oggi, ora) : azioni.presa(f.id, oggi, ora))}
                  aria-pressed={presa}>{`${presa ? '✓' : 'segna'} ${paroleCura(f).fatta}`}</button>
              : <span className="z">{presa ? `✓ ${paroleCura(f).fatta}` : paroleCura(f).daFare}</span>}
          </div>
        ))}
      </div></div>
    </>
  );
}

export function Cure(c: Comuni) {
  const { d, nuovo, modifica, puoScrivere, aree } = c;
  const oggi = oggiIso();
  const w = finestra(oggi);
  const attivi = d.farmaci.filter((f) => !f.sospeso && !(f.fine && f.fine < oggi));
  const sospese = d.farmaci.filter((f) => f.sospeso || (f.fine && f.fine < oggi));
  /* come in Oggi: al bisogno solo se è scritto così */
  const alBisogno = (f: Farmaco) => { const g = comeIl(f); return !senzaCome(f) && (g.modo === 'bisogno' || (!g.modo && /bisogno|se serve|all.occorrenza/i.test(g.freq))); };
  /* 14/12/2026 (mockup Cu1): le schede di sempre, divise per la diagnosi scelta, con la barra nel tempo */
  const gruppi = new Map<string, Farmaco[]>();
  for (const f of attivi.filter((x) => !alBisogno(x))) {
    const k = f.condizione_id && d.condizioni.some((x) => x.id === f.condizione_id) ? f.condizione_id : '';
    gruppi.set(k, [...(gruppi.get(k) ?? []), f]);
  }
  const ordine = [...gruppi.keys()].sort((x, y) => (x === '' ? 1 : y === '' ? -1 : (d.condizioni.find((z) => z.id === x)?.nome ?? '').localeCompare(d.condizioni.find((z) => z.id === y)?.nome ?? '', 'it')));
  const perNome = (l: Farmaco[]) => [...l].sort((x, y) => x.nome.localeCompare(y.nome, 'it'));
  const bisogno = perNome(attivi.filter(alBisogno));
  const scheda = (f: Farmaco) => <Scheda key={f.id} f={f} c={c} aperta={false} apri={() => c.vai('farmaco', f.id)} w={w} />;
  const [registro, setRegistro] = useState(false);
  return (
    <>
      <MedicineDiOggi {...c} />
      <TerapieInCure c={c} />
      <CosaSuccede c={c} />
      <p className="lead">Le medicine{gruppi.size > 1 || ordine[0] ? ', per diagnosi' : ''}{puoScrivere && <button className="act" onClick={() => nuovo('farmaci')}>+ aggiungi</button>}</p>
      {!attivi.length && <p className="empty">Nessuna terapia in corso.</p>}
      {attivi.length > 0 && <div className="ct-testa"><Asse w={w} /></div>}
      {ordine.map((k) => { const cond = d.condizioni.find((x) => x.id === k); return (
        <div key={k || '_'}>
          <p className="ct-gruppo"><i style={{ background: cond ? aree.colore(cond.area) : 'var(--ink-3)' }} />{cond ? <>{aree.icona(cond.area)} {cond.nome}</> : 'Senza diagnosi scelta'}</p>
          {perNome(gruppi.get(k)!).map(scheda)}
        </div>); })}
      {bisogno.length > 0 && <div><p className="ct-gruppo"><i style={{ background: 'var(--ink-2)' }} />🙋 Al bisogno</p>{bisogno.map(scheda)}</div>}
      {sospese.length > 0 && <><p className="lead">Non le prende più</p>{perNome(sospese).map(scheda)}</>}

      <DosiSegnate c={c} />
      {registro ? <RegistroDosi c={c} /> : d.dosi.length > 0 && <button type="button" className="tf-link ct-registro" onClick={() => setRegistro(true)}>Chi ha segnato cosa, giorno per giorno ›</button>}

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

/** «Cosa succede, in ordine di data» (mockup Cu1): cambi programmati, scorte che finiscono, fini programmate. */
function CosaSuccede({ c }: { c: Comuni }) {
  const { d } = c;
  const oggi = oggiIso();
  const fra = (g: string) => Math.round((+new Date(`${g}T12:00:00`) - +new Date(`${oggi}T12:00:00`)) / 86_400_000);
  const quando = (n: number, g: string) => (n <= 0 ? 'oggi' : n === 1 ? 'domani' : n <= 14 ? `tra ${n} gg` : corto(g).slice(0, 5));
  const voci: { g: string; n: number; f: Farmaco; t: string; s: string; ico: string; cl: string }[] = [];
  for (const f of d.farmaci.filter((x) => !x.sospeso)) {
    for (const x of f.fasi.filter((y) => y.dal > oggi && fra(y.dal) <= 60)) {
      const vis = x.origine_id ? d.eventi.find((e) => e.id === x.origine_id) : undefined;
      voci.push({ g: x.dal, n: fra(x.dal), f, t: x.sospesa ? `${f.nome}: pausa` : `${f.nome} passa a ${x.dose || x.freq}`, s: [x.dose && x.freq, vis ? `deciso a «${vis.tit}»` : x.nota].filter(Boolean).join(' · ') || 'cambio programmato', ico: '📅', cl: 'cambio' });
    }
    const a = autonomia(f, d.dosi);
    if (a !== null && a <= 10 && !(f.fine && f.fine < oggi)) {
      const r = residuo(f, d.dosi);
      voci.push({ g: '', n: a, f, t: a <= 0 ? `${f.nome} è finita` : `${f.nome} sta per finire`, s: `${r !== null ? `restano ${r} ${f.unita || 'dosi'}: ` : ''}serve una nuova confezione`, ico: '📦', cl: 'scorta' });
    }
    if (f.fine && f.fine >= oggi && fra(f.fine) <= 60) voci.push({ g: f.fine, n: fra(f.fine), f, t: `Finisce ${f.nome}`, s: 'fine programmata', ico: '⏹', cl: 'fine' });
  }
  if (!voci.length) return null;
  voci.sort((x, y) => x.n - y.n);
  return (
    <section className="ct-succede" aria-label="Cosa succede">
      <p className="ct-succede-t">Cosa succede, in ordine di data</p>
      {voci.map((v, i) => (
        <button key={i} type="button" className={`ct-s ${v.cl}`} onClick={() => c.vai('farmaco', v.f.id)}>
          <b className="ct-s-q">{quando(v.n, v.g || oggi)}</b><span aria-hidden="true">{v.ico}</span>
          <span className="ct-s-t"><b>{v.t}</b><small>{v.s}</small></span><span className="ct-s-v" aria-hidden="true">›</span>
        </button>))}
    </section>
  );
}

/** Le dosi segnate negli ultimi 30 giorni, una striscia per medicina a orario (mockup Cu3). */
function DosiSegnate({ c }: { c: Comuni }) {
  const { d } = c;
  const oggi = oggiIso();
  const giorni = giorniIndietro(29);
  const adesso = new Date().toTimeString().slice(0, 5);
  const righe = d.farmaci.filter((f) => !f.sospeso).map((f) => {
    const mie = d.dosi.filter((x) => x.farmaco_id === f.id);
    const s = giorni.map((g) => { const prev = previsteIl(f, g, d.farmaci).filter((o) => g !== oggi || o <= adesso).length;
      return { g, prev, prese: Math.min(prev, mie.filter((x) => x.giorno === g && !x.slot.startsWith('bisogno')).length) }; });
    const prev = s.reduce((n, x) => n + x.prev, 0);
    return { f, s, prev, prese: s.reduce((n, x) => n + x.prese, 0) };
  }).filter((r) => r.prev > 0);
  if (!righe.length) return null;
  return (
    <>
      <p className="lead">Dosi segnate · ultimi 30 giorni</p>
      <div className="ct-dosi">
        {righe.map((r) => (
          <button key={r.f.id} type="button" className="ct-d" onClick={() => c.vai('farmaco', r.f.id)}>
            <span className="ct-d-t"><b>{r.f.nome}</b><small>{r.prese} di {r.prev}</small></span>
            <span className="md-strisce" aria-label={`${r.prese} dosi segnate su ${r.prev}`}>
              {r.s.map((x) => <i key={x.g} className={!x.prev ? 'no' : x.prese >= x.prev ? 'si' : x.prese > 0 ? 'meta' : ''} title={`${corto(x.g)}: ${x.prese} di ${x.prev}`} />)}
            </span>
          </button>))}
      </div>
    </>
  );
}

export function bandaFarmaco(f: Farmaco, c: Comuni): { titolo: string; sotto: string; banda: Banda } {
  const aut = autonomia(f, c.d.dosi);
  const chip: NonNullable<Banda['chip']> = f.sospeso ? { t: 'Sospesa', cl: 'chiuso' } : aut !== null && aut <= 7 ? { t: 'Scorta bassa', cl: 'tardi' } : { t: 'In corso', cl: 'ok' };
  return { titolo: f.nome, sotto: f.sospeso ? `Cura · sospesa ${ilEv(f.sospeso)}` : f.dal ? `Cura · dal ${corto(f.dal)}` : 'Cura',
    banda: { colore: 'var(--terapia)', icona: icoCura(f), chip, ...(f.aree[0] ? { area: `${c.aree.icona(f.aree[0])} ${c.aree.nome(f.aree[0]).split(',')[0]!}` } : {}) } };
}

/**
 * Il farmaco nel pannello (12/12/2026, mockup Vis3): come si prende in grande, la scorta come anello,
 * gli ultimi 30 giorni a colpo d'occhio, per quale diagnosi in chiaro, il resto in parti aperte.
 * Regola 5: conti di magazzino e di dosi segnate, nessun giudizio sulla cura.
 */
export function FarmacoPagina({ f, c }: { f: Farmaco; c: Comuni }) {
  const { d, modifica, esegui, puoScrivere, vai } = c;
  const [sospendi, setSospendi] = useState(false);
  const [conta, setConta] = useState(false);
  const r = residuo(f, d.dosi), aut = autonomia(f, d.dosi);
  const bassa = !f.sospeso && aut !== null && aut <= 7;
  const cur = doseCorrente(f);
  const fisso = comeIl(f).orari.length > 0;
  const origine = f.origine_id ? d.eventi.find((e) => e.id === f.origine_id) : null;
  const fasi = [...f.fasi].sort((a, b) => (a.dal < b.dal ? -1 : 1));
  const prossima = fasi.find((x) => x.dal > oggiIso());
  const [dose, setDose] = useState<null | 'cambia' | 'scalare' | 'come'>(null);
  /* Ds2: un cambio della storia toccato (null = la dose d'inizio); poi la sua correzione */
  const [riga, setRiga] = useState<{ fase: Fase | null } | null>(null);
  const [correggi, setCorreggi] = useState<{ fase: Fase | null } | null>(null);
  /* gli ultimi 30 giorni: per una cura a orari, prese su previste; al bisogno, quante volte */
  const giorni = giorniIndietro(29);
  const oggi = oggiIso();
  const adesso = new Date().toTimeString().slice(0, 5);
  const mie = d.dosi.filter((x) => x.farmaco_id === f.id);
  const strisce = giorni.map((g) => {
    const prese = mie.filter((x) => x.giorno === g).length;
    const prev = fisso ? previsteIl(f, g, d.farmaci).filter((o) => g !== oggi || o <= adesso).length : 0;
    return { g, prese, prev };
  });
  const tot = strisce.reduce((a, x) => ({ prese: a.prese + Math.min(x.prese, x.prev || x.prese), prev: a.prev + x.prev }), { prese: 0, prev: 0 });
  const usi = strisce.reduce((a, x) => a + x.prese, 0);
  const maxUsi = Math.max(1, ...strisce.map((x) => x.prese));
  const anello = aut === null ? 0 : Math.max(0.03, Math.min(1, aut / 30));
  const C = 2 * Math.PI * 35;
  const percM = origine ? percorsoDi(percorsi(d)).get(origine.id) : undefined;
  const condM = f.condizione_id ? d.condizioni.find((p) => p.id === f.condizione_id) : undefined;
  const manca: Voce[] = puoScrivere && !f.sospeso ? [
    { ico: '🏷️', t: 'Per quale diagnosi', s: 'o «non lo so»: lo chiedi al medico', ok: Boolean(f.condizione_id || f.condizione_da_chiedere), az: ['Scegli', () => vaiAParte(`perq-${f.id}`)], col: 'var(--diagnosi)' },
    ...(siConta(f) ? [{ ico: '📦', t: 'Quante ce ne sono', s: 'conta le confezioni: ti avvisa quando finiscono', ok: f.scorta_quantita !== null, az: ['＋ Conta', () => setConta(true)], col: 'var(--terapia)' } as Voce] : []),
    { ico: '🩺', t: 'Chi l’ha prescritta', s: 'la visita da cui nasce', ok: Boolean(origine), az: ['＋ Visita', () => modifica('farmaci:chi', f.id)], col: 'var(--visita)' },
  ] : [];
  return (
    <div className="im md sn" style={{ ['--t' as string]: 'var(--terapia)' }}>
      {f.sospeso ? (
        <div className="im-adesso"><small>Sospesa</small><b>Dal {cortoEv(f.sospeso)}</b>{f.sospeso.motivo && <span>Motivo: {f.sospeso.motivo}</span>}
          {puoScrivere && <button type="button" className="im-btn" onClick={() => void esegui(azioni.riprendi(f.id))}>▶ L’ha ripresa</button>}</div>
      ) : (
        <div className="md-top">
          <section className="md-come">
            <small>{paroleCura(f).come}</small>
            {cur.interrotta ? <b className="md-dose">Interrotta</b> : <b className="md-dose">{cur.dose || '—'}</b>}
            <span className="md-freq">{cur.interrotta ? cur.testo : senzaCome(f) ? `${paroleCura(f).come.toLowerCase()} è da scrivere` : f.terapia ? quandoDopo(f.terapia.dopo, f.terapia.per, 'ogni seduta') : f.modo ? comeSiPrende(f, d.farmaci) : cur.freq || (fisso ? '' : 'al bisogno')}</span>
            {prossima && <span className="md-poi">dal {corto(prossima.dal)}: {prossima.sospesa ? 'pausa' : prossima.dose || prossima.freq}</span>}
            {f.fine && f.fine >= oggiIso() && <span className="md-poi">fine programmata: {corto(f.fine)}</span>}
            <Scalini f={f} />
            <div className="md-chip">
              {f.orari.map((o) => <span key={o} className="forte">⏰ {o}</span>)}
              {f.sett && !f.modo && <span>ogni {f.sett}</span>}
              {f.nota && <span>{f.nota}</span>}
            </div>
          </section>
          {(siConta(f) || f.scorta_quantita !== null) && <section className={`md-scorta${aut === null ? ' vuota' : bassa ? ' bassa' : ''}`} aria-label="Scorta">
            {aut === null ? (r !== null && f.scorta_data
              ? <><span className="md-anello-vuoto" aria-hidden="true">{r}</span><small>{f.unita || 'dosi'} rimaste · {f.terapia ? 'legata alle sedute' : 'al bisogno'}, i giorni non si contano</small></>
              : <><span className="md-anello-vuoto" aria-hidden="true">?</span><small>Scorta non contata</small></>) : <>
              <svg width="86" height="86" viewBox="0 0 86 86" aria-hidden="true">
                <circle cx="43" cy="43" r="35" fill="none" stroke="var(--line)" strokeWidth="9" />
                <circle cx="43" cy="43" r="35" fill="none" stroke="currentColor" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${C * anello} 999`} transform="rotate(-90 43 43)" />
                <text x="43" y="43" textAnchor="middle" fontSize="21" fontWeight="700" fill="var(--ink)">{aut}</text>
                <text x="43" y="58" textAnchor="middle" fontSize="10" fill="var(--ink-3)">{aut === 1 ? 'giorno' : 'giorni'}</text>
              </svg>
              <small>{r} {f.unita} · contate il {corto(f.scorta_data)}</small></>}
          </section>}
        </div>
      )}

      <LegataA f={f} c={c} />

      {/* al bisogno: segnare che l'ha presa è il motivo per cui si apre la scheda, quindi sta in cima con la regola scritta dal medico */}
      {!f.sospeso && !fisso && <div className="md-adesso">
        {(comeIl(f).modo === 'bisogno' || comeIl(f).bisogno_max != null) && <RegolaBisogno f={comeIl(f)} mie={mie} />}
        {puoScrivere && !fisso && <button type="button" className="og-prim md-segna" onClick={() => void esegui(azioni.presa(f.id, oggiIso(), `bisogno${Date.now()}`))}>＋ {paroleCura(f).adesso}</button>}
      </div>}

      {/* da quale visita viene e per quale diagnosi si prende: la stessa linea delle altre schede */}
      <DoveSta perc={percM ? { nome: nomeDi(percM, d), apri: () => c.vai('percorso', percM.radice.id) } : null} prima={origine ? [nodoEvento(origine, c)] : []}
        qui={{ t: f.nome, s: f.sospeso ? 'sospesa' : f.dal ? `dal ${corto(f.dal)}` : 'in corso', ico: icoCura(f), col: 'var(--terapia)' }} vuoto="non è scritto chi l’ha prescritta"
        dopo={condM ? [{ k: condM.id, t: condM.nome, s: `la diagnosi per cui ${paroleCura(f).si}`, ico: c.aree.icona(condM.area), col: 'var(--diagnosi)', nato: false, vai: () => c.vai('condizione', condM.id) }] : []} cambia={puoScrivere ? () => modifica('farmaci', f.id) : null} />
      <CosaManca voci={manca} />

      {bassa && <div className="im-adesso"><small>Prossima mossa</small><b>Restano {aut} {aut === 1 ? 'giorno' : 'giorni'}: serve una nuova confezione</b>
        <span>se serve la ricetta, chiedila al medico per tempo</span>
        {puoScrivere && <button type="button" className="im-btn" onClick={() => modifica('farmaci:scorta', f.id)}>Ho ricomprato: aggiorna la scorta</button>}</div>}

      {/* le due azioni che servono davvero, in vista (prova del 13/12: «ha smesso» era un link in fondo) */}
      {puoScrivere && !f.sospeso && <div className="md-azioni">
        <button type="button" onClick={() => setDose('cambia')}>✎ Cambia la dose</button>
        <button type="button" onClick={() => setSospendi(true)}>⏸ {paroleCura(f).smesso}</button></div>}

      {!f.sospeso && <div id={`perq-${f.id}`} className="md-perq"><PerQualeDiagnosi f={f} c={c} /></div>}

      {!f.sospeso && (
        <section className="md-30">
          <div className="md-30-t"><small>Ultimi 30 giorni</small>
            <b>{fisso ? `${tot.prese} ${tot.prese === 1 ? 'dose segnata' : 'dosi segnate'} su ${tot.prev}` : `usata ${usi} ${usi === 1 ? 'volta' : 'volte'}`}</b></div>
          <div className={`md-strisce${fisso ? '' : ' bisogno'}`} aria-hidden="true">
            {strisce.map((x) => fisso
              ? <i key={x.g} className={!x.prev ? 'no' : x.prese >= x.prev ? 'si' : x.prese > 0 ? 'meta' : ''} title={`${corto(x.g)}: ${x.prese} di ${x.prev}`} />
              : <i key={x.g} style={{ height: `${x.prese ? 20 + (x.prese / maxUsi) * 80 : 6}%` }} className={x.prese ? 'si' : ''} title={`${corto(x.g)}: ${x.prese}`} />)}
          </div>
          <div className="md-30-leg">{fisso ? <><span><i className="si" /> tutte segnate</span><span><i className="meta" /> in parte</span><span><i /> nessuna</span></> : <span>un’asta per giorno: più è alta, più volte è stata {paroleCura(f).fatta}</span>}</div>
        </section>
      )}

      <Parte ico="ℹ️" tit="Da sapere" col="var(--visita)" max={4} azione={puoScrivere ? ['✎ Modifica', () => modifica('farmaci', f.id)] : null}
        vuoto="Niente altro scritto." voci={[
          ...(f.perche ? [<Riga key="p" t="A cosa serve" v={f.perche} />] : []),
          ...(f.principio ? [<Riga key="pa" t="Principio attivo" v={f.principio} />] : []),
          ...(f.dal ? [<Riga key="dal" t="Dal" v={corto(f.dal)} />] : []),
          ...(f.fine ? [<Riga key="fine" t="Fine programmata" v={corto(f.fine)} />] : []),
          ...(f.trattamento ? [<Riga key="tr" t="Gruppo di cura" v={f.trattamento} />] : []),
        ]} />

      <Parte ico="📈" tit="Storia della dose" col="var(--terapia)" n={fasi.length} max={6} vuoto="La dose non è mai cambiata."
        azione={puoScrivere && !f.sospeso ? ['✎ Cambia', () => setDose('cambia')] : null}>
        <StoriaDose f={f} fasi={fasi} apri={puoScrivere ? (fase) => setRiga({ fase }) : undefined} />
      </Parte>


      {puoScrivere && <Fondo><button type="button" className="sn-prim" onClick={() => modifica('farmaci', f.id)}>Apri e cambia</button></Fondo>}
      {dose === 'cambia' && <FoglioBasso titolo={`Cambia ${f.nome}`} chiudi={() => setDose(null)}>
        <PercorsoMedicina modo={{ k: 'cambia', f }} c={c} chiudi={() => setDose(null)} fatto={() => setDose(null)} sospendi={() => setSospendi(true)} />
        <button type="button" className="tf-link pm-scalare" onClick={() => setDose('scalare')}>📉 È un programma a scalare? Scrivi tutti i passi in una volta</button></FoglioBasso>}
      {correggi && <FoglioBasso titolo={correggi.fase ? `Correggi il cambio del ${corto(correggi.fase.dal)}` : `Correggi ${f.nome}`} chiudi={() => setCorreggi(null)}>
        <PercorsoMedicina modo={{ k: 'correggi', f, fase: correggi.fase }} c={c} chiudi={() => setCorreggi(null)} fatto={() => setCorreggi(null)} /></FoglioBasso>}
      {riga && (() => { const x = riga.fase; const vis = x?.origine_id ? d.eventi.find((e) => e.id === x.origine_id) : undefined; const oggi = oggiIso();
        const giorni = x && x.dal <= oggi ? Math.round((+new Date(`${oggi}T12:00:00`) - +new Date(`${x.dal}T12:00:00`)) / 86_400_000) : 0;
        return <FoglioBasso titolo={x ? `Il cambio del ${corto(x.dal)}` : `${f.nome}: com’era all’inizio`} chiudi={() => setRiga(null)}>
          <div className="ds-corpo">
            <div className="pm-adesso"><small>{x ? (x.dal > oggi ? `programmato dal ${corto(x.dal)}` : x.id === faseIl(f, oggi)?.id ? `vale da ${giorni} giorni: è la cura di adesso` : `è valso dal ${corto(x.dal)}`) : `dal ${f.dal ? corto(f.dal) : 'l’inizio'}`}</small>
              <b>{[x ? x.dose : f.dose, x ? x.freq : f.freq].filter(Boolean).join(' · ') || '—'}</b>{vis && <span>deciso nella visita «{vis.tit}» {delEv(vis)}</span>}</div>
            <div className="gd-lista">
              <button type="button" onClick={() => { setRiga(null); setCorreggi({ fase: x }); }}><span className="gd-l-ico" aria-hidden="true">✏️</span><span className="gd-l-t"><b>Correggi</b><small>era scritto male: dose, come si prende{x ? ' o la data' : ''}</small></span><span className="tf-vai" aria-hidden="true">›</span></button>
              {x && <button type="button" onClick={() => { setRiga(null); void togliCambio(c, f, x); }}><span className="gd-l-ico" aria-hidden="true">🗑️</span><span className="gd-l-t"><b>Toglilo</b><small>è stato scritto per sbaglio</small></span><span className="tf-vai" aria-hidden="true">›</span></button>}
            </div>
            <p className="gd-sotto">Se la cura è davvero cambiata da un giorno in poi, non si corregge: si fa un nuovo cambio, così la storia resta vera.</p>
          </div></FoglioBasso>; })()}
      {dose === 'scalare' && <FoglioScalare f={f} c={c} chiudi={() => setDose(null)} />}
      {/* una domanda sola, con la data di oggi (prova caregiver B17) */}
      {conta && <FoglioBasso titolo={`Quante ${f.unita || 'ce ne sono'} di ${f.nome} adesso?`} chiudi={() => setConta(false)}>
        <form className="im-form" onSubmit={(e) => { e.preventDefault(); const n = Number(String(new FormData(e.currentTarget).get('n') ?? '').replace(',', '.'));
          if (!Number.isFinite(n) || n < 0) return; setConta(false); void esegui(azioni.modifica('farmaci', f.id, { scorta_quantita: n, scorta_data: oggiIso() })); }}>
          <label>Contate oggi<input name="n" type="number" inputMode="decimal" min={0} step="any" autoFocus required /></label>
          <button className="im-btn">Salva</button>
        </form>
      </FoglioBasso>}
      {sospendi && <FoglioBasso titolo={`Sospendere ${f.nome}?`} chiudi={() => setSospendi(false)}>
        <form className="im-form" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget);
          setSospendi(false); void esegui(azioni.sospendi(f.id, String(fd.get('data') || oggiIso()), String(fd.get('motivo') ?? '').trim())); }}>
          <label>Da quando<input type="date" name="data" defaultValue={oggiIso()} max={oggiIso()} /></label>
          <label>Perché (se vuoi)<input name="motivo" placeholder="es. l’ha detto il medico" /></label>
          <button className="im-btn">Sospendi</button>
        </form>
      </FoglioBasso>}
    </div>
  );
}

function Riga({ t, v }: { t: string; v: string }) {
  return <div className="md-riga"><small>{t}</small><span>{v}</span></div>;
}

function Scheda({ f, c, aperta, apri, nelPannello, w }: { f: Farmaco; c: Comuni; aperta: boolean; apri: () => void; nelPannello?: boolean; w?: ReturnType<typeof finestra> }) {
  const { d, aree, modifica, esegui, puoScrivere } = c;
  const r = residuo(f, d.dosi), aut = autonomia(f, d.dosi);
  const bassa = !f.sospeso && aut !== null && aut <= 7;
  const cur = doseCorrente(f);
  const sotto = [cur.testo, f.perche].filter(Boolean).join(' — ');
  const origine = f.origine_id ? d.eventi.find((e) => e.id === f.origine_id) : null;
  const fisso = comeIl(f).orari.length > 0;
  const dl: [string, string][] = [];
  if (f.perche) dl.push(['A cosa serve', f.perche]);
  if (!cur.interrotta && cur.dose) dl.push(['Dose attuale', cur.dose]);
  if (!cur.interrotta && cur.freq) dl.push(['Frequenza', cur.freq]);
  if (f.dose && f.dose !== cur.dose) dl.push(['Dose iniziale', f.dose]);
  if (f.nota) dl.push(['Da ricordare', f.nota]);
  if (f.principio) dl.push(['Principio attivo', f.principio]);
  if (f.dal) dl.push(['Dal', corto(f.dal)]);
  if (fisso) dl.push(['Orari fissi', `${f.orari.join(', ')}${f.sett ? ` · ${f.sett}` : ''}`]);
  if (origine) dl.push(['Visita di origine', `${cortoEv(origine)} — ${origine.tit}`]);
  if (f.trattamento) dl.push(['Gruppo di cura', f.trattamento]);
  if (f.fine) dl.push(['Fine programmata', corto(f.fine)]);
  const pct = aut === null ? 100 : Math.max(4, Math.min(100, Math.round((aut / 30) * 100)));
  const usi = d.dosi.filter((x) => x.farmaco_id === f.id && x.giorno >= giorniIndietro(30)[0]!).length;
  const fasi = [...f.fasi].sort((a, b) => (a.dal < b.dal ? -1 : 1));
  return (
    <div className={`fcard${f.sospeso ? ' sosp' : ''}`}>
      <button type="button" className="fcard-head" onClick={apri} aria-expanded={nelPannello ? undefined : aperta} disabled={nelPannello} style={{ width: '100%', textAlign: 'left' }}>
        <div className="fcard-ico">{icoCura(f)}{f.aree[0] && <i title={aree.nome(f.aree[0])}>{aree.icona(f.aree[0])}</i>}</div>
        <div className="fcard-main"><h3>{f.nome}</h3>{sotto && <div className="fcard-sub">{sotto}</div>}</div>
        {f.sospeso ? <span className="fcard-bdg" style={{ background: 'var(--line-soft)', color: 'var(--ink-3)' }}>sospesa</span>
          : bassa && <span className="fcard-bdg" style={{ background: 'var(--male-bg)', color: 'var(--male)' }}>scorta bassa</span>}
        {nelPannello ? null : <span className="fcard-chev">›</span>}
        {w && <div className="fcard-tempo"><BarraCura f={f} w={w} /></div>}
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
          {f.sospeso ? <p style={{ fontSize: 13, color: 'var(--ink-3)', marginBottom: 10 }}>Sospesa {ilEv(f.sospeso)}{f.sospeso.motivo && ` · Motivo: ${f.sospeso.motivo}`}</p>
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

/**
 * Quante volte oggi e quando l'ultima, accanto alla regola che il medico ha scritto (massimo, ore di distanza).
 * Ripete solo quello che è stato scritto, non giudica (regola 5). Prova caregiver 14/12/2026 (B20).
 */
function RegolaBisogno({ f, mie }: { f: Farmaco; mie: { giorno: string; quando: string }[] }) {
  const oggi = mie.filter((x) => x.giorno === oggiIso());
  const ultima = oggi.map((x) => x.quando).sort().at(-1);
  const ora = ultima ? new Date(ultima).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '';
  const oreDa = ultima ? (Date.now() - new Date(ultima).getTime()) / 3_600_000 : null;
  const oltreMax = f.bisogno_max != null && f.bisogno_per === 'giorno' && oggi.length >= f.bisogno_max;
  const prima = f.bisogno_ore != null && oreDa != null && oreDa < f.bisogno_ore;
  return <div className={`md-bis-regola${oltreMax || prima ? ' att' : ''}`}>
    <span>Oggi: <b>{oggi.length ? `${oggi.length} ${oggi.length === 1 ? 'volta' : 'volte'}` : 'nessuna'}</b>{ultima && <> · l’ultima alle {ora}</>}</span>
    {(f.bisogno_max != null || f.bisogno_ore != null) && <small>Il medico ha scritto: {[f.bisogno_max != null && `al massimo ${f.bisogno_max} ${f.bisogno_per === 'settimana' ? 'a settimana' : 'al giorno'}`, f.bisogno_ore != null && `a ${f.bisogno_ore} ore di distanza`].filter(Boolean).join(', ')}.</small>}
    {oltreMax && <small className="att">Oggi è già arrivata al massimo scritto.</small>}
    {!oltreMax && prima && <small className="att">Dall’ultima sono passate meno di {f.bisogno_ore} ore.</small>}
  </div>;
}
