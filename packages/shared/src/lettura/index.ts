/*
 * Lettura dei documenti (sperimentale, dietro feature flag): dal modello intermedio
 * (righe con posizione, da pdf.js o tesseract.js) alle proposte per l'app.
 * Tutto gira nel dispositivo; nessuna chiamata a servizi esterni.
 */
export * from './righe';
export * from './estrai';
export * from './proposte';
export * from './duplicati';
export * from './lettori';
export * from './forma';
