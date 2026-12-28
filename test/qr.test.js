import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { formatBits, penalty, qrMatrix, qrPath, reedSolomon, versionBits } from '../src/qr.js';

const url = 'https://jury.example.org/j/Zk3_9aQx-7LmN2pR5tVwY8bC1dF4gH6j';
const rows = (m) => m.map((row) => row.map(Number).join(''));

test('Reed-Solomon codewords match the worked example in ISO 18004 (01234567, 1-M)', () => {
  const data = [0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11];
  assert.deepEqual(reedSolomon(data, 10), [0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
});

test('format and version bits match the spec tables', () => {
  assert.equal(formatBits(0), 0b101010000010010);
  assert.equal(formatBits(5), 0b100000011001110);
  assert.equal(versionBits(7), 0x07c94);
  assert.equal(versionBits(10), 0x0a4d3);
});

// The hash is of a matrix that two independent decoders (macOS Vision and
// CIDetector) read back exactly. A change here needs decoding again.
test('a judge link still gives the verified matrix', () => {
  const hash = createHash('sha256').update(rows(qrMatrix(url)).join('\n')).digest('hex');
  assert.equal(hash, '512227c2278913b80f4069045ddd8f0cb2e2a2d6024d40caeb9babb2f0e74c9b');
});

test('the smallest version that fits is used, counted in UTF-8 bytes', () => {
  [14, 26, 42, 62, 84, 106, 122, 152, 180, 213].forEach((capacity, i) => {
    assert.equal(qrMatrix('a'.repeat(capacity)).length, 21 + i * 4);
    if (i < 9) assert.equal(qrMatrix('a'.repeat(capacity + 1)).length, 25 + i * 4);
  });
  assert.equal(qrMatrix('é'.repeat(8)).length, 25);
});

test('text past version 10 throws', () => {
  assert.throws(() => qrMatrix('a'.repeat(214)), RangeError);
  assert.throws(() => qrPath('é'.repeat(107)), RangeError);
});

test('finder and timing patterns and the dark module are in place', () => {
  const m = rows(qrMatrix(url));
  const size = m.length;
  assert.ok(m.every((row) => row.length === size));
  const finder = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];
  for (const [x, y] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
    assert.deepEqual(finder.map((_, i) => m[y + i].slice(x, x + 7)), finder);
  }
  for (let i = 8; i < size - 8; i++) assert.deepEqual([m[6][i], m[i][6]], i % 2 ? ['0', '0'] : ['1', '1']);
  assert.equal(m[size - 8][8], '1');
});

test('the automatic mask has the lowest penalty of all eight', () => {
  const scores = Array.from({ length: 8 }, (_, mask) => penalty(qrMatrix(url, mask)));
  assert.equal(penalty(qrMatrix(url)), Math.min(...scores));
});

test('the path draws exactly the matrix, inside a 4-module quiet zone', () => {
  const m = qrMatrix(url);
  const { size, path } = qrPath(url);
  assert.equal(size, m.length + 8);
  const drawn = m.map((row) => row.map(() => false));
  const run = /M(\d+) (\d+)h(\d+)v1h-\3z/g;
  for (const [, x, y, width] of path.matchAll(run)) {
    for (let i = 0; i < Number(width); i++) drawn[y - 4][Number(x) - 4 + i] = true;
  }
  assert.equal(path.replace(run, ''), '');
  assert.deepEqual(drawn, m);
});
