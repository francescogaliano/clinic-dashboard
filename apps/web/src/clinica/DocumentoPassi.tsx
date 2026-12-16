/*
 * Un documento, guidato (16/12/2026): prima il file, poi che cos'è, a che cosa appartiene, i suoi dati. Il tipo e il titolo
 * si propongono (dal nome del file e da dove lo si attacca) e si cambiano con un tocco; mai imposti.
 */
import { useMemo, useRef, useState } from 'react';
import { z } from 'zod';
import { suggerisciTipoDoc, TIPI_DOCUMENTO, type TipoDocumento } from '@quadro/shared';
import { chiama } from '../api';
import { APassi, nomeMedicoDi, ScegliMedico, ScegliPosto, useUna, type PassoA } from './APassi';
import { chiedi } from './Conferma';
import { corto, cortoEv, delEv, TIPI_EVENTO } from './comuni';
import { azioni } from './dati';
import { ICONA_DOC } from './Documenti';
import { nomeNuovo, Testo } from './Guidato';
import type { Props } from './Modulo';
import { Cerca, Lista, Riga, Sezione, type Opz } from './PezziVisita';

const Id = z.object({ id: z.string() }).passthrough();
const FILE_OK = 'application/pdf,image/jpeg,image/png,image/webp,image/heic,.doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const GRUPPI: [string, [TipoDocumento, string?][]][] = [
  ['Esiti', [['referto', 'di un esame o di una visita'], ['lettera_dimissione', 'dopo un ricovero o il pronto soccorso']]],
  ['Dal medico', [['impegnativa', 'per prenotare un esame o una visita'], ['ricetta', 'per le medicine'], ['piano_terapeutico', 'per le medicine che lo chiedono'], ['certificato']]],
  ['Per le pratiche', [['documento_identita', 'carta d’identità, tessera sanitaria'], ['esenzione', 'dal ticket'], ['invalidita'], ['consenso'], ['fattura', 'anche per la dichiarazione dei redditi']]], ['Altro', [['altro']]]];
const SCADE = new Set<string>(['impegnativa', 'ricetta', 'piano_terapeutico', 'certificato', 'esenzione', 'invalidita', 'documento_identita']);
const peso = (b: number) => (b > 1_048_576 ? `${(b / 1_048_576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export function PassiDocumento({ richiesta, d, personaId, chiudi, salvato, uscita }: Props) {
  const x = richiesta.id ? d.documenti.find((y) => y.id === richiesta.id) ?? null : null;
  /* «documento:<tipo>:<e|s>:<id>»: aperto da un passaggio (carica l'impegnativa, il referto…), già collegato */
  const [, tipoP, colP] = (!x && /^documento:([a-z_]*):(.+)$/.exec(richiesta.cosa)) || [];
  const titDi = (col: string) => (col.startsWith('e:') ? d.eventi.find((e) => e.id === col.slice(2))?.tit : col.startsWith('s:') ? d.agenda.find((s) => s.id === col.slice(2))?.tit : '') ?? '';
  const nomeAuto = (t: string, col: string) => { const n = titDi(col); return n ? `${TIPI_DOCUMENTO[t as TipoDocumento] ?? 'Documento'}: ${n}` : t && t !== 'altro' ? TIPI_DOCUMENTO[t as TipoDocumento] : ''; };
  const evDi = (col: string) => (col.startsWith('e:') ? d.eventi.find((e) => e.id === col.slice(2)) : undefined);
  const prima = useMemo(() => ({ tipo_doc: (x?.tipo_doc ?? tipoP ?? '') as TipoDocumento | '', etichetta: x?.etichetta ?? '', data_doc: x?.data_doc ?? '', emesso_da: x?.emesso_da ?? '', medico_id: x?.medico_id ?? '', valido_fino: x?.valido_fino ?? '', note: x?.note ?? '',
    collegato: x?.evento_id ? `e:${x.evento_id}` : x?.scadenza_id ? `s:${x.scadenza_id}` : colP ?? '' }), [x, tipoP, colP]);
  const [v, setV] = useState(prima), [file, setFile] = useState<File | null>(null), [perche, setPerche] = useState(''), [sciolto, setSciolto] = useState(Boolean(x && !x.evento_id && !x.scadenza_id));
  const [anche, setAnche] = useState<string[]>([]), [conMedico, setConMedico] = useState(Boolean(x?.medico_id));
  const metti = (y: Partial<typeof v>) => setV((w) => ({ ...w, ...y }));
  const scegli = useRef<HTMLInputElement>(null);
  const una = useUna();
  const contesto = (col: string) => (col.startsWith('s:') ? 'agenda' : evDi(col)?.tipo ?? null);
  const prendi = (f: File) => { setFile(f); if (!v.tipo_doc) { const s = suggerisciTipoDoc(f.name, contesto(v.collegato)); if (s) { metti({ tipo_doc: s.tipo }); setPerche(s.perche); } } };
  const titolo = v.etichetta.trim() || nomeAuto(v.tipo_doc, v.collegato);
  const ev = evDi(v.collegato);
  /* la data proposta è quella del passo: un referto ha quasi sempre quel giorno */
  const data = v.data_doc || (!x && ev && ev.data_precisa !== 'mese' ? ev.data : '');

  const impPadre = v.collegato.startsWith('s:') ? d.agenda.find((y) => y.id === v.collegato.slice(2)) : null;
  const fratelli = !x && v.tipo_doc === 'impegnativa' && impPadre?.origine_id ? d.agenda.filter((y) => y.id !== impPadre.id && y.origine_id === impPadre.origine_id && !y.fatto && y.passaggi.some((q) => q.chiave === 'impegnativa' && q.stato === 'da_fare')) : [];

  const perAgenda = v.tipo_doc === 'impegnativa' || v.tipo_doc === 'ricetta';
  const haFile = new Set(d.documenti.filter((y) => y.evento_id).map((y) => y.evento_id));
  const eventi: Opz[] = d.eventi.filter((e) => e.tipo !== 'nota' && e.tipo !== 'terapia').sort((a, b) => Number(haFile.has(a.id)) - Number(haFile.has(b.id)) || b.data.localeCompare(a.data))
    .map((e) => ({ k: `e:${e.id}`, t: e.tit || TIPI_EVENTO[e.tipo]?.eti || 'Passo', s: [cortoEv(e), e.dove, haFile.has(e.id) ? '' : 'ancora senza documenti'].filter(Boolean).join(' · '), ico: TIPI_EVENTO[e.tipo]?.icona ?? '•' }));
  const impegni: Opz[] = d.agenda.filter((s) => !s.fatto).sort((a, b) => (a.data ?? a.entro ?? '9').localeCompare(b.data ?? b.entro ?? '9')).map((s) => ({ k: `s:${s.id}`, t: s.tit, s: s.data ? `da fare il ${corto(s.data)}` : 'da prenotare', ico: TIPI_EVENTO[s.tipo]?.icona ?? '📌' }));
  const tutte = perAgenda ? [...impegni, ...eventi] : [...eventi, ...impegni];
  const proposte = tutte.filter((o) => o.k === v.collegato).concat(tutte.filter((o) => o.k !== v.collegato));

  const passi: PassoA[] = [
    ...(!x ? [{ k: 'file', nome: 'Il file', tit: 'Foto o file?', ico: '📷', val: file ? `${file.name} · ${peso(file.size)}` : '', manca: !file && 'Scegli prima il file, o fai la foto.', errore: file !== null && file.size > 25 * 1_048_576 && 'È più grande di 25 MB: prova con una foto meno pesante o un PDF più leggero.', corpo: <>
      <input ref={scegli} type="file" hidden accept={FILE_OK} aria-label="Scegli il file" onChange={(e) => { const f = e.target.files?.[0]; if (f) prendi(f); e.target.value = ''; }} />
      {file ? <Sezione eti="Il file scelto"><Riga ico="📄" t={file.name} s={peso(file.size)} az="cambia" apri={() => scegli.current?.click()} /></Sezione>
        : <button type="button" className="pr-file" onClick={() => scegli.current?.click()}><span aria-hidden="true">📷</span><b>Fotografa o scegli un file</b><small>foto, PDF o Word, fino a 25 MB</small></button>}
      <p className="pv-nota">Il file resta com’è: lo ritrovi e lo scarichi quando serve.</p></> }] : []),
    { k: 'tipo', nome: 'Che cos’è', tit: 'Che documento è?', ico: v.tipo_doc ? ICONA_DOC[v.tipo_doc] : '📄', val: v.tipo_doc ? TIPI_DOCUMENTO[v.tipo_doc] : '', manca: !v.tipo_doc && 'Scegli che documento è.', corpo: <><Lista nome="Che documento è" chiude val={v.tipo_doc} scegli={(k) => { setPerche(''); metti({ tipo_doc: k as TipoDocumento }); }} opz={GRUPPI.flatMap(([g, l]) => l.map(([k, s]) => ({ k, t: TIPI_DOCUMENTO[k], s, ico: ICONA_DOC[k], gruppo: g })))} />
      {perche && <p className="pv-nota">Proposto {perche.replace(/^e' /, 'perché è ')}: cambialo se non va.</p>}</> },
    { k: 'di', nome: 'Di che cosa', tit: 'A che cosa appartiene?', ico: '🔗', val: v.collegato ? titDi(v.collegato) : sciolto ? 'un documento a sé' : '', corpo: <>
      <Cerca ph="Cerca una visita, un esame, un impegno" eti={perAgenda ? 'Da fare, poi già fatti' : 'Già fatti, poi da fare'} mostra={tutte.length > 5}>{(q) => <Lista nome="A che cosa appartiene" val={v.collegato} scegli={(k) => { setSciolto(false); metti({ collegato: v.collegato === k ? '' : k }); }} opz={proposte.filter((o) => !q || `${o.t} ${o.s}`.toLowerCase().includes(q)).slice(0, q ? 12 : 6)} />}</Cerca>
      <Lista nome="Oppure" eti="Oppure" val={sciolto && !v.collegato ? 'no' : ''} scegli={() => { setSciolto(true); metti({ collegato: '' }); }} opz={[{ k: 'no', t: 'A niente: sta da solo', s: 'tessera, esenzione, certificato…', ico: '🗂️' }]} />
      {fratelli.length > 0 && <Lista multi nome="Vale anche per" eti="Questa impegnativa vale anche per" val={anche} scegli={(k) => setAnche(anche.includes(k) ? anche.filter((y) => y !== k) : [...anche, k])} opz={fratelli.map((f) => ({ k: f.id, t: f.tit, s: 'chiesto nella stessa visita', ico: TIPI_EVENTO[f.tipo]?.icona ?? '📌' }))} />}</> },
    { k: 'dati', nome: 'I suoi dati', tit: 'Cosa c’è scritto?', ico: '🗓️', val: [titolo, data && `del ${corto(data)}`, v.valido_fino && `vale fino al ${corto(v.valido_fino)}`].filter(Boolean).join(' · '), manca: !titolo && 'Dagli un nome: è quello che leggerai nell’archivio.', corpo: <>
      <Testo eti="Come lo chiami" val={v.etichetta || titolo} metti={(t) => metti({ etichetta: t })} ph="per esempio: referto ecografia addome" />
      <Testo eti="La data scritta sul documento" tipo="date" val={data} metti={(t) => metti({ data_doc: t })} />{!v.data_doc && data && <p className="pv-nota">Ho messo il giorno {ev ? `di «${ev.tit}»` : 'del passo'}: cambialo se sul foglio c’è un’altra data.</p>}
      {(SCADE.has(v.tipo_doc) || v.valido_fino) && <Testo eti="Vale fino al · se c’è scritto" tipo="date" val={v.valido_fino} metti={(t) => metti({ valido_fino: t })} />}</> },
    { k: 'chi', nome: 'Chi l’ha fatto', tit: 'Chi l’ha fatto?', ico: '🏥', val: [v.emesso_da, nomeMedicoDi(d, v.medico_id)].filter(Boolean).join(' · '), corpo: <>
      <ScegliPosto d={d} eti="Il centro o l’ufficio" prima={[ev?.dove ?? '', impPadre?.dove ?? '', ...d.documenti.map((y) => y.emesso_da)]} val={v.emesso_da} metti={(t) => metti({ emesso_da: t })} />
      {conMedico ? <ScegliMedico d={d} eti="Il medico" val={v.medico_id} metti={(k) => metti({ medico_id: k })} /> : <Lista nome="Il medico" val="" scegli={() => setConMedico(true)} opz={[{ k: 'm', t: 'C’è anche il nome di un medico', ico: '👨‍⚕️' }]} />}</> },
    { k: 'note', nome: 'Note', tit: 'Qualcosa da ricordare?', ico: '✎', val: v.note.trim(), corpo: <Testo lungo eti="Con parole tue · se vuoi" val={v.note} metti={(t) => metti({ note: t })} ph="per esempio: l’originale è nel cassetto" /> },
  ];
  async function salva() {
    const medico_id = nomeNuovo(v.medico_id).trim() ? (await una('medico', () => chiama(Id, `/api/persone/${personaId}/medici`, { method: 'POST', body: JSON.stringify({ nome: nomeNuovo(v.medico_id).trim() }) }))).id : nomeNuovo(v.medico_id) || v.medico_id === 'nuovo:' ? null : v.medico_id || null;
    const descr = { tipo_doc: v.tipo_doc, etichetta: titolo, data_doc: data || null, emesso_da: v.emesso_da.trim(), medico_id, valido_fino: v.valido_fino || null, note: v.note.trim() };
    if (x) {
      const m: Record<string, unknown> = {};
      (Object.keys(descr) as (keyof typeof descr)[]).forEach((k) => { if ((descr[k] ?? '') !== (prima[k] ?? '')) m[k] = descr[k]; });
      if (v.collegato !== prima.collegato) { m.evento_id = v.collegato.startsWith('e:') ? v.collegato.slice(2) : null; m.scadenza_id = v.collegato.startsWith('s:') ? v.collegato.slice(2) : null; }
      if (Object.keys(m).length) await chiama(z.unknown(), `/api/allegati/${x.id}`, { method: 'PATCH', body: JSON.stringify(m) });
    } else {
      const f = file!;
      const q = { nome: f.name, ...Object.fromEntries(Object.entries(descr).map(([k, y]) => [k, y ?? ''])) };
      const dove = v.collegato.startsWith('e:') ? `/api/eventi/${v.collegato.slice(2)}/allegati` : v.collegato.startsWith('s:') ? `/api/agenda/${v.collegato.slice(2)}/allegati` : `/api/persone/${personaId}/documenti`;
      const nuovo = await una('file', async () => {
        const r = await fetch(dove, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream', 'X-Descrizione': encodeURIComponent(JSON.stringify(q)) }, body: f });
        if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { errore?: string } | null)?.errore ?? 'Il file non è partito: riprova.');
        return (await r.json()) as { id: string };
      });
      for (const y of fratelli.filter((z1) => anche.includes(z1.id))) await una(`anche${y.id}`, () => chiama(z.unknown(), `/api/passaggi/${y.passaggi.find((z1) => z1.chiave === 'impegnativa')!.id}`, { method: 'PATCH', body: JSON.stringify({ stato: 'fatto', allegato_id: nuovo.id }) }));
      /* 14/12/2026 (prova caregiver B27): il referto caricato chiude il promemoria «Ritirare il referto» nato dall'esame */
      if (ev && v.tipo_doc === 'referto') for (const a of d.agenda.filter((y) => y.origine_id === ev.id && !y.fatto && y.tit.startsWith('Ritirare il referto'))) await una(`ritiro${a.id}`, () => azioni.fatto(a.id, ev.id));
    }
    await salvato();
  }
  return <APassi ico={v.tipo_doc ? ICONA_DOC[v.tipo_doc] : '📄'} tit={x ? x.etichetta || 'Documento' : 'Un documento'} sub={x ? `${x.nome_file}${x.caricato ? `, caricato il ${corto(x.caricato)}` : ''}` : titDi(colP ?? '') ? `per «${titDi(colP!)}»${ev && colP?.startsWith('e:') ? ` ${delEv(ev)}` : ''}` : undefined} passi={passi} cambia={Boolean(x)} da={x ? richiesta.cosa.split(':')[1] : undefined}
    frase={titolo ? [titolo, data && `del ${corto(data)}`].filter(Boolean).join(' ') : ''} sporco={file !== null || JSON.stringify(v) !== JSON.stringify(prima)} salva={salva} chiudi={chiudi} uscita={uscita} etiSalva={x ? 'Salva' : 'Carica'}
    fondo={x && <Sezione eti="Se è sbagliato"><Riga ico="🗑️" t="Elimina il documento" s="resta nel cestino per 30 giorni" apri={() => void chiedi('Eliminare questo documento?', 'Lo trovi per 30 giorni nel cestino, poi il file si cancella davvero.', { si: 'Elimina', rosso: true }).then(async (ok) => { if (ok) { await chiama(z.unknown(), `/api/allegati/${x.id}`, { method: 'DELETE' }); await salvato(); } })} /></Sezione>} />;
}
