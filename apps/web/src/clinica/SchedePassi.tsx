/*
 * «Qualcosa per la sua scheda» come percorsi guidati (16/12/2026): medico, apparecchio, valore, diagnosi, profilo. Le stesse
 * domande servono per inserire e per cambiare (APassi). Chi scrive può farlo per sé o per un familiare: le domande non danno
 * per scontato nessuno dei due.
 */
import { useMemo, useState } from 'react';
import { z } from 'zod';
import { STATI_CONDIZIONE, TIPI_ESITO, type Condizione, type Medico } from '@quadro/shared';
import { chiama, post } from '../api';
import { APassi, diviso, ieriIso, nomiAree, ScegliAree, ScegliPosto, useUna, type PassoA } from './APassi';
import { chiedi } from './Conferma';
import { corto, cortoEv, delEv, oggiIso } from './comuni';
import { azioni } from './dati';
import { Testo } from './Guidato';
import { rigaVuota, salvaValori, testoAmbigui, valoriAmbigui, ValoriReferto, type Props, type RigaValore } from './Modulo';
import { Cerca, Lista, Riga, Sezione, type Opz } from './PezziVisita';

const Id = z.object({ id: z.string() }).passthrough();
export const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const diverso = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
/** solo i campi cambiati */
const cambiati = <T extends Record<string, unknown>>(prima: T, dopo: T): Partial<T> => Object.fromEntries(Object.entries(dopo).filter(([k, x]) => diverso(prima[k], x))) as Partial<T>;
const unisci = (...x: (string | false | null | undefined)[]) => x.filter(Boolean).join(' · ');
/** «Elimina»: in fondo al riassunto, con la conferma. */
const Togli = ({ t, s, fai }: { t: string; s: string; fai: () => void }) => <Sezione eti="Se è sbagliato"><Riga ico="🗑️" t={t} s={s} apri={fai} /></Sezione>;

/* ---------------------------------------------------------------- medico */
const SPECIALITA: [string, string][] = [['Medico di base', '🩺'], ['Cardiologia', '🫀'], ['Neurologia', '🧠'], ['Ortopedia', '🦴'], ['Endocrinologia', '🦋'], ['Gastroenterologia', '🌿'], ['Pneumologia', '🫁'], ['Urologia', '💧'], ['Nefrologia', '💧'],
  ['Oculistica', '👁️'], ['Otorinolaringoiatria', '👂'], ['Dermatologia', '🖐️'], ['Ginecologia', '🌷'], ['Oncologia', '🎗️'], ['Ematologia', '🩸'], ['Reumatologia', '🦴'], ['Geriatria', '🧓'], ['Psichiatria', '💭'], ['Psicologia', '💬'], ['Fisioterapia', '🦶'], ['Radiologia', '📡'], ['Chirurgia', '🔧'], ['Odontoiatria', '🦷'], ['Farmacia', '💊']];
const VUOTO_MEDICO = { nome: '', specialita: '', tel: '', cell: '', email: '', sito: '', indirizzo: '', struttura: '', struttura_indirizzo: '', struttura_tel: '', orari: '', note: '' };

export function PassiMedico({ richiesta, d, personaId, chiudi, salvato, uscita }: Props) {
  const m = richiesta.id ? d.medici.find((x) => x.id === richiesta.id) ?? null : null;
  const prima = useMemo(() => (m ? (Object.fromEntries(Object.keys(VUOTO_MEDICO).map((k) => [k, m[k as keyof Medico]])) as typeof VUOTO_MEDICO) : VUOTO_MEDICO), [m]);
  const [v, setV] = useState(prima), [base, setBase] = useState('');
  const metti = (x: Partial<typeof v>) => setV((y) => ({ ...y, ...x }));
  const una = useUna();
  const doppio = d.medici.find((x) => x.id !== m?.id && norm(x.nome) === norm(v.nome) && norm(v.nome));
  const usate = [...new Set([...d.medici.map((x) => x.specialita).filter(Boolean)])];
  const spec = [...new Map([...usate.map((s) => [s, SPECIALITA.find(([x]) => norm(x) === norm(s))?.[1] ?? '🩺'] as [string, string]), ...SPECIALITA].map((x) => [norm(x[0]), x])).values()];
  const diBase = /medic\w* (di base|curante|di famiglia)|mmg/i.test(v.specialita), gia = diBase && norm(d.profilo.mdb_nome) === norm(v.nome) && Boolean(v.nome.trim());
  const passi: PassoA[] = [
    { k: 'chi', nome: 'Chi è', tit: 'Chi è?', ico: '👨‍⚕️', val: unisci(v.nome.trim(), v.specialita), manca: !v.nome.trim() && 'Scrivi come si chiama.', corpo: <>
      <Testo eti="Come si chiama" val={v.nome} metti={(x) => metti({ nome: x })} ph="per esempio: Dott.ssa Anna Ferri" />
      {doppio && <p className="pv-nota">In rubrica c’è già «{doppio.nome}»{doppio.specialita && `, ${doppio.specialita}`}: se è la stessa persona, non serve aggiungerla.</p>}
      <Cerca ph="Cerca una specialità" eti="Di cosa si occupa">{(q) => <Lista nome="Di cosa si occupa" chiude val={v.specialita} scegli={(k) => metti({ specialita: k })} opz={[...spec.filter(([s]) => s === v.specialita || !q || norm(s).includes(norm(q))).slice(0, q ? 8 : 5).map(([s, ico]) => ({ k: s, t: s, ico })),
        ...(v.specialita && !spec.some(([s]) => s === v.specialita) ? [{ k: v.specialita, t: v.specialita, ico: '🩺' }] : []), ...(q && !spec.some(([s]) => norm(s) === norm(q)) ? [{ k: q.replace(/^./, (l) => l.toUpperCase()), t: q.replace(/^./, (l) => l.toUpperCase()), s: 'la scrivo così', ico: '✎' }] : [])]} />}</Cerca>
      {diBase && !gia && <Lista nome="Medico di base" eti="È il medico di base adesso?" val={base} scegli={setBase} opz={[{ k: 'si', t: 'Sì', s: d.profilo.mdb_nome ? `prende il posto di «${d.profilo.mdb_nome}» nel profilo e nel foglio d’emergenza` : 'lo scrivo anche nel profilo e nel foglio d’emergenza', ico: '✅' }, { k: 'no', t: 'No, o non più', ico: '➖' }]} />}</> },
    { k: 'contatti', nome: 'Come si contatta', tit: 'Come si contatta?', ico: '📞', val: unisci(v.cell, v.tel, v.email, v.sito), errore: v.email.trim() !== '' && !/^\S+@\S+\.\S+$/.test(v.email.trim()) && 'L’email non sembra giusta: controllala, o lasciala vuota.', corpo: <>
      <Testo eti="Cellulare" tipo="tel" val={v.cell} metti={(x) => metti({ cell: x })} ph="per messaggi e urgenze" /><Testo eti="Telefono dello studio" tipo="tel" val={v.tel} metti={(x) => metti({ tel: x })} />
      <Testo eti="Email" tipo="email" val={v.email} metti={(x) => metti({ email: x })} ph="per mandare referti e domande" /><Testo eti="Sito, o dove si prenota" val={v.sito} metti={(x) => metti({ sito: x })} /></> },
    { k: 'dove', nome: 'Dove riceve', tit: 'Dove riceve?', ico: '📍', val: unisci(v.struttura, v.indirizzo || v.struttura_indirizzo, v.orari), corpo: <>
      <ScegliPosto d={d} eti="In quale posto" val={v.struttura} metti={(x) => { const altro = d.medici.find((y) => y.id !== m?.id && y.struttura === x); metti({ struttura: x, ...(altro && !v.struttura_indirizzo && !v.struttura_tel ? { struttura_indirizzo: altro.struttura_indirizzo, struttura_tel: altro.struttura_tel } : {}) }); }} />
      {v.struttura && <><Testo eti={`Indirizzo di ${v.struttura}`} val={v.struttura_indirizzo} metti={(x) => metti({ struttura_indirizzo: x })} ph="via e città, per la mappa" /><Testo eti={`Telefono di ${v.struttura}`} tipo="tel" val={v.struttura_tel} metti={(x) => metti({ struttura_tel: x })} ph="centralino o prenotazioni" /></>}
      <Testo eti={v.struttura ? 'Se riceve anche altrove, l’indirizzo' : 'Indirizzo dello studio'} val={v.indirizzo} metti={(x) => metti({ indirizzo: x })} ph="via e città" /><Testo eti="Quando riceve" val={v.orari} metti={(x) => metti({ orari: x })} ph="per esempio: martedì 15–18, su appuntamento" /></> },
    { k: 'note', nome: 'Da ricordare', tit: 'Qualcosa da ricordare?', ico: '✎', val: v.note.trim(), corpo: <Testo lungo eti="Con parole tue" val={v.note} metti={(x) => metti({ note: x })} ph="per esempio: risponde ai messaggi la sera; per le ricette scrivere alla segretaria" /> },
  ];
  async function salva() {
    const corpo = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.trim()])) as typeof v;
    if (m) { const c = cambiati(prima, corpo); if (Object.keys(c).length) await azioni.modifica('medici', m.id, c); } else await una('medico', () => chiama(Id, `/api/persone/${personaId}/medici`, post(corpo)));
    if (base === 'si') await chiama(z.unknown(), `/api/persone/${personaId}/profilo`, { method: 'PATCH', body: JSON.stringify({ mdb_nome: corpo.nome, mdb_telefono: corpo.tel || corpo.struttura_tel, mdb_cellulare: corpo.cell, mdb_indirizzo: corpo.indirizzo || corpo.struttura_indirizzo }) });
    await salvato();
  }
  return <APassi ico="👨‍⚕️" tit={m ? m.nome : 'Un medico'} sub={m ? m.specialita || 'in rubrica' : 'nella rubrica'} passi={passi} cambia={Boolean(m)} da={richiesta.cosa.split(':')[1]} sporco={diverso(v, prima) || base === 'si'} salva={salva} chiudi={chiudi} uscita={uscita}
    fondo={m && <Togli t="Togli dalla rubrica" s={m.eventi + m.impegni ? `${m.eventi + m.impegni} visite, esami o impegni restano, senza il suo nome collegato` : 'non è collegato a niente'} fai={() => void chiedi(`Togliere «${m.nome}» dalla rubrica?`, 'Le visite e gli esami restano dove sono, senza il collegamento al medico.', { si: 'Togli', rosso: true }).then(async (ok) => { if (ok) { await azioni.elimina('medici', m.id); await salvato(); } })} />} />;
}

/* ---------------------------------------------------------------- apparecchio o ausilio */
const APPARECCHI: { k: string; ico: string; gruppo: string; lati?: boolean; area: string; nota: string; ogni?: string }[] = [
  { k: 'Occhiali', ico: '👓', gruppo: 'Vista e udito', area: 'vista', nota: 'gradazione, ottico, a cosa servono (lettura, distanza)' }, { k: 'Apparecchio acustico', ico: '🦻', gruppo: 'Vista e udito', lati: true, area: 'udito', nota: 'tipo di batterie, ogni quanto si cambiano, a chi portarlo', ogni: 'Cambiare le batterie dell’apparecchio acustico' },
  { k: 'Bastone', ico: '🦯', gruppo: 'Per muoversi', area: 'ossa', nota: 'altezza, dove si cambiano i gommini' }, { k: 'Deambulatore', ico: '🚶', gruppo: 'Per muoversi', area: 'ossa', nota: 'freni, misura, chi lo ripara' }, { k: 'Carrozzina', ico: '🦽', gruppo: 'Per muoversi', area: 'ossa', nota: 'misura, cuscino, chi la ripara' }, { k: 'Tutore o busto', ico: '🦵', gruppo: 'Per muoversi', lati: true, area: 'ossa', nota: 'quando si mette, per quante ore' },
  { k: 'Misuratore di pressione', ico: '🩺', gruppo: 'Per misurare', area: 'cardio', nota: 'misura del bracciale, quale braccio' }, { k: 'Glucometro o sensore', ico: '🩸', gruppo: 'Per misurare', area: 'metab', nota: 'strisce o sensori: quali, ogni quanto', ogni: 'Cambiare il sensore' }, { k: 'Saturimetro', ico: '🫁', gruppo: 'Per misurare', area: 'polmoni', nota: 'dove sta, che batterie usa' },
  { k: 'Pacemaker o defibrillatore', ico: '🫀', gruppo: 'Nel corpo', area: 'cardio', nota: 'modello, centro che lo controlla, tesserino', ogni: 'Controllo del pacemaker' }, { k: 'Protesi', ico: '🦿', gruppo: 'Nel corpo', lati: true, area: 'ossa', nota: 'quale, materiale, dove è stata messa' }, { k: 'Protesi dentaria', ico: '🦷', gruppo: 'Nel corpo', area: 'generale', nota: 'come si pulisce, chi la controlla' },
  { k: 'CPAP o ossigeno', ico: '😴', gruppo: 'Per respirare e curarsi', area: 'polmoni', nota: 'pressione o litri come prescritti, filtri, chi porta il materiale', ogni: 'Cambiare i filtri' }, { k: 'Aerosol', ico: '💨', gruppo: 'Per respirare e curarsi', area: 'polmoni', nota: 'come si pulisce, ogni quanto si cambia l’ampolla' }, { k: 'Catetere o stomia', ico: '🩹', gruppo: 'Per respirare e curarsi', area: 'ureno', nota: 'tipo, misura, ogni quanto si cambia, chi lo cambia', ogni: 'Cambiare il catetere' },
];
const LATI: Opz[] = [{ k: 'destro', t: 'A destra', ico: '➡️' }, { k: 'sinistro', t: 'A sinistra', ico: '⬅️' }, { k: 'tutti e due', t: 'Tutti e due', ico: '↔️' }];

export function PassiApparecchio({ richiesta, d, personaId, chiudi, salvato, uscita }: Props) {
  const p = richiesta.id ? d.presidi.find((x) => x.id === richiesta.id) ?? null : null;
  const prima = useMemo(() => ({ nome: p?.nome ?? '', tipo: p?.tipo ?? '', lato: p?.lato ?? '', dal: p?.dal ?? '', garanzia: p?.garanzia ?? '', fornitore: p?.fornitore ?? '', note: p?.note ?? '', area: p?.area ?? null }), [p]);
  const [v, setV] = useState(prima), [altroG, setAltroG] = useState(false), [ric, setRic] = useState(''), [ogni, setOgni] = useState('');
  const metti = (x: Partial<typeof v>) => setV((y) => ({ ...y, ...x }));
  const una = useUna();
  const tipo = APPARECCHI.find((x) => x.k === v.nome || x.k === v.tipo || norm(v.nome).startsWith(norm(x.k).split(' o ')[0]!));
  const passi: PassoA[] = [
    { k: 'cosa', nome: 'Che cosa è', tit: 'Che cosa è?', ico: tipo?.ico ?? '🦻', val: unisci(v.nome.trim(), v.lato), manca: !v.nome.trim() && 'Scegli o scrivi che cosa è.', corpo: <>
      <Lista nome="Che cosa è" chiude val={APPARECCHI.some((x) => x.k === v.nome) ? v.nome : v.nome || v.tipo === 'altro' ? 'altro' : ''} scegli={(k) => { const x = APPARECCHI.find((y) => y.k === k); metti(x ? { nome: x.k, tipo: '', area: d.aree.some((a) => a.id === x.area) ? x.area : null } : { nome: '', tipo: 'altro' }); }}
        opz={[...APPARECCHI.map((x) => ({ k: x.k, t: x.k, ico: x.ico, gruppo: x.gruppo })), { k: 'altro', t: v.nome && !APPARECCHI.some((x) => x.k === v.nome) ? v.nome : 'Un’altra cosa', s: 'la scrivi tu', ico: '✎', gruppo: 'Altro' }]} />
      {(v.tipo === 'altro' || (v.nome && !APPARECCHI.some((x) => x.k === v.nome))) && <Testo eti="Come si chiama" val={v.nome} metti={(x) => metti({ nome: x })} ph="per esempio: letto ortopedico, calze elastiche" />}
      {(tipo?.lati || v.lato) && <Lista nome="Da che parte" eti="Da che parte" val={LATI.find((l) => norm(v.lato).includes(l.k))?.k ?? ''} scegli={(k) => metti({ lato: v.lato === k ? '' : k })} opz={LATI} />}
      <Testo eti="Marca o modello · se lo sai" val={v.tipo === 'altro' ? '' : v.tipo} metti={(x) => metti({ tipo: x })} /></> },
    { k: 'quando', nome: 'Da quando', tit: 'Da quando si usa?', ico: '📅', val: unisci(v.dal && `dal ${corto(v.dal)}`, v.garanzia && `garanzia fino al ${corto(v.garanzia)}`), errore: Boolean(v.dal && v.garanzia && v.garanzia < v.dal) && 'La garanzia finisce prima di cominciare: controlla le due date.', corpo: <>
      <Lista nome="Da quando" chiude val={v.dal === oggiIso() ? 'oggi' : v.dal || altroG ? 'altro' : ''} scegli={(k) => { setAltroG(k === 'altro'); metti({ dal: k === 'oggi' ? oggiIso() : '' }); }} opz={[{ k: 'oggi', t: 'Da oggi', ico: '📍' }, { k: 'altro', t: 'Da prima', s: 'anche un giorno più o meno giusto', ico: '📅' }]} />
      {(altroG || (v.dal && v.dal !== oggiIso())) && <Testo eti="Più o meno da che giorno" tipo="date" val={v.dal} metti={(x) => metti({ dal: x })} />}<Testo eti="Garanzia fino al · se c’è" tipo="date" val={v.garanzia} metti={(x) => metti({ garanzia: x })} /></> },
    { k: 'chi', nome: 'Chi lo segue', tit: 'A chi ci si rivolge?', ico: '🏪', val: v.fornitore.trim(), corpo: <ScegliPosto d={d} eti="Chi lo fornisce o lo ripara" prima={[...new Set(d.presidi.map((x) => x.fornitore).filter(Boolean))]} val={v.fornitore} metti={(x) => metti({ fornitore: x })} /> },
    { k: 'cura', nome: 'Come si tiene', tit: 'Cosa c’è da ricordare?', ico: '🔋', val: unisci(v.note.trim(), ric === 'si' && ogni && `promemoria il ${corto(ogni)}`), errore: ric === 'si' && !ogni && 'Scegli il giorno del promemoria.', corpo: <>
      <Testo lungo eti="Batterie, pulizia, ricambi" val={v.note} metti={(x) => metti({ note: x })} ph={tipo?.nota ?? 'come si usa, ogni quanto si controlla, chi chiamare'} />
      {!p && <Lista nome="Un promemoria" eti="Vuoi un promemoria?" val={ric} scegli={(k) => setRic(ric === k ? '' : k)} opz={[{ k: 'si', t: tipo?.ogni ?? 'Un controllo o un ricambio', s: 'compare in agenda quel giorno', ico: '🔔' }, { k: 'no', t: 'No, non adesso', ico: '➖' }]} />}
      {ric === 'si' && <Testo eti="Entro quando" tipo="date" val={ogni} metti={setOgni} />}</> },
    { k: 'area', nome: 'Parte del corpo', tit: 'Che parte del corpo?', ico: '🫀', val: v.area ? nomiAree(d, [v.area]) : '', corpo: <ScegliAree d={d} una val={v.area ? [v.area] : []} prima={tipo ? [tipo.area] : []} metti={(a) => metti({ area: a[0] ?? null })} /> },
  ];
  async function salva() {
    const corpo = { ...v, nome: v.nome.trim(), tipo: v.tipo === 'altro' ? '' : v.tipo.trim(), fornitore: v.fornitore.trim(), note: v.note.trim() };
    if (p) { const c = cambiati(prima, corpo); if (Object.keys(c).length) await azioni.modifica('presidi', p.id, c); } else await una('presidio', () => chiama(Id, `/api/persone/${personaId}/presidi`, post(corpo)));
    if (ric === 'si') await una('promemoria', () => azioni.nuovoImpegno(personaId, { tit: tipo?.ogni ?? `Controllare: ${corpo.nome}`, tipo: 'altro', entro: ogni, dove: corpo.fornitore, aree: v.area ? [v.area] : [] }));
    await salvato();
  }
  return <APassi ico={tipo?.ico ?? '🦻'} tit={p ? p.nome : 'Un apparecchio o ausilio'} sub={p ? unisci(p.tipo, p.lato) || 'apparecchio o ausilio' : undefined} passi={passi} cambia={Boolean(p)} da={richiesta.cosa.split(':')[1]} sporco={diverso(v, prima) || Boolean(ric)} salva={salva} chiudi={chiudi} uscita={uscita}
    fondo={p && <Togli t="Toglilo" s="non si usa più, o è stato inserito per errore" fai={() => void chiedi(`Togliere «${p.nome}»?`, 'Non si può annullare.', { si: 'Togli', rosso: true }).then(async (ok) => { if (ok) { await azioni.elimina('presidi', p.id); await salvato(); } })} />} />;
}

/* ---------------------------------------------------------------- un valore misurato */
type Misurabile = { k: string; t: string; s?: string; ico: string; area: string; campi: { nome: string; eti: string; um: string; facolt?: boolean; ph: string }[] };
const MISURE: Misurabile[] = [
  { k: 'pressione', t: 'La pressione', s: 'massima, minima e battiti', ico: '🩺', area: 'cardio', campi: [{ nome: 'Pressione sistolica', eti: 'Massima', um: 'mmHg', ph: '130' }, { nome: 'Pressione diastolica', eti: 'Minima', um: 'mmHg', ph: '80' }, { nome: 'Frequenza cardiaca', eti: 'Battiti · se li hai', um: 'bpm', ph: '70', facolt: true }] },
  { k: 'glicemia', t: 'La glicemia', s: 'con il glucometro', ico: '🩸', area: 'metab', campi: [{ nome: 'Glicemia', eti: 'Glicemia', um: 'mg/dL', ph: '100' }] },
  { k: 'peso', t: 'Il peso', ico: '⚖️', area: 'metab', campi: [{ nome: 'Peso', eti: 'Peso', um: 'kg', ph: '72,5' }] },
  { k: 'temperatura', t: 'La temperatura', ico: '🌡️', area: 'generale', campi: [{ nome: 'Temperatura corporea', eti: 'Temperatura', um: '°C', ph: '37,2' }] },
  { k: 'saturazione', t: 'L’ossigeno nel sangue', s: 'con il saturimetro', ico: '🫁', area: 'polmoni', campi: [{ nome: 'Saturazione di ossigeno', eti: 'Saturazione', um: '%', ph: '97' }, { nome: 'Frequenza cardiaca', eti: 'Battiti · se li hai', um: 'bpm', ph: '70', facolt: true }] },
];
const numeroOk = (x: string) => /^\d+([.,]\d+)?$/.test(x.trim());

export function PassiValore({ d, personaId, chiudi, salvato, uscita }: Props) {
  const oggi = oggiIso();
  const adesso = new Date().toTimeString().slice(0, 5);
  const [cosa, setCosa] = useState(''), [num, setNum] = useState<string[]>([]), [riga, setRiga] = useState<RigaValore>(rigaVuota());
  const [g, setG] = useState(''), [giorno, setGiorno] = useState({ data: '', mese: false }), [ora, setOra] = useState('');
  const [dove, setDove] = useState(''), [note, setNote] = useState('');
  const una = useUna();
  const m = MISURE.find((x) => x.k === cosa);
  /* ciò che si misura già più spesso viene prima */
  const volte = (x: Misurabile) => { const ids = new Set(d.analiti.filter((a) => [a.nome, ...a.alias].some((n) => norm(n) === norm(x.campi[0]!.nome))).map((a) => a.id)); return d.misure.filter((y) => ids.has(y.analita_id)).length; };
  const ordinate = [...MISURE].map((x) => ({ x, n: volte(x) })).sort((a, b) => b.n - a.n).map((y) => y.x);
  const data = g === 'adesso' || g === 'oggi' ? oggi : g === 'ieri' ? ieriIso() : giorno.data;
  const scritti: RigaValore[] = m ? m.campi.map((c, i) => ({ nome: c.nome, valore: (num[i] ?? '').trim(), um: c.um, min: '', max: '' })).filter((r) => r.valore) : riga.nome.trim() && riga.valore.trim() ? [riga] : [];
  const mancano = m ? m.campi.some((c, i) => !c.facolt && !(num[i] ?? '').trim()) : !scritti.length;
  const strani = m?.campi.find((c, i) => (num[i] ?? '').trim() && !numeroOk(num[i]!));
  const valT = m ? (m.k === 'pressione' ? [scritti.length > 1 && `${num[0]}/${num[1]} mmHg`, num[2] && `${num[2]} battiti`].filter(Boolean).join(', ') : scritti.map((r) => `${r.valore} ${r.um}`).join(', ')) : scritti.map((r) => `${r.valore} ${r.um}`.trim()).join('');
  const ambigui = cosa === 'altro' ? valoriAmbigui(d, [riga]) : [];
  const nomeT = m ? m.t.replace(/^(La|Il|L’)\s?/, '').replace(/^./, (l) => l.toUpperCase()) : riga.nome.trim();
  const oraT = g === 'adesso' ? adesso : ora;
  const passi: PassoA[] = [
    { k: 'cosa', nome: 'Cosa', tit: 'Cosa è stato misurato?', ico: '📊', val: nomeT, manca: !cosa && 'Scegli che cosa è stato misurato.', corpo: <Lista nome="Cosa" val={cosa} scegli={(k) => { setCosa(k); setNum([]); }} opz={[...ordinate.map((x) => ({ k: x.k, t: x.t, s: x.s, ico: x.ico })), { k: 'altro', t: 'Un altro valore', s: 'lo scrivi tu, con la sua unità', ico: '✎' }]} /> },
    { k: 'quanto', nome: 'Quanto', tit: m?.k === 'pressione' ? 'Quanto era?' : 'Che valore era?', ico: m?.ico ?? '📊', val: valT, manca: mancano && (m ? `Scrivi ${m.campi.filter((c) => !c.facolt).map((c) => c.eti.toLowerCase()).join(' e ')}.` : 'Scrivi il nome e il valore.'), errore: strani ? `«${strani.eti.split(' ·')[0]}» va scritta in numeri, per esempio ${strani.ph}.` : ambigui.length ? testoAmbigui(ambigui) : '', corpo: m
      ? <>{m.campi.map((c, i) => <label key={c.nome} className="gd-campo pr-num"><span>{c.eti}</span><span className="pr-num-c"><input inputMode="decimal" value={num[i] ?? ''} placeholder={c.ph} aria-label={c.eti} onChange={(e) => setNum(m.campi.map((_, j) => (j === i ? e.target.value : num[j] ?? '')))} /><em>{c.um}</em></span></label>)}</>
      : <ValoriReferto d={d} righe={[riga]} setRighe={(r) => setRiga(r[0] ?? rigaVuota())} /> },
    { k: 'quando', nome: 'Quando', tit: 'Quando?', ico: '📅', val: data && (g !== 'altro' || giorno.data) ? unisci(data === oggi ? 'oggi' : data === ieriIso() ? 'ieri' : corto(data), oraT && `alle ${oraT}`) : '', manca: !data && 'Scegli quando.', errore: Boolean(data && data > oggi) && 'È nel futuro: controlla il giorno.', corpo: <>
      <Lista nome="Quando" chiude val={g} scegli={setG} opz={[{ k: 'adesso', t: 'Adesso', s: adesso, ico: '⏱️' }, { k: 'oggi', t: 'Oggi, a un’altra ora', ico: '📍' }, { k: 'ieri', t: 'Ieri', ico: '⏪' }, { k: 'altro', t: 'Un altro giorno', ico: '📅' }]} />
      {g === 'altro' && <label className="gd-campo"><span>Che giorno</span><input type="date" max={oggi} value={giorno.data} onChange={(e) => setGiorno({ data: e.target.value, mese: false })} /></label>}
      {g && g !== 'adesso' && <Testo eti="A che ora · se lo ricordi" tipo="time" val={ora} metti={setOra} />}</> },
    { k: 'come', nome: 'Come', tit: 'Dove, e come?', ico: '🏠', val: unisci(dove, note.trim()), corpo: <>
      <Lista nome="Dove" val={dove} scegli={(k) => setDove(dove === k ? '' : k)} opz={[{ k: 'a casa', t: 'A casa', ico: '🏠' }, { k: 'in farmacia', t: 'In farmacia', ico: '💊' }, { k: 'dal medico', t: 'Dal medico', ico: '🩺' }]} />
      <Testo lungo eti="Da ricordare · se vuoi" val={note} metti={setNote} ph={m?.k === 'glicemia' ? 'a digiuno, due ore dopo pranzo…' : m?.k === 'pressione' ? 'braccio sinistro, seduto, dopo cinque minuti di riposo…' : 'con parole tue'} /></> },
  ];
  async function salva() {
    const anal = d.analiti.find((a) => [a.nome, ...a.alias].some((n) => norm(n) === norm(scritti[0]!.nome)));
    const area = anal?.aree[0] ?? (m && d.aree.some((a) => a.id === m.area) ? m.area : 'generale');
    const ev = await una('evento', () => chiama(Id, `/api/persone/${personaId}/eventi`, post({ data, ora: oraT, tipo: 'nota', tit: `Misura: ${nomeT}`, dove, testo: note.trim(), aree: [area] })));
    await una('valori', () => salvaValori(d, personaId, ev.id, data, area, scritti));
    await salvato();
  }
  return <APassi ico={m?.ico ?? '📊'} tit="Un valore" passi={passi} cambia={false} frase={valT ? unisci(`${nomeT}: ${valT}`, passi[2]!.val, dove) : ''} sporco={Boolean(cosa)} salva={salva} chiudi={chiudi} uscita={uscita} />;
}

/* ---------------------------------------------------------------- diagnosi */
/* parole comuni, per scrivere più in fretta: si sceglie, poi si corregge come l'ha detto il medico */
const COMUNI = ['Pressione alta', 'Colesterolo alto', 'Diabete tipo 2', 'Prediabete', 'Tiroide che funziona poco', 'Tiroide che funziona troppo',
  'Fibrillazione atriale', 'Scompenso cardiaco', 'Cardiopatia ischemica', 'Insufficienza renale cronica', 'BPCO', 'Asma', 'Artrosi', 'Osteoporosi',
  'Artrite reumatoide', 'Gotta', 'Reflusso gastroesofageo', 'Anemia', 'Vitamina D bassa', 'Emicrania', 'Depressione', 'Ansia', 'Decadimento cognitivo',
  'Parkinson', 'Esiti di ictus', 'Glaucoma', 'Cataratta', 'Prostata ingrossata', 'Apnee notturne', 'Fegato grasso', 'Calcoli renali', 'Ernia del disco'];
export const DIAGNOSI_GUIDATA = /^condizioni(:da:.+)?$/;
const CERT: Opz[] = [{ k: 'certo', t: 'Sicura', s: 'l’ha detta o scritta così', ico: '✅' }, { k: 'da_confermare', t: 'Un sospetto', s: 'servono altri esami', ico: '❔' }, { k: 'da_escludere', t: 'Da escludere', s: 'un esame serve a togliere il dubbio', ico: '🔍' }];
const STATI: (Opz & { k: (typeof STATI_CONDIZIONE)[number] })[] = [{ k: 'attivo', t: 'In corso', s: 'la si sta seguendo', ico: '🔵' }, { k: 'cronico', t: 'Da tenere sotto controllo nel tempo', s: 'il medico l’ha detta cronica', ico: '♾️' }, { k: 'risolto', t: 'Passata', s: 'resta nella storia', ico: '✔️' }, { k: 'esito', t: 'Passata, ma ha lasciato qualcosa', s: 'una conseguenza che resta', ico: '🧩' }];

export function PassiDiagnosi({ richiesta, d, personaId, chiudi, salvato, uscita, apriDopo }: Props) {
  const p = richiesta.id ? d.condizioni.find((x) => x.id === richiesta.id) ?? null : null;
  const daEv = richiesta.cosa.startsWith('condizioni:da:') ? d.eventi.find((e) => e.id === richiesta.cosa.split(':')[2]) ?? null : null;
  const prima = useMemo(() => ({ nome: p?.nome ?? '', certezza: (p?.certezza ?? '') as Condizione['certezza'], origine_id: p ? p.origine_id : daEv?.id ?? null, dal: p?.dal ?? (daEv?.data ?? ''), area: p?.area ?? daEv?.aree[0] ?? '', stato: (p?.stato ?? 'attivo') as Condizione['stato'], tipo_esito: p?.tipo_esito ?? '', note: p?.note ?? '' }), [p, daEv]);
  const [v, setV] = useState(prima);
  const metti = (x: Partial<typeof v>) => setV((y) => ({ ...y, ...x }));
  const una = useUna();
  const ev = d.eventi.find((e) => e.id === v.origine_id);
  const [quando, setQuando] = useState(ev && v.dal === ev.data ? 'visita' : v.dal ? 'data' : p ? 'nonso' : '');
  const [nota, setNota] = useState(Boolean(p && !p.origine_id));
  const curePrima = d.farmaci.filter((f) => p && f.condizione_id === p.id).map((f) => f.id);
  const [cure, setCure] = useState<string[]>(curePrima);
  const cureOpz = d.farmaci.filter((f) => curePrima.includes(f.id) || (!f.sospeso && (!f.condizione_id || f.condizione_da_chiedere)));
  const sugg = !p && v.nome.trim().length >= 2 ? COMUNI.filter((x) => norm(x).split(/\s+/).some((w) => w.startsWith(norm(v.nome))) || norm(x).startsWith(norm(v.nome))).filter((x) => norm(x) !== norm(v.nome)).slice(0, 5) : [];
  const doppione = d.condizioni.find((x) => x.id !== p?.id && norm(x.nome) === norm(v.nome) && norm(v.nome));
  /* solo visite (anche al telefono): un esame non dice diagnosi (13/12/2026) */
  const visite = d.eventi.filter((e) => e.tipo === 'visita' || e.id === v.origine_id).sort((a, b) => b.data.localeCompare(a.data));
  const giorno = quando === 'visita' && ev ? ev.data : quando === 'data' ? v.dal : '';
  const passi: PassoA[] = [
    { k: 'nome', nome: 'Come si chiama', tit: 'Come si chiama?', ico: '🏷️', val: unisci(v.nome.trim(), v.certezza && v.certezza !== 'certo' && CERT.find((x) => x.k === v.certezza)!.t.toLowerCase()), manca: !v.nome.trim() && 'Scrivi come si chiama, con le parole del medico.', corpo: <>
      <Testo eti="Con le parole del medico o del referto" val={v.nome} metti={(x) => metti({ nome: x })} ph="per esempio: pressione alta" />
      {sugg.length > 0 && <Lista nome="Parole comuni" eti="Forse è" val="" scegli={(k) => metti({ nome: k })} opz={sugg.map((x) => ({ k: x, t: x, s: d.condizioni.some((y) => norm(y.nome) === norm(x)) ? 'c’è già' : undefined, ico: '🏷️' }))} />}
      {doppione && <Lista nome="C’è già" eti={`C’è già «${doppione.nome}»`} val="" scegli={(k) => { if (k === 'apri') { chiudi(); apriDopo?.('condizione', doppione.id); } else void (async () => { await azioni.collegaReferto(doppione.id, daEv!.id); await salvato(); apriDopo?.('condizione', doppione.id); })(); }}
        opz={[...(daEv ? [{ k: 'collega', t: 'È la stessa: collegala a questa visita', ico: '🔗' }] : []), { k: 'apri', t: 'Apri quella che c’è', ico: '›' }]} />}
      <Lista nome="Come l’ha detta" eti="Come l’ha detta il medico" chiude val={v.certezza} scegli={(k) => metti({ certezza: k as 'certo' })} opz={CERT} /></> },
    { k: 'chi', nome: 'Chi l’ha detta', tit: 'In quale visita?', ico: '🩺', val: ev ? `${ev.tit} ${delEv(ev)}` : nota ? 'era già nota' : '', corpo: <>
      <Cerca ph="Cerca una visita" mostra={visite.length > 5}>{(q) => <Lista nome="In quale visita" val={v.origine_id ?? ''} scegli={(k) => { setNota(false); const e = visite.find((x) => x.id === k)!; const via = v.origine_id === k; metti({ origine_id: via ? null : k, area: v.area || e.aree[0] || '' }); if (!via && !quando) setQuando('visita'); if (via && quando === 'visita') setQuando(''); }}
        opz={visite.filter((e) => e.id === v.origine_id || !q || `${e.tit} ${e.dove} ${cortoEv(e)}`.toLowerCase().includes(q)).slice(0, q ? 10 : 5).map((e) => ({ k: e.id, t: e.tit || 'Visita', s: unisci(cortoEv(e), d.medici.find((y) => y.id === e.medico_id)?.nome ?? e.chi, e.id === daEv?.id && 'da qui'), ico: '🩺' }))} />}</Cerca>
      <Lista nome="Oppure" eti="Oppure" val={nota && !v.origine_id ? 'nota' : ''} scegli={() => { setNota(true); metti({ origine_id: null }); if (quando === 'visita') setQuando(''); }} opz={[{ k: 'nota', t: 'Era già nota da prima', s: 'o la visita non è in archivio', ico: '📁' }]} /></> },
    { k: 'quando', nome: 'Da quando', tit: 'Da quando?', ico: '📅', val: giorno ? corto(giorno) : quando === 'nonso' ? 'non si sa' : '', errore: quando === 'data' && v.dal > oggiIso() && 'È nel futuro: controlla il giorno.', corpo: <>
      <Lista nome="Da quando" chiude val={quando} scegli={setQuando} opz={[...(ev ? [{ k: 'visita', t: 'Da quella visita', s: cortoEv(ev), ico: '🩺' }] : []), { k: 'data', t: ev ? 'Da prima: so la data' : 'So la data', ico: '📅' }, { k: 'nonso', t: 'Non lo so', ico: '🤷' }]} />
      {quando === 'data' && <Testo eti="Da quando, anche più o meno" tipo="date" val={v.dal} metti={(x) => metti({ dal: x })} />}</> },
    { k: 'area', nome: 'Parte del corpo', tit: 'Che parte del corpo?', ico: '🫀', val: v.area ? nomiAree(d, [v.area]) : '', manca: !v.area && 'Scegli di che parte del corpo è: serve a metterla al suo posto.', corpo: <ScegliAree d={d} una val={v.area ? [v.area] : []} prima={ev?.aree ?? []} metti={(a) => metti({ area: a[0] ?? '' })} /> },
    { k: 'adesso', nome: 'Com’è adesso', tit: 'Com’è adesso?', ico: '🧭', val: STATI.find((x) => x.k === v.stato)?.t ?? '', corpo: <><Lista nome="Com’è adesso" val={v.stato} scegli={(k) => metti({ stato: k as 'attivo', ...(k !== 'esito' ? { tipo_esito: '' } : {}) })} opz={STATI} />
      {v.stato === 'esito' && <Lista nome="Cosa ha lasciato" eti="Che cosa ha lasciato · se lo sai" chiude val={v.tipo_esito} scegli={(k) => metti({ tipo_esito: v.tipo_esito === k ? '' : k })} opz={TIPI_ESITO.map((t) => ({ k: t, t: t.replace(/^./, (l) => l.toUpperCase()), ico: '🧩' }))} />}</> },
    ...(cureOpz.length ? [{ k: 'cure', nome: 'Le sue medicine', tit: 'Quali medicine sono per questa?', ico: '💊', val: cure.map((id) => d.farmaci.find((f) => f.id === id)?.nome).filter(Boolean).join(', '), corpo: <><Lista multi nome="Medicine" val={cure} scegli={(k) => setCure(cure.includes(k) ? cure.filter((x) => x !== k) : [...cure, k])} opz={cureOpz.map((f) => ({ k: f.id, t: f.nome, s: unisci(f.dose, f.perche), ico: '💊' }))} /><p className="pv-nota">Ci sono solo quelle non ancora legate a un’altra diagnosi. Se non sei sicuro, salta: è una buona domanda per il medico.</p></> }] : []),
    { k: 'note', nome: 'Note', tit: 'Cosa ha detto il medico?', ico: '✎', val: v.note.trim(), corpo: <Testo lungo eti="In breve, con parole tue" val={v.note} metti={(x) => metti({ note: x })} /> },
  ];
  const corpo = { ...v, nome: v.nome.trim(), note: v.note.trim(), dal: giorno };
  async function salva() {
    let id = p?.id;
    if (p) { const c = cambiati(prima, corpo); if (Object.keys(c).length) await azioni.modifica('condizioni', p.id, c); }
    else id = (await una('diagnosi', () => chiama(Id, `/api/persone/${personaId}/condizioni`, post({ ...corpo, disciplina: ev?.disciplina ?? '' })))).id;
    for (const f of cure.filter((x) => !curePrima.includes(x))) await una(`cura${f}`, () => azioni.curaPer(f, id!));
    for (const f of curePrima.filter((x) => !cure.includes(x))) await una(`via${f}`, () => azioni.curaPer(f, null));
    await salvato(); if (!p) apriDopo?.('condizione', id!);
  }
  return <APassi ico="🏷️" col="var(--diagnosi)" tit={p ? p.nome : 'Una diagnosi'} sub={p ? nomiAree(d, [p.area]) : undefined} passi={passi} cambia={Boolean(p)} da={p ? richiesta.cosa.split(':')[1] : undefined} frase={unisci(v.nome.trim(), giorno && `dal ${corto(giorno)}`, v.area && nomiAree(d, [v.area]))}
    sporco={p ? diverso(corpo, prima) || diverso(cure, curePrima) : diverso(v, prima) || cure.length > 0} salva={salva} chiudi={chiudi} uscita={uscita}
    fondo={p && <Togli t="Eliminala" s="solo se è stata inserita per errore; se è passata, cambia «Com’è adesso»" fai={() => void chiedi(`Eliminare «${p.nome}»?`, 'Le visite, i referti e le medicine restano, senza il collegamento. La trovi per 30 giorni nel cestino.', { si: 'Elimina', rosso: true }).then(async (ok) => { if (ok) { await azioni.elimina('condizioni', p.id); await salvato(); } })} />} />;
}

/* ---------------------------------------------------------------- profilo */
const GRUPPI = ['0+', '0-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];
const CAMPI_PROFILO = ['nome', 'cognome', 'nato', 'luogo_nascita', 'codice_fiscale', 'allergie', 'gruppo_sanguigno', 'telefono', 'indirizzo', 'domicilio', 'contatti', 'mdb_nome', 'mdb_telefono', 'mdb_cellulare', 'mdb_indirizzo', 'riassunto'] as const;
export function PassiProfilo({ richiesta, d, personaId, chiudi, salvato, uscita }: Props) {
  const prima = useMemo(() => ({ ...(Object.fromEntries(CAMPI_PROFILO.map((k) => [k, d.profilo[k] ?? ''])) as Record<(typeof CAMPI_PROFILO)[number], string>), emergenza: d.profilo.emergenza }), [d.profilo]);
  const [v, setV] = useState(prima);
  const metti = (x: Partial<typeof v>) => setV((y) => ({ ...y, ...x }));
  const em = [...v.emergenza, ...(v.emergenza.at(-1)?.nome || !v.emergenza.length ? [{ nome: '', tel: '' }] : [])];
  const pulita = v.emergenza.filter((x) => x.nome.trim() || x.tel.trim());
  const nessuna = /^nessuna/i.test(v.allergie.trim());
  const passi: PassoA[] = [
    { k: 'chi', nome: 'Chi è', tit: 'Nome e data di nascita', ico: '👤', val: unisci(`${v.nome} ${v.cognome}`.trim(), v.nato && `nascita ${corto(v.nato)}`), manca: !v.nome.trim() && 'Serve il nome.', errore: v.codice_fiscale.trim() !== '' && !/^[A-Za-z0-9]{16}$/.test(v.codice_fiscale.trim()) && 'Il codice fiscale ha 16 caratteri: controllalo, o lascialo vuoto.', corpo: <>
      <div className="gd-due"><Testo eti="Nome" val={v.nome} metti={(x) => metti({ nome: x })} /><Testo eti="Cognome" val={v.cognome} metti={(x) => metti({ cognome: x })} /></div><div className="gd-due"><Testo eti="Data di nascita" tipo="date" val={v.nato} metti={(x) => metti({ nato: x })} /><Testo eti="Dove" val={v.luogo_nascita} metti={(x) => metti({ luogo_nascita: x })} /></div>
      <Testo eti="Codice fiscale" val={v.codice_fiscale} metti={(x) => metti({ codice_fiscale: x.toUpperCase() })} ph="per prenotare e per le ricette" /></> },
    { k: 'allergie', nome: 'Allergie e gruppo sanguigno', tit: 'Ci sono allergie?', ico: '⚠️', val: unisci(v.allergie.trim(), v.gruppo_sanguigno && `gruppo ${v.gruppo_sanguigno}`), corpo: <>
      <Lista nome="Allergie" val={nessuna ? 'no' : v.allergie.trim() ? 'si' : ''} scegli={(k) => metti({ allergie: k === 'no' ? 'Nessuna nota' : nessuna ? ' ' : v.allergie || ' ' })} opz={[{ k: 'si', t: 'Sì', s: 'medicine, cibi, lattice, contrasto…', ico: '⚠️' }, { k: 'no', t: 'Nessuna che si sappia', s: 'compare così nel foglio d’emergenza', ico: '✅' }]} />
      {!nessuna && v.allergie !== '' && <Testo lungo eti="Quali, e cosa succede" val={v.allergie.trimStart()} metti={(x) => metti({ allergie: x || ' ' })} ph="per esempio: penicillina, sfogo sulla pelle" />}
      <label className="gd-campo"><span>Gruppo sanguigno · se è scritto da qualche parte</span><select value={v.gruppo_sanguigno} onChange={(e) => metti({ gruppo_sanguigno: e.target.value })}><option value="">non lo so</option>{[...new Set([...GRUPPI, v.gruppo_sanguigno].filter(Boolean))].map((x) => <option key={x}>{x}</option>)}</select></label></> },
    { k: 'base', nome: 'Medico di base', tit: 'Chi è il medico di base?', ico: '🩺', val: unisci(v.mdb_nome, v.mdb_cellulare || v.mdb_telefono), corpo: <>
      {d.medici.length > 0 && <Cerca ph="Cerca in rubrica" eti="Dalla rubrica" mostra={d.medici.length > 4}>{(q) => <Lista nome="Dalla rubrica" val={d.medici.find((m) => m.nome === v.mdb_nome)?.id ?? ''} scegli={(k) => { const m = d.medici.find((x) => x.id === k)!; metti({ mdb_nome: m.nome, mdb_telefono: m.tel || m.struttura_tel, mdb_cellulare: m.cell, mdb_indirizzo: m.indirizzo || m.struttura_indirizzo }); }}
        opz={[...d.medici].sort((a, b) => Number(/base|famiglia/i.test(b.specialita)) - Number(/base|famiglia/i.test(a.specialita))).filter((m) => !q || `${m.nome} ${m.specialita}`.toLowerCase().includes(q)).slice(0, 4).map((m) => ({ k: m.id, t: m.nome, s: m.specialita || undefined, ico: '👨‍⚕️' }))} />}</Cerca>}
      <Testo eti="Nome" val={v.mdb_nome} metti={(x) => metti({ mdb_nome: x })} /><div className="gd-due"><Testo eti="Telefono" tipo="tel" val={v.mdb_telefono} metti={(x) => metti({ mdb_telefono: x })} /><Testo eti="Cellulare" tipo="tel" val={v.mdb_cellulare} metti={(x) => metti({ mdb_cellulare: x })} /></div><Testo eti="Indirizzo dello studio" val={v.mdb_indirizzo} metti={(x) => metti({ mdb_indirizzo: x })} /></> },
    { k: 'emergenza', nome: 'Chi chiamare', tit: 'Chi chiamare in emergenza?', ico: '🚨', val: pulita.map((x) => unisci(x.nome, x.tel)).join(', '), corpo: <div className="pv-sez" style={{ gap: 12 }}>
      {em.map((x, i) => <div key={i} className="gd-due"><Testo eti={i ? 'Un’altra persona' : 'Nome'} val={x.nome} metti={(t) => metti({ emergenza: em.map((y, j) => (j === i ? { ...y, nome: t } : y)) })} /><Testo eti="Telefono" tipo="tel" val={x.tel} metti={(t) => metti({ emergenza: em.map((y, j) => (j === i ? { ...y, tel: t } : y)) })} /></div>)}<p className="pv-nota">Compaiono nel foglio d’emergenza, in quest’ordine.</p></div> },
    { k: 'recapiti', nome: 'Casa e telefono', tit: 'Dove abita?', ico: '🏠', val: unisci(v.indirizzo, v.telefono), corpo: <><Testo eti="Indirizzo di residenza" val={v.indirizzo} metti={(x) => metti({ indirizzo: x })} /><Testo eti="Dove vive, se è un altro posto" val={v.domicilio} metti={(x) => metti({ domicilio: x })} /><Testo eti="Telefono" tipo="tel" val={v.telefono} metti={(x) => metti({ telefono: x })} /><Testo lungo eti="Altri contatti o indicazioni" val={v.contatti} metti={(x) => metti({ contatti: x })} ph="per esempio: citofono, vicina che ha le chiavi" /></> },
    { k: 'sintesi', nome: 'La sintesi', tit: 'La situazione in breve', ico: '📝', val: diviso(v.riassunto)[0] ?? '', corpo: <Testo lungo eti="Come la racconteresti a un medico nuovo, in poche righe" val={v.riassunto} metti={(x) => metti({ riassunto: x })} /> },
  ];
  async function salva() {
    const c = cambiati(prima, { ...v, allergie: v.allergie.trim(), codice_fiscale: v.codice_fiscale.trim(), emergenza: pulita }) as Record<string, unknown>;
    if ('nato' in c) c.nato = c.nato || null;
    if (Object.keys(c).length) await chiama(z.unknown(), `/api/persone/${personaId}/profilo`, { method: 'PATCH', body: JSON.stringify(c) });
    await salvato();
  }
  return <APassi ico="👤" tit="Profilo e sintesi" sub={`${d.profilo.nome} ${d.profilo.cognome}`.trim()} passi={passi} cambia da={richiesta.cosa.split(':')[1]} sporco={diverso({ ...v, emergenza: pulita }, { ...prima, emergenza: prima.emergenza })} salva={salva} chiudi={chiudi} uscita={uscita} />;
}
