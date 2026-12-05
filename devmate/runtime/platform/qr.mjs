// A QR code (ISO/IEC 18004) of a text, in byte mode, made here: what devmate mesh setup shows in the terminal for the
// phone to scan (the link that pairs it). Nothing is sent anywhere to make it.

// Per version (1 to 40): error correction codewords in each block, and the number of blocks, of levels L and M.
const ECC_PER_BLOCK = {
  L: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  M: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28]
};
const BLOCKS = {
  L: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  M: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49]
};
// The two bits of a level in the format information.
const LEVEL_BITS = { L: 1, M: 0 };

// The modules a version has for data and error correction: all of them, less the patterns that are always there.
function rawModules(version) {
  let modules = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const aligned = Math.floor(version / 7) + 2;
    modules -= (25 * aligned - 10) * aligned - 55;
    if (version >= 7) modules -= 36;
  }
  return modules;
}
const dataCodewords = (version, level) => Math.floor(rawModules(version) / 8) - ECC_PER_BLOCK[level][version - 1] * BLOCKS[level][version - 1];

// Arithmetic in GF(2^8) with the polynomial x^8 + x^4 + x^3 + x^2 + 1.
function multiply(x, y) {
  let product = 0;
  for (let bit = 7; bit >= 0; bit--) {
    product = (product << 1) ^ ((product >>> 7) * 0x11d);
    product ^= ((y >>> bit) & 1) * x;
  }
  return product;
}
// The Reed-Solomon generator of a degree, highest power first (without its leading 1).
function generator(degree) {
  const result = new Array(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = multiply(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = multiply(root, 0x02);
  }
  return result;
}
// The error correction codewords of a block: the remainder of its data divided by the generator.
function remainder(data, divisor) {
  const result = divisor.map(() => 0);
  for (const byte of data) {
    const factor = byte ^ result.shift();
    result.push(0);
    divisor.forEach((coefficient, index) => { result[index] ^= multiply(coefficient, factor); });
  }
  return result;
}

// The codewords of a text at a version and level: its bits, padded, split into blocks, each with its error correction,
// and interleaved.
function codewords(bytes, version, level) {
  const bits = [], put = (value, length) => { for (let bit = length - 1; bit >= 0; bit--) bits.push((value >>> bit) & 1); };
  put(0b0100, 4);
  put(bytes.length, version <= 9 ? 8 : 16);
  for (const byte of bytes) put(byte, 8);
  const capacity = dataCodewords(version, level) * 8;
  put(0, Math.min(4, capacity - bits.length));
  put(0, (8 - bits.length % 8) % 8);
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = [];
  for (let index = 0; index < bits.length; index += 8) data.push(bits.slice(index, index + 8).reduce((byte, bit) => (byte << 1) | bit, 0));
  const blocks = BLOCKS[level][version - 1], eccLength = ECC_PER_BLOCK[level][version - 1], raw = Math.floor(rawModules(version) / 8);
  const short = blocks - raw % blocks, shortLength = Math.floor(raw / blocks), divisor = generator(eccLength);
  const made = [];
  for (let index = 0, at = 0; index < blocks; index++) {
    const length = shortLength - eccLength + (index < short ? 0 : 1), part = data.slice(at, at + length);
    at += length;
    made.push({ data: part, ecc: remainder(part, divisor) });
  }
  const result = [];
  for (let index = 0; index <= shortLength - eccLength; index++) for (const block of made) if (index < block.data.length) result.push(block.data[index]);
  for (let index = 0; index < eccLength; index++) for (const block of made) result.push(block.ecc[index]);
  return result;
}

// Where the alignment patterns are centred, on either axis.
function alignment(version, size) {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2, step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  const result = [6];
  for (let index = 0, at = size - 7; index < count - 1; index++, at -= step) result.splice(1, 0, at);
  return result;
}
// The bits of a BCH code: data followed by its remainder (of length bits) by the generator poly.
function bch(data, poly, length) {
  let rest = data;
  for (let index = 0; index < length; index++) rest = (rest << 1) ^ ((rest >>> (length - 1)) * poly);
  return data << length | rest;
}
const MASKS = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, x => x % 3 === 0, (x, y) => (x + y) % 3 === 0, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => x * y % 2 + x * y % 3 === 0, (x, y) => (x * y % 2 + x * y % 3) % 2 === 0, (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0];

// The matrix of one mask: true is a dark module.
function matrix(version, level, words, mask) {
  const size = version * 4 + 17, dark = Array.from({ length: size }, () => new Array(size).fill(false)), fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, value) => { dark[y][x] = value; fixed[y][x] = true; };
  for (let index = 0; index < size; index++) { set(6, index, index % 2 === 0); set(index, 6, index % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, distance = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, distance !== 2 && distance !== 4);
    }
  }
  const centres = alignment(version, size), last = centres.length - 1;
  centres.forEach((cx, i) => centres.forEach((cy, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  // Format information (and the module that is always dark), then the version information.
  const format = bch(LEVEL_BITS[level] << 3 | mask, 0x537, 10) ^ 0x5412;
  const bit = (value, index) => ((value >>> index) & 1) !== 0;
  for (let index = 0; index <= 5; index++) set(8, index, bit(format, index));
  set(8, 7, bit(format, 6)); set(8, 8, bit(format, 7)); set(7, 8, bit(format, 8));
  for (let index = 9; index < 15; index++) set(14 - index, 8, bit(format, index));
  for (let index = 0; index < 8; index++) set(size - 1 - index, 8, bit(format, index));
  for (let index = 8; index < 15; index++) set(8, size - 15 + index, bit(format, index));
  set(8, size - 8, true);
  if (version >= 7) {
    const info = bch(version, 0x1f25, 12);
    for (let index = 0; index < 18; index++) {
      const a = size - 11 + index % 3, b = Math.floor(index / 3);
      set(a, b, bit(info, index)); set(b, a, bit(info, index));
    }
  }
  // The codewords, two columns at a time from the right, up and down in turn, past the timing column.
  let index = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) for (let column = 0; column < 2; column++) {
      const x = right - column, upward = ((right + 1) & 2) === 0, y = upward ? size - 1 - step : step;
      if (fixed[y][x]) continue;
      if (index < words.length * 8) { dark[y][x] = bit(words[index >>> 3], 7 - (index & 7)); index++; }
    }
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[mask](x, y)) dark[y][x] = !dark[y][x];
  return dark;
}

// How much a matrix keeps a reader from finding its way (the penalties of the standard): the lowest is shown.
function penalty(dark) {
  const size = dark.length;
  let score = 0, count = 0;
  const lines = [...dark, ...dark.map((_, x) => dark.map(row => row[x]))];
  for (const line of lines) {
    for (let start = 0; start < size;) {
      let end = start;
      while (end < size && line[end] === line[start]) end++;
      if (end - start >= 5) score += 3 + end - start - 5;
      start = end;
    }
    const text = line.map(value => value ? '1' : '0').join('');
    for (const pattern of ['10111010000', '00001011101']) for (let at = text.indexOf(pattern); at !== -1; at = text.indexOf(pattern, at + 1)) score += 40;
  }
  for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
    const value = dark[y][x];
    if (value === dark[y][x + 1] && value === dark[y + 1][x] && value === dark[y + 1][x + 1]) score += 3;
  }
  for (const row of dark) for (const value of row) if (value) count++;
  return score + (Math.ceil(Math.abs(count * 20 - size * size * 10) / (size * size)) - 1) * 10;
}

/** The modules of the QR code of a text (true: dark), at the smallest version that holds it at level M. */
export function qrMatrix(text, { level = 'M' } = {}) {
  const bytes = [...Buffer.from(String(text), 'utf8')];
  const version = Array.from({ length: 40 }, (_, index) => index + 1).find(each => dataCodewords(each, level) * 8 >= 4 + (each <= 9 ? 8 : 16) + bytes.length * 8);
  if (!version) throw new Error('The text is too long for a QR code.');
  const words = codewords(bytes, version, level);
  let best = null, lowest = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const made = matrix(version, level, words, mask), score = penalty(made);
    if (score < lowest) { lowest = score; best = made; }
  }
  return best;
}

/**
 * The QR code of a text for a terminal: two rows of modules a line, in dark characters on a light background (whatever
 * the terminal's colours are), with the margin a reader needs around it.
 */
export function qrTerminal(text) {
  const dark = qrMatrix(text), margin = 2, size = dark.length + margin * 2;
  const at = (x, y) => x >= margin && y >= margin && x < size - margin && y < size - margin && dark[y - margin][x - margin];
  const lines = [];
  for (let y = 0; y < size; y += 2) {
    let line = '';
    for (let x = 0; x < size; x++) {
      const top = at(x, y), bottom = y + 1 < size && at(x, y + 1);
      line += top && bottom ? '█' : top ? '▀' : bottom ? '▄' : ' ';
    }
    lines.push('\x1b[30;107m' + line + '\x1b[0m');
  }
  return lines.join('\n') + '\n';
}
