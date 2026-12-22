/* L'icona di una fermata: che cos'è, o la zona se è diversa da quella del percorso (canvas «Icone del percorso», A). */
import { describe, expect, it } from 'vitest';
import { iconaFermata } from '../../web/src/clinica/fermata';

const area = (id: string) => ({ cardio: '🫀', vista: '👁️', sangue: '🩸' })[id] ?? '?';
const ico = (x: Parameters<typeof iconaFermata>[0], zona: string | undefined = 'cardio') => iconaFermata(x, zona, area);

describe('icona della fermata', () => {
  it('stessa zona del percorso: dice che cos’è, mai la zona', () => {
    expect(['visita', 'esame', 'imaging'].map((tipo) => ico({ tipo, aree: ['cardio'] }))).toEqual(['🩺', '🔬', '📡']);
  });
  it('un’altra zona: dice la zona, qualunque sia il tipo', () => {
    expect(ico({ tipo: 'visita', aree: ['vista'] })).toBe('👁️');
    expect(ico({ tipo: 'esame', aree: ['sangue', 'cardio'] })).toBe('🩸');
  });
  it('senza zona: dice che cos’è; se è il percorso a non averla, la zona del passo si vede', () => {
    expect(ico({ tipo: 'esame', aree: [] })).toBe('🔬');
    expect(iconaFermata({ tipo: 'esame', aree: ['cardio'] }, undefined, area)).toBe('🫀');
  });
  it('telefonate e messaggi si riconoscono sempre; di persona non cambia niente', () => {
    expect(ico({ tipo: 'visita', aree: ['vista'], modalita: 'telefono' })).toBe('📞');
    expect(ico({ tipo: 'visita', aree: ['cardio'], modalita: 'presenza' })).toBe('🩺');
  });
  it('ricovero, pronto soccorso e vaccino hanno la loro; «altro» resta quella del tipo', () => {
    expect(['ricovero', 'pronto_soccorso', 'vaccino', 'altro', ''].map((genere) => ico({ tipo: 'visita', aree: ['cardio'], genere }))).toEqual(['🏥', '🚑', '💉', '🩺', '🩺']);
  });
});
