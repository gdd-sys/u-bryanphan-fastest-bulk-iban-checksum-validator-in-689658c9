// Benchmarks core-loop variants on the practice input (or a file arg).
// Usage: node bench.mjs [input-file] [rounds]
import { readFileSync } from 'node:fs';

const path = process.argv[2] ||
  process.env.HOME + '/workspace/makefun/fresh-kits/kits-20261218/' +
  'u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9-kit/' +
  'u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9-kit/examples/input/p1-practice.in';
const buf = readFileSync(path);
const rounds = Number(process.argv[3] || 30);

// Shared skeleton: variants differ only in how the body mod-97 advances.
// body(buf, i, state) is inlined per variant below via a mode switch in
// separate full implementations to keep the JIT honest.

const DIG = new Uint8Array(97 * 10);
const LET = new Uint8Array(97 * 26);
const PAIR = new Uint8Array(97 * 100);
const T36 = new Uint8Array(97 * 36);
for (let m = 0; m < 97; m++) {
  for (let d = 0; d < 10; d++) DIG[m * 10 + d] = (m * 10 + d) % 97;
  for (let l = 0; l < 26; l++) LET[m * 26 + l] = (m * 100 + l + 10) % 97;
  for (let p = 0; p < 100; p++) PAIR[m * 100 + p] = (m * 100 + p) % 97;
  for (let c = 0; c < 36; c++)
    T36[m * 36 + c] = c < 10 ? (m * 10 + c) % 97 : (m * 100 + c) % 97;
}
// Byte class: -2 space, -3 LF, -1 invalid, 0..9 digit, 10..35 letter value.
const CLS = new Int8Array(256).fill(-1);
CLS[32] = -2; CLS[10] = -3;
for (let d = 0; d < 10; d++) CLS[48 + d] = d;
for (let l = 0; l < 26; l++) { CLS[65 + l] = 10 + l; CLS[97 + l] = 10 + l; }
const POW10 = [1, 10, 100, 1000, 10000, 100000, 1000000, 10000000, 100000000];
const QUAD = new Uint8Array(97 * 10000);
for (let m = 0; m < 97; m++)
  for (let q = 0; q < 10000; q++) QUAD[m * 10000 + q] = (m * 10000 + q) % 97;
const LPAIR = new Uint8Array(97 * 676);
for (let m = 0; m < 97; m++)
  for (let a = 0; a < 26; a++)
    for (let c = 0; c < 26; c++)
      LPAIR[m * 676 + a * 26 + c] = (m * 10000 + (a + 10) * 100 + c + 10) % 97;

// Generic runner; `mode`: 0 table, 1 chunk, 2 pair, 3 class+table36,
// 4 class+chunk, 5 direct %97.
function run(mode) {
  const len = buf.length;
  let cap = len + (len >> 1) + 1024;
  let out = Buffer.allocUnsafe(cap);
  let o = 0, i = 0;
  while (i < len) {
    if (o + 11 > cap) {
      const bigger = Buffer.allocUnsafe(cap * 2);
      out.copy(bigger, 0, 0, o); out = bigger; cap *= 2;
    }
    let b = buf[i];
    while (b === 32) { i++; if (i >= len) break; b = buf[i]; }
    if (i >= len || b === 10) {
      if (i < len) i++;
      out[o++] = 88; out[o++] = 88; out[o++] = 32;
      out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
      out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
      if (i >= len) break;
      continue;
    }
    let c0 = b | 32;
    if (c0 < 97 || c0 > 122) {
      const nl = buf.indexOf(10, i); i = nl === -1 ? len : nl + 1;
      out[o++] = 88; out[o++] = 88; out[o++] = 32;
      out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
      out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
      continue;
    }
    c0 -= 32; i++;
    let c1 = -1;
    while (i < len) {
      b = buf[i];
      if (b === 32) { i++; continue; }
      if (b === 10) break;
      const l = b | 32;
      if (l >= 97 && l <= 122) c1 = l - 32;
      i++; break;
    }
    if (c1 === -1) {
      if (i < len && buf[i] !== 10) {
        const nl = buf.indexOf(10, i); i = nl === -1 ? len : nl + 1;
      } else if (i < len) i++;
      out[o++] = 88; out[o++] = 88; out[o++] = 32;
      out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
      out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
      continue;
    }
    let n = 2, d2 = -1, d3 = -1, mod = 0, bad = false;
    let acc = 0, accLen = 0;
    while (i < len) {
      b = buf[i++];
      if (b === 10) break;
      if (b === 32) continue;
      n++;
      if (n > 34) { bad = true; break; }
      if (mode === 3 || mode === 4) {
        const code = CLS[b];
        if (code < 0) { bad = true; break; }
        if (n <= 4) {
          if (code > 9) { bad = true; break; }
          if (n === 3) d2 = code; else d3 = code;
        } else if (mode === 3) {
          mod = T36[mod * 36 + code];
        } else if (code < 10) {
          acc = acc * 10 + code; accLen++;
          if (accLen >= 7) { mod = (mod * POW10[accLen] + acc) % 97; acc = 0; accLen = 0; }
        } else {
          acc = acc * 100 + code; accLen += 2;
          if (accLen >= 7) { mod = (mod * POW10[accLen] + acc) % 97; acc = 0; accLen = 0; }
        }
        continue;
      }
      if (b >= 48 && b <= 57) {
        const d = b - 48;
        if (n === 3) d2 = d;
        else if (n === 4) d3 = d;
        else if (mode === 0) mod = DIG[mod * 10 + d];
        else if (mode === 5) mod = (mod * 10 + d) % 97;
        else if (mode === 1) {
          acc = acc * 10 + d; accLen++;
          if (accLen >= 7) { mod = (mod * POW10[accLen] + acc) % 97; acc = 0; accLen = 0; }
        } else if (mode === 2) { // pair: consume a second adjacent digit
          const b2 = i < len ? buf[i] : 10;
          if (b2 >= 48 && b2 <= 57 && n < 34) {
            i++; n++;
            mod = PAIR[mod * 100 + d * 10 + (b2 - 48)];
          } else mod = DIG[mod * 10 + d];
        } else if (mode === 6) { // quad table: up to 4 adjacent digits
          const b2 = buf[i], b3 = buf[i + 1], b4 = buf[i + 2];
          if (b2 >= 48 && b2 <= 57 && b3 >= 48 && b3 <= 57 &&
              b4 >= 48 && b4 <= 57 && n <= 31) {
            i += 3; n += 3;
            mod = QUAD[mod * 10000 + d * 1000 + (b2 - 48) * 100 + (b3 - 48) * 10 + (b4 - 48)];
          } else if (b2 >= 48 && b2 <= 57 && n < 34) {
            i++; n++;
            mod = PAIR[mod * 100 + d * 10 + (b2 - 48)];
          } else mod = DIG[mod * 10 + d];
        } else { // mode 7/8: 4 digits via two pair lookups in one iteration
          const b2 = buf[i], b3 = buf[i + 1], b4 = buf[i + 2];
          if (b2 >= 48 && b2 <= 57 && b3 >= 48 && b3 <= 57 &&
              b4 >= 48 && b4 <= 57 && n <= 31) {
            i += 3; n += 3;
            mod = PAIR[mod * 100 + d * 10 + (b2 - 48)];
            mod = PAIR[mod * 100 + (b3 - 48) * 10 + (b4 - 48)];
          } else if (b2 >= 48 && b2 <= 57 && n < 34) {
            i++; n++;
            mod = PAIR[mod * 100 + d * 10 + (b2 - 48)];
          } else mod = DIG[mod * 10 + d];
        }
      } else {
        const l = b | 32;
        if (l >= 97 && l <= 122 && n > 4) {
          if (mode === 8 || mode === 9) {
            const l2 = (i < len ? buf[i] : 10) | 32;
            if (l2 >= 97 && l2 <= 122 && n < 34) {
              i++; n++;
              if (mode === 8) mod = LPAIR[mod * 676 + (l - 97) * 26 + (l2 - 97)];
              else { // letter pair via the digit-pair table (values 10..35)
                mod = PAIR[mod * 100 + l - 87];
                mod = PAIR[mod * 100 + l2 - 87];
              }
            } else mod = LET[mod * 26 + (l - 97)];
          }
          else if (mode === 0 || mode === 2 || mode === 6 || mode === 7) mod = LET[mod * 26 + (l - 97)];
          else if (mode === 5) mod = (mod * 100 + l - 87) % 97;
          else {
            acc = acc * 100 + l - 87; accLen += 2;
            if (accLen >= 7) { mod = (mod * POW10[accLen] + acc) % 97; acc = 0; accLen = 0; }
          }
        } else { bad = true; break; }
      }
    }
    if (bad && i <= len && buf[i - 1] !== 10) {
      const nl = buf.indexOf(10, i); i = nl === -1 ? len : nl + 1;
    }
    if (accLen > 0) mod = (mod * POW10[accLen] + acc) % 97;
    let valid = false;
    if (!bad && n >= 15 && d2 >= 0 && d3 >= 0) {
      const prefix = (c0 - 55) * 10000 + (c1 - 55) * 100 + d2 * 10 + d3;
      valid = (mod * 27 + prefix) % 97 === 1;
    }
    out[o++] = c0; out[o++] = c1; out[o++] = 32;
    if (valid) {
      out[o++] = 86; out[o++] = 65; out[o++] = 76; out[o++] = 73;
      out[o++] = 68; out[o++] = 10;
    } else {
      out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
      out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
    }
  }
  return out.subarray(0, o);
}

// Naive string reference (the obvious implementation) for comparison.
function naive() {
  const text = buf.toString('utf8');
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const res = [];
  for (const line of lines) {
    const s = line.replace(/ /g, '').toUpperCase();
    if (!/^[A-Z]{2}/.test(s)) { res.push('XX INVALID'); continue; }
    const cc = s.slice(0, 2);
    let ok = s.length >= 15 && s.length <= 34 && /^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(s);
    if (ok) {
      const r = s.slice(4) + s.slice(0, 4);
      let mod = 0;
      for (const ch of r) {
        if (ch >= '0' && ch <= '9') mod = (mod * 10 + (ch.charCodeAt(0) - 48)) % 97;
        else mod = (mod * 100 + (ch.charCodeAt(0) - 55)) % 97;
      }
      ok = mod === 1;
    }
    res.push(cc + (ok ? ' VALID' : ' INVALID'));
  }
  return Buffer.from(res.join('\n') + '\n');
}

const names = ['table', 'chunk', 'pair', 'class+T36', 'class+chunk', 'direct%97', 'quad', 'pairx2', 'pairx2+lpair','pairx2+lpairPAIR'];
const ref = run(0);
for (let mode = 0; mode < 10; mode++) {
  const got = run(mode);
  if (!got.equals(ref)) throw new Error(names[mode] + ' output differs');
}
if (!naive().equals(ref)) throw new Error('naive output differs');
console.log(`input ${buf.length} bytes, output ${ref.length} bytes, all variants agree`);

function bench(label, fn) {
  fn(); fn();
  let best = Infinity, total = 0;
  for (let r = 0; r < rounds; r++) {
    const t = process.hrtime.bigint();
    fn();
    const ms = Number(process.hrtime.bigint() - t) / 1e6;
    if (ms < best) best = ms;
    total += ms;
  }
  console.log(`${label.padEnd(12)} best ${best.toFixed(2)} ms  mean ${(total / rounds).toFixed(2)} ms`);
  return best;
}
// Interleaved timing so machine noise hits every variant alike.
const best = new Array(10).fill(Infinity);
for (let mode = 0; mode < 10; mode++) { run(mode); run(mode); }
for (let r = 0; r < rounds; r++)
  for (let mode = 0; mode < 10; mode++) {
    const t = process.hrtime.bigint();
    run(mode);
    const ms = Number(process.hrtime.bigint() - t) / 1e6;
    if (ms < best[mode]) best[mode] = ms;
  }
for (let mode = 0; mode < 10; mode++)
  console.log(`${names[mode].padEnd(16)} best ${best[mode].toFixed(2)} ms`);
bench('naive', naive);
