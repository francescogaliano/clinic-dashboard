/*
 * Nomi di prestazioni comuni per la ricerca di «Che esame» e «Che visita». Sono solo nomi, per
 * scrivere più in fretta: niente indicazioni, soglie o giudizi (regola 5). Prima vengono sempre le
 * cose già usate per la persona; «Altro» resta libero. Da allargare con il nomenclatore nazionale
 * delle prestazioni ambulatoriali, dopo averne verificato il contenuto.
 */
export type Prestazione = { nome: string; tipo: 'visita' | 'esame' | 'imaging' };

const V = (nome: string): Prestazione => ({ nome, tipo: 'visita' });
const E = (nome: string): Prestazione => ({ nome, tipo: 'esame' });
const R = (nome: string): Prestazione => ({ nome, tipo: 'imaging' });

export const PRESTAZIONI: Prestazione[] = [
  V('Visita dal medico di base'), V('Visita cardiologica'), V('Visita neurologica'), V('Visita geriatrica'), V('Visita oculistica'),
  V('Visita otorinolaringoiatrica'), V('Visita dermatologica'), V('Visita ortopedica'), V('Visita urologica'), V('Visita ginecologica'),
  V('Visita endocrinologica'), V('Visita diabetologica'), V('Visita gastroenterologica'), V('Visita pneumologica'), V('Visita nefrologica'),
  V('Visita reumatologica'), V('Visita oncologica'), V('Visita psichiatrica'), V('Visita fisiatrica'), V('Visita chirurgica'),
  V('Visita anestesiologica'), V('Visita dal dentista'), V('Visita nutrizionistica'), V('Valutazione neuropsicologica'), V('Visita di controllo'),
  E('Esami del sangue'), E('Esame delle urine'), E('Urinocoltura'), E('Esame delle feci'), E('Sangue occulto nelle feci'), E('Tampone'),
  E('Elettrocardiogramma (ECG)'), E('Holter cardiaco'), E('Holter pressorio'), E('Ecocardiogramma'), E('Test da sforzo'),
  E('Spirometria'), E('Saturimetria notturna'), E('Polisonnografia'), E('Elettroencefalogramma (EEG)'), E('Elettromiografia (EMG)'),
  E('Esame audiometrico'), E('Esame del campo visivo'), E('Tomografia ottica (OCT)'), E('Gastroscopia'), E('Colonscopia'),
  E('Biopsia'), E('Pap test'), E('Test genetico'), E('Prove allergiche'), E('Curva glicemica'), E('Emogasanalisi'),
  R('Radiografia del torace'), R('Radiografia'), R('Ecografia dell’addome'), R('Ecografia'), R('Ecocolordoppler dei tronchi sovraortici'),
  R('Ecocolordoppler degli arti'), R('Ecografia tiroidea'), R('Mammografia'), R('Densitometria ossea (MOC)'),
  R('TAC'), R('TAC del torace'), R('TAC della testa'), R('Risonanza magnetica'), R('Risonanza magnetica della testa'),
  R('Risonanza magnetica della colonna'), R('Scintigrafia'), R('PET'), R('Angiografia'),
];

const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

/** Cerca fra i nomi già usati (prima) e il catalogo: ogni parola scritta deve comparire. */
export function cerca(testo: string, gia: Prestazione[], tipi: Prestazione['tipo'][], quanti = 4): Prestazione[] {
  const parole = norm(testo).split(/\s+/).filter(Boolean);
  const visti = new Set<string>();
  return [...gia, ...(parole.length ? PRESTAZIONI : [])].filter((p) => {
    const n = norm(p.nome);
    if (!tipi.includes(p.tipo) || visti.has(n) || !parole.every((w) => n.includes(w))) return false;
    visti.add(n);
    return true;
  }).slice(0, quanti);
}
