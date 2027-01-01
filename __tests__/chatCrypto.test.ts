import {
  MEDIA_CHUNK_SIZE,
  fromBase64,
  generateDeviceKeyPair,
  openMediaChunk,
  openMessage,
  safetyNumber,
  sealMedia,
  sealMessage,
  toBase64,
  utf8Decode,
  utf8Encode,
} from '../src/services/chat/chatCrypto';

describe('chat end-to-end encryption', () => {
  const alice = generateDeviceKeyPair();
  const bobPhone = generateDeviceKeyPair();
  const bobIpad = generateDeviceKeyPair();
  const eve = generateDeviceKeyPair();

  it('encodes like Node (base64, UTF-8 incl. emoji and Hindi)', () => {
    for (const text of ['', 'a', 'ab', 'abc', 'नमस्ते ₹500 🎉👨‍👩‍👧', 'x'.repeat(1001)]) {
      const bytes = utf8Encode(text);
      expect(Buffer.from(bytes).toString('utf8')).toBe(text);
      expect(utf8Decode(bytes)).toBe(text);
      expect(toBase64(bytes)).toBe(Buffer.from(text, 'utf8').toString('base64'));
      expect(Array.from(fromBase64(toBase64(bytes)))).toEqual(Array.from(bytes));
    }
  });

  it('matches the server wire format', () => {
    expect(alice.publicKey).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    const sealed = sealMessage({ v: 1, t: 'text', body: 'hi' }, [
      { deviceId: 'd1', publicKey: bobPhone.publicKey },
    ], alice.secretKey);
    expect(sealed.nonce).toMatch(/^[A-Za-z0-9+/]{32}$/);
    expect(sealed.keys[0].nonce).toMatch(/^[A-Za-z0-9+/]{32}$/);
    expect(sealed.keys[0].wrappedKey.length).toBeLessThanOrEqual(120);
  });

  it('every recipient device can read; others cannot', () => {
    const payload = { v: 1 as const, t: 'text' as const, body: 'Dinner was ₹1,000 🍛' };
    const sealed = sealMessage(payload, [
      { deviceId: 'a', publicKey: alice.publicKey },
      { deviceId: 'b1', publicKey: bobPhone.publicKey },
      { deviceId: 'b2', publicKey: bobIpad.publicKey },
    ], alice.secretKey);
    const wire = (i: number) => ({
      ciphertext: sealed.ciphertext,
      nonce: sealed.nonce,
      key: { ...sealed.keys[i], senderPublicKey: alice.publicKey },
    });
    expect(openMessage(wire(0), alice.secretKey)).toEqual(payload);
    expect(openMessage(wire(1), bobPhone.secretKey)).toEqual(payload);
    expect(openMessage(wire(2), bobIpad.secretKey)).toEqual(payload);
    expect(openMessage(wire(1), eve.secretKey)).toBeNull();
    // A forged sender key is rejected.
    expect(openMessage({ ...wire(1), key: { ...wire(1).key, senderPublicKey: eve.publicKey } }, bobPhone.secretKey)).toBeNull();
    // Tampered ciphertext is rejected.
    const bad = fromBase64(sealed.ciphertext);
    bad[5] ^= 1;
    expect(openMessage({ ...wire(1), ciphertext: toBase64(bad) }, bobPhone.secretKey)).toBeNull();
    // Deleted messages carry no ciphertext.
    expect(openMessage({ ciphertext: null, nonce: null, key: null }, bobPhone.secretKey)).toBeNull();
  });

  it('seals media in ordered chunks the server accepts', () => {
    const plain = new Uint8Array(MEDIA_CHUNK_SIZE * 2 + 123).map((_, i) => i % 251);
    const sealed = sealMedia(plain);
    expect(sealed.chunks).toHaveLength(3);
    expect(sealed.sizeBytes).toBe(plain.length + 3 * 16);
    // Server rule: chunkCount === ceil(sizeBytes / (chunk + 16)).
    expect(Math.ceil(sealed.sizeBytes / (MEDIA_CHUNK_SIZE + 16))).toBe(3);
    const back = sealed.chunks.map((c, i) => openMediaChunk(c, i, sealed.mediaKey, sealed.noncePrefix)!);
    expect(Buffer.concat(back.map((b) => Buffer.from(b))).equals(Buffer.from(plain))).toBe(true);
    // Swapping chunk order fails.
    expect(openMediaChunk(sealed.chunks[1], 0, sealed.mediaKey, sealed.noncePrefix)).toBeNull();
    // Empty file is still one chunk.
    expect(sealMedia(new Uint8Array(0)).chunks).toHaveLength(1);
  });

  it('gives both people the same safety number', () => {
    const a = safetyNumber(alice.publicKey, bobPhone.publicKey);
    expect(a).toBe(safetyNumber(bobPhone.publicKey, alice.publicKey));
    expect(a.replace(/ /g, '')).toMatch(/^\d{60}$/);
    expect(a).not.toBe(safetyNumber(alice.publicKey, eve.publicKey));
  });
});
