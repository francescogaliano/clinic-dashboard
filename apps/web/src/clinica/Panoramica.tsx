/*
 * Funzioni comuni della vecchia scheda Oggi, che resta come Oggi.tsx (12/12/2026): impegni aperti
 * in ordine e il «riepilogo da leggere al medico». Niente giudizi sui valori (regola 5).
 */
import { nomeDiagnosi } from './DaScrivere';
import type { Farmaco, Impegno } from '@quadro/shared';
import { corto, gg, cortoEv, ilEv } from './comuni';
import type { Dati } from './dati';
import { dosiPreviste, giorniIndietro } from './scorte';

export const quandoImpegno = (s: Impegno) => s.data ?? s.entro ?? '';
export function impegniAperti(agenda: Impegno[]) {
  return agenda.filter((s) => !s.fatto).sort((a, b) => {
    const x = gg(quandoImpegno(a)), y = gg(quandoImpegno(b));
    if (Number.isNaN(x) && Number.isNaN(y)) return 0;
    if (Number.isNaN(x)) return 1;
    if (Number.isNaN(y)) return -1;
    return x - y;
  });
}

/**
 * «Riepilogo per il medico»: solo fatti registrati, nessun giudizio sui valori (regola 5).
 * Prova del 13/12: niente più «e altri 1» che nasconde una terapia; ci sono le allergie, gli ultimi
 * valori dei parametri che si seguono (come stampati, con la data) e tutte le visite già fissate.
 */
export function comeStaAndando(d: Dati): string[] {
  const out: string[] = [];
  const presso = (dove: string) => (dove ? ` presso ${dove}` : '');
  if (d.profilo.riassunto) out.push(d.profilo.riassunto);
  if (d.profilo.allergie?.trim()) out.push(`Allergie: ${d.profilo.allergie.trim()}.`);
  const att = d.condizioni.filter((p) => p.stato === 'attivo'), cro = d.condizioni.filter((p) => p.stato === 'cronico' || p.stato === 'esito');
  const parti = [cro.length ? `croniche o esiti: ${cro.map(nomeDiagnosi).join(', ')}` : '', att.length ? `in corso: ${att.map(nomeDiagnosi).join(', ')}` : ''].filter(Boolean);
  if (parti.length) out.push(`Diagnosi registrate — ${parti.join(' · ')}.`);
  const far = d.farmaci.filter((f) => !f.sospeso);
  if (far.length) out.push(`In terapia con: ${far.map((f: Farmaco) => [f.nome, f.dose, f.freq].filter(Boolean).join(' ')).join('; ')}.`);
  /* gli ultimi valori dei parametri seguiti dalle diagnosi: com'è stampato sul referto, e quando */
  const seguiti = [...new Set(d.condizioni.filter((p) => p.stato !== 'risolto' && p.analita_id).map((p) => p.analita_id!))];
  const valori = seguiti.map((id) => {
    const a = d.analiti.find((x) => x.id === id);
    const m = d.misure.filter((x) => x.analita_id === id).sort((x, y) => y.data.localeCompare(x.data))[0];
    return a && m ? `${a.nome} ${m.valore !== null ? String(m.valore).replace('.', ',') : m.testo}${m.um ? ` ${m.um}` : ''} (${cortoEv(m)})` : '';
  }).filter(Boolean);
  if (valori.length) out.push(`Ultimi valori registrati: ${valori.join('; ')}.`);
  const recenti = d.eventi.filter((e) => gg(e.data) >= -30 && gg(e.data) <= 0).sort((a, b) => b.data.localeCompare(a.data));
  if (!recenti.length) out.push("Nell'ultimo mese non è stato registrato nulla di nuovo.");
  else out.push(`Negli ultimi 30 giorni: ${recenti.map((e) => `${e.tit}${presso(e.dove)} (${cortoEv(e)})`).join('; ')}.`);
  const prev = dosiPreviste(d.farmaci, 30);
  if (prev > 0) {
    const prese = d.dosi.filter((x) => !x.slot.startsWith('bisogno') && x.giorno >= giorniIndietro(30)[0]!).length;
    /* chi non segna le dosi non deve far leggere al medico «0 di 47»: sembrerebbe che non le abbia prese */
    if (prese > 0) out.push(`Dosi segnate come prese negli ultimi 30 giorni: ${Math.min(prese, prev)} di ${prev} previste.`);
  }
  const ap = impegniAperti(d.agenda);
  const late = ap.filter((s) => s.data && gg(s.data) < 0);
  if (late.length) out.push(`${late.length === 1 ? '1 impegno in ritardo' : `${late.length} impegni in ritardo`}: ${late.map((s) => `${s.tit} (${cortoEv(s)})`).join(', ')}.`);
  const fissati = ap.filter((s) => s.data && gg(s.data) >= 0 && ['visita', 'esame', 'imaging'].includes(s.tipo));
  if (fissati.length) out.push(`Visite ed esami già fissati: ${fissati.map((s) => `${s.tit} ${ilEv(s)}${presso(s.dove)}`).join('; ')}.`);
  const daPren = ap.filter((s) => !s.data && ['visita', 'esame', 'imaging'].includes(s.tipo));
  if (daPren.length) out.push(`Da prenotare: ${daPren.map((s) => `${s.tit}${s.entro ? ` (entro il ${corto(s.entro)})` : ''}`).join('; ')}.`);
  return out;
}
