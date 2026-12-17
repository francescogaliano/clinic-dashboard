/* Che cos'è una cura: pomate, medicazioni e cerotti non sono compresse. Logica pura dell'app (scorte.ts, usate.ts). */
import { describe, expect, it } from 'vitest';
import { doseConUnita, famigliaCura, icoCura, inRitardo, paroleCura, quanteFatte, siConta, unitaDalNome, unitaDi } from '../../web/src/clinica/scorte';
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
  it('le parole giuste: si prende, si mette, si fa; in dubbio resta «si prende»', () => {
    expect([f('Tachipirina 1000'), f('Nerixia', 'fiale'), f('Voltaren Emulgel'), f('Cerotto'), f('Garze'), f('Betadine', 'ml')].map((x) => paroleCura(x).si)).toEqual(['si prende', 'si prende', 'si mette', 'si mette', 'si fa', 'si prende']);
    expect([quanteFatte(1, [f('A'), f('B')]), quanteFatte(2, [f('A')]), quanteFatte(0, [f('Garze')]), quanteFatte(1, [f('A'), f('Garze')]), quanteFatte(3, [f('A'), f('Garze')])]).toEqual(['presa', 'prese', 'fatte', 'segnata', 'segnate']);
  });
  it('la scorta non si chiede solo per le pomate', () => { expect([f('A'), f('Crema'), f('Garze'), f('Cerotto')].map(siConta)).toEqual([true, false, true, true]); });
  it('il giorno in cui una cura comincia nessuna dose è in ritardo; dal giorno dopo sì', () => {
    expect([inRitardo({ dal: '2026-12-17' }, '2026-12-17', '08:00', '11:00'), inRitardo({ dal: '2026-12-16' }, '2026-12-17', '08:00', '11:00'), inRitardo({ dal: '' }, '2026-12-17', '08:00', '11:00'), inRitardo({ dal: '' }, '2026-12-17', '20:00', '11:00')]).toEqual([false, true, true, false]);
  });
  it('cambiata l’unità, la dose la segue; i numeri non si toccano', () => {
    expect([doseConUnita('1 compressa', 'compresse', 'applicazioni'), doseConUnita('5 mg, 2 compresse', 'compresse', 'capsule'), doseConUnita('1 medicazione', 'medicazioni', 'medicazioni'), doseConUnita('una al giorno', 'compresse', 'gocce'), doseConUnita('10 ml', 'ml', 'gocce'), doseConUnita('3 pillole', 'pillole', 'gocce')]).toEqual(['1 applicazione', '5 mg, 2 capsule', '1 medicazione', 'una al giorno', '10 gocce', '3 pillole']);
  });
});
