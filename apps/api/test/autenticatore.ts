/*
 * Un «telefono finto» per le prove: fa cio' che fanno Face ID e il chip di
 * sicurezza (crea una chiave P-256, firma le sfide) e produce le stesse risposte
 * WebAuthn del browser. Niente scorciatoie: il server le verifica davvero.
 */

const subtle = crypto.subtle;   // la WebCrypto globale (Node e Workers)
const b64u = (b: Uint8Array) => Buffer.from(b).toString('base64url');
const dab64u = (s: string) => new Uint8Array(Buffer.from(s, 'base64url'));
const sha = async (b: Uint8Array) => new Uint8Array(await subtle.digest('SHA-256', b));
const concat = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };

/* CBOR minimo: interi, stringhe di byte e di testo, mappe */
function cbor(v: unknown): Uint8Array {
  const testa = (mag: number, n: number) => n < 24 ? new Uint8Array([mag << 5 | n]) : n < 256 ? new Uint8Array([mag << 5 | 24, n]) : new Uint8Array([mag << 5 | 25, n >> 8, n & 255]);
  if (typeof v === 'number') return v >= 0 ? testa(0, v) : testa(1, -1 - v);
  if (v instanceof Uint8Array) return concat(testa(2, v.length), v);
  if (typeof v === 'string') { const t = new TextEncoder().encode(v); return concat(testa(3, t.length), t); }
  if (v instanceof Map) return concat(testa(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)]));
  throw new Error('cbor: tipo non gestito');
}
/* WebCrypto firma in r||s; WebAuthn vuole DER */
function der(rs: Uint8Array): Uint8Array {
  const intero = (x: Uint8Array) => { let i = 0; while (i < x.length - 1 && x[i] === 0) i++; let y = x.slice(i); if (y[0]! & 0x80) y = concat(new Uint8Array([0]), y); return concat(new Uint8Array([2, y.length]), y); };
  const corpo = concat(intero(rs.slice(0, 32)), intero(rs.slice(32)));
  return concat(new Uint8Array([0x30, corpo.length]), corpo);
}

export type Credenziale = { id: Uint8Array; chiave: CryptoKey; userId: string; contatore: number };

/** Opzioni ricevute dal server -> risposta di registrazione, come navigator.credentials.create(). */
export async function crea(opzioni: { challenge: string; rp: { id?: string }; user: { id: string } }, origine: string, o: { uv?: boolean; rpID?: string } = {}) {
  const coppia = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const jwk = await subtle.exportKey('jwk', coppia.publicKey) as JsonWebKey;
  const id = crypto.getRandomValues(new Uint8Array(16));
  const cose = cbor(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, dab64u(jwk.x!)], [-3, dab64u(jwk.y!)]]));
  const flag = 0x01 | (o.uv === false ? 0 : 0x04) | 0x08 | 0x10 | 0x40;   // presente, verificato, sincronizzabile, sincronizzata, con credenziale
  const authData = concat(await sha(new TextEncoder().encode(o.rpID ?? opzioni.rp.id!)), new Uint8Array([flag, 0, 0, 0, 0]),
    new Uint8Array(16), new Uint8Array([0, id.length]), id, cose);
  const clientData = new TextEncoder().encode(JSON.stringify({ type: 'webauthn.create', challenge: opzioni.challenge, origin: origine, crossOrigin: false }));
  const att = cbor(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]));
  const cred: Credenziale = { id, chiave: coppia.privateKey, userId: opzioni.user.id, contatore: 0 };
  return {
    cred,
    risposta: {
      id: b64u(id), rawId: b64u(id), type: 'public-key' as const, authenticatorAttachment: 'platform', clientExtensionResults: {},
      response: { clientDataJSON: b64u(clientData), attestationObject: b64u(att), transports: ['internal', 'hybrid'] },
    },
  };
}

/** Opzioni ricevute dal server -> risposta di accesso, come navigator.credentials.get() dopo Face ID. */
export async function firma(cred: Credenziale, opzioni: { challenge: string; rpId?: string }, origine: string, o: { uv?: boolean; contatore?: number; userId?: string } = {}) {
  cred.contatore = o.contatore ?? cred.contatore + 1;
  const c = cred.contatore;
  const authData = concat(await sha(new TextEncoder().encode(opzioni.rpId!)), new Uint8Array([0x01 | (o.uv === false ? 0 : 0x04) | 0x08 | 0x10, c >>> 24, (c >> 16) & 255, (c >> 8) & 255, c & 255]));
  const clientData = new TextEncoder().encode(JSON.stringify({ type: 'webauthn.get', challenge: opzioni.challenge, origin: origine, crossOrigin: false }));
  const sig = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, cred.chiave, concat(authData, await sha(clientData))));
  return {
    id: b64u(cred.id), rawId: b64u(cred.id), type: 'public-key' as const, authenticatorAttachment: 'platform', clientExtensionResults: {},
    response: { clientDataJSON: b64u(clientData), authenticatorData: b64u(authData), signature: b64u(der(sig)), userHandle: o.userId ?? cred.userId },
  };
}
