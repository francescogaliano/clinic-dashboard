/* apps/api/src/demo-locale.ts, controllato con i tipi del Worker: qui se ne vede solo la porta (alias in vite.config.ts) */
declare module 'quadro-demo-api' {
  export function preparaDemo(db: unknown): Promise<string>;
  export function rispondiDemo(db: unknown, gettone: string, richiesta: Request): Promise<Response>;
}
