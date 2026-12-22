/*
 * «Prova lettura» (sperimentale): pagina nascosta, raggiungibile solo da #/prova-lettura.
 *
 * Legge un referto NEL TELEFONO (pdf.js per il testo, OCR per le scansioni e le foto) e mostra
 * cosa ne ha capito, con la riga da cui viene ogni cosa. SOLA LETTURA: non salva niente e non
 * manda niente al server. Serve a misurare quante correzioni servono sui documenti veri:
 * il bilancio contiene solo conteggi (nessun nome, valore o testo).
 * Specifica: docs/17-LETTURA-DOCUMENTI.md; mockup nel canvas «Quadro: prova lettura referti».
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { lasciaDaLettura } from '../clinica/daLettura';
import { DatiAi } from '../clinica/InfoAi';
import { NOMI_PRIORITA, type PersonaSeguita } from '@quadro/shared';
import {
  bozza, confrontaDocumento, confrontaMisure, estrai, leggiImmagini, leggiPdf, testoPerImpronta,
  type Bozza, type DocumentoLetto, type DocumentoNoto, type EsitoDocumento, type Estrazione, type ValoreProposto,
} from '@quadro/shared/lettura';
import { VOCE } from '@quadro/shared/normalizzazione';
import './lettura.css';

/* doc 33: confronto dei nomi con i modelli, solo per l'amministratore; si carica a parte */
const ConfrontoNomi = lazy(() => import('./ConfrontoNomi'));
/* doc 26: lettura con AI, solo per l'amministratore; si carica a parte */
const LetturaAi = lazy(() => import('./LetturaAi'));

const BASE = '/prova-lettura';
type Fonte = DocumentoLetto['fonte'];
type Letto = {
  nome: string; fonte: Fonte; ms: number; sha256: string; e: Estrazione; b: Bozza;
  pagine: HTMLCanvasElement[];
  /** le pagine come immagini, per guardare il foglio accanto a quello che ho letto */
  immagini: string[];
  /** quello che ho letto riga per riga: serve alla lettura con AI */
  doc: DocumentoLetto; doppio: EsitoDocumento; cambiati: { nome: string; prima: string; ora: string }[]; uguali: number;
};
type Provato = { titolo: string; data: string | null; fonte: Fonte; proposte: number; correzioni: number; ms: number; noto: DocumentoNoto; valori: ValoreProposto[] };

/* ------------------------------------------------------------------ lettura */

let pdfjsPronto: Promise<typeof import('pdfjs-dist')> | null = null;
const pdfjs = () => (pdfjsPronto ??= import('pdfjs-dist').then((m) => { m.GlobalWorkerOptions.workerSrc = `${BASE}/pdfjs/pdf.worker.min.mjs`; return m; }));
let ocrPronto: Promise<{ recognize: (img: unknown, o?: object, out?: object) => Promise<{ data: unknown }> }> | null = null;
const ocr = () => (ocrPronto ??= import('tesseract.js').then((t) => t.createWorker('ita', 1, {
  workerPath: `${BASE}/ocr/worker.min.js`, corePath: `${BASE}/ocr/core`, langPath: `${BASE}/ocr/lingua`, gzip: true, workerBlobURL: false,
}) as never));

async function sha256(dati: Uint8Array): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', dati.slice().buffer);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function pagineDaPdf(dati: Uint8Array): Promise<HTMLCanvasElement[]> {
  const pdf = await (await pdfjs()).getDocument({ data: dati.slice() }).promise;
  const out: HTMLCanvasElement[] = [];
  for (let n = 1; n <= Math.min(pdf.numPages, 10); n++) {
    const p = await pdf.getPage(n);
    const vp = p.getViewport({ scale: 2 });
    const c = document.createElement('canvas');
    c.width = vp.width; c.height = vp.height;
    await p.render({ canvasContext: c.getContext('2d')!, viewport: vp, canvas: c } as never).promise;
    out.push(c);
  }
  return out;
}

async function canvasDaImmagine(file: File): Promise<HTMLCanvasElement> {
  const img = await createImageBitmap(file);
  const scala = Math.min(1, 2400 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scala); c.height = Math.round(img.height * scala);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

async function leggiFile(file: File, stato: (s: string) => void): Promise<{ doc: DocumentoLetto; pagine: HTMLCanvasElement[]; sha: string }> {
  const dati = new Uint8Array(await file.arrayBuffer());
  const sha = await sha256(dati);
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    stato('Leggo il testo del PDF…');
    const { doc, pagineSenzaTesto } = await leggiPdf(await pdfjs() as never, dati.slice());
    if (pagineSenzaTesto.length < doc.pagine) return { doc, pagine: [], sha };
    stato('È una scansione: preparo le pagine…');
    const pagine = await pagineDaPdf(dati);
    stato('Preparo la lettura delle immagini (la prima volta scarico circa 6 MB)…');
    const w = await ocr();
    const doc2 = await leggiImmagini(w as never, pagine, pagine.map((c) => ({ w: c.width, h: c.height })), (n) => stato(`Leggo la pagina ${n} di ${pagine.length}…`));
    return { doc: doc2, pagine, sha };
  }
  if (/^image\/(jpeg|png|webp)$/.test(file.type)) {
    stato('Preparo la foto…');
    const c = await canvasDaImmagine(file);
    stato('Preparo la lettura delle immagini (la prima volta scarico circa 6 MB)…');
    const w = await ocr();
    stato('Leggo la foto…');
    return { doc: await leggiImmagini(w as never, [c], [{ w: c.width, h: c.height }]), pagine: [c], sha };
  }
  throw new Error(file.type === 'image/heic' ? 'Le foto HEIC dell\'iPhone non si leggono ancora: nelle impostazioni della fotocamera scegli «Più compatibile», o fai uno screenshot.' : 'Si leggono PDF e foto (JPEG, PNG, WebP).');
}

/* ----------------------------------------------------------------- utilita' */

const parole = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z]+/).filter(Boolean).sort().join(' ');
const dataBreve = (d: string | null) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' }) : 'data non trovata');
const quanti = (n: number, uno: string, piu: string) => `${n} ${n === 1 ? uno : piu}`;
const scrivi = (v: { valore: number | null; testo: string }) => (v.valore !== null ? String(v.valore).replace('.', ',') : v.testo);
const rif = (v: { min: number | null; max: number | null }) =>
  v.min !== null && v.max !== null ? `rif. ${scrivi({ valore: v.min, testo: '' })}–${scrivi({ valore: v.max, testo: '' })}`
    : v.max !== null ? `rif. fino a ${scrivi({ valore: v.max, testo: '' })}` : v.min !== null ? `rif. da ${scrivi({ valore: v.min, testo: '' })}` : '';
const STATI: Record<string, { segno: string; classe: string; testo: (v: ValoreProposto) => string }> = {
  EXACT_MATCH: { segno: '✓', classe: 'ok', testo: (v) => VOCE.get(v.parametro.voce!)?.it ?? v.nome_referto },
  SUGGESTED_MATCH: { segno: '?', classe: 'forse', testo: (v) => `Forse è ${VOCE.get(v.parametro.voce!)?.it ?? ''}` },
  AMBIGUOUS: { segno: '⇄', classe: 'scegli', testo: (v) => `${v.nome_referto}: quale?` },
  UNKNOWN: { segno: '＋', classe: 'nuovo', testo: (v) => v.nome_referto },
};

/* ------------------------------------------------------------------- pagina */

export default function ProvaLettura({ persona, onChiudi }: { persona: PersonaSeguita; onChiudi: () => void }) {
  const [vista, setVista] = useState<'inizio' | 'letto' | 'bilancio'>('inizio');
  const [stato, setStato] = useState<string | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const [letto, setLetto] = useState<Letto | null>(null);
  const [provati, setProvati] = useState<Provato[]>([]);
  const [sbagliati, setSbagliati] = useState<Set<string>>(new Set());
  const [riga, setRiga] = useState<number | null>(null);
  const [tutti, setTutti] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  /* doc 26: per l'amministratore il referto va subito alla lettura con AI e da lì al percorso guidato */
  const [amm, setAmm] = useState(false);
  useEffect(() => { void fetch('/api/ammessi/io').then((r) => (r.ok ? r.json() : null)).then((x: { amministratore?: boolean } | null) => { if (x?.amministratore) setAmm(true); else onChiudi(); }).catch(() => onChiudi()); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /* 23/12/2026: la pagina di prova è dell'amministratore; chi ci arriva dall'indirizzo torna al suo quadro */
  const ultimo = useRef<File | null>(null);
  const foto = useRef<HTMLInputElement>(null);

  async function apri(f: File) {
    ultimo.current = f;
    setErrore(null); setSbagliati(new Set()); setTutti(false);
    const t0 = performance.now();
    try {
      const { doc, pagine, sha } = await leggiFile(f, setStato);
      setStato('Metto in ordine quello che ho letto…');
      const e = estrai(doc);
      const b = bozza(e, [], []);
      const noto = { sha256: sha, impronta_testo: testoPerImpronta(e.testo), struttura: e.struttura, identificativo: e.identificativo, data: e.data };
      const doppio = confrontaDocumento({ ...noto, rettifica: e.rettifica }, provati.map((p, i) => ({ ...p.noto, id: String(i) })));
      const cambiati: Letto['cambiati'] = [];
      let uguali = 0;
      if (doppio.tipo !== 'nuovo') {
        const prima = provati[Number(doppio.documento)]!;
        const note = prima.valori.filter((v) => v.parametro.voce).map((v, i) => ({ id: String(i), documento: doppio.documento, parametro: v.parametro.voce!, data: prima.data ?? '', valore: v.valore, testo: v.testo, um: v.um }));
        const esiti = confrontaMisure(e.valori.map((v, i) => ({ chiave: String(i), parametro: v.parametro.voce, data: e.data ?? '', valore: v.valore, testo: v.testo, um: v.um })), note, doppio);
        esiti.forEach((x, k) => {
          if (x.tipo === 'gia_presente') uguali++;
          if (x.tipo === 'rettificata') { const v = e.valori[Number(k)]!; cambiati.push({ nome: STATI.EXACT_MATCH!.testo(v), prima: x.prima.replace(/(\d)\.(\d)/, '$1,$2'), ora: `${scrivi(v)} ${v.um}` }); }
        });
      }
      const ms = performance.now() - t0;
      setStato('Preparo il foglio da guardare…');
      const viste = pagine.length ? pagine : f.type === 'application/pdf' ? await pagineDaPdf(new Uint8Array(await f.arrayBuffer())) : [];
      const immagini = viste.map((c) => c.toDataURL('image/jpeg', 0.85));
      const nuovo: Letto = { nome: f.name, fonte: doc.fonte, ms, sha256: sha, e, b, pagine, immagini, doc, doppio, cambiati, uguali };
      ricordaRighe(nuovo, doc);
      setLetto(nuovo);
      setVista('letto');
    } catch (x) {
      setErrore(x instanceof Error ? x.message : 'Non sono riuscito a leggere il file');
    } finally {
      setStato(null);
    }
  }
  async function esempio(nome: string) {
    const r = await fetch(`${BASE}/esempi/${nome}`);
    await apri(new File([await r.blob()], nome, { type: 'application/pdf' }));
  }

  const proposte = letto ? letto.e.valori.length + letto.e.diagnosi.length + letto.e.farmaci.length + letto.e.controlli.length + 5 : 0;
  function controllato() {
    if (!letto) return;
    const { e } = letto;
    setProvati((p) => [...p, {
      titolo: e.titolo || (e.tipo_evento === 'esame' ? 'Esami di laboratorio' : 'Documento'), data: e.data, fonte: letto.fonte, proposte, correzioni: sbagliati.size,
      ms: letto.ms, valori: e.valori, noto: { id: String(p.length), sha256: letto.sha256, impronta_testo: testoPerImpronta(e.testo), struttura: e.struttura, identificativo: e.identificativo, data: e.data },
    }]);
    setLetto(null); setVista('inizio');
  }
  const segna = (k: string, sbagliato: boolean) => setSbagliati((s) => { const n = new Set(s); if (sbagliato) n.add(k); else n.delete(k); return n; });

  if (vista === 'bilancio') return <Bilancio provati={provati} indietro={() => setVista('inizio')} />;
  if (vista === 'letto' && letto && amm) {
    return <div className={letto.immagini.length ? 'pl-affianco' : undefined}>
      <Foglio immagini={letto.immagini} />
      <div className="pl pl-foglio">
        <header className="pl-testata"><span className="pl-icona" aria-hidden="true">✨</span>
          <div className="pl-cresce"><div className="pl-tipo">Lettura con AI</div><div className="pl-nome">{letto.nome}</div></div>
          <button className="pl-x" onClick={() => { setLetto(null); setVista('inizio'); }} aria-label="Chiudi">✕</button></header>
        <div className="pl-corpo">
          <Suspense fallback={null}><LetturaAi doc={letto.doc} pagine={letto.pagine} persona={persona} valoriRegole={letto.e.valori.length} subito
            apri={(l) => { if (!ultimo.current) return; lasciaDaLettura({ personaId: persona.id, letto: l, file: ultimo.current }); onChiudi(); }} /></Suspense>
        </div>
      </div>
    </div>;
  }
  if (vista === 'letto' && letto) {
    return <div className={letto.immagini.length ? 'pl-affianco' : undefined}>
      <Foglio immagini={letto.immagini} />
      <Risultato l={letto} persona={persona} sbagliati={sbagliati} segna={segna} apriRiga={setRiga} tutti={tutti} mostraTutti={() => setTutti(true)}
        chiudi={() => { setLetto(null); setVista('inizio'); }} controllato={controllato} />
      {riga !== null && letto.e.valori[riga] && <FoglioRiga l={letto} i={riga} sbagliato={sbagliati.has('v' + riga)}
        segna={(s) => segna('v' + riga, s)} chiudi={() => setRiga(null)}
        prossimo={() => { const da = letto.e.valori.findIndex((v, i) => i > riga && v.da_verificare); setRiga(da >= 0 ? da : null); }} />}
    </div>;
  }

  return (
    <div className="pl pl-pagina">
      <div className="pl-alto"><button className="pl-indietro" onClick={onChiudi} aria-label="Torna al quadro">‹</button><span className="pl-etichetta">Pagina di prova · non nei menu</span></div>
      <h1 className="pl-titolo">Prova lettura</h1>
      <p className="pl-sub">{amm
        ? <>Scegli un referto{persona.nome ? ` di ${persona.nome}` : ''}: lo leggo con AI e ti preparo il percorso guidato già compilato. <b>Si salva solo quando confermi.</b></>
        : <>Scegli un referto{persona.nome ? ` di ${persona.nome}` : ''}: ti mostro cosa riesco a capirne. <b>Non salvo niente.</b></>}</p>
      <section className="pl-scheda pl-riga-info">
        <span className="pl-tondo pl-tondo-verde" aria-hidden="true">🔒</span>
        {amm
          ? <div><b>Cosa esce dal telefono</b><span>Solo il testo del referto, senza nome, codice fiscale e data di nascita (per le foto, le pagine con il nome coperto), verso Claude su server in Europa che non conservano niente. Ogni lettura resta registrata, senza contenuto.</span></div>
          : <div><b>Il documento resta qui</b><span>La lettura avviene nel telefono. Nessun file, nessun valore va su internet.</span></div>}
      </section>
      {amm && <DatiAi />}
      {stato ? <div className="pl-attesa" role="status" aria-live="polite"><span className="pl-giro" aria-hidden="true" />{stato}</div> : <>
        <button className="pl-grande" onClick={() => file.current?.click()}>📄 Scegli un referto</button>
        <div className="pl-link-fila"><button onClick={() => foto.current?.click()}>📷 Fai una foto</button><span aria-hidden="true">·</span><button onClick={() => void esempio('esami-scansione.pdf')}>Un esempio</button><span aria-hidden="true">·</span><button onClick={() => void esempio('ricetta.pdf')}>Una ricetta di prova</button></div>
        <p className="pl-nota">PDF del laboratorio, scansioni, foto · per le scansioni la prima volta scarico circa 6 MB</p>
      </>}
      {errore && <p className="pl-errore" role="alert">{errore}</p>}
      <input ref={file} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" hidden onChange={(ev) => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) void apri(f); }} />
      <input ref={foto} type="file" accept="image/*" capture="environment" hidden onChange={(ev) => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) void apri(f); }} />
      {provati.length > 0 && (
        <section className="pl-scheda pl-elenco">
          <div className="pl-elenco-testa"><b>Provati in questa sessione · {provati.length}</b><button onClick={() => setVista('bilancio')}>Bilancio ›</button></div>
          {provati.map((p, i) => (
            <div key={i} className="pl-elenco-riga">
              <span className="pl-pallino" aria-hidden="true">{p.fonte === 'ocr' ? '📷' : '📄'}</span>
              <span className="pl-cresce"><b>{p.titolo}</b><small>{dataBreve(p.data)} · {p.fonte === 'ocr' ? 'scansione' : 'PDF'} · {p.proposte} cose proposte</small></span>
              <span className={p.correzioni ? 'pl-giallo' : 'pl-verde'}>{p.correzioni ? `${p.correzioni} corrett${p.correzioni === 1 ? 'a' : 'e'}` : '✓ tutto giusto'}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- risultato */

function Risultato({ l, persona, sbagliati, segna, apriRiga, tutti, mostraTutti, chiudi, controllato }: {
  l: Letto; persona: PersonaSeguita; sbagliati: Set<string>; segna: (k: string, s: boolean) => void; apriRiga: (i: number) => void;
  tutti: boolean; mostraTutti: () => void; chiudi: () => void; controllato: () => void;
}) {
  const { e, b } = l;
  const tipo = e.tipo_evento === 'esame' ? 'esame' : e.tipo_evento === 'imaging' ? 'imaging' : 'visita';
  const icona = e.ricetta ? '🧾' : tipo === 'esame' ? '🩸' : tipo === 'imaging' ? '🩻' : '🏥';
  const daGuardare = e.valori.filter((v) => v.da_verificare).length;
  const suo = e.paziente ? parole(e.paziente.nome) === parole(`${persona.nome} ${persona.cognome}`) : null;
  const nascitaOk = e.paziente?.nascita && persona.nato ? e.paziente.nascita === persona.nato : null;
  const conteggi = useMemo(() => {
    const c = { EXACT_MATCH: 0, SUGGESTED_MATCH: 0, AMBIGUOUS: 0, UNKNOWN: 0 } as Record<string, number>;
    for (const v of e.valori) c[v.parametro.stato]!++;
    return c;
  }, [e.valori]);
  const visibili = tutti ? e.valori.map((v, i) => [v, i] as const) : [...e.valori.map((v, i) => [v, i] as const)].sort((a, z) => Number(Boolean(z[0].da_verificare)) - Number(Boolean(a[0].da_verificare))).slice(0, 6);
  const Segno = ({ k }: { k: string }) => (
    <button className={`pl-segna ${sbagliati.has(k) ? 'on' : ''}`} onClick={() => segna(k, !sbagliati.has(k))} aria-pressed={sbagliati.has(k)}>{sbagliati.has(k) ? 'Sbagliato' : 'Giusto?'}</button>
  );

  return (
    <div className={`pl pl-foglio pl-t-${tipo}`}>
      <header className="pl-testata">
        <span className="pl-icona" aria-hidden="true">{icona}</span>
        <div className="pl-cresce"><div className="pl-tipo">{e.ricetta ? 'Ricetta' : tipo === 'esame' ? 'Esame' : tipo === 'imaging' ? 'Immagini' : 'Visita'} · {dataBreve(e.data)}</div><div className="pl-nome">{e.titolo || (tipo === 'esame' ? 'Esami di laboratorio' : 'Documento')}</div></div>
        <span className="pl-chip">{l.fonte === 'ocr' ? '📷 Scansione' : '📄 PDF'}</span>
        <button className="pl-x" onClick={chiudi} aria-label="Chiudi">✕</button>
      </header>
      <div className="pl-corpo">
        {l.doppio.tipo !== 'nuovo' && (
          <section className="pl-scheda pl-riga-info">
            <span className="pl-tondo pl-tondo-blu" aria-hidden="true">🔁</span>
            <div><b>{l.doppio.tipo === 'nuova_versione' ? 'Nuova versione di un referto già visto' : 'Questo l\'hai già provato'}</b>
              <span>{l.doppio.tipo === 'nuova_versione' ? `${l.doppio.perche}. ` : ''}{l.cambiati.length ? `Cambia: ${l.cambiati.map((c) => `${c.nome} ${c.prima} → ${c.ora}`).join('; ')}. ` : ''}{l.uguali ? `${l.uguali} valori uguali, non li ripeterei.` : ''}</span></div>
          </section>
        )}
        <section className="pl-scheda">
          <div className="pl-sopratitolo pl-giallo">{daGuardare || suo === false ? 'Prima di tutto' : 'Tutto letto'}</div>
          <div className="pl-voce"><span className={`pl-spunta ${suo ? 'si' : 'vuota'}`} aria-hidden="true">{suo ? '✓' : ''}</span>
            <span className="pl-cresce"><b>{e.paziente ? (suo ? `È di ${e.paziente.nome}` : `Sul foglio: ${e.paziente.nome}`) : 'Non trovo il nome del paziente'}</b>
              <small>{suo ? (nascitaOk === false ? 'ma la data di nascita non coincide: controlla' : nascitaOk ? 'nome e data di nascita coincidono' : 'il nome coincide') : `controlla che sia di ${persona.nome} ${persona.cognome}`}</small></span></div>
          {daGuardare > 0 && <div className="pl-voce"><span className="pl-spunta vuota" aria-hidden="true" /><span className="pl-cresce"><b>{daGuardare} valori da guardare</b><small>la lettura non è sicura: confrontali col foglio</small></span>
            <button className="pl-azione" onClick={() => apriRiga(e.valori.findIndex((v) => v.da_verificare))}>Guarda</button></div>}
          {e.avvisi.filter((a) => !/valori da controllare/.test(a)).map((a) => <p key={a} className="pl-avviso">{a}</p>)}
        </section>

        <section className="pl-parte pl-p-blu">
          <div className="pl-parte-testa"><span className="pl-quadratino" aria-hidden="true">🗂️</span><b>Il documento</b><Segno k="doc" /></div>
          <dl className="pl-campi">
            <div><dt>Dove</dt><dd>{e.struttura || '—'}{e.disciplina && <small>{e.disciplina}</small>}</dd></div>
            <div><dt>Quando</dt><dd>{dataBreve(e.data)}{e.ora && `, ore ${e.ora}`}<small>{e.ricetta ? 'data della ricetta' : (e.date.find((d) => d.data === e.data)?.ruolo.replace('_', ' ') ?? '').replace(/^altra$/, '')}</small></dd></div>
            <div><dt>Chi firma</dt><dd>{e.medico || '—'}</dd></div>
            {e.identificativo && <div><dt>Numero</dt><dd className="pl-mono">{e.identificativo}</dd></div>}
          </dl>
        </section>

        <Suspense fallback={null}><LetturaAi doc={l.doc} pagine={l.pagine} persona={persona} valoriRegole={e.valori.length} /></Suspense>

        {e.valori.length > 0 && (
          <section className="pl-parte pl-p-verde">
            <div className="pl-parte-testa"><span className="pl-quadratino" aria-hidden="true">📊</span><b>Valori · come stampati <span className="pl-conta">{e.valori.length}</span></b></div>
            <div className="pl-legenda"><span><b className="ok">✓</b> riconosciuto {conteggi.EXACT_MATCH}</span><span><b className="forse">?</b> forse è… {conteggi.SUGGESTED_MATCH}</span><span><b className="scegli">⇄</b> da scegliere {conteggi.AMBIGUOUS}</span><span><b className="nuovo">＋</b> nuovo {conteggi.UNKNOWN}</span></div>
            {visibili.map(([v, i]) => {
              const s = STATI[v.parametro.stato]!;
              return (
                <button key={i} className="pl-valore" onClick={() => apriRiga(i)}>
                  <span className="pl-cresce"><span className="pl-v-nome"><b className={s.classe}>{s.segno}</b> {s.testo(v)}{sbagliati.has('v' + i) && <em className="pl-rosso"> · segnato sbagliato</em>}</span>
                    <small>sul foglio «{v.nome_referto}»{rif(v) && ` · ${rif(v)}`}</small>
                    {v.da_verificare && <small className="pl-giallo">⚠ {v.da_verificare}</small>}</span>
                  <b className={`pl-numero ${v.da_verificare ? 'pl-giallo' : ''}`}>{scrivi(v)}</b><span className="pl-um">{v.um}</span>
                </button>
              );
            })}
            {!tutti && e.valori.length > 6 && <button className="pl-tutti" onClick={mostraTutti}>Vedi tutti i {e.valori.length} ›</button>}
          </section>
        )}

        <Suspense fallback={null}><ConfrontoNomi valori={e.valori} /></Suspense>

        {b.condizioni.length > 0 && (
          <section className="pl-parte pl-p-rosa">
            <div className="pl-parte-testa"><span className="pl-quadratino" aria-hidden="true">🩺</span><b>Diagnosi scritte dal medico <span className="pl-conta">{b.condizioni.length}</span></b></div>
            {e.diagnosi.map((d, i) => <div key={i} className="pl-voce-riga"><span className="pl-cresce"><b>{d.nome}</b><small>{d.certezza === 'da_confermare' ? 'scritta come da confermare' : 'scritta come certa'}</small></span><Segno k={'d' + i} /></div>)}
          </section>
        )}
        {e.farmaci.length > 0 && (
          <section className="pl-parte pl-p-ambra">
            <div className="pl-parte-testa"><span className="pl-quadratino" aria-hidden="true">💊</span><b>Medicine <span className="pl-conta">{e.farmaci.length}</span></b></div>
            {e.farmaci.map((f, i) => <div key={i} className="pl-voce-riga"><span className="pl-cresce"><b>{f.nome} {f.dosaggio}</b><small>{[f.posologia, f.durata].filter(Boolean).join(' · ') || 'come scritto sul foglio'}</small></span><Segno k={'f' + i} /></div>)}
          </section>
        )}
        {e.ricetta && (
          <section className="pl-parte pl-p-blu">
            <div className="pl-parte-testa"><span className="pl-quadratino" aria-hidden="true">🧾</span><b>La ricetta</b></div>
            <div className="pl-voce-riga"><span className="pl-cresce"><b>{e.ricetta.nre ? <span className="pl-mono">NRE {e.ricetta.nre}</span> : 'NRE non trovato'}</b><small>il numero da dare al CUP o in farmacia</small></span><Segno k="rn" /></div>
            <div className="pl-voce-riga"><span className="pl-cresce"><b>{e.ricetta.priorita ? <>Priorità <span className="pl-chip">{e.ricetta.priorita}</span></> : 'Priorità non indicata'}</b>
              <small>{e.ricetta.priorita ? NOMI_PRIORITA[e.ricetta.priorita] : 'senza priorità non calcolo una scadenza'}</small></span><Segno k="rp" /></div>
            {e.ricetta.quesito && <div className="pl-voce-riga"><span className="pl-cresce"><b>{e.ricetta.quesito}</b><small>quesito diagnostico, scritto dal medico</small></span><Segno k="rq" /></div>}
            <div className="pl-voce-riga"><span className="pl-cresce"><b>{e.ricetta.esenzione ? `Esenzione ${e.ricetta.esenzione}` : 'Nessuna esenzione'}</b><small>{e.ricetta.esenzione ? 'codice stampato sulla ricetta' : 'o non stampata'}</small></span><Segno k="re" /></div>
          </section>
        )}
        {e.controlli.length > 0 && (
          <section className="pl-parte pl-p-ambra">
            <div className="pl-parte-testa"><span className="pl-quadratino" aria-hidden="true">📋</span><b>{e.ricetta ? 'Da prenotare' : 'Prossimi passi chiesti'} <span className="pl-conta">{e.controlli.length}</span></b></div>
            {e.controlli.map((c, i) => <div key={i} className="pl-voce-riga"><span className={`pl-passo pl-passo-${c.tipo}`} aria-hidden="true">{c.tipo === 'visita' ? '🏥' : c.tipo === 'imaging' ? '🩻' : '🩸'}</span>
              <span className="pl-cresce"><b>{c.tit}</b><small>{c.entro ? `entro il ${dataBreve(c.entro)}` : 'senza una data'}{c.condizione && ` · ${c.condizione}`}</small></span><Segno k={'c' + i} /></div>)}
          </section>
        )}

        <details className="pl-parte pl-p-grigio">
          <summary className="pl-parte-testa"><span className="pl-quadratino" aria-hidden="true">📄</span><b>Testo letto · {e.testo.split('\n').length} righe</b></summary>
          <pre className="pl-testo">{e.testo}</pre>
        </details>

        <div className="pl-fondo">
          <p className="pl-nota">Non salvo niente: conto solo quante correzioni servono · letto in {(l.ms / 1000).toFixed(1).replace('.', ',')} s</p>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------ il foglio, accanto o a tutto schermo */

/** Sul computer il foglio sta a sinistra, fermo mentre scorri; sul telefono si apre col bottone in basso. */
function Foglio({ immagini }: { immagini: string[] }) {
  const [aperto, setAperto] = useState(false);
  if (!immagini.length) return null;
  const pagine = immagini.map((src, i) => <img key={i} src={src} alt={`Pagina ${i + 1} del documento`} className="pl-foglio-pagina" />);
  return <>
    <aside className="pl-doc-lato" aria-label="Il documento">{pagine}</aside>
    <button className="pl-apri-foglio" onClick={() => setAperto(true)}>📄 Guarda il foglio</button>
    {aperto && <div className="pl pl-velo pl-foglio-intero" role="dialog" aria-modal="true" aria-label="Il documento">
      <div className="pl-foglio-barra"><b>Il documento · {immagini.length} {immagini.length === 1 ? 'pagina' : 'pagine'}</b><button className="pl-x" onClick={() => setAperto(false)} aria-label="Chiudi">✕</button></div>
      <div className="pl-foglio-scorre">{pagine}</div>
    </div>}
  </>;
}

/* ----------------------------------------------------- una riga, com'era sul foglio */

function FoglioRiga({ l, i, sbagliato, segna, chiudi, prossimo }: { l: Letto; i: number; sbagliato: boolean; segna: (s: boolean) => void; chiudi: () => void; prossimo: () => void }) {
  const v = l.e.valori[i]!;
  const [scritto, setScritto] = useState(scrivi(v));
  const ritaglio = useMemo(() => {
    const rigaDoc = v.da.righe[0];
    const pagina = Number(/^p(\d+)/.exec(rigaDoc ?? '')?.[1] ?? 0);
    const c = l.pagine[pagina - 1];
    if (!c) return null;
    const meta = rigaMeta.get(l)?.get(rigaDoc ?? '');
    if (!meta) return null;
    /* la riga con un po' di margine sopra e sotto, larga quanto le sue colonne: cosi' si legge ingrandita */
    const x = Math.max(0, (meta.x0 - 0.02) * c.width), w = Math.min(c.width - x, (meta.x1 - meta.x0 + 0.04) * c.width);
    const y = Math.max(0, (meta.y - meta.h * 1.2) * c.height), h = Math.min(c.height - y, meta.h * 3.4 * c.height);
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(w)); out.height = Math.max(1, Math.round(h));
    out.getContext('2d')!.drawImage(c, x, y, w, h, 0, 0, w, h);
    return out.toDataURL('image/jpeg', 0.8);
  }, [l, v]);
  const nomeParametro = STATI[v.parametro.stato]!.testo(v);
  const cambiato = scritto.trim() !== scrivi(v);
  return (
    <div className="pl pl-velo" role="dialog" aria-modal="true" aria-label={`Riga: ${v.nome_referto}`}>
      <div className="pl-cassetto">
        <div className="pl-maniglia" aria-hidden="true" />
        <div className="pl-alto"><span className="pl-sopratitolo pl-giallo pl-cresce">{v.da_verificare ? 'Da guardare' : 'Una riga'}</span><button className="pl-x" onClick={chiudi} aria-label="Chiudi">✕</button></div>
        <div className="pl-nome">{nomeParametro}</div>
        <div>
          <div className="pl-piccolo">Com'era sul foglio · pagina {v.da.righe[0]?.match(/^p(\d+)/)?.[1] ?? 1} · ho letto «{scrivi(v)} {v.um}»</div>
          {ritaglio ? <img className="pl-ritaglio" src={ritaglio} alt={`La riga del documento: ${v.da.testo}`} /> : <div className="pl-carta">{v.da.testo}</div>}
          {v.da_verificare && <p className="pl-piccolo pl-giallo">{v.da_verificare}</p>}
        </div>
        <section className="pl-scheda">
          <label className="pl-campo"><span>Il valore è</span><input value={scritto} onChange={(ev) => setScritto(ev.target.value)} inputMode="decimal" /><small>{v.um}</small></label>
          <div className="pl-campo"><span>Parametro</span><b className="pl-cresce">{nomeParametro}</b></div>
          <div className="pl-campo"><span>Intervallo</span><b className="pl-cresce">{rif(v).replace('rif. ', '') || '—'}</b><small>come stampato</small></div>
        </section>
        <button className={`pl-scelta ${sbagliato ? 'on' : ''}`} onClick={() => segna(!sbagliato)} aria-pressed={sbagliato}>{sbagliato ? '✓ Segnato: il parametro o l\'intervallo è sbagliato' : 'Il parametro o l\'intervallo è sbagliato'}</button>
        <div className="pl-cresce" />
        <button className="pl-grande" onClick={() => { segna(sbagliato || cambiato); prossimo(); }}>{cambiato ? 'Correzione segnata · avanti ›' : 'Giusto così · avanti ›'}</button>
      </div>
    </div>
  );
}

/* posizione delle righe, per ritagliarle dalla pagina (solo per le scansioni) */
const rigaMeta = new WeakMap<Letto, Map<string, { y: number; h: number; x0: number; x1: number }>>();
function ricordaRighe(l: Letto, doc: DocumentoLetto) {
  rigaMeta.set(l, new Map(doc.righe.map((r) => [r.id, { y: r.y, h: r.h, x0: Math.min(...r.celle.map((c) => c.x)), x1: Math.max(...r.celle.map((c) => c.x2)) }])));
}

/* ------------------------------------------------------------------ bilancio */

function Bilancio({ provati, indietro }: { provati: Provato[]; indietro: () => void }) {
  const [copiato, setCopiato] = useState(false);
  const somma = (f: (p: Provato) => number, quali = provati) => quali.reduce((s, p) => s + f(p), 0);
  const pdf = provati.filter((p) => p.fonte === 'pdf_testo'), scan = provati.filter((p) => p.fonte === 'ocr');
  /* solo conteggi: nessun nome, valore, data o testo dei documenti */
  const testo = [
    `Prova lettura · bilancio (solo conteggi)`,
    `documenti ${provati.length} · cose proposte ${somma((p) => p.proposte)} · correzioni ${somma((p) => p.correzioni)}`,
    `PDF ${pdf.length} documenti, ${somma((p) => p.correzioni, pdf)} correzioni su ${somma((p) => p.proposte, pdf)}`,
    `scansioni e foto ${scan.length} documenti, ${somma((p) => p.correzioni, scan)} correzioni su ${somma((p) => p.proposte, scan)}`,
    `tempo medio di lettura ${provati.length ? (somma((p) => p.ms) / provati.length / 1000).toFixed(1) : 0} s`,
  ].join('\n');
  return (
    <div className="pl pl-pagina">
      <div className="pl-alto"><button className="pl-indietro" onClick={indietro} aria-label="Indietro">‹</button><span className="pl-etichetta">Prova lettura</span></div>
      <h1 className="pl-titolo">Bilancio della prova</h1>
      <div className="pl-numeri">
        <div><b>{provati.length}</b><span>documenti</span></div>
        <div><b>{somma((p) => p.proposte)}</b><span>cose proposte</span></div>
        <div><b className="pl-giallo">{somma((p) => p.correzioni)}</b><span>da correggere</span></div>
      </div>
      <section className="pl-scheda">
        <div className="pl-voce"><span aria-hidden="true">📄</span><span className="pl-cresce">PDF digitali</span><b>{quanti(pdf.length, 'documento', 'documenti')} · {quanti(somma((p) => p.correzioni, pdf), 'correzione', 'correzioni')}</b></div>
        <div className="pl-voce"><span aria-hidden="true">📷</span><span className="pl-cresce">Scansioni e foto</span><b>{quanti(scan.length, 'documento', 'documenti')} · {quanti(somma((p) => p.correzioni, scan), 'correzione', 'correzioni')}</b></div>
      </section>
      <section className="pl-scheda pl-riga-info"><span className="pl-tondo pl-tondo-verde" aria-hidden="true">🔒</span>
        <div><span>Il bilancio contiene <strong>solo conteggi</strong>: nessun nome, valore o testo dei referti. Puoi incollarlo in chat per migliorare la lettura.</span></div></section>
      <div className="pl-cresce" />
      <button className="pl-grande" onClick={() => { void navigator.clipboard?.writeText(testo).then(() => setCopiato(true)); }}>{copiato ? '✓ Copiato' : 'Copia il bilancio'}</button>
      <button className="pl-link" onClick={indietro}>Prova un altro referto</button>
    </div>
  );
}
