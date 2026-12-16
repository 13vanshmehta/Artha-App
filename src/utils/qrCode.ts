/**
 * Pure-TypeScript QR Code Model 2 Encoder (Byte mode, ECC Level H).
 *
 * Uses Error Correction Level H (30% recovery) so image-embedded / styled
 * QR codes remain scannable, and caches generated payloads per user in MMKV.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function gfPolyMul(p: number[], q: number[]): number[] {
  const res = new Array<number>(p.length + q.length - 1).fill(0);
  for (let i = 0; i < p.length; i++) {
    for (let j = 0; j < q.length; j++) {
      res[i + j] ^= gfMul(p[i], q[j]);
    }
  }
  return res;
}

function rsGeneratorPoly(ecLen: number): number[] {
  let g = [1];
  for (let i = 0; i < ecLen; i++) {
    g = gfPolyMul(g, [1, GF_EXP[i]]);
  }
  return g;
}

function rsEncode(data: number[], ecLen: number): number[] {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Array<number>(data.length + ecLen).fill(0);
  for (let i = 0; i < data.length; i++) res[i] = data[i];
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

interface VersionSpecH {
  version: number;
  size: number;
  dataCodewords: number;
  ecPerBlock: number;
  blocks: number;
  align: number[];
}

// QR Versions 1-6 at Error Correction Level H (format ecc bits = 2 -> 10)
const VERSIONS_H: VersionSpecH[] = [
  { version: 1, size: 21, dataCodewords: 9, ecPerBlock: 17, blocks: 1, align: [] },
  { version: 2, size: 25, dataCodewords: 16, ecPerBlock: 28, blocks: 1, align: [6, 18] },
  { version: 3, size: 29, dataCodewords: 26, ecPerBlock: 22, blocks: 2, align: [6, 22] },
  { version: 4, size: 33, dataCodewords: 36, ecPerBlock: 16, blocks: 4, align: [6, 26] },
  { version: 5, size: 37, dataCodewords: 46, ecPerBlock: 22, blocks: 4, align: [6, 30] },
  { version: 6, size: 41, dataCodewords: 60, ecPerBlock: 28, blocks: 4, align: [6, 34] },
];

function utf8Bytes(str: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return out;
}

export interface QrMatrixResult {
  size: number;
  modules: boolean[][];
  isFinderOrTiming: boolean[][];
}

export function generateQrMatrix(text: string): QrMatrixResult {
  const bytes = utf8Bytes(text || 'artha://u/user');
  const spec =
    VERSIONS_H.find((v) => v.dataCodewords >= bytes.length + 2) ??
    VERSIONS_H[VERSIONS_H.length - 1];
  const maxBytes = spec.dataCodewords - 2;
  const payload = bytes.slice(0, maxBytes);

  // Build bit stream: Mode 0100 (Byte), 8-bit length, payload, terminator, pad
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  pushBits(0b0100, 4);
  pushBits(payload.length, 8);
  for (const b of payload) pushBits(b, 8);
  for (let i = 0; i < 4 && bits.length < spec.dataCodewords * 8; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataWords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let w = 0;
    for (let j = 0; j < 8; j++) w = (w << 1) | bits[i + j];
    dataWords.push(w);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (dataWords.length < spec.dataCodewords) {
    dataWords.push(padBytes[padIdx % 2]);
    padIdx++;
  }

  // Split into blocks & compute Reed-Solomon EC
  const baseBlockLen = Math.floor(spec.dataCodewords / spec.blocks);
  const extraBlocks = spec.dataCodewords % spec.blocks;
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let offset = 0;
  for (let b = 0; b < spec.blocks; b++) {
    const len = baseBlockLen + (b >= spec.blocks - extraBlocks ? 1 : 0);
    const block = dataWords.slice(offset, offset + len);
    offset += len;
    dataBlocks.push(block);
    ecBlocks.push(rsEncode(block, spec.ecPerBlock));
  }

  // Interleave codewords
  const interleaved: number[] = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const b of dataBlocks) {
      if (i < b.length) interleaved.push(b[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const b of ecBlocks) {
      if (i < b.length) interleaved.push(b[i]);
    }
  }

  const N = spec.size;
  const modules: (boolean | null)[][] = Array.from({ length: N }, () =>
    new Array<boolean | null>(N).fill(null),
  );
  const reserved: boolean[][] = Array.from({ length: N }, () =>
    new Array<boolean>(N).fill(false),
  );
  const isFinderOrTiming: boolean[][] = Array.from({ length: N }, () =>
    new Array<boolean>(N).fill(false),
  );

  const setFixed = (r: number, c: number, val: boolean, finder = false) => {
    if (r < 0 || r >= N || c < 0 || c >= N) return;
    modules[r][c] = val;
    reserved[r][c] = true;
    if (finder) isFinderOrTiming[r][c] = true;
  };

  // Finder patterns + separators
  const placeFinder = (top: number, left: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || rr >= N || cc < 0 || cc >= N) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const isCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        setFixed(rr, cc, inOuter && (isBorder || isCenter), true);
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, N - 7);
  placeFinder(N - 7, 0);

  // Alignment patterns
  for (const ar of spec.align) {
    for (const ac of spec.align) {
      if (reserved[ar][ac]) continue;
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          const isEdge = Math.abs(r) === 2 || Math.abs(c) === 2;
          const isCenter = r === 0 && c === 0;
          setFixed(ar + r, ac + c, isEdge || isCenter, true);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < N - 8; i++) {
    if (!reserved[6][i]) setFixed(6, i, i % 2 === 0, true);
    if (!reserved[i][6]) setFixed(i, 6, i % 2 === 0, true);
  }

  // Dark module & reserve format info areas
  setFixed(N - 8, 8, true, true);
  for (let i = 0; i < 9; i++) {
    if (!reserved[8][i]) reserved[8][i] = true;
    if (!reserved[i][8]) reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i++) {
    if (!reserved[8][N - 1 - i]) reserved[8][N - 1 - i] = true;
    if (!reserved[N - 1 - i][8]) reserved[N - 1 - i][8] = true;
  }

  // Place data bits in zig-zag
  const allBits: number[] = [];
  for (const w of interleaved) {
    for (let i = 7; i >= 0; i--) allBits.push((w >> i) & 1);
  }

  let bitIdx = 0;
  let up = true;
  for (let col = N - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < N; step++) {
      const r = up ? N - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (!reserved[r][c]) {
          const bit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
          // Apply mask pattern 0: (r + c) % 2 === 0
          const masked = (r + c) % 2 === 0 ? bit ^ 1 : bit;
          modules[r][c] = masked === 1;
        }
      }
    }
    up = !up;
  }

  // Format info for ECC Level H (10) + Mask 0 (000) -> 10000 -> BCH -> 001011010001001
  const formatBits = [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 0, 1, 0, 0, 1];
  const fCoords1: [number, number][] = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  const fCoords2: [number, number][] = [
    [N - 1, 8], [N - 2, 8], [N - 3, 8], [N - 4, 8], [N - 5, 8], [N - 6, 8], [N - 7, 8],
    [8, N - 8], [8, N - 7], [8, N - 6], [8, N - 5], [8, N - 4], [8, N - 3], [8, N - 2], [8, N - 1],
  ];
  for (let i = 0; i < 15; i++) {
    const val = formatBits[i] === 1;
    modules[fCoords1[i][0]][fCoords1[i][1]] = val;
    modules[fCoords2[i][0]][fCoords2[i][1]] = val;
  }

  return {
    size: N,
    modules: modules.map((row) => row.map((v) => Boolean(v))),
    isFinderOrTiming,
  };
}

// ---------------------------------------------------------------------------
// QR Persistence per user (MMKV with memory fallback)
// ---------------------------------------------------------------------------

const qrMemoryCache: Record<string, string> = {};

export function getOrStoreUserQrPayload(userId: string, preferredPayload: string): string {
  const key = `artha_user_qr_${userId || 'me'}`;
  if (preferredPayload && preferredPayload.trim()) {
    try {
      const { createMMKV } = require('react-native-mmkv');
      const storage = createMMKV({ id: 'artha_user_qr' });
      storage.set(key, preferredPayload.trim());
    } catch {
      qrMemoryCache[key] = preferredPayload.trim();
    }
    return preferredPayload.trim();
  }
  try {
    const { createMMKV } = require('react-native-mmkv');
    const storage = createMMKV({ id: 'artha_user_qr' });
    const existing = storage.getString(key);
    if (existing && !/\/u\/me$/i.test(existing.trim())) {
      return existing.split('|')[0].trim();
    }
  } catch {
    if (qrMemoryCache[key] && !/\/u\/me$/i.test(qrMemoryCache[key].trim())) {
      return qrMemoryCache[key].split('|')[0].trim();
    }
  }
  return `artha://u/${userId || 'me'}`;
}
