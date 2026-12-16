/*
 * Moduli di inserimento e modifica (vecchia app: apri/salva, campo, _sez).
 * Un'unica finestra guidata dalla descrizione dei campi di ogni tipo di dato.
 * In modifica si inviano SOLO i campi cambiati (l'API non accetta predefiniti
 * nelle modifiche parziali). La risposta valida è quella del server.
 */
import { PercorsoMedicina } from './PercorsoMedicina';
import { CosaDopo } from './CosaDopo';
import { chiedi as chiediConferma } from './Conferma';
import { SceltaOrigini } from './Origini';
import { Guidato, GUIDATI } from './Guidato';
import { PercorsoVisita, RACCONTO } from './PercorsoVisita';
import { demoDisponibile } from './demo';
import { Aggiungi } from './Aggiungi';
import { portaA } from './cose';
import { ContestoRitorno, Indietro, ritornoAperto, type Passo } from './ritorno';
import { DiagnosiGuidata, DIAGNOSI_GUIDATA } from './Diagnosi';
import { useEffect, useMemo, useRef, useState, type FormEvent, type MutableRefObject, type ReactNode } from 'react';
import { ICONE_MODALITA, Impegno, MODALITA, NOMI_MODALITA, STATI_CONDIZIONE, TIPI_DOCUMENTO, TIPI_ESITO, TIPI_IMPEGNO, normalizzaNome, risolviValore, CATALOGO, type TipoDocumento, type Evento, type Farmaco, suggerisciTipoDoc, PRIORITA, NOMI_PRIORITA } from '@quadro/shared';
import { z } from 'zod';
import { chiama, messaggio, post } from '../api';
import { TIPI_EVENTO, corto, euro, oggiIso, type Aree, cortoEv, ilEv } from './comuni';
import { SceltaMedico } from './Medico';
import { FoglioDose } from './Dose';
import { RigaPasso } from './ScegliPasso';
import { comeSiPrende, doseIl } from './scorte';
import { azioni, type Dati } from './dati';
import { FoglioEmergenza, FoglioVisita } from './Fogli';
import { percorsi } from './Percorsi';

/** `dopo`: i moduli da aprire in fila dopo questo (le decisioni di una visita: diagnosi, cure, esami). */
/** `giorno`: aggiunto dal calendario per quel giorno (la data va già scritta dove ha senso) */
/** `tempo`: tornando alla scelta dalla linea, «È già successo» o «C'è da fare» è quello di prima */
export type Richiesta = { cosa: string; id: string | null; dopo?: Richiesta[]; giorno?: string; tempo?: 'fatto' | 'dafare' | 'scheda' };
type Valori = Record<string, unknown>;
type Campo = {
  /** passato: una data che non può essere nel futuro (un evento è già successo) */
  passato?: boolean;
  k: string; eti: string; tipo?: 'testo' | 'lungo' | 'data' | 'ora' | 'numero' | 'euro' | 'scelta' | 'area' | 'aree' | 'evento' | 'origini' | 'impegno' | 'medico' | 'orari' | 'email' | 'come';
  opzioni?: [string, string][]; obbl?: boolean; nota?: string; largo?: boolean; vuotoNull?: boolean;
};
type Sezione = { tit?: string; campi: Campo[] };

const IdRisposta = z.object({ id: z.string() }).passthrough();
const GIORNI = ['', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];

type Spec = { tit: string; percorso: string; sez: Sezione[]; lista: (d: Dati) => { id: string }[] };

const MODULI: Record<string, Spec> = {
    eventi: { tit: 'evento', percorso: 'eventi', lista: (x) => x.eventi, sez: [
      { campi: [{ k: 'tipo', eti: 'Che cos\'è', tipo: 'scelta', opzioni: Object.entries(TIPI_EVENTO).slice(0, 5).map(([k, v]) => [k, v.eti]), obbl: true },
        { k: 'modalita', eti: 'Come', tipo: 'scelta', opzioni: MODALITA.map((m) => [m, m ? `${NOMI_MODALITA[m]}${ICONE_MODALITA[m] ? ' ' + ICONE_MODALITA[m] : ''}` : '—']),
          nota: 'per email, telefono o messaggio: un consulto senza visita' },
        { k: 'data', eti: 'Quando', tipo: 'data', obbl: true, passato: true, nota: 'il giorno in cui è stato fatto; se è ancora da fare, va in agenda' }, { k: 'ora', eti: 'Ora', tipo: 'ora' }] },
      { campi: [{ k: 'tit', eti: 'Titolo', largo: true, nota: 'es. «Controllo dal cardiologo», «Prelievo di controllo»' }, { k: 'aree', eti: 'Aree', tipo: 'aree', largo: true }] },
      { tit: 'Dove e chi', campi: [{ k: 'dove', eti: 'Dove' }, { k: 'medico_id', eti: 'Medico in rubrica', tipo: 'medico' }, { k: 'chi', eti: 'oppure scrivi chi' }, { k: 'disciplina', eti: 'Disciplina' }] },
      { tit: 'Referto', campi: [{ k: 'testo', eti: 'Testo del referto o racconto', tipo: 'lungo', largo: true }, { k: 'nasce_da', eti: 'Nasce da', tipo: 'origini', largo: true, nota: 'uno o più passi: la visita che l\'ha prescritto, i risultati mandati al medico…' }] },
    ] },
    agenda: { tit: 'impegno', percorso: 'agenda', lista: (x) => x.agenda, sez: [
      { campi: [{ k: 'tit', eti: 'Che cosa', obbl: true, largo: true }, { k: 'tipo', eti: 'Tipo', tipo: 'scelta', opzioni: TIPI_IMPEGNO.map((t) => [t, TIPI_EVENTO[t]?.eti ?? t]) }] },
      { tit: 'Quando', campi: [{ k: 'data', eti: 'Giorno dell\'appuntamento', tipo: 'data', vuotoNull: true }, { k: 'ora', eti: 'Ora', tipo: 'ora' },
        { k: 'entro', eti: 'oppure: da prenotare entro', tipo: 'data', vuotoNull: true, nota: 'se non c\'è ancora l\'appuntamento' }] },
      { tit: 'Dove e chi', campi: [{ k: 'dove', eti: 'Dove', nota: 'il nome del posto' }, { k: 'indirizzo', eti: 'Indirizzo', nota: 'via e città, per la mappa' }, { k: 'telefono', eti: 'Telefono del posto' },
        { k: 'medico_id', eti: 'Medico in rubrica', tipo: 'medico' }, { k: 'chi', eti: 'oppure scrivi chi' }, { k: 'aree', eti: 'Aree', tipo: 'aree', largo: true }] },
      { tit: 'Ricetta e prenotazione', campi: [{ k: 'nre', eti: 'Numero della ricetta (NRE)', nota: 'sull\'impegnativa del medico' }, { k: 'nre_scade', eti: 'La ricetta vale fino al', tipo: 'data', vuotoNull: true },
        { k: 'codice', eti: 'Codice della prenotazione', nota: 'CUP o del centro' }, { k: 'costo_cent', eti: 'Costo (ticket o fattura)', tipo: 'euro', nota: 'in euro' }] },
      { tit: 'Da sapere', campi: [{ k: 'preparazione', eti: 'Preparazione', tipo: 'lungo', nota: 'digiuno, farmaci da sospendere… come scritto dal medico o dal centro' },
        { k: 'porta', eti: 'Da portare', tipo: 'lungo', nota: 'una cosa per riga: diventa una lista da spuntare' }, { k: 'note', eti: 'Perché', tipo: 'lungo' },
        { k: 'domande', eti: 'Domande per il medico', tipo: 'lungo', largo: true }, { k: 'accompagna', eti: 'Chi accompagna', nota: 'es. Marco, passa alle 7:45' },
        { k: 'per_id', eti: 'Serve per', tipo: 'impegno', nota: 'l\'impegno che questo prepara' },
        { k: 'nasce_da', eti: 'Nasce da', tipo: 'origini', largo: true, nota: 'la visita che l\'ha prescritto, o più passi insieme' }] },
    ] },
    farmaci: { tit: 'medicina', percorso: 'farmaci', lista: (x) => x.farmaci, sez: [
      { campi: [{ k: 'nome', eti: 'Nome', obbl: true }, { k: 'principio', eti: 'Principio attivo' }, { k: 'perche', eti: 'A cosa serve', largo: true, nota: 'con le parole del medico' }] },
      { tit: 'Come la prende', campi: [{ k: 'dose', eti: 'Dose', nota: 'es. 5 mg, 1 compressa' }, { k: 'freq', eti: 'Frequenza', nota: 'es. ogni mattina, al bisogno' },
        { k: 'orari', eti: 'Orari fissi', tipo: 'orari', nota: 'es. 08:00, 21:00 — vuoto se al bisogno' }, { k: 'sett', eti: 'Solo il giorno', tipo: 'scelta', opzioni: GIORNI.map((g) => [g, g || 'tutti i giorni']) },
        { k: 'nota', eti: 'Come prenderla', largo: true }] },
      { tit: 'Periodo e scorta', campi: [{ k: 'dal', eti: 'Dal', tipo: 'data' }, { k: 'fine', eti: 'Fine programmata', tipo: 'data' }, { k: 'trattamento', eti: 'Gruppo di cura' },
        { k: 'unita', eti: 'Unità', nota: 'compresse, gocce…' }, { k: 'scorta_quantita', eti: 'Quante ne restano', tipo: 'numero' }, { k: 'scorta_data', eti: 'Contate il', tipo: 'data' },
        { k: 'aree', eti: 'Aree', tipo: 'aree', largo: true }, { k: 'origine_id', eti: 'Prescritta in', tipo: 'evento' }] },
    ] },
    condizioni: { tit: 'diagnosi o problema', percorso: 'condizioni', lista: (x) => x.condizioni, sez: [
      { campi: [{ k: 'nome', eti: 'Come si chiama', obbl: true, largo: true }, { k: 'area', eti: 'Area', tipo: 'area', obbl: true }, { k: 'disciplina', eti: 'Disciplina' },
        { k: 'dal', eti: 'Da quando', tipo: 'data' }, { k: 'stato', eti: 'Stato', tipo: 'scelta', opzioni: STATI_CONDIZIONE.map((s) => [s, { attivo: 'in corso', cronico: 'cronico / stabile', esito: 'esito / sequela', risolto: 'risolto' }[s]]) },
        { k: 'tipo_esito', eti: 'Tipo di esito', tipo: 'scelta', opzioni: [['', '(non applicabile)'], ...TIPI_ESITO.map((t) => [t, t] as [string, string])] },
        { k: 'origine_id', eti: 'Emersa in', tipo: 'evento' }, { k: 'note', eti: 'Note', tipo: 'lungo', largo: true }] },
    ] },
    medici: { tit: 'medico', percorso: 'medici', lista: (x) => x.medici, sez: [
      { campi: [{ k: 'nome', eti: 'Nome', obbl: true }, { k: 'specialita', eti: 'Specialità' }, { k: 'tel', eti: 'Telefono' }, { k: 'cell', eti: 'Cellulare' }, { k: 'email', eti: 'Email', tipo: 'email' }, { k: 'sito', eti: 'Sito' }] },
      { tit: 'Dove riceve', campi: [{ k: 'struttura', eti: 'Struttura' }, { k: 'indirizzo', eti: 'Indirizzo' }, { k: 'struttura_indirizzo', eti: 'Indirizzo della struttura' }, { k: 'struttura_tel', eti: 'Telefono della struttura' },
        { k: 'orari', eti: 'Orari', largo: true }, { k: 'note', eti: 'Note', tipo: 'lungo', largo: true }] },
    ] },
    presidi: { tit: 'apparecchio o ausilio', percorso: 'presidi', lista: (x) => x.presidi, sez: [
      { campi: [{ k: 'nome', eti: 'Cos\'è', obbl: true }, { k: 'tipo', eti: 'Tipo' }, { k: 'lato', eti: 'Lato o dettaglio' }, { k: 'dal', eti: 'In uso dal', tipo: 'data' },
        { k: 'garanzia', eti: 'Garanzia fino al', tipo: 'data' }, { k: 'fornitore', eti: 'Chi lo fornisce' }, { k: 'area', eti: 'Area', tipo: 'area', vuotoNull: true },
        { k: 'note', eti: 'Manutenzione e batterie', tipo: 'lungo', largo: true }] },
    ] },
    analiti: { tit: 'parametro', percorso: 'analiti', lista: (x) => x.analiti, sez: [
      { campi: [{ k: 'nome', eti: 'Nome tecnico', obbl: true }, { k: 'comune', eti: 'Nome comune', nota: 'es. «colesterolo cattivo»' }, { k: 'um', eti: 'Unità' }, { k: 'disciplina', eti: 'Disciplina' },
        { k: 'aree', eti: 'Aree (la prima è la principale)', tipo: 'aree', largo: true }, { k: 'spiega', eti: 'Cosa misura, in parole semplici', tipo: 'lungo', largo: true }] },
    ] },
    pannelli: { tit: 'gruppo di valori', percorso: 'pannelli', lista: (x) => x.pannelli, sez: [{ campi: [{ k: 'nome', eti: 'Nome', obbl: true }, { k: 'umano', eti: 'Descrizione semplice' }] }] },
};

const PICKER: [string, string, string, string][] = [
  ['Da fare', '', '', ''],
  ['da-visita', '📅 Una visita da fare', 'var(--visita)', 'da prenotare o già prenotata'],
  ['da-esame', '🔬 Un esame da fare', 'var(--esame)', 'del sangue, un\'ecografia, una risonanza…'],
  ['sentire', '📞 Sentire il medico', 'var(--visita)', 'una telefonata, un messaggio, una email'],
  ['promemoria', '📌 Un promemoria', 'var(--nota)', 'una ricetta da rinnovare, un certificato, altro'],
  ['Già fatto', '', '', ''],
  ['visita', '🏥 Una visita fatta', 'var(--visita)', 'con cosa ha detto il medico'],
  ['sentito', '✉️ Ho sentito il medico', 'var(--visita)', 'per email, telefono o messaggio'],
  ['esame', '🔬 Un esame fatto', 'var(--esame)', 'analisi del sangue, con i valori del referto'],
  ['imaging', '🩻 Un esame per immagini fatto', 'var(--imaging)', 'ecografia, radiografia, risonanza, TAC'],
  ['nota', '📝 Un sintomo o un episodio', 'var(--nota)', 'da ricordare: quando, cosa, come'],
  ['Medicine', '', '', ''],
  ['farmaci', '💊 Una medicina', 'var(--terapia)', 'dose, orari, da quando, scorta'],
  ['Scheda', '', '', ''],
  ['documento', '📄 Un documento', 'var(--ink-3)', 'referto, impegnativa, esenzione, tessera'],
  ['condizioni', '⚕ Una diagnosi già nota', 'var(--male)', 'quelle nuove si registrano dalla visita'],
  ['valore', '📊 Un valore', 'var(--esame)', 'pressione, peso, una misura sola'],
  ['medici', '👨‍⚕️ Un medico', 'var(--visita)', 'nella rubrica'],
  ['presidi', '🦻 Un apparecchio o ausilio', 'var(--nota)', 'occhiali, apparecchio acustico'],
  ['profilo', '👤 Profilo e sintesi', 'var(--ink-3)', 'allergie, gruppo sanguigno, medico di base'],
  ['aree', '🗂 Aree del corpo', 'var(--ink-3)', 'nomi e colori'],
];

/** `uscita`: un modulo con dati non salvati la riempie, così chiudere da fuori passa da lui e chiede cosa fare. */
export type Props = { richiesta: Richiesta; d: Dati; aree: Aree; personaId: string; chiudi: () => void; cambia: (r: Richiesta) => void; salvato: () => Promise<void>; uscita?: MutableRefObject<(() => void) | null>;
  /** ricarica i dati senza chiudere: per passare a un modulo che segue («Cosa ha prescritto?») */
  ricarica?: () => Promise<void>;
  /** dopo aver creato una cosa nuova, la si apre nel suo pannello (si vede subito dov'è finita) */
  apriDopo?: (tab: string, id: string) => void;
  /** il nome di chi scrive: «con me» si salva con il nome, non con «me» */
  nomeIo?: string;
  /** passa a un altro modulo sapendo tornare a questo (o a `da`) con «indietro» */
  passaA?: (r: Richiesta, da?: Richiesta) => void };

export function Modulo(p0: Props) {
  /* su dev e staging anche le porte di prima aprono i percorsi guidati, con le stesse voci del ＋ */
  const richiesta = useMemo<Richiesta>(() => { const r = p0.richiesta, v = r.id === null && demoDisponibile() ? portaA(r.cosa) : null; return v ? { ...r, ...v } : r; }, [p0.richiesta]);
  const uscita = useRef<(() => void) | null>(null);
  /* in fila: salvato questo, si apre il prossimo (le decisioni di una visita), senza riaprire pannelli */
  const coda = richiesta.dopo ?? [];
  const salvato = coda.length && p0.ricarica
    ? async () => { await p0.ricarica!(); p0.cambia({ ...coda[0]!, dopo: coda.slice(1) }); }
    : p0.salvato;
  /* da dove si è venuti: vale solo finché è aperto il modulo a cui si era passati (dopo un salvataggio non si torna) */
  const pila = useRef<{ da: Richiesta; a: Richiesta }[]>([]);
  const passo = useRef<Passo | null>(null);
  const versoPrima = useRef(false);
  const ultima = pila.current.at(-1);
  const haPrima = ultima?.a === p0.richiesta;
  const passaA = (r: Richiesta, da: Richiesta = richiesta) => { pila.current = [...(haPrima ? pila.current : []), { da, a: r }]; p0.cambia(r); };
  const torna = () => { versoPrima.current = false; pila.current = pila.current.slice(0, -1); const sotto = pila.current.at(-1); if (sotto) sotto.a = ultima!.da; p0.cambia(ultima!.da); };
  /* chi esce andando «indietro» torna alla scelta; chi esce con ✕ chiude */
  const chiudi = () => { if (versoPrima.current && haPrima) torna(); else p0.chiudi(); };
  const p = { ...p0, richiesta, chiudi, passaA, uscita, salvato, ...(coda.length ? { apriDopo: undefined } : {}) };
  const lascia = () => (uscita.current ?? chiudi)();
  const esci = () => { versoPrima.current = false; lascia(); };
  const indietro = () => { if (passo.current?.()) return; versoPrima.current = haPrima; lascia(); };
  useEffect(() => { ritornoAperto.current = indietro; return () => { if (ritornoAperto.current === indietro) ritornoAperto.current = null; }; });
  useEffect(() => {
    const tasto = (e: KeyboardEvent) => { if (e.key === 'Escape') esci(); };
    window.addEventListener('keydown', tasto);
    return () => window.removeEventListener('keydown', tasto);
  });
  let corpo: ReactNode;
  /* 16/12/2026: il percorso nuovo della visita si prova su dev e staging; in produzione resta il modulo di prima finché non è approvato */
  if (richiesta.id === null && demoDisponibile() && RACCONTO.test(richiesta.cosa)) corpo = <PercorsoVisita {...p} />;
  else if (richiesta.id === null && GUIDATI.test(richiesta.cosa)) corpo = <Guidato {...p} />;
  else if (richiesta.id === null && DIAGNOSI_GUIDATA.test(richiesta.cosa)) corpo = <DiagnosiGuidata {...p} />;
  else if (richiesta.id === null && (richiesta.cosa === 'farmaci' || richiesta.cosa.startsWith('farmaci:da:'))) corpo = <>
    {/* 14/12/2026 (mockup Med0–Med7): una medicina nuova è un percorso a passi, l'unità subito */}
    <Testa tit="Una nuova medicina" chiudi={esci} />
    <PercorsoMedicina modo={{ k: 'nuova', origine: richiesta.cosa.startsWith('farmaci:da:') ? richiesta.cosa.slice(11) || null : null, dal: richiesta.giorno }}
      c={{ d: p.d, esegui: async (x) => { await x; } }} personaId={p.personaId} chiudi={p.chiudi} fatto={async () => { await salvato(); }} />
  </>;
  else if (richiesta.cosa === 'scegli' && demoDisponibile()) corpo = <Aggiungi {...p} />;
  else if (richiesta.cosa === 'scegli') corpo = <Scegli {...p} />;
  else if (richiesta.cosa.startsWith('riunisci:')) corpo = <Riunisci {...p} />;
  else if (richiesta.cosa === 'profilo') corpo = <ModuloProfilo {...p} />;
  else if (richiesta.cosa === 'valore') corpo = <ModuloValore {...p} />;
  else if (richiesta.cosa === 'documento' || richiesta.cosa.startsWith('documento:')) corpo = <ModuloDocumento {...p} />;
  else if (richiesta.cosa === 'prescrizioni') corpo = <ModuloPrescrizioni {...p} />;
  else if (richiesta.cosa === 'aree') corpo = <ModuloAree {...p} />;
  else if (richiesta.cosa.startsWith('foglio:') || richiesta.cosa === 'emergenza') corpo = <Foglio {...p} />;
  else corpo = <ModuloGenerico {...p} />;
  return (
    <ContestoRitorno.Provider value={{ passo, indietro, haPrima }}>
    <div className="ov" onClickCapture={(e) => { if (!(e.target as Element).closest('.esci-chiedi, .pv-uscita, [data-indietro]')) versoPrima.current = false; }}
      onClick={(e) => { if (e.target === e.currentTarget) esci(); }} role="dialog" aria-modal="true" data-dove={`modulo:${richiesta.cosa.split(':')[0]}`}>
      <div className="modal" style={{ maxWidth: 680 }}>{corpo}</div>
    </div>
    </ContestoRitorno.Provider>
  );
}

function Testa({ tit, chiudi }: { tit: string; chiudi: () => void }) {
  return <div className="mhead"><Indietro /><h2>{tit}</h2><button type="button" className="icon" onClick={chiudi} aria-label="chiudi" title="chiudi">✕</button></div>;
}

/** Le voci dell'elenco, a gruppi: [titolo, voci] */
const GRUPPI: [string, [string, string, string, string][]][] = (() => {
  const out: [string, [string, string, string, string][]][] = [];
  for (const r of PICKER) { if (!r[1]) out.push([r[0], []]); else out[out.length - 1]![1].push(r); }
  return out;
})();

function Scegli({ richiesta, chiudi, cambia: senzaRitorno, passaA }: Props) {
  const cambia = passaA ?? senzaRitorno;
  /* dal calendario (un giorno preciso) l'elenco è sempre COMPLETO, come dal ＋: cambia solo l'ordine dei
     gruppi, e la data va dove ha senso (le cose fatte in un giorno passato o oggi, quelle da fare da oggi in poi) */
  const giorno = richiesta.giorno;
  const oggi = oggiIso();
  const quando = giorno ? new Date(`${giorno}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  const gruppi: [string, [string, string, string, string][], boolean][] = !giorno ? GRUPPI.map(([t, v]) => [t, v, false])
    : (() => {
      const da = (t: string) => GRUPPI.find((x) => x[0] === t)![1];
      const futuro = giorno > oggi, passato = giorno < oggi;
      return [
        ...(futuro ? [] : [[passato ? `Già fatto ${quando}` : 'Già fatto oggi', da('Già fatto'), true]]),
        ...(passato ? [] : [[futuro ? `Da fare ${quando}` : 'Da fare oggi', da('Da fare'), true]]),
        [`Medicine · dal ${quando}`, da('Medicine'), true],
        ...(futuro ? [['Già fatto (oggi o prima, senza questa data)', da('Già fatto'), false]] : []),
        ...(passato ? [['Da fare (da oggi in poi, senza questa data)', da('Da fare'), false]] : []),
        ['Scheda · senza data', da('Scheda'), false],
      ] as [string, [string, string, string, string][], boolean][];
    })();
  return (
    <>
      <Testa tit={giorno ? `Aggiungi · ${quando}` : 'Cosa vuoi aggiungere?'} chiudi={chiudi} />
      <div className="mbody"><div className="picker">
        {gruppi.map(([t, voci, conData]) => [
          <div key={t} className="picker-hdr">{t}</div>,
          ...voci.map(([k, eti, col, sub]) => <button key={`${t}${k}`} onClick={() => cambia({ cosa: k, id: null, ...(conData && giorno ? { giorno } : {}) })}><b><i style={{ background: col }} />{eti}</b><small>{sub}</small></button>),
        ])}
      </div></div>
      <div className="mfoot" />
    </>
  );
}

/** Le origini di un passo come elenco: prima la principale, poi le altre. */
function origini(v: Valori): string[] {
  const p = typeof v.origine_id === 'string' && v.origine_id ? [v.origine_id] : [];
  const a = Array.isArray(v.anche_da) ? (v.anche_da as string[]) : [];
  return [...new Set([...p, ...a])];
}

/**
 * «＋ Prossimo passo»: da dove nasce (uno o più passi, con la scelta guidata di «Nasce da») e
 * cosa è successo o c'è da fare. Se i passi vengono da percorsi diversi, lì i percorsi si
 * uniscono. cosa = riunisci:<radice del percorso, o vuoto>, id = passo da cui si parte.
 */
function Riunisci({ richiesta, d, chiudi, cambia }: Props) {
  // id: il passo da cui si parte (o più passi, separati da virgole: da «Collega a un altro percorso»)
  const [scelti, setScelti] = useState<string[]>(richiesta.id ? richiesta.id.split(',').filter(Boolean) : []);
  const vai = (che: string) => cambia({ cosa: `nasce:${che}:${scelti.join(',')}`, id: null });
  const n = scelti.length;
  const ev = scelti.map((id) => d.eventi.find((e) => e.id === id)).filter((e): e is Evento => Boolean(e));
  return (
    <>
      <Testa tit="Prossimo passo" chiudi={chiudi} />
      {ev.length === 1 && <p className="mod-di">dopo «{ev[0]!.tit}»</p>}
      <div className="mbody pp">
        <p className="sis-nota">Da dove nasce? Di solito da un passo solo; se nasce da più passi insieme (per esempio i risultati di due esami mandati al medico), aggiungili: lì le linee si uniscono.</p>
        {n > 1 && <Confluenza ev={ev} />}
        <h3 className="pp-h">Nasce da{n ? ` · ${n}` : ''}</h3>
        <SceltaOrigini d={d} scelti={scelti} metti={setScelti} escludi={null} data={null} />
        <h3 className="pp-h">Cosa viene dopo?</h3>
        {n ? <CosaDopo vai={vai} partenza="fatto" /> : <p className="sis-nota" style={{ marginTop: 8 }}>Scegli prima almeno un passo da cui nasce.</p>}
      </div>
      <div className="mfoot" />
    </>
  );
}

/** Il disegno di cosa succede: le linee dei passi scelti che si uniscono nel passo nuovo. */
function Confluenza({ ev }: { ev: Evento[] }) {
  const righe = ev.slice(0, 3), h = 30 + righe.length * 34, cy = h / 2;
  return (
    <svg className="pp-svg" viewBox={`0 0 340 ${h}`} role="img" aria-label="I passi scelti si uniscono nel passo nuovo">
      {righe.map((e, i) => {
        const y = 26 + i * 34, col = TIPI_EVENTO[e.tipo]?.colore ?? 'var(--ink-3)';
        return (
          <g key={e.id}>
            <path d={`M14 ${y} H140 Q180 ${y} 196 ${cy} H240`} stroke={col} strokeWidth={4} fill="none" strokeLinecap="round" />
            <circle cx={96} cy={y} r={7} fill={col} stroke="var(--panel)" strokeWidth={3} />
            <text x={14} y={y - 8} fontSize={10.5} fill="var(--ink-3)">{e.tit.length > 30 ? `${e.tit.slice(0, 29)}…` : e.tit}</text>
          </g>
        );
      })}
      <path d={`M240 ${cy} H290`} stroke="var(--ink-3)" strokeWidth={4} strokeDasharray="2 8" strokeLinecap="round" fill="none" />
      <circle cx={300} cy={cy} r={10} fill="var(--panel)" stroke="#E9B949" strokeWidth={4} />
      <text x={300} y={cy + 26} fontSize={10.5} textAnchor="middle" fill="#D9A33A">il passo nuovo</text>
    </svg>
  );
}

/** Valore di partenza per un modulo nuovo, a seconda di cosa si è scelto. */
function iniziali(cosa: string, d: Dati): { tipo: string; v: Valori } {
  const oggi = oggiIso();
  if (['visita', 'esame', 'imaging', 'nota', 'terapia'].includes(cosa)) return { tipo: 'eventi', v: { tipo: cosa, data: oggi, aree: [] } };
  if (cosa === 'sentito') return { tipo: 'eventi', v: { tipo: 'visita', modalita: 'email', tit: 'Sentito il medico', data: oggi, aree: [] } };
  if (cosa === 'sentire') return { tipo: 'agenda', v: { tipo: 'sentire', tit: 'Sentire il medico', aree: [] } };
  if (cosa === 'promemoria') return { tipo: 'agenda', v: { tipo: 'altro', tit: '', aree: [] } };
  if (cosa === 'da-visita' || cosa === 'da-esame') return { tipo: 'agenda', v: { tipo: cosa === 'da-visita' ? 'visita' : 'esame', tit: '', aree: [] } };
  if (cosa.startsWith('nasce:')) {
    /* da «Riunisci passi»: nasce:<cosa>:<id,id,…> — origini e aree dai passi scelti */
    const [, che = '', lista = ''] = cosa.split(':');
    const ids = lista.split(',').filter(Boolean);
    const aree = [...new Set(ids.flatMap((id) => d.eventi.find((e) => e.id === id)?.aree ?? []))];
    const origini = { origine_id: ids[0] ?? null, anche_da: ids.slice(1), aree };
    if (che === 'sentito' || che.startsWith('sentito-')) return { tipo: 'eventi', v: { tipo: 'visita', modalita: che.slice(8) || 'telefono', tit: 'Sentito il medico', data: oggi, ...origini } };
    if (che === 'esame' || che === 'imaging') return { tipo: 'eventi', v: { tipo: che, data: oggi, ...origini } };
    if (che === 'agenda-promemoria') return { tipo: 'agenda', v: { tipo: 'altro', tit: '', ...origini } };
    if (che === 'agenda-imaging') return { tipo: 'agenda', v: { tipo: 'imaging', tit: '', ...origini } };
    if (che === 'agenda-sentire') return { tipo: 'agenda', v: { tipo: 'sentire', tit: 'Sentire il medico', ...origini } };
    if (che === 'agenda-visita' || che === 'agenda-esame') return { tipo: 'agenda', v: { tipo: che === 'agenda-visita' ? 'visita' : 'esame', tit: '', ...origini } };
    // una medicina nasce da un passo solo (il primo scelto)
    if (che === 'farmaco') return { tipo: 'farmaci', v: { dal: oggi, orari: [], aree, origine_id: ids[0] ?? null } };
    return { tipo: 'eventi', v: { tipo: che === 'nota' ? 'nota' : 'visita', data: oggi, ...origini } };
  }
  if (cosa.startsWith('agenda:per:')) {
    const padre = d.agenda.find((s) => s.id === cosa.slice(11));
    return { tipo: 'agenda', v: { tipo: 'esame', per_id: padre?.id ?? null, aree: padre?.aree ?? [], tit: '' } };
  }
  if (cosa.startsWith('agenda:da:')) {
    const ev = d.eventi.find((e) => e.id === cosa.slice(10));
    return { tipo: 'agenda', v: { tipo: 'visita', origine_id: ev?.id ?? null, aree: ev?.aree ?? [], tit: '' } };
  }
  if (cosa === 'agenda') return { tipo: 'agenda', v: { tipo: 'visita', aree: [] } };
  if (cosa === 'condizioni') return { tipo: cosa, v: { stato: 'attivo', dal: oggi, area: 'generale' } };
  if (cosa.startsWith('condizioni:da:')) {
    /* dalla scheda di una visita: «il medico ha indicato una diagnosi» — origine, area, data e disciplina dalla visita */
    const ev = d.eventi.find((e) => e.id === cosa.slice(14));
    return { tipo: 'condizioni', v: { stato: 'attivo', dal: ev?.data ?? oggi, area: ev?.aree[0] ?? 'generale', disciplina: ev?.disciplina ?? '', origine_id: ev?.id ?? null } };
  }
  if (cosa === 'farmaci') return { tipo: cosa, v: { dal: oggi, orari: [], aree: [] } };
  if (cosa.startsWith('farmaci:da:')) {
    const ev = d.eventi.find((e) => e.id === cosa.slice(11));
    return { tipo: 'farmaci', v: { dal: oggi, orari: [], aree: ev?.aree ?? [], origine_id: ev?.id ?? null } };
  }
  return { tipo: cosa, v: {} };
}

function ModuloGenerico({ richiesta, d, aree, personaId, chiudi, salvato, uscita, cambia, ricarica, apriDopo }: Props) {
  const nuova = richiesta.id === null;
  const { tipo, v: v0 } = useMemo(() => {
    if (!nuova) return { tipo: richiesta.cosa, v: {} };
    const x = iniziali(richiesta.cosa, d);
    /* dal calendario: una medicina che inizia quel giorno */
    return richiesta.giorno && x.tipo === 'farmaci' ? { ...x, v: { ...x.v, dal: richiesta.giorno } } : x;
  }, [nuova, richiesta.cosa, richiesta.giorno, d]);
  const spec = MODULI[tipo]!;
  const esistente = useMemo(() => (nuova ? null : (spec.lista(d).find((x) => x.id === richiesta.id) as Valori | undefined) ?? null), [nuova, spec, d, richiesta.id]);
  const partenza: Valori = esistente ?? v0;
  const [v, setV] = useState<Valori>(partenza);
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [righe, setRighe] = useState<RigaValore[]>(tipo === 'eventi' && nuova && v0.tipo === 'esame' ? [rigaVuota()] : []);
  /* 13/12/2026: una medicina che esiste cambia dose e «come si prende» da un solo pannello (correggi o cambia da un giorno),
     non da campi di testo che riscrivono senza storia */
  const sezioni = tipo === 'farmaci' && !nuova
    ? spec.sez.map((s) => (s.tit === 'Come la prende' ? { ...s, tit: 'Come si prende', campi: [{ k: 'come', eti: 'Adesso', tipo: 'come' as const, largo: true }, { k: 'nota', eti: 'Come prenderla', largo: true }] } : s))
    : spec.sez;
  const campi = sezioni.flatMap((s) => s.campi);
  /* uscire con dati non salvati: prima si chiede cosa fare */
  /* solo i campi del modulo: «Come si prende» salva da sé e ricarica i dati, non è una modifica in sospeso */
  const sporco = campi.some((c) => JSON.stringify(v[c.k]) !== JSON.stringify(partenza[c.k])) || file !== null || righe.some((r) => r.nome.trim() || r.valore.trim());
  const [chiedi, setChiedi] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const esci = () => (sporco ? setChiedi(true) : chiudi());
  useEffect(() => { if (uscita) uscita.current = esci; return () => { if (uscita) uscita.current = null; }; });

  async function salva(ev: FormEvent) {
    ev.preventDefault();
    const manca = campi.find((c) => c.obbl && (v[c.k] === undefined || v[c.k] === null || String(v[c.k]).trim() === ''));
    if (manca) { setErrore(`Manca «${manca.eti.replace(/ \*$/, '')}».`); return; }
    if (tipo === 'eventi' && !String(v.tit ?? '').trim()) { setErrore('Dai un nome, per esempio «Controllo dal cardiologo» o «Esami del sangue».'); return; }
    if (tipo === 'eventi' && String(v.data ?? '') > oggiIso()) { setErrore('La data è nel futuro: una cosa già fatta ha una data passata. Se è da fare, aggiungila come «da fare».'); return; }
    if (tipo === 'eventi' && valoriAmbigui(d, righe).length) { setErrore(testoAmbigui(valoriAmbigui(d, righe))); return; }
    setInvio(true); setErrore(undefined);
    try {
      const corpo: Valori = {};
      for (const c of campi) {
        if (c.tipo === 'origini') {
          const ora = origini(v), prima = origini(partenza);
          if (nuova || JSON.stringify(ora) !== JSON.stringify(prima)) { corpo.origine_id = ora[0] ?? null; corpo.anche_da = ora.slice(1); }
          continue;
        }
        let x = v[c.k];
        if (x === undefined) continue;
        if (c.vuotoNull && x === '') x = null;
        if (c.tipo === 'numero') x = x === '' || x === null ? null : Number(x);
        // il costo si scrive in euro e si salva in centesimi
        if (c.tipo === 'euro' && typeof x === 'string') x = x.trim() === '' ? null : Math.round(Number(x.replace(',', '.')) * 100);
        const prima = c.k in partenza ? partenza[c.k] : c.vuotoNull ? null : '';
        if (nuova || JSON.stringify(x) !== JSON.stringify(prima)) corpo[c.k] = x;
      }
      if (tipo === 'agenda' && corpo.data && v.entro) corpo.entro = null;
      /* una quantità contata senza «contate il» vale da oggi (prova caregiver B17: «contata» e «non contata» insieme) */
      if (tipo === 'farmaci' && corpo.scorta_quantita != null && !v.scorta_data && !corpo.scorta_data) corpo.scorta_data = oggiIso();
      let id = richiesta.id;
      if (nuova) id = (await chiama(IdRisposta, `/api/persone/${personaId}/${spec.percorso}`, post(corpo))).id;
      else if (Object.keys(corpo).length) await chiama(z.unknown(), `/api/${spec.percorso}/${id}`, { method: 'PATCH', body: JSON.stringify(corpo) });
      if (file && (tipo === 'eventi' || tipo === 'agenda')) await carica(`/api/${spec.percorso}/${id}/allegati`, file);
      if (tipo === 'eventi' && righe.some((r) => r.nome.trim() && r.valore.trim())) await salvaValori(d, personaId, id!, String(v.data), (v.aree as string[])[0] ?? 'generale', righe);
      /* un medico sentito a distanza: subito dopo, cosa ha prescritto */
      if (nuova && tipo === 'eventi' && v.tipo === 'visita' && ['email', 'telefono', 'messaggio', 'video'].includes(String(v.modalita)) && ricarica) {
        await ricarica();
        cambia({ cosa: 'prescrizioni', id: id! });
        return;
      }
      await salvato();
      if (nuova && id && (tipo === 'agenda' || tipo === 'eventi')) apriDopo?.(tipo === 'agenda' ? 'agenda' : 'storia', id);
    } catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
  }
  async function elimina() {
    if (!(await chiediConferma(`Eliminare questo ${spec.tit}?`, tipo === 'agenda' ? 'Non si può annullare. Usalo solo per una cosa inserita per errore; se non si farà più, chiudi questo modulo e scegli «Non si farà più» in «Correggi o altro»: resta nello storico.' : 'Non si può annullare. Usalo solo per una cosa inserita per errore.', { si: 'Elimina', rosso: true }))) return;
    try { await chiama(z.unknown(), `/api/${spec.percorso}/${richiesta.id}`, { method: 'DELETE' }); await salvato(); } catch (x) { setErrore(messaggio(x)); }
  }
  const farmaco = tipo === 'farmaci' && !nuova ? d.farmaci.find((f) => f.id === richiesta.id) : null;

  return (
    <form onSubmit={salva} ref={formRef} noValidate>
      <Testa tit={tipo === 'agenda' && TIPI_EVENTO[String(v.tipo)]
        ? `${nuova ? '' : 'Modifica: '}${nuova ? TIPI_EVENTO[String(v.tipo)]!.eti : TIPI_EVENTO[String(v.tipo)]!.eti.toLowerCase()} da fare`
        : tipo === 'eventi' && TIPI_EVENTO[String(v.tipo)] ? (nuova ? (v.modalita && v.modalita !== 'presenza' ? 'Ho sentito il medico' : ({ visita: 'Una visita fatta', esame: 'Un esame fatto', imaging: 'Un esame per immagini fatto', nota: 'Un sintomo o un episodio', terapia: 'Un cambio di terapia' } as Record<string, string>)[String(v.tipo)] ?? 'Una cosa fatta') : `Modifica: ${TIPI_EVENTO[String(v.tipo)]!.eti.toLowerCase()}`)
        : `${nuova ? 'Nuovo' : 'Modifica'}: ${spec.tit}`} chiudi={esci} />
      {!nuova && (partenza.tit || partenza.nome) ? <p className="mod-di">di «{String(partenza.tit || partenza.nome)}»</p> : null}
      <div className="mbody">
        {sezioni.map((s, i) => (
          <Sez key={i} tit={s.tit} riassunto={riassuntoSez(s, v, d, aree, richiesta.id)} aperto={nuova && i === sezioni.findIndex((x) => x.tit)}>
            <div className="f2">{s.campi.map((c) => <CampoInput personaId={personaId} key={c.k} c={c} v={v} setV={setV} d={d} aree={aree} escludi={richiesta.id} ricarica={ricarica} />)}</div>
          </Sez>
        ))}
        {(tipo === 'eventi' || tipo === 'agenda') && (
          <Sez tit="Documento" riassunto={file ? file.name : 'nessun file scelto'}>
            <div className="f"><label>{tipo === 'eventi' ? 'Allega il referto (PDF o foto)' : 'Allega impegnativa o ricetta'}</label>
              <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,.doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
          </Sez>
        )}
        {tipo === 'eventi' && (
          <Sez tit="Valori del referto" riassunto={righe.filter((x) => x.nome.trim()).length ? `${righe.filter((x) => x.nome.trim()).length} valori` : 'nessuno'}>
            <ValoriReferto d={d} righe={righe} setRighe={setRighe} />
          </Sez>
        )}
        {farmaco && <AzioniFarmaco f={farmaco} salvato={salvato} setErrore={setErrore} />}
        {errore && <p className="alrt" role="alert" style={{ marginTop: 10 }}>{errore}</p>}
      </div>
      {chiedi ? (
        <div className="mfoot esci-chiedi" role="alertdialog" aria-label="Non hai salvato">
          <p><b>Non è ancora salvato.</b> Cosa vuoi fare?</p>
          <button type="button" className="primary" disabled={invio} onClick={() => { setChiedi(false); formRef.current?.requestSubmit(); }}>Salva</button>
          <button type="button" className="ghost" onClick={() => setChiedi(false)}>Continua a scrivere</button>
          <button type="button" className="danger" onClick={chiudi}>Esci senza salvare</button>
        </div>
      ) : (
        <div className="mfoot">
          <button className="primary" disabled={invio}>{invio ? 'Salvo…' : 'Salva'}</button>
          <button type="button" className="ghost" onClick={esci}>Annulla</button>
          {!nuova && <button type="button" className="danger" onClick={elimina}>elimina</button>}
        </div>
      )}
    </form>
  );
}

/* una parte del modulo: senza titolo sempre aperta (le cose essenziali); con titolo, una riga che si apre,
   con accanto quello che c'è già scritto dentro */
function Sez({ tit, riassunto, aperto = false, children }: { tit?: string | undefined; riassunto?: string; aperto?: boolean; children: ReactNode }) {
  if (!tit) return <div style={{ marginBottom: 12 }}>{children}</div>;
  return (
    <details className="fsez ap-m" open={aperto || undefined}>
      <summary><span className="ap-t"><b>{tit}</b>{riassunto && <small>{riassunto}</small>}</span><span className="ap-v" aria-hidden="true">›</span></summary>
      <div className="ap-m-c">{children}</div>
    </details>
  );
}

/** Cosa c'è già scritto in una parte del modulo, in breve (per leggerlo senza aprirla). */
function riassuntoSez(s: Sezione, v: Valori, d: Dati, aree: Aree, id: string | null = null): string {
  const pezzi: string[] = [];
  const fc = s.campi.some((c) => c.tipo === 'come') ? d.farmaci.find((x) => x.id === id) : undefined;
  if (fc) pezzi.push([doseIl(fc, oggiIso()).dose, comeSiPrende(fc, d.farmaci)].filter(Boolean).join(' · '));
  for (const c of s.campi) {
    const x = v[c.k];
    if (x === null || x === undefined || x === '' || (Array.isArray(x) && !x.length)) continue;
    const testo = c.tipo === 'data' ? corto(String(x))
      : c.tipo === 'aree' ? (x as string[]).map((a) => aree.nome(a)).join(', ')
      : c.tipo === 'medico' ? d.medici.find((m) => m.id === x)?.nome ?? ''
      : c.tipo === 'impegno' ? d.agenda.find((m) => m.id === x)?.tit ?? ''
      : c.tipo === 'euro' ? (typeof x === 'number' ? euro(x) : `${String(x)} €`)
      : c.tipo === 'scelta' ? (c.opzioni?.find(([k]) => k === x)?.[1] ?? String(x))
      : typeof x === 'string' ? x.split('\n')[0]! : '';
    if (testo) pezzi.push(testo.length > 28 ? `${testo.slice(0, 27)}…` : testo);
  }
  return pezzi.length ? pezzi.join(' · ') : 'vuoto · tocca per compilare';
}

function CampoInput({ c, v, setV, d, aree, escludi, personaId, ricarica }: { c: Campo; v: Valori; setV: (v: Valori) => void; d: Dati; aree: Aree; escludi: string | null; personaId: string; ricarica?: () => Promise<void> }) {
  const val = v[c.k];
  const imposta = (x: unknown) => setV({ ...v, [c.k]: x });
  const s = (x: unknown) => (x === null || x === undefined ? '' : String(x));
  let input: ReactNode;
  switch (c.tipo) {
    case 'lungo': input = <textarea value={s(val)} onChange={(e) => imposta(e.target.value)} />; break;
    case 'data': input = <input type="date" value={s(val)} required={c.obbl} max={c.passato ? oggiIso() : undefined} onChange={(e) => imposta(e.target.value)} />; break;
    case 'ora': input = <input type="time" value={s(val)} onChange={(e) => imposta(e.target.value)} />; break;
    case 'numero': input = <input type="number" step="any" min="0" value={s(val)} onChange={(e) => imposta(e.target.value)} />; break;
    case 'euro': input = <input inputMode="decimal" placeholder="es. 36,15" value={typeof val === 'number' ? (val / 100).toFixed(2).replace('.', ',') : s(val)} onChange={(e) => imposta(e.target.value)} />; break;
    case 'email': input = <input type="email" value={s(val)} onChange={(e) => imposta(e.target.value)} />; break;
    case 'orari': input = <input value={Array.isArray(val) ? val.join(', ') : ''} placeholder="08:00, 21:00"
      onChange={(e) => imposta(e.target.value.split(/[ ,;]+/).map((x) => x.trim()).filter(Boolean))} />; break;
    case 'scelta': input = <select value={s(val)} required={c.obbl} onChange={(e) => imposta(e.target.value)}>{c.opzioni!.map(([k, eti]) => <option key={k} value={k}>{eti}</option>)}</select>; break;
    case 'area': input = <select value={s(val)} required={c.obbl} onChange={(e) => imposta(e.target.value)}>
      {!c.obbl && <option value="">—</option>}{aree.tutte.map((a) => <option key={a.id} value={a.id}>{aree.icona(a.id)} {a.nome}</option>)}</select>; break;
    case 'aree': {
      const scelte = (Array.isArray(val) ? val : []) as string[];
      input = <details className="aree-m"><summary>{scelte.length ? scelte.map((a) => `${aree.icona(a)} ${aree.nome(a)}`).join(' · ') : 'nessuna'} <span className="tf-link">cambia</span></summary>
        <div className="filters" style={{ margin: 0 }}>{aree.tutte.map((a) => (
        <button type="button" key={a.id} className="chip area" aria-pressed={scelte.includes(a.id)} style={{ fontSize: 12 }}
          onClick={() => imposta(scelte.includes(a.id) ? scelte.filter((x) => x !== a.id) : [...scelte, a.id])}>{aree.icona(a.id)} {a.nome}</button>))}</div></details>;
      break;
    }
    case 'come': { const f = d.farmaci.find((x) => x.id === escludi); input = f ? <RigaCome f={f} d={d} ricarica={ricarica} /> : null; break; }
    case 'medico': input = <SceltaMedico val={s(val)} cambia={(id) => imposta(id || null)} medici={d.medici} personaId={personaId} />; break;
    /* 13/12/2026: il passo si sceglie dai percorsi (con le probabili e il perché), non da una tendina di date */
    case 'evento': input = <RigaPasso val={s(val) || null} d={d} aree={aree} titolo={c.k === 'origine_id' && v.nome !== undefined && 'principio' in v ? 'Dove è stata prescritta?' : `${c.eti}: quale passo?`}
      ctx={{ dal: String(v.dal ?? '') || undefined, aree: Array.isArray(v.aree) ? v.aree as string[] : v.area ? [String(v.area)] : [], soloVisite: 'principio' in v, escludi, personaId, ricarica }}
      cambia={imposta} />; break;
    case 'origini': {
      const scelti = origini(v);
      const metti = (ids: string[]) => setV({ ...v, origine_id: ids[0] ?? null, anche_da: ids.slice(1) });
      input = <SceltaOrigini d={d} scelti={scelti} metti={metti} escludi={escludi} data={typeof v.data === 'string' && v.data ? v.data : null} />;
      break;
    }
    /* «Serve per»: l'impegno che questo prepara, scelto dai percorsi (gli eventi solo per orientarsi) */
    case 'impegno': input = <RigaPasso val={s(val) ? `s:${s(val)}` : null} d={d} aree={aree} titolo={`${c.eti}: quale impegno?`}
      ctx={{ soloImpegni: true, escludi: escludi ? `s:${escludi}` : null, nessuna: 'Nessuno' }} cambia={(k) => imposta(k ? k.slice(2) : null)} />; break;
    default: input = c.k === 'disciplina'
      ? <><input list="discipline" value={s(val)} onChange={(e) => imposta(e.target.value)} />
          <datalist id="discipline">{[...new Set([...d.discipline.map((x) => x.nome), ...d.eventi.map((e) => e.disciplina), ...d.condizioni.map((x) => x.disciplina)].filter(Boolean))].sort().map((x) => <option key={x} value={x} />)}</datalist></>
      : <input value={s(val)} required={c.obbl} onChange={(e) => imposta(e.target.value)} />;
  }
  return (
    <div className="f" style={c.largo || c.tipo === 'aree' || c.tipo === 'lungo' ? { gridColumn: '1 / -1' } : undefined}>
      <label>{c.eti}{c.obbl && ' *'}</label>{input}
      {c.nota && <small style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-3)', marginTop: 3 }}>{c.nota}</small>}
    </div>
  );
}

export async function carica(percorso: string, file: File) {
  /* il nome del file nell'intestazione, mai nell'indirizzo (19 · blocco 2.3) */
  const r = await fetch(percorso, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream', 'X-Descrizione': encodeURIComponent(JSON.stringify({ nome: file.name })) }, body: file });
  if (!r.ok) {
    const e = (await r.json().catch(() => null)) as { errore?: string } | null;
    throw new Error(e?.errore ?? 'Caricamento del file non riuscito');
  }
}

/* ------------------------------------------------ valori di un referto */

export type RigaValore = { nome: string; valore: string; um: string; min: string; max: string };
export const rigaVuota = (): RigaValore => ({ nome: '', valore: '', um: '', min: '', max: '' });
const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')));

export function ValoriReferto({ d, righe, setRighe }: { d: Dati; righe: RigaValore[]; setRighe: (r: RigaValore[]) => void }) {
  /* l'intervallo si può scrivere come sul referto, in uno dei due campi: «<200», «> 40», «0-116» (prova del 13/12) */
  const intervallo = (x: string): Partial<RigaValore> | null => {
    const n = '([0-9]+(?:[.,][0-9]+)?)';
    let m = x.match(new RegExp(`^\\s*[<≤]=?\\s*${n}\\s*$`)); if (m) return { min: '', max: m[1]! };
    m = x.match(new RegExp(`^\\s*[>≥]=?\\s*${n}\\s*$`)); if (m) return { min: m[1]!, max: '' };
    m = x.match(new RegExp(`^\\s*${n}\\s*[-–]\\s*${n}\\s*$`)); if (m) return { min: m[1]!, max: m[2]! };
    return null;
  };
  const cambia = (i: number, k: keyof RigaValore, x: string) => setRighe(righe.map((r, j) => (j !== i ? r
    : (k === 'min' || k === 'max') && intervallo(x) ? { ...r, ...intervallo(x) } : { ...r, [k]: x })));
  return (
    <>
      <p style={{ fontSize: 12.5, color: 'var(--ink-3)', margin: '0 0 8px' }}>Scrivi nome, valore, unità e intervallo come stampati sul referto (l’intervallo anche così: {'«<200», «0-116»'}). Quadro riconosce l'esame e te lo dice sotto ogni riga.</p>
      <datalist id="parametri">{d.analiti.flatMap((a) => [a.nome, ...a.alias]).map((n) => <option key={n} value={n} />)}</datalist>
      {righe.map((r, i) => (
        <div key={i} className="riga-valore">
          <input list="parametri" placeholder="Parametro" aria-label="Parametro" value={r.nome} onChange={(e) => cambia(i, 'nome', e.target.value)} />
          <input placeholder="Valore" aria-label="Valore" value={r.valore} onChange={(e) => cambia(i, 'valore', e.target.value)} />
          <input placeholder="Unità" aria-label="Unità" value={r.um} onChange={(e) => cambia(i, 'um', e.target.value)} />
          <input placeholder="rif. min" aria-label="Minimo del laboratorio (anche «<200» o «0-116»)" value={r.min} onChange={(e) => cambia(i, 'min', e.target.value)} />
          <input placeholder="rif. max" aria-label="Massimo del laboratorio" value={r.max} onChange={(e) => cambia(i, 'max', e.target.value)} />
          <Riconosciuto d={d} nome={r.nome} um={r.um} scegli={(x) => cambia(i, 'nome', x)} />
        </div>
      ))}
      <button type="button" className="mini" onClick={() => setRighe([...righe, rigaVuota()])}>+ un valore</button>
    </>
  );
}

/** Cosa fara' Quadro con questa riga, detto prima di salvare (stesso risolutore del salvataggio). */
function Riconosciuto({ d, nome, um, scegli }: { d: Dati; nome: string; um: string; scegli: (nome: string) => void }) {
  const e = useMemo(() => nome.trim() ? risolviValore(d.analiti.map((a) => ({ ...a, alias: [...a.alias] })), { nome: nome.trim(), um: um.trim() }) : null, [d.analiti, nome, um]);
  if (!e) return null;
  const nomeDi = (id: string) => d.analiti.find((a) => a.id === id)?.nome ?? '';
  const [cls, testo]: [string, ReactNode] =
    e.tipo === 'trovato' ? ['ok', <>✓ è <b>{nomeDi(e.analita_id)}</b>, già nei suoi valori</>]
    : e.tipo === 'catalogo' ? ['ok', <>＋ nuovo parametro <b>{e.voce.nome}</b>, dal catalogo</>]
    /* 14/12/2026 (prova caregiver B25): i candidati si toccano, invece di indovinare il nome esatto */
    : e.tipo === 'ambiguo' ? ['att', <>? «{nome.trim()}» quale è? {nomiCandidati(d, e.candidati).map((n) => <button key={n} type="button" className="ric-sc" onClick={() => scegli(n)}>{n}</button>)}{!um.trim() && <> · o scrivi l’unità</>}</>]
    : ['', <>＋ nuovo parametro <b>{nome.trim()}</b> (non è nel catalogo)</>];
  return <small className={`ric ${cls}`} style={{ gridColumn: '1 / -1' }}>{testo}</small>;
}

/** I nomi leggibili dei candidati di una riga ambigua (parametri della persona o voci del catalogo). */
function nomiCandidati(d: Dati, candidati: string[]) {
  return [...new Set(candidati.map((c) => c.startsWith('catalogo:') ? CATALOGO.find((v) => v.id === c.slice(9))?.nome ?? '' : d.analiti.find((a) => a.id === c)?.nome ?? '').filter(Boolean))];
}

/** Le righe che non si possono salvare perché il nome vale per più parametri. Da controllare PRIMA di salvare qualsiasi cosa. */
export function valoriAmbigui(d: Dati, righe: RigaValore[]) {
  const analiti = d.analiti.map((a) => ({ id: a.id, nome: a.nome, alias: [...a.alias], loinc: a.loinc, catalogo: a.catalogo, um: a.um }));
  return righe.filter((r) => r.nome.trim() && r.valore.trim() && risolviValore(analiti, { nome: r.nome.trim(), um: r.um.trim() }).tipo === 'ambiguo').map((r) => r.nome.trim());
}
export const testoAmbigui = (nomi: string[]) => `Prima di salvare scegli cosa è ${nomi.map((n) => `«${n}»`).join(', ')}: tocca uno dei nomi proposti sotto la riga. Non ho salvato niente.`;

/**
 * Mappatura deterministica (CLAUDE.md): nome o sinonimo della persona, poi il
 * catalogo (nome + grandezza dell'unita'), con lo stesso risolutore dell'API.
 * Se il catalogo riconosce il valore, il parametro nasce dalla voce (nome,
 * LOINC, unità) e il nome stampato diventa un sinonimo. Con più candidati
 * non si sceglie: si chiede di precisare.
 */
export async function salvaValori(d: Dati, personaId: string, eventoId: string, data: string, area: string, righe: RigaValore[]) {
  const analiti = d.analiti.map((a) => ({ id: a.id, nome: a.nome, alias: [...a.alias], loinc: a.loinc, catalogo: a.catalogo, um: a.um }));
  const misure = [];
  for (const r of righe.filter((x) => x.nome.trim() && x.valore.trim())) {
    const nome = r.nome.trim(), um = r.um.trim();
    const n = num(r.valore);
    const numerico = !(n === null || Number.isNaN(n));
    const e = risolviValore(analiti, { nome, um });
    if (e.tipo === 'ambiguo') throw new Error(`«${nome}» può essere più di un parametro: scrivi l'unita' o il nome esatto`);
    let id: string;
    if (e.tipo === 'trovato') id = e.analita_id;
    else {
      const voce = e.tipo === 'catalogo' ? e.voce : null;
      /* un omonimo di un'altra grandezza esiste già: il nuovo prende l'unita' nel nome */
      const occupato = (x: string) => analiti.some((a) => [a.nome, ...a.alias].some((y) => normalizzaNome(y) === normalizzaNome(x)));
      const nuovoNome = voce ? (occupato(voce.nome) ? `${voce.nome} (${um})` : voce.nome) : occupato(nome) ? `${nome} (${um || 'altro'})` : nome;
      id = (await chiama(IdRisposta, `/api/persone/${personaId}/analiti`, post({ nome: nuovoNome, comune: '', spiega: '', aree: [area], disciplina: '',
        tipo: numerico ? 'numero' : 'testo', um, loinc: null, catalogo: voce && !occupato(voce.nome) ? voce.id : null }))).id;
      const alias: string[] = [];
      if (normalizzaNome(nuovoNome) !== normalizzaNome(nome) && !occupato(nome)) {
        await chiama(z.unknown(), `/api/analiti/${id}/alias`, post({ alias: nome }));
        alias.push(nome);
      }
      analiti.push({ id, nome: nuovoNome, alias, loinc: voce?.loinc[0] ?? null, catalogo: voce && !occupato(voce.nome) ? voce.id : null, um: um || voce?.um || '' });
    }
    misure.push({ analita_id: id, evento_id: eventoId, data, spec: '', valore: numerico ? n : null, testo: numerico ? '' : r.valore.trim(),
      um, min: num(r.min), max: num(r.max), lab: '', nome_referto: nome });
  }
  if (misure.length) await chiama(z.unknown(), `/api/persone/${personaId}/misure`, post({ misure }));
}

function ModuloValore({ d, aree, personaId, chiudi, salvato }: Props) {
  const [data, setData] = useState(oggiIso());
  const [riga, setRiga] = useState<RigaValore>(rigaVuota());
  const [area, setArea] = useState('generale');
  const [errore, setErrore] = useState<string>();
  async function salva(ev: FormEvent) {
    ev.preventDefault();
    try {
      const evento = await chiama(IdRisposta, `/api/persone/${personaId}/eventi`, post({ data, tipo: 'nota', tit: `Misura: ${riga.nome}`, aree: [area] }));
      await salvaValori(d, personaId, evento.id, data, area, [riga]);
      await salvato();
    } catch (x) { setErrore(messaggio(x)); }
  }
  return (
    <form onSubmit={salva} noValidate>
      <Testa tit="Valore singolo" chiudi={chiudi} />
      <div className="mbody">
        <div className="f2">
          <div className="f"><label>Quando *</label><input type="date" required max={oggiIso()} value={data} onChange={(e) => setData(e.target.value)} /></div>
          <div className="f"><label>Area</label><select value={area} onChange={(e) => setArea(e.target.value)}>{aree.tutte.map((a) => <option key={a.id} value={a.id}>{aree.icona(a.id)} {a.nome}</option>)}</select></div>
        </div>
        <div style={{ marginTop: 12 }}><ValoriReferto d={d} righe={[riga]} setRighe={(r) => setRiga(r[0] ?? rigaVuota())} /></div>
        {errore && <p className="alrt" role="alert" style={{ marginTop: 10 }}>{errore}</p>}
      </div>
      <div className="mfoot"><button className="primary">Salva</button><button type="button" className="ghost" onClick={chiudi}>Annulla</button></div>
    </form>
  );
}

function ModuloProfilo({ d, personaId, chiudi, salvato }: Props) {
  const p = d.profilo;
  const [v, setV] = useState<Valori>({ ...p });
  const [errore, setErrore] = useState<string>();
  const campi: [string, string, boolean?][] = [['nome', 'Nome'], ['cognome', 'Cognome'], ['riassunto', 'Sintesi (scritta da te, compare in Panoramica)', true], ['allergie', 'Allergie'], ['gruppo_sanguigno', 'Gruppo sanguigno'],
    ['luogo_nascita', 'Luogo di nascita'], ['codice_fiscale', 'Codice fiscale'], ['telefono', 'Telefono'], ['indirizzo', 'Residenza'], ['domicilio', 'Domicilio (se diverso dalla residenza)'], ['contatti', 'Altri contatti', true],
    ['mdb_nome', 'Medico di base'], ['mdb_telefono', 'Telefono del medico di base'], ['mdb_cellulare', 'Cellulare del medico di base'], ['mdb_indirizzo', 'Indirizzo dello studio']];
  async function salva(ev: FormEvent) {
    ev.preventDefault();
    const m: Valori = {};
    for (const [k] of campi) if (v[k] !== (p as Valori)[k]) m[k] = v[k];
    if ((v.nato ?? '') !== (p.nato ?? '')) m.nato = v.nato || null;
    const em = (v.emergenza as { nome: string; tel: string }[]).filter((x) => x.nome.trim() || x.tel.trim());
    if (JSON.stringify(em) !== JSON.stringify(p.emergenza)) m.emergenza = em;
    try { if (Object.keys(m).length) await chiama(z.unknown(), `/api/persone/${personaId}/profilo`, { method: 'PATCH', body: JSON.stringify(m) }); await salvato(); } catch (x) { setErrore(messaggio(x)); }
  }
  return (
    <form onSubmit={salva} noValidate>
      <Testa tit="Profilo e sintesi" chiudi={chiudi} />
      <div className="mbody"><div className="f2">
        {campi.map(([k, eti, largo]) => (
          <div key={k} className="f" style={largo ? { gridColumn: '1 / -1' } : undefined}><label>{eti}</label>
            {largo ? <textarea value={String(v[k] ?? '')} onChange={(e) => setV({ ...v, [k]: e.target.value })} /> : <input value={String(v[k] ?? '')} onChange={(e) => setV({ ...v, [k]: e.target.value })} />}</div>
        ))}
        <div className="f"><label>Nato il</label><input type="date" value={String(v.nato ?? '')} onChange={(e) => setV({ ...v, nato: e.target.value })} /></div>
      </div>
      <Sez tit="Contatti di emergenza">
        {(v.emergenza as { nome: string; tel: string }[]).map((x, i) => (
          <div key={i} className="f2" style={{ marginBottom: 6 }}>
            <input placeholder="Nome" aria-label="Nome del contatto" value={x.nome} onChange={(e) => setV({ ...v, emergenza: (v.emergenza as { nome: string; tel: string }[]).map((y, j) => (j === i ? { ...y, nome: e.target.value } : y)) })} />
            <input placeholder="Telefono" aria-label="Telefono del contatto" value={x.tel} onChange={(e) => setV({ ...v, emergenza: (v.emergenza as { nome: string; tel: string }[]).map((y, j) => (j === i ? { ...y, tel: e.target.value } : y)) })} />
          </div>
        ))}
        <button type="button" className="mini" onClick={() => setV({ ...v, emergenza: [...(v.emergenza as unknown[]), { nome: '', tel: '' }] })}>+ un contatto</button>
      </Sez>
      {errore && <p className="alrt" role="alert" style={{ marginTop: 10 }}>{errore}</p>}</div>
      <div className="mfoot"><button className="primary">Salva</button><button type="button" className="ghost" onClick={chiudi}>Annulla</button></div>
    </form>
  );
}

function AzioniFarmaco({ f, salvato, setErrore }: { f: Dati['farmaci'][number]; salvato: () => Promise<void>; setErrore: (e: string) => void }) {
  const [motivo, setMotivo] = useState('');
  const esegui = async (p: Promise<unknown>) => { try { await p; await salvato(); } catch (x) { setErrore(messaggio(x)); } };
  return (
    <Sez tit={f.sospeso ? 'Sospesa' : 'Ha smesso di prenderla'}>
      {f.sospeso ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13 }}>Sospesa {ilEv(f.sospeso)}{f.sospeso.motivo && ` — ${f.sospeso.motivo}`}</span>
          <button type="button" className="mini" onClick={() => void esegui(chiama(z.unknown(), `/api/farmaci/${f.id}/riprendi`, post()))}>riprendi</button>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input placeholder="Perché (facoltativo)" value={motivo} onChange={(e) => setMotivo(e.target.value)} style={{ flex: 1, minWidth: 160 }} />
          <button type="button" className="mini" onClick={() => void esegui(chiama(z.unknown(), `/api/farmaci/${f.id}/sospendi`, post({ data: oggiIso(), motivo })))}>sospendi da oggi</button>
        </div>
      )}
    </Sez>
  );
}

/* ------------------------------------------------------------- documento */

type CampiDoc = { tipo_doc: TipoDocumento; etichetta: string; data_doc: string; emesso_da: string; medico_id: string; valido_fino: string; note: string; collegato: string };

const ESEMPI_TITOLO: Partial<Record<TipoDocumento, string>> = {
  referto: 'es. Referto ecografia addome', lettera_dimissione: 'es. Dimissione cardiologia, ottobre', impegnativa: 'es. Impegnativa visita oculistica',
  ricetta: 'es. Ricetta atorvastatina', certificato: 'es. Certificato idoneità sportiva', esenzione: 'es. Esenzione 031',
  piano_terapeutico: 'es. Piano terapeutico insulina', invalidita: 'es. Verbale invalidità civile', documento_identita: 'es. Tessera sanitaria',
  fattura: 'es. Fattura visita privata', consenso: 'es. Consenso intervento cataratta',
};

/* «Cosa ha prescritto?»: dopo una visita, più impegni in un colpo, tutti nati da lei, ognuno con i suoi passaggi. */
/**
 * «Cosa ha detto il medico?» dopo una visita o un «ho sentito il medico». Si possono scegliere
 * più cose insieme: un esame, una visita, la ricetta fatta da un altro medico (il medico di base),
 * una medicina, un controllo fra un po', o solo un parere. Ogni esame o visita diventa un impegno
 * che nasce da qui, con i suoi passaggi; la ricetta di un altro medico si scrive sul passaggio.
 */
type Scelta = 'esame' | 'ricetta' | 'visita' | 'medicina' | 'controllo' | 'parere';
const SCELTE: [Scelta, string, string][] = [
  ['esame', '📡', 'Prescrive un esame'], ['ricetta', '📝', 'La ricetta la fa un altro medico'], ['visita', '🩺', 'Prescrive una visita'],
  ['medicina', '💊', 'Cambia o aggiunge una medicina'], ['controllo', '📅', 'Rivederci fra un po\''], ['parere', '💬', 'Solo un parere, niente da fare'],
];
function ModuloPrescrizioni({ richiesta, d, personaId, chiudi, salvato, cambia, uscita }: Props) {
  const visita = d.eventi.find((e) => e.id === richiesta.id);
  const medicoVisita = visita?.medico_id ? d.medici.find((m) => m.id === visita.medico_id) : null;
  const chiE = medicoVisita?.nome || visita?.chi || '';
  type Voce = { tit: string; tipo: 'esame' | 'imaging' | 'visita'; entro: string };
  const [scelte, setScelte] = useState<Set<Scelta>>(new Set());
  const [testo, setTesto] = useState(visita?.testo ?? '');
  /* chiudere con qualcosa di scritto o scelto: prima si chiede (come in tutti gli altri fogli) */
  const [chiedi, setChiedi] = useState(false);
  const formP = useRef<HTMLFormElement>(null);
  const sporcoP = testo !== (visita?.testo ?? '') || scelte.size > 0;
  const esciP = () => (sporcoP ? setChiedi(true) : chiudi());
  useEffect(() => { if (uscita) uscita.current = esciP; return () => { if (uscita) uscita.current = null; }; });
  const [esami, setEsami] = useState<Voce[]>([{ tit: '', tipo: 'esame', entro: '' }]);
  const [visite, setVisite] = useState<Voce[]>([{ tit: '', tipo: 'visita', entro: '' }]);
  const [ricettaDa, setRicettaDa] = useState(() => d.medici.find((m) => /medic\w* di base|mmg|famiglia/i.test(`${m.specialita} ${m.nome}`))?.id ?? '');
  const [controllo, setControllo] = useState({ tit: `Controllo${chiE ? ` da ${chiE}` : visita ? ` dopo «${visita.tit}»` : ''}`, entro: '' });
  const [canale, setCanale] = useState<'' | 'pubblico' | 'privato'>('');
  const [priorita, setPriorita] = useState('');
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);
  const ha = (x: Scelta) => scelte.has(x);
  const tocca = (x: Scelta) => {
    const n = new Set(scelte);
    if (n.has(x)) n.delete(x);
    else if (x === 'parere') { n.clear(); n.add(x); }
    else { n.delete('parere'); n.add(x); }
    setScelte(n);
  };
  const metti = (lista: Voce[], set: (v: Voce[]) => void, i: number, k: keyof Voce, x: string) => set(lista.map((v, j) => (j === i ? { ...v, [k]: x } : v)));
  const daCreare = [
    ...(ha('esame') ? esami.filter((v) => v.tit.trim()) : []),
    ...(ha('visita') ? visite.filter((v) => v.tit.trim()) : []),
    ...(ha('controllo') && controllo.tit.trim() ? [{ tit: controllo.tit, tipo: 'visita' as const, entro: controllo.entro }] : []),
  ];
  const ricettaMedico = ha('ricetta') ? d.medici.find((m) => m.id === ricettaDa) : undefined;

  async function salva(ev: FormEvent) {
    ev.preventDefault();
    if (!scelte.size && !testo.trim()) { setErrore('Scrivi in breve cosa ha detto, o scegli almeno una cosa (anche «solo un parere»).'); return; }
    if ((ha('esame') || ha('visita')) && !daCreare.length) { setErrore('Scrivi cosa ha prescritto'); return; }
    if (ha('ricetta') && !ricettaMedico) { setErrore('Scegli chi fa la ricetta'); return; }
    const passata = daCreare.find((v) => v.entro && v.entro < oggiIso());
    if (passata) { setErrore(`«${passata.tit.trim() || 'Senza nome'}»: la data «entro» (${corto(passata.entro)}) è già passata. Metti la data entro cui va fatto, o lasciala vuota.`); return; }
    setInvio(true); setErrore(undefined);
    try {
      for (const v of daCreare) {
        const creato = Impegno.parse(await azioni.nuovo(personaId, 'agenda', { tit: v.tit.trim(), tipo: v.tipo, entro: v.entro || null, origine_id: visita?.id ?? null,
          aree: visita?.aree ?? [], priorita, ...(ricettaMedico ? { canale: 'pubblico' } : canale ? { canale } : {}) }));
        // la ricetta la fa un altro medico: si scrive sul passaggio dell'impegnativa (o se ne aggiunge uno in cima)
        if (ricettaMedico && v.tit !== controllo.tit) {
          const imp = creato.passaggi.find((x) => x.chiave === 'impegnativa');
          if (imp) await azioni.passaggio(imp.id, { medico_id: ricettaMedico.id });
          else await azioni.nuovoPassaggio(creato.id, { chiave: 'impegnativa', medico_id: ricettaMedico.id, prima: creato.passaggi[0]?.id ?? null });
        }
      }
      // il testo della visita: quello scritto, o almeno «solo un parere» (così la visita non chiede più «cosa ha detto?»)
      const nuovoTesto = testo.trim() || (ha('parere') ? 'Solo un parere: niente da fare.' : '');
      if (visita && nuovoTesto && nuovoTesto !== visita.testo.trim()) await azioni.modifica('eventi', visita.id, { testo: nuovoTesto });
      if (ha('medicina')) cambia({ cosa: `farmaci:da:${visita?.id ?? ''}`, id: null });
      else await salvato();
    } catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); }
  }
  /* una funzione, non un componente: ricreato a ogni battuta, l'input perderebbe il cursore */
  const righe = (lista: Voce[], set: (v: Voce[]) => void, tipi: boolean) => (
    <div className="ch-righe">
      {lista.map((v, i) => (
        <div key={i} className="ch-riga">
          <input value={v.tit} onChange={(e) => metti(lista, set, i, 'tit', e.target.value)} aria-label="Cosa" placeholder={tipi ? 'es. Risonanza alla spalla, Esami del sangue' : 'es. Visita fisiatrica'} />
          <div className="ch-riga-sotto">
            {tipi && <select value={v.tipo} aria-label="Tipo" onChange={(e) => metti(lista, set, i, 'tipo', e.target.value)}><option value="esame">esame</option><option value="imaging">immagini (eco, RX, TAC, RM)</option></select>}
            <label>entro <input type="date" min={oggiIso()} value={v.entro} onChange={(e) => metti(lista, set, i, 'entro', e.target.value)} /></label>
          </div>
        </div>
      ))}
      <button type="button" className="tf-link" onClick={() => set([...lista, { tit: '', tipo: tipi ? 'esame' : 'visita', entro: '' }])}>＋ un altro</button>
    </div>
  );
  return (
    <form onSubmit={salva} noValidate ref={formP}>
      <Testa tit="Cosa ha detto il medico?" chiudi={esciP} />
      <div className="mbody ch">
        {visita && <p className="tf-lab ch-di">{[chiE || visita.tit, medicoVisita?.specialita, NOMI_MODALITA[visita.modalita], cortoEv(visita)].filter(Boolean).join(' · ')}</p>}
        <label className="ch-testo"><span className="ch-h">In breve, cosa ha detto</span>
          <textarea rows={3} value={testo} onChange={(e) => setTesto(e.target.value)} placeholder="es. Pressione buona. Continuare la terapia. Rifare gli esami fra 3 mesi." /></label>
        <h3 className="ch-h">Cosa ha chiesto di fare · puoi sceglierne più di una</h3>
        <div className="ch-scelte" role="group" aria-label="Cosa ha detto">
          {SCELTE.map(([k, ico, eti]) => (
            <button key={k} type="button" className="ch-scelta" aria-pressed={ha(k)} onClick={() => tocca(k)}>
              <span aria-hidden="true">{ico}</span> <b>{eti}</b>
              {k === 'esame' && ha(k) && esami[0]?.tit && <small>{esami.filter((x) => x.tit).map((x) => x.tit).join(', ')}</small>}
              {k === 'ricetta' && ha(k) && ricettaMedico && <small>{ricettaMedico.nome}</small>}
            </button>
          ))}
        </div>
        {ha('esame') && <section className="ch-sez"><h3 className="ch-h">Quali esami</h3>{righe(esami, setEsami, true)}</section>}
        {ha('visita') && <section className="ch-sez"><h3 className="ch-h">Quali visite</h3>{righe(visite, setVisite, false)}</section>}
        {ha('controllo') && <section className="ch-sez"><h3 className="ch-h">Il controllo</h3>
          <div className="ch-riga"><input value={controllo.tit} aria-label="Controllo" onChange={(e) => setControllo({ ...controllo, tit: e.target.value })} />
            <div className="ch-riga-sotto"><label>verso <input type="date" min={oggiIso()} value={controllo.entro} onChange={(e) => setControllo({ ...controllo, entro: e.target.value })} /></label></div></div>
        </section>}
        {ha('ricetta') && <section className="ch-sez"><h3 className="ch-h">Chi fa la ricetta <small>dalla rubrica</small></h3>
          <SceltaMedico val={ricettaDa} cambia={setRicettaDa} medici={d.medici} personaId={personaId} vuoto="— scegli —" etichetta="Medico che fa la ricetta" />
        </section>}
        {(ha('esame') || ha('visita') || ha('controllo')) && !ha('ricetta') && <details className="ch-sez"><summary>Dove si fanno, priorità</summary>
          <div className="f2" style={{ marginTop: 8 }}>
            <div className="f"><label>Dove si fanno</label><select value={canale} onChange={(e) => setCanale(e.target.value as '' | 'pubblico' | 'privato')}>
              <option value="">come le altre volte</option><option value="pubblico">servizio pubblico</option><option value="privato">privato</option></select></div>
            <div className="f"><label>Priorità sull'impegnativa</label><select value={priorita} onChange={(e) => setPriorita(e.target.value)}>
              <option value="">non indicata</option>{PRIORITA.map((p) => <option key={p} value={p}>{NOMI_PRIORITA[p]}</option>)}</select></div>
          </div>
        </details>}
        {(daCreare.length > 0 || ha('medicina')) && <section className="ch-sez"><h3 className="ch-h">Si crea</h3>
          {daCreare.map((v, i) => (
            <div key={i} className="ch-crea" style={{ ['--c' as string]: TIPI_EVENTO[v.tipo]?.colore }}>
              <span aria-hidden="true">{TIPI_EVENTO[v.tipo]?.icona}</span>
              <span><b>{v.tit}</b><small>{v.entro ? `entro ${corto(v.entro)}` : 'da prenotare'}{visita ? ` · nasce da «${visita.tit}»` : ''}</small>
                {ricettaMedico && v.tit !== controllo.tit && <small>primo passo: ricetta da {ricettaMedico.nome}</small>}</span>
            </div>
          ))}
          {ha('medicina') && <div className="ch-crea" style={{ ['--c' as string]: 'var(--terapia)' }}><span aria-hidden="true">💊</span><span><b>una medicina</b><small>dopo il salvataggio si apre la sua scheda</small></span></div>}
        </section>}
        {errore && <p className="alrt" role="alert" style={{ marginTop: 10 }}>{errore}</p>}
      </div>
      {chiedi ? (
        <div className="mfoot esci-chiedi" role="alertdialog" aria-label="Non hai salvato">
          <p><b>Non è ancora salvato.</b> Cosa vuoi fare?</p>
          <button type="button" className="primary" disabled={invio} onClick={() => { setChiedi(false); formP.current?.requestSubmit(); }}>Salva</button>
          <button type="button" className="ghost" onClick={() => setChiedi(false)}>Continua a scrivere</button>
          <button type="button" className="danger" onClick={chiudi}>Esci senza salvare</button>
        </div>
      ) : (
        <div className="mfoot">
          <button className="primary" disabled={invio}>{invio ? 'Salvo…' : 'Salva'}</button>
          <button type="button" className="ghost" onClick={esciP}>Annulla</button>
        </div>
      )}
    </form>
  );
}

function ModuloDocumento({ richiesta, d, aree, personaId, chiudi, salvato }: Props) {
  const esistente = richiesta.id ? d.documenti.find((x) => x.id === richiesta.id) ?? null : null;
  // «documento:<tipo>:<e|s>:<id>»: aperto da un passaggio (carica l'impegnativa, il referto…), già collegato
  const [, tipoPresetGrezzo, colPreset] = /^documento:([a-z_]*):(.+)$/.exec(richiesta.cosa) ?? [];
  const tipoPreset = tipoPresetGrezzo || undefined; // «documento::s:<id>»: collegato, il tipo lo sceglie chi carica
  const prima: CampiDoc = {
    tipo_doc: esistente?.tipo_doc ?? (tipoPreset as TipoDocumento | undefined) ?? 'referto', etichetta: esistente?.etichetta ?? '', data_doc: esistente?.data_doc ?? '',
    emesso_da: esistente?.emesso_da ?? '', medico_id: esistente?.medico_id ?? '', valido_fino: esistente?.valido_fino ?? '', note: esistente?.note ?? '',
    collegato: esistente?.evento_id ? `e:${esistente.evento_id}` : esistente?.scadenza_id ? `s:${esistente.scadenza_id}` : colPreset ?? '',
  };
  const [v, setV] = useState<CampiDoc>(prima);
  const [file, setFile] = useState<File | null>(null);
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);
  const strutture = [...new Set([...d.eventi.map((e) => e.dove), ...d.medici.map((m) => m.struttura), ...d.documenti.map((x) => x.emesso_da)].filter(Boolean))].sort();
  const cambia = (k: keyof CampiDoc, x: string) => setV((w) => ({ ...w, [k]: x }));
  /* categoria suggerita (dal nome del file o da dove lo si attacca): preselezionata e spiegata, mai imposta.
     Appena l'utente sceglie da se', il suggerimento si ferma. */
  const [tipoToccato, setTipoToccato] = useState(Boolean(esistente) || Boolean(tipoPreset));
  const [perche, setPerche] = useState('');
  const contesto = (col: string) => col.startsWith('s:') ? 'agenda' : col.startsWith('e:') ? d.eventi.find((e) => e.id === col.slice(2))?.tipo ?? null : null;
  const proponi = (nome: string, col: string) => {
    const s = suggerisciTipoDoc(nome, contesto(col));
    if (s) { setV((w) => ({ ...w, tipo_doc: s.tipo })); setPerche(s.perche); } else setPerche('');
  };

  // un'impegnativa sola per più esami prescritti nella stessa visita: vale anche per i «fratelli»
  const impPadre = v.collegato.startsWith('s:') ? d.agenda.find((x) => x.id === v.collegato.slice(2)) : null;
  const fratelli = !esistente && v.tipo_doc === 'impegnativa' && impPadre?.origine_id
    ? d.agenda.filter((x) => x.id !== impPadre.id && x.origine_id === impPadre.origine_id && !x.fatto && x.passaggi.some((p) => p.chiave === 'impegnativa' && p.stato === 'da_fare'))
    : [];
  const [anche, setAnche] = useState<Set<string>>(new Set());

  async function salva(ev: FormEvent) {
    ev.preventDefault();
    if (!v.etichetta.trim()) { setErrore('Dai un titolo al documento: è quello che leggerai nell\'archivio'); return; }
    setInvio(true); setErrore(undefined);
    try {
      const descr = { tipo_doc: v.tipo_doc, etichetta: v.etichetta.trim(), data_doc: v.data_doc || null, emesso_da: v.emesso_da.trim(),
        medico_id: v.medico_id || null, valido_fino: v.valido_fino || null, note: v.note.trim() };
      if (!esistente) {
        if (!file) throw new Error('Scegli il file da caricare');
        const q = { nome: file.name, ...Object.fromEntries(Object.entries(descr).map(([k, x]) => [k, x ?? ''])) };
        const dove = v.collegato.startsWith('e:') ? `/api/eventi/${v.collegato.slice(2)}/allegati` : v.collegato.startsWith('s:') ? `/api/agenda/${v.collegato.slice(2)}/allegati` : `/api/persone/${personaId}/documenti`;
        const r = await fetch(dove, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream', 'X-Descrizione': encodeURIComponent(JSON.stringify(q)) }, body: file });
        if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { errore?: string } | null)?.errore ?? 'Caricamento non riuscito');
        const caricato = (await r.json()) as { id: string };
        for (const f of fratelli.filter((x) => anche.has(x.id))) {
          const p = f.passaggi.find((x) => x.chiave === 'impegnativa')!;
          await chiama(z.unknown(), `/api/passaggi/${p.id}`, { method: 'PATCH', body: JSON.stringify({ stato: 'fatto', allegato_id: caricato.id }) });
        }
        /* 14/12/2026 (prova caregiver B27): il referto caricato chiude il promemoria «Ritirare il referto» nato dall'esame */
        if (v.collegato.startsWith('e:') && v.tipo_doc === 'referto')
          for (const a of d.agenda.filter((x) => x.origine_id === v.collegato.slice(2) && !x.fatto && x.tit.startsWith('Ritirare il referto')))
            await azioni.fatto(a.id, v.collegato.slice(2));
      } else {
        const m: Record<string, unknown> = {};
        const vecchio = { ...prima };
        (Object.keys(descr) as (keyof typeof descr)[]).forEach((k) => { if ((descr[k] ?? '') !== (vecchio[k as keyof CampiDoc] ?? '')) m[k] = descr[k]; });
        if (v.collegato !== prima.collegato) {
          m.evento_id = v.collegato.startsWith('e:') ? v.collegato.slice(2) : null;
          m.scadenza_id = v.collegato.startsWith('s:') ? v.collegato.slice(2) : null;
        }
        if (Object.keys(m).length) await chiama(z.unknown(), `/api/allegati/${esistente.id}`, { method: 'PATCH', body: JSON.stringify(m) });
      }
      await salvato();
    } catch (x) { setErrore(x instanceof Error && !('stato' in x) ? x.message : messaggio(x)); } finally { setInvio(false); }
  }
  async function elimina() {
    if (!esistente || !(await chiediConferma('Eliminare questo documento?', 'Il file viene cancellato e non si può recuperare.', { si: 'Elimina', rosso: true }))) return;
    try { await chiama(z.unknown(), `/api/allegati/${esistente.id}`, { method: 'DELETE' }); await salvato(); } catch (x) { setErrore(messaggio(x)); }
  }

  return (
    <form onSubmit={salva} noValidate>
      <Testa tit={esistente ? 'Modifica documento' : 'Carica un documento'} chiudi={chiudi} />
      {(() => { const col = v.collegato; const di = col.startsWith('e:') ? d.eventi.find((e) => e.id === col.slice(2))?.tit : col.startsWith('s:') ? d.agenda.find((s) => s.id === col.slice(2))?.tit : '';
        return di ? <p className="mod-di">per «{di}»</p> : null; })()}
      <div className="mbody">
        {!esistente && (
          <div className="f" style={{ marginBottom: 12 }}><label>File (PDF, foto o Word) *</label>
            <input type="file" required accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,.doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !tipoToccato) proponi(f.name, v.collegato); }} />
            <small style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-3)', marginTop: 3 }}>Massimo 25 MB. Il nome originale resta salvato; scaricandolo avrà un nome leggibile: data, titolo e chi l'ha emesso.</small>
          </div>
        )}
        {esistente && <p style={{ fontSize: 12.5, color: 'var(--ink-3)', margin: '0 0 10px' }}>File: {esistente.nome_file} — caricato il {corto(esistente.caricato)}</p>}
        <div className="f2">
          <div className="f"><label>Tipo di documento *</label>
            <select value={v.tipo_doc} onChange={(e) => { setTipoToccato(true); setPerche(''); cambia('tipo_doc', e.target.value); }}>
              {(Object.keys(TIPI_DOCUMENTO) as TipoDocumento[]).map((t) => <option key={t} value={t}>{TIPI_DOCUMENTO[t]}</option>)}</select>
            {perche && !tipoToccato && <small style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-3)', marginTop: 3 }}>suggerito: {perche} · cambialo se non va</small>}</div>
          <div className="f"><label>Data del documento</label><input type="date" value={v.data_doc} onChange={(e) => cambia('data_doc', e.target.value)} />
            <small style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-3)', marginTop: 3 }}>quella scritta sul documento, non di oggi</small></div>
          <div className="f" style={{ gridColumn: '1 / -1' }}><label>Titolo *</label><input required value={v.etichetta} maxLength={200} onChange={(e) => cambia('etichetta', e.target.value)}
            placeholder={ESEMPI_TITOLO[v.tipo_doc] ?? 'es. Referto ecografia addome'} />
            <small style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-3)', marginTop: 3 }}>cosa è, in parole tue: il nome del file resta salvato a parte</small></div>
          <div className="f"><label>Emesso da</label><input list="strutture" value={v.emesso_da} onChange={(e) => cambia('emesso_da', e.target.value)} placeholder="struttura o professionista" />
            <datalist id="strutture">{strutture.map((x) => <option key={x} value={x} />)}</datalist></div>
          <div className="f"><label>Medico in rubrica</label>
            <SceltaMedico val={v.medico_id} cambia={(id) => cambia('medico_id', id)} medici={d.medici} personaId={personaId} /></div>
          <div className="f"><label>Valido fino al</label><input type="date" value={v.valido_fino} onChange={(e) => cambia('valido_fino', e.target.value)} />
            <small style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-3)', marginTop: 3 }}>certificati, esenzioni, piani terapeutici</small></div>
          <div className="f" style={{ gridColumn: '1 / -1' }}><label>Appartiene a</label>
            {/* 13/12/2026: dai percorsi, con le probabili (stesso giorno del documento), non da una tendina con tutta la storia */}
            <RigaPasso val={v.collegato ? (v.collegato.startsWith('e:') ? v.collegato.slice(2) : v.collegato) : null} d={d} aree={aree} titolo="A cosa appartiene?"
              ctx={{ dal: v.data_doc || undefined, conImpegni: true, nessuna: 'Nessuna visita (documento a sé)', aree: [] }}
              cambia={(k) => { const val = k ? (k.startsWith('s:') ? k : `e:${k}`) : ''; cambia('collegato', val); if (!tipoToccato && !esistente) proponi(file?.name ?? '', val); }} /></div>
          {fratelli.length > 0 && <div className="f" style={{ gridColumn: '1 / -1' }}><label>Questa impegnativa vale anche per</label>
            {fratelli.map((f) => <label key={f.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, color: 'var(--ink)' }}>
              <input type="checkbox" style={{ width: 'auto' }} checked={anche.has(f.id)} onChange={(e) => { const n = new Set(anche); if (e.target.checked) n.add(f.id); else n.delete(f.id); setAnche(n); }} /> {f.tit}</label>)}
            <small style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-3)', marginTop: 3 }}>prescritti nella stessa visita: il passaggio «impegnativa» si spunta anche per loro</small></div>}
          <div className="f" style={{ gridColumn: '1 / -1' }}><label>Note</label><textarea value={v.note} onChange={(e) => cambia('note', e.target.value)} /></div>
        </div>
        {errore && <p className="alrt" role="alert" style={{ marginTop: 10 }}>{errore}</p>}
      </div>
      <div className="mfoot">
        <button className="primary" disabled={invio}>{invio ? 'Salvo…' : esistente ? 'Salva' : 'Carica'}</button>
        <button type="button" className="ghost" onClick={chiudi}>Annulla</button>
        {esistente && <button type="button" className="danger" onClick={elimina}>elimina</button>}
      </div>
    </form>
  );
}

function Foglio({ richiesta, d, chiudi, cambia }: Props) {
  const s = richiesta.cosa.startsWith('foglio:') ? d.agenda.find((x) => x.id === richiesta.cosa.slice(7)) : null;
  return (
    <>
      <Testa tit={s ? 'Foglio da portare in visita' : "Foglio d'emergenza"} chiudi={chiudi} />
      <div className="mbody">{s ? <FoglioVisita s={s} d={d} /> : <FoglioEmergenza d={d} />}</div>
      <div className="mfoot">
        <button className="primary" onClick={() => window.print()}>Stampa</button>
        {s ? <button className="ghost" onClick={() => cambia({ cosa: 'agenda', id: s.id })}>aggiungi domande</button>
          : <button className="ghost" onClick={() => cambia({ cosa: 'profilo', id: null })}>modifica profilo</button>}
      </div>
    </>
  );
}

/* ------------------------------------------------- aree e discipline */

function ModuloAree({ d, personaId, chiudi, salvato }: Props) {
  const [aree, setAree] = useState(d.aree.map((a) => ({ ...a })));
  const [disc, setDisc] = useState(d.discipline);
  const [nuova, setNuova] = useState({ nome: '', colore: '#64748b' });
  const [nuovaDisc, setNuovaDisc] = useState<Record<string, string>>({});
  const [errore, setErrore] = useState<string>();
  const [cambiato, setCambiato] = useState(false);
  const P = `/api/persone/${personaId}`;
  const prova = async (f: () => Promise<void>) => { setErrore(undefined); try { await f(); setCambiato(true); } catch (x) { setErrore(messaggio(x)); } };
  const salvaArea = (id: string) => prova(async () => {
    const a = aree.find((x) => x.id === id)!, o = d.aree.find((x) => x.id === id)!;
    const m: Record<string, string> = {};
    (['nome', 'colore', 'gruppo'] as const).forEach((k) => { if (a[k] !== o[k]) m[k] = a[k]; });
    if (Object.keys(m).length) await chiama(z.unknown(), `${P}/aree/${id}`, { method: 'PATCH', body: JSON.stringify(m) });
  });
  const uso = (id: string) => d.eventi.filter((e) => e.aree.includes(id)).length + d.condizioni.filter((c) => c.area === id).length + d.analiti.filter((a) => a.aree.includes(id)).length;
  return (
    <>
      <Testa tit="Aree e discipline" chiudi={() => (cambiato ? void salvato() : chiudi())} />
      <div className="mbody">
        <p style={{ fontSize: 12.5, color: 'var(--ink-3)', margin: '0 0 12px' }}>Le aree raggruppano visite, valori, condizioni e medicine; il colore è quello delle fasce. Rinominarle non scollega nulla.</p>
        {aree.map((a) => (
          <div key={a.id} style={{ borderTop: '1px solid var(--line-soft)', padding: '10px 0' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <input type="color" value={a.colore} aria-label={`Colore di ${a.nome}`} onChange={(e) => setAree(aree.map((x) => (x.id === a.id ? { ...x, colore: e.target.value } : x)))} style={{ width: 44, height: 36, padding: 2, flex: 'none' }} />
              <input value={a.nome} aria-label="Nome dell'area" onChange={(e) => setAree(aree.map((x) => (x.id === a.id ? { ...x, nome: e.target.value } : x)))} style={{ flex: 1, minWidth: 160 }} />
              <select value={a.gruppo} aria-label="Gruppo" onChange={(e) => setAree(aree.map((x) => (x.id === a.id ? { ...x, gruppo: e.target.value as 'corpo' | 'trasversale' } : x)))} style={{ width: 'auto' }}>
                <option value="corpo">parte del corpo</option><option value="trasversale">trasversale</option></select>
              <button type="button" className="mini" onClick={() => void salvaArea(a.id)}>salva</button>
              <small style={{ color: 'var(--ink-3)', width: '100%' }}>{uso(a.id)} voci collegate</small>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 6 }}>
              {disc.filter((x) => x.area_id === a.id).map((x) => (
                <span key={x.nome} className="tag">{x.nome} <button type="button" className="icon" aria-label={`Togli ${x.nome}`}
                  onClick={() => void prova(async () => { await chiama(z.unknown(), `${P}/discipline/${a.id}/${encodeURIComponent(x.nome)}`, { method: 'DELETE' }); setDisc(disc.filter((y) => y !== x)); })}>×</button></span>
              ))}
              <input placeholder="+ disciplina" aria-label={`Nuova disciplina per ${a.nome}`} value={nuovaDisc[a.id] ?? ''} onChange={(e) => setNuovaDisc({ ...nuovaDisc, [a.id]: e.target.value })}
                onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); const nome = (nuovaDisc[a.id] ?? '').trim(); if (!nome) return;
                  void prova(async () => { await chiama(z.unknown(), `${P}/discipline`, post({ area_id: a.id, nome })); setDisc([...disc, { area_id: a.id, nome }]); setNuovaDisc({ ...nuovaDisc, [a.id]: '' }); }); }}
                style={{ width: 160, padding: '4px 10px', fontSize: 12.5 }} />
            </div>
          </div>
        ))}
        <div className="fsez" style={{ marginTop: 12 }}><div className="fsez-h"><b>Nuova area</b></div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input type="color" value={nuova.colore} aria-label="Colore" onChange={(e) => setNuova({ ...nuova, colore: e.target.value })} style={{ width: 44, height: 36, padding: 2 }} />
            <input placeholder="es. Odontoiatria e Bocca" value={nuova.nome} onChange={(e) => setNuova({ ...nuova, nome: e.target.value })} style={{ flex: 1, minWidth: 160 }} />
            <button type="button" className="mini" onClick={() => void prova(async () => {
              const a = (await chiama(z.object({ id: z.string(), nome: z.string(), colore: z.string(), gruppo: z.enum(['corpo', 'trasversale']) }), `${P}/aree`, post(nuova)));
              setAree([...aree, a]); setNuova({ nome: '', colore: '#64748b' });
            })}>aggiungi</button>
          </div>
        </div>
        {errore && <p className="alrt" role="alert" style={{ marginTop: 10 }}>{errore}</p>}
      </div>
      <div className="mfoot"><button className="primary" onClick={() => void salvato()}>Fatto</button></div>
    </>
  );
}

/** «Come si prende» nel modulo completo: il riassunto e le due strade dello stesso pannello. */
function RigaCome({ f, d, ricarica }: { f: Farmaco; d: Dati; ricarica?: () => Promise<void> }) {
  const [apri, setApri] = useState<null | 'correggi' | 'cambia'>(null);
  const esegui = async (p: Promise<unknown>) => { await p; await ricarica?.(); };
  return <div className="rc-come">
    <b>{[doseIl(f, oggiIso()).dose, comeSiPrende(f, d.farmaci)].filter(Boolean).join(' · ') || '—'}</b>
    {f.orari.length > 0 && <small>⏰ {f.orari.join(' · ')}</small>}
    <span className="rc-az">
      <button type="button" onClick={() => setApri('correggi')}>✎ Correggi<small>era scritto male</small></button>
      <button type="button" onClick={() => setApri('cambia')}>📅 Cambia da un giorno<small>resta nella storia</small></button>
    </span>
    {apri && <FoglioDose f={f} c={{ d, esegui }} correggi={apri === 'correggi'} chiudi={() => setApri(null)} />}
  </div>;
}
