/*
 * Profilo e sintesi (16/12/2026): chi è, allergie, i suoi medici, chi chiamare. I medici stanno in rubrica (0044): qui si sceglie
 * chi è quello di base e quali altri la seguono, e se ne completano orari e contatti senza uscire dal profilo.
 */
import { useMemo, useState } from 'react';
import { z } from 'zod';
import { LEGAMI, type ContattoEmergenza, type Medico } from '@quadro/shared';
import { chiama, post } from '../api';
import { APassi, diviso, useUna, type PassoA } from './APassi';
import { corto } from './comuni';
import { azioni } from './dati';
import { Testo } from './Guidato';
import type { Props } from './Modulo';
import { Cerca, Lista, Riga, Sezione, type Opz } from './PezziVisita';
import { cambiati, diverso, norm, ScegliSpecialita, unisci } from './SchedePassi';

const Id = z.object({ id: z.string() }).passthrough();
const GRUPPI = ['0+', '0-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];
const CAMPI = ['nome', 'cognome', 'nato', 'luogo_nascita', 'codice_fiscale', 'allergie', 'gruppo_sanguigno', 'telefono', 'indirizzo', 'domicilio', 'contatti', 'riassunto'] as const;
const CAMPI_BASE = ['nome', 'orari', 'cell', 'tel', 'email', 'indirizzo', 'note'] as const;
type Base = Record<(typeof CAMPI_BASE)[number], string>;
const BASE_VUOTO: Base = { nome: '', orari: '', cell: '', tel: '', email: '', indirizzo: '', note: '' };
const campiDi = (m: Medico): Base => Object.fromEntries(CAMPI_BASE.map((k) => [k, m[k]])) as Base;
const emailStrana = (x: string) => x.trim() !== '' && !/^\S+@\S+\.\S+$/.test(x.trim()) && 'L’email non sembra giusta: controllala, o lasciala vuota.';

/* chi è per la persona: prima chi di solito risponde, poi il resto della famiglia, poi chi è vicino o assiste */
const ICONA: Record<string, string> = { moglie: '👩', marito: '👨', compagna: '👩', compagno: '👨', figlia: '👧', figlio: '👦', sorella: '👩‍🦰', fratello: '👨‍🦰', madre: '👵', padre: '👴', nipote: '🧒', nuora: '👩', genero: '👨',
  'assistente familiare': '🤝', infermiera: '💉', infermiere: '💉', medica: '👩‍⚕️', medico: '👨‍⚕️', amica: '🙂', amico: '🙂', vicina: '🏠', vicino: '🏠', tutrice: '📜', tutore: '📜', altro: '👤' };
const PRIMI = ['figlia', 'figlio', 'moglie', 'marito', 'compagna', 'compagno', 'sorella', 'fratello'];
const VICINI = ['assistente familiare', 'amica', 'amico', 'vicina', 'vicino', 'infermiera', 'infermiere', 'medica', 'medico', 'tutrice', 'tutore', 'altro'];
const FAMIGLIA = ['nipote', 'nuora', 'genero', 'madre', 'padre', ...LEGAMI.filter((x) => ![...PRIMI, ...VICINI, 'nipote', 'nuora', 'genero', 'madre', 'padre'].includes(x))];
const maiusc = (x: string) => x.replace(/^./, (l) => l.toUpperCase());

function ScegliLegame({ val, metti }: { val: string; metti: (x: string) => void }) {
  const [tutti, setTutti] = useState(val !== '' && !PRIMI.includes(val));
  const opz = (l: string[], gruppo?: string): Opz[] => l.map((x) => ({ k: x, t: x === 'altro' ? 'Un’altra persona' : maiusc(x), ico: ICONA[x] ?? '👪', ...(gruppo ? { gruppo } : {}) }));
  return <><Lista nome="Chi è" eti="Chi è per la persona" chiude val={val} scegli={metti} opz={tutti ? [...opz(PRIMI, 'I più stretti'), ...opz(FAMIGLIA, 'Altri in famiglia'), ...opz(VICINI, 'Vicino a casa, o chi assiste')] : opz(PRIMI)} />
    {!tutti && !val && <Lista nome="Altri" val="" scegli={() => setTutti(true)} opz={[{ k: 't', t: 'Un’altra parentela, o non è un parente', s: 'nipote, vicina, assistente familiare…', ico: '👥' }]} />}</>;
}
const CONTATTO: ContattoEmergenza = { nome: '', tel: '', tel2: '', legame: '' };
const numeroStrano = (x: string) => x.trim() !== '' && x.replace(/\D/g, '').length < 3;
const erroreContatto = (x: ContattoEmergenza) => (!x.nome.trim() && (x.tel || x.tel2 || x.legame) ? 'Scrivi come si chiama.' : numeroStrano(x.tel) || numeroStrano(x.tel2) ? 'Il numero sembra troppo corto: controllalo.' : '');
type NuovoRif = { nome: string; specialita: string; tel: string; orari: string };
const RIF: NuovoRif = { nome: '', specialita: '', tel: '', orari: '' };

export function PassiProfilo({ richiesta, d, personaId, chiudi, salvato, uscita, inBozza }: Props) {
  const prima = useMemo(() => Object.fromEntries(CAMPI.map((k) => [k, d.profilo[k] ?? ''])) as Record<(typeof CAMPI)[number], string>, [d.profilo]);
  const [v, setV] = useState(prima), [em, setEm] = useState<ContattoEmergenza[]>(d.profilo.emergenza);
  const metti = (x: Partial<typeof v>) => setV((y) => ({ ...y, ...x }));
  const una = useUna();

  /* il medico di base: uno della rubrica, uno nuovo, o nessuno. In bozza la rubrica non c'è: si scrive nel profilo */
  const base0 = d.medici.find((m) => m.di_base);
  const testo0: Base = base0 ? campiDi(base0) : { ...BASE_VUOTO, nome: d.profilo.mdb_nome, tel: d.profilo.mdb_telefono, cell: d.profilo.mdb_cellulare, indirizzo: d.profilo.mdb_indirizzo };
  const chi0 = base0?.id ?? (d.profilo.mdb_nome ? 'nuovo' : '');
  const [chi, setChi] = useState(chi0), [bm, setBm] = useState<Base>(testo0);
  const mb = (x: Partial<Base>) => setBm((y) => ({ ...y, ...x }));
  const partenza = (k: string): Base => { const m = d.medici.find((x) => x.id === k); return m ? campiDi(m) : k === chi0 ? testo0 : BASE_VUOTO; };
  const baseCambiato = chi !== chi0 || (chi !== '' && diverso(bm, partenza(chi)));
  const scelto = d.medici.find((m) => m.id === chi);

  /* gli altri medici di riferimento */
  const altri0 = d.medici.filter((m) => m.preferito && !m.di_base).map((m) => m.id);
  const [altri, setAltri] = useState<string[]>(altri0), [nuovi, setNuovi] = useState<NuovoRif[]>([]);
  const veri = nuovi.filter((n) => n.nome.trim());
  const rubrica = d.medici.filter((m) => m.id !== chi);

  /* una persona o un medico nuovo si apre da solo, e «Fatto» torna all'elenco */
  const [ap, setAp] = useState<{ che: 'em' | 'rif'; i: number } | null>(null);
  const pulita = em.map((x) => ({ ...x, nome: x.nome.trim(), tel: x.tel.trim(), tel2: x.tel2.trim() })).filter((x) => x.nome || x.tel || x.tel2);
  const cEm = ap?.che === 'em' ? em[ap.i] : undefined, cRif = ap?.che === 'rif' ? nuovi[ap.i] : undefined;
  const mEm = (x: Partial<ContattoEmergenza>) => setEm(em.map((y, j) => (j === ap?.i ? { ...y, ...x } : y)));
  const mRif = (x: Partial<NuovoRif>) => setNuovi(nuovi.map((y, j) => (j === ap?.i ? { ...y, ...x } : y)));
  const chiudiDentro = () => { setEm(em.filter((x) => x.nome.trim() || x.tel.trim() || x.tel2.trim())); setNuovi(nuovi.filter((x) => x.nome.trim())); setAp(null); };
  const nessuna = /^nessuna/i.test(v.allergie.trim());
  const nomeP = v.nome.trim() || 'lei';

  const passi: PassoA[] = [
    { k: 'chi', nome: 'Chi è', tit: 'Nome e data di nascita', ico: '👤', val: unisci(`${v.nome} ${v.cognome}`.trim(), v.nato && `nascita ${corto(v.nato)}`), manca: !v.nome.trim() && 'Serve il nome.', errore: v.codice_fiscale.trim() !== '' && !/^[A-Za-z0-9]{16}$/.test(v.codice_fiscale.trim()) && 'Il codice fiscale ha 16 caratteri: controllalo, o lascialo vuoto.', corpo: <>
      <div className="gd-due"><Testo eti="Nome" val={v.nome} metti={(x) => metti({ nome: x })} /><Testo eti="Cognome" val={v.cognome} metti={(x) => metti({ cognome: x })} /></div><div className="gd-due"><Testo eti="Data di nascita" tipo="date" val={v.nato} metti={(x) => metti({ nato: x })} /><Testo eti="Dove" val={v.luogo_nascita} metti={(x) => metti({ luogo_nascita: x })} /></div>
      <Testo eti="Codice fiscale" val={v.codice_fiscale} metti={(x) => metti({ codice_fiscale: x.toUpperCase() })} ph="per prenotare e per le ricette" /></> },
    ...(!inBozza ? [{ k: 'allergie', nome: 'Allergie e gruppo sanguigno', tit: 'Ci sono allergie?', ico: '⚠️', val: unisci(v.allergie.trim(), v.gruppo_sanguigno && `gruppo ${v.gruppo_sanguigno}`), corpo: <>
      <Lista nome="Allergie" val={nessuna ? 'no' : v.allergie !== '' ? 'si' : ''} scegli={(k) => metti({ allergie: k === 'no' ? 'Nessuna nota' : nessuna ? ' ' : v.allergie || ' ' })} opz={[{ k: 'si', t: 'Sì', s: 'medicine, cibi, lattice, contrasto…', ico: '⚠️' }, { k: 'no', t: 'Nessuna che si sappia', s: 'compare così nel foglio d’emergenza', ico: '✅' }]} />
      {!nessuna && v.allergie !== '' && <Testo lungo eti="Quali, e cosa succede" val={v.allergie.trimStart()} metti={(x) => metti({ allergie: x || ' ' })} ph="per esempio: penicillina, sfogo sulla pelle" />}
      <label className="gd-campo"><span>Gruppo sanguigno · se è scritto da qualche parte</span><select value={v.gruppo_sanguigno} onChange={(e) => metti({ gruppo_sanguigno: e.target.value })}><option value="">non lo so</option>{[...new Set([...GRUPPI, v.gruppo_sanguigno].filter(Boolean))].map((x) => <option key={x}>{x}</option>)}</select></label></> }] : []),

    { k: 'base', nome: 'Medico di base', tit: 'Chi è il medico di base?', ico: '🩺', val: chi ? unisci(bm.nome.trim(), diviso(bm.orari)[0], bm.cell || bm.tel) : '', errore: (chi === 'nuovo' && !bm.nome.trim() && 'Scrivi come si chiama il medico di base, o scegli «Non c’è, o non lo so».') || (chi !== '' && emailStrana(bm.email)), corpo: <>
      <Cerca ph="Cerca in rubrica" mostra={!inBozza && d.medici.length > 5}>{(q) => <Lista nome="Medico di base" chiude val={chi || (chi0 ? 'no' : '')} scegli={(k) => { const n = k === 'no' ? '' : k; setChi(n); setBm(partenza(n)); setAltri([...altri.filter((x) => x !== n && x !== base0?.id), ...(n && base0 && n !== base0.id ? [base0.id] : [])]); }} opz={[
        ...(inBozza ? [] : [...d.medici].sort((a, b) => Number(b.id === chi) - Number(a.id === chi) || Number(/base|famiglia/i.test(b.specialita)) - Number(/base|famiglia/i.test(a.specialita)) || a.nome.localeCompare(b.nome)).filter((m) => m.id === chi || !q || norm(`${m.nome} ${m.specialita}`).includes(norm(q))).slice(0, q ? 8 : 5).map((m) => ({ k: m.id, t: m.nome, s: m.specialita || undefined, ico: '👨‍⚕️' }))),
        { k: 'nuovo', t: chi === 'nuovo' && bm.nome.trim() ? bm.nome : d.medici.length && !inBozza ? 'Un medico che non c’è ancora' : 'Lo scrivo adesso', s: inBozza ? undefined : 'entra anche in rubrica', ico: '＋' }, { k: 'no', t: 'Non c’è, o non lo so', ico: '➖' }]} />}</Cerca>
      {base0 && chi !== base0.id && chi !== '' && <p className="pv-nota">«{base0.nome}» resta in rubrica, fra i medici di riferimento.</p>}
      {chi !== '' && <>
        <Testo eti="Come si chiama" val={bm.nome} metti={(x) => mb({ nome: x })} ph="per esempio: Dott.ssa Anna Ferri" />
        {!inBozza && <Testo lungo eti="Quando riceve" val={bm.orari} metti={(x) => mb({ orari: x })} ph={'un giorno per riga, per esempio:\nlunedì e mercoledì 9–12\nmartedì 15–18, su appuntamento'} />}
        <div className="gd-due"><Testo eti="Cellulare" tipo="tel" val={bm.cell} metti={(x) => mb({ cell: x })} /><Testo eti="Telefono studio" tipo="tel" val={bm.tel} metti={(x) => mb({ tel: x })} /></div>
        {!inBozza && <Testo eti="Email" tipo="email" val={bm.email} metti={(x) => mb({ email: x })} ph="per le ricette e i referti" />}
        <Testo eti="Indirizzo dello studio" val={bm.indirizzo} metti={(x) => mb({ indirizzo: x })} ph="via e città" />
        {!inBozza && <Testo lungo eti="Da ricordare" val={bm.note} metti={(x) => mb({ note: x })} ph="per esempio: le ricette si chiedono per email; chi lo sostituisce quando è via" />}
        {scelto && (scelto.struttura || scelto.struttura_tel) && <p className="pv-nota">Riceve in: {unisci(scelto.struttura, scelto.struttura_indirizzo, scelto.struttura_tel)}. Si cambia dalla sua scheda in rubrica.</p>}</>}</> },

    ...(!inBozza ? [{ k: 'altri', nome: 'Altri medici di riferimento', tit: cRif ? 'Un medico di riferimento' : 'Altri medici di riferimento?', ico: '⭐', val: [...rubrica.filter((m) => altri.includes(m.id)).map((m) => m.nome), ...veri.map((n) => n.nome.trim())].join(', '), corpo: cRif ? <>
        <Testo eti="Come si chiama" val={cRif.nome} metti={(x) => mRif({ nome: x })} ph="per esempio: Dott. Paolo Rinaldi" />
        <Testo eti="Telefono" tipo="tel" val={cRif.tel} metti={(x) => mRif({ tel: x })} /><Testo eti="Quando riceve" val={cRif.orari} metti={(x) => mRif({ orari: x })} ph="per esempio: martedì 15–18, su appuntamento" />
        <ScegliSpecialita d={d} senzaBase val={cRif.specialita} metti={(x) => mRif({ specialita: x })} /></>
      : <>
        {rubrica.length > 0 && <Cerca ph="Cerca in rubrica" eti="Dalla rubrica · anche più di uno" mostra={rubrica.length > 6}>{(q) => <Lista multi nome="Altri medici di riferimento" val={altri} scegli={(k) => setAltri(altri.includes(k) ? altri.filter((x) => x !== k) : [...altri, k])}
          opz={rubrica.filter((m) => altri.includes(m.id) || !q || norm(`${m.nome} ${m.specialita}`).includes(norm(q))).map((m) => ({ k: m.id, t: m.nome, s: unisci(m.specialita, diviso(m.orari)[0] ?? (m.cell || m.tel || m.struttura_tel)) || undefined, ico: '👨‍⚕️' }))} />}</Cerca>}
        <Sezione eti={veri.length ? 'Nuovi' : ''}>{nuovi.map((n, i) => n.nome.trim() && <Riga key={i} ico="👨‍⚕️" t={n.nome} s={unisci(n.specialita, n.orari || n.tel) || undefined} az="cambia" apri={() => setAp({ che: 'rif', i })} />)}
          <Riga ico="＋" t="Un medico che non c’è ancora" s="entra anche in rubrica" az="aggiungi" apri={() => { setNuovi([...nuovi, RIF]); setAp({ che: 'rif', i: nuovi.length }); }} /></Sezione>
        <p className="pv-nota">Vengono per primi quando si sceglie un medico, e compaiono nel foglio d’emergenza. Orari e contatti di ognuno si completano dalla sua scheda in rubrica.</p></> }] : []),

    { k: 'emergenza', nome: 'Chi chiamare', tit: 'Chi chiamare in emergenza?', ico: '🚨', val: pulita.map((x) => unisci(x.nome, x.legame, x.tel)).join('\n'), errore: em.map(erroreContatto).find(Boolean) || false, corpo: cEm ? <>
        <Testo eti="Come si chiama" val={cEm.nome} metti={(x) => mEm({ nome: x })} ph="per esempio: Anna" />
        <Testo eti="Telefono" tipo="tel" val={cEm.tel} metti={(x) => mEm({ tel: x })} /><Testo eti="Un altro numero · se c’è" tipo="tel" val={cEm.tel2} metti={(x) => mEm({ tel2: x })} ph="casa, lavoro" />
        <ScegliLegame key={ap!.i} val={cEm.legame} metti={(x) => mEm({ legame: x })} />
        {(ap!.i > 0 || em.length > 1) && <Sezione eti="Nell’elenco">{ap!.i > 0 && <Riga ico="☝️" t="Chiama prima questa persona" s="passa in cima all’elenco" apri={() => { setEm([cEm, ...em.filter((_, j) => j !== ap!.i)]); setAp({ che: 'em', i: 0 }); }} />}
          <Riga ico="🗑️" t="Togli dall’elenco" apri={() => { setEm(em.filter((_, j) => j !== ap!.i)); setAp(null); }} /></Sezione>}</>
      : <>
        {em.length > 0 && <Sezione eti="In quest’ordine">{em.map((x, i) => <Riga key={i} ico={ICONA[x.legame] ?? '👤'} sopra={i === 0 ? 'la prima da chiamare' : undefined} t={x.nome || x.tel} s={unisci(x.legame, x.nome && x.tel, x.tel2) || undefined} az="cambia" apri={() => setAp({ che: 'em', i })} />)}</Sezione>}
        {em.length < 10 && <Sezione eti=""><Riga ico="＋" t={em.length ? 'Un’altra persona' : 'Aggiungi una persona'} s="nome, parentela e uno o due numeri" az="aggiungi" apri={() => { setEm([...em, CONTATTO]); setAp({ che: 'em', i: em.length }); }} /></Sezione>}
        <p className="pv-nota">Compaiono nel foglio d’emergenza. Meglio almeno due: se la prima persona non risponde, c’è la seconda.</p></> },

    { k: 'recapiti', nome: 'Casa e telefono', tit: 'Dove abita?', ico: '🏠', val: unisci(v.indirizzo, v.telefono), corpo: <><Testo eti="Indirizzo di residenza" val={v.indirizzo} metti={(x) => metti({ indirizzo: x })} /><Testo eti="Dove vive, se è un altro posto" val={v.domicilio} metti={(x) => metti({ domicilio: x })} /><Testo eti="Telefono" tipo="tel" val={v.telefono} metti={(x) => metti({ telefono: x })} /><Testo lungo eti="Altri contatti o indicazioni" val={v.contatti} metti={(x) => metti({ contatti: x })} ph="per esempio: citofono, vicina che ha le chiavi" /></> },
    ...(!inBozza ? [{ k: 'sintesi', nome: 'La sintesi', tit: 'La situazione in breve', ico: '📝', val: diviso(v.riassunto)[0] ?? '', corpo: <Testo lungo eti="Come la racconteresti a un medico nuovo, in poche righe" val={v.riassunto} metti={(x) => metti({ riassunto: x })} /> }] : []),
  ];
  async function salva() {
    const b = Object.fromEntries(Object.entries(bm).map(([k, x]) => [k, x.trim()])) as Base;
    const c = cambiati(prima, { ...v, allergie: v.allergie.trim(), codice_fiscale: v.codice_fiscale.trim() }) as Record<string, unknown>;
    if ('nato' in c) c.nato = c.nato || null;
    if (diverso(pulita, d.profilo.emergenza)) c.emergenza = pulita;
    if (inBozza && baseCambiato) Object.assign(c, { mdb_nome: chi ? b.nome : '', mdb_telefono: chi ? b.tel : '', mdb_cellulare: chi ? b.cell : '', mdb_indirizzo: chi ? b.indirizzo : '' });
    if (Object.keys(c).length) await una('profilo', () => chiama(z.unknown(), `/api/persone/${personaId}/profilo`, { method: 'PATCH', body: JSON.stringify(c) }));
    if (!inBozza) {
      if (baseCambiato) {
        if (!chi) { if (base0) await una('base', () => azioni.modifica('medici', base0.id, { di_base: false })); else await una('base', () => chiama(z.unknown(), `/api/persone/${personaId}/profilo`, { method: 'PATCH', body: JSON.stringify({ mdb_nome: '', mdb_telefono: '', mdb_cellulare: '', mdb_indirizzo: '' }) })); }
        else if (chi === 'nuovo') await una('base', () => chiama(Id, `/api/persone/${personaId}/medici`, post({ ...b, specialita: 'Medico di base', di_base: true })));
        else await una('base', () => azioni.modifica('medici', chi, { ...cambiati(partenza(chi), b), ...(chi !== base0?.id ? { di_base: true, preferito: false } : {}) }));
      }
      /* chi era di base e lascia il posto, il server lo mette già fra quelli di riferimento */
      for (const m of rubrica) if (altri.includes(m.id) !== (m.id === base0?.id ? chi !== '' : m.preferito)) await una(`rif${m.id}`, () => azioni.modifica('medici', m.id, { preferito: altri.includes(m.id) }));
      for (const [i, n] of veri.entries()) await una(`nuovo${i}`, () => chiama(Id, `/api/persone/${personaId}/medici`, post({ nome: n.nome.trim(), specialita: n.specialita, tel: n.tel.trim(), orari: n.orari.trim(), preferito: true })));
    }
    await salvato();
  }
  return <APassi ico="👤" tit="Profilo e sintesi" sub={`${d.profilo.nome} ${d.profilo.cognome}`.trim()} passi={passi} cambia da={richiesta.cosa.split(':')[1]} salva={salva} chiudi={chiudi} uscita={uscita}
    sporco={diverso(v, prima) || diverso(pulita, d.profilo.emergenza) || baseCambiato || diverso([...altri].sort(), [...altri0].sort()) || veri.length > 0}
    dentro={cEm ? { tit: cEm.nome.trim() || `Chi chiamare per ${nomeP}`, ico: '🚨', errore: erroreContatto(cEm), chiudi: chiudiDentro } : cRif ? { tit: cRif.nome.trim() || 'Un medico di riferimento', ico: '⭐', errore: !cRif.nome.trim() && (cRif.tel || cRif.orari || cRif.specialita) ? 'Scrivi come si chiama.' : '', chiudi: chiudiDentro } : null} />;
}
