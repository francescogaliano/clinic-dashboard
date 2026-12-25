/*
 * «Di chi ti occupi?»: la persona da seguire, riconosciuta dal codice fiscale.
 * Dal codice vengono data di nascita e sesso (non si riscrivono); senza codice
 * italiano servono cognome e data di nascita. Poi chi è per te (le scelte
 * seguono il sesso: «padre» o «madre») e, se hai già dei gruppi, in quale metterla.
 * Lo stesso modulo serve al primo accesso e nella pagina «Famiglia e persone».
 */
import { useState, type FormEvent } from 'react';
import { VERSIONI_DOCUMENTI, cfTornaConNome, leggiCodiceFiscale, scelteRelazione, sessoDaRelazione, type BaseGiuridica, type Persona, type Sesso } from '@quadro/shared';
import { z } from 'zod';
import { chiama, messaggio, post } from '../api';
import { DICHIARAZIONE_GENITORE, DICHIARAZIONI } from '../documenti';
import { MioPermesso } from '../clinica/Permesso';
import './accesso.css';

const ETICHETTA: Record<string, string> = { io: '🙂 Sono io', altro: "un'altra persona" };
const etichetta = (r: string) => ETICHETTA[r] ?? `${['madre', 'figlia', 'moglie', 'compagna', 'sorella', 'nonna', 'zia', 'cugina', 'suocera', 'nuora', 'cognata', 'amica', 'assistita'].includes(r) ? 'Mia' : 'Mio'} ${r}`;
const PUO_ESSERE_MINORE = new Set(['figlio', 'figlia', 'nipote']);
export type GruppoScelta = { id: string; nome: string };
const ESTREMI_GENITORE = 'Genitore di un minore (responsabilità genitoriale)';
/** Per chi è la scheda (mockup CP7, 20/12/2026): da qui dipende chi dà il permesso. */
type Per = 'io' | 'figlio' | 'rappresento' | 'familiare';
const PER: { k: Per; ico: string; t: string; s: string }[] = [
  { k: 'io', ico: '👤', t: 'Per me', s: 'decido io' },
  { k: 'figlio', ico: '🧒', t: 'Per mio figlio minorenne', s: 'decidi tu come genitore, fino ai 18 anni' },
  { k: 'rappresento', ico: '⚖️', t: 'Per chi rappresento legalmente', s: 'tutore o amministratore di sostegno: servono gli estremi della nomina' },
  { k: 'familiare', ico: '👵', t: 'Per un familiare che decide da sé', s: 'serve il suo permesso: finché non arriva, la scheda resta in bozza' },
];

function anni(nato: string): number {
  const [a, m, g] = nato.split('-').map(Number) as [number, number, number];
  const o = new Date();
  return o.getFullYear() - a - (o.getMonth() + 1 < m || (o.getMonth() + 1 === m && o.getDate() < g) ? 1 : 0);
}
const dataIt = (d: string) => d.split('-').reverse().join('/');

export function ModuloPersona({ dopo, etichetta: testoCta, gruppi = [], gruppo: gruppoIniziale }: {
  dopo: (p: Persona) => Promise<void>; etichetta?: (nome: string) => string;
  /** i gruppi in cui puoi aggiungere: se ce ne sono, si sceglie dove metterla */
  gruppi?: GruppoScelta[]; gruppo?: string;
}) {
  const [per, setPer] = useState<Per | ''>('');
  const [rel, setRel] = useState('');
  /* la famiglia non dà poteri: la scheda va in quella da cui si parte (o nella prima), e si cambia dopo da «Chi la vede» */
  const gruppo = gruppoIniziale && gruppi.some((g) => g.id === gruppoIniziale) ? gruppoIniziale : gruppi[0]?.id ?? 'nuovo';
  const [nome, setNome] = useState('');
  const [cognome, setCognome] = useState('');
  const [cf, setCf] = useState('');
  const [senzaCf, setSenzaCf] = useState(false);
  const [nato, setNato] = useState('');
  const [estremi, setEstremi] = useState('');
  const [tipoRapp, setTipoRapp] = useState<'tutore' | 'amministratore_sostegno' | ''>('');
  const [errore, setErrore] = useState<string>();
  const [invio, setInvio] = useState(false);
  /* «Per me»: appena scritti i dati si chiede il consenso, nella stessa schermata (0067). Chi chiude lo ritrova nella scheda */
  const [mia, setMia] = useState<Persona | null>(null);

  const letto = !senzaCf && cf.replace(/\s/g, '').length >= 16 ? leggiCodiceFiscale(cf) : null;
  const cfSbagliato = !senzaCf && cf.replace(/\s/g, '').length >= 16 && !letto;
  const nonTorna = letto && nome.trim() && cognome.trim() && !cfTornaConNome(letto.cf, nome, cognome);
  const nascita = letto?.nato ?? (senzaCf ? nato : '');
  const sesso: Sesso = letto?.sesso ?? '';
  const tutte = scelteRelazione(sesso);
  const solo = (f: (r: string) => boolean) => ({ principali: tutte.principali.filter(f), altre: tutte.altre.filter(f) });
  const scelte = per === 'figlio' ? solo((r) => r === 'figlio' || r === 'figlia') : solo((r) => r !== 'io');
  const rappresento = per === 'rappresento';
  const relNonTorna = rel && sesso && sessoDaRelazione(rel) && sessoDaRelazione(rel) !== sesso;
  const minore = PUO_ESSERE_MINORE.has(rel) && nascita !== '' && anni(nascita) < 18;
  const maggiorenne = per === 'figlio' && nascita !== '' && anni(nascita) >= 18;
  const base: BaseGiuridica = rel === 'io' ? 'se_stesso' : minore || rappresento ? 'rappresentante_legale' : 'consenso_interessato';
  const famigliaNuova = cognome.trim() ? `Famiglia ${cognome.trim()}` : '';
  const pronto = per !== '' && !maggiorenne && rel !== '' && !relNonTorna && nome.trim() && (senzaCf ? cognome.trim() && nato : letto) && (base !== 'rappresentante_legale' || minore || (estremi.trim().length >= 5 && tipoRapp !== ''));
  const chi = nome.trim() || 'questa persona';

  async function salva(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (!pronto) return;
    const tipo = base === 'rappresentante_legale' ? 'rappresentanza' : 'dati_salute';
    setInvio(true); setErrore(undefined);
    try {
      const p = await chiama(z.object({ id: z.string(), spazio_id: z.string(), nome: z.string(), cognome: z.string(), nato: z.string().nullable(), base_giuridica: z.any() }),
        '/api/persone', post({
          nome: nome.trim(), cognome: cognome.trim(), base_giuridica: base, versione_documento: VERSIONI_DOCUMENTI[tipo],
          estremi: minore ? ESTREMI_GENITORE : base === 'rappresentante_legale' ? estremi.trim() : '',
          ...(senzaCf ? { senza_cf: true, nato } : { codice_fiscale: letto!.cf }),
          relazione: rel === 'altro' ? '' : rel,
          ...(minore ? { rappresentante: 'genitore' } : base === 'rappresentante_legale' && tipoRapp ? { rappresentante: tipoRapp } : {}),
          ...(gruppo !== 'nuovo' && gruppi.some((g) => g.id === gruppo) ? { famiglia_id: gruppo } : { famiglia: famigliaNuova }),
        }));
      if (per === 'io') { setMia(p as Persona); return; }
      await dopo(p as Persona);
    } catch (x) { setErrore(messaggio(x)); setInvio(false); }
  }

  if (mia) return <MioPermesso persona={mia} chiudi={() => void dopo(mia)} fatto={() => dopo(mia)} />;
  return (
    <form onSubmit={salva} className="acc-modulo">
      <div>
        <span className="acc-lab" id="np-per">Per chi è la scheda?</span>
        <div className="acc-box" style={{ marginTop: 0, padding: '2px 14px' }} role="radiogroup" aria-labelledby="np-per">
          {PER.map((o) => <label key={o.k} className="acc-radio"><input type="radio" name="np-per" checked={per === o.k}
            onChange={() => { setPer(o.k); setRel(o.k === 'io' ? 'io' : ''); }} />
            <span><span aria-hidden="true">{o.ico} </span>{o.t}<small>{o.s}</small></span></label>)}
        </div>
      </div>
      {per !== '' && <>
        <div className="acc-griglia">
          <div><label className="acc-lab" htmlFor="np-nome">Nome</label>
            <input id="np-nome" className="acc-campo" value={nome} onChange={(e) => setNome(e.target.value)} required maxLength={80} autoComplete={rel === 'io' ? 'given-name' : 'off'} /></div>
          <div><label className="acc-lab" htmlFor="np-cognome">Cognome</label>
            <input id="np-cognome" className="acc-campo" value={cognome} onChange={(e) => setCognome(e.target.value)} required={senzaCf} maxLength={80} autoComplete={rel === 'io' ? 'family-name' : 'off'} /></div>
        </div>

        {!senzaCf ? (
          <div style={{ marginTop: 14 }}>
            <label className="acc-lab" htmlFor="np-cf">Codice fiscale</label>
            <input id="np-cf" className="acc-campo" value={cf} onChange={(e) => setCf(e.target.value.toUpperCase())} maxLength={20} autoComplete="off" autoCapitalize="characters"
              spellCheck={false} style={{ fontFamily: "'IBM Plex Mono', ui-monospace, monospace", letterSpacing: '.06em' }}
              aria-invalid={cfSbagliato ? true : undefined} aria-describedby="np-cf-nota" placeholder="16 lettere e cifre" />
            <div id="np-cf-nota" aria-live="polite">
              {letto && <p className="acc-letto">✓ {letto.sesso === 'F' ? 'Nata' : 'Nato'} il {dataIt(letto.nato)} · {letto.sesso === 'F' ? 'donna' : 'uomo'}{minore ? ' · minorenne' : ''}</p>}
              {cfSbagliato && <p className="acc-err" style={{ marginTop: 6 }}>Questo codice non torna: controlla lettere e cifre.</p>}
              {nonTorna && <p className="acc-avviso">Nome e cognome non tornano con il codice: controllali (con nomi doppi o stranieri può succedere anche se è giusto).</p>}
            </div>
            <button type="button" className="acc-link" style={{ marginTop: 8, fontSize: 13.5 }} onClick={() => setSenzaCf(true)}>Non ha un codice fiscale italiano</button>
          </div>
        ) : (
          <div style={{ marginTop: 14 }}>
            <label className="acc-lab" htmlFor="np-nato">Data di nascita</label>
            <input id="np-nato" className="acc-campo" type="date" value={nato} onChange={(e) => setNato(e.target.value)} required />
            <button type="button" className="acc-link" style={{ marginTop: 8, fontSize: 13.5 }} onClick={() => { setSenzaCf(false); setNato(''); }}>Ha il codice fiscale</button>
          </div>
        )}
        {per !== 'io' && <div style={{ marginTop: 18 }}>
          <span className="acc-lab" id="np-rel">Chi è {chi} per te</span>
          <div className="acc-scelte acc-scelte-3" role="group" aria-labelledby="np-rel">
            {scelte.principali.map((r) => <button type="button" key={r} aria-pressed={rel === r} onClick={() => setRel(r)}>{etichetta(r)}</button>)}
            <select className="acc-campo acc-altro" aria-label="Altra parentela" value={scelte.altre.includes(rel) ? rel : ''} data-scelto={scelte.altre.includes(rel) || undefined}
              onChange={(e) => setRel(e.target.value)}>
              <option value="">Altro…</option>
              {scelte.altre.map((r) => <option key={r} value={r}>{r === 'altro' ? "Un'altra persona" : etichetta(r)}</option>)}
            </select>
          </div>
          {relNonTorna && <p className="acc-avviso">Il codice fiscale è di {sesso === 'F' ? 'una donna' : 'un uomo'}: scegli di nuovo.</p>}
          {!sesso && !senzaCf && per !== 'figlio' && <p className="acc-nota" style={{ marginTop: 6 }}>Con il codice fiscale le scelte si adattano: «padre» o «madre».</p>}
          {maggiorenne && <p className="acc-avviso">Ha già 18 anni: decide {sesso === 'F' ? 'lei' : 'lui'}. Scegli «Per un familiare che decide da sé».</p>}
        </div>}

        <p className="acc-nota">Il codice fiscale serve a riconoscerla ed evitare doppioni. Se è già seguita da qualcun altro su Quadro, gli faremo sapere che vuoi dare una mano, con il tuo nome e la tua email: deciderà lui se farti entrare. Tu non vedrai niente finché non ti invita.</p>

        {rappresento && !minore && <div style={{ marginTop: 18 }}>
          <span className="acc-lab" id="np-tipo">La tua nomina</span>
          <div className="acc-box" style={{ marginTop: 0, marginBottom: 12, padding: '2px 14px' }} role="radiogroup" aria-labelledby="np-tipo">
            <label className="acc-radio"><input type="radio" name="np-tipo" checked={tipoRapp === 'tutore'} onChange={() => setTipoRapp('tutore')} /><span>Tutore</span></label>
            <label className="acc-radio"><input type="radio" name="np-tipo" checked={tipoRapp === 'amministratore_sostegno'} onChange={() => setTipoRapp('amministratore_sostegno')} /><span>Amministratore di sostegno</span></label>
          </div>
          <label className="acc-lab" htmlFor="np-estremi">Estremi della nomina</label>
          <input id="np-estremi" className="acc-campo" value={estremi} onChange={(e) => setEstremi(e.target.value)} minLength={5} maxLength={500} required
            placeholder="es. decreto del giudice tutelare, tribunale, numero e data" />
        </div>}

        {per === 'io' ? <p className="acc-nota">Nel prossimo passo leggi cosa conserviamo e dai il tuo consenso. Poi la scheda è pronta.</p>
          : <label className="acc-spunta"><input type="checkbox" required />
            <span>{minore || (per === 'figlio' && !maggiorenne) ? DICHIARAZIONE_GENITORE : DICHIARAZIONI[base].dichiarazione}</span></label>}
        {errore && <p role="alert" className="acc-err">{errore}</p>}
        <button className="acc-cta" disabled={invio || !pronto}>{invio ? 'Salvo…' : per === 'io' ? 'Avanti' : (testoCta ?? ((n) => `Inizia con ${n}`))(nome.trim() || 'questa persona')}</button>
      </>}
    </form>
  );
}
