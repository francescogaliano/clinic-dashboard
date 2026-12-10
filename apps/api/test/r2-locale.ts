/* Un R2 in memoria, per le prove e il server locale (nessuna dipendenza da vitest). */
export function r2Locale() {
  const oggetti = new Map<string, { byte: Uint8Array; tipo?: string; meta?: Record<string, string> }>();
  const r2 = {
    put: async (k: string, v: ArrayBuffer, o?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }) => {
      oggetti.set(k, { byte: new Uint8Array(v.slice(0)), ...(o?.httpMetadata?.contentType ? { tipo: o.httpMetadata.contentType } : {}), ...(o?.customMetadata ? { meta: o.customMetadata } : {}) });
      return { key: k };
    },
    get: async (k: string) => {
      const o = oggetti.get(k);
      return o ? { body: new Blob([o.byte]).stream(), size: o.byte.byteLength, httpMetadata: { contentType: o.tipo } } : null;
    },
    delete: async (k: string | string[]) => { for (const x of Array.isArray(k) ? k : [k]) oggetti.delete(x); },
    list: async () => ({ objects: [...oggetti.keys()].map((key) => ({ key })) }),
  } as unknown as R2Bucket;
  return { r2, oggetti };
}
