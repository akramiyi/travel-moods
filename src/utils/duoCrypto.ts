// True client-side End-to-End Encryption (ECDH P-256 + HKDF-SHA256 + AES-GCM-256)
// Uses native Web Crypto API only (zero external npm packages).
// Private keys NEVER leave the user's device; Supabase only receives public_key_jwk + ciphertext.

const KEY_STORAGE_PREFIX = 'tm_duo_ecdh_v1_';
const HKDF_INFO = 'travel-moods-duo-e2ee-v1';
const SAFETY_EMOJIS = ['🎧', '💜', '🌙', '🔥', '✨', '🎵', '🌊', '🚀', '🌸', '💎', '☕', '🌟', '🍀', '🦋', '🎹', '❤️'];

export interface StoredDuoKeyPair {
  publicKeyJwk: JsonWebKey;
  privateKeyJwk: JsonWebKey;
}

export interface EncryptedDuoPayload {
  ciphertextB64: string;
  ivB64: string;
}

function getSubtle(): SubtleCrypto {
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (!c?.subtle) {
    throw new Error('Web Crypto API is unavailable in this environment');
  }
  return c.subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  return Buffer.from(bytes).toString('base64');
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export async function generateEcdhKeyPair(): Promise<StoredDuoKeyPair> {
  const subtle = getSubtle();
  const pair = await subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  const publicKeyJwk = await subtle.exportKey('jwk', pair.publicKey);
  const privateKeyJwk = await subtle.exportKey('jwk', pair.privateKey);
  return { publicKeyJwk, privateKeyJwk };
}

export async function getOrCreateSessionKeyPair(
  sessionId: string,
  userId: string
): Promise<StoredDuoKeyPair> {
  const storageKey = `${KEY_STORAGE_PREFIX}${sessionId}_${userId}`;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as StoredDuoKeyPair;
        if (parsed?.publicKeyJwk?.x && parsed?.privateKeyJwk?.d) {
          return parsed;
        }
      }
    } catch {
      // Regenerate below if corrupted
    }
  }
  const fresh = await generateEcdhKeyPair();
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(fresh));
    } catch {
      // Ignore quota errors (keeps ephemeral key in memory for active session)
    }
  }
  return fresh;
}

export function clearSessionKeyPair(sessionId: string, userId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${KEY_STORAGE_PREFIX}${sessionId}_${userId}`);
  } catch {
    // Ignore storage errors
  }
}

export async function deriveSharedAesKey(
  myPrivateKeyJwk: JsonWebKey,
  partnerPublicKeyJwk: JsonWebKey,
  sessionSalt = 'tm-duo'
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const privKey = await subtle.importKey(
    'jwk',
    myPrivateKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  );
  const pubKey = await subtle.importKey(
    'jwk',
    partnerPublicKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  const sharedBits = await subtle.deriveBits(
    { name: 'ECDH', public: pubKey },
    privKey,
    256
  );
  const hkdfKey = await subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  const enc = new TextEncoder();
  return subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(enc.encode(sessionSalt)),
      info: toArrayBuffer(enc.encode(HKDF_INFO)),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptDuoPayload(
  sharedKey: CryptoKey,
  plaintext: string
): Promise<EncryptedDuoPayload> {
  const subtle = getSubtle();
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    sharedKey,
    toArrayBuffer(encoded)
  );
  return {
    ciphertextB64: bytesToBase64(new Uint8Array(cipherBuf)),
    ivB64: bytesToBase64(iv),
  };
}

export async function decryptDuoPayload(
  sharedKey: CryptoKey,
  ciphertextB64: string,
  ivB64: string
): Promise<string | null> {
  try {
    const subtle = getSubtle();
    const iv = base64ToBytes(ivB64);
    const cipherBytes = base64ToBytes(ciphertextB64);
    if (iv.byteLength !== 12 || cipherBytes.byteLength === 0) return null;
    const plainBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      sharedKey,
      toArrayBuffer(cipherBytes)
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return null;
  }
}

export interface EncryptedDuoBytes {
  ciphertextBytes: Uint8Array;
  ivB64: string;
}

export async function encryptDuoBytes(
  sharedKey: CryptoKey,
  rawBytes: ArrayBuffer
): Promise<EncryptedDuoBytes> {
  const subtle = getSubtle();
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const cipherBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    sharedKey,
    rawBytes
  );
  return {
    ciphertextBytes: new Uint8Array(cipherBuf),
    ivB64: bytesToBase64(iv),
  };
}

export async function decryptDuoBytes(
  sharedKey: CryptoKey,
  ciphertextBytes: Uint8Array,
  ivB64: string
): Promise<ArrayBuffer | null> {
  try {
    const subtle = getSubtle();
    const iv = base64ToBytes(ivB64);
    if (iv.byteLength !== 12 || ciphertextBytes.byteLength === 0) return null;
    return await subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      sharedKey,
      toArrayBuffer(ciphertextBytes)
    );
  } catch {
    return null;
  }
}

export async function computeSafetyFingerprint(
  jwkA: JsonWebKey,
  jwkB: JsonWebKey
): Promise<{ digits: string; emojis: string }> {
  const subtle = getSubtle();
  const norm = (j: JsonWebKey) => `${j.x || ''}.${j.y || ''}`;
  const sorted = [norm(jwkA), norm(jwkB)].sort().join('|');
  const hashBuf = await subtle.digest(
    'SHA-256',
    toArrayBuffer(new TextEncoder().encode(sorted))
  );
  const hash = new Uint8Array(hashBuf);
  const num =
    (((hash[0] << 16) | (hash[1] << 8) | hash[2]) >>> 0) % 1_000_000;
  const digits = `${String(Math.floor(num / 1000)).padStart(3, '0')} ${String(num % 1000).padStart(3, '0')}`;
  const emojis = [hash[3], hash[4], hash[5], hash[6]]
    .map((b) => SAFETY_EMOJIS[b % SAFETY_EMOJIS.length])
    .join(' ');
  return { digits, emojis };
}
