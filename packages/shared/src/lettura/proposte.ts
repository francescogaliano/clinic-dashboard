/*
 * Dall'estrazione alle forme che l'API accetta: evento, misure, diagnosi, medicine,
 * impegni, medico. Niente si salva da solo: e' la «bozza» che la schermata di
 * revisione mostra, riga per riga, con la provenienza e lo stato di ogni abbinamento.
 *
 * Le forme sono quelle di creazione di packages/shared (NuovoEvento, NuovaMisura,
 * NuovaCondizione, NuovoFarmaco, NuovoImpegno, NuovoMedico): le prove le passano
 * dagli schemi Zod, cosi' una bozza confermata entra nel database senza adattamenti.
 */
import type { NuovaCondizione, NuovoEvento, NuovoFarmaco, NuovoImpegno, NuovoMedico, NuovaMisura } from '../index';
import { AREA_DISCIPLINA, type Estrazione, type Provenienza, type ValoreProposto } from './estrai';

/** Il parametro della persona collegato a una voce del catalogo, se c'e' gia'. */
export type ParametroPersona = { id: string; catalogo: string | null };
export type MedicoRubrica = { id: string; nome: string };

export type Bozza = {
  evento: NuovoEvento;
  misure: { misura: Omit<NuovaMisura, 'analita_id'> & { analita_id: string | null }; voce: string | null; stato: ValoreProposto['parametro']['stato']; da_verificare: string | null; da: Provenienza }[];
  condizioni: { condizione: NuovaCondizione; da: Provenienza }[];
  farmaci: { farmaco: NuovoFarmaco; da: Provenienza }[];
  impegni: { impegno: NuovoImpegno; da: Provenienza }[];
  medico: { esistente: string | null; nuovo: NuovoMedico | null };
  avvisi: string[];
};

const cognome = (n: string) => n.trim().split(/\s+/).pop()!.toLowerCase();

export function bozza(e: Estrazione, parametri: ParametroPersona[], rubrica: MedicoRubrica[]): Bozza {
  const area = AREA_DISCIPLINA[e.disciplina];
  const avvisi = [...e.avvisi];
  const data = e.data ?? '';
  const medicoEsistente = e.medico ? rubrica.filter((m) => cognome(m.nome) === cognome(e.medico)) : [];
  if (medicoEsistente.length > 1) avvisi.push(`Piu' medici in rubrica con il cognome di ${e.medico}: scegli tu`);

  const evento: NuovoEvento = {
    data, ora: e.ora, tipo: e.tipo_evento === 'nota' ? 'nota' : e.tipo_evento, tit: e.titolo || (e.tipo_evento === 'esame' ? 'Esami di laboratorio' : ''),
    dove: e.struttura, chi: e.medico ? (e.medico.match(/^(Dott|Dr|Prof)/) ? e.medico : `Dott. ${e.medico}`) : '', testo: e.testo,
    disciplina: e.disciplina === 'Laboratorio' ? '' : e.disciplina, aree: area ? [area] : [],
    medico_id: medicoEsistente.length === 1 ? medicoEsistente[0]!.id : null,
  };

  const misure: Bozza['misure'] = e.valori.map((v) => {
    const voce = v.parametro.voce;
    const analita = voce ? parametri.find((p) => p.catalogo === voce) ?? null : null;
    return {
      misura: { analita_id: analita?.id ?? null, data, valore: v.valore, testo: v.testo, um: v.um, min: v.min, max: v.max, lab: e.struttura, nome_referto: v.nome_referto, spec: '' },
      voce, stato: v.parametro.stato, da_verificare: v.da_verificare, da: v.da,
    };
  });

  const condizioni: Bozza['condizioni'] = e.diagnosi.map((d) => ({
    condizione: { nome: d.nome, area: area ?? 'generale', disciplina: e.disciplina === 'Laboratorio' ? '' : e.disciplina, dal: data, stato: 'attivo', certezza: d.certezza },
    da: d.da,
  }));
  if (condizioni.length && !area) avvisi.push('Scegli la parte del corpo delle diagnosi: dal documento non si capisce');

  const farmaci: Bozza['farmaci'] = e.farmaci.map((f) => ({
    farmaco: {
      nome: `${f.nome} ${f.dosaggio}`.trim(), dose: f.posologia.slice(0, 100), freq: '', dal: data, trattamento: f.durata,
      modo: f.al_bisogno ? 'bisogno' : '', bisogno_se: '', aree: area ? [area] : [], condizione_da_chiedere: false,
    },
    da: f.da,
  }));

  const r = e.ricetta;
  const impegni: Bozza['impegni'] = e.controlli.map((c) => ({
    impegno: {
      tit: c.tit || (c.tipo === 'visita' ? 'Visita di controllo' : c.tipo === 'esame' ? 'Esami' : 'Esame strumentale'),
      tipo: c.tipo, entro: c.entro, data: null, aree: area ? [area] : [],
      note: [c.condizione ? `Solo ${c.condizione}` : '', r && r.quesito ? `Quesito: ${r.quesito}` : '', r && r.esenzione ? `Esenzione ${r.esenzione}` : ''].filter(Boolean).join(' · '),
      /* dalla ricetta: la priorita' e l'NRE sono quelli stampati, si prenota nel pubblico */
      ...(r ? { priorita: r.priorita, nre: r.nre, canale: 'pubblico' as const } : {}),
    },
    da: c.da,
  }));

  return {
    evento, misure, condizioni, farmaci, impegni,
    medico: { esistente: medicoEsistente.length === 1 ? medicoEsistente[0]!.id : null, nuovo: e.medico && !medicoEsistente.length ? { nome: e.medico, specialita: e.disciplina, struttura: e.struttura } : null },
    avvisi,
  };
}
