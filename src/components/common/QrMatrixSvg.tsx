import React, { useMemo } from 'react';

/* ============================================================================
 * 零外网依赖纯 TypeScript 标准 QR Code (ISO/IEC 18004) 矩阵编码器与 SVG 组件
 * 支持 Byte 模式 UTF-8 编码、自动 Version 1~14 选型、Reed-Solomon 纠错码、
 * 全部 8 种 Mask 惩罚评分最优选择与标准 Quiet Zone，生成真可扫矢量 <svg>
 * ========================================================================== */

export type QrEccLevel = 'L' | 'M' | 'Q' | 'H';

interface EcBlockSpec {
  ecPerBlock: number;
  groups: Array<[blocks: number, dataCodewords: number]>;
}

// ISO/IEC 18004 Table 9: Versions 1..14 across L, M, Q, H
const EC_TABLE: Record<QrEccLevel, Array<EcBlockSpec | null>> = {
  L: [
    null,
    { ecPerBlock: 7, groups: [[1, 19]] },
    { ecPerBlock: 10, groups: [[1, 34]] },
    { ecPerBlock: 15, groups: [[1, 55]] },
    { ecPerBlock: 20, groups: [[1, 80]] },
    { ecPerBlock: 26, groups: [[1, 108]] },
    { ecPerBlock: 18, groups: [[2, 68]] },
    { ecPerBlock: 20, groups: [[2, 78]] },
    { ecPerBlock: 24, groups: [[2, 97]] },
    { ecPerBlock: 30, groups: [[2, 116]] },
    { ecPerBlock: 18, groups: [[2, 68], [2, 69]] },
    { ecPerBlock: 20, groups: [[4, 81]] },
    { ecPerBlock: 24, groups: [[2, 92], [2, 93]] },
    { ecPerBlock: 26, groups: [[4, 107]] },
    { ecPerBlock: 30, groups: [[3, 115], [1, 116]] },
  ],
  M: [
    null,
    { ecPerBlock: 10, groups: [[1, 16]] },
    { ecPerBlock: 16, groups: [[1, 28]] },
    { ecPerBlock: 26, groups: [[1, 44]] },
    { ecPerBlock: 18, groups: [[2, 32]] },
    { ecPerBlock: 24, groups: [[2, 43]] },
    { ecPerBlock: 16, groups: [[4, 27]] },
    { ecPerBlock: 18, groups: [[4, 31]] },
    { ecPerBlock: 22, groups: [[2, 38], [2, 39]] },
    { ecPerBlock: 22, groups: [[3, 36], [2, 37]] },
    { ecPerBlock: 26, groups: [[4, 43], [1, 44]] },
    { ecPerBlock: 30, groups: [[1, 50], [4, 51]] },
    { ecPerBlock: 22, groups: [[6, 36], [2, 37]] },
    { ecPerBlock: 22, groups: [[8, 37], [1, 38]] },
    { ecPerBlock: 24, groups: [[4, 40], [5, 41]] },
  ],
  Q: [
    null,
    { ecPerBlock: 13, groups: [[1, 13]] },
    { ecPerBlock: 22, groups: [[1, 22]] },
    { ecPerBlock: 18, groups: [[2, 17]] },
    { ecPerBlock: 26, groups: [[2, 24]] },
    { ecPerBlock: 18, groups: [[2, 15], [2, 16]] },
    { ecPerBlock: 24, groups: [[4, 19]] },
    { ecPerBlock: 18, groups: [[2, 14], [4, 15]] },
    { ecPerBlock: 22, groups: [[4, 18], [2, 19]] },
    { ecPerBlock: 20, groups: [[4, 16], [4, 17]] },
    { ecPerBlock: 24, groups: [[6, 19], [2, 20]] },
    { ecPerBlock: 28, groups: [[4, 22], [4, 23]] },
    { ecPerBlock: 26, groups: [[4, 20], [6, 21]] },
    { ecPerBlock: 24, groups: [[8, 20], [4, 21]] },
    { ecPerBlock: 20, groups: [[11, 16], [5, 17]] },
  ],
  H: [
    null,
    { ecPerBlock: 17, groups: [[1, 9]] },
    { ecPerBlock: 28, groups: [[1, 16]] },
    { ecPerBlock: 22, groups: [[2, 13]] },
    { ecPerBlock: 16, groups: [[4, 9]] },
    { ecPerBlock: 22, groups: [[2, 11], [2, 12]] },
    { ecPerBlock: 28, groups: [[4, 15]] },
    { ecPerBlock: 26, groups: [[4, 13], [1, 14]] },
    { ecPerBlock: 26, groups: [[4, 14], [2, 15]] },
    { ecPerBlock: 24, groups: [[4, 12], [4, 13]] },
    { ecPerBlock: 28, groups: [[6, 15], [2, 16]] },
    { ecPerBlock: 24, groups: [[3, 12], [8, 13]] },
    { ecPerBlock: 28, groups: [[7, 14], [4, 15]] },
    { ecPerBlock: 22, groups: [[12, 11], [4, 12]] },
    { ecPerBlock: 24, groups: [[11, 12], [5, 13]] },
  ],
};

// Alignment pattern center positions for Versions 1..14
const ALIGNMENT_POSITIONS: number[][] = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
];

const ECC_FORMAT_BITS: Record<QrEccLevel, number> = {
  L: 1, // 01
  M: 0, // 00
  Q: 3, // 11
  H: 2, // 10
};

// Precompute GF(256) exp/log tables with primitive polynomial 0x11D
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

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) {
      rem[j] = rem[j + 1];
    }
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function totalDataCodewords(spec: EcBlockSpec): number {
  return spec.groups.reduce((sum, [cnt, cw]) => sum + cnt * cw, 0);
}

function chooseVersion(byteLen: number, ecc: QrEccLevel): { version: number; ecc: QrEccLevel } {
  const order: QrEccLevel[] =
    ecc === 'H' ? ['H', 'Q', 'M', 'L'] : ecc === 'Q' ? ['Q', 'M', 'L'] : ecc === 'M' ? ['M', 'L'] : ['L'];

  for (const level of order) {
    for (let v = 1; v <= 14; v++) {
      const spec = EC_TABLE[level][v]!;
      const countBits = v <= 9 ? 8 : 16;
      const requiredBits = 4 + countBits + byteLen * 8;
      if (requiredBits <= totalDataCodewords(spec) * 8) {
        return { version: v, ecc: level };
      }
    }
  }
  return { version: 14, ecc: 'L' };
}

function encodeDataCodewords(bytes: Uint8Array, version: number, spec: EcBlockSpec): Uint8Array {
  const capacity = totalDataCodewords(spec);
  const countBits = version <= 9 ? 8 : 16;
  const maxBytes = Math.floor((capacity * 8 - 4 - countBits) / 8);
  const safeBytes = bytes.length > maxBytes ? bytes.subarray(0, maxBytes) : bytes;

  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  // Mode indicator: Byte (0100)
  pushBits(0b0100, 4);
  pushBits(safeBytes.length, countBits);
  for (let i = 0; i < safeBytes.length; i++) {
    pushBits(safeBytes[i], 8);
  }

  // Terminator (up to 4 zero bits)
  const capBits = capacity * 8;
  const termLen = Math.min(4, capBits - bits.length);
  for (let i = 0; i < termLen; i++) bits.push(0);

  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const out = new Uint8Array(capacity);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    out[byteIdx++] = b;
  }

  // Pad bytes 0xEC, 0x11 alternating
  let padToggle = true;
  while (byteIdx < capacity) {
    out[byteIdx++] = padToggle ? 0xec : 0x11;
    padToggle = !padToggle;
  }
  return out;
}

function interleaveBlocks(dataCodewords: Uint8Array, spec: EcBlockSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  let maxDataLen = 0;

  for (const [count, cwLen] of spec.groups) {
    for (let i = 0; i < count; i++) {
      const block = dataCodewords.subarray(offset, offset + cwLen);
      offset += cwLen;
      dataBlocks.push(block);
      ecBlocks.push(rsComputeRemainder(block, spec.ecPerBlock));
      if (cwLen > maxDataLen) maxDataLen = cwLen;
    }
  }

  const totalLen = dataCodewords.length + ecBlocks.length * spec.ecPerBlock;
  const result = new Uint8Array(totalLen);
  let idx = 0;

  for (let i = 0; i < maxDataLen; i++) {
    for (let b = 0; b < dataBlocks.length; b++) {
      if (i < dataBlocks[b].length) {
        result[idx++] = dataBlocks[b][i];
      }
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < ecBlocks.length; b++) {
      result[idx++] = ecBlocks[b][i];
    }
  }
  return result;
}

function bchFormatInfo(ecc: QrEccLevel, mask: number): number {
  const data = (ECC_FORMAT_BITS[ecc] << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function bchVersionInfo(version: number): number {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) {
      rem ^= 0x1f25 << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function applyMaskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function evaluatePenalty(grid: Uint8Array[], size: number): number {
  let penalty = 0;

  // Rule 1: 5+ consecutive same-colored modules in row/col
  for (let r = 0; r < size; r++) {
    let runColor = grid[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      if (grid[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = grid[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runColor = grid[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      if (grid[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = grid[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 3: Finder-like 1:1:3:1:1 with 4 light modules on either side
  const isPattern = (arr: number[], i: number) =>
    (arr[i] === 1 &&
      arr[i + 1] === 0 &&
      arr[i + 2] === 1 &&
      arr[i + 3] === 1 &&
      arr[i + 4] === 1 &&
      arr[i + 5] === 0 &&
      arr[i + 6] === 1 &&
      arr[i + 7] === 0 &&
      arr[i + 8] === 0 &&
      arr[i + 9] === 0 &&
      arr[i + 10] === 0) ||
    (arr[i] === 0 &&
      arr[i + 1] === 0 &&
      arr[i + 2] === 0 &&
      arr[i + 3] === 0 &&
      arr[i + 4] === 1 &&
      arr[i + 5] === 0 &&
      arr[i + 6] === 1 &&
      arr[i + 7] === 1 &&
      arr[i + 8] === 1 &&
      arr[i + 9] === 0 &&
      arr[i + 10] === 1);

  for (let r = 0; r < size; r++) {
    const row = Array.from(grid[r]);
    for (let c = 0; c <= size - 11; c++) {
      if (isPattern(row, c)) penalty += 40;
    }
  }
  for (let c = 0; c < size; c++) {
    const col: number[] = [];
    for (let r = 0; r < size; r++) col.push(grid[r][c]);
    for (let r = 0; r <= size - 11; r++) {
      if (isPattern(col, r)) penalty += 40;
    }
  }

  // Rule 4: Dark/light ratio balance
  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) dark += grid[r][c];
  }
  const total = size * size;
  const k = Math.floor(Math.abs(dark * 20 - total * 10) / total);
  penalty += k * 10;

  return penalty;
}

export interface QrMatrixResult {
  version: number;
  ecc: QrEccLevel;
  mask: number;
  size: number;
  modules: boolean[][];
}

export function encodeQrMatrix(text: string, preferredEcc: QrEccLevel = 'M'): QrMatrixResult {
  const bytes = new TextEncoder().encode(text || ' ');
  const { version, ecc } = chooseVersion(bytes.length, preferredEcc);
  const spec = EC_TABLE[ecc][version]!;
  const size = version * 4 + 17;

  const dataCw = encodeDataCodewords(bytes, version, spec);
  const allCodewords = interleaveBlocks(dataCw, spec);

  const modules: Uint8Array[] = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc: Uint8Array[] = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    modules[r][c] = dark ? 1 : 0;
    isFunc[r][c] = 1;
  };

  // Finder patterns + 1-module white separator
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        const dark = dist !== 2 && dist !== 4;
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 0; i < size; i++) {
    if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
    if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const alignCoords = ALIGNMENT_POSITIONS[version];
  for (let i = 0; i < alignCoords.length; i++) {
    for (let j = 0; j < alignCoords.length; j++) {
      const cr = alignCoords[i];
      const cc = alignCoords[j];
      const overlapsFinder =
        (i === 0 && j === 0) ||
        (i === 0 && j === alignCoords.length - 1) ||
        (i === alignCoords.length - 1 && j === 0);
      if (overlapsFinder) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(cr + dr, cc + dc, dist !== 1);
        }
      }
    }
  }

  // Reserve format info & dark module
  for (let i = 0; i <= 8; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, false);
    if (i < 7) setFunc(size - 1 - i, 8, false);
  }
  setFunc(size - 8, 8, true);

  // Version info for Version >= 7
  if (version >= 7) {
    const vBits = bchVersionInfo(version);
    for (let i = 0; i < 18; i++) {
      const bit = Boolean((vBits >>> i) & 1);
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  // Place data + EC bits in standard upward/downward zigzag
  let bitIndex = 0;
  const totalBits = allCodewords.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (!isFunc[r][c]) {
          let dark = false;
          if (bitIndex < totalBits) {
            dark = Boolean((allCodewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1);
          }
          modules[r][c] = dark ? 1 : 0;
          bitIndex++;
        }
      }
    }
    upward = !upward;
  }

  // Write format info helper (ISO/IEC 18004 Figure 25: bit 14 MSB -> bit 0 LSB)
  const writeFormat = (grid: Uint8Array[], mask: number) => {
    const bits = bchFormatInfo(ecc, mask);
    // First copy around top-left finder
    for (let i = 0; i <= 5; i++) grid[i][8] = (bits >>> i) & 1;
    grid[7][8] = (bits >>> 6) & 1;
    grid[8][8] = (bits >>> 7) & 1;
    grid[8][7] = (bits >>> 8) & 1;
    for (let i = 9; i < 15; i++) grid[8][14 - i] = (bits >>> i) & 1;

    // Second copy: top-right horizontal (bits 0..7) & bottom-left vertical (bits 8..14)
    for (let i = 0; i < 8; i++) grid[8][size - 1 - i] = (bits >>> i) & 1;
    for (let i = 8; i < 15; i++) grid[size - 15 + i][8] = (bits >>> i) & 1;
    grid[size - 8][8] = 1;
  };

  // Evaluate all 8 masks and pick lowest penalty
  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestGrid: Uint8Array[] = modules;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = modules.map((row) => new Uint8Array(row));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r][c] && applyMaskCondition(mask, r, c)) {
          candidate[r][c] ^= 1;
        }
      }
    }
    writeFormat(candidate, mask);
    const p = evaluatePenalty(candidate, size);
    if (p < bestPenalty) {
      bestPenalty = p;
      bestMask = mask;
      bestGrid = candidate;
    }
  }

  return {
    version,
    ecc,
    mask: bestMask,
    size,
    modules: bestGrid.map((row) => Array.from(row, (v) => v === 1)),
  };
}

export interface QrMatrixSvgProps {
  /** 要编码的文本或 URL */
  value: string;
  /** 显示像素尺寸（宽=高） */
  size?: number;
  /** 纠错等级，默认 M（15% 容错） */
  eccLevel?: QrEccLevel;
  /** 静区宽度（模块数），ISO 标准建议 >= 4 */
  quietZone?: number;
  /** 前景码点颜色 */
  fgColor?: string;
  /** 背景色 */
  bgColor?: string;
  /** 无障碍标题 */
  title?: string;
  className?: string;
}

export const QrMatrixSvg: React.FC<QrMatrixSvgProps> = ({
  value,
  size = 180,
  eccLevel = 'M',
  quietZone = 4,
  fgColor = '#0F172A',
  bgColor = '#FFFFFF',
  title = '二维码',
  className = '',
}) => {
  const qr = useMemo(() => encodeQrMatrix(value, eccLevel), [value, eccLevel]);
  const margin = Math.max(4, Math.floor(quietZone));
  const viewBoxSize = qr.size + margin * 2;
  const safeFg = fgColor || '#0F172A';
  const safeBg = bgColor || '#FFFFFF';

  const pathData = useMemo(() => {
    const cmds: string[] = [];
    for (let r = 0; r < qr.size; r++) {
      const row = qr.modules[r];
      let c = 0;
      while (c < qr.size) {
        if (!row[c]) {
          c++;
          continue;
        }
        const start = c;
        while (c < qr.size && row[c]) c++;
        const len = c - start;
        cmds.push(`M${start + margin},${r + margin}h${len}v1h-${len}z`);
      }
    }
    return cmds.join('');
  }, [qr, margin]);

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={title}
      shapeRendering="crispEdges"
      data-qr-version={qr.version}
      data-qr-ecc={qr.ecc}
      data-qr-quiet-zone={margin}
      className={`block select-none ${className}`.trim()}
    >
      <title>{title}</title>
      <rect width={viewBoxSize} height={viewBoxSize} fill={safeBg} />
      <path d={pathData} fill={safeFg} />
    </svg>
  );
};
