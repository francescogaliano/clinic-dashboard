/*
 * Nuova cura (21/12/2026, doc 40, mockup TC1–TC3): prima «dove si fa». A casa è la medicina di sempre; in ospedale è una terapia a
 * cicli: lo schema si ricopia dalla lettera, le sedute dopo la prossima sono previsioni. Lo stesso percorso serve per cambiarla.
 */
import { calendario, schemaInParole, Terapia, type NuovaTerapia as Corpo } from '@quadro/shared';
import { useState } from 'react';
import { z } from 'zod';
import { chiama, post } from '../api';
import { APassi, nomeMedicoDi, ScegliMedico, ScegliPosto, useUna, type PassoA } from './APassi';
import { cortoEv, oggiIso } from './comuni';
import { nomeNuovo, Testo } from './Guidato';
import type { Props } from './Modulo';
import { Cerca, Lista, Sezione, Testata } from './PezziVisita';
import { usePasso } from './ritorno';
import { giornoMese, ICO_TERAPIA, terapiaDi } from './terapie';

/** «Dove si fa?»: la prima domanda di ogni cura nuova. */
export function DoveSiFa({ scegli, chiudi }: { scegli: (k: 'casa' | 'ospedale') => void; chiudi: () => void }) {
  usePasso(() => false);
  return <div className="pv"><Testata ico="💊" tit="Una nuova cura" chiudi={chiudi} cima="dove" /><div className="mbody pv-corpo">
    <Lista nome="Dove si fa" eti="Dove si fa?" val="" scegli={(k) => scegli(k as 'casa')} opz={[
      { k: 'casa', t: 'A casa', s: 'compresse, gocce, pomate, punture: con gli orari', ico: '🏠' },
      { k: 'ospedale', t: 'In ospedale, a cicli', s: 'chemioterapia, immunoterapia, radioterapia, infusioni', ico: '🏥' }]} />
    <p className="pv-nota">Per una terapia in ospedale non ci sono promemoria «prendi la medicina»: ci sono le sedute.</p></div></div>;
}

const GENERI = [{ k: 'chemio', t: 'Chemioterapia' }, { k: 'immuno', t: 'Immunoterapia o biologico' }, { k: 'radio', t: 'Radioterapia' }, { k: 'infusione', t: 'Infusione o trasfusione', s: 'ferro, immunoglobuline…' }, { k: 'altro', t: 'Un’altra', s: 'con le parole della lettera' }] as const;
const NOMI: Record<string, string> = { chemio: 'Chemioterapia', immuno: 'Immunoterapia', radio: 'Radioterapia', infusione: 'Infusione', altro: '' };
type G = '' | Terapia['genere'];
type Bozza = { genere: G; nome: string; ritmo: '' | Terapia['ritmo']; ogni: string; giorni: string; cicli: string; dal: string; fatte: string; farmaci: string; origine: string | null; medico: string; dove: string; accompagna: string;
  sedute: 'prossima' | 'tutte'; ora: string; esami: boolean; esamiGiorni: string; altra: string; altraGiorni: string; note: string };
const VUOTA: Bozza = { genere: '', nome: '', ritmo: '', ogni: '', giorni: '', cicli: '', dal: '', fatte: '', farmaci: '', origine: null, medico: '', dove: '', accompagna: '', sedute: 'prossima', ora: '', esami: false, esamiGiorni: '2', altra: '', altraGiorni: '1', note: '' };
const daT = (t: Terapia): Bozza => ({ ...VUOTA, genere: t.genere, nome: t.nome, ritmo: t.ritmo, ogni: t.ogni ? String(t.ogni) : '', giorni: t.giorni.join(', '), cicli: t.cicli ? String(t.cicli) : '', dal: t.dal ?? '', farmaci: t.farmaci, origine: t.origine_id,
  medico: t.medico_id ?? '', dove: t.dove, accompagna: t.accompagna, sedute: t.sedute, ora: t.ora, note: t.note });
const intero = (x: string, max: number) => { const n = Number(x.trim()); return x.trim() && Number.isInteger(n) && n >= 1 && n <= max ? n : null; };
const giorniDi = (x: string) => [...new Set((x.match(/\d+/g) ?? []).map(Number))].filter((n) => n > 0).sort((a, b) => a - b);

export function PassiTerapia({ richiesta, d, personaId, chiudi, salvato, uscita, apriDopo }: Props) {
  const t = richiesta.id ? terapiaDi(d, richiesta.id) : undefined, oggi = oggiIso(), una = useUna();
  const da = richiesta.cosa.split(':');
  const origine0 = !t && da[1] === 'da' ? da[2] ?? null : null;
  const [prima] = useState<Bozza>(() => (t ? daT(t) : { ...VUOTA, origine: origine0, medico: d.eventi.find((e) => e.id === origine0)?.medico_id ?? '', dal: richiesta.giorno ?? '' }));
  const [b, setB] = useState(prima);
  const [altroNome, setAltroNome] = useState(Boolean(t && !Object.values(NOMI).includes(t.nome)));
  const metti = (x: Partial<Bozza>) => setB((v) => ({ ...v, ...x }));
  const feriali = b.ritmo === 'feriali', cicli = intero(b.cicli, 99), ogni = intero(b.ogni, 366), giorni = giorniDi(b.giorni), cosa = feriali ? 'sedute' : 'cicli';
  const pronto = b.ritmo && !((b.ritmo === 'ogni' || b.ritmo === 'giorni') && (!ogni || ogni < 2)) && !(b.ritmo === 'giorni' && (!giorni.length || giorni.at(-1)! > ogni!));
  const schema = pronto ? { ritmo: b.ritmo as Terapia['ritmo'], ogni, giorni: b.ritmo === 'giorni' ? giorni : [], cicli } : null;
  const nome = b.nome.trim() || NOMI[b.genere] || '';
  /* quante sedute cadono fino a oggi: il massimo di «già fatte» */
  const cal = schema && b.dal ? calendario({ ...schema, cicli: cicli ?? 60 }, b.dal) : [];
  const passate = cal.filter((x) => x.data && x.data <= oggi).length, fatte = Math.min(Number(b.fatte) || 0, passate);
  const frase = schema ? `${nome ? `${nome}: ` : ''}${schemaInParole(schema)}${b.dal ? `, dal ${giornoMese(b.dal)}` : ''}` : nome;
  const visite = d.eventi.filter((e) => e.tipo === 'visita' && (!b.dal || e.data <= b.dal)).sort((x, y) => y.data.localeCompare(x.data));
  const vis = b.origine ? d.eventi.find((e) => e.id === b.origine) : undefined;
  const scegliVisita = (id: string | null) => { const e = d.eventi.find((x) => x.id === id); metti({ origine: id, ...(e && !b.medico && e.medico_id ? { medico: e.medico_id } : {}), ...(e && !b.dove && e.dove ? { dove: e.dove } : {}) }); };
  const prossime = cal.slice(fatte, fatte + 1).map((x) => x.data).find((x) => x && x >= oggi);

  const passi: PassoA[] = [
    { k: 'cosa', nome: 'Che terapia', tit: 'Che terapia è?', ico: b.genere ? ICO_TERAPIA[b.genere] : '🏥', val: nome, manca: !b.genere ? 'Scegli che terapia è.' : !nome ? 'Scrivi come si chiama.' : false, corpo: <>
      <Lista nome="Che terapia è" chiude val={b.genere} scegli={(k) => { metti({ genere: k as G, nome: NOMI[k]!, ...(k === 'radio' && !b.ritmo ? { ritmo: 'feriali' } : {}) }); setAltroNome(k === 'altro'); }} opz={GENERI.map((g) => ({ ...g, ico: ICO_TERAPIA[g.k] }))} />
      {b.genere && (altroNome ? <Testo eti="Come si chiama nella lettera" val={b.nome} metti={(x) => metti({ nome: x })} ph="per esempio: Terapia con ferro" /> : <button type="button" className="tf-link" onClick={() => setAltroNome(true)}>darle un altro nome</button>)}</> },
    { k: 'schema', nome: 'Lo schema', tit: 'Lo schema', ico: '📋', val: schema ? `${schemaInParole(schema)}${b.dal && !t ? `, dal ${giornoMese(b.dal)}` : ''}${fatte ? ` · ${fatte} già ${fatte === 1 ? 'fatta' : 'fatte'}` : ''}` : '',
      manca: !b.ritmo ? 'Scegli ogni quanto si fa.' : !schema ? (b.ritmo === 'giorni' && ogni && giorni.length && giorni.at(-1)! > ogni ? `Un ciclo dura ${ogni} giorni: il giorno ${giorni.at(-1)} non ci sta.` : b.ritmo === 'giorni' && ogni ? 'Scrivi in quali giorni del ciclo si fa, per esempio 1 e 8.' : 'Scrivi ogni quanti giorni comincia un ciclo.') : false,
      errore: b.cicli.trim() && !cicli ? `Il numero di ${cosa} non è valido.` : false, corpo: <>
        <Lista nome="Ogni quanto" eti="Ogni quanto? Com’è scritto nella lettera" chiude val={b.ritmo} scegli={(k) => metti({ ritmo: k as Terapia['ritmo'] })} opz={[
          { k: 'ogni', t: 'Un giorno ogni tanto', s: 'per esempio ogni 21 giorni', ico: '🔁' }, { k: 'giorni', t: 'Più giorni in ogni ciclo', s: 'per esempio il giorno 1 e il giorno 8', ico: '📆' },
          { k: 'feriali', t: 'Tutti i giorni feriali', s: 'di solito la radioterapia', ico: '🗓️' }, { k: 'volta', t: 'Lo decidono di volta in volta', ico: '❔' }]} />
        {(b.ritmo === 'ogni' || b.ritmo === 'giorni') && <div className="gd-due"><Testo eti="Un ciclo ogni quanti giorni" tipo="number" val={b.ogni} metti={(x) => metti({ ogni: x })} ph="21" />
          {b.ritmo === 'giorni' && <Testo eti="In quali giorni del ciclo" val={b.giorni} metti={(x) => metti({ giorni: x })} ph="1, 8" />}</div>}
        {b.ritmo && <div className="gd-due"><Testo eti={`${feriali ? 'Quante' : 'Quanti'} ${cosa} · se lo sai`} tipo="number" val={b.cicli} metti={(x) => metti({ cicli: x })} ph={feriali ? '25' : '6'} />
          {!t && <label className="gd-campo"><span>{passate ? 'Il primo giorno, quando ha cominciato' : 'Il primo giorno'}</span><input type="date" value={b.dal} onChange={(e) => metti({ dal: e.target.value })} /></label>}</div>}
        {!t && passate > 0 && b.dal < oggi && <><Testo eti={`Quante sedute ha già fatto? Da 0 a ${passate}`} tipo="number" val={b.fatte} metti={(x) => metti({ fatte: x })} ph={String(passate)} />
          <p className="pv-nota">Entrano nell’archivio con i giorni dello schema: se una è stata fatta un altro giorno, si corregge da lì.</p></>}
        {t && <p className="pv-nota">Cambiano solo le sedute previste. Quelle fatte e quelle già in agenda restano dove sono.</p>}</> },
    { k: 'farmaci', nome: 'I farmaci', tit: 'I farmaci, come sono scritti', ico: '🧾', val: b.farmaci.trim().split('\n')[0] ?? '', corpo: <><Testo lungo eti="Nome e dose, ricopiati dalla lettera" val={b.farmaci} metti={(x) => metti({ farmaci: x })} />
      <Testo lungo eti="Altro da ricordare · se vuoi" val={b.note} metti={(x) => metti({ note: x })} /></> },
    { k: 'chi', nome: 'Chi e dove', tit: 'Chi l’ha decisa, e dove si fa', ico: '🩺', val: [vis?.tit, nomeMedicoDi(d, b.medico), b.dove].filter(Boolean).join(' · '), corpo: <>
      <Cerca ph="Cerca una visita" eti="La visita in cui è stata decisa" mostra={visite.length > 4}>{(q) => <Lista nome="La visita" chiude val={b.origine ?? ''} scegli={(k) => scegliVisita(b.origine === k ? null : k)}
        opz={visite.filter((e) => e.id === b.origine || !q || `${e.tit} ${e.dove} ${e.chi}`.toLowerCase().includes(q)).slice(0, q ? 8 : 4).map((e) => ({ k: e.id, t: e.tit || 'Visita', s: cortoEv(e), ico: '🩺' }))} />}</Cerca>
      <ScegliMedico d={d} val={b.medico} metti={(x) => metti({ medico: x })} eti="Chi la segue" />
      <ScegliPosto d={d} val={b.dove} metti={(x) => metti({ dove: x })} prima={vis?.dove ? [vis.dove] : []} />
      <Testo eti="Chi accompagna · se è sempre lo stesso" val={b.accompagna} metti={(x) => metti({ accompagna: x })} /></> },
    ...(t ? [] : [{ k: 'sedute', nome: 'Le sedute', tit: 'Le sedute', ico: '📅', val: [b.sedute === 'tutte' ? 'tutte fra le cose da fare' : 'la prossima fra le cose da fare', b.esami && `esami del sangue ${b.esamiGiorni || 0} giorni prima`].filter(Boolean).join(' · '),
      errore: b.esami && !/^\d{1,2}$/.test(b.esamiGiorni) ? 'Scrivi quanti giorni prima si fanno gli esami.' : false, corpo: <>
        <Lista nome="Quali metto fra le cose da fare" eti="Quali metto fra le cose da fare?" val={b.sedute} scegli={(k) => metti({ sedute: k as 'tutte' })} opz={[
          { k: 'prossima', t: 'Solo la prossima', s: `quando la segni fatta, ti propongo quella dopo`, ico: '1️⃣' }, { k: 'tutte', t: cicli ? `Tutte le sedute` : 'Tutte quelle che si sanno', s: 'con le date dello schema: potranno cambiare', ico: '🗂️' }]} />
        <Testo eti="A che ora di solito · se lo sai" tipo="time" val={b.ora} metti={(x) => metti({ ora: x })} />
        <Lista nome="Prima di ogni seduta" eti="Prima di ogni seduta" multi val={[...(b.esami ? ['esami'] : []), ...(b.altra ? ['altra'] : [])]} scegli={(k) => (k === 'esami' ? metti({ esami: !b.esami }) : metti({ altra: b.altra ? '' : ' ' }))} opz={[
          { k: 'esami', t: 'Esami del sangue', ico: '🧪' }, { k: 'altra', t: 'Un’altra cosa', s: 'una visita, una telefonata', ico: '📌' }]} />
        {b.esami && <Testo eti="Esami: quanti giorni prima" tipo="number" val={b.esamiGiorni} metti={(x) => metti({ esamiGiorni: x })} ph="2" />}
        {b.altra && <div className="gd-due"><Testo eti="Che cosa" val={b.altra.trimStart()} metti={(x) => metti({ altra: x || ' ' })} /><Testo eti="Quanti giorni prima" tipo="number" val={b.altraGiorni} metti={(x) => metti({ altraGiorni: x })} /></div>}
        <p className="pv-nota">Le date sono una previsione: vale sempre quella che dà l’ospedale.{b.dal && !prossime && passate ? ' La prossima seduta entra senza giorno: lo scrivi quando lo sai.' : ''}</p></> } as PassoA]),
  ];

  const salva = async () => {
    let medico: string | null = b.medico && !nomeNuovo(b.medico) ? b.medico : null;
    if (nomeNuovo(b.medico).trim()) medico = (await una('medico', () => chiama(z.object({ id: z.string() }).passthrough(), `/api/persone/${personaId}/medici`, post({ nome: nomeNuovo(b.medico).trim() })))).id;
    const base = { nome, genere: b.genere as Terapia['genere'], farmaci: b.farmaci.trim(), ...schema!, dove: b.dove.trim(), accompagna: b.accompagna.trim(), medico_id: medico, origine_id: b.origine, note: b.note.trim() };
    if (t) {
      const cambiati = Object.fromEntries(Object.entries(base).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(t[k as keyof typeof t])));
      if (Object.keys(cambiati).length) await chiama(Terapia, `/api/terapie/${t.id}`, { method: 'PATCH', body: JSON.stringify(cambiati) });
      await salvato(); return;
    }
    const corpo: Corpo = { ...base, dal: b.dal || null, gia_fatte: fatte, sedute: b.sedute, ora: b.ora,
      prima: [...(b.esami ? [{ tit: 'Esami del sangue', tipo: 'esame' as const, giorni: Number(b.esamiGiorni) }] : []), ...(b.altra.trim() ? [{ tit: b.altra.trim(), tipo: 'altro' as const, giorni: Number(b.altraGiorni) || 0 }] : [])] };
    const r = await una('terapia', () => chiama(Terapia, `/api/persone/${personaId}/terapie`, post(corpo)));
    await salvato(); apriDopo?.('terapia', r.id);
  };
  return <APassi ico={b.genere ? ICO_TERAPIA[b.genere] : '🏥'} tit={t ? nome : 'Nuova terapia'} sub={t ? 'la terapia' : 'controlla e salva: niente è ancora salvato'} passi={passi} frase={frase || undefined} cambia={Boolean(t)} da={t ? da[1] : undefined}
    sporco={JSON.stringify(b) !== JSON.stringify(prima)} salva={salva} chiudi={chiudi} uscita={uscita} etiSalva={t ? 'Salva' : 'Salva la terapia'}
    fondo={!t && b.sedute === 'tutte' && cicli ? <Sezione eti="Da sapere"><p className="pv-nota">Entrano fra le cose da fare {Math.max(0, cal.length - fatte)} sedute{b.esami ? ', ognuna con i suoi esami' : ''}.</p></Sezione> : undefined} />;
}
