/*
 * Persone e aiutanti, «per persona»: chi segui, chi ti aiuta con ciascuna, la sua scheda, il tuo account.
 * Niente «spazi» ne' «famiglie» a vista: ogni persona ha il suo gruppo (spazio) e basta.
 * Nel codice e nell'API il ruolo resta «titolare»; a vista e' «responsabile».
 */
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { BASI_GIURIDICHE, VERSIONI_DOCUMENTI, type BaseGiuridica, type Consenso, type Invito, type Io, type Membro, type Persona, type PersonaSeguita, type Ruolo } from '@quadro/shared';
import { z } from 'zod';
import { api, chiama, messaggio, post } from '../api';
import { DICHIARAZIONI } from '../documenti';
import { anni, corto } from './comuni';
import type { Dati } from './dati';
import { ImportaVecchiaApp } from './Importa';

export const COSE_CHI = ['chi-segui', 'aiutanti', 'scheda', 'tu', 'nuova-persona'] as const;
export type CosaChi = (typeof COSE_CHI)[number];

export const RUOLO: Record<Ruolo, { nome: string; cosa: string }> = {
  titolare: { nome: 'responsabile', cosa: "ha aggiunto la persona: e' l'unico che puo' eliminarla e togliere chi aiuta" },
  caregiver: { nome: "puo' modificare", cosa: 'aggiunge referti, segna le medicine, sposta appuntamenti' },
  lettore: { nome: 'solo lettura', cosa: "vede tutto, non cambia niente: per un medico o un parente lontano" },
};
const ETICHETTA_BASE: Record<BaseGiuridica, string> = {
  se_stesso: 'sono io', consenso_interessato: 'con il suo consenso', rappresentante_legale: 'rappresentanza legale',
};

const COLORI = ['#2E5FA3', '#B4562E', '#4D7C4A', '#8B5CF6', '#0E7490', '#B45309', '#BE185D', '#475569'];
const colore = (id: string) => COLORI[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORI.length]!;
export function Avatar({ id, nome, grande }: { id: string; nome: string; grande?: boolean }) {
  return <span className={`av${grande ? ' av-g' : ''}`} style={{ background: colore(id) }} aria-hidden="true">{(nome.trim()[0] ?? '?').toUpperCase()}</span>;
}
const chi = (a: { nome: string; email: string }) => a.nome || a.email.split('@')[0]!;
const elenco = (n: string[]) => (n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} e ${n.at(-1)}`);

export function sottotitolo(p: PersonaSeguita): string {
  const eta = anni(p.nato);
  const parti = [eta !== null ? `${eta} anni` : ''];
  if (p.ruolo !== 'titolare') {
    const resp = p.aiutanti.find((a) => a.ruolo === 'titolare');
    parti.push(`segui su invito${resp ? ` di ${chi(resp)}` : ''}${p.ruolo === 'lettore' ? ' · solo lettura' : ''}`);
  } else if (p.aiutanti.length) {
    parti.push(`${p.aiutanti.length === 1 ? 'ti aiuta' : 'ti aiutano'} ${elenco(p.aiutanti.map(chi))}`);
  } else parti.push('segui da solo');
  return parti.filter(Boolean).join(' · ');
}

type Props = {
  cosa: CosaChi; io: Io; seguite: PersonaSeguita[]; seguita: PersonaSeguita; d: Dati | null;
  chiudi: () => void; vai: (cosa: CosaChi) => void; apriModulo: (cosa: string) => void;
  scegli: (id: string) => void; ricaricaSeguite: () => Promise<void>; ricaricaQuadro: () => Promise<void>; esci: () => void;
};

export function Chi(p: Props) {
  const tit: Record<CosaChi, string> = {
    'chi-segui': 'Chi segui', aiutanti: `Chi ti aiuta con ${p.seguita.nome}`, scheda: `${p.seguita.nome} ${p.seguita.cognome}`.trim(),
    tu: 'Tu', 'nuova-persona': 'Aggiungi una persona da seguire',
  };
  let corpo: ReactNode;
  if (p.cosa === 'chi-segui') corpo = <ChiSegui {...p} />;
  else if (p.cosa === 'aiutanti') corpo = <Aiutanti {...p} />;
  else if (p.cosa === 'scheda') corpo = <Scheda {...p} />;
  else if (p.cosa === 'tu') corpo = <Tu {...p} />;
  else corpo = <NuovaPersona dopo={async (nuova) => { await p.ricaricaSeguite(); p.scegli(nuova.id); p.chiudi(); }} />;
  return (
    <div className="ov" onClick={(e) => { if (e.target === e.currentTarget) p.chiudi(); }} role="dialog" aria-modal="true" aria-label={tit[p.cosa]}>
      <div className="modal chi" style={{ maxWidth: 560 }}>
        <div className="mhead"><h2>{tit[p.cosa]}</h2><button className="icon" onClick={p.chiudi}>chiudi</button></div>
        <div className="mbody">{corpo}</div>
      </div>
    </div>
  );
}

function Riga({ sinistra, tit, sotto, destra, onClick }: { sinistra?: ReactNode; tit: ReactNode; sotto?: ReactNode; destra?: ReactNode; onClick?: () => void }) {
  const dentro = <>{sinistra}<span className="chi-t"><b>{tit}</b>{sotto && <span>{sotto}</span>}</span>{destra ?? (onClick && <span className="chi-vai" aria-hidden="true">›</span>)}</>;
  return onClick ? <button type="button" className="chi-riga" onClick={onClick}>{dentro}</button> : <div className="chi-riga">{dentro}</div>;
}

/* ------------------------------------------------------------- chi segui */
function ChiSegui({ seguite, seguita, scegli, chiudi, vai, apriModulo }: Props) {
  return (
    <>
      <p className="chi-nota" style={{ marginTop: 0 }}>Tocca una persona per aprire il suo quadro.</p>
      <div className="chi-lista">
        {seguite.map((s) => (
          <Riga key={s.id} sinistra={<Avatar id={s.id} nome={s.nome} />} tit={`${s.nome} ${s.cognome}`.trim()} sotto={sottotitolo(s)}
            destra={s.id === seguita.id ? <span className="chi-ok" aria-label="aperto ora">✓</span> : undefined}
            onClick={() => { if (s.id !== seguita.id) scegli(s.id); chiudi(); }} />
        ))}
        <button type="button" className="chi-azione" onClick={() => vai('nuova-persona')}>＋ Aggiungi una persona da seguire</button>
      </div>
      <p className="chi-sez">{seguita.nome}</p>
      <div className="chi-lista">
        <Riga sinistra={<span className="chi-ico">🪪</span>} tit={`Scheda di ${seguita.nome}`} sotto="anagrafica, medico, contatti d'emergenza" onClick={() => vai('scheda')} />
        <Riga sinistra={<span className="chi-ico">🚑</span>} tit="Foglio d'emergenza" sotto="da stampare o mostrare: allergie, medicine, contatti" onClick={() => apriModulo('emergenza')} />
        <Riga sinistra={<span className="chi-ico">👥</span>} tit={`Chi ti aiuta con ${seguita.nome}`}
          sotto={seguita.aiutanti.length ? seguita.aiutanti.map((a) => `${chi(a)} ${RUOLO[a.ruolo].nome}`).join(' · ') : 'per ora nessuno: puoi invitare qualcuno'} onClick={() => vai('aiutanti')} />
      </div>
      <p className="chi-nota">Ogni persona ha i suoi aiutanti: chi aiuta con {seguita.nome} non vede le altre persone, se non lo inviti anche per loro.</p>
    </>
  );
}

/* --------------------------------------------------------------- aiutanti */
function Aiutanti({ io, seguita, seguite, ricaricaSeguite, chiudi }: Props) {
  const resp = seguita.ruolo === 'titolare';
  const [membri, setMembri] = useState<Membro[] | null>(null);
  const [inviti, setInviti] = useState<Invito[]>([]);
  const [ruolo, setRuolo] = useState<'caregiver' | 'lettore'>('caregiver');
  const altre = seguite.filter((s) => s.id !== seguita.id && s.ruolo === 'titolare');
  const [anche, setAnche] = useState<Set<string>>(new Set());
  const [link, setLink] = useState<{ nome: string; link: string }[]>([]);
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);

  const ricarica = useCallback(async () => {
    try {
      setMembri(await api.membri(seguita.spazio_id));
      if (resp) setInviti(await api.inviti(seguita.spazio_id));
    } catch (x) { setErrore(messaggio(x)); }
  }, [seguita.spazio_id, resp]);
  useEffect(() => { void ricarica(); }, [ricarica]);

  async function invita(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = ev.currentTarget;
    const email = String(new FormData(form).get('email') ?? '');
    setInvio(true); setErrore(undefined); setLink([]);
    const fatti: { nome: string; link: string }[] = [];
    try {
      for (const s of [seguita, ...altre.filter((x) => anche.has(x.id))]) {
        const r = await api.invita(s.spazio_id, { email, ruolo });
        fatti.push({ nome: s.nome, link: r.link });
      }
      form.reset(); setAnche(new Set());
      await ricarica(); await ricaricaSeguite();
    } catch (x) { setErrore(messaggio(x)); } finally { setLink(fatti); setInvio(false); }
  }
  async function togli(m: Membro) {
    const io_stesso = m.utente_id === io.id;
    if (!confirm(io_stesso ? `Smetti di seguire ${seguita.nome}? Non vedrai piu' il suo quadro.` : `Togliere ${chi(m)}? Non vedra' piu' il quadro di ${seguita.nome}.`)) return;
    try {
      await api.togliMembro(seguita.spazio_id, m.utente_id);
      await ricaricaSeguite();
      if (io_stesso) chiudi(); else await ricarica();
    } catch (x) { setErrore(messaggio(x)); }
  }

  return (
    <>
      <p className="chi-nota" style={{ marginTop: 0 }}>Vedono il quadro di {seguita.nome}, e solo quello.</p>
      <div className="chi-lista">
        {membri === null && <p className="chi-nota">Carico…</p>}
        {membri?.map((m) => (
          <Riga key={m.utente_id} sinistra={<Avatar id={m.utente_id} nome={chi(m)} />} tit={m.utente_id === io.id ? 'Tu' : chi(m)} sotto={m.email}
            destra={<>
              <span className={`chi-ruolo r-${m.ruolo}`} title={RUOLO[m.ruolo].cosa}>{RUOLO[m.ruolo].nome}</span>
              {((resp && m.utente_id !== io.id) || (!resp && m.utente_id === io.id)) &&
                <button type="button" className="chi-togli" onClick={() => void togli(m)}>{m.utente_id === io.id ? 'smetti' : 'togli'}</button>}
            </>} />
        ))}
        {inviti.map((i) => (
          <Riga key={i.id} sinistra={<span className="av" style={{ background: 'var(--line)', color: 'var(--ink-3)' }}>?</span>} tit={i.email}
            sotto={`invitata il ${corto(i.creato.slice(0, 10))} · aspetta che accetti`}
            destra={<button type="button" className="chi-togli" onClick={async () => { await api.revocaInvito(seguita.spazio_id, i.id).catch(() => undefined); await ricarica(); }}>annulla</button>} />
        ))}
      </div>

      {resp ? (
        <form onSubmit={invita}>
          <p className="chi-sez">Invita qualcuno ad aiutarti</p>
          <input className="chi-input" name="email" type="email" required autoComplete="off" placeholder="email della persona" aria-label="Email" />
          <div className="chi-lista" role="radiogroup" style={{ marginTop: 10 }}>
            {(['caregiver', 'lettore'] as const).map((r) => (
              <label key={r} className="chi-riga chi-scelta">
                <input type="radio" name="ruolo" checked={ruolo === r} onChange={() => setRuolo(r)} />
                <span className="chi-t"><b>{RUOLO[r].nome.replace(/^./, (c) => c.toUpperCase())}</b><span>{RUOLO[r].cosa}</span></span>
              </label>
            ))}
          </div>
          {altre.length > 0 && <div className="chi-anche">
            <span>Per:</span>
            <label><input type="checkbox" checked disabled /> {seguita.nome}</label>
            {altre.map((s) => (
              <label key={s.id}><input type="checkbox" checked={anche.has(s.id)} onChange={(e) => { const n = new Set(anche); if (e.target.checked) n.add(s.id); else n.delete(s.id); setAnche(n); }} /> anche {s.nome}</label>
            ))}
          </div>}
          <button className="primary chi-btn" disabled={invio}>{invio ? 'Invio…' : "Manda l'invito"}</button>
        </form>
      ) : <p className="chi-nota">Gli inviti li manda il responsabile di {seguita.nome}.</p>}
      {link.length > 0 && <div className="chi-link">
        <p>Invito creato. Se l'email non arriva, manda tu {link.length === 1 ? 'questo link' : 'questi link'} (valgono 7 giorni, solo per quell'indirizzo):</p>
        {link.map((l) => <p key={l.link}><b>{l.nome}:</b> <span className="mono">{l.link}</span> <button type="button" className="mini" onClick={() => void navigator.clipboard.writeText(l.link).catch(() => undefined)}>copia</button></p>)}
      </div>}
      {errore && <p role="alert" className="chi-errore">{errore}</p>}
    </>
  );
}

/* ----------------------------------------------------------------- scheda */
function Scheda({ seguita, d, apriModulo, ricaricaSeguite, ricaricaQuadro, chiudi }: Props) {
  const resp = seguita.ruolo === 'titolare';
  const [errore, setErrore] = useState<string>();
  if (!d) return <p className="chi-nota">Carico…</p>;
  const p = d.profilo;
  const vuota = !d.eventi.length && !d.agenda.length && !d.farmaci.length && !d.misure.length && !d.condizioni.length;
  const campi: [string, string, string?][] = [
    ['Nato il', [p.nato ? corto(p.nato) : '', p.luogo_nascita].filter(Boolean).join(' · ')],
    ['Codice fiscale', p.codice_fiscale], ['Residenza', p.indirizzo], ['Domicilio', p.domicilio, 'uguale alla residenza'],
    ['Telefono', p.telefono], ['Gruppo sanguigno · allergie', [p.gruppo_sanguigno, p.allergie].filter(Boolean).join(' · ')],
    ['Medico di base', [p.mdb_nome, p.mdb_telefono].filter(Boolean).join(' · ')],
    ["Contatti d'emergenza", p.emergenza.map((e) => [e.nome, e.tel].filter(Boolean).join(' ')).join(' · ')],
  ];
  async function elimina() {
    const scritto = window.prompt(`Eliminare ${seguita.nome} ${seguita.cognome}? Spariscono per sempre visite, valori, medicine, agenda e documenti.\n\nPer confermare scrivi il nome: ${seguita.nome}`);
    if (scritto === null) return;
    try {
      await chiama(z.unknown(), `/api/persone/${seguita.id}?conferma=${encodeURIComponent(scritto)}`, { method: 'DELETE' });
      chiudi(); await ricaricaSeguite();
    } catch (x) { setErrore(messaggio(x)); }
  }
  return (
    <>
      <p className="chi-nota" style={{ marginTop: 0 }}>{anni(p.nato) !== null ? `${anni(p.nato)} anni · ` : ''}scheda anagrafica
        {seguita.ruolo !== 'lettore' && <button type="button" className="mini" style={{ marginLeft: 10 }} onClick={() => apriModulo('profilo')}>Modifica</button>}</p>
      <div className="chi-lista">
        {campi.map(([l, v, vuoto]) => (
          <div key={l} className="chi-campo"><span>{l}</span><b className={v ? '' : 'vuoto'}>{v || vuoto || 'non indicato'}</b></div>
        ))}
      </div>
      <p className="chi-sez">Dati e consenso</p>
      <div className="chi-lista">
        {seguita.ruolo !== 'lettore' && <Riga sinistra={<span className="chi-ico">🗂</span>} tit="Aree e discipline" sotto="rinomina un'area (anche «multi»), cambia colore, aggiungi specialita'" onClick={() => apriModulo('aree')} />}
        <Riga sinistra={<span className="chi-ico">📄</span>} tit="Base del trattamento" sotto={seguita.base_giuridica ? ETICHETTA_BASE[seguita.base_giuridica] : 'non indicata'} />
        {resp && vuota && <div className="chi-riga" style={{ display: 'block' }}><ImportaVecchiaApp personaId={seguita.id} nome={seguita.nome} fatto={async () => { await ricaricaQuadro(); chiudi(); }} /></div>}
      </div>
      {resp && <div className="chi-pericolo">
        <b>Elimina {seguita.nome} e tutti i suoi dati</b>
        <span>referti, valori, documenti: non si torna indietro. Lo puo' fare solo il responsabile.</span>
        <button type="button" className="mini" onClick={() => void elimina()}>Elimina…</button>
      </div>}
      {errore && <p role="alert" className="chi-errore">{errore}</p>}
    </>
  );
}

/* --------------------------------------------------------------------- tu */
const NOMI_CONSENSO: Record<string, string> = { termini: "Termini d'uso", privacy: 'Informativa privacy', dati_salute: 'Dati di salute di una persona', ai_estrazione: 'Trascrizione dei referti con AI', rappresentanza: 'Rappresentanza legale' };
function Tu({ io, seguite, esci, ricaricaSeguite }: Props) {
  const [consensi, setConsensi] = useState<Consenso[] | null>(null);
  const [errore, setErrore] = useState<string>();
  useEffect(() => { api.consensi().then(setConsensi).catch(() => setConsensi([])); }, []);
  const mie = seguite.filter((s) => s.ruolo === 'titolare');
  const altrui = seguite.filter((s) => s.ruolo !== 'titolare');
  return (
    <>
      <div className="chi-tu"><span className="me me-g" aria-hidden="true">{(io.nome || io.email)[0]!.toUpperCase()}</span><div><b>{io.nome || io.email.split('@')[0]}</b><span>{io.email}</span></div></div>
      <p className="chi-sez">Come entri</p>
      <div className="chi-lista"><Riga sinistra={<span className="chi-ico">✉️</span>} tit="Codice via email" sotto="ogni volta un codice nuovo, valido 10 minuti" /></div>
      <p className="chi-sez">Chi segui</p>
      <div className="chi-lista">
        {mie.length > 0 && <Riga tit={elenco(mie.map((s) => `${s.nome} ${s.cognome}`.trim()))} sotto="ne sei il responsabile" />}
        {altrui.map((s) => <Riga key={s.id} tit={`${s.nome} ${s.cognome}`.trim()} sotto={sottotitolo(s)}
          destra={<button type="button" className="chi-togli" onClick={async () => {
            if (!confirm(`Smetti di seguire ${s.nome}?`)) return;
            try { await api.togliMembro(s.spazio_id, io.id); await ricaricaSeguite(); } catch (x) { setErrore(messaggio(x)); }
          }}>smetti</button>} />)}
      </div>
      <p className="chi-sez">Consensi che hai dato</p>
      <div className="chi-lista">
        {consensi === null && <p className="chi-nota">Carico…</p>}
        {consensi?.map((c) => {
          const per = c.persona_id ? seguite.find((s) => s.id === c.persona_id)?.nome : null;
          return <Riga key={c.id} tit={`${NOMI_CONSENSO[c.tipo] ?? c.tipo}${per ? ` · ${per}` : ''}`} sotto={`dato il ${corto(c.dato.slice(0, 10))} · versione ${c.versione_documento}`} />;
        })}
      </div>
      <button type="button" className="ghost chi-btn" onClick={esci}>Esci</button>
      {errore && <p role="alert" className="chi-errore">{errore}</p>}
    </>
  );
}

/* --------------------------------------------------------- nuova persona */
export function NuovaPersona({ dopo }: { dopo: (p: Persona) => Promise<void> }) {
  const [base, setBase] = useState<BaseGiuridica | null>(null);
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);
  async function aggiungi(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (!base) return;
    const f = new FormData(ev.currentTarget);
    const tipo = base === 'rappresentante_legale' ? 'rappresentanza' : 'dati_salute';
    setInvio(true); setErrore(undefined);
    try {
      const nuova = await chiama(z.object({ id: z.string(), spazio_id: z.string(), nome: z.string(), cognome: z.string(), nato: z.string().nullable(), base_giuridica: z.any() }),
        '/api/persone', post({
          nome: String(f.get('nome') ?? ''), cognome: String(f.get('cognome') ?? ''), nato: String(f.get('nato') ?? '') || null,
          base_giuridica: base, versione_documento: VERSIONI_DOCUMENTI[tipo], estremi: String(f.get('estremi') ?? ''),
        }));
      await dopo(nuova as Persona);
    } catch (x) { setErrore(messaggio(x)); setInvio(false); }
  }
  return (
    <form onSubmit={aggiungi} className="chi-form">
      <label>Nome<input name="nome" required maxLength={80} autoComplete="off" /></label>
      <label>Cognome<input name="cognome" maxLength={80} autoComplete="off" /></label>
      <label>Data di nascita<input name="nato" type="date" /></label>
      <p className="chi-sez">Chi è per te</p>
      <div className="chi-lista" role="radiogroup">
        {BASI_GIURIDICHE.map((b) => (
          <label key={b} className="chi-riga chi-scelta">
            <input type="radio" name="base" value={b} required checked={base === b} onChange={() => setBase(b)} />
            <span className="chi-t"><b>{DICHIARAZIONI[b].titolo}</b><span>{DICHIARAZIONI[b].sotto}</span></span>
          </label>
        ))}
      </div>
      {base === 'rappresentante_legale' && (
        <label>Estremi della nomina<input name="estremi" required minLength={5} maxLength={500} placeholder="Es. decreto del giudice tutelare, tribunale, numero e data" /></label>
      )}
      {base && <label className="chi-dichiaro"><input type="checkbox" required /> <span>{DICHIARAZIONI[base].dichiarazione}</span></label>}
      <button className="primary chi-btn" disabled={invio || !base}>{invio ? 'Salvo…' : 'Aggiungi'}</button>
      {errore && <p role="alert" className="chi-errore">{errore}</p>}
    </form>
  );
}
