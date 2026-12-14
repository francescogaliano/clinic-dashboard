/*
 * «Una diagnosi» guidata (12/12/2026). Al posto del modulo generico (disciplina, tipo di esito…):
 * quattro domande che un caregiver sa rispondere. Il nome lo scrive come l'ha detto il medico (regola 5:
 * Quadro non deduce né giudica; i suggerimenti sono solo parole comuni per scrivere più in fretta).
 */
import { azioni } from './dati';
import { useMemo, useState } from 'react';
import { z } from 'zod';
import { chiama, messaggio, post } from '../api';
import { TIPI_EVENTO, corto, mappaAree, oggiIso } from './comuni';
import { Scelte, Testo } from './Guidato';
import type { Props } from './Modulo';
import { Info } from './Parti';

export const DIAGNOSI_GUIDATA = /^condizioni(:da:.+)?$/;
const Id = z.object({ id: z.string() }).passthrough();

/* parole comuni, per scrivere più in fretta: si sceglie, poi si corregge come l'ha detto il medico */
const COMUNI = ['Pressione alta', 'Colesterolo alto', 'Diabete tipo 2', 'Prediabete', 'Tiroide che funziona poco', 'Tiroide che funziona troppo',
  'Fibrillazione atriale', 'Scompenso cardiaco', 'Cardiopatia ischemica', 'Insufficienza renale cronica', 'BPCO', 'Asma', 'Artrosi', 'Osteoporosi',
  'Artrite reumatoide', 'Gotta', 'Reflusso gastroesofageo', 'Anemia', 'Vitamina D bassa', 'Emicrania', 'Depressione', 'Ansia', 'Decadimento cognitivo',
  'Parkinson', 'Esiti di ictus', 'Glaucoma', 'Cataratta', 'Prostata ingrossata', 'Apnee notturne', 'Fegato grasso', 'Calcoli renali', 'Ernia del disco'];
const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

export function DiagnosiGuidata({ richiesta, d, personaId, chiudi, salvato, apriDopo }: Props) {
  const aree = mappaAree(d.aree);
  const daEv = richiesta.cosa.startsWith('condizioni:da:') ? d.eventi.find((e) => e.id === richiesta.cosa.split(':')[2]) ?? null : null;
  const [nome, setNome] = useState('');
  const [origine, setOrigine] = useState(daEv?.id ?? '');
  const [quando, setQuando] = useState(daEv ? 'visita' : '');
  const [dal, setDal] = useState('');
  const [area, setArea] = useState(daEv?.aree[0] ?? 'generale');
  const [altreAree, setAltreAree] = useState(false);
  const [stato, setStato] = useState('attivo');
  const [note, setNote] = useState('');
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);

  /* «Chi l'ha detta?»: solo visite (anche al telefono); un esame non dice diagnosi (prova caregiver A12) */
  const visite = useMemo(() => d.eventi.filter((e) => e.tipo === 'visita').sort((a, b) => b.data.localeCompare(a.data)).slice(0, 5), [d]);
  const evOrigine = d.eventi.find((e) => e.id === origine);
  const gia = new Set(d.condizioni.map((p) => norm(p.nome)));
  const sugg = nome.trim().length >= 2 ? COMUNI.filter((x) => norm(x).split(/\s+/).some((w) => w.startsWith(norm(nome))) || norm(x).startsWith(norm(nome))).filter((x) => norm(x) !== norm(nome)).slice(0, 5) : [];
  const doppione = d.condizioni.find((p) => norm(p.nome) === norm(nome));
  const areePrima = [...new Set([...(evOrigine?.aree ?? []), 'generale'])].filter((a) => d.aree.some((x) => x.id === a));
  const areeMostrate = altreAree ? d.aree.map((a) => a.id) : [...new Set([...areePrima, ...(area ? [area] : [])])];

  async function salva() {
    if (!nome.trim()) { setErrore('Scrivi come si chiama, con le parole del medico.'); return; }
    if (!area) { setErrore('Scegli di che parte del corpo è.'); return; }
    setInvio(true); setErrore(undefined);
    try {
      const corpo = { nome: nome.trim(), area, stato, note: note.trim(), origine_id: origine || null, disciplina: evOrigine?.disciplina ?? '',
        dal: quando === 'visita' && evOrigine ? evOrigine.data : quando === 'data' ? dal : '' };
      const id = (await chiama(Id, `/api/persone/${personaId}/condizioni`, post(corpo))).id;
      await salvato();
      apriDopo?.('condizione', id);
    } catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
  }

  return (
    <div className="gd">
      <div className="mhead gd-testa">
        <span className="gd-pal" style={{ ['--c' as string]: 'var(--diagnosi)' }} aria-hidden="true">⚕</span>
        <h2>Una diagnosi <Info titolo="Cos'è una diagnosi">È quello che il medico ha detto o scritto che ha: «pressione alta», «emicrania con aura». Quadro la tiene in ordine con le sue cure e i suoi referti; non la decide e non la deduce.</Info></h2>
        <button type="button" className="icon" onClick={chiudi} aria-label="chiudi">✕</button>
      </div>
      <div className="mbody gd-corpo dg">

        <section className="dg-sez"><h3><i>1</i>Come si chiama?</h3>
          <div className="gd-tit"><input value={nome} autoFocus placeholder="con le parole del medico o del referto" aria-label="Come si chiama" onChange={(e) => setNome(e.target.value)} /></div>
          {sugg.length > 0 && <div className="dg-chip">{sugg.map((x) => <button key={x} type="button" onClick={() => setNome(x)}>{x}{gia.has(norm(x)) ? ' · c’è già' : ''}</button>)}</div>}
          {doppione && <p className="dg-avviso">C’è già «{doppione.nome}» fra le diagnosi: se è la stessa, non serve aggiungerla.
            {apriDopo && <> <button type="button" className="tf-link" onClick={() => { chiudi(); apriDopo('condizione', doppione.id); }}>Apri quella che c’è ›</button></>}
            {daEv && <> <button type="button" className="tf-link" onClick={() => void (async () => { await azioni.collegaReferto(doppione.id, daEv.id); await salvato(); apriDopo?.('condizione', doppione.id); })()}>È la stessa: collegala a questa visita</button></>}</p>}
        </section>

        <section className="dg-sez"><h3><i>2</i>Chi l’ha detta?</h3>
          <Scelte nome="Dove è emersa" val={origine} scegli={(k) => { setOrigine(origine === k ? '' : k); if (quando === 'visita' && origine === k) setQuando(''); }}
            opz={[...(daEv ? [daEv] : []), ...visite.filter((e) => e.id !== daEv?.id)].slice(0, 5).map((e) => ({ k: e.id, t: e.tit || TIPI_EVENTO[e.tipo]?.eti || '', s: `${TIPI_EVENTO[e.tipo]?.eti} · ${corto(e.data)}${e.id === daEv?.id ? ' · da qui' : ''}` }))} />
          <p className="gd-sotto">Si collega a quella visita o a quel referto. Se era già nota da prima, lascia vuoto.</p>
        </section>

        <section className="dg-sez"><h3><i>3</i>Da quando?</h3>
          <Scelte nome="Da quando" val={quando} scegli={(k) => setQuando(quando === k ? '' : k)}
            opz={[...(evOrigine ? [{ k: 'visita', t: `Da quella visita`, s: corto(evOrigine.data) }] : []), { k: 'data', t: 'Da prima: so la data' }, { k: '', t: 'Non lo so' }]} />
          {quando === 'data' && <Testo eti="Da quando" tipo="date" val={dal} metti={setDal} />}
        </section>

        <section className="dg-sez"><h3><i>4</i>Di che parte del corpo?</h3>
          <div className="dg-chip">
            {areeMostrate.map((a) => <button key={a} type="button" className={area === a ? 'on' : undefined} aria-pressed={area === a} onClick={() => setArea(a)}>{aree.icona(a)} {aree.nome(a).split(',')[0]}</button>)}
            {!altreAree && <button type="button" className="dg-altre" onClick={() => setAltreAree(true)}>Altre…</button>}
          </div>
          {evOrigine && <p className="gd-sotto">Proposta dalla visita scelta: cambiala se non torna.</p>}
        </section>

        <section className="dg-sez"><h3><i>5</i>Com’è adesso?</h3>
          <Scelte nome="Stato" val={stato} scegli={setStato}
            opz={[{ k: 'attivo', t: 'In corso', s: 'la si sta seguendo' }, { k: 'cronico', t: 'Da tenere sotto controllo nel tempo', s: 'il medico l’ha detta cronica' }, { k: 'risolto', t: 'Passata', s: 'resta nella storia' }]} />
          <Testo lungo eti="Note (se vuoi)" val={note} metti={setNote} ph="cosa ha detto il medico, in breve" />
        </section>
        {errore && <p className="alrt" role="alert">{errore}</p>}
      </div>
      <div className="mfoot gd-piede">
        <button type="button" className="primary" disabled={invio || !nome.trim()} onClick={() => void salva()}>{invio ? 'Salvo…' : 'Salva la diagnosi'}</button>
        <small>{[nome.trim(), area && aree.nome(area).split(',')[0], evOrigine && `da ${evOrigine.tit}`].filter(Boolean).join(' · ') || oggiIso().slice(0, 0)}</small>
      </div>
    </div>
  );
}
