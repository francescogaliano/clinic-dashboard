/* Che cos'è una cura: pomate, medicazioni e cerotti non sono compresse. Logica pura dell'app (scorte.ts, usate.ts). */
import { describe, expect, it } from 'vitest';
import { famigliaCura, icoCura, unitaDalNome, unitaDi } from '../../web/src/clinica/scorte';
import { chiudi, nomiUsate } from '../../web/src/clinica/usate';
const f = (nome: string, unita = '', dose = '') => ({ nome, unita, dose });

describe('che cos’è una cura', () => {
  it('dal nome, se l’unità non è scritta', () => {
    expect(['Voltaren Emulgel', 'Pomata al cortisone', 'Garze sterili', 'Betadine', 'Collirio', 'Cerotto antidolorifico', 'Tachipirina gocce'].map((n) => unitaDalNome(n))).toEqual(['applicazioni', 'applicazioni', 'medicazioni', 'medicazioni', 'gocce', 'cerotti', 'gocce']);
    expect(unitaDalNome('Tachipirina 1000')).toBeUndefined();
    expect(unitaDalNome('Gelomirtol')).toBeUndefined();   // «gel» dentro un altro nome non vuol dire niente
  });
  it('vale l’unità scritta, anche contro il nome; poi la dose', () => {
    expect(unitaDi(f('Betadine', 'applicazioni'))?.k).toBe('applicazioni'); expect(unitaDi(f('Contramal', '', '20 gocce'))?.k).toBe('gocce');
  });
  it('più cose usate insieme, e quella scritta a metà non si perde né si sdoppia', () => {
    const cure = [{ id: 'a', nome: 'Crema' }, { id: 'b', nome: 'Oki' }] as never;
    const u = { gia: ['a'], nuove: [{ nome: 'Garze', unita: 'medicazioni' }] };
    expect(nomiUsate({ ...u, bozza: { nome: ' Voltaren Emulgel ', che: null } }, cure)).toEqual(['Crema', 'Garze', 'Voltaren Emulgel']);
    expect(chiudi({ ...u, bozza: { nome: 'Voltaren Emulgel', che: null } }, cure).nuove[1]).toEqual({ nome: 'Voltaren Emulgel', unita: 'applicazioni' });
    expect(chiudi({ ...u, bozza: { nome: 'oki', che: null } }, cure)).toEqual({ gia: ['a', 'b'], nuove: u.nuove });   // c'è già: si spunta quella
    expect(chiudi({ ...u, bozza: { nome: 'garze', che: 'cerotti' } }, cure)).toEqual(u); expect(chiudi({ ...u, bozza: { nome: '  ', che: null } }, cure)).toEqual(u);
  });
  it('famiglia e icona: in dubbio è una cosa da prendere', () => {
    expect([f('Garze'), f('Insulina', 'unità'), f('Ventolin spray'), f('Tachipirina 1000')].map(famigliaCura)).toEqual(['Sulla pelle', 'Iniezioni', 'Altro', 'Da prendere']);
    expect([f('Garze'), f('Crema mani'), f('Tachipirina 1000')].map(icoCura)).toEqual(['🩹', '🧴', '💊']);
  });
});
