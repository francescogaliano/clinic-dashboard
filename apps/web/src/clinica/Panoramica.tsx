/*
 * Funzioni comuni della vecchia scheda Oggi, che resta come Oggi.tsx (12/12/2026): impegni aperti
 * in ordine e il «riepilogo da leggere al medico». Niente giudizi sui valori (regola 5).
 */
import type { Farmaco, Impegno } from '@quadro/shared';
import { corto, gg } from './comuni';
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

/** «Come sta andando»: solo fatti registrati, nessun giudizio sui valori (regola 5). */
export function comeStaAndando(d: Dati): string[] {
  const elenco = (a: string[], max = 3) => (a.length > max ? `${a.slice(0, max).join(', ')} e altri ${a.length - max}` : a.join(', '));
  const out: string[] = [];
  if (d.profilo.riassunto) out.push(d.profilo.riassunto);
  const att = d.condizioni.filter((p) => p.stato === 'attivo'), cro = d.condizioni.filter((p) => p.stato === 'cronico' || p.stato === 'esito');
  const parti = [cro.length ? `condizioni croniche/esiti: ${elenco(cro.map((x) => x.nome), 4)}` : '', att.length ? `in corso: ${elenco(att.map((x) => x.nome), 4)}` : ''].filter(Boolean);
  if (parti.length) out.push(`Condizioni registrate — ${parti.join(' · ')}.`);
  const far = d.farmaci.filter((f) => !f.sospeso);
  if (far.length) out.push(`In terapia con ${elenco(far.map((f: Farmaco) => [f.nome, f.dose, f.freq].filter(Boolean).join(' ')), 4)}.`);
  const recenti = d.eventi.filter((e) => gg(e.data) >= -30);
  if (!recenti.length) out.push("Nell'ultimo mese non è stato registrato nulla di nuovo.");
  else out.push(`Negli ultimi 30 giorni: ${recenti.slice(0, 4).map((e) => `${e.tit}${e.dove ? ` @ ${e.dove}` : ''} (${corto(e.data)})`).join('; ')}${recenti.length > 4 ? ` e altri ${recenti.length - 4}` : ''}.`);
  const prev = dosiPreviste(d.farmaci, 30);
  if (prev > 0) {
    const prese = d.dosi.filter((x) => !x.slot.startsWith('bisogno') && x.giorno >= giorniIndietro(30)[0]!).length;
    out.push(`Dosi segnate come prese negli ultimi 30 giorni: ${Math.min(prese, prev)} di ${prev} previste.`);
  }
  const ap = impegniAperti(d.agenda);
  const late = ap.filter((s) => s.data && gg(s.data) < 0);
  if (late.length) out.push(`${late.length === 1 ? '1 impegno in ritardo' : `${late.length} impegni in ritardo`}: ${late.map((s) => `${s.tit} (${corto(s.data)})`).join(', ')}.`);
  const pross = ap.filter((s) => s.data && gg(s.data) >= 0 && gg(s.data) <= 30);
  if (pross.length) out.push(`Prossimi impegni: ${pross.slice(0, 4).map((s) => `${s.tit} il ${corto(s.data)}`).join(', ')}.`);
  return out;
}
