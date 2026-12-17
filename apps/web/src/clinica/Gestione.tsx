/*
 * Gestione, a pagina intera (non più finestre sopra il quadro): famiglie e gruppi
 * con le loro persone e chi ne fa parte, inviti, richieste d'aiuto, il tuo account,
 * privacy e consensi. Stessa identità dell'accesso (Fraunces, Inter, corallo-rosa).
 *
 * Il modello: un gruppo (nel codice «spazio») contiene una o più persone seguite
 * e i suoi membri le vedono tutte. Un utente può stare in più gruppi: la famiglia
 * d'origine, la propria, un amico. Può seguire anche se stesso («sono io»).
 * A vista: «responsabile» (titolare), «aiuta» (caregiver), «guarda» (lettore).
 */
import { scegliTema, temaScelto, type Tema } from '../tema';
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  SCELTE_INVITATO, scelteRelazione, tuo, type Consenso, type PasskeyMia, type Famiglia, type Io, type PersonaSeguita, type Ruolo, type Sesso,
} from '@quadro/shared';
import { api, chiama, messaggio, post } from '../api';
import { z } from 'zod';
import { ModuloPersona } from '../accesso/Persona';
import { Conferma } from './Conferma';
import { ProvaInventata, togliFamigliaProva } from './FamigliaProva';
import * as passkey from '../accesso/passkey';
import '../accesso/accesso.css';
import { Avatar } from './Chi';
import { anni, corto, giornoDi } from './comuni';
import { PermessoScheda } from './Permesso';
import { ScaricaDati } from './Scarica';
import { ChiHaVisto } from './ChiHaVisto';
import { CancellaAccount, ConfermaFoglio, RichiesteGestione, type Prova } from './Decisioni';

export const RUOLI: Record<Ruolo, { nome: string; ico: string; cosa: string }> = {
  titolare: { nome: 'Responsabile', ico: '★', cosa: 'gestisce tutto: invita, toglie, cambia i ruoli, chiede di eliminare le persone (con la conferma di un altro responsabile, se c’è)' },
  caregiver: { nome: 'Aiuta', ico: '✎', cosa: 'aggiunge referti e valori, segna le medicine, aggiorna l\'agenda. Non invita e non cancella le persone' },
  lettore: { nome: 'Guarda', ico: '👁', cosa: 'vede tutto, non cambia niente: per un medico o chi vuole solo stare informato' },
};
/* nome intero nella colonna dello schermo largo, nome corto nella barra in basso del telefono */
const SEZIONI = [
  ['famiglie', '👥', 'Famiglie e persone', 'Famiglie'],
  ['inviti', '✉️', 'Inviti', 'Inviti'],
  ['richieste', '🙋', 'Richieste', 'Richieste'],
  ['account', '👤', 'Il tuo account', 'Account'],
  ['privacy', '🔒', 'Privacy e consensi', 'Privacy'],
] as const;
export type SezioneGestione = string;   // 'famiglie' | 'inviti' | 'invita:<spazio>' | 'nuova-persona[:<spazio>]' | 'nuovo-gruppo' | …

type Props = {
  io: Io; sezione: SezioneGestione; cambia: (s: SezioneGestione) => void; chiudi: () => void;
  seguite: PersonaSeguita[]; persona: PersonaSeguita; scegli: (id: string) => void;
  ricaricaSeguite: () => Promise<void>; esci: () => void; apriScheda: (personaId: string) => void; ioCambiato: (io: Io) => void;
};

const chi = (m: { nome: string; email: string }) => m.nome || m.email.split('@')[0]!;
const nomeDi = (p: { nome: string; cognome: string }) => `${p.nome} ${p.cognome}`.trim();
const giorni = (iso: string) => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86400000));

export function Gestione(p: Props) {
  const [famiglie, setFamiglie] = useState<Famiglia[] | null>(null);
  const [errore, setErrore] = useState<string>();
  const [avviso, setAvviso] = useState<string>();
  const ricarica = useCallback(async () => {
    try { setFamiglie(await api.famiglie()); setErrore(undefined); } catch (x) { setErrore(messaggio(x)); }
  }, []);
  useEffect(() => { void ricarica(); }, [ricarica]);
  /** dopo ogni modifica: rileggere i gruppi e l'elenco delle persone dell'app */
  const fatto = useCallback(async (testo?: string) => {
    await Promise.all([ricarica(), p.ricaricaSeguite()]);
    setAvviso(testo);
  }, [ricarica, p]);
  const esegui = async (azione: () => Promise<unknown>, testo?: string) => {
    setErrore(undefined); setAvviso(undefined);
    try { await azione(); await fatto(testo); } catch (x) { setErrore(messaggio(x)); }
  };
  useEffect(() => { window.scrollTo({ top: 0 }); }, [p.sezione]);

  const [sez, arg] = p.sezione.split(':') as [string, string | undefined];
  const inviti = famiglie?.reduce((n, f) => n + f.inviti.length, 0) ?? 0;
  const richieste = famiglie?.reduce((n, f) => n + f.richieste.length, 0) ?? 0;
  const conti: Record<string, number> = { inviti, richieste };
  const attiva = sez === 'permesso' || sez === 'registro' ? 'privacy' : sez === 'invita' ? 'inviti' : sez === 'nuova-persona' || sez === 'nuovo-gruppo' ? 'famiglie' : sez;
  const c: Comune = { ...p, famiglie: (famiglie ?? []).filter((f) => !f.prova), esegui, fatto, setErrore };

  let corpo: ReactNode;
  if (!famiglie) corpo = <p className="acc-sub">{errore ? '' : 'Carico…'}</p>;
  else if (sez === 'famiglie') corpo = <Famiglie c={c} />;
  else if (sez === 'inviti') corpo = <Inviti c={c} />;
  else if (sez === 'invita') corpo = <Invita c={c} spazio={arg} email={decodeURIComponent(p.sezione.split(':')[2] ?? '')} />;
  else if (sez === 'richieste') corpo = <Richieste c={c} />;
  else if (sez === 'account') corpo = <Account c={c} />;
  else if (sez === 'privacy') corpo = <Privacy c={c} />;
  else if (sez === 'permesso') { const per = p.seguite.find((x) => x.id === arg);
    corpo = per ? <><Titolo t={`Il permesso di ${per.nome}`} indietro={() => p.cambia('privacy')} sub="La prova del consenso della persona: come l’ha dato, chi può vedere la scheda, i documenti." />
      <PermessoScheda persona={per} io={p.io} fatto={() => fatto()} togli={() => p.cambia('famiglie')} /></> : <Privacy c={c} />; }
  else if (sez === 'registro') { const per = p.seguite.find((x) => x.id === arg);
    corpo = per ? <><Titolo t={`Chi ha visto cosa · ${per.nome}`} indietro={() => p.cambia('privacy')} sub="Ogni lettura e ogni modifica della scheda, con chi e quando." /><ChiHaVisto personaId={per.id} /></> : <Privacy c={c} />; }
  else if (sez === 'nuovo-gruppo') corpo = <NuovoGruppo c={c} />;
  else if (sez === 'nuova-persona') corpo = <NuovaPersonaPagina c={c} spazio={arg} />;
  else corpo = <Famiglie c={c} />;

  return (
    <div className="acc ges">
      <aside className="ges-nav">
        <div className="ges-nav-alto">
          <span className="acc-logo"><i>Q</i><b>Quadro Clinico</b></span>
          <button type="button" className="ges-torna" onClick={p.chiudi}><span className="ges-torna-lungo">← torna al quadro di </span><span className="ges-torna-corto">‹ Quadro di </span>{p.persona.nome}</button>
        </div>
        <button type="button" className="ges-me" onClick={() => p.cambia('account')}>
          <span className="av" style={{ background: '#8C2F5C' }} aria-hidden="true">{(p.io.nome || p.io.email)[0]!.toUpperCase()}</span>
          <span><b>{p.io.nome || p.io.email.split('@')[0]}</b><small>{p.io.email}</small></span>
        </button>
        <nav className="ges-voci" aria-label="Gestione">
          {SEZIONI.map(([id, ico, eti, corto]) => (
            <button type="button" key={id} aria-current={attiva === id ? 'page' : undefined} onClick={() => { setAvviso(undefined); setErrore(undefined); p.cambia(id); }}>
              <span className="ges-voce"><span className="ges-voce-ico" aria-hidden="true">{ico}</span><span className="ges-voce-lungo">{eti}</span><span className="ges-voce-corto">{corto}</span></span>
              {conti[id] ? <small aria-label={`${conti[id]} da guardare`}>{conti[id]}</small> : null}
            </button>
          ))}
        </nav>
      </aside>
      <main className="ges-main">
        {avviso && <p className="ges-ok" role="status">✓ {avviso}</p>}
        {errore && <p role="alert" className="acc-err">{errore}</p>}
        {corpo}
      </main>
      <Conferma />
    </div>
  );
}

type Comune = Props & {
  famiglie: Famiglia[]; esegui: (a: () => Promise<unknown>, testo?: string) => Promise<void>;
  fatto: (testo?: string) => Promise<void>; setErrore: (e?: string) => void;
};

function Titolo({ t, sub, indietro }: { t: string; sub?: ReactNode; indietro?: () => void }) {
  return <>
    {indietro && <button type="button" className="ges-indietro" onClick={indietro}>‹ indietro</button>}
    <h1 className="tit">{t}</h1>
    {sub && <p className="acc-sub">{sub}</p>}
  </>;
}
function Bottone({ children, primario, ...r }: { children: ReactNode; primario?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`ges-bt${primario ? ' p' : ''}`} {...r}>{children}</button>;
}

/* ================================================================ famiglie */

function Famiglie({ c }: { c: Comune }) {
  const responsabile = c.famiglie.filter((f) => f.ruolo === 'titolare');
  return <>
    <Titolo t="Famiglie e persone" sub="Ogni gruppo ha le sue persone e chi ne fa parte: chi è in un gruppo vede tutte le sue persone, e solo quelle. Puoi avere più gruppi: la famiglia d'origine, la tua, un amico." />
    {c.famiglie.length === 0 && <p className="acc-sub">Nessun gruppo, per ora.</p>}
    {c.famiglie.map((f) => <Gruppo key={f.id} c={c} f={f} altri={responsabile.filter((g) => g.id !== f.id)} />)}
    <div className="ges-azioni">
      <Bottone primario onClick={() => c.cambia('nuova-persona')}>＋ Aggiungi una persona</Bottone>
      <Bottone onClick={() => c.cambia('nuovo-gruppo')}>＋ Nuovo gruppo o famiglia</Bottone>
    </div>
    <p className="ges-sez">Per provare</p>
    {c.seguite.some((x) => x.prova)
      ? <div className="ges-righe"><div className="ges-riga"><span className="ges-ico" aria-hidden="true">👵🧒</span><span className="ges-t"><b>Famiglia inventata</b><span>Ada e Leo: non esistono. Si toglie da sola dopo 14 giorni</span></span>
        <span className="ges-azioni ges-dx"><Bottone onClick={() => { const a = c.seguite.find((x) => x.prova)!; c.scegli(a.id); c.chiudi(); }}>Apri</Bottone>
          <Bottone onClick={() => void togliFamigliaProva().then(async (si) => { if (!si) return; const v = c.seguite.find((x) => !x.prova); if (c.persona.prova && v) c.scegli(v.id); await c.fatto('Famiglia inventata tolta'); }).catch((x) => c.setErrore(messaggio(x)))}>Togli</Bottone></span></div></div>
      : <ProvaInventata apri={async (id) => { await c.fatto(); c.scegli(id); c.chiudi(); }} />}
  </>;
}

function Gruppo({ c, f, altri }: { c: Comune; f: Famiglia; altri: Famiglia[] }) {
  const resp = f.ruolo === 'titolare';
  const [rinomina, setRinomina] = useState<string | null>(null);
  const [aperta, setAperta] = useState<string | null>(null);
  const titolari = f.membri.filter((m) => m.ruolo === 'titolare').length;
  const nomePersona = (id: string) => f.persone.find((x) => x.id === id)?.nome ?? '';
  /* 19 · blocco 2 bis: declassare o togliere un ALTRO responsabile è una richiesta (conferma, poi 7 giorni) */
  const [chiedi, setChiedi] = useState<{ titolo: string; sotto: string; esegui: (p: Prova) => Promise<void> } | null>(null);
  const daQuando = (m: Famiglia['membri'][number]) => m.ruolo !== 'titolare' || !m.titolare_dal ? ''
    : Date.parse(m.titolare_dal) > Date.now() - 7 * 86400000 ? 'responsabile da meno di 7 giorni: non conferma ancora' : `responsabile dal ${corto(giornoDi(m.titolare_dal))}`;

  async function salvaNome(ev: FormEvent) {
    ev.preventDefault();
    if (rinomina === null) return;
    await c.esegui(() => api.rinominaGruppo(f.id, rinomina), 'Nome del gruppo cambiato');
    setRinomina(null);
  }
  return (
    <section className="ges-gruppo" aria-label={f.nome}>
      <div className="ges-gtesta">
        {rinomina === null ? (
          <div>
            <h2 className="tit">{f.nome}</h2>
            <p className="ges-meta">{RUOLI[f.ruolo].ico} {resp ? 'ne sei responsabile' : f.ruolo === 'caregiver' ? 'aiuti' : 'guardi'} · {f.persone.length === 1 ? '1 persona' : `${f.persone.length} persone`} · {f.membri.length === 1 ? 'solo tu' : `${f.membri.length} membri`}</p>
          </div>
        ) : (
          <form onSubmit={salvaNome} className="ges-rinomina">
            <label className="acc-lab" htmlFor={`rin-${f.id}`}>Nome del gruppo</label>
            <input id={`rin-${f.id}`} className="acc-campo" value={rinomina} onChange={(e) => setRinomina(e.target.value)} maxLength={80} required autoFocus />
            <div className="ges-azioni"><button className="ges-bt p">Salva</button><Bottone onClick={() => setRinomina(null)}>Annulla</Bottone></div>
          </form>
        )}
        {rinomina === null && <div className="ges-azioni">
          {resp && <Bottone onClick={() => setRinomina(f.nome)}>Rinomina</Bottone>}
          {f.ruolo !== 'lettore' && <Bottone onClick={() => c.cambia(`nuova-persona:${f.id}`)}>＋ Persona</Bottone>}
          {resp && <Bottone primario onClick={() => c.cambia(`invita:${f.id}`)}>Invita qualcuno</Bottone>}
        </div>}
      </div>

      <div className="ges-righe">
        {f.persone.length === 0 && <p className="ges-vuoto">Nessuna persona in questo gruppo.
          {resp && <> <button type="button" className="acc-link" onClick={() => {
            if (confirm(`Chiudere il gruppo «${f.nome}»? Chi ne fa parte non lo vedra' più e gli inviti aperti decadono.`)) void c.esegui(() => api.chiudiGruppo(f.id), 'Gruppo chiuso');
          }}>Chiudi il gruppo</button></>}</p>}
        {f.persone.map((x) => {
          const eta = anni(x.nato);
          const attuale = x.id === c.persona.id;
          return (
            <div key={x.id} className="ges-pers">
              <div className="ges-riga">
                <Avatar id={x.id} nome={x.nome} grande />
                <span className="ges-t">
                  <b className="tit">{nomeDi(x)}</b>
                  <span>{[tuo(x.relazione), eta !== null ? `${eta} anni` : '', x.nato ? `${x.sesso === 'F' ? 'nata' : 'nato'} il ${corto(x.nato)}` : ''].filter(Boolean).join(' · ') || 'chi è per te? indicalo qui sotto'}</span>
                  {x.codice_fiscale && <span className="ges-cf">{x.codice_fiscale}</span>}
                  {x.sospesa && <span className="sos-riga-fam">🔒 sospesa dal {corto(x.sospesa.dal.slice(0, 10))} · segnalazione in corso</span>}
                </span>
                {x.sospesa ? <span className="ges-azioni ges-dx">{attuale ? <span className="ges-qui">aperto ora</span> : <Bottone onClick={() => { c.scegli(x.id); c.chiudi(); }}>Vedi</Bottone>}</span> : <span className="ges-azioni ges-dx">
                  <Bottone aria-expanded={aperta === x.id} onClick={() => setAperta(aperta === x.id ? null : x.id)}>{aperta === x.id ? 'Chiudi' : 'Dettagli'}</Bottone>
                  {attuale ? <span className="ges-qui">aperto ora</span> : <Bottone primario onClick={() => { c.scegli(x.id); c.chiudi(); }}>Apri</Bottone>}
                </span>}
              </div>
              {aperta === x.id && !x.sospesa && <DettagliPersona c={c} f={f} x={x} altri={altri} />}
            </div>
          );
        })}
      </div>

      <p className="ges-sez">Chi ne fa parte</p>
      <div className="ges-righe">
        {f.membri.map((m) => {
          const sonoIo = m.utente_id === c.io.id;
          const legami = Object.entries(m.parentele).filter(([, r]) => r !== 'io').map(([pid, r]) => `${r} di ${nomePersona(pid)}`).join(' · ');
          const ultimoResp = m.ruolo === 'titolare' && titolari <= 1;
          return (
            <div key={m.utente_id} className="ges-riga ges-membro">
              <span className="av" style={{ background: sonoIo ? '#8C2F5C' : '#3F7D63' }} aria-hidden="true">{chi(m)[0]!.toUpperCase()}</span>
              <span className="ges-t"><b>{chi(m)}{sonoIo ? ' (tu)' : ''}</b><span>{[legami, m.email, daQuando(m)].filter(Boolean).join(' · ')}</span></span>
              <span className="ges-azioni ges-dx">
                {resp && !ultimoResp ? (
                  <select className="ges-ruolo-sel" aria-label={`Ruolo di ${chi(m)}`} value={m.ruolo}
                    onChange={(e) => {
                      const r = e.target.value as Ruolo;
                      if (!sonoIo && m.ruolo === 'titolare' && r !== 'titolare') {
                        setChiedi({ titolo: `Rendere ${chi(m)} «${RUOLI[r].nome.toLowerCase()}»`, sotto: `${chi(m)} è responsabile: per cambiarlo serve una richiesta, come per eliminare una scheda.`,
                          esegui: (prova) => c.esegui(() => chiama(z.unknown(), `/api/spazi/${f.id}/membri/${m.utente_id}`, { method: 'PATCH', body: JSON.stringify({ ruolo: r, prova }) }), 'Richiesta inviata: la trovi in «Richieste»') });
                        return;
                      }
                      if (sonoIo && r !== 'titolare' && !confirm('Non sarai più responsabile di questo gruppo: non potrai più invitare né cambiare ruoli. Continuare?')) return;
                      if (!sonoIo && r === 'titolare' && !confirm(`${chi(m)} diventa responsabile: potrà invitare, cambiare i ruoli e chiedere di eliminare le schede. Per 7 giorni non potrà confermare le richieste degli altri. Tutti i responsabili ricevono un avviso.`)) return;
                      void c.esegui(() => api.cambiaRuolo(f.id, m.utente_id, r), `${chi(m)}: ${RUOLI[r].nome.toLowerCase()}`);
                    }}>
                    {(['titolare', 'caregiver', 'lettore'] as const).map((r) => <option key={r} value={r}>{RUOLI[r].ico} {RUOLI[r].nome}</option>)}
                  </select>
                ) : <span className={`ges-ruolo r-${m.ruolo}`} title={RUOLI[m.ruolo].cosa}>{RUOLI[m.ruolo].ico} {RUOLI[m.ruolo].nome}</span>}
                {((resp && !sonoIo) || (sonoIo && !ultimoResp)) && (
                  <button type="button" className="ges-togli" onClick={() => {
                    if (!sonoIo && m.ruolo === 'titolare') {
                      setChiedi({ titolo: `Togliere ${chi(m)} da «${f.nome}»`, sotto: `${chi(m)} è responsabile: per toglierlo serve una richiesta, come per eliminare una scheda.`,
                        esegui: (prova) => c.esegui(() => chiama(z.unknown(), `/api/spazi/${f.id}/membri/${m.utente_id}`, { method: 'DELETE', body: JSON.stringify({ prova }) }), 'Richiesta inviata: la trovi in «Richieste»') });
                      return;
                    }
                    const domanda = sonoIo ? `Uscire da «${f.nome}»? Non vedrai più ${f.persone.map((x) => x.nome).join(', ') || 'questo gruppo'}.` : `Togliere ${chi(m)} da «${f.nome}»? Non vedra' più le sue persone.`;
                    if (!confirm(domanda)) return;
                    void c.esegui(() => api.togliMembro(f.id, m.utente_id), sonoIo ? `Sei uscito da «${f.nome}»` : `${chi(m)} non fa più parte del gruppo`);
                  }}>{sonoIo ? 'esci' : 'togli'}</button>
                )}
              </span>
            </div>
          );
        })}
        {f.inviti.map((i) => (
          <div key={i.id} className="ges-riga ges-membro ges-attesa">
            <span className="av ges-av-vuoto" aria-hidden="true">?</span>
            <span className="ges-t"><b>{i.email}</b><span>{[Object.entries(i.parentele).map(([pid, r]) => `${r} di ${nomePersona(pid)}`).join(' · '), `invitato il ${corto(giornoDi(i.creato))}`, `scade tra ${giorni(i.scade)} giorni`].filter(Boolean).join(' · ')}</span></span>
            <span className="ges-azioni ges-dx">
              <span className={`ges-ruolo r-${i.ruolo}`}>{RUOLI[i.ruolo].ico} {RUOLI[i.ruolo].nome}</span>
              <button type="button" className="ges-togli" onClick={() => void c.esegui(() => api.revocaInvito(f.id, i.id), 'Invito annullato')}>annulla</button>
            </span>
          </div>
        ))}
        {chiedi && <ConfermaFoglio titolo={chiedi.titolo} sotto={chiedi.sotto} chiudi={() => setChiedi(null)} esegui={chiedi.esegui} />}
        {f.richieste.length > 0 && <button type="button" className="ges-riga ges-richiesta" onClick={() => c.cambia('richieste')}>
          <span aria-hidden="true">🙋</span><span className="ges-t"><b>{f.richieste.length === 1 ? 'Una richiesta d\'aiuto' : `${f.richieste.length} richieste d'aiuto`}</b><span>qualcuno ha aggiunto una di queste persone e vorrebbe aiutarti</span></span><span aria-hidden="true">›</span>
        </button>}
      </div>
    </section>
  );
}

function DettagliPersona({ c, f, x, altri }: { c: Comune; f: Famiglia; x: Famiglia['persone'][number]; altri: Famiglia[] }) {
  const s = scelteRelazione(x.sesso as Sesso);
  const tutte = [...s.principali, ...s.altre];
  const [verso, setVerso] = useState('');
  const [chiedi, setChiedi] = useState(false);
  const resp = f.ruolo === 'titolare';
  const altriResp = f.membri.some((m) => m.ruolo === 'titolare' && m.utente_id !== c.io.id);
  const vedranno = (g: Famiglia) => g.membri.filter((m) => m.utente_id !== c.io.id).map(chi);
  const perderanno = f.membri.filter((m) => m.utente_id !== c.io.id && !altri.find((g) => g.id === verso)?.membri.some((n) => n.utente_id === m.utente_id)).map(chi);
  return (
    <div className="ges-dettagli">
      <label className="acc-lab" htmlFor={`rel-${x.id}`}>Chi è {x.nome} per te</label>
      <select id={`rel-${x.id}`} className="acc-campo" value={x.relazione} onChange={(e) => void c.esegui(() => api.parentela(x.id, e.target.value), 'Parentela salvata')}>
        <option value="">non indicato</option>
        {tutte.map((r) => <option key={r} value={r}>{r === 'io' ? 'sono io' : r === 'altro' ? "un'altra persona" : tuo(r)}</option>)}
      </select>
      <div className="ges-azioni" style={{ marginTop: 12 }}>
        <Bottone onClick={() => c.apriScheda(x.id)}>Scheda anagrafica</Bottone>
      </div>
      {resp && altri.length > 0 && <>
        <label className="acc-lab" htmlFor={`sp-${x.id}`} style={{ marginTop: 16 }}>Sposta in un altro gruppo</label>
        <select id={`sp-${x.id}`} className="acc-campo" value={verso} onChange={(e) => setVerso(e.target.value)}>
          <option value="">scegli il gruppo…</option>
          {altri.map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}
        </select>
        {verso && (() => {
          const g = altri.find((y) => y.id === verso)!;
          const nuovi = vedranno(g).filter((n) => !f.membri.some((m) => chi(m) === n));
          return <div className="acc-box">
            <p style={{ marginTop: 0 }}>{nuovi.length ? <>La vedranno anche: <b style={{ display: 'inline' }}>{nuovi.join(', ')}</b>. </> : null}
              {perderanno.length ? <>Non la vedranno più: <b style={{ display: 'inline' }}>{perderanno.join(', ')}</b>.</> : null}
              {!nuovi.length && !perderanno.length && 'Le persone che la vedono restano le stesse.'}</p>
            <div className="ges-azioni" style={{ marginTop: 10 }}>
              <Bottone primario onClick={() => altriResp ? setChiedi(true) : void c.esegui(() => api.sposta(x.id, verso), `${x.nome} ora è in «${g.nome}»`)}>Sposta {x.nome} in «{g.nome}»</Bottone>
            </div>
            {altriResp && <p className="ges-nota">In «{f.nome}» ci sono altri responsabili: spostarla è una richiesta (conferma di un altro e 7 giorni).</p>}
            {chiedi && <ConfermaFoglio titolo={`Spostare ${x.nome} in «${g.nome}»`} sotto={`In «${f.nome}» ci sono altri responsabili: portarla via è una richiesta, come eliminarla da lì.`} chiudi={() => setChiedi(false)}
              esegui={(prova) => c.esegui(() => chiama(z.unknown(), `/api/persone/${x.id}/sposta`, post({ spazio_id: verso, prova })), 'Richiesta inviata: la trovi in «Richieste»')} />}
          </div>;
        })()}
      </>}
    </div>
  );
}

/* ================================================================== inviti */

function Inviti({ c }: { c: Comune }) {
  const miei = c.famiglie.filter((f) => f.ruolo === 'titolare');
  const aperti = miei.flatMap((f) => f.inviti.map((i) => ({ ...i, f })));
  return <>
    <Titolo t="Inviti" sub="Chi inviti riceve un link via email, valido 7 giorni, e entra solo con l'indirizzo che hai scritto. Vede tutte le persone del gruppo per cui lo inviti." />
    {miei.length > 0 ? <div className="ges-azioni"><Bottone primario onClick={() => c.cambia(`invita:${miei[0]!.id}`)}>＋ Invita qualcuno</Bottone></div>
      : <p className="acc-sub">Gli inviti li manda il responsabile del gruppo.</p>}
    <p className="ges-sez">In attesa</p>
    <div className="ges-righe">
      {aperti.length === 0 && <p className="ges-vuoto">Nessun invito in attesa.</p>}
      {aperti.map((i) => (
        <div key={i.id} className="ges-riga">
          <span className="av ges-av-vuoto" aria-hidden="true">✉</span>
          <span className="ges-t"><b>{i.email}</b><span>per «{i.f.nome}» · {RUOLI[i.ruolo].nome.toLowerCase()} · scade tra {giorni(i.scade)} giorni</span></span>
          <span className="ges-azioni ges-dx">
            <Bottone onClick={() => c.cambia(`invita:${i.f.id}:${encodeURIComponent(i.email)}`)}>Rimanda</Bottone>
            <button type="button" className="ges-togli" onClick={() => void c.esegui(() => api.revocaInvito(i.f.id, i.id), 'Invito annullato')}>annulla</button>
          </span>
        </div>
      ))}
    </div>
  </>;
}

function Invita({ c, spazio, email: emailIniziale }: { c: Comune; spazio?: string | undefined; email: string }) {
  const miei = c.famiglie.filter((f) => f.ruolo === 'titolare');
  const [gruppo, setGruppo] = useState(miei.some((f) => f.id === spazio) ? spazio! : miei[0]?.id ?? '');
  const [email, setEmail] = useState(emailIniziale);
  const [ruolo, setRuolo] = useState<'caregiver' | 'lettore'>('caregiver');
  const [parentele, setParentele] = useState<Record<string, string>>({});
  const [link, setLink] = useState<string>();
  const [copiato, setCopiato] = useState(false);
  const [invio, setInvio] = useState(false);
  const f = miei.find((x) => x.id === gruppo);
  if (!f) return <><Titolo t="Invita qualcuno" indietro={() => c.cambia('inviti')} /><p className="acc-sub">Gli inviti li manda il responsabile del gruppo.</p></>;

  async function manda(ev: FormEvent) {
    ev.preventDefault();
    setInvio(true); c.setErrore(undefined);
    try {
      const r = await api.invita(gruppo, { email, ruolo, parentele: Object.fromEntries(Object.entries(parentele).filter(([, v]) => v)) });
      setLink(r.link); await c.fatto();
    } catch (x) { c.setErrore(messaggio(x)); } finally { setInvio(false); }
  }
  if (link) return <>
    <Titolo t="Invito mandato" sub={<>Abbiamo scritto a <b>{email}</b>. Se l'email non arriva, manda tu questo link (vale 7 giorni, solo per quell'indirizzo):</>} />
    <div className="acc-box ges-link"><span>{link}</span></div>
    <div className="ges-azioni" style={{ marginTop: 12 }}>
      <Bottone primario onClick={() => void navigator.clipboard.writeText(link).then(() => setCopiato(true)).catch(() => undefined)}>{copiato ? '✓ Copiato' : 'Copia il link'}</Bottone>
      <a className="ges-bt" href={`https://wa.me/?text=${encodeURIComponent(`Ti ho invitato su Quadro Clinico per seguire insieme ${f.persone.map((x) => x.nome).join(' e ')}: ${link}`)}`} target="_blank" rel="noreferrer">Manda su WhatsApp</a>
      <Bottone onClick={() => c.cambia('inviti')}>Fatto</Bottone>
    </div>
  </>;
  return (
    <form onSubmit={manda} className="ges-modulo">
      <Titolo t="Invita qualcuno" indietro={() => c.cambia('inviti')} sub="Riceve un link via email, valido 7 giorni. Entra solo con l'indirizzo che scrivi qui." />
      <label className="acc-lab" htmlFor="inv-email">Email</label>
      <input id="inv-email" className="acc-campo" type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nome@esempio.it" />

      {miei.length > 1 && <>
        <span className="acc-lab" style={{ marginTop: 18 }}>Per quale gruppo</span>
        <div className="acc-box" style={{ marginTop: 0, padding: '2px 14px' }} role="radiogroup">
          {miei.map((g) => <label key={g.id} className="acc-radio"><input type="radio" name="inv-gruppo" checked={gruppo === g.id} onChange={() => { setGruppo(g.id); setParentele({}); }} />
            <span>{g.nome}<small>{g.persone.map((x) => x.nome).join(', ') || 'nessuna persona'}</small></span></label>)}
        </div>
      </>}
      <p className="acc-nota">Vedra' {f.persone.length ? f.persone.map((x) => x.nome).join(', ') : 'le persone che aggiungerai'}: tutte le persone di «{f.nome}».</p>

      {f.persone.map((x) => (
        <div key={x.id} style={{ marginTop: 16 }}>
          <label className="acc-lab" htmlFor={`inv-rel-${x.id}`}>Chi è per {x.nome} <span className="ges-facolt">facoltativo</span></label>
          <select id={`inv-rel-${x.id}`} className="acc-campo" value={parentele[x.id] ?? ''} onChange={(e) => setParentele({ ...parentele, [x.id]: e.target.value })}>
            <option value="">non indicato</option>
            {SCELTE_INVITATO.map((r) => <option key={r} value={r}>{r === 'altro' ? "un'altra persona" : r}</option>)}
          </select>
        </div>
      ))}

      <span className="acc-lab" style={{ marginTop: 18 }}>Cosa può fare</span>
      <div className="acc-box" style={{ marginTop: 0, padding: '2px 14px' }} role="radiogroup">
        {(['caregiver', 'lettore'] as const).map((r) => (
          <label key={r} className="acc-radio"><input type="radio" name="inv-ruolo" checked={ruolo === r} onChange={() => setRuolo(r)} />
            <span>{RUOLI[r].ico} {RUOLI[r].nome}<small>{RUOLI[r].cosa}</small></span></label>
        ))}
      </div>
      <button className="acc-cta" style={{ marginTop: 20 }} disabled={invio}>{invio ? 'Invio…' : "Manda l'invito"}</button>
      <p className="acc-nota" style={{ textAlign: 'center' }}>Dopo potrai anche copiare il link e mandarlo tu, per esempio su WhatsApp.</p>
    </form>
  );
}

/* =============================================================== richieste */

function Richieste({ c }: { c: Comune }) {
  const tutte = c.famiglie.flatMap((f) => f.richieste.map((r) => ({ ...r, f })));
  return <>
    <Titolo t="Richieste" sub="Le decisioni della famiglia da confermare o fermare, e chi vorrebbe aiutarti a seguire una persona." />
    <RichiesteGestione esci={() => c.cambia('famiglie')} />
    <p className="ges-sez">Chi vorrebbe aiutarti</p>
    <p className="ges-nota">Qualcuno ha aggiunto su Quadro una persona che segui tu (stesso codice fiscale). Non gli abbiamo detto niente e non vede niente: se lo conosci, invitalo; altrimenti ignora.</p>
    <div className="ges-righe">
      {tutte.length === 0 && <p className="ges-vuoto">Nessuna richiesta.</p>}
      {tutte.map((r) => (
        <div key={r.id} className="ges-riga ges-req">
          <span className="av" style={{ background: '#2E5FA3' }} aria-hidden="true">{chi(r)[0]!.toUpperCase()}</span>
          <span className="ges-t"><b>{chi(r)} <span className="ges-email">({r.email})</span></b>
            <span>ha aggiunto {r.persona} il {corto(giornoDi(r.creato))} e vorrebbe aiutarti · gruppo «{r.f.nome}»</span></span>
          <span className="ges-azioni ges-dx">
            <Bottone primario onClick={() => c.cambia(`invita:${r.f.id}:${encodeURIComponent(r.email)}`)}>Invita</Bottone>
            <Bottone onClick={() => void c.esegui(() => api.ignoraRichiesta(r.id), 'Richiesta ignorata')}>Ignora</Bottone>
          </span>
        </div>
      ))}
    </div>
  </>;
}

/* ================================================================= account */

/** Chiaro o scuro: due righe, la scelta vale su questo dispositivo. */
function Aspetto() {
  const [t, setT] = useState<Tema>(temaScelto);
  const voce = (k: Tema, ico: string, nome: string, sotto: string) => (
    <button type="button" className="ges-riga" aria-pressed={t === k} onClick={() => { scegliTema(k); setT(k); }}>
      <span className="ges-ico" aria-hidden="true">{ico}</span>
      <span className="ges-t"><b>{nome}</b><span>{sotto}</span></span>
      {t === k && <span className="ges-stato on">in uso</span>}
    </button>
  );
  return <>
    <p className="ges-sez">Aspetto</p>
    <div className="ges-righe">
      {voce('chiaro', '☀️', 'Chiaro', 'fondo chiaro, il più facile da leggere di giorno')}
      {voce('scuro', '🌙', 'Scuro', 'fondo scuro, riposa gli occhi la sera')}
    </div>
    <p className="ges-nota" style={{ fontSize: 13, color: 'var(--ink-3)', margin: '6px 2px 0' }}>Vale su questo dispositivo.</p>
  </>;
}

function Account({ c }: { c: Comune }) {
  const [nome, setNome] = useState<string | null>(null);
  const profilo = c.famiglie.flatMap((f) => f.persone).find((x) => x.relazione === 'io');
  async function salva(ev: FormEvent) {
    ev.preventDefault();
    if (nome === null) return;
    try { c.ioCambiato(await api.mioNome(nome.trim())); setNome(null); await c.fatto('Nome salvato'); } catch (x) { c.setErrore(messaggio(x)); }
  }
  return <>
    <Titolo t="Il tuo account" />
    <div className="ges-righe">
      {nome === null ? (
        <div className="ges-riga">
          <span className="av av-g" style={{ background: '#8C2F5C' }} aria-hidden="true">{(c.io.nome || c.io.email)[0]!.toUpperCase()}</span>
          <span className="ges-t"><b className="tit" style={{ fontSize: 21 }}>{c.io.nome || 'Senza nome'}</b><span>{c.io.email}</span></span>
          <span className="ges-dx"><Bottone onClick={() => setNome(c.io.nome)}>Modifica</Bottone></span>
        </div>
      ) : (
        <form onSubmit={salva} className="ges-rinomina">
          <label className="acc-lab" htmlFor="acc-nome">Come ti chiami</label>
          <input id="acc-nome" className="acc-campo" value={nome} onChange={(e) => setNome(e.target.value)} required maxLength={80} autoComplete="name" autoFocus />
          <div className="ges-azioni"><button className="ges-bt p">Salva</button><Bottone onClick={() => setNome(null)}>Annulla</Bottone></div>
        </form>
      )}
    </div>

    <p className="ges-sez">Il tuo profilo di salute</p>
    <div className="ges-righe">
      {profilo ? <div className="ges-riga"><span className="ges-ico" aria-hidden="true">🙂</span><span className="ges-t"><b>{nomeDi(profilo)}</b><span>segui anche la tua salute</span></span>
        <span className="ges-dx"><Bottone onClick={() => { c.scegli(profilo.id); c.chiudi(); }}>Apri</Bottone></span></div>
        : <div className="ges-riga"><span className="ges-ico" aria-hidden="true">🙂</span><span className="ges-t"><b>Vuoi tenere in ordine anche la tua salute?</b><span>aggiungi te stesso, scegliendo «Sono io»</span></span>
          <span className="ges-dx"><Bottone onClick={() => c.cambia('nuova-persona')}>Aggiungi</Bottone></span></div>}
    </div>

    <Aspetto />

    <p className="ges-sez">Come entri</p>
    <div className="ges-righe">
      <div className="ges-riga"><span className="ges-ico" aria-hidden="true">✉️</span><span className="ges-t"><b>Codice via email</b><span>ogni volta un codice nuovo, valido 10 minuti</span></span><span className="ges-stato on">attivo</span></div>
    </div>
    <Dispositivi c={c} />

    <p className="ges-sez">I tuoi gruppi</p>
    <div className="ges-righe">
      {c.famiglie.map((f) => (
        <button type="button" key={f.id} className="ges-riga" onClick={() => c.cambia('famiglie')}>
          <span className="ges-ico" aria-hidden="true">👥</span>
          <span className="ges-t"><b>{f.nome}</b><span>{f.persone.map((x) => [x.nome, tuo(x.relazione)].filter(Boolean).join(', ')).join(' · ') || 'nessuna persona'}</span></span>
          <span className={`ges-ruolo r-${f.ruolo}`}>{RUOLI[f.ruolo].ico} {RUOLI[f.ruolo].nome}</span>
        </button>
      ))}
    </div>

    <Ammessi />
    <Sospensioni />

    <div className="ges-azioni" style={{ marginTop: 26 }}>
      <Bottone onClick={c.esci} title="Esci e rientra con un altro indirizzo email">Cambia account</Bottone>
      <Bottone onClick={c.esci}>Esci</Bottone>
    </div>
    <CancellaAccount />
  </>;
}

/** 19 · blocco 9: solo per chi amministra Quadro. Chi entra nella prova: si aggiunge un'email e parte l'invito. */
function Ammessi() {
  const Riga = z.object({ email: z.string(), aggiunto: z.string(), usato: z.string().nullable() });
  const [lista, setLista] = useState<z.infer<typeof Riga>[] | null>(null);
  const [email, setEmail] = useState('');
  const [errore, setErrore] = useState('');
  const [ok, setOk] = useState('');
  const carica = useCallback(async () => { try { setLista(await chiama(z.array(Riga), '/api/ammessi')); } catch { setLista(null); } }, []);
  useEffect(() => { void carica(); }, [carica]);
  if (!lista) return null;   // chi non amministra non vede niente
  const fai = async (f: () => Promise<unknown>, testo: string) => { setErrore(''); setOk(''); try { await f(); setOk(testo); setEmail(''); await carica(); } catch (x) { setErrore(messaggio(x)); } };
  return <>
    <p className="ges-sez">Chi entra nella prova</p>
    <p className="ges-nota">Quadro è su invito: entra chi è invitato in una famiglia o chi aggiungi qui. Aggiungendo un’email parte un invito, senza dati di nessuno.</p>
    <form className="ges-rinomina" onSubmit={(e) => { e.preventDefault(); void fai(() => chiama(z.unknown(), '/api/ammessi', post({ email })), `Invito mandato a ${email.trim().toLowerCase()}`); }}>
      <label className="acc-lab" htmlFor="amm-email">Email da invitare</label>
      <input id="amm-email" className="acc-campo" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nome@esempio.it" required />
      <div className="ges-azioni"><button className="ges-bt p">Invita alla prova</button></div>
    </form>
    {ok && <p className="ges-ok" role="status">✓ {ok}</p>}
    {errore && <p className="acc-err" role="alert">{errore}</p>}
    <div className="ges-righe">
      {lista.length === 0 && <p className="ges-vuoto">Nessuno, per ora.</p>}
      {lista.map((x) => <div key={x.email} className="ges-riga"><span className="ges-ico" aria-hidden="true">{x.usato ? '✅' : '✉️'}</span>
        <span className="ges-t"><b>{x.email}</b><span>{x.usato ? `entrato il ${corto(giornoDi(x.usato))}` : `invitato il ${corto(giornoDi(x.aggiunto))} · non ancora entrato`}</span></span>
        {!x.usato && <span className="ges-dx"><button type="button" className="ges-togli" onClick={() => void fai(() => chiama(z.unknown(), '/api/ammessi/togli', post({ email: x.email })), 'Invito tolto')}>togli</button></span>}
      </div>)}
    </div>
  </>;
}

/** Termini §4.5 (mockup Sos1, Sos4): solo per chi amministra Quadro. Si trova la scheda dal codice fiscale della
 *  segnalazione, senza vederne nome né dati; si sospende, si riattiva o si cancella con il riferimento della richiesta. */
const MOTIVI_SOSP = [
  ['consenso_negato', '✋', 'La persona dice di non aver dato il permesso', ''],
  ['conflitto', '⚖️', 'Conflitto fra familiari', ''],
  ['rappresentante', '🏛️', 'Dubbio sul rappresentante legale', 'nomina scaduta o senza poteri sulla salute'],
] as const;
const METODO: Record<string, string> = { firma_grafica: 'firmato col dito', modulo_caricato: 'con modulo caricato', otp_email: 'confermato via email', dimostrativo: 'dimostrativo' };
function Sospensioni() {
  const Aperta = z.object({ id: z.string(), persona_id: z.string(), motivo: z.string(), riferimento: z.string(), dal: z.string() });
  const Trovata = z.object({ persona_id: z.string(), creato: z.string(), stato: z.string(), responsabili: z.number(), consenso: z.string().nullable(), sospesa_dal: z.string().nullable() });
  const [aperte, setAperte] = useState<z.infer<typeof Aperta>[] | null>(null);
  const [cf, setCf] = useState('');
  const [trovate, setTrovate] = useState<z.infer<typeof Trovata>[] | null>(null);
  const [scelta, setScelta] = useState<string | null>(null);
  const [motivo, setMotivo] = useState<string | null>(null);
  const [rif, setRif] = useState('');
  const [chiudi, setChiudi] = useState<{ id: string; rif: string } | null>(null);
  const [errore, setErrore] = useState('');
  const [ok, setOk] = useState('');
  const carica = useCallback(async () => { try { setAperte(await chiama(z.array(Aperta), '/api/amministrazione/sospensioni')); } catch { setAperte(null); } }, []);
  useEffect(() => { void carica(); }, [carica]);
  if (!aperte) return null;   // chi non amministra non vede niente
  const fai = async (f: () => Promise<unknown>, testo: string) => {
    setErrore(''); setOk('');
    try { await f(); setOk(testo); setTrovate(null); setScelta(null); setMotivo(null); setRif(''); setCf(''); setChiudi(null); await carica(); } catch (x) { setErrore(messaggio(x)); }
  };
  const giorni = (d: string) => Math.max(0, Math.floor((Date.now() - Date.parse(d)) / 86_400_000));
  return <>
    <p className="ges-sez">Schede sospese</p>
    <div className="ges-righe">
      {aperte.length === 0 && <p className="ges-vuoto">Nessuna, per ora.</p>}
      {aperte.map((x) => <div key={x.id} className="ges-riga" style={{ flexWrap: 'wrap' }}>
        <span className="ges-ico" aria-hidden="true">🔒</span>
        <span className="ges-t"><b>Sospesa da {giorni(x.dal)} giorni</b><span>{MOTIVI_SOSP.find((m) => m[0] === x.motivo)?.[2]} · {x.riferimento}</span></span>
        {chiudi?.id === x.id ? <form style={{ width: '100%' }} onSubmit={(e) => { e.preventDefault(); void fai(() => chiama(z.unknown(), `/api/amministrazione/sospensioni/${x.id}/cancella`, post({ riferimento: chiudi.rif })), 'Scheda cancellata'); }}>
          <label className="acc-lab" htmlFor={`rif-${x.id}`}>Riferimento della richiesta di cancellazione</label>
          <input id={`rif-${x.id}`} className="acc-campo" value={chiudi.rif} onChange={(e) => setChiudi({ id: x.id, rif: e.target.value })} placeholder="Modulo C firmato, 15/12" required minLength={3} />
          <div className="ges-azioni"><button className="ges-bt" type="button" onClick={() => setChiudi(null)}>Annulla</button><button className="ges-bt p">Cancella la scheda</button></div>
        </form> : <span className="ges-azioni ges-dx">
          <button type="button" className="ges-bt p" onClick={() => void fai(() => chiama(z.unknown(), `/api/amministrazione/sospensioni/${x.id}/riattiva`, post({})), 'Scheda riattivata: i responsabili sono avvisati')}>Riattiva</button>
          <button type="button" className="ges-bt" onClick={() => setChiudi({ id: x.id, rif: '' })}>Cancella…</button>
        </span>}
      </div>)}
    </div>
    <p className="ges-sez">Sospendi una scheda</p>
    <p className="ges-nota">Dal codice fiscale della segnalazione. Non vedi nome, documenti né dati: solo quanto serve a capire che è quella giusta. La ricerca va nel registro.</p>
    <form className="ges-rinomina" onSubmit={(e) => { e.preventDefault(); setErrore(''); setOk(''); chiama(z.array(Trovata), '/api/amministrazione/schede/cerca', post({ codice_fiscale: cf })).then((r) => { setTrovate(r); setScelta(r.length === 1 ? r[0]!.persona_id : null); }).catch((x) => setErrore(messaggio(x))); }}>
      <label className="acc-lab" htmlFor="sos-cf">Codice fiscale</label>
      <input id="sos-cf" className="acc-campo" value={cf} onChange={(e) => setCf(e.target.value.toUpperCase())} maxLength={16} autoCapitalize="characters" required />
      <div className="ges-azioni"><button className="ges-bt">Cerca</button></div>
    </form>
    {trovate && <div className="ges-righe">
      {trovate.length === 0 && <p className="ges-vuoto">Nessuna scheda con questo codice fiscale.</p>}
      {trovate.map((t) => <button key={t.persona_id} type="button" className="ges-riga" aria-pressed={scelta === t.persona_id} disabled={Boolean(t.sospesa_dal)} onClick={() => setScelta(t.persona_id)}>
        <span className="ges-ico" aria-hidden="true">{scelta === t.persona_id ? '✅' : '📁'}</span>
        <span className="ges-t"><b>Una scheda{t.sospesa_dal ? ' · già sospesa' : ''}</b><span>in una famiglia con {t.responsabili} {t.responsabili === 1 ? 'responsabile' : 'responsabili'} · creata il {corto(giornoDi(t.creato))} · {t.consenso ? `permesso ${METODO[t.consenso] ?? t.consenso}` : 'senza permesso registrato'}</span></span>
      </button>)}
    </div>}
    {scelta && <form onSubmit={(e) => { e.preventDefault(); if (motivo) void fai(() => chiama(z.unknown(), '/api/amministrazione/sospensioni', post({ persona_id: scelta, motivo, riferimento: rif })), 'Scheda sospesa: i responsabili ricevono subito l’avviso'); }}>
      <p className="ges-sez">Perché</p>
      <div className="ges-righe">
        {MOTIVI_SOSP.map(([id, ico, t, sotto]) => <button key={id} type="button" className="ges-riga" aria-pressed={motivo === id} onClick={() => setMotivo(id)}>
          <span className="ges-ico" aria-hidden="true">{motivo === id ? '✅' : ico}</span><span className="ges-t"><b>{t}</b>{sotto && <span>{sotto}</span>}</span>
        </button>)}
      </div>
      <label className="acc-lab" htmlFor="sos-rif">Riferimento della segnalazione</label>
      <input id="sos-rif" className="acc-campo" value={rif} onChange={(e) => setRif(e.target.value)} placeholder="email del 14/12 a supporto@" required minLength={3} maxLength={200} />
      <div className="ges-azioni"><button className="ges-bt p" disabled={!motivo}>Sospendi</button></div>
    </form>}
    {ok && <p className="ges-ok" role="status">✓ {ok}</p>}
    {errore && <p className="acc-err" role="alert">{errore}</p>}
  </>;
}

/** Face ID, Touch ID, impronte: i dispositivi da cui si entra senza codice. */
function Dispositivi({ c }: { c: Comune }) {
  const [lista, setLista] = useState<PasskeyMia[] | null>(null);
  const [rinomina, setRinomina] = useState<{ id: string; nome: string } | null>(null);
  const [invio, setInvio] = useState(false);
  const sblocco = passkey.nomeSblocco();
  const qui = passkey.idQui();
  const ricarica = useCallback(async () => { try { setLista(await api.passkey()); } catch (x) { c.setErrore(messaggio(x)); } }, [c]);
  useEffect(() => { void ricarica(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const attivaQui = lista !== null && passkey.supportata() && !lista.some((p) => p.id === qui);
  const ico = (n: string) => (/iPhone|Android|iPad/i.test(n) ? '📱' : /Mac|Windows|Linux|Chromebook/i.test(n) ? '💻' : '🔑');

  async function attiva() {
    setInvio(true); c.setErrore(undefined);
    try { const p = await passkey.attiva(); await ricarica(); await c.fatto(`${sblocco} attivo su «${p.nome}»`); }
    catch (x) { if (!passkey.annullato(x)) c.setErrore(x instanceof Error && 'stato' in x ? x.message : `Non sono riuscito ad attivare ${sblocco} su questo dispositivo.`); }
    finally { setInvio(false); }
  }
  async function salvaNome(ev: FormEvent) {
    ev.preventDefault();
    if (!rinomina) return;
    try { await api.rinominaPasskey(rinomina.id, rinomina.nome); setRinomina(null); await ricarica(); } catch (x) { c.setErrore(messaggio(x)); }
  }
  async function togli(p: PasskeyMia) {
    if (!confirm(`Togliere «${p.nome}»? Da lì si entrerà di nuovo con il codice via email.`)) return;
    try {
      await api.togliPasskey(p.id);
      if (p.id === qui) passkey.dimenticaQui();
      await ricarica(); await c.fatto(`«${p.nome}» tolto`);
    } catch (x) { c.setErrore(messaggio(x)); }
  }
  return <>
    <p className="ges-sez">Face ID, Touch ID e impronte</p>
    <div className="ges-righe">
      {lista === null && <p className="ges-vuoto">Carico…</p>}
      {lista?.length === 0 && <p className="ges-vuoto">Nessuno, per ora: entri con il codice via email.</p>}
      {lista?.map((p) => rinomina?.id === p.id ? (
        <form key={p.id} onSubmit={salvaNome} className="ges-rinomina" style={{ padding: '12px 0' }}>
          <label className="acc-lab" htmlFor={`pk-${p.id}`}>Nome del dispositivo</label>
          <input id={`pk-${p.id}`} className="acc-campo" value={rinomina.nome} onChange={(e) => setRinomina({ ...rinomina, nome: e.target.value })} maxLength={60} required autoFocus />
          <div className="ges-azioni"><button className="ges-bt p">Salva</button><Bottone onClick={() => setRinomina(null)}>Annulla</Bottone></div>
        </form>
      ) : (
        <div key={p.id} className="ges-riga">
          <span className="ges-ico" aria-hidden="true">{ico(p.nome)}</span>
          <span className="ges-t"><b>{p.nome}{p.id === qui && <span className="ges-questo"> · questo</span>}</b>
            <span>{[`attivato il ${corto(giornoDi(p.creata))}`, p.ultimo_uso ? `usato il ${corto(giornoDi(p.ultimo_uso))}` : 'mai usato', p.sincronizzata ? 'anche sui tuoi altri dispositivi' : ''].filter(Boolean).join(' · ')}</span></span>
          <span className="ges-azioni ges-dx">
            <button type="button" className="ges-togli ges-neutro" onClick={() => setRinomina({ id: p.id, nome: p.nome })}>rinomina</button>
            <button type="button" className="ges-togli" onClick={() => void togli(p)}>togli</button>
          </span>
        </div>
      ))}
    </div>
    {attivaQui && <div className="ges-azioni" style={{ marginTop: 12 }}><Bottone onClick={() => void attiva()} disabled={invio}>{invio ? 'Aspetto lo sblocco…' : `＋ Attiva ${sblocco} su questo dispositivo`}</Bottone></div>}
    <p className="acc-nota">Se li togli tutti, entri di nuovo con il codice via email. Ogni attivazione e ogni rimozione ti arriva anche per email, così te ne accorgi se non sei stato tu.</p>
  </>;
}

/* ================================================================= privacy */

const NOMI_CONSENSO: Record<string, string> = { termini: "Termini d'uso", privacy: 'Informativa privacy', dati_salute: 'Dati di salute di una persona', ai_estrazione: 'Trascrizione dei referti con AI', rappresentanza: 'Rappresentanza legale' };
function Privacy({ c }: { c: Comune }) {
  const [consensi, setConsensi] = useState<Consenso[] | null>(null);
  useEffect(() => { api.consensi().then(setConsensi).catch(() => setConsensi([])); }, []);
  const persone = useMemo(() => new Map(c.famiglie.flatMap((f) => f.persone).map((x) => [x.id, x.nome])), [c.famiglie]);
  return <>
    <Titolo t="Privacy e consensi" sub="I dati restano in Europa e li vede solo chi fa parte del gruppo. Quadro non dà pareri medici. Ogni lettura e modifica resta registrata." />
    <p className="ges-sez">Il permesso delle persone che segui</p>
    <div className="ges-righe">
      {c.seguite.filter((x) => x.ruolo === 'titolare').map((x) => (
        <button key={x.id} type="button" className="ges-riga" onClick={() => c.cambia(`permesso:${x.id}`)}>
          <span className="ges-ico" aria-hidden="true">{x.stato === 'bozza' ? '✍️' : x.consenso_da_completare ? '⚠️' : '✅'}</span>
          <span className="ges-t"><b>{nomeDi(x)}</b><span>{x.stato === 'bozza' ? 'in bozza: manca il permesso' : x.consenso_da_completare ? 'consenso da completare' : 'permesso dato, con la sua prova'}</span></span><span aria-hidden="true">›</span></button>))}
    </div>
    <p className="ges-sez">Consensi che hai dato</p>
    <div className="ges-righe">
      {consensi === null && <p className="ges-vuoto">Carico…</p>}
      {consensi?.map((k) => {
        const per = k.persona_id ? persone.get(k.persona_id) : null;
        return <div key={k.id} className="ges-riga"><span className="ges-ico" aria-hidden="true">📄</span>
          <span className="ges-t"><b>{NOMI_CONSENSO[k.tipo] ?? k.tipo}{per ? ` · ${per}` : ''}</b><span>dato il {corto(giornoDi(k.dato))} · versione {k.versione_documento}</span></span></div>;
      })}
    </div>
    <ScaricaDati seguite={c.seguite} />
    <p className="ges-sez">Chi ha visto cosa</p>
    <div className="ges-righe">
      {c.seguite.filter((x) => x.ruolo === 'titolare').map((x) => (
        <button key={x.id} type="button" className="ges-riga" onClick={() => c.cambia(`registro:${x.id}`)}>
          <span className="ges-ico" aria-hidden="true">👁</span><span className="ges-t"><b>{nomeDi(x)}</b><span>chi ha aperto, aggiunto, cambiato o scaricato, e quando</span></span><span aria-hidden="true">›</span></button>))}
    </div>
  </>;
}

/* =========================================================== nuove cose */

function NuovoGruppo({ c }: { c: Comune }) {
  const [nome, setNome] = useState('');
  const [invio, setInvio] = useState(false);
  async function crea(ev: FormEvent) {
    ev.preventDefault();
    setInvio(true);
    try { const s = await api.creaSpazio(nome.trim()); await c.fatto(`Gruppo «${s.nome}» creato`); c.cambia(`nuova-persona:${s.id}`); }
    catch (x) { c.setErrore(messaggio(x)); setInvio(false); }
  }
  return (
    <form onSubmit={crea} className="ges-modulo">
      <Titolo t="Nuovo gruppo o famiglia" indietro={() => c.cambia('famiglie')}
        sub="Per tenere separate cose diverse: la famiglia d'origine con i genitori, la tua con tua moglie e i figli, un amico. Chi inviti in un gruppo vede tutte le sue persone, e solo quelle." />
      <label className="acc-lab" htmlFor="ng-nome">Nome</label>
      <input id="ng-nome" className="acc-campo" value={nome} onChange={(e) => setNome(e.target.value)} required maxLength={80} placeholder="es. Casa nostra, Famiglia Bianchi, Amici" autoFocus />
      <button className="acc-cta" style={{ marginTop: 20 }} disabled={invio || !nome.trim()}>{invio ? 'Creo…' : 'Crea e aggiungi una persona'}</button>
    </form>
  );
}

function NuovaPersonaPagina({ c, spazio }: { c: Comune; spazio?: string | undefined }) {
  const gruppi = c.famiglie.filter((f) => f.ruolo !== 'lettore').map((f) => ({ id: f.id, nome: f.nome }));
  return (
    <div className="ges-modulo">
      <Titolo t="Aggiungi una persona" indietro={() => c.cambia('famiglie')}
        sub="Un familiare, un amico o te stesso. Potrai invitare chi ti aiuta." />
      <ModuloPersona gruppi={gruppi} {...(spazio ? { gruppo: spazio } : {})} etichetta={(n) => `Aggiungi ${n}`}
        dopo={async (nuova) => { await c.fatto(`${nuova.nome} aggiunto`); c.scegli(nuova.id); c.cambia('famiglie'); }} />
    </div>
  );
}
