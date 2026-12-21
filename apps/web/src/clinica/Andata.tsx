/*
 * «Com'è andata?» (16/12/2026, canvas PV11): un impegno arrivato al suo giorno, o già fatto. Prima come è andata, poi solo le
 * domande di quel caso. Se è stata fatta, si racconta subito con giorno, medico e posto già scritti, o si segna e basta.
 */
import { useEffect, useState } from 'react';
import type { Impegno } from '@quadro/shared';
import { messaggio } from '../api';
import { corto, cortoEv, oggiIso, TIPI_EVENTO } from './comuni';
import { azioni } from './dati';
import { Testo } from './Guidato';
import type { Props } from './Modulo';
import { Frase, Lista, NelPercorso, Testata, type Opz } from './PezziVisita';
import { usePasso } from './ritorno';
import { sedutaDi } from './terapie';

type Come = '' | 'previsto' | 'altro_giorno' | 'archivio' | 'rimandata' | 'no';
const gruppo = (t: string) => (t === 'visita' || t === 'sentire' ? 'v' : t === 'esame' || t === 'imaging' ? 'e' : t);
const giornoLungo = (x: string) => new Date(`${x}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const ieri = () => { const t = new Date(`${oggiIso()}T12:00:00`); t.setDate(t.getDate() - 1); return t.toISOString().slice(0, 10); };
const piu = (n: number) => { const t = new Date(`${oggiIso()}T12:00:00`); t.setDate(t.getDate() + n); return t.toISOString().slice(0, 10); };
const MOTIVI: Opz[] = [{ k: 'non_serve', t: 'Il medico ha detto che non serve più', ico: '🩺' }, { k: 'deciso', t: 'Abbiamo deciso di non farlo', ico: '🙅' }, { k: 'referto_perso', t: 'Il referto non arriverà', s: 'il centro l’ha perso, o non lo rilascia', ico: '📄' }, { k: 'altro', t: 'Un altro motivo', ico: '✎' }];

/** le parole giuste per il genere della cosa */
const f = (s: Impegno) => (s.tipo === 'visita' || s.tipo === 'terapia' || s.genere === 'fisioterapia' ? 'a' : 'o');

export function Andata({ richiesta, d, personaId, chiudi, salvato, uscita, cambia, passaA, ricarica }: Props) {
  const s = d.agenda.find((x) => x.id === richiesta.cosa.split(':')[1]);
  const oggi = oggiIso();
  const [come, setCome] = useState<Come>((richiesta.cosa.split(':')[2] as Come | undefined) ?? '');
  const [giorno, setGiorno] = useState(''), [altro, setAltro] = useState('');
  const [nuovo, setNuovo] = useState(''), [data, setData] = useState(''), [ora, setOra] = useState('');
  const [motivo, setMotivo] = useState(''), [nota, setNota] = useState('');
  const [poi, setPoi] = useState(false);
  const [invio, setInvio] = useState(false), [errore, setErrore] = useState('');
  const seduta = s ? sedutaDi(d, { scadenza: s.id }) : null;
  const visita = s?.tipo === 'visita' || s?.tipo === 'sentire', esame = s?.tipo === 'esame' || s?.tipo === 'imaging';
  /* si racconta con le schermate della visita: anche un ricovero, un intervento, un vaccino */
  const raccontabile = visita || s?.tipo === 'vaccino' || Boolean(s?.genere && s.genere !== 'altro');
  const passata = s?.data && s.data <= oggi ? s.data : null;
  /* il giorno in cui è stata fatta */
  const fattaIl = come === 'previsto' ? passata ?? oggi : giorno === 'altro' ? altro : giorno;
  const esci = () => { if (!invio) chiudi(); };
  useEffect(() => { if (uscita) uscita.current = esci; return () => { if (uscita) uscita.current = null; }; });
  usePasso(() => { if (poi || !come) return false; setCome(''); setErrore(''); return true; });
  if (!s) return <div className="pv"><Testata ico="❔" tit="Com’è andata?" chiudi={chiudi} cima="x" /><div className="mbody pv-corpo"><p className="pv-nota">Questo impegno non c’è più.</p></div></div>;

  const prescritto = s.origine_id ? d.eventi.find((e) => e.id === s.origine_id)?.data ?? '' : '';
  const vicino = (x: string) => Math.abs(Date.parse(x) - Date.parse(passata ?? oggi)) / 86_400_000 <= 30;
  const usata = (id: string) => d.agenda.some((x) => x.evento_id === id && x.id !== s.id);
  const archivio = d.eventi.filter((e) => (visita || esame) && gruppo(e.tipo) === gruppo(s.tipo) && e.data <= oggi && e.data >= prescritto && vicino(e.data))
    .sort((x, y) => Number(usata(x.id)) - Number(usata(y.id)) || y.data.localeCompare(x.data)).slice(0, 5);
  const a = f(s);
  /* 17/12: un esame si chiude spesso quando arriva l'esito: il giorno che conta è quello in cui è stato fatto, mai quello dell'esito */
  const diEsame = esame ? { oggi: 'è andato a farlo oggi', prima: 'anche se l’esito è arrivato adesso: conta il giorno dell’esame' } : null;
  const opz: Opz[] = [
    { k: 'previsto', t: passata ? (passata === oggi ? `Fatt${a} oggi, come previsto` : `Fatt${a} ${giornoLungo(passata)}, come previsto`) : `Fatt${a} oggi`, ...(diEsame && !passata ? { s: diEsame.oggi } : {}), ico: '✅', gruppo: `È stat${a} fatt${a}` },
    { k: 'altro_giorno', t: passata ? `Fatt${a} un altro giorno` : `Fatt${a} nei giorni scorsi`, ...(diEsame ? { s: diEsame.prima } : {}), ico: '📅', gruppo: `È stat${a} fatt${a}` },
    ...(archivio.length ? [{ k: 'archivio', t: 'È già scritta nell’archivio', s: 'la colleghi, così non nasce un doppione', ico: '🗂️', gruppo: `È stat${a} fatt${a}` }] : []),
    { k: 'rimandata', t: s.data ? `È rimandat${a}` : `Si fa più avanti`, s: 'ha un giorno nuovo, o va fissata di nuovo', ico: '⏭️', gruppo: `Non è stat${a} fatt${a}` },
    { k: 'no', t: 'Non si farà più', s: 'resta nella storia, con il motivo', ico: '⊘', gruppo: `Non è stat${a} fatt${a}` }];

  const fai = async (p: () => Promise<unknown>, dopo?: () => void) => { setInvio(true); setErrore(''); try { await p(); if (dopo) { await ricarica?.(); dopo(); } else await salvato(); } catch (e) { setErrore(messaggio(e)); setInvio(false); } };
  const pronta = (come === 'previsto' || come === 'altro_giorno') && Boolean(fattaIl) && fattaIl <= oggi;
  const racconta = () => { const r = { cosa: raccontabile ? (s.tipo === 'sentire' ? 'sentito' : s.tipo === 'vaccino' ? 'fatta-vaccino' : s.genere && s.genere !== 'altro' ? `fatta-${s.genere}` : 'visita') : s.tipo, id: null, impegno: s.id, giorno: fattaIl }; if (passaA) passaA(r, { ...richiesta, cosa: `andata:${s.id}` }); else cambia(r); };
  const soloFatta = () => void fai(() => azioni.fatto(s.id, null, { data: fattaIl }));
  const esameDi = s.origine_id ? d.eventi.find((e) => e.id === s.origine_id && (e.tipo === 'esame' || e.tipo === 'imaging')) : undefined;
  const nonSiFa = () => void fai(async () => { await azioni.nonSiFa(s.id, motivo, nota.trim()); if (motivo === 'referto_perso' && esameDi) await azioni.esito(personaId, esameDi.id, 'non_arriva'); }, motivo === 'referto_perso' ? () => { setPoi(true); setInvio(false); } : undefined);
  const rimanda = () => { if (nuovo === 'fissata') { if (!data) { setErrore('Scegli il giorno nuovo.'); return; } void fai(() => azioni.fissa(s.id, data, ora)); } else void fai(async () => { if (s.data) await azioni.sfissa(s.id); }); };

  const frase = come === 'rimandata' ? (nuovo === 'fissata' ? `${s.tit}: rimandat${a}${data ? ` al ${corto(data)}` : ''}${ora ? ` alle ${ora}` : ''}` : nuovo === 'dafissare' ? `${s.tit}: da fissare di nuovo` : '')
    : come === 'no' && motivo ? `${s.tit}: non si farà` : pronta ? `${s.tit}, fatt${a} ${fattaIl === oggi ? 'oggi' : fattaIl === ieri() ? 'ieri' : giornoLungo(fattaIl)}` : '';
  const azione: [string, () => void] | null = come === 'rimandata' && nuovo ? ['Salva', rimanda] : come === 'no' && motivo ? ['Salva', nonSiFa] : pronta && !raccontabile && !esame ? [`Segna fatt${a}`, soloFatta] : null;

  if (poi) { const nome = esameDi?.tit || s.tit.replace(/^ritirare (il )?referto:?\s*/i, '');
    const crea = (k: string) => k === 'niente' ? void salvato() : void fai(() => azioni.nuovoImpegno(personaId, k === 'copia'
      ? { tit: `Chiedere una copia del referto: ${nome}`, tipo: 'altro', entro: piu(14), dove: esameDi?.dove ?? s.dove, telefono: s.telefono, origine_id: esameDi?.id ?? s.origine_id, aree: s.aree }
      : { tit: nome || 'Rifare l’esame', tipo: esameDi?.tipo === 'imaging' ? 'imaging' : 'esame', origine_id: esameDi?.id ?? s.origine_id, aree: s.aree }));
    return <div className="pv"><Testata ico="📄" tit="E adesso?" sub={s.tit} senzaIndietro chiudi={() => void salvato()} cima="poi" /><div className="mbody pv-corpo">
      <Lista nome="E adesso" eti="Segnato: il referto non arriverà" val="" scegli={crea} opz={[{ k: 'copia', t: 'Chiederne una copia', s: 'un promemoria, entro due settimane', ico: '📨' }, { k: 'rifare', t: 'Rifare l’esame', s: 'da prenotare, collegato a questo', ico: '🔁' }, { k: 'niente', t: 'Va bene così', s: 'non serve recuperarlo', ico: '➖' }]} />
      {errore && <p className="pv-err" role="alert">{errore}</p>}</div></div>; }

  return <NelPercorso.Provider value>
    <div className="pv">
      <Testata ico={TIPI_EVENTO[s.tipo]?.icona ?? '❔'} tit={!come ? 'Com’è andata?' : come === 'rimandata' ? 'Quando si fa?' : come === 'no' ? 'Perché non si farà?' : come === 'archivio' ? 'Qual è?' : !pronta ? 'Quando è stata fatta?'.replace('stata fatta', `stat${a} fatt${a}`) : raccontabile ? (a === 'a' ? 'La racconti adesso?' : 'Lo racconti adesso?') : esame ? 'C’è già il referto?' : `Segno che è stat${a} fatt${a}?`}
        sub={[s.tit, s.data ? cortoEv(s) : ''].filter(Boolean).join(' · ')} indietro={Boolean(come)} chiudi={esci} cima={`${come}${pronta}`} />
      <div className="mbody pv-corpo">
        <Frase t={frase} />
        {!come && <Lista nome="Com’è andata" val="" scegli={(k) => { if (k === 'rimandata' && seduta) { const r = { cosa: `seduta:${seduta.s.id}`, id: null }; if (passaA) passaA(r); else cambia(r); } else setCome(k as Come); }} opz={opz} />}
        {come === 'altro_giorno' && <><Lista nome="Quando" chiude val={giorno} scegli={(k) => { setErrore(''); setGiorno(k); }} opz={[...(passata ? [{ k: oggi, t: 'Oggi', ico: '📍' }] : []), { k: ieri(), t: 'Ieri', ico: '⏪' }, { k: 'altro', t: 'Un altro giorno', s: 'dal calendario', ico: '📅' }]} />
          {giorno === 'altro' && <label className="gd-campo"><span>Che giorno</span><input type="date" max={oggi} value={altro} onChange={(e) => setAltro(e.target.value)} /></label>}
          {giorno === 'altro' && altro > oggi && <p className="pv-err" role="alert">È nel futuro: se non è ancora stat{a} fatt{a}, torna indietro e scegli «rimandat{a}».</p>}</>}
        {come === 'archivio' && <Lista nome="Quale" eti="Le più vicine" val="" scegli={(k) => void fai(() => azioni.fatto(s.id, k))} opz={archivio.map((e) => { const gia = d.agenda.find((x) => x.evento_id === e.id && x.id !== s.id); return { k: e.id, t: e.tit || 'Senza titolo', s: [cortoEv(e), e.dove, gia ? `chiude già «${gia.tit}»` : ''].filter(Boolean).join(' · '), ico: TIPI_EVENTO[e.tipo]?.icona ?? '•' }; })} />}
        {pronta && (raccontabile || esame) && <Lista nome="Adesso o dopo" val="" scegli={(k) => (k === 'ora' ? racconta() : soloFatta())} opz={raccontabile
          ? [{ k: 'ora', t: 'Sì, adesso', s: 'cosa ha detto e cosa ha deciso: il resto è già scritto', ico: '✍️' }, { k: 'dopo', t: 'No, più tardi', s: `segno solo che è stat${a} fatt${a}; il resto te lo ricorda la scheda`, ico: '⏳' }]
          : [{ k: 'ora', t: 'Sì, lo metto adesso', s: 'la foto, i valori, la conclusione', ico: '📄' }, { k: 'dopo', t: 'Non ancora', s: 'segno che è stato fatto e resta «esito da ricevere»', ico: '⏳' }]} />}
        {pronta && esame && <p className="pv-nota">L’esame resta scritto al giorno in cui è stato fatto, {fattaIl === oggi ? 'oggi' : giornoLungo(fattaIl)}, anche quando arriva l’esito.</p>}
        {come === 'rimandata' && <><Lista nome="Il nuovo giorno" chiude val={nuovo} scegli={(k) => { setErrore(''); setNuovo(k); }} opz={[{ k: 'fissata', t: 'Ho già il giorno nuovo', ico: '📅' }, { k: 'dafissare', t: s.data ? 'È da fissare di nuovo' : 'Non so ancora quando', s: s.data ? 'torna fra le cose da prenotare; il resto non si perde' : 'resta com’è adesso', ico: '⏳' }]} />
          {nuovo === 'fissata' && <div className="gd-due"><label className="gd-campo"><span>Giorno</span><input type="date" min={oggi} value={data} onChange={(e) => { setErrore(''); setData(e.target.value); }} /></label><label className="gd-campo"><span>Ora · se c’è</span><input type="time" value={ora} onChange={(e) => setOra(e.target.value)} /></label></div>}</>}
        {come === 'no' && <><Lista nome="Il motivo" chiude val={motivo} scegli={(k) => { setErrore(''); setMotivo(k); }} opz={/referto/i.test(s.tit) ? [MOTIVI[2]!, MOTIVI[0]!, MOTIVI[1]!, MOTIVI[3]!] : esame || esameDi ? MOTIVI : MOTIVI.filter((m) => m.k !== 'referto_perso')} />
          {motivo && <Testo lungo eti={motivo === 'altro' ? 'Che cosa è successo' : 'Con parole tue · se vuoi'} val={nota} metti={setNota} />}<p className="pv-nota">Resta nella storia, barrat{a}, e si può rimettere da fare.</p></>}
        {come === 'previsto' && !raccontabile && !esame && <p className="pv-nota">Resta fra le cose fatte, con il giorno.</p>}
      </div>
      {(azione || errore) && <div className="mfoot pv-piede">{errore && <p className="pv-err" role="alert">{errore}</p>}
        {azione && <button type="button" className="pv-avanti" disabled={invio} onClick={azione[1]}>{invio ? 'Salvo…' : azione[0]}</button>}</div>}
    </div>
  </NelPercorso.Provider>;
}
