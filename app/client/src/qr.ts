// Minimalny generator kodów QR (tryb bajtowy, korekcja błędów M, wersje 1–40).
// Bez zależności zewnętrznych — kod QR parowania MCP generuje się lokalnie
// w przeglądarce, dane parowania nie lecą do żadnego serwisu QR.
//
// Tabele stałych (ECC_CODEWORDS_PER_BLOCK / NUM_ERROR_CORRECTION_BLOCKS dla
// poziomu M) pochodzą z biblioteki QR Code generator Project Nayuki
// (licencja MIT, https://www.nayuki.io/page/qr-code-generator-library);
// implementacja poniżej jest napisana na potrzeby tej przestrzeni.

// Poziom M, indeks = wersja (0 = nieużywany).
const ECC_PER_BLOCK_M = [
  -1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26,
  26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
  28, 28, 28,
];
const NUM_BLOCKS_M = [
  -1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17,
  17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49,
];

function numRawDataModules(ver: number): number {
  let result = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const numAlign = Math.floor(ver / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (ver >= 7) result -= 36;
  }
  return result;
}

function numDataCodewords(ver: number): number {
  return (
    Math.floor(numRawDataModules(ver) / 8) -
    ECC_PER_BLOCK_M[ver]! * NUM_BLOCKS_M[ver]!
  );
}

/* --- Reed–Solomon nad GF(256), wielomian pierwotny 0x11D --- */

function rsMultiply(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    if (((y >>> i) & 1) !== 0) z ^= x;
  }
  return z & 0xff;
}

function rsDivisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < result.length; j++) {
      result[j] = rsMultiply(result[j]!, root);
      if (j + 1 < result.length) result[j]! ^= result[j + 1]!;
    }
    root = rsMultiply(root, 0x02);
  }
  return result;
}

function rsRemainder(data: number[], divisor: number[]): number[] {
  const result = new Array<number>(divisor.length).fill(0);
  for (const b of data) {
    const factor = b ^ result.shift()!;
    result.push(0);
    for (let i = 0; i < divisor.length; i++) {
      result[i]! ^= rsMultiply(divisor[i]!, factor);
    }
  }
  return result;
}

function addEccAndInterleave(data: number[], ver: number): number[] {
  const numBlocks = NUM_BLOCKS_M[ver]!;
  const blockEccLen = ECC_PER_BLOCK_M[ver]!;
  const rawCodewords = Math.floor(numRawDataModules(ver) / 8);
  const numShortBlocks = numBlocks - (rawCodewords % numBlocks);
  const shortBlockLen = Math.floor(rawCodewords / numBlocks);
  const divisor = rsDivisor(blockEccLen);
  const blocks: number[][] = [];
  let k = 0;
  for (let i = 0; i < numBlocks; i++) {
    const datLen = shortBlockLen - blockEccLen + (i < numShortBlocks ? 0 : 1);
    const dat = data.slice(k, k + datLen);
    k += datLen;
    const block = [...dat, ...rsRemainder(dat, divisor)];
    // Krótsze bloki dostają bajt-wypełniacz na granicy dane/ECC, żeby
    // wszystkie bloki miały tę samą długość; przeplatanie poniżej go pomija.
    if (i < numShortBlocks) block.splice(datLen, 0, 0);
    blocks.push(block);
  }
  const result: number[] = [];
  for (let i = 0; i < blocks[0]!.length; i++) {
    blocks.forEach((block, j) => {
      if (i !== shortBlockLen - blockEccLen || j >= numShortBlocks) {
        result.push(block[i]!);
      }
    });
  }
  return result;
}

/* --- Budowa macierzy modułów --- */

function alignmentPositions(ver: number): number[] {
  if (ver === 1) return [];
  const num = Math.floor(ver / 7) + 2;
  const size = ver * 4 + 17;
  const step =
    ver === 32
      ? 26
      : Math.floor((ver * 4 + num * 2 + 1) / (2 * num - 2)) * 2;
  const result = new Array<number>(num);
  result[0] = 6;
  let pos = size - 7;
  for (let i = num - 1; i >= 1; i--) {
    result[i] = pos;
    pos -= step;
  }
  return result;
}

const getBit = (x: number, i: number): boolean => ((x >>> i) & 1) !== 0;

/**
 * Koduje tekst (UTF-8) jako kod QR. Zwraca macierz modułów:
 * modules[y][x] === true oznacza ciemny moduł. Bez strefy ciszy —
 * dodaje ją komponent renderujący.
 */
export function encodeQr(text: string): { version: number; modules: boolean[][] } {
  const bytes = [...new TextEncoder().encode(text)];

  // Najmniejsza wersja, w której dane się mieszczą (nagłówek: tryb 4 bity +
  // długość 8 bitów dla wersji 1–9, 16 bitów dla 10–40).
  let version = 0;
  for (let ver = 1; ver <= 40; ver++) {
    const headerBits = 4 + (ver <= 9 ? 8 : 16);
    if (headerBits + bytes.length * 8 <= numDataCodewords(ver) * 8) {
      version = ver;
      break;
    }
  }
  if (version === 0) throw new Error("Tekst za długi na kod QR.");

  // Strumień bitów danych: tryb bajtowy (0100), długość, bajty, terminator,
  // wyrównanie do bajtu i bajty wypełniające EC/11.
  const bits: number[] = [];
  const push = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  const capacityBits = numDataCodewords(version) * 8;
  push(0, Math.min(4, capacityBits - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capacityBits; pad ^= 0xec ^ 0x11) {
    push(pad, 8);
  }
  const dataCodewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j]!;
    dataCodewords.push(byte);
  }
  const codewords = addEccAndInterleave(dataCodewords, version);

  const size = version * 4 + 17;
  const modules: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false),
  );
  const isFunction: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false),
  );
  const set = (x: number, y: number, dark: boolean) => {
    if (0 <= x && x < size && 0 <= y && y < size) {
      modules[y]![x] = dark;
      isFunction[y]![x] = true;
    }
  };

  // Wzory synchronizacji (timing).
  for (let i = 0; i < size; i++) {
    set(i, 6, i % 2 === 0);
    set(6, i, i % 2 === 0);
  }
  // Wzory pozycjonujące (finder) z separatorami.
  const finder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    }
  };
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);
  // Wzory wyrównania (alignment).
  const align = alignmentPositions(version);
  for (let i = 0; i < align.length; i++) {
    for (let j = 0; j < align.length; j++) {
      const skip =
        (i === 0 && j === 0) ||
        (i === 0 && j === align.length - 1) ||
        (i === align.length - 1 && j === 0);
      if (skip) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          set(align[j]! + dx, align[i]! + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }
  }
  // Zarezerwuj miejsca na bity formatu i wersji (wartości wpisane na końcu).
  const reserveFormat = () => {
    for (let i = 0; i <= 5; i++) set(8, i, false);
    set(8, 7, false);
    set(8, 8, false);
    set(7, 8, false);
    for (let i = 9; i < 15; i++) set(14 - i, 8, false);
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, false);
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, false);
    set(8, size - 8, true); // zawsze ciemny moduł
  };
  reserveFormat();
  if (version >= 7) {
    for (let i = 0; i < 18; i++) {
      set(size - 11 + (i % 3), Math.floor(i / 3), false);
      set(Math.floor(i / 3), size - 11 + (i % 3), false);
    }
  }

  // Umieść bity kodu (zigzag od prawego dolnego rogu, omijając kolumnę 6).
  // Maska 0: moduł odwracany, gdy (x + y) jest parzyste — każda maska jest
  // poprawna, o ile bity formatu ją deklarują.
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!isFunction[y]![x]) {
          let dark = false;
          if (bitIndex < totalBits) {
            dark = getBit(codewords[bitIndex >>> 3]!, 7 - (bitIndex & 7));
            bitIndex++;
          }
          if ((x + y) % 2 === 0) dark = !dark;
          modules[y]![x] = dark;
        }
      }
    }
  }

  // Bity formatu: poziom M = 00, maska 0, BCH (generator 0x537), maska 0x5412.
  const formatData = 0b00_000; // (poziom M << 3) | maska 0
  let rem = formatData;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const formatBits = ((formatData << 10) | rem) ^ 0x5412;
  for (let i = 0; i <= 5; i++) set(8, i, getBit(formatBits, i));
  set(8, 7, getBit(formatBits, 6));
  set(8, 8, getBit(formatBits, 7));
  set(7, 8, getBit(formatBits, 8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, getBit(formatBits, i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, getBit(formatBits, i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, getBit(formatBits, i));
  set(8, size - 8, true);

  // Bity wersji (od wersji 7): BCH generator 0x1F25.
  if (version >= 7) {
    let vrem = version;
    for (let i = 0; i < 12; i++) vrem = (vrem << 1) ^ ((vrem >>> 11) * 0x1f25);
    const versionBits = (version << 12) | vrem;
    for (let i = 0; i < 18; i++) {
      const dark = getBit(versionBits, i);
      set(size - 11 + (i % 3), Math.floor(i / 3), dark);
      set(Math.floor(i / 3), size - 11 + (i % 3), dark);
    }
  }

  return { version, modules };
}
