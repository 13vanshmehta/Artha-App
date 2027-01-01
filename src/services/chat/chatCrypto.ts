/**
 * End-to-end encryption for Artha chat (contract §4.1).
 *
 * - Each device has an X25519 key pair (nacl.box). The secret key never leaves
 *   the device (see chatKeyStore).
 * - A message body is sealed once with a fresh random key (nacl.secretbox,
 *   XSalsa20-Poly1305); that key is wrapped for every recipient device with
 *   nacl.box (X25519 + XSalsa20-Poly1305), authenticated by the sender device.
 * - Media is sealed in 768 KiB chunks with its own random key; chunk i uses the
 *   nonce noncePrefix(16) ‖ uint64BE(i), so chunks cannot be reordered.
 *
 * The server only ever sees ciphertext, nonces and public keys.
 */
import nacl from 'tweetnacl';

export const MEDIA_CHUNK_SIZE = 768 * 1024;
export const PAYLOAD_VERSION = 1;

// ---------------------------------------------------------------- encoding

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = (() => {
  const t = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64.length; i += 1) t[B64.charCodeAt(i)] = i;
  return t;
})();

/* eslint-disable no-bitwise */
export function toBase64(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    out += `${B64[(n >> 18) & 63]}${B64[(n >> 12) & 63]}==`;
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += `${B64[(n >> 18) & 63]}${B64[(n >> 12) & 63]}${B64[(n >> 6) & 63]}=`;
  }
  return out;
}

export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < clean.length; i += 1) {
    const v = B64_LOOKUP[clean.charCodeAt(i)];
    if (v < 0) continue;
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (buffer >> bits) & 0xff;
    }
  }
  return out.subarray(0, o);
}

export function utf8Encode(text: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    let c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i += 1;
      }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else
      out.push(
        0xf0 | (c >> 18),
        0x80 | ((c >> 12) & 63),
        0x80 | ((c >> 6) & 63),
        0x80 | (c & 63),
      );
  }
  return Uint8Array.from(out);
}

export function utf8Decode(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i++];
    let c: number;
    if (b < 0x80) c = b;
    else if (b < 0xe0) c = ((b & 31) << 6) | (bytes[i++] & 63);
    else if (b < 0xf0) c = ((b & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
    else
      c =
        ((b & 7) << 18) |
        ((bytes[i++] & 63) << 12) |
        ((bytes[i++] & 63) << 6) |
        (bytes[i++] & 63);
    if (c >= 0x10000) {
      c -= 0x10000;
      out += String.fromCharCode(0xd800 + (c >> 10), 0xdc00 + (c & 1023));
    } else {
      out += String.fromCharCode(c);
    }
  }
  return out;
}

function chunkNonce(prefix: Uint8Array, index: number): Uint8Array {
  const nonce = new Uint8Array(24);
  nonce.set(prefix.subarray(0, 16), 0);
  // uint64 big-endian; indexes stay far below 2^32.
  let v = index;
  for (let k = 23; k >= 20; k -= 1) {
    nonce[k] = v & 0xff;
    v = Math.floor(v / 256);
  }
  return nonce;
}
/* eslint-enable no-bitwise */

// ---------------------------------------------------------------- payloads

export type ChatPayload =
  | { v: 1; t: 'text'; body: string }
  | {
      v: 1;
      t: 'image' | 'video' | 'audio' | 'file';
      mediaKey: string;
      noncePrefix: string;
      mime: string;
      name?: string;
      size: number;
      w?: number;
      h?: number;
      durationMs?: number;
      thumb?: string;
      caption?: string;
    };

export interface DeviceKeyPair {
  publicKey: string; // base64, 32 bytes
  secretKey: string; // base64, 32 bytes
}

export interface RecipientDevice {
  deviceId: string;
  publicKey: string;
}

export interface SealedMessage {
  ciphertext: string;
  nonce: string;
  keys: Array<{ deviceId: string; wrappedKey: string; nonce: string }>;
}

export function generateDeviceKeyPair(): DeviceKeyPair {
  const kp = nacl.box.keyPair();
  return { publicKey: toBase64(kp.publicKey), secretKey: toBase64(kp.secretKey) };
}

export function randomBytes(n: number): Uint8Array {
  return nacl.randomBytes(n);
}

/** Seals a payload for every device in `recipients` (include your own devices). */
export function sealMessage(
  payload: ChatPayload,
  recipients: RecipientDevice[],
  senderSecretKey: string,
): SealedMessage {
  const msgKey = nacl.randomBytes(32);
  const nonce = nacl.randomBytes(24);
  const ciphertext = nacl.secretbox(utf8Encode(JSON.stringify(payload)), nonce, msgKey);
  const secret = fromBase64(senderSecretKey);
  const keys = recipients.map((r) => {
    const wn = nacl.randomBytes(24);
    const wrapped = nacl.box(msgKey, wn, fromBase64(r.publicKey), secret);
    return { deviceId: r.deviceId, wrappedKey: toBase64(wrapped), nonce: toBase64(wn) };
  });
  msgKey.fill(0);
  return { ciphertext: toBase64(ciphertext), nonce: toBase64(nonce), keys };
}

/** Opens a message addressed to this device; null if it can't be read. */
export function openMessage(
  message: {
    ciphertext: string | null;
    nonce: string | null;
    key: { wrappedKey: string; nonce: string; senderPublicKey: string | null } | null;
  },
  mySecretKey: string,
): ChatPayload | null {
  if (!message.ciphertext || !message.nonce || !message.key?.senderPublicKey) return null;
  try {
    const msgKey = nacl.box.open(
      fromBase64(message.key.wrappedKey),
      fromBase64(message.key.nonce),
      fromBase64(message.key.senderPublicKey),
      fromBase64(mySecretKey),
    );
    if (!msgKey || msgKey.length !== 32) return null;
    const plain = nacl.secretbox.open(
      fromBase64(message.ciphertext),
      fromBase64(message.nonce),
      msgKey,
    );
    if (!plain) return null;
    const parsed = JSON.parse(utf8Decode(plain)) as ChatPayload;
    if (!parsed || parsed.v !== PAYLOAD_VERSION || typeof parsed.t !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- media

export interface SealedMedia {
  mediaKey: string;
  noncePrefix: string;
  chunks: Uint8Array[];
  sizeBytes: number; // total encrypted bytes
}

export function sealMedia(plain: Uint8Array): SealedMedia {
  const key = nacl.randomBytes(32);
  const prefix = nacl.randomBytes(16);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const count = Math.max(1, Math.ceil(plain.length / MEDIA_CHUNK_SIZE));
  for (let index = 0; index < count; index += 1) {
    const start = index * MEDIA_CHUNK_SIZE;
    const part = plain.subarray(start, Math.min(start + MEDIA_CHUNK_SIZE, plain.length));
    const sealed = nacl.secretbox(part, chunkNonce(prefix, index), key);
    chunks.push(sealed);
    size += sealed.length;
  }
  return { mediaKey: toBase64(key), noncePrefix: toBase64(prefix), chunks, sizeBytes: size };
}

export function openMediaChunk(
  sealed: Uint8Array,
  index: number,
  mediaKey: string,
  noncePrefix: string,
): Uint8Array | null {
  return nacl.secretbox.open(
    sealed,
    chunkNonce(fromBase64(noncePrefix), index),
    fromBase64(mediaKey),
  );
}

// ---------------------------------------------------------------- verification

/**
 * A 60-digit "safety number" for two devices, the same on both sides. Comparing
 * it in person proves no one swapped keys in between.
 */
export function safetyNumber(publicKeyA: string, publicKeyB: string): string {
  const [a, b] = [publicKeyA, publicKeyB].sort();
  const digest = nacl.hash(utf8Encode(`artha-safety-v1|${a}|${b}`));
  let digits = '';
  for (let i = 0; i < 30; i += 1) {
    // eslint-disable-next-line no-bitwise
    const n = ((digest[i * 2] << 8) | digest[i * 2 + 1]) % 100;
    digits += n.toString().padStart(2, '0');
  }
  return digits.replace(/(\d{5})(?=\d)/g, '$1 ');
}
