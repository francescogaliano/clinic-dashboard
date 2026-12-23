/*
 * «Apri e cambia» (16/12/2026): passi fatti, cose da fare, medicine e parametri si cambiano con le stesse domande con cui si
 * inseriscono, già compilate. `eventi:quando` apre una domanda sola (dalla riga toccata), `eventi` il riassunto intero.
 * Qui anche ciò che nasce accanto: cosa ha detto il medico in una visita già segnata, e la cosa da fare prima o dopo.
 */
import { useMemo, useState } from 'react';
import { z } from 'zod';
import { curaIl, testoCura, DURATE_SINTOMO, Impegno, NOMI_DURATA, type Evento } from '@quadro/shared';
import { chiama, post } from '../api';
import { APassi, nomeMedicoDi, nomiAree, ScegliAree, ScegliGiorno, ScegliMedico, ScegliPosto, useUna, type PassoA } from './APassi';
import { chiedi } from './Conferma';
import { conHttps, corto, cortoEv, delEv, mese, oggiIso, TIPI_EVENTO, siPrenota } from './comuni';
import { azioni, type Dati } from './dati';
import { nomeNuovo, Testo } from './Guidato';
import { RigaCome, rigaVuota, salvaValori, testoAmbigui, valoriAmbigui, ValoriReferto, type Props, type RigaValore } from './Modulo';
import { FoglioNasceDa } from './Origini';
import { percorsi, percorsoDi } from './Percorsi';
import { Cerca, Lista, Riga, Sezione, type Opz } from './PezziVisita';
import { piuMesi } from './racconto';
import { comeSiPrende, doseConUnita, doseIl, icoCura, paroleCura, siConta, UNITA, unitaNota } from './scorte';
import { servePer } from './rami';
import { tipoEsame } from './cose';
const tog = (a: string[], k: string) => (a.includes(k) ? a.filter((x) => x !== k) : [...a, k]);

const Id = z.object({ id: z.string() }).passthrough();
const diverso = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
const unisci = (...x: (string | false | null | undefined)[]) => x.filter(Boolean).join(' · ');
const oraOk = (x: string) => !x || /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
const MODI: Opz[] = [{ k: 'presenza', t: 'Di persona', ico: '🏥' }, { k: 'telefono', t: 'Al telefono', ico: '📞' }, { k: 'messaggio', t: 'Per messaggio', ico: '💬' }, { k: 'email', t: 'Per email', ico: '✉️' }, { k: 'video', t: 'In video', ico: '🎥' }];
const tipiOpz = (l: string[], ora: string): Opz[] => [...new Set([...l, ora])].map((k) => ({ k, t: TIPI_EVENTO[k]?.eti ?? k, ico: TIPI_EVENTO[k]?.icona ?? '•' }));

/** Entro quando: fra uno, tre, sei, dodici mesi dal giorno dato, o un'altra data. */
export function ScegliEntro({ val, metti, dal, max, niente = 'Non c’è una scadenza' }: { val: string; metti: (x: string) => void; dal: string; max?: string | undefined; niente?: string }) {
  const m = ([[1, 'Fra un mese'], [3, 'Fra tre mesi'], [6, 'Fra sei mesi'], [12, 'Fra un anno']] as const).map(([n, t]) => ({ k: piuMesi(n, dal), t })).filter((x) => !max || x.k <= max);
  const [altro, setAltro] = useState(Boolean(val) && !m.some((x) => x.k === val)), [no, setNo] = useState(false);
  return <><Lista nome="Entro quando" chiude val={altro ? 'altro' : val || (no ? 'no' : '')} scegli={(k) => { setAltro(k === 'altro'); setNo(k === 'no'); metti(k === 'altro' ? val : k === 'no' ? '' : k); }} opz={[...m.map((x) => ({ k: x.k, t: x.t, s: corto(x.k), ico: '🗓️' })), { k: 'altro', t: 'Un’altra data', ico: '📅' }, { k: 'no', t: niente, ico: '➖' }]} />
    {altro && <label className="gd-campo"><span>Entro il</span><input type="date" min={oggiIso()} max={max} value={val} onChange={(e) => metti(e.target.value)} /></label>}</>;
}

/** «Da dove nasce», dentro il percorso: la riga con quello che c'è, e il foglio con la linea. */
function NasceDa({ d, nome, ico, val, metti, escludi, data, sintomo }: { d: Dati; nome: string; ico: string; val: string[]; metti: (x: string[]) => void; escludi: string | null; data: string | null; sintomo?: boolean }) {
  /* 21/12/2026 (Francesco): la scelta sta nel pannello, non in un foglio sopra; «da niente» vale come risposta */
  const di = useMemo(() => percorsoDi(percorsi(d)), [d]);
  return <FoglioNasceDa inline d={d} titolo={`Da dove nasce «${nome}»?`} ico={ico} ora={val} escludi={escludi} data={data} salva={metti} chiudi={() => undefined}
    primo={val[0] ? di.get(val[0])?.radice.id ?? null : escludi ? di.get(escludi)?.radice.id ?? null : null}
    {...(sintomo ? { niente: { t: 'Da niente in particolare', s: 'non nasce da una visita, un esame o un altro passo' } } : {})} />;
}
const nasceT = (d: Dati, l: string[]) => l.map((id) => { const e = d.eventi.find((x) => x.id === id); return e ? `«${e.tit}» ${delEv(e)}` : ''; }).filter(Boolean).join(' e ');
const medicoVero = async (personaId: string, k: string, una: ReturnType<typeof useUna>): Promise<string | null> => {
  const n = nomeNuovo(k).trim();
  return n ? (await una('medico', () => chiama(Id, `/api/persone/${personaId}/medici`, post({ nome: n })))).id : k.startsWith('nuovo:') ? null : k || null;
};

/* ---------------------------------------------------------------- un passo già fatto */
export function CambiaEvento({ richiesta, d, personaId, chiudi, salvato, uscita, cambia, ricarica }: Props) {
  const e = d.eventi.find((x) => x.id === richiesta.id) as Evento;
  const prima = useMemo(() => ({ tit: e.tit, tipo: e.tipo as string, modalita: (e.modalita || (e.tipo === 'visita' ? 'presenza' : '')) as string, data: e.data, mese: e.data_precisa === 'mese', ora: e.ora, momento: e.momento as string, fine: e.data_fine ?? '', medico: e.medico_id ?? '', chi: e.medico_id ? '' : e.chi,
    dove: e.dove, accompagna: e.accompagna, testo: e.testo, durata: e.durata as string, rimedio: e.rimedio, link: e.link_immagini,
    usi: e.usi.map((u) => ({ ...u, nuova: '' })) as UsoBozza[], aree: e.aree, origini: [...new Set([e.origine_id, ...e.anche_da].filter((x): x is string => Boolean(x)))],
    /* 21/12/2026: un sintomo si lega a una diagnosi anche dopo, come quando lo si scrive (il suo diario) */
    diagnosi: d.condizioni.filter((c) => c.referti.includes(e.id)).map((c) => c.id) }), [e, d.condizioni]);
  const [v, setV] = useState(prima), [righe, setRighe] = useState<RigaValore[]>([rigaVuota()]);
  const metti = (x: Partial<typeof v>) => setV((y) => ({ ...y, ...x }));
  const una = useUna();
  const visita = v.tipo === 'visita', esito = v.tipo === 'esame' || v.tipo === 'imaging', nota = v.tipo === 'nota';
  const a = visita ? 'a' : 'o', oggi = oggiIso();
  const nVal = d.misure.filter((m) => m.evento_id === e.id).length, scritti = righe.filter((r) => r.nome.trim() && r.valore.trim());
  const lungo = e.data_fine !== null || ['ricovero', 'intervento', 'fisioterapia', 'pronto_soccorso'].includes(e.genere);
  const quandoT = !v.data ? '' : v.mese ? `a ${mese(v.data)}` : unisci(v.fine ? `dal ${corto(v.data)} al ${corto(v.fine)}` : corto(v.data), v.ora ? `ore ${v.ora}` : v.momento);
  const ambigui = valoriAmbigui(d, righe);
  const passi: PassoA[] = [
    { k: 'cosa', nome: 'Cosa', tit: 'Che cosa è stato?', ico: TIPI_EVENTO[v.tipo]?.icona ?? '🏷️', val: unisci(v.tit.trim(), v.tit.trim() !== TIPI_EVENTO[v.tipo]?.eti && TIPI_EVENTO[v.tipo]?.eti), manca: !v.tit.trim() && 'Serve un nome, per esempio «Ecocardiogramma».', corpo: <><Testo eti="Come si chiama" val={v.tit} metti={(x) => metti({ tit: x })} />
      <Lista nome="Che cosa è" eti="Che cosa è" chiude val={v.tipo} scegli={(k) => metti({ tipo: k })} opz={tipiOpz(['visita', 'esame', 'imaging', 'nota'], e.tipo)} />
      {visita && <Lista nome="Come" eti="Come" chiude val={v.modalita} scegli={(k) => metti({ modalita: k })} opz={MODI} />}</> },
    { k: 'quando', nome: 'Quando', tit: `Quando è ${nota ? 'successo' : `stat${a} fatt${a}`}?`, ico: '📅', val: quandoT, manca: !v.data && 'Manca il giorno, o almeno il mese.', errore: (v.data > oggi && `È nel futuro: una cosa fatta ha una data passata. Se è ancora da fare, torna indietro e scegli «Non è stat${a} fatt${a}».`) || (!oraOk(v.ora) && 'L’ora va scritta come 08:30.') || (v.fine !== '' && v.fine < v.data && 'Finisce prima di cominciare: controlla le due date.'), corpo: <>
      <ScegliGiorno conMese val={{ data: v.data, mese: v.mese }} metti={(g) => metti({ data: g.data, mese: g.mese, ...(g.mese ? { ora: '', momento: '', fine: '' } : {}) })} />
      {esito && <p className="pv-nota">Il giorno in cui è stato fatto, non quello in cui è arrivato l’esito.</p>}
      {lungo && !v.mese && <Testo eti="Fino al · se è durato più giorni" tipo="date" val={v.fine} metti={(x) => metti({ fine: x })} />}
      {!v.mese && <Testo eti="A che ora · se lo ricordi" tipo="time" val={v.ora} metti={(x) => metti({ ora: x, momento: '' })} />}
      {!v.mese && !v.ora && <Lista nome="Momento" eti="O più o meno" chiude val={v.momento} scegli={(k) => metti({ momento: v.momento === k ? '' : k })} opz={[{ k: 'mattina', t: 'Di mattina', ico: '🌅' }, { k: 'pomeriggio', t: 'Di pomeriggio', ico: '☀️' }, { k: 'sera', t: 'Di sera', ico: '🌙' }]} />}</> },
    ...(!nota ? [{ k: 'chi', nome: 'Chi e dove', tit: 'Chi, e dove?', ico: '🩺', val: unisci(nomeMedicoDi(d, v.medico) || v.chi, v.dove), corpo: <><ScegliMedico d={d} eti="Il medico" val={v.medico} metti={(k) => metti({ medico: k, ...(k ? { chi: '' } : {}) })} />
      {!v.medico && e.chi && <Testo eti="O il nome com’è sul referto" val={v.chi} metti={(x) => metti({ chi: x })} />}<ScegliPosto d={d} val={v.dove} prima={[e.dove]} metti={(x) => metti({ dove: x })} /><Testo eti="Chi accompagnava · se qualcuno" val={v.accompagna} metti={(x) => metti({ accompagna: x })} /></> }] : []),
    /* 18/12 (appunto di Francesco): un sintomo si modifica con le stesse domande con cui si è scritto */
    ...(nota && !/^Misura:/.test(e.tit) ? [
      /* 0056: durata, medicine e rimedio sono campi; le medicine hanno la loro dose e il loro periodo (anche diversi dalla cura) */
      { k: 'durata', nome: 'Quanto è durato', tit: 'Quanto è durato?', ico: '⏱️', val: NOMI_DURATA[v.durata as keyof typeof NOMI_DURATA] ?? '',
        corpo: <><Lista nome="Durata" chiude val={v.durata} scegli={(k) => metti({ durata: v.durata === k ? '' : k })} opz={DURATE_SINTOMO.filter(Boolean).map((x) => ({ k: x, t: NOMI_DURATA[x], ico: '⏱️' }))} />
          <p className="pv-nota">Se è ancora in corso, lo chiudi con «È finito» nella scheda del sintomo: lì c’è anche «Come va», giorno per giorno.</p></> },
      { k: 'fatto', nome: 'Cosa è stato fatto', tit: 'Cosa è stato fatto?', ico: '🩹', val: unisci(v.usi.map((u) => nomeUso(u, d)).join(', '), v.rimedio),
        corpo: <MedicineSintomo d={d} usi={v.usi} dal={v.data} metti={(usi) => metti({ usi })} rimedio={v.rimedio} mettiRimedio={(x) => metti({ rimedio: x })} /> },
      { k: 'diagnosi', nome: 'Di quale diagnosi', tit: 'Di quale diagnosi è?', ico: '🏷️', val: d.condizioni.filter((c) => v.diagnosi.includes(c.id)).map((c) => c.nome).join(' · ') || 'di nessuna',
        corpo: <>{d.condizioni.length ? <Lista multi nome="Diagnosi" val={v.diagnosi} scegli={(k) => metti({ diagnosi: v.diagnosi.includes(k) ? v.diagnosi.filter((x) => x !== k) : [...v.diagnosi, k] })}
          opz={[...d.condizioni].sort((a, b) => Number(['attivo', 'cronico'].includes(b.stato)) - Number(['attivo', 'cronico'].includes(a.stato)) || a.nome.localeCompare(b.nome)).map((c) => ({ k: c.id, t: c.nome, s: ['attivo', 'cronico'].includes(c.stato) ? undefined : 'non più attiva', ico: '🏷️' }))} />
          : <p className="pv-nota">Non ci sono ancora diagnosi: si aggiungono dal Quadro clinico.</p>}
          <p className="pv-nota">Va nel diario della diagnosi: lo ritrovi aprendola, da mostrare al medico. Se non è legato a nessuna, lascia tutto vuoto.</p></> }] : []),
    { k: 'detto', nome: visita ? 'Cosa ha detto' : esito ? 'Cosa dice il referto' : 'Cosa è successo', tit: visita ? 'Cosa ha detto il medico?' : esito ? 'Cosa dice il referto?' : 'Cosa è successo?', ico: '💬', val: v.testo.trim().slice(0, 140), corpo: <><Testo lungo eti={visita ? 'A parole, come lo ricordi' : esito ? 'Le conclusioni, come sono scritte' : 'Con parole tue'} val={v.testo} metti={(x) => metti({ testo: x })} ph={visita ? 'per esempio: pressione buona, continuare la terapia, esami fra 3 mesi' : ''} />
      {v.tipo === 'imaging' && <Testo eti="Link alle immagini · se c’è" val={v.link} metti={(x) => metti({ link: x })} ph="l’indirizzo del portale del centro" />}</> },
    ...(esito || visita || (nota && /^Misura:/.test(e.tit)) ? [{ k: 'valori', nome: 'Valori', tit: 'Quali valori aggiungi?', ico: '📊', val: [nVal && `${nVal} già scritti`, scritti.length && `${scritti.length} da aggiungere`].filter(Boolean).join(' · '), errore: ambigui.length > 0 && testoAmbigui(ambigui), corpo: <>{nVal > 0 && <p className="pv-nota">Ce ne sono già {nVal}: per correggerne uno, toccalo nella scheda.</p>}<ValoriReferto d={d} righe={righe} setRighe={setRighe} /></> }] : []),
    { k: 'nasce', nome: 'Da dove nasce', tit: 'Da dove nasce?', ico: '🚇', val: nasceT(d, v.origini) || (nota ? 'da niente in particolare' : 'è l’inizio'), corpo: <NasceDa d={d} nome={v.tit || 'questo passo'} ico={TIPI_EVENTO[v.tipo]?.icona ?? '•'} val={v.origini} metti={(x) => metti({ origini: x })} escludi={e.id} data={v.data} sintomo={nota} /> },
    { k: 'aree', nome: 'Parti del corpo', tit: 'Che parte del corpo?', ico: '🫀', val: nomiAree(d, v.aree), corpo: <ScegliAree d={d} val={v.aree} metti={(x) => metti({ aree: x })} /> },
  ];
  async function salva() {
    const medico_id = v.medico !== prima.medico ? await medicoVero(personaId, v.medico, una) : e.medico_id;
    const nomeM = nomeMedicoDi(d, v.medico);
    const dopo: Record<string, unknown> = { tit: v.tit.trim(), tipo: v.tipo, data: v.data, data_precisa: v.mese ? 'mese' : 'giorno', ora: v.mese ? '' : v.ora, momento: v.mese || v.ora ? '' : v.momento, data_fine: v.mese || !v.fine || v.fine === v.data ? null : v.fine, medico_id, chi: medico_id === e.medico_id && medico_id ? e.chi : medico_id ? nomeM || e.chi : v.chi.trim(), dove: v.dove.trim(), accompagna: v.accompagna.trim(), testo: v.testo.trim(), aree: v.aree, ...(nota ? { durata: v.durata, rimedio: v.rimedio.trim() } : {}), ...(v.tipo === 'imaging' ? { link_immagini: conHttps(v.link) } : {}), ...(visita ? { modalita: v.modalita } : e.modalita ? { modalita: '' } : {}) };
    const ora = e as unknown as Record<string, unknown>;
    const m: Record<string, unknown> = Object.fromEntries(Object.entries(dopo).filter(([k, x]) => diverso(x, ora[k]) && !(k === 'modalita' && !ora[k] && x === 'presenza')));
    if (diverso(v.origini, prima.origini)) { m.origine_id = v.origini[0] ?? null; m.anche_da = v.origini.slice(1); }
    if (Object.keys(m).length) await una('passo', () => azioni.modifica('eventi', e.id, m));
    for (const c of v.diagnosi) if (!prima.diagnosi.includes(c)) await una(`dg${c}`, () => azioni.collegaReferto(c, e.id));
    for (const c of prima.diagnosi) if (!v.diagnosi.includes(c)) await una(`dt${c}`, () => azioni.togliReferto(c, e.id));
    /* 0056: le medicine del sintomo, una per una: tolte, cambiate, aggiunte */
    if (nota) {
      for (const u of e.usi) if (!v.usi.some((x) => x.id === u.id)) await una(`via${u.id}`, () => chiama(z.unknown(), `/api/medicine-sintomo/${u.id}`, { method: 'DELETE' }));
      for (const x of v.usi) {
        const u = e.usi.find((y) => y.id === x.id);
        if (u) { const cambi = Object.fromEntries((['dose', 'quanto', 'dal', 'al'] as const).filter((k) => (x[k] || null) !== (u[k] || null)).map((k) => [k, k === 'al' ? x.al || null : x[k]]));
          if (Object.keys(cambi).length) await una(`cm${x.id}`, () => chiama(z.unknown(), `/api/medicine-sintomo/${x.id}`, { method: 'PATCH', body: JSON.stringify(cambi) })); }
        else await una(`nm${x.id}`, () => chiama(z.unknown(), `/api/eventi/${e.id}/medicine`, post({ farmaco_id: x.farmaco_id || null, nuova: x.farmaco_id ? null : { nome: x.nuova.trim() }, dose: x.dose, quanto: x.quanto, dal: x.dal || v.data, al: x.al || null })));
      }
    }
    if (scritti.length) await una('valori', () => salvaValori(d, personaId, e.id, v.data, v.aree[0] ?? 'generale', righe));
    /* 14/12/2026 (prova caregiver B12): le cose nate da qui con il vecchio giorno o il vecchio medico si aggiornano insieme, se si vuole */
    const cambiaG = v.data !== e.data && !v.mese, cambiaM = medico_id !== e.medico_id;
    const imp = cambiaM ? d.agenda.filter((x) => x.origine_id === e.id && !x.fatto && x.medico_id === e.medico_id) : [];
    const dia = cambiaG ? d.condizioni.filter((x) => x.origine_id === e.id && x.dal === e.data) : [];
    const doc = cambiaG ? d.documenti.filter((x) => x.evento_id === e.id && x.data_doc === e.data) : [];
    if (imp.length || dia.length || doc.length) {
      const voci = [imp.length && `${imp.length === 1 ? 'il controllo nato da qui' : `${imp.length} impegni nati da qui`}: medico ${nomeM || 'nessuno'}`, dia.length && `${dia.length === 1 ? 'la diagnosi' : `${dia.length} diagnosi`}: «da quando» ${corto(v.data)}`, doc.length && `${doc.length === 1 ? 'il documento' : `${doc.length} documenti`}: data ${corto(v.data)}`].filter(Boolean);
      if (await chiedi('Aggiorno anche le cose nate da qui?', `Avevano il vecchio ${[cambiaG && 'giorno', cambiaM && 'medico'].filter(Boolean).join(' e ')}:\n• ${voci.join('\n• ')}`, { si: 'Sì, aggiorna' })) {
        for (const x of imp) await una(`i${x.id}`, () => azioni.modifica('agenda', x.id, { medico_id }));
        for (const x of dia) await una(`d${x.id}`, () => azioni.modifica('condizioni', x.id, { dal: v.data }));
        for (const x of doc) await una(`f${x.id}`, () => azioni.modifica('allegati', x.id, { data_doc: v.data }));
      }
    }
    /* scritto per la prima volta cosa ha detto: subito dopo, cosa ha deciso */
    if (e.tipo === 'visita' && visita && !e.testo.trim() && v.testo.trim() && ricarica) { await ricarica(); cambia({ cosa: 'prescrizioni:deciso', id: e.id }); return; }
    await salvato();
  }
  return <APassi ico={TIPI_EVENTO[e.tipo]?.icona ?? '•'} tit={e.tit || 'Questo passo'} sub={cortoEv(e)} passi={passi} cambia da={richiesta.cosa.split(':')[1]} frase={unisci(v.tit.trim(), quandoT, nomeMedicoDi(d, v.medico))} sporco={diverso(v, prima) || scritti.length > 0} salva={salva} chiudi={chiudi} uscita={uscita} />;
}

/* ---------------------------------------------------------------- una cosa da fare */
export function CambiaImpegno({ richiesta, d, personaId, chiudi, salvato, uscita, cambia, passaA, ricarica }: Props) {
  const s = [...d.agenda, ...d.nonSiFa].find((x) => x.id === richiesta.id) as Impegno;
  const imp = s.passaggi.find((x) => x.chiave === 'impegnativa');
  const prima = useMemo(() => ({ tit: s.tit, tipo: s.tipo, modo: s.data ? 'giorno' : 'senza', data: s.data ?? '', ora: s.ora, entro: s.entro ?? '', dove: s.dove, indirizzo: s.indirizzo, telefono: s.telefono, codice: s.codice, medico: s.medico_id ?? '', chi: s.medico_id ? '' : s.chi,
    ricetta: s.nre ? 'nre' : imp?.stato === 'saltato' ? 'no' : imp?.stato === 'fatto' ? 'carta' : imp?.chiesto_il ? 'chiesta' : imp ? 'manca' : '', chiesto: imp?.chiesto_il ?? '', ricDa: imp?.medico_id ?? '', arrivata: imp?.stato === 'fatto' ? imp.fatto_il ?? '' : '', nre: s.nre, nre_scade: s.nre_scade ?? '', priorita: s.priorita as string, aree: s.aree, per: servePer(s), origini: [...new Set([s.origine_id, ...s.anche_da].filter((x): x is string => Boolean(x)))] }), [s, imp]);
  /* «ho prenotato»: si arriva già sul giorno */
  const [, passoK, gia] = richiesta.cosa.split(':');
  const [v, setV] = useState({ ...prima, ...(gia === 'giorno' && !s.data ? { modo: 'giorno' } : {}),
    /* «ho la ricetta» e «l'ho chiesta» arrivano già con la risposta giusta davanti: mai «non ancora» */
    ...(gia === 'ho' && imp?.stato === 'da_fare' ? { ricetta: '', arrivata: oggiIso() } : gia === 'chiesta' && imp?.stato === 'da_fare' ? { ricetta: 'chiesta', chiesto: prima.chiesto || oggiIso(), ricDa: prima.ricDa || (d.medici.find((m) => m.di_base)?.id ?? '') } : {}) });
  const metti = (x: Partial<typeof v>) => setV((y) => ({ ...y, ...x }));
  const una = useUna();
  const oggi = oggiIso(), posto = siPrenota({ tipo: v.tipo, genere: s.genere }), pratica = !posto && v.tipo !== 'sentire';
  const quandoT = v.modo === 'giorno' ? (v.data ? unisci(corto(v.data), v.ora && `ore ${v.ora}`) : '') : v.entro ? `${posto ? 'da prenotare' : 'da fare'} entro il ${corto(v.entro)}` : posto ? 'da prenotare' : 'senza un giorno';
  /* prima ciò che è già scelto, poi lo stesso percorso, poi visite, esami e il resto */
  const di = percorsoDi(percorsi(d)), perc = (x: Impegno) => (x.origine_id ? di.get(x.origine_id)?.radice.id : undefined), mio = perc(s), giaPer = servePer(s);
  const peso = (x: Impegno) => (giaPer.includes(x.id) ? 0 : 10) + (mio && perc(x) === mio ? 0 : 4) + (x.tipo === 'visita' ? 0 : x.tipo === 'esame' || x.tipo === 'imaging' ? 1 : 2);
  const serve = d.agenda.filter((x) => x.id !== s.id && !x.fatto && !servePer(x).includes(s.id)).sort((x, y) => peso(x) - peso(y));
  const R: Record<string, string> = { nre: 'ricetta elettronica', carta: 'su carta o in foto', no: 'non serve', manca: 'ancora da chiedere', chiesta: 'chiesta, la aspetto' };
  const passi: PassoA[] = [
    { k: 'cosa', nome: 'Cosa', tit: 'Che cosa è?', ico: TIPI_EVENTO[v.tipo]?.icona ?? '🏷️', val: unisci(v.tit.trim(), v.tit.trim() !== TIPI_EVENTO[v.tipo]?.eti && TIPI_EVENTO[v.tipo]?.eti), manca: !v.tit.trim() && 'Serve un nome, per esempio «Ecocardiogramma».', corpo: <><Testo eti="Come si chiama" val={v.tit} metti={(x) => metti({ tit: x })} />
      {!s.fatto && <Lista nome="Che cosa è" eti="Che cosa è" chiude val={v.tipo} scegli={(k) => metti({ tipo: k as 'visita' })} opz={tipiOpz(['visita', 'sentire', 'esame', 'imaging', 'vaccino', 'certificato', 'terapia', 'altro'], s.tipo)} />}</> },
    ...(!s.fatto ? [{ k: 'quando', nome: 'Quando', tit: 'Quando?', ico: '📅', val: quandoT, manca: v.modo === 'giorno' && !v.data && `Scegli il giorno, o segna che ${posto ? 'è ancora da prenotare' : 'non c’è ancora'}.`, errore: (v.modo === 'giorno' && v.data !== '' && v.data !== s.data && v.data < oggi && 'Quel giorno è già passato: se è stata fatta, torna alla scheda e tocca «Com’è andata?».') || (!oraOk(v.ora) && 'L’ora va scritta come 08:30.'), corpo: <>
      <Lista nome="Com’è adesso" chiude val={v.modo} scegli={(k) => metti({ modo: k })} opz={[{ k: 'giorno', t: posto ? 'È prenotata, so il giorno' : 'C’è un giorno preciso', ico: '📅' }, { k: 'senza', t: posto ? 'È ancora da prenotare' : 'Non ha un giorno preciso', s: 'con una scadenza, o senza', ico: '⏳' }]} />
      {v.modo === 'giorno' ? <div className="gd-due"><label className="gd-campo"><span>Giorno</span><input type="date" min={oggi} value={v.data} onChange={(x) => metti({ data: x.target.value })} /></label><label className="gd-campo"><span>Ora · se c’è</span><input type="time" value={v.ora} onChange={(x) => metti({ ora: x.target.value })} /></label></div> : <ScegliEntro dal={oggi} val={v.entro} metti={(x) => metti({ entro: x })} />}
      {posto && v.modo === 'giorno' && <Testo eti="Codice della prenotazione · se ce l’hai" val={v.codice} metti={(x) => metti({ codice: x })} />}</> }] : []),
    { k: 'dove', nome: pratica ? 'Dove' : 'Chi e dove', tit: pratica ? 'Dove?' : 'Chi, e dove?', ico: '📍', val: unisci(nomeMedicoDi(d, v.medico) || v.chi, v.dove, v.telefono), corpo: <><ScegliMedico d={d} eti="Il medico" val={v.medico} metti={(k) => { const m = d.medici.find((x) => x.id === k); metti({ medico: k, ...(k ? { chi: '' } : {}), ...(m && !v.dove ? { dove: m.struttura, indirizzo: v.indirizzo || m.struttura_indirizzo || m.indirizzo, telefono: v.telefono || m.struttura_tel || m.tel } : {}) }); }} />
      {!v.medico && s.chi && <Testo eti="O il nome scritto a mano" val={v.chi} metti={(x) => metti({ chi: x })} />}<ScegliPosto d={d} val={v.dove} prima={[s.dove]} metti={(x) => metti({ dove: x })} /><Testo eti="Indirizzo, per la mappa" val={v.indirizzo} metti={(x) => metti({ indirizzo: x })} ph="via e città" /><Testo eti="Telefono del posto" tipo="tel" val={v.telefono} metti={(x) => metti({ telefono: x })} /></> },
    ...(imp ? [{ k: 'ricetta', nome: 'La ricetta', tit: 'C’è la ricetta del medico?', ico: '📋', manca: !v.ricetta && 'Scegli com’è la ricetta.', val: unisci(R[v.ricetta], v.ricetta === 'chiesta' && v.chiesto && `il ${corto(v.chiesto)}`, v.ricetta === 'nre' && v.nre, v.priorita && `priorità ${v.priorita}`), errore: (v.ricetta === 'chiesta' && !v.chiesto && 'Scrivi il giorno in cui l’hai chiesta.') || (v.chiesto > oggi && 'La data della richiesta è nel futuro.') || ((v.ricetta === 'nre' || v.ricetta === 'carta') && (v.arrivata > oggi ? 'La data di arrivo è nel futuro.' : v.arrivata && v.chiesto && v.arrivata < v.chiesto && 'È arrivata prima di essere stata chiesta: controlla i giorni.')) || v.ricetta === 'nre' && v.nre.trim() !== '' && v.nre.replace(/\s/g, '').length < 6 && 'Il numero della ricetta sembra troppo corto: controllalo, o lascialo vuoto e aggiungilo dopo.', corpo: <>
      <Lista nome="La ricetta" chiude val={v.ricetta} scegli={(k) => metti({ ricetta: k, ...(k === 'chiesta' ? { chiesto: v.chiesto || oggi, ricDa: v.ricDa || (d.medici.find((m) => m.di_base)?.id ?? '') } : {}), ...((k === 'nre' || k === 'carta') && !v.arrivata ? { arrivata: oggi } : {}) })} opz={[{ k: 'nre', t: 'Sì, elettronica', s: 'un numero per messaggio, o sul promemoria', ico: '📱' }, { k: 'carta', t: 'Sì, su carta o in foto', s: 'la puoi caricare', ico: '📄' }, { k: 'chiesta', t: 'L’ho chiesta, la aspetto', s: 'quando, e a chi', ico: '📨' }, { k: 'manca', t: 'Non ancora', s: 'resta da chiedere', ico: '⏳' }, { k: 'no', t: 'Non serve', s: 'accesso diretto, o privatamente', ico: '🚫' }]} />
      {v.ricetta === 'chiesta' && <><Testo eti="Chiesta il" tipo="date" val={v.chiesto} metti={(x) => metti({ chiesto: x })} /><ScegliMedico d={d} eti="A chi" val={v.ricDa} metti={(x) => metti({ ricDa: x })} /></>}
      {(v.ricetta === 'nre' || v.ricetta === 'carta') && <Testo eti={v.chiesto ? `Arrivata il · chiesta il ${corto(v.chiesto)}` : 'Arrivata il'} tipo="date" val={v.arrivata} metti={(x) => metti({ arrivata: x })} />}
      {v.ricetta === 'nre' && <div className="gd-due"><Testo eti="Numero (NRE) · se l’hai" val={v.nre} metti={(x) => metti({ nre: x })} ph="0801A4 12345" /><Testo eti="Vale fino al" tipo="date" val={v.nre_scade} metti={(x) => metti({ nre_scade: x })} /></div>}
      {(v.ricetta === 'nre' || v.ricetta === 'carta') && <Lista nome="Priorità" eti="La lettera della priorità · se c’è" chiude val={v.priorita} scegli={(k) => metti({ priorita: v.priorita === k ? '' : k })} opz={[{ k: 'U', t: 'U · urgente', s: 'entro 72 ore', ico: '🔴' }, { k: 'B', t: 'B · breve', s: 'entro 10 giorni', ico: '🟠' }, { k: 'D', t: 'D · differibile', s: 'entro 30 giorni le visite, 60 gli esami', ico: '🟡' }, { k: 'P', t: 'P · programmata', s: 'entro 120 giorni', ico: '🟢' }]} />}</> }] : []),
    { k: 'nasce', nome: 'Da dove nasce', tit: 'Da dove nasce?', ico: '🚇', val: nasceT(d, v.origini) || 'è l’inizio', corpo: <NasceDa d={d} nome={v.tit || 'questa cosa'} ico={TIPI_EVENTO[v.tipo]?.icona ?? '📌'} val={v.origini} metti={(x) => metti({ origini: x })} escludi={null} data={null} /> },
    ...(serve.length ? [{ k: 'per', nome: 'Serve per', tit: 'Prepara un’altra cosa?', ico: '⬅️', val: d.agenda.filter((x) => v.per.includes(x.id)).map((x) => x.tit).join(', '), corpo: <Cerca ph="Cerca in agenda" eti="Va fatta prima di" mostra={serve.length > 5}>{(q) => <Lista nome="Va fatta prima di" multi val={v.per.length ? v.per : ['no']} scegli={(k) => metti({ per: k === 'no' ? [] : tog(v.per, k) })} opz={[...serve.filter((x) => v.per.includes(x.id) || !q || x.tit.toLowerCase().includes(q)).slice(0, 6).map((x) => ({ k: x.id, t: x.tit, s: x.data ? corto(x.data) : siPrenota(x) ? 'da prenotare' : 'da fare', ico: TIPI_EVENTO[x.tipo]?.icona ?? '📌' })), { k: 'no', t: 'Di niente', ico: '➖' }]} />}</Cerca> }] : []),
    { k: 'aree', nome: 'Parti del corpo', tit: 'Che parte del corpo?', ico: '🫀', val: nomiAree(d, v.aree), corpo: <ScegliAree d={d} val={v.aree} metti={(x) => metti({ aree: x })} /> },
  ];
  async function salva() {
    const medico_id = v.medico !== prima.medico ? await medicoVero(personaId, v.medico, una) : s.medico_id;
    const dopo: Record<string, unknown> = { tit: v.tit.trim(), ...(s.fatto ? {} : { tipo: v.tipo }), dove: v.dove.trim(), indirizzo: v.indirizzo.trim(), telefono: v.telefono.trim(), codice: v.codice.trim(), medico_id, chi: medico_id === s.medico_id && medico_id ? s.chi : medico_id ? nomeMedicoDi(d, v.medico) || s.chi : v.chi.trim(), aree: v.aree, per_id: v.per[0] ?? null, anche_per: v.per.slice(1),
      nre: v.ricetta === 'nre' ? v.nre.replace(/\s+/g, ' ').trim() : v.ricetta ? '' : s.nre, nre_scade: v.ricetta === 'nre' ? v.nre_scade || null : v.ricetta ? null : s.nre_scade, priorita: v.priorita };
    const ora = s as unknown as Record<string, unknown>;
    const m: Record<string, unknown> = Object.fromEntries(Object.entries(dopo).filter(([k, x]) => diverso(x, ora[k])));
    if (diverso(v.origini, prima.origini)) { m.origine_id = v.origini[0] ?? null; m.anche_da = v.origini.slice(1); }
    if (!s.fatto && v.modo === 'senza' && s.data) await una('sfissa', () => azioni.sfissa(s.id));
    if (!s.fatto && v.modo === 'senza' && (v.entro || null) !== s.entro) m.entro = v.entro || null;
    if (Object.keys(m).length) await una('impegno', () => azioni.modifica('agenda', s.id, m));
    if (!s.fatto && v.modo === 'giorno' && (v.data !== s.data || v.ora !== s.ora)) await una('fissa', () => azioni.fissa(s.id, v.data, v.ora));
    if (imp && (v.ricetta !== prima.ricetta || v.chiesto !== prima.chiesto || v.ricDa !== prima.ricDa || v.arrivata !== prima.arrivata)) {
      const ricDa = v.ricDa !== prima.ricDa ? await medicoVero(personaId, v.ricDa, una) : imp.medico_id;
      await una('ricetta', () => azioni.passaggio(imp.id, v.ricetta === 'manca' ? { stato: 'da_fare', chiesto_il: null } : v.ricetta === 'chiesta' ? { stato: 'da_fare', chiesto_il: v.chiesto, medico_id: ricDa }
        : v.ricetta === 'no' ? { stato: 'saltato', chiesto_il: null } : { stato: 'fatto', fatto_il: v.arrivata || oggi }));
    }
    /* la ricetta su carta: subito dopo, la foto */
    if (imp && v.ricetta === 'carta' && prima.ricetta !== 'carta' && ricarica) { await ricarica(); cambia({ cosa: `documento:impegnativa:s:${s.id}`, id: null }); return; }
    await salvato();
  }
  return <APassi ico={TIPI_EVENTO[s.tipo]?.icona ?? '📌'} tit={s.tit} sub={s.data ? cortoEv(s) : 'da fare'} passi={passi} cambia da={passoK || undefined} frase={unisci(v.tit.trim(), quandoT, v.dove)} sporco={diverso(v, prima)} salva={salva} chiudi={chiudi} uscita={uscita}
    fondo={!s.fatto && <Sezione eti="E per arrivare pronti"><Riga ico="🎒" t="Prepararsi" s="cosa portare, domande, preparazione, chi accompagna, perché e costo" apri={() => (passaA ?? cambia)({ cosa: `prepararsi:${s.id}`, id: null })} /></Sezione>} />;
}

/* ---------------------------------------------------------------- una medicina */
export function CambiaMedicina({ richiesta, d, chiudi, salvato, uscita, ricarica }: Props) {
  const f = d.farmaci.find((x) => x.id === richiesta.id)!;
  const prima = useMemo(() => ({ nome: f.nome, principio: f.principio, perche: f.perche, nota: f.nota, dal: f.dal, fine: f.fine ?? '', trattamento: f.trattamento, unita: f.unita, quante: f.scorta_quantita === null ? '' : String(f.scorta_quantita).replace('.', ','), contate: f.scorta_data ?? '', aree: f.aree, origine: f.origine_id ?? '', prende: f.sospeso ? 'no' : 'si', smessa: f.sospeso?.data ?? oggiIso(), motivo: f.sospeso?.motivo ?? '' }), [f]);
  const [v, setV] = useState(prima);
  const metti = (x: Partial<typeof v>) => setV((y) => ({ ...y, ...x }));
  const una = useUna();
  const oggi = oggiIso();
  const visite = d.eventi.filter((e) => e.tipo === 'visita' || e.id === v.origine).sort((a, b) => Number(b.id === v.origine) - Number(a.id === v.origine) || b.data.localeCompare(a.data));
  const w = paroleCura({ nome: v.nome, unita: v.unita }), passi: PassoA[] = [
    { k: 'nome', nome: 'Quale cura', tit: 'Che cura è?', ico: icoCura(f), val: unisci(v.nome.trim(), v.principio), manca: !v.nome.trim() && 'Serve il nome scritto sulla scatola.', corpo: <><Testo eti="Il nome sulla scatola" val={v.nome} metti={(x) => metti({ nome: x })} /><Testo eti="Principio attivo · se lo sai" val={v.principio} metti={(x) => metti({ principio: x })} ph="sotto il nome, in piccolo" /></> },
    { k: 'unita', nome: 'In cosa si conta', tit: 'In cosa si conta?', ico: unitaNota(v.unita)?.ico ?? '💧', val: unitaNota(v.unita)?.t ?? v.unita, corpo: <><Lista nome="In cosa si conta" val={unitaNota(v.unita)?.k ?? ''} scegli={(k) => metti({ unita: k })} opz={UNITA} /><p className="gd-sotto">Dice anche che cos’è: una medicina da prendere, una pomata, una medicazione. Le dosi già segnate restano con i numeri di prima.</p></> },
    { k: 'come', nome: w.come, tit: `${w.come}?`, ico: '⏰', val: unisci(doseIl(f, oggi).dose, comeSiPrende(f, d.farmaci), v.nota.trim()), corpo: <><RigaCome f={f} d={d} {...(ricarica ? { ricarica } : {})} /><Testo lungo eti={`Da ricordare quando ${w.si}`} val={v.nota} metti={(x) => metti({ nota: x })} ph="per esempio: con un bicchiere d’acqua, non sdraiarsi subito" /></> },
    { k: 'perche', nome: 'A cosa serve', tit: 'A cosa serve?', ico: '❔', val: v.perche.trim(), corpo: <Testo lungo eti="Con le parole del medico" val={v.perche} metti={(x) => metti({ perche: x })} /> },
    { k: 'chi', nome: 'Chi l’ha decisa', tit: 'In quale visita è stata decisa?', ico: '🩺', val: nasceT(d, v.origine ? [v.origine] : []), corpo: <Cerca ph="Cerca una visita" mostra={visite.length > 5}>{(q) => <Lista nome="In quale visita" val={v.origine || 'no'} scegli={(k) => metti({ origine: k === 'no' ? '' : k })} opz={[...visite.filter((e) => !q || `${e.tit} ${e.dove} ${cortoEv(e)}`.toLowerCase().includes(q)).slice(0, q ? 10 : 5).map((e) => ({ k: e.id, t: e.tit, s: cortoEv(e), ico: '🩺' })), { k: 'no', t: 'Non si sa, o la prendeva già', ico: '🤷' }]} />}</Cerca> },
    { k: 'periodo', nome: 'Da quando', tit: 'Da quando, e fino a quando?', ico: '📅', val: unisci(v.dal && `dal ${corto(v.dal)}`, v.fine && `fino al ${corto(v.fine)}`), errore: v.fine !== '' && v.dal !== '' && v.fine < v.dal && 'Finisce prima di cominciare: controlla le due date.', corpo: <><Testo eti="Dal" tipo="date" val={v.dal} metti={(x) => metti({ dal: x })} /><Testo eti="Fino al · se ha una fine" tipo="date" val={v.fine} metti={(x) => metti({ fine: x })} /><Testo eti="Fa parte di una cura · se vuoi" val={v.trattamento} metti={(x) => metti({ trattamento: x })} ph="per esempio: antibiotico dopo l’intervento" /></> },
    ...(siConta({ nome: v.nome, unita: v.unita }) || v.quante !== '' ? [{ k: 'scorta', nome: 'Quante ne restano', tit: 'Quante ne restano?', ico: '📦', val: v.quante !== '' ? unisci(`${v.quante} ${v.unita || 'dosi'}`, v.contate && `contate il ${corto(v.contate)}`) : '', errore: v.quante.trim() !== '' && !/^\d+([.,]\d+)?$/.test(v.quante.trim()) && 'Scrivi un numero: conta tutte quelle in casa.', corpo: <><Testo eti={`Conta tutte quelle in casa${v.unita ? `, in ${v.unita}` : ''}`} val={v.quante} metti={(x) => metti({ quante: x, contate: oggi })} ph="per esempio: 30" /><Testo eti="Contate il" tipo="date" val={v.contate} metti={(x) => metti({ contate: x })} /></> } as PassoA] : []),
    { k: 'smessa', nome: w.ancora, tit: w.ancora, ico: '⏸️', val: v.prende === 'si' ? 'sì' : `no, dal ${corto(v.smessa)}`, errore: v.prende === 'no' && v.smessa > oggi && 'È nel futuro: per una fine già decisa scrivi «fino al» in «Da quando».', corpo: <><Lista nome="La prende ancora" val={v.prende} scegli={(k) => metti({ prende: k })} opz={[{ k: 'si', t: 'Sì', ico: '✅' }, { k: 'no', t: 'No, ha smesso', s: 'resta nella storia delle cure', ico: '⏸️' }]} />{v.prende === 'no' && <><Testo eti="Da quando" tipo="date" val={v.smessa} metti={(x) => metti({ smessa: x })} /><Testo lungo eti="Perché · se vuoi" val={v.motivo} metti={(x) => metti({ motivo: x })} /></>}</> },
    { k: 'aree', nome: 'Parti del corpo', tit: 'Che parte del corpo?', ico: '🫀', val: nomiAree(d, v.aree), corpo: <ScegliAree d={d} val={v.aree} metti={(x) => metti({ aree: x })} /> },
  ];
  async function salva() {
    const q = v.quante.trim() === '' ? null : Number(v.quante.replace(',', '.'));
    const dopo: Record<string, unknown> = { nome: v.nome.trim(), principio: v.principio.trim(), perche: v.perche.trim(), nota: v.nota.trim(), dal: v.dal, fine: v.fine, trattamento: v.trattamento.trim(), unita: v.unita.trim(), scorta_quantita: q, scorta_data: q === null ? v.contate : v.contate || oggi, aree: v.aree, origine_id: v.origine || null };
    const ora = f as unknown as Record<string, unknown>;
    const m = Object.fromEntries(Object.entries(dopo).filter(([k, x]) => diverso(x || null, ora[k] || null) || (k === 'scorta_quantita' && x !== ora[k])));
    /* l'unità nuova vale anche nelle parole della dose, di oggi e dei cambi già scritti */
    const dose2 = doseConUnita(f.dose, f.unita, v.unita); if (dose2 !== f.dose) m.dose = dose2;
    for (const x of f.fasi) { const y = doseConUnita(x.dose, f.unita, v.unita); if (y !== x.dose) await una(`fase:${x.id}`, () => azioni.modifica('fasi', x.id, { dose: y })); }
    if (Object.keys(m).length) await una('medicina', () => azioni.modifica('farmaci', f.id, m));
    if (v.prende === 'no' && (!f.sospeso || v.smessa !== prima.smessa || v.motivo !== prima.motivo)) await una('smessa', () => chiama(z.unknown(), `/api/farmaci/${f.id}/sospendi`, post({ data: v.smessa, motivo: v.motivo.trim() })));
    if (v.prende === 'si' && f.sospeso) await una('ripresa', () => chiama(z.unknown(), `/api/farmaci/${f.id}/riprendi`, post()));
    await salvato();
  }
  return <APassi ico={icoCura(f)} col="var(--terapia)" tit={f.nome} sub={unisci(doseIl(f, oggi).dose, comeSiPrende(f, d.farmaci))} passi={passi} cambia da={richiesta.cosa.split(':')[1]} sporco={diverso(v, prima)} salva={salva} chiudi={chiudi} uscita={uscita}
    fondo={<Sezione eti="Se è sbagliata"><Riga ico="🗑️" t="Eliminala" s={`solo se è stata inserita per errore; se ha smesso, usa «${w.ancora}»`} apri={() => void chiedi(`Eliminare «${f.nome}»?`, 'Si toglie anche la storia delle dosi. La trovi per 30 giorni in «Tolti di recente».', { si: 'Elimina', rosso: true }).then(async (ok) => { if (ok) { await azioni.elimina('farmaci', f.id); await salvato(); } })} /></Sezione>} />;
}

/* ---------------------------------------------------------------- un parametro, un gruppo di valori */
export function CambiaParametro({ richiesta, d, chiudi, salvato, uscita }: Props) {
  const gruppo = richiesta.cosa.startsWith('pannelli');
  const g = d.pannelli.find((x) => x.id === richiesta.id), a0 = d.analiti.find((x) => x.id === richiesta.id);
  const prima = useMemo(() => ({ nome: (gruppo ? g?.nome : a0?.nome) ?? '', comune: (gruppo ? g?.umano : a0?.comune) ?? '', um: a0?.um ?? '', spiega: a0?.spiega ?? '', aree: a0?.aree ?? [] }), [gruppo, g, a0]);
  const [v, setV] = useState(prima);
  const metti = (x: Partial<typeof v>) => setV((y) => ({ ...y, ...x }));
  const passi: PassoA[] = [
    { k: 'nome', nome: 'Come si chiama', tit: 'Come si chiama?', ico: '📊', val: unisci(v.nome.trim(), v.comune), manca: !v.nome.trim() && 'Serve un nome.', corpo: <><Testo eti={gruppo ? 'Nome del gruppo' : 'Il nome stampato sui referti'} val={v.nome} metti={(x) => metti({ nome: x })} /><Testo eti="In parole semplici" val={v.comune} metti={(x) => metti({ comune: x })} ph={gruppo ? '' : 'per esempio: colesterolo cattivo'} /></> },
    ...(gruppo ? [] : [{ k: 'um', nome: 'In che unità', tit: 'In che unità si misura?', ico: '📏', val: v.um, corpo: <Testo eti="Come è stampata" val={v.um} metti={(x) => metti({ um: x })} ph="mg/dL, mmHg…" /> },
      { k: 'spiega', nome: 'Cosa misura', tit: 'Cosa misura?', ico: '❔', val: v.spiega.trim(), corpo: <Testo lungo eti="In parole semplici" val={v.spiega} metti={(x) => metti({ spiega: x })} /> },
      { k: 'aree', nome: 'Parti del corpo', tit: 'Che parte del corpo?', ico: '🫀', val: nomiAree(d, v.aree), manca: !v.aree.length && 'Scegline almeno una: serve a trovarlo fra i valori.', corpo: <><ScegliAree d={d} val={v.aree} metti={(x) => metti({ aree: x })} /><p className="pv-nota">La prima scelta è quella principale.</p></> }]),
  ];
  async function salva() {
    const dopo: Record<string, unknown> = gruppo ? { nome: v.nome.trim(), umano: v.comune.trim() } : { nome: v.nome.trim(), comune: v.comune.trim(), um: v.um.trim(), spiega: v.spiega.trim(), aree: v.aree };
    const ora = (gruppo ? g : a0) as unknown as Record<string, unknown>;
    const m = Object.fromEntries(Object.entries(dopo).filter(([k, x]) => diverso(x, ora[k])));
    if (Object.keys(m).length) await azioni.modifica(gruppo ? 'pannelli' : 'analiti', richiesta.id!, m);
    await salvato();
  }
  return <APassi ico="📊" tit={prima.nome || 'Parametro'} sub={gruppo ? 'gruppo di valori' : prima.comune || 'parametro'} passi={passi} cambia sporco={diverso(v, prima)} salva={salva} chiudi={chiudi} uscita={uscita}
    fondo={<Sezione eti="Se è sbagliato"><Riga ico="🗑️" t={gruppo ? 'Elimina il gruppo' : 'Elimina il parametro'} s={gruppo ? 'i valori restano' : 'si può solo se non ha misure'} apri={() => void chiedi(`Eliminare «${prima.nome}»?`, 'Non si può annullare.', { si: 'Elimina', rosso: true }).then(async (ok) => { if (ok) { await azioni.elimina(gruppo ? 'pannelli' : 'analiti', richiesta.id!); await salvato(); } })} /></Sezione>} />;
}

/* ---------------------------------------------------------------- cosa ha detto il medico, in una visita già segnata */
type Scelta = 'esame' | 'visita' | 'controllo' | 'medicina' | 'ricetta' | 'parere';
const SCELTE: (Opz & { k: Scelta })[] = [{ k: 'esame', t: 'Un esame da fare', ico: '🔬' }, { k: 'visita', t: 'Una visita da un altro medico', ico: '🩺' }, { k: 'controllo', t: 'Rivedersi fra un po’', ico: '📅' }, { k: 'medicina', t: 'Una medicina nuova', s: 'per una che cambia, apri la medicina', ico: '💊' },
  { k: 'ricetta', t: 'La ricetta la fa un altro medico', s: 'di solito quello di base', ico: '📋' }, { k: 'parere', t: 'Niente da fare, solo un parere', ico: '💬' }];
type VoceP = { tit: string; tipo: 'esame' | 'imaging' | 'visita'; entro: string; /** scelto a mano: il nome non lo cambia più */ mano?: boolean };
function VociP({ val, metti, tipi, dal }: { val: VoceP[]; metti: (v: VoceP[]) => void; tipi: boolean; dal: string }) {
  const set = (i: number, x: Partial<VoceP>) => metti(val.map((y, j) => (j === i ? { ...y, ...x } : y)));
  return <>{val.map((y, i) => <div key={i} className="pv-blocco"><Testo eti={val.length > 1 ? `${tipi ? 'Esame' : 'Visita'} ${i + 1}` : tipi ? 'Quale esame' : 'Quale visita'} val={y.tit} metti={(t) => set(i, { tit: t, ...(tipi && !y.mano ? { tipo: tipoEsame(t) } : {}) })} ph={tipi ? 'per esempio: risonanza alla spalla' : 'per esempio: visita fisiatrica'} />
    {tipi && y.tit.trim() && <Lista nome="Che esame è" chiude val={y.tipo} scegli={(k) => set(i, { tipo: k as 'esame', mano: true })} opz={[{ k: 'esame', t: 'Analisi', s: 'sangue, urine…', ico: '🔬' }, { k: 'imaging', t: 'Un esame strumentale', s: 'ecografia, radiografia, risonanza…', ico: '📡' }]} />}
    {y.tit.trim() && <><p className="pv-eti">Entro quando</p><ScegliEntro dal={dal} val={y.entro} metti={(t) => set(i, { entro: t })} niente="Non l’ha detto" /></>}</div>)}
    <button type="button" className="tf-link" disabled={!val.at(-1)?.tit.trim()} onClick={() => metti([...val, { tit: '', tipo: tipi ? 'esame' : 'visita', entro: '' }])}>＋ un altr{tipi ? 'o' : 'a'}</button></>;
}
export function PassiPrescrizioni({ richiesta, d, personaId, chiudi, salvato, uscita, cambia, ricarica }: Props) {
  const e = d.eventi.find((x) => x.id === richiesta.id)!;
  const chiE = d.medici.find((m) => m.id === e.medico_id)?.nome || e.chi;
  const [testo, setTesto] = useState(e.testo), [scelte, setScelte] = useState<Scelta[]>([]);
  const [esami, setEsami] = useState<VoceP[]>([{ tit: '', tipo: 'esame', entro: '' }]), [visite, setVisite] = useState<VoceP[]>([{ tit: '', tipo: 'visita', entro: '' }]);
  const [contr, setContr] = useState({ tit: `Controllo${chiE ? ` da ${chiE}` : ` dopo «${e.tit}»`}`, entro: '' });
  const [ricDa, setRicDa] = useState(() => d.medici.find((m) => /medic\w* di base|mmg|famiglia/i.test(`${m.specialita} ${m.nome}`))?.id ?? '');
  const una = useUna();
  const ha = (k: Scelta) => scelte.includes(k);
  const tocca = (k: Scelta) => setScelte(ha(k) ? scelte.filter((x) => x !== k) : k === 'parere' ? ['parere'] : [...scelte.filter((x) => x !== 'parere'), k]);
  const dal = oggiIso();
  const eT = esami.filter((x) => x.tit.trim()), vT = visite.filter((x) => x.tit.trim());
  const elenco = (l: VoceP[]) => l.map((x) => unisci(x.tit.trim(), x.entro && `entro il ${corto(x.entro)}`)).join(', ');
  const passate = (l: VoceP[]) => l.some((x) => x.entro && x.entro < dal) && 'Una delle date è già passata: metti da oggi in avanti, o lasciala vuota.';
  const passi: PassoA[] = [
    { k: 'detto', nome: 'Cosa ha detto', tit: 'Cosa ha detto il medico?', ico: '💬', val: testo.trim().slice(0, 140), corpo: <Testo lungo eti="A parole, come lo ricordi" val={testo} metti={setTesto} ph="per esempio: pressione buona, continuare la terapia" /> },
    { k: 'deciso', nome: 'Cosa ha deciso', tit: 'Ha deciso qualcosa?', ico: '📝', val: scelte.map((k) => SCELTE.find((x) => x.k === k)!.t.toLowerCase()).join(', '), corpo: <Lista multi nome="Cosa ha deciso" eti="Anche più di una" val={scelte} scegli={(k) => tocca(k as Scelta)} opz={SCELTE} /> },
    ...(ha('esame') ? [{ k: 'esami', nome: 'Gli esami', tit: 'Quali esami?', ico: '🔬', val: elenco(eT), manca: !eT.length && 'Scrivi quale esame ha chiesto.', errore: passate(eT), corpo: <VociP tipi dal={dal} val={esami} metti={setEsami} /> }] : []),
    ...(ha('visita') ? [{ k: 'visite', nome: 'Le visite', tit: 'Da quale medico?', ico: '🩺', val: elenco(vT), manca: !vT.length && 'Scrivi quale visita ha chiesto.', errore: passate(vT), corpo: <VociP tipi={false} dal={dal} val={visite} metti={setVisite} /> }] : []),
    ...(ha('controllo') ? [{ k: 'controllo', nome: 'Il controllo', tit: 'Fra quanto vi rivedete?', ico: '📅', val: unisci(contr.tit, contr.entro && `verso il ${corto(contr.entro)}`), manca: !contr.tit.trim() && 'Dai un nome al controllo.', corpo: <><ScegliEntro dal={dal} val={contr.entro} metti={(x) => setContr({ ...contr, entro: x })} niente="Non l’ha detto" /><Testo eti="Come si chiama" val={contr.tit} metti={(x) => setContr({ ...contr, tit: x })} /></> }] : []),
    ...(ha('ricetta') ? [{ k: 'ricetta', nome: 'Chi fa la ricetta', tit: 'Chi fa la ricetta?', ico: '📋', val: nomeMedicoDi(d, ricDa), manca: !nomeMedicoDi(d, ricDa) && 'Scegli chi fa la ricetta.', corpo: <ScegliMedico d={d} val={ricDa} metti={setRicDa} /> }] : []),
  ];
  async function salva() {
    if (!scelte.length && !testo.trim()) throw new Error('Scrivi in breve cosa ha detto, o scegli almeno una cosa (anche «solo un parere»).');
    const ric = ha('ricetta') ? await medicoVero(personaId, ricDa, una) : null;
    const daCreare = [...(ha('esame') ? eT.map((x) => ({ ...x, r: true })) : []), ...(ha('visita') ? vT.map((x) => ({ ...x, r: true })) : []), ...(ha('controllo') ? [{ tit: contr.tit, tipo: 'visita' as const, entro: contr.entro, r: false }] : [])];
    for (const [i, x] of daCreare.entries()) {
      const c = await una(`cosa${i}`, async () => Impegno.parse(await azioni.nuovo(personaId, 'agenda', { tit: x.tit.trim(), tipo: x.tipo, entro: x.entro || null, origine_id: e.id, aree: e.aree, ...(x.r ? {} : { medico_id: e.medico_id }), ...(ric ? { canale: 'pubblico' } : {}) })));
      /* la ricetta la fa un altro medico: si scrive sul passaggio dell'impegnativa (o se ne aggiunge uno in cima) */
      if (ric && x.r) { const pi = c.passaggi.find((y) => y.chiave === 'impegnativa'); await una(`ric${i}`, () => (pi ? azioni.passaggio(pi.id, { medico_id: ric }) : azioni.nuovoPassaggio(c.id, { chiave: 'impegnativa', medico_id: ric, prima: c.passaggi[0]?.id ?? null }))); }
    }
    const t = testo.trim() || (ha('parere') ? 'Solo un parere: niente da fare.' : '');
    if (t && t !== e.testo.trim()) await una('testo', () => azioni.modifica('eventi', e.id, { testo: t }));
    if (ha('medicina') && ricarica) { await ricarica(); cambia({ cosa: `farmaci:da:${e.id}`, id: null }); return; }
    await salvato();
  }
  const dalPasso = richiesta.cosa.split(':')[1] === 'deciso' || e.testo.trim();
  return <APassi key={e.id} ico="💬" tit={`${e.tit} ${delEv(e)}`} passi={dalPasso ? [passi[1]!, ...passi.slice(2), passi[0]!] : passi} cambia={false} sporco={testo !== e.testo || scelte.length > 0} salva={salva} chiudi={chiudi} uscita={uscita} />;
}

/* ---------------------------------------------------------------- una cosa da fare prima, o dopo */
const COSE_PD: Opz[] = [{ k: 'esame', t: 'Un esame', s: 'del sangue, delle urine…', ico: '🔬' }, { k: 'imaging', t: 'Un esame strumentale', s: 'ecografia, radiografia, risonanza…', ico: '📡' }, { k: 'visita', t: 'Una visita', ico: '🩺' }, { k: 'sentire', t: 'Sentire il medico', s: 'per dargli i risultati, chiedere…', ico: '📞' },
  { k: 'certificato', t: 'Un documento o una pratica', s: 'una ricetta da chiedere, un certificato', ico: '📑' }, { k: 'terapia', t: 'Una medicina', s: 'da iniziare, sospendere o cambiare', ico: '💊' }, { k: 'vaccino', t: 'Un vaccino', ico: '💉' }, { k: 'altro', t: 'Altro', s: 'ritirare un referto, una telefonata…', ico: '📌' }];
export function PrimaDopo({ richiesta, d, personaId, chiudi, salvato, uscita }: Props) {
  const [, id, quando] = richiesta.cosa.split(':');
  const s = d.agenda.find((x) => x.id === id)!;
  const primaDi = quando === 'prima', oggi = oggiIso();
  const vigilia = s.data ? new Date(Date.parse(`${s.data}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10) : '';
  const [tipo, setTipo] = useState(''), [tit, setTit] = useState(''), [entro, setEntro] = useState(primaDi && vigilia >= oggi ? vigilia : '');
  const una = useUna();
  const passi: PassoA[] = [
    { k: 'cosa', nome: 'Cosa', tit: primaDi ? 'Cosa va fatto prima?' : 'Cosa va fatto dopo?', ico: '📌', val: tit.trim(), manca: (!tipo && 'Scegli che cosa è.') || (!tit.trim() && 'Scrivi che cosa è, in breve.'), corpo: <><Lista nome="Che cosa è" chiude val={tipo} scegli={(k) => { setTipo(k); if (k === 'sentire' && !tit) setTit('Sentire il medico'); }} opz={COSE_PD} />{tipo && <Testo eti="In breve" val={tit} metti={setTit} ph={primaDi ? 'per esempio: esami del sangue' : 'per esempio: ritirare il referto'} />}</> },
    { k: 'quando', nome: 'Entro quando', tit: 'Entro quando?', ico: '📅', val: entro ? `entro il ${corto(entro)}` : '', errore: (entro !== '' && ((entro < oggi && 'La data è già passata: metti da oggi in avanti.') || (primaDi && s.data && entro > s.data && `Deve essere pronto prima del ${corto(s.data)}.`) || (!primaDi && s.data && entro < s.data && `Viene dopo il ${corto(s.data)}: metti una data da quel giorno in poi.`))) || undefined, corpo: <>
      {primaDi && vigilia >= oggi && <Lista nome="Il giorno prima" chiude val={entro === vigilia ? 'v' : 'altro'} scegli={(k) => setEntro(k === 'v' ? vigilia : '')} opz={[{ k: 'v', t: 'Entro il giorno prima', s: corto(vigilia), ico: '⏰' }, { k: 'altro', t: 'Un’altra data', ico: '📅' }]} />}
      {!(primaDi && vigilia >= oggi && entro === vigilia) && <ScegliEntro dal={!primaDi && s.data && s.data > oggi ? s.data : oggi} max={primaDi ? s.data ?? undefined : undefined} val={entro} metti={setEntro} />}</> },
  ];
  async function salva() {
    const n = await una('cosa', async () => Impegno.parse(await azioni.nuovo(personaId, 'agenda', { tit: tit.trim(), tipo, entro: entro || null, per_id: primaDi ? s.id : null, origine_id: s.origine_id, aree: s.aree })));
    if (!primaDi) await una('lega', () => azioni.collegaA(personaId, { tipo: 'impegno', id: s.id }, { tipo: 'impegno', id: n.id }));
    await salvato();
  }
  return <APassi ico={primaDi ? '⬅️' : '➡️'} tit={`${primaDi ? 'Prima di' : 'Dopo'} «${s.tit}»`} passi={passi} cambia={false} frase={unisci(tit.trim(), passi[1]!.val)} sporco={Boolean(tipo)} salva={salva} chiudi={chiudi} uscita={uscita} />;
}

/* ---------------------------------------------------------------- 0056: le medicine di un sintomo */
type UsoBozza = { id: string; farmaco_id: string; nuova: string; dose: string; quanto: string; dal: string; al: string | null };
const nomeUso = (u: UsoBozza, d: Dati) => u.nuova.trim() || d.farmaci.find((f) => f.id === u.farmaco_id)?.nome || 'una medicina';

/** Ogni medicina presa per il sintomo, con la SUA dose e il SUO periodo (possono essere diversi da quelli della cura). */
function MedicineSintomo({ d, usi, dal, metti, rimedio, mettiRimedio }: { d: Dati; usi: UsoBozza[]; dal: string; metti: (u: UsoBozza[]) => void; rimedio: string; mettiRimedio: (x: string) => void }) {
  const [nuova, setNuova] = useState('');
  const cambia = (i: number, x: Partial<UsoBozza>) => metti(usi.map((u, j) => (j === i ? { ...u, ...x } : u)));
  const altre = d.farmaci.filter((f) => !usi.some((u) => u.farmaco_id === f.id));
  return <>
    {usi.map((u, i) => <section key={u.id} className="cu-nuova">
      <p className="pv-domanda"><b>💊 {nomeUso(u, d)}</b> <button type="button" className="tf-link" onClick={() => metti(usi.filter((_, j) => j !== i))}>togli</button></p>
      <Testo eti="Quanto, per il sintomo" val={u.dose} metti={(x) => cambia(i, { dose: x })} ph="per esempio 1 compressa da 1000 mg" />
      <Testo eti="Ogni quanto · se vuoi" val={u.quanto} metti={(x) => cambia(i, { quanto: x })} ph="per esempio al bisogno, massimo 3 al giorno" />
      <div className="gd-due"><Testo eti="Dal" tipo="date" val={u.dal} metti={(x) => cambia(i, { dal: x })} /><Testo eti="Fino al · vuoto se continua" tipo="date" val={u.al ?? ''} metti={(x) => cambia(i, { al: x || null })} /></div>
    </section>)}
    <Lista nome="Aggiungi una medicina" eti="Aggiungi una medicina della lista" val="" scegli={(k) => metti([...usi, { id: `nuovo${Date.now()}`, farmaco_id: k, nuova: '', dose: '', quanto: '', dal, al: null }])}
      opz={altre.map((f) => ({ k: f.id, t: f.nome, s: f.sospeso ? 'non più in corso' : testoCura(curaIl(f, oggiIso()), ' · ') || 'nella lista delle cure', ico: '💊' }))} />
    <div className="gd-due"><Testo eti="O una nuova · entra nelle cure, al bisogno" val={nuova} metti={setNuova} ph="come si chiama" />
      <button type="button" className="tf-link" disabled={!nuova.trim()} onClick={() => { metti([...usi, { id: `nuovo${Date.now()}`, farmaco_id: '', nuova: nuova.trim(), dose: '', quanto: '', dal, al: null }]); setNuova(''); }}>＋ aggiungi</button></div>
    <p className="pv-nota">La dose scritta qui vale per il sintomo: la cura in lista resta com’è.</p>
    <Testo eti="Un rimedio senza medicine" val={rimedio} metti={mettiRimedio} ph="per esempio ghiaccio per 10 minuti" />
  </>;
}
