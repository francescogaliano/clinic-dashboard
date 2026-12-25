/*
 * Il permesso della persona assistita (doc 19, blocco 1; mockup Cs0–Cs9). A schermo intero e a caratteri grandi:
 * chi decide, come dà il permesso (codice sulla sua email, firma col dito, modulo firmato), cosa legge, chi potrà
 * vedere la scheda. Dopo, un PDF leggibile con la firma (o il riquadro del codice) al suo posto.
 * Controlli sui file solo nel telefono (lettura locale, nessun servizio esterno): il risultato resta con la prova.
 */
import { usePassoPieno } from './ritorno';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { INFORMATIVA_ASSISTITO, INFORMATIVA_PER_SE, VERSIONI_CON_DELEGA, type PersonaSeguita, type Io } from '@quadro/shared';
import { ChiediEliminazione } from './Decisioni';
import { demoDisponibile } from './demo';
import { chiama, messaggio, post } from '../api';

const RUOLO: Record<string, string> = { titolare: 'Delegato: fa tutto, e può far entrare o togliere altre persone', caregiver: 'Aiuta: scrive e segna le medicine', lettore: 'Guarda: solo leggere', emergenze: 'Solo le emergenze: allergie, medicine di adesso, chi chiamare' };
const Stato = z.object({
  stato: z.string(), relazione: z.string(), da_completare: z.boolean(),
  informativa: z.object({ versione: z.string(), sha256: z.string(), sha256_rappresentante: z.string(), sha256_per_se: z.string().default('') }),
  membri: z.array(z.object({ utente_id: z.string(), nome: z.string(), email: z.string(), ruolo: z.string(), io: z.boolean().default(false) })),
  prove: z.array(z.object({ id: z.string(), prova: z.string(), firmatario: z.string(), dato: z.string(), revocato: z.string().nullable(), versione_documento: z.string(),
    testo_sha256: z.string(), documento_sha256: z.string(), allegati: z.array(z.string()), autorizzati: z.array(z.unknown()), raccolto_da_nome: z.string().nullable() }).passthrough()),
});
type Stato = z.infer<typeof Stato>;
type Chi = 'persona' | 'rappresentante' | 'se_stesso';
type Come = 'codice' | 'firma' | 'modulo';

export const statoConsenso = (personaId: string) => chiama(Stato, `/api/persone/${personaId}/consenso`);

/* ------------------------------------------------------------------ lettura locale e controlli */
const BASE = '/prova-lettura';
let ocrPronto: Promise<{ recognize: (img: unknown) => Promise<{ data: { text: string } }> }> | null = null;
const ocr = () => (ocrPronto ??= import('tesseract.js').then((t) => t.createWorker('ita', 1, {
  workerPath: `${BASE}/ocr/worker.min.js`, corePath: `${BASE}/ocr/core`, langPath: `${BASE}/ocr/lingua`, gzip: true, workerBlobURL: false,
}) as never));
async function testoDi(file: File): Promise<string> {
  if (file.type === 'application/pdf') {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = `${BASE}/pdfjs/pdf.worker.min.mjs`;
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    let t = '';
    for (let n = 1; n <= Math.min(pdf.numPages, 4); n++) t += (await (await pdf.getPage(n)).getTextContent()).items.map((x) => ('str' in x ? x.str : '')).join(' ') + '\n';
    if (t.trim().length > 40) return t;
  }
  if (!file.type.startsWith('image/')) return '';
  const img = await createImageBitmap(file);
  const scala = Math.min(1, 2400 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scala); c.height = Math.round(img.height * scala);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  const w = await ocr();
  return (await w.recognize(c)).data.text;
}
const pulito = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Cosa si trova nel testo letto: «trovato» o «non trovato» per ogni voce attesa. Mai un giudizio: solo un aiuto. */
async function controlla(file: File, attesi: Record<string, string>): Promise<Record<string, string>> {
  try {
    const t = pulito(await testoDi(file));
    if (t.length < 20) return { lettura: 'non leggibile' };
    return Object.fromEntries(Object.entries(attesi).filter(([, v]) => v).map(([k, v]) => [k, t.includes(pulito(v)) ? 'trovato' : 'non trovato']));
  } catch { return { lettura: 'non riuscita' }; }
}
async function leggibile(file: File): Promise<string | null> {
  if (file.size < 15_000) return 'Il file è molto piccolo: probabilmente non si legge';
  if (file.size > 8 * 1024 * 1024) return 'Il file è troppo grande (al massimo 8 MB)';
  if (file.type.startsWith('image/')) {
    try { const b = await createImageBitmap(file); if (Math.min(b.width, b.height) < 600) return 'La foto è troppo piccola per leggerla: rifalla più da vicino'; } catch { /* HEIC: il browser non sempre la apre */ }
  }
  return null;
}
const aDataUrl = (b: Blob) => new Promise<string>((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = ko; r.readAsDataURL(b); });

/* ------------------------------------------------------------------ il PDF leggibile */
const ascii = (s: string) => s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...').replace(/–|—/g, '-').replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
async function creaPdf(o: { titolo: string; persona: string; dichiarazione: string; autorizzati: string[]; firma?: string | null; codice?: { a: string; quando: string }; account?: { a: string; quando: string }; raccolto: string;
  versione: string; sha: string; id?: string; vuoto?: boolean; modello?: 'A' | 'B'; testo?: typeof INFORMATIVA_ASSISTITO | typeof INFORMATIVA_PER_SE }): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica), fb = await doc.embedFont(StandardFonts.HelveticaBold);
  let pag = doc.addPage([595, 842]);
  let y = 790;
  const scrivi = (t: string, o2: { b?: boolean; s?: number; spazio?: number } = {}) => {
    const s = o2.s ?? 10.5, font = o2.b ? fb : f;
    const parole = ascii(t).split(' ');
    let riga = '';
    const righe: string[] = [];
    for (const p of parole) { const prova = riga ? `${riga} ${p}` : p; if (font.widthOfTextAtSize(prova, s) > 495) { righe.push(riga); riga = p; } else riga = prova; }
    if (riga) righe.push(riga);
    for (const r of righe) { if (y < 70) { pag = doc.addPage([595, 842]); y = 790; } pag.drawText(r, { x: 50, y, size: s, font }); y -= s * 1.45; }
    y -= o2.spazio ?? 6;
  };
  const i = o.testo ?? INFORMATIVA_ASSISTITO;
  scrivi(o.titolo, { b: true, s: 15, spazio: 10 });
  scrivi(`${i.titolo} ${i.apertura}`, { b: false });
  for (const x of i.sezioni) { scrivi(x.titolo, { b: true, s: 12, spazio: 3 }); for (const [a, b] of x.punti) scrivi(`${a} ${b}`); }
  scrivi(i.chiusura, { spazio: 14 });
  scrivi(`Persona: ${o.persona}`, { b: true });
  scrivi(o.dichiarazione, { spazio: 10 });
  scrivi('Persone autorizzate a vedere e aggiornare la scheda:', { b: true, spazio: 2 });
  for (const a of o.autorizzati) scrivi(`- ${a}`, { spazio: 1 });
  y -= 12;
  if (y < 200) { pag = doc.addPage([595, 842]); y = 790; }
  scrivi(`Luogo e data: ${o.vuoto ? '______________________________' : (o.codice ?? o.account)?.quando ?? new Date().toLocaleString('it-IT')}`, { spazio: 10 });
  /* il riquadro firma: la firma col dito al suo posto, oppure il codice */
  const h = 90;
  pag.drawRectangle({ x: 50, y: y - h, width: 300, height: h, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.8 });
  pag.drawText('Firma', { x: 56, y: y - 12, size: 8.5, font: f, color: rgb(0.4, 0.4, 0.4) });
  if (o.firma) {
    const img = await doc.embedPng(o.firma);
    const sc = Math.min(280 / img.width, (h - 20) / img.height);
    pag.drawImage(img, { x: 60, y: y - h + 6, width: img.width * sc, height: img.height * sc });
  } else if (o.codice) {
    pag.drawText(ascii('Firmato elettronicamente con codice'), { x: 60, y: y - 32, size: 11, font: fb });
    pag.drawText(ascii(`inviato a ${o.codice.a}`), { x: 60, y: y - 50, size: 9.5, font: f });
    pag.drawText(ascii(`confermato il ${o.codice.quando}`), { x: 60, y: y - 64, size: 9.5, font: f });
  }
  if (o.account) {
    pag.drawText(ascii('Consenso dato con una spunta, dal proprio account'), { x: 60, y: y - 32, size: 11, font: fb });
    pag.drawText(ascii(o.account.a), { x: 60, y: y - 50, size: 9.5, font: f });
    pag.drawText(ascii(`il ${o.account.quando}`), { x: 60, y: y - 64, size: 9.5, font: f });
  }
  y -= h + 18;
  scrivi(`Raccolto da: ${o.raccolto}`, { s: 9 });
  scrivi(`Versione dell'informativa: ${o.versione} - impronta SHA-256 del testo: ${o.sha}`, { s: 8 });
  if (o.id) scrivi(`Consenso n. ${o.id} - Quadro Clinico`, { s: 8 });
  if (o.vuoto) scrivi(`Il modulo firmato va fotografato o caricato nell'app, in «Il permesso» della persona.`, { s: 8.5 });
  return doc.save();
}
const scarica = (byte: Uint8Array, nome: string) => {
  const u = URL.createObjectURL(new Blob([byte.slice().buffer], { type: 'application/pdf' }));
  const a = document.createElement('a'); a.href = u; a.download = nome; a.click(); setTimeout(() => URL.revokeObjectURL(u), 4000);
};

/* ------------------------------------------------------------------ pezzi */
function Riga({ ico, t, s, on, onClick, rosso }: { ico: string; t: string; s?: string; on?: boolean; onClick: () => void; rosso?: boolean }) {
  return <button type="button" className={`cs-r${on ? ' on' : ''}${rosso ? ' rosso' : ''}`} aria-pressed={on} onClick={onClick}>
    <span className="cs-r-ico" aria-hidden="true">{ico}</span><span className="cs-r-t"><b>{t}</b>{s && <small>{s}</small>}</span><span className="cs-r-v" aria-hidden="true">{on ? '✓' : '›'}</span></button>;
}
function Firma({ metti }: { metti: (png: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const giu = useRef(false), vuota = useRef(true);
  useEffect(() => {
    const c = ref.current!; const r = c.getBoundingClientRect();
    c.width = r.width * 2; c.height = r.height * 2;
    const x = c.getContext('2d')!; x.lineWidth = 5; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#111';
  }, []);
  const pos = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return [(e.clientX - r.left) * 2, (e.clientY - r.top) * 2] as const; };
  return <div className="cs-firma">
    <canvas ref={ref} aria-label="Spazio per la firma" style={{ touchAction: 'none' }}
      onPointerDown={(e) => { giu.current = true; ref.current!.setPointerCapture(e.pointerId); const [a, b] = pos(e); const x = ref.current!.getContext('2d')!; x.beginPath(); x.moveTo(a, b); }}
      onPointerMove={(e) => { if (!giu.current) return; const [a, b] = pos(e); const x = ref.current!.getContext('2d')!; x.lineTo(a, b); x.stroke(); vuota.current = false; }}
      onPointerUp={() => { giu.current = false; metti(vuota.current ? null : ref.current!.toDataURL('image/png')); }} />
    <button type="button" className="tf-link" onClick={() => { const c = ref.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height); vuota.current = true; metti(null); }}>cancella</button>
  </div>;
}

/* ------------------------------------------------------------------ la propria scheda (0067) */
/** Chi segue sé stesso: una schermata, una spunta. È già entrato con la sua email, quindi niente codice e niente ricevuta per posta. */
export function MioPermesso({ persona, chiudi, fatto }: { persona: { id: string; nome: string; cognome: string }; chiudi: () => void; fatto: () => Promise<void> }) {
  const [s, setS] = useState<Stato | null>(null);
  const [errore, setErrore] = useState('');
  const [grande, setGrande] = useState(false);
  const [si, setSi] = useState(false);
  const [invio, setInvio] = useState(false);
  useEffect(() => { statoConsenso(persona.id).then(setS).catch((x) => setErrore(messaggio(x))); }, [persona.id]);
  const i = INFORMATIVA_PER_SE, tutto = `${persona.nome} ${persona.cognome}`.trim();
  const altri = (s?.membri ?? []).filter((m) => !m.io);
  const attiva = async () => {
    if (!s) return;
    setErrore(''); setInvio(true);
    try {
      const r = await chiama(z.object({ id: z.string() }).passthrough(), `/api/persone/${persona.id}/consenso/mio`, post({ versione: i.versione, acconsento: true, autorizzati: s.membri.map((m) => ({ utente_id: m.utente_id, ruolo: m.ruolo })) }));
      /* il PDF si conserva con la prova: se non riesce, il consenso vale lo stesso */
      try {
        const io = s.membri.find((m) => m.io), chi = io ? `${io.nome || tutto} (${io.email})` : tutto;
        const byte = await creaPdf({ titolo: `Consenso ai dati sulla salute - ${tutto}`, persona: tutto, dichiarazione: i.dichiarazione, autorizzati: s.membri.map((m) => `${m.nome || m.email} (${m.email}) - ${RUOLO[m.ruolo]?.split(':')[0] ?? m.ruolo}`),
          raccolto: `${chi}, per sé`, versione: i.versione, sha: s.informativa.sha256_per_se, testo: i, id: r.id, account: { a: io?.email ?? '', quando: new Date().toLocaleString('it-IT') } });
        await chiama(z.unknown(), `/api/persone/${persona.id}/consenso/${r.id}/documento`, post({ pdf: await aDataUrl(new Blob([byte.slice().buffer], { type: 'application/pdf' })) }));
      } catch { /* resta la prova registrata */ }
      await fatto();
    } catch (x) { setErrore(messaggio(x)); setInvio(false); }
  };
  return <div className={`cs-ov${grande ? ' grande' : ''}`} role="dialog" aria-modal="true" aria-label="La tua scheda">
    <div className="cs-f">
      <div className="cs-testa"><small>La tua scheda</small><button type="button" className="tf-link" onClick={() => setGrande(!grande)} aria-pressed={grande}>Aa+</button>
        <button type="button" className="icon" onClick={chiudi} aria-label="chiudi">✕</button></div>
      <h2 className="cs-tit">Ultimo passo: il tuo consenso</h2>
      <p className="cs-sotto">{i.titolo} Per conservarli qui serve un sì a parte.</p>
      <div className="cs-corpo"><div className="cs-leggi">
        <p>{i.apertura}</p>
        {i.sezioni.map((x) => <section key={x.titolo}><h3>{x.titolo}</h3>{x.punti.map(([a, b]) => <p key={a}><b>{a}</b> {b}</p>)}</section>)}
        <p className="cs-nota">{i.chiusura}</p>
      </div></div>
      {s && <p className="cs-nota">{altri.length ? `La vedono anche: ${altri.map((m) => m.nome || m.email).join(', ')}. Puoi togliere chiunque da «Chi la vede».` : 'Per ora la vedi solo tu. Decidi dopo se far entrare qualcuno.'}</p>}
      <label className="cs-check"><input type="checkbox" checked={si} onChange={(e) => setSi(e.target.checked)} /><span><b>Acconsento a conservare qui i miei dati sulla salute.</b><small>{i.dichiarazione}</small></span></label>
      {errore && <p className="im-err" role="alert">{errore}</p>}
      <div className="cs-piede"><button type="button" className="cs-cta verde" disabled={invio || !si || !s} onClick={() => void attiva()}>{invio ? 'Salvo…' : 'Attiva la mia scheda'}</button></div>
    </div>
  </div>;
}

/* ------------------------------------------------------------------ il percorso */
export function Permesso(p: Parameters<typeof PermessoDiAltri>[0]) {
  return p.persona.mia ? <MioPermesso persona={p.persona} chiudi={p.chiudi} fatto={async () => { await p.fatto(); p.chiudi(); }} /> : <PermessoDiAltri {...p} />;
}
function PermessoDiAltri({ persona, io, chiudi, fatto }: { persona: PersonaSeguita; io: Io; chiudi: () => void; fatto: () => Promise<void> }) {
  const nome = persona.nome;
  const tutto = `${persona.nome} ${persona.cognome}`.trim();
  const [s, setS] = useState<Stato | null>(null);
  const [errore, setErrore] = useState('');
  const [passo, setPasso] = useState<'chi' | 'come' | 'leggi' | 'chivede' | 'codice' | 'firma' | 'modulo' | 'fatto'>('chi');
  const [chi, setChi] = useState<Chi>(persona.relazione === 'io' ? 'se_stesso' : persona.base_giuridica === 'rappresentante_legale' && !persona.maggiorenne_dal ? 'rappresentante' : 'persona');
  const diciotto = Boolean(persona.maggiorenne_dal);
  const [come, setCome] = useState<Come>('codice');
  const [grande, setGrande] = useState(false);
  const [aut, setAut] = useState<Record<string, boolean>>({ [io.id]: true });
  const [email, setEmail] = useState(persona.relazione === 'io' ? io.email : '');
  const [codice, setCodice] = useState('');
  const [avvisi, setAvvisi] = useState(false);
  const [firma, setFirma] = useState<string | null>(null);
  const [docId, setDocId] = useState<File | null>(null);
  const [modulo, setModulo] = useState<File | null>(null);
  const [provv, setProvv] = useState<File | null>(null);
  const [estremi, setEstremi] = useState('');
  const [genitore, setGenitore] = useState(false);
  const [presente, setPresente] = useState(false);
  const [firmato, setFirmato] = useState(false);
  const [controlli, setControlli] = useState<Record<string, string>>({});
  const [invio, setInvio] = useState(false);
  const [pdf, setPdf] = useState<Uint8Array | null>(null);
  useEffect(() => { statoConsenso(persona.id).then((x) => { setS(x); setAut(Object.fromEntries(x.membri.map((m) => [m.utente_id, true]))); }).catch((x) => setErrore(messaggio(x))); }, [persona.id]);
  useEffect(() => { if (persona.relazione === 'io') { setPasso('leggi'); setCome('codice'); } }, [persona.relazione]);
  const autorizzati = () => (s?.membri ?? []).filter((m) => aut[m.utente_id]).map((m) => ({ utente_id: m.utente_id, ruolo: m.ruolo }));
  const nomiAut = () => (s?.membri ?? []).filter((m) => aut[m.utente_id]).map((m) => `${m.nome || m.email} (${m.email}) - ${RUOLO[m.ruolo]?.split(':')[0] ?? m.ruolo}`);
  /** Il permesso indica tutti quelli che vedono la scheda: chi si toglie qui perde prima l'accesso. */
  const togliEsclusi = async () => {
    for (const m of (s?.membri ?? []).filter((y) => !aut[y.utente_id])) await chiama(z.unknown(), `/api/persone/${persona.id}/accessi/${m.utente_id}`, { method: 'DELETE', body: '{}' });
    if ((s?.membri ?? []).some((y) => !aut[y.utente_id])) setS(await statoConsenso(persona.id));
  };
  const versione = INFORMATIVA_ASSISTITO.versione;
  const rapp = chi === 'rappresentante';
  const esegui = async (f: () => Promise<void>) => { setErrore(''); setInvio(true); try { await f(); } catch (x) { setErrore(messaggio(x)); } finally { setInvio(false); } };
  const Prove = z.object({ id: z.string().optional(), prove: z.array(z.object({ id: z.string(), dato: z.string(), prova: z.string() }).passthrough()) }).passthrough();
  /** Dopo il consenso: il PDF leggibile, salvato con la prova (una volta sola) e da scaricare. */
  const documento = async (id: string, extra: { firma?: string | null; codice?: { a: string; quando: string } }) => {
    const byte = await creaPdf({ titolo: `Consenso della persona assistita - ${tutto}`, persona: tutto, dichiarazione: INFORMATIVA_ASSISTITO.dichiarazione, autorizzati: nomiAut(),
      raccolto: `${io.nome || io.email}${come === 'firma' ? `, con ${nome} presente` : ''}`, versione, sha: s!.informativa.sha256, id, ...extra });
    setPdf(byte);
    await chiama(z.unknown(), `/api/persone/${persona.id}/consenso/${id}/documento`, post({ pdf: await aDataUrl(new Blob([byte.slice().buffer], { type: 'application/pdf' })) })).catch(() => undefined);
  };

  /* «indietro» (la freccia, il tasto o il gesto del telefono): il passo prima; dal primo si esce */
  const fatti = useRef<(typeof passo)[]>([]);
  if (fatti.current.at(-1) !== passo) fatti.current = fatti.current.includes(passo) ? fatti.current.slice(0, fatti.current.indexOf(passo) + 1) : [...fatti.current, passo];
  const primaDi = passo === 'fatto' ? undefined : fatti.current.at(-2);
  const torna = () => { if (!primaDi) return false; setErrore(''); setPasso(primaDi); return true; };
  usePassoPieno(torna);

  const scheda = (titolo: string, sotto: string | null, corpo: ReactNode, piede?: ReactNode) => (
    <div className={`cs-ov${grande ? ' grande' : ''}`} role="dialog" aria-modal="true" aria-label={titolo}>
      <div className="cs-f">
        <div className="cs-testa">{primaDi && <button type="button" className="icon m-indietro" onClick={torna} aria-label="indietro di un passo">‹</button>}<small>Il permesso di {nome}</small><button type="button" className="tf-link" onClick={() => setGrande(!grande)} aria-pressed={grande}>Aa+</button>
          <button type="button" className="icon" onClick={chiudi} aria-label="chiudi">✕</button></div>
        <h2 className="cs-tit">{titolo}</h2>
        {sotto && <p className="cs-sotto">{sotto}</p>}
        <div className="cs-corpo">{corpo}</div>
        {errore && <p className="im-err" role="alert">{errore}</p>}
        {piede && <div className="cs-piede">{piede}</div>}
      </div>
    </div>
  );
  if (!s) return scheda('Un momento…', errore || null, null);

  if (passo === 'chi') return scheda(`Chi decide per ${nome}?`, 'Il permesso lo dà la persona, oppure chi la rappresenta per legge.', <>
    <Riga ico="🙂" t={`${nome}, da sé`} s="può leggere e decidere" on={chi === 'persona'} onClick={() => setChi('persona')} />
    {diciotto ? <p className="cs-nota">{nome} ha compiuto 18 anni: il permesso ora lo dà {persona.sesso === 'F' ? 'lei' : 'lui'}, non più un genitore.</p> : <Riga ico="⚖️" t="Un rappresentante legale" s="tutore, amministratore di sostegno con poteri sulla salute, genitore di un minore" on={chi === 'rappresentante'} onClick={() => setChi('rappresentante')} />}
    <p className="cs-nota">Se {nome} non può più decidere e non ha un rappresentante legale, la scheda non si può attivare. Si può chiedere al giudice tutelare la nomina di un amministratore di sostegno.</p>
  </>, <button type="button" className="cs-cta" onClick={() => { if (rapp) { setCome('modulo'); setPasso('modulo'); } else setPasso('come'); }}>Avanti</button>);

  if (passo === 'come') return scheda(`Come dà il permesso ${nome}?`, 'Scegli il modo più comodo.', <>
    <Riga ico="📧" t="Con un codice sulla sua email" s={`${nome} legge qui, sul tuo telefono, e conferma col codice che riceve`} on={come === 'codice'} onClick={() => setCome('codice')} />
    <Riga ico="✍️" t="Firmando col dito, qui con te" s="per chi non ha email: firma e foto di un documento" on={come === 'firma'} onClick={() => setCome('firma')} />
    <Riga ico="📄" t="Con il modulo firmato" s="stampi il Modulo A, lo firma, lo fotografi" on={come === 'modulo'} onClick={() => setCome('modulo')} />
  </>, <><button type="button" className="pm-indietro" onClick={() => setPasso('chi')}>Indietro</button>
    <button type="button" className="cs-cta" onClick={() => setPasso(come === 'modulo' ? 'modulo' : 'leggi')}>Avanti</button></>);

  if (passo === 'leggi') {
    const i = INFORMATIVA_ASSISTITO;
    return scheda(chi === 'se_stesso' ? 'La tua scheda: cosa succede' : `${nome}, ${io.nome || 'un tuo familiare'} vuole tenere in ordine le informazioni sulla tua salute`, chi === 'se_stesso' ? null : 'Prima ti chiediamo il permesso. Leggi con calma.', <div className="cs-leggi">
      <p>{i.titolo} {i.apertura}</p>
      {i.sezioni.map((x) => <section key={x.titolo}><h3>{x.titolo}</h3>{x.punti.map(([a, b]) => <p key={a}><b>{a}</b> {b}</p>)}</section>)}
      <p className="cs-nota">{i.chiusura}</p>
    </div>, <><button type="button" className="pm-indietro" onClick={() => setPasso(chi === 'se_stesso' ? 'leggi' : 'come')}>Indietro</button>
      <button type="button" className="cs-cta" onClick={() => setPasso('chivede')}>Ho letto: avanti</button></>);
  }

  if (passo === 'chivede') return scheda(chi === 'se_stesso' ? 'Chi può vedere la tua scheda?' : `${nome}, chi può vedere e aggiornare la tua scheda?`, 'Chi è delegato può far entrare altre persone che ti aiutano, e toglierle. Se togli la spunta a qualcuno, non la vede più.', <>
    {s.membri.map((m) => <Riga key={m.utente_id} ico="👤" t={m.nome || m.email} s={`${m.email} · ${RUOLO[m.ruolo] ?? m.ruolo}${m.utente_id === io.id ? ' · raccoglie il permesso' : ''}`}
      on={Boolean(aut[m.utente_id])} onClick={() => { if (m.utente_id !== io.id) setAut({ ...aut, [m.utente_id]: !aut[m.utente_id] }); }} />)}
    {come === 'codice' && <>
      <p className="cs-eti">{chi === 'se_stesso' ? 'La tua email, per il codice' : `L’email di ${nome}, per il codice`}</p>
      <input className="cs-campo" type="email" inputMode="email" value={email} readOnly={chi === 'se_stesso'} onChange={(e) => setEmail(e.target.value)} placeholder="nome@esempio.it" />
      <p className="cs-nota">{chi === 'se_stesso' ? 'Il codice arriva alla tua email.' : `Il codice arriva a ${nome}, non a te. Vale 10 minuti.`}</p>
      {chi !== 'se_stesso' && <Riga ico="🔔" t="Avvisami per email quando entra qualcuno" s="facoltativo: solo per questo conserviamo la tua email" on={avvisi} onClick={() => setAvvisi(!avvisi)} />}
    </>}
  </>, <><button type="button" className="pm-indietro" onClick={() => setPasso('leggi')}>Indietro</button>
    <button type="button" className="cs-cta" disabled={invio} onClick={() => {
      if (come === 'firma') { setPasso('firma'); return; }
      void esegui(async () => {
        await togliEsclusi();
        await chiama(z.unknown(), `/api/persone/${persona.id}/consenso/codice`, post({ avvisi, email, firmatario: chi === 'se_stesso' ? 'se_stesso' : 'persona', versione, autorizzati: autorizzati() }));
        setPasso('codice');
      });
    }}>{come === 'firma' ? 'Avanti: la firma' : invio ? 'Invio…' : 'Mandami il codice'}</button></>);

  if (passo === 'codice') return scheda('Scrivi il codice che hai ricevuto', `a ${email.replace(/^(.).*@/, '$1•••@')}`, <>
    <input className="cs-codice" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codice} onChange={(e) => setCodice(e.target.value.replace(/\D/g, ''))} aria-label="Codice di 6 cifre" />
    <div className="cs-ok">Confermando dai il permesso per la tua scheda, alle persone scelte. Ti mandiamo una ricevuta per email: cosa hai accettato, quando, come revocare. Senza dati sulla salute.</div>
  </>, <><button type="button" className="pm-indietro" onClick={() => setPasso('chivede')}>Non ho ricevuto niente</button>
    <button type="button" className="cs-cta verde" disabled={invio || codice.length !== 6} onClick={() => void esegui(async () => {
      const r = await chiama(Prove, `/api/persone/${persona.id}/consenso/conferma`, post({ email, codice }));
      /* nel documento l'email intera: è la prova di dove è arrivato il codice (i puntini non esistono nel font del PDF) */
      await documento(r.id!, { codice: { a: email.trim(), quando: new Date().toLocaleString('it-IT') } });
      await fatto(); setPasso('fatto');
    })}>{invio ? 'Salvo…' : 'Do il permesso'}</button></>);

  if (passo === 'firma') return scheda(`${nome}, firma qui col dito`, 'Dopo aver letto e scelto chi può vedere la scheda.', <>
    <Firma metti={setFirma} />
    <p className="cs-eti">E una foto del suo documento d’identità</p>
    <label className="cs-file"><input type="file" accept="image/*,application/pdf" capture="environment" onChange={async (e) => {
      const f = e.target.files?.[0] ?? null; setDocId(f); setControlli({}); if (!f) return;
      const p = await leggibile(f); if (p) { setErrore(p); return; } setErrore('');
      setControlli(await controlla(f, { nome: persona.nome, cognome: persona.cognome, nato: persona.nato ? persona.nato.split('-').reverse().join('/') : '' }));
    }} />{docId ? `📷 ${docId.name}` : '📷 Fotografa la carta d’identità'}</label>
    {Object.keys(controlli).length > 0 && <ControlliVisti c={controlli} />}
    <label className="cs-check"><input type="checkbox" checked={presente} onChange={(e) => setPresente(e.target.checked)} /> {nome} era qui con me e ha firmato {persona.sesso === 'F' ? 'lei' : 'lui'}</label>
  </>, <><button type="button" className="pm-indietro" onClick={() => setPasso('chivede')}>Indietro</button>
    <button type="button" className="cs-cta verde" disabled={invio || !firma || !docId || !presente} onClick={() => void esegui(async () => {
      await togliEsclusi();
      const r = await chiama(Prove, `/api/persone/${persona.id}/consenso/firma`, post({ versione, autorizzati: autorizzati(), firma, documento: await aDataUrl(docId!),
        controlli: { ...controlli, persona_presente: presente } }));
      await documento(r.id!, { firma });
      await fatto(); setPasso('fatto');
    })}>{invio ? 'Salvo…' : 'Salva il permesso'}</button></>);

  if (passo === 'modulo') {
    const modello = rapp ? 'B' : 'A';
    return scheda(`Il Modulo ${modello} firmato`, rapp ? 'Per tutore, amministratore di sostegno o genitore: con gli estremi della nomina.' : `${nome} lo firma a penna; poi lo fotografi o lo carichi.`, <>
      <Riga ico="🖨️" t={`Scarica e stampa il Modulo ${modello}`} s="con il testo dell’informativa e il nome già scritto" onClick={() => void esegui(async () => {
        scarica(await creaPdf({ titolo: `Modulo ${modello} - Consenso ${rapp ? 'del rappresentante legale' : 'della persona assistita'}`, persona: tutto,
          dichiarazione: rapp ? INFORMATIVA_ASSISTITO.dichiarazioneRappresentante : INFORMATIVA_ASSISTITO.dichiarazione, autorizzati: nomiAut(), raccolto: io.nome || io.email,
          versione, sha: rapp ? s.informativa.sha256_rappresentante : s.informativa.sha256, vuoto: true, modello }), `Modulo-${modello}.pdf`);
      })} />
      <label className="cs-file"><input type="file" accept="image/*,application/pdf" capture="environment" onChange={async (e) => {
        const f = e.target.files?.[0] ?? null; setModulo(f); setControlli({}); if (!f) return;
        const p = await leggibile(f); if (p) { setErrore(p); return; } setErrore('');
        setControlli(await controlla(f, { modello: `Modulo ${modello}`, versione, nome: persona.nome, cognome: persona.cognome }));
      }} />{modulo ? `📄 ${modulo.name}` : '📷 Fotografa o carica il modulo firmato'}</label>
      {Object.keys(controlli).length > 0 && <ControlliVisti c={controlli} />}
      <p className="cs-eti">Chi è indicato nel modulo</p>
      {s.membri.map((m) => <Riga key={m.utente_id} ico="👤" t={m.nome || m.email} s={RUOLO[m.ruolo] ?? m.ruolo} on={Boolean(aut[m.utente_id])}
        onClick={() => { if (m.utente_id !== io.id) setAut({ ...aut, [m.utente_id]: !aut[m.utente_id] }); }} />)}
      {rapp && <>
        <label className="cs-check"><input type="checkbox" checked={genitore} onChange={(e) => setGenitore(e.target.checked)} /> Sono il genitore di un minore (non serve il provvedimento)</label>
        {!genitore && <>
          <p className="cs-eti">Estremi della nomina</p>
          <input className="cs-campo" value={estremi} onChange={(e) => setEstremi(e.target.value)} placeholder="Tribunale di …, n. …, del …" />
          <label className="cs-file"><input type="file" accept="image/*,application/pdf" onChange={(e) => setProvv(e.target.files?.[0] ?? null)} />{provv ? `📄 ${provv.name}` : '📎 La copia del provvedimento'}</label>
        </>}
      </>}
      <label className="cs-check"><input type="checkbox" checked={firmato} onChange={(e) => setFirmato(e.target.checked)} /> Il modulo è compilato e firmato {rapp ? 'dal rappresentante' : `da ${nome}`}</label>
    </>, <><button type="button" className="pm-indietro" onClick={() => setPasso(rapp ? 'chi' : 'come')}>Indietro</button>
      <button type="button" className="cs-cta verde" disabled={invio || !modulo || !firmato || (rapp && !genitore && (!provv || estremi.trim().length < 5))} onClick={() => void esegui(async () => {
        await togliEsclusi();
        await chiama(Prove, `/api/persone/${persona.id}/consenso/modulo`, post({ versione, autorizzati: autorizzati(), modello, modulo: await aDataUrl(modulo!), estremi, genitore,
          ...(provv ? { provvedimento: await aDataUrl(provv) } : {}), controlli: { ...controlli, firmato } }));
        await fatto(); setPasso('fatto');
      })}>{invio ? 'Salvo…' : 'Salva il permesso'}</button></>);
  }

  return scheda('Fatto: la scheda è attiva', `Il permesso di ${nome} è registrato, con la sua prova. Lo trovi in «Il permesso» della scheda.`, <>
    <div className="cs-ok">✅ Ora si possono scrivere visite, esami, medicine e documenti.</div>
    {pdf && <Riga ico="⬇️" t="Scarica il documento firmato" s="PDF, con la firma al suo posto" onClick={() => scarica(pdf, `Consenso-${tutto.replace(/\s+/g, '-')}.pdf`)} />}
  </>, <button type="button" className="cs-cta" onClick={chiudi}>Chiudi</button>);
}

function ControlliVisti({ c }: { c: Record<string, string> }) {
  const voci = Object.entries(c);
  const male = voci.some(([, v]) => v !== 'trovato');
  return <div className={`cs-controlli${male ? ' male' : ''}`}>
    <b>{male ? 'Qualcosa non torna: controlla il file' : 'Letto: torna tutto'}</b>
    {voci.map(([k, v]) => <span key={k}>{v === 'trovato' ? '✓' : '⚠'} {k}: {v}</span>)}
    <small>La lettura automatica può sbagliare: se sei sicuro, puoi andare avanti. L’esito resta con la prova.</small>
  </div>;
}

const giornoIt = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
/** L'avviso in cima al quadro: scheda in bozza, oppure consenso da completare (schede di prima). */
export function AvvisoPermesso({ persona, apri, fatto }: { persona: PersonaSeguita; apri: () => void; fatto?: () => Promise<void> }) {
  const [invio, setInvio] = useState(false);
  const diciotto = persona.maggiorenne_dal;
  if (persona.stato !== 'bozza' && !persona.consenso_da_completare && !diciotto) return null;
  const bozza = persona.stato === 'bozza' && !diciotto;
  /* solo su dev e staging (20/12/2026): il permesso si segna come dato, con un consenso «dimostrativo», per provare il resto */
  const segnaFatto = async () => {
    setInvio(true);
    try { await chiama(z.unknown(), `/api/persone/${persona.id}/consenso/dimostrativo`, post()); await fatto?.(); } finally { setInvio(false); }
  };
  if (persona.mia) return <div className={`cs-avviso${bozza ? '' : ' completare'}`}>
    <b>🙂 Completa la tua scheda</b>
    <span>{bozza ? 'Manca solo il tuo consenso. Finché non c’è, puoi scrivere solo i dati anagrafici.' : 'La scheda resta com’è. Serve solo il tuo consenso, con una spunta.'}</span>
    <button type="button" className="cs-cta" onClick={apri}>Continua</button>
  </div>;
  return <div className={`cs-avviso${bozza ? '' : ' completare'}`}>
    <b>{diciotto ? `🎂 ${persona.nome} ha compiuto 18 anni` : bozza ? `✍️ Manca il permesso di ${persona.nome}` : '⚠️ Consenso da completare'}</b>
    <span>{diciotto ? `Dal ${giornoIt(diciotto)} decide ${persona.sesso === 'F' ? 'lei' : 'lui'}: serve il suo permesso. Finché non arriva, chi segue già la scheda continua, ma non entra nessun altro.`
      : bozza ? 'Finché non c’è, la scheda è in bozza: puoi scrivere solo i dati anagrafici.' : `La scheda resta com’è; serve solo raccogliere il permesso di ${persona.nome} con la sua prova.`}</span>
    {persona.ruolo === 'titolare' ? <button type="button" className="cs-cta" onClick={apri}>Chiedi il permesso</button> : <small>Lo chiede un delegato della scheda.</small>}
    {persona.ruolo === 'titolare' && fatto && demoDisponibile() && <button type="button" className="cs-prova" disabled={invio} onClick={() => void segnaFatto()}>{invio ? 'Segno…' : '🧪 Segna come fatto (solo prova)'}</button>}
  </div>;
}

/* ------------------------------------------------------------------ «Il permesso» di una persona (mockup Cs9) */
const METODO: Record<string, string> = { account: 'con una spunta, dal tuo account', otp_email: 'con il codice sulla sua email', firma_grafica: 'con la firma col dito', modulo_caricato: 'con il modulo firmato', dimostrativo: 'profilo dimostrativo (dati inventati)' };
const FIRMATARIO: Record<string, string> = { persona: 'dalla persona', rappresentante: 'dal rappresentante legale', se_stesso: 'da te, per la tua scheda' };
export function PermessoScheda({ persona, io, fatto, togli }: { persona: PersonaSeguita; io: Io; fatto: () => Promise<void>; togli: () => void }) {
  const [s, setS] = useState<Stato | null>(null);
  const [errore, setErrore] = useState('');
  const [chiedi, setChiedi] = useState(false);
  const [revoca, setRevoca] = useState('');
  const carica = () => statoConsenso(persona.id).then(setS).catch((x) => setErrore(messaggio(x)));
  useEffect(() => { void carica(); }, [persona.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (errore) return <p className="acc-err">{errore}</p>;
  if (!s) return <p className="acc-sub">Carico…</p>;
  const valida = s.prove.find((x) => !x.revocato);
  const nomeMembro = (id: string) => { const m = s.membri.find((x) => x.utente_id === id); return m ? m.nome || m.email : 'una persona che non vede più la scheda'; };
  return <>
    {valida ? <div className="cs-ok"><b>✅ Permesso dato {FIRMATARIO[valida.firmatario] ?? ''}</b><br />
      <small>{METODO[valida.prova] ?? valida.prova} · {new Date(valida.dato).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })} · informativa {valida.versione_documento}
        {valida.raccolto_da_nome ? ` · raccolto da ${valida.raccolto_da_nome}` : ''}</small></div>
      : <AvvisoPermesso persona={{ ...persona, stato: s.stato as 'bozza' | 'attiva', consenso_da_completare: s.stato === 'attiva' }} apri={() => setChiedi(true)} />}
    {valida && persona.ruolo === 'titolare' && !persona.mia && valida.firmatario !== 'rappresentante' && !VERSIONI_CON_DELEGA.includes(valida.versione_documento) && <div className="cs-avviso completare"><b>🔄 Il permesso si può aggiornare</b>
      <span>Quello di {persona.nome} resta valido per chi vede già la scheda. Per far entrare altre persone serve il testo nuovo, che dice che i delegati possono farlo. Si chiede una volta sola.</span>
      <button type="button" className="cs-cta" onClick={() => setChiedi(true)}>Chiedi il permesso aggiornato</button></div>}
    {valida && <>
      <p className="ges-sez">Chi può vedere la scheda, come ha scelto {persona.nome}</p>
      <div className="ges-righe">{(valida.autorizzati as { utente_id: string; ruolo: string }[]).map((a) => (
        <div key={a.utente_id} className="ges-riga"><span className="ges-ico" aria-hidden="true">👤</span><span className="ges-t"><b>{nomeMembro(a.utente_id)}</b><span>{RUOLO[a.ruolo] ?? a.ruolo}</span></span></div>))}</div>
      <p className="ges-sez">Documenti della prova</p>
      <div className="ges-righe">
        {valida.allegati.length ? valida.allegati.map((id, i) => (
          <a key={id} className="ges-riga" href={`/api/allegati/${id}?vedi=1`} target="_blank" rel="noopener"><span className="ges-ico" aria-hidden="true">📄</span>
            <span className="ges-t"><b>{valida.prova === 'firma_grafica' ? ['Firma', 'Documento d’identità', 'Consenso firmato (PDF)'][i] ?? 'Documento' : valida.prova === 'modulo_caricato' ? ['Modulo firmato', 'Provvedimento di nomina'][i] ?? 'Documento' : 'Consenso firmato (PDF)'}</b><span>si apre in una nuova scheda</span></span></a>))
          : <p className="ges-vuoto">{valida.prova === 'otp_email' ? 'Nessun documento: la prova è il codice confermato, registrato qui.' : 'Nessun documento.'}</p>}
      </div>
      <p className="ges-nota">Impronta del testo letto (SHA-256): <code>{valida.testo_sha256.slice(0, 16)}…</code>{valida.documento_sha256 && <> · del documento: <code>{valida.documento_sha256.slice(0, 16)}…</code></>}</p>
    </>}
    <p className="ges-sez">Cambiare idea</p>
    <div className="ges-righe">
      <button type="button" className="ges-riga" onClick={togli}><span className="ges-ico" aria-hidden="true">➖</span><span className="ges-t"><b>Togli una persona</b><span>non vedrà più la scheda: da «chi la vede»</span></span></button>
      <button type="button" className="ges-riga" onClick={() => setRevoca('si')}><span className="ges-ico" aria-hidden="true">🗑️</span><span className="ges-t"><b>Revoca il permesso</b><span>si cancella tutta la scheda: visite, medicine, documenti e file. Si chiede come per eliminarla: un altro delegato conferma, poi 7 giorni per ripensarci.</span></span><span aria-hidden="true">›</span></button>
    </div>
    {revoca && <ChiediEliminazione persona={persona} io={io} chiudi={() => setRevoca('')} fatto={fatto} />}
    {chiedi && <Permesso persona={persona} io={io} chiudi={() => setChiedi(false)} fatto={async () => { await fatto(); await carica(); }} />}
  </>;
}
