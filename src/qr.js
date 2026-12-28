/**
 * QR code encoder (ISO/IEC 18004). Pure functions, no I/O.
 * Only what judge links need: byte mode, error correction level M, versions 1-10.
 */

// One row per version, level M: [ecc codewords per block, blocks, data codewords, alignment centres].
const VERSIONS = [
  [10, 1, 16, []],
  [16, 1, 28, [6, 18]],
  [26, 1, 44, [6, 22]],
  [18, 2, 64, [6, 26]],
  [24, 2, 86, [6, 30]],
  [16, 4, 108, [6, 34]],
  [18, 4, 124, [6, 22, 38]],
  [22, 4, 154, [6, 24, 42]],
  [22, 5, 182, [6, 26, 46]],
  [26, 5, 216, [6, 28, 50]],
];

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Multiply in GF(256) with the QR polynomial x^8 + x^4 + x^3 + x^2 + 1. */
function multiply(a, b) {
  let product = 0;
  for (let i = 7; i >= 0; i--) {
    product = (product << 1) ^ ((product >> 7) * 0x11d);
    if ((b >> i) & 1) product ^= a;
  }
  return product;
}

/**
 * Reed-Solomon error correction codewords: the remainder of the data divided
 * by the generator polynomial (x - 1)(x - 2)(x - 4)... in GF(256).
 * @param {number[]} data
 * @param {number} count
 */
export function reedSolomon(data, count) {
  // Coefficients from high to low degree, leading 1 left out.
  const generator = Array(count).fill(0);
  generator[count - 1] = 1;
  for (let i = 0, root = 1; i < count; i++, root = multiply(root, 2)) {
    for (let j = 0; j < count; j++) generator[j] = multiply(generator[j], root) ^ (generator[j + 1] ?? 0);
  }
  const remainder = Array(count).fill(0);
  for (const byte of data) {
    const factor = byte ^ remainder.shift();
    remainder.push(0);
    generator.forEach((g, i) => (remainder[i] ^= multiply(g, factor)));
  }
  return remainder;
}

/** Append BCH check bits, used to protect the format and version fields. */
function bch(value, generator, checkBits) {
  let rest = value;
  for (let i = 0; i < checkBits; i++) rest = (rest << 1) ^ ((rest >> (checkBits - 1)) * generator);
  return (value << checkBits) | rest;
}

/** 15 format bits for level M (whose indicator is 00), masked as the spec requires. */
export const formatBits = (mask) => bch(mask, 0x537, 10) ^ 0x5412;
/** 18 version bits, only present from version 7. */
export const versionBits = (version) => bch(version, 0x1f25, 12);

/** Pick the smallest version and build its interleaved data and ECC codewords. */
function codewords(text) {
  const bytes = new TextEncoder().encode(text);
  // Header is a 4-bit mode plus a length of 8 bits, or 16 bits from version 10.
  const index = VERSIONS.findIndex(([, , size], i) => 4 + (i < 9 ? 8 : 16) + bytes.length * 8 <= size * 8);
  if (index < 0) throw new RangeError('Text is too long for a version 10 QR code');
  const [eccLength, blocks, size] = VERSIONS[index];

  let bits = '0100' + bytes.length.toString(2).padStart(index < 9 ? 8 : 16, '0');
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
  // Terminator; the header is 4 bits off a byte boundary, so this also realigns.
  bits += '0'.repeat(Math.min(4, size * 8 - bits.length));
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
  for (let pad = 0xec; data.length < size; pad ^= 0xec ^ 0x11) data.push(pad);

  // Data is split into blocks; the last ones take one extra byte each.
  const short = Math.floor(size / blocks);
  const dataBlocks = [];
  for (let b = 0, at = 0; b < blocks; b++) {
    const length = short + (b >= blocks - (size % blocks) ? 1 : 0);
    dataBlocks.push(data.slice(at, (at += length)));
  }
  const eccBlocks = dataBlocks.map((block) => reedSolomon(block, eccLength));

  // Interleaving spreads a scratch or smudge across all blocks.
  const out = [];
  for (const group of [dataBlocks, eccBlocks]) {
    for (let i = 0; i < Math.max(...group.map((g) => g.length)); i++) {
      for (const block of group) if (i < block.length) out.push(block[i]);
    }
  }
  return { version: index + 1, out };
}

/** Draw everything that is not data, and remember which modules that covers. */
function functionPatterns(version) {
  const size = version * 4 + 17;
  const grid = () => Array.from({ length: size }, () => Array(size).fill(false));
  const modules = grid();
  const reserved = grid();
  const set = (x, y, dark) => {
    modules[y][x] = dark;
    reserved[y][x] = true;
  };

  for (let i = 0; i < size; i++) {
    set(i, 6, i % 2 === 0);
    set(6, i, i % 2 === 0);
  }
  // Finder patterns with their light separator ring.
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && y >= 0 && x < size && y < size) set(x, y, ring !== 2 && ring !== 4);
      }
    }
  }
  const centres = VERSIONS[version - 1][3];
  const last = size - 7;
  for (const cy of centres) {
    for (const cx of centres) {
      // These three would sit on top of the finder patterns.
      if ((cx === 6 && cy === 6) || (cx === 6 && cy === last) || (cx === last && cy === 6)) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }
  if (version >= 7) {
    const bits = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, dark);
      set(b, a, dark);
    }
  }
  // Reserve the format areas now so data skips them; the real bits depend on the mask.
  drawFormat(set, size, 0);
  return { size, modules, reserved, set };
}

/** Write both copies of the format bits, plus the module that is always dark. */
function drawFormat(set, size, bits) {
  for (let i = 0; i < 15; i++) {
    const dark = ((bits >> i) & 1) === 1;
    if (i < 8) set(8, i < 6 ? i : i + 1, dark);
    else set(i === 8 ? 7 : 14 - i, 8, dark);
    if (i < 8) set(size - 1 - i, 8, dark);
    else set(8, size - 15 + i, dark);
  }
  set(8, size - 8, true);
}

/** Fill the free modules in two-column strips, snaking up and down from the right. */
function placeData({ size, modules, reserved }, data) {
  let bit = 0;
  let upward = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5; // the vertical timing pattern is not part of any strip
    for (let i = 0; i < size; i++) {
      const y = upward ? size - 1 - i : i;
      for (const x of [right, right - 1]) {
        if (reserved[y][x]) continue;
        // Past the end these are the remainder bits, which stay light.
        modules[y][x] = ((data[bit >> 3] >> (7 - (bit & 7))) & 1) === 1;
        bit++;
      }
    }
    upward = !upward;
  }
}

/**
 * The spec's four penalties for patterns that scanners find hard to read.
 * @param {boolean[][]} modules
 */
export function penalty(modules) {
  const size = modules.length;
  const rows = modules.map((row) => row.map(Number).join(''));
  const columns = modules.map((_, x) => modules.map((row) => Number(row[x])).join(''));
  let score = 0;
  for (const line of [...rows, ...columns]) {
    // Long runs of one colour.
    for (const [run] of line.matchAll(/0{5,}|1{5,}/g)) score += run.length - 2;
    // Look-alikes of a finder pattern; the quiet zone counts as light. Lookahead catches overlaps.
    score += 40 * [...`0000${line}0000`.matchAll(/(?=00001011101|10111010000)/g)].length;
  }
  // 2x2 blocks of one colour.
  for (let y = 1; y < size; y++) {
    for (let x = 1; x < size; x++) {
      const c = modules[y][x];
      if (modules[y - 1][x] === c && modules[y][x - 1] === c && modules[y - 1][x - 1] === c) score += 3;
    }
  }
  // Imbalance: 10 points for every full 5% away from half dark.
  const dark = modules.flat().filter(Boolean).length;
  return score + 10 * Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size));
}

/**
 * Encode text as a QR code, without a quiet zone.
 * @param {string} text
 * @param {number} [forceMask] for tests; normally the mask with the lowest penalty wins
 * @returns {boolean[][]} rows of modules, true = dark
 * @throws {RangeError} if the text needs more than version 10 (213 UTF-8 bytes)
 */
export function qrMatrix(text, forceMask) {
  const { version, out } = codewords(text);
  const symbol = functionPatterns(version);
  placeData(symbol, out);
  const { size, modules, reserved, set } = symbol;

  // Flipping is its own undo, so each mask is applied, scored and removed.
  const apply = (mask) => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) if (!reserved[y][x] && MASKS[mask](x, y)) modules[y][x] = !modules[y][x];
    }
    drawFormat(set, size, formatBits(mask));
  };
  let best = forceMask;
  if (best === undefined) {
    let lowest = Infinity;
    for (let mask = 0; mask < 8; mask++) {
      apply(mask);
      const score = penalty(modules);
      if (score < lowest) [lowest, best] = [score, mask];
      apply(mask);
    }
  }
  apply(best);
  return modules;
}

/**
 * The same code as an SVG path, one unit per module, with the 4-module quiet zone.
 * @param {string} text
 * @returns {{size: number, path: string}} size is the side of the viewBox
 */
export function qrPath(text) {
  const modules = qrMatrix(text);
  let path = '';
  modules.forEach((row, y) => {
    // Each horizontal run of dark modules is one rectangle.
    for (const run of row.map(Number).join('').matchAll(/1+/g)) {
      path += `M${run.index + 4} ${y + 4}h${run[0].length}v1h-${run[0].length}z`;
    }
  });
  return { size: modules.length + 8, path };
}
