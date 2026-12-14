/* Un R2 in memoria, per le prove e il server locale (nessuna dipendenza da vitest). */
export function r2Locale() {
  const oggetti = new Map<string, { byte: Uint8Array; tipo?: string; meta?: Record<string, string> }>();
  const r2 = {
    put: async (k: string, v: ArrayBuffer | Uint8Array, o?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }) => {
      oggetti.set(k, { byte: v instanceof Uint8Array ? v.slice() : new Uint8Array(v.slice(0)), ...(o?.httpMetadata?.contentType ? { tipo: o.httpMetadata.contentType } : {}), ...(o?.customMetadata ? { meta: o.customMetadata } : {}) });
      return { key: k };
    },
    get: async (k: string) => {
      const o = oggetti.get(k);
      return o ? { body: new Blob([o.byte]).stream(), size: o.byte.byteLength, httpMetadata: { contentType: o.tipo }, arrayBuffer: async () => o.byte.slice().buffer } : null;
    },
    delete: async (k: string | string[]) => { for (const x of Array.isArray(k) ? k : [k]) oggetti.delete(x); },
    head: async (k: string) => (oggetti.has(k) ? { key: k, size: oggetti.get(k)!.byte.byteLength } : null),
    /* come R2: solo le chiavi col prefisso chiesto (prima si restituivano tutte) */
    list: async (o?: { prefix?: string }) => ({ objects: [...oggetti.keys()].filter((key) => key.startsWith(o?.prefix ?? '')).map((key) => ({ key })), truncated: false }),
  } as unknown as R2Bucket;
  return { r2, oggetti };
}
