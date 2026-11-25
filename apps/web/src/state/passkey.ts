import { loginPasskey, loginPasskeyOptions, passkeyConfirm, passkeyConfirmOptions, passkeyRegister, passkeyRegisterOptions, type SignedIn } from '../api/endpoints';

/* v136: a manager's passkey, as in Puriflow Ops — the browser's own WebAuthn; the server checks the answer. */
const toBuf = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const toB64u = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const passkeysWork = () => typeof window !== 'undefined' && !!window.PublicKeyCredential && !!navigator.credentials;
export const passkeyWords = (e: unknown) => {
  const name = (e as { name?: string })?.name;
  if (name === 'NotAllowedError') return 'Not confirmed on the device (cancelled, or it took too long).';
  if (name === 'InvalidStateError') return 'This device already has a passkey for this login.';
  return e instanceof Error ? e.message : 'That did not work.';
};

/** Adds this device, after the authorisation code (or a passkey's key). */
export async function addPasskey(code: string, name: string) {
  const { options: o } = await passkeyRegisterOptions(code);
  const cred = (await navigator.credentials.create({ publicKey: { ...o, challenge: toBuf(o.challenge), user: { ...o.user, id: toBuf(o.user.id) },
    excludeCredentials: (o.excludeCredentials || []).map((c: { id: string }) => ({ ...c, id: toBuf(c.id) })) } as unknown as PublicKeyCredentialCreationOptions })) as PublicKeyCredential;
  const r = cred.response as AuthenticatorAttestationResponse;
  return passkeyRegister({ id: cred.id, rawId: toB64u(cred.rawId), type: cred.type, clientExtensionResults: {},
    response: { clientDataJSON: toB64u(r.clientDataJSON), attestationObject: toB64u(r.attestationObject), transports: r.getTransports?.() ?? [] } }, name);
}

/** The device asked to confirm with one of this login's passkeys, and its answer as the server reads it. */
async function assertion(o: Record<string, any>) {
  const cred = (await navigator.credentials.get({ publicKey: { ...o, challenge: toBuf(o.challenge),
    allowCredentials: (o.allowCredentials || []).map((c: { id: string }) => ({ ...c, id: toBuf(c.id) })) } as unknown as PublicKeyCredentialRequestOptions })) as PublicKeyCredential;
  const r = cred.response as AuthenticatorAssertionResponse;
  return { id: cred.id, rawId: toB64u(cred.rawId), type: cred.type, clientExtensionResults: {},
    response: { clientDataJSON: toB64u(r.clientDataJSON), authenticatorData: toB64u(r.authenticatorData), signature: toB64u(r.signature),
      ...(r.userHandle ? { userHandle: toB64u(r.userHandle) } : {}) } };
}

/** Confirmed on the device: a key good for five minutes wherever the authorisation code is asked for. */
export async function passkeyKey(): Promise<string> {
  const { options: o } = await passkeyConfirmOptions();
  const out = await passkeyConfirm(await assertion(o));
  return out.key;
}

/** 25 October: a manager's passkey after the password, before a session exists — the step token stands for the sign-in. */
export async function signInWithPasskey(token: string): Promise<SignedIn> {
  const { options: o } = await loginPasskeyOptions(token);
  return loginPasskey(token, await assertion(o));
}
