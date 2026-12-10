/*
 * Face ID, Touch ID, impronta, Windows Hello: la parte del browser.
 * Il browser chiede al sistema operativo di sbloccare la chiave del dispositivo;
 * qui arrivano solo le firme da mandare al server. Vedi apps/api/src/passkey.ts.
 *
 * Su questo dispositivo si ricorda (localStorage, solo comodita') l'id della
 * passkey attivata qui, per mostrare «Entra con Face ID» e la scritta «questo».
 * Se il ricordo si perde, resta l'accesso con il codice e il suggerimento nel campo email.
 */
import { WebAuthnAbortService, browserSupportsWebAuthn, browserSupportsWebAuthnAutofill, platformAuthenticatorIsAvailable, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import type { Io, PasskeyMia } from '@quadro/shared';
import { api } from '../api';

const QUI = 'quadro-passkey-qui';
const NO = 'quadro-passkey-non-ora';
const GIORNI_NON_ORA = 30;

const leggi = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const scrivi = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* solo comodita' */ } };

export const supportata = () => browserSupportsWebAuthn();
export const idQui = () => leggi(QUI);
export const dimenticaQui = () => scrivi(QUI, null);

/** Come si chiama lo sblocco su questo dispositivo, per i tasti. */
export function nomeSblocco(): string {
  const ua = navigator.userAgent;
  if (/iPhone|iPad/.test(ua)) return 'Face ID';
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return 'Face ID';   // iPad che si presenta come Mac
  if (/Macintosh/.test(ua)) return 'Touch ID';
  if (/Android/.test(ua)) return "l'impronta";
  if (/Windows/.test(ua)) return 'Windows Hello';
  return 'la passkey';
}

/** Proporre l'attivazione dopo il codice? Solo se il dispositivo sa farlo, non e' gia' attiva qui e non si e' detto «non ora» da poco. */
export async function daProporre(): Promise<boolean> {
  if (!supportata() || idQui()) return false;
  const no = Number(leggi(NO) ?? 0);
  if (no && Date.now() - no < GIORNI_NON_ORA * 86400000) return false;
  try { return await platformAuthenticatorIsAvailable(); } catch { return false; }
}
export const nonOra = () => scrivi(NO, String(Date.now()));

/** Attiva una passkey su questo dispositivo (serve essere entrati). */
export async function attiva(): Promise<PasskeyMia> {
  const { sfida, opzioni } = await api.opzioniAttiva();
  const risposta = await startRegistration({ optionsJSON: opzioni as never });
  const p = await api.attivaPasskey(sfida, risposta);
  scrivi(QUI, p.id); scrivi(NO, null);
  return p;
}

/**
 * Entra con la passkey. Con `campo` il browser la propone dentro il campo email
 * (autocompletamento) e resta in attesa finche' l'utente non la sceglie.
 */
export async function entra(campo = false): Promise<Io> {
  if (campo && !(await browserSupportsWebAuthnAutofill())) throw new Error('autofill non disponibile');
  const { sfida, opzioni } = await api.opzioniEntra();
  const risposta = await startAuthentication({ optionsJSON: opzioni as never, useBrowserAutofill: campo });
  const io = await api.entraPasskey(sfida, risposta);
  scrivi(QUI, risposta.id);
  return io;
}
export const annullaAttesa = () => WebAuthnAbortService.cancelCeremony();

/** Annullato dall'utente (ha chiuso la finestra di Face ID): non e' un errore da mostrare. */
export const annullato = (x: unknown) => x instanceof Error && (x.name === 'NotAllowedError' || x.name === 'AbortError' || /annullat|cancel/i.test(x.message));
