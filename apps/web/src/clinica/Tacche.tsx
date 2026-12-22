/** Tacche: quanto di un tutto piccolo e contato (4 livelli di accesso, 7 giorni). `da` = quante saltarne prima di accendere. */
export function Tacche({ n, di, da = 0, tono = '', dice }: { n: number; di: number; da?: number; tono?: '' | 'oro' | 'male'; dice: string }) {
  return <span className={`tacche ${tono}`} role="img" aria-label={dice}>{Array.from({ length: di }, (_, i) => <i key={i} className={i >= da && i < da + n ? 'on' : ''} />)}</span>;
}
