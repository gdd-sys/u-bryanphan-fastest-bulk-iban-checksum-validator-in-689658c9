// Fastest bulk IBAN checksum validator (Node 22, standard library only).
//
// Per line: strip spaces, upper-case; first two chars must be A-Z (else
// "XX INVALID"); valid iff 15..34 chars, /^[A-Z]{2}\d{2}[A-Z0-9]+$/, and
// the rearranged (first 4 moved to end, A=10..Z=35) number is 1 mod 97.
//
// Speed strategy:
//  * One pass over the raw input Buffer — no string decoding, no split,
//    no regex, no per-line allocation.
//  * The mod-97 state advances through precomputed transition tables
//    (digit: 97x10, letter: 97x26, digit-pair: 97x100), so the hot loop
//    has no division. Adjacent digits are consumed four at a time (two
//    pair lookups in one iteration — the common group-of-four layout),
//    and a pair of letters goes through the pair table too, since a
//    letter's value 10..35 is exactly a two-digit number.
//  * The first 4 chars are folded in at end-of-line: the body value is
//    shifted by the prefix's 6 expanded digits (10^6 mod 97 = 27).
//  * As soon as a line's answer is decided (bad leading letters, bad
//    character, 35th non-space char), the rest of the line is skipped
//    with Buffer.indexOf (native memchr).
//  * Answers are written as raw bytes into one preallocated Buffer.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

// Transition tables: next = T[mod * width + code].
const DIG = new Uint8Array(97 * 10);   // code = digit 0..9,  x10
const LET = new Uint8Array(97 * 26);   // code = letter 0..25 (value 10..35), x100
const PAIR = new Uint8Array(97 * 100); // code = two digits 00..99, x100
for (let m = 0; m < 97; m++) {
  for (let d = 0; d < 10; d++) DIG[m * 10 + d] = (m * 10 + d) % 97;
  for (let l = 0; l < 26; l++) LET[m * 26 + l] = (m * 100 + l + 10) % 97;
  for (let p = 0; p < 100; p++) PAIR[m * 100 + p] = (m * 100 + p) % 97;
}

// --- locate input -------------------------------------------------------
let buf;
let outPath = null;
try {
  const name = readdirSync('/input').find((f) => f.endsWith('.in'));
  buf = readFileSync('/input/' + name);
  outPath = '/output/' + name.slice(0, -3) + '.out';
} catch {
  buf = readFileSync(0); // local use: stdin -> stdout
}

const len = buf.length;
let cap = len + (len >> 1) + 1024;
let out = Buffer.allocUnsafe(cap);
let o = 0;

let i = 0;
while (i < len) {
  if (o + 11 > cap) { // longest answer line is "XX INVALID\n"
    const bigger = Buffer.allocUnsafe(cap * 2);
    out.copy(bigger, 0, 0, o);
    out = bigger;
    cap *= 2;
  }

  // First non-space byte.
  let b = buf[i];
  while (b === 32) { i++; if (i >= len) break; b = buf[i]; }
  if (i >= len) { // trailing spaces, no LF: one last line
    out[o++] = 88; out[o++] = 88; out[o++] = 32;
    out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
    out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
    break;
  }
  if (b === 10) { // empty / spaces-only line
    i++;
    out[o++] = 88; out[o++] = 88; out[o++] = 32;
    out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
    out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
    continue;
  }
  // Upper-case fold: a-z -> A-Z. Other bytes unchanged (never A-Z).
  let c0 = b | 32; // for A-Z/a-z this is lower case; check range below
  if (c0 < 97 || c0 > 122) {
    // First char is not a letter: XX INVALID, skip the line.
    const nl = buf.indexOf(10, i);
    i = nl === -1 ? len : nl + 1;
    out[o++] = 88; out[o++] = 88; out[o++] = 32;
    out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
    out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
    continue;
  }
  c0 -= 32; // now A-Z
  i++;

  // Second non-space byte.
  let c1 = -1;
  while (i < len) {
    b = buf[i];
    if (b === 32) { i++; continue; }
    if (b === 10) break;
    const l = b | 32;
    if (l >= 97 && l <= 122) c1 = l - 32;
    i++;
    break;
  }
  if (c1 === -1) {
    // Fewer than 2 leading letters (or second char not a letter).
    if (i < len && buf[i] !== 10) {
      const nl = buf.indexOf(10, i);
      i = nl === -1 ? len : nl + 1;
    } else if (i < len) i++; // consume LF
    out[o++] = 88; out[o++] = 88; out[o++] = 32;
    out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
    out[o++] = 76; out[o++] = 73; out[o++] = 68; out[o++] = 10;
    continue;
  }

  // Rest of the line: positions 2,3 must be digits; 4+ alphanumeric.
  // n = non-space count so far (2). mod = body (pos >= 4) value mod 97.
  let n = 2;
  let d2 = -1, d3 = -1;
  let mod = 0;
  let bad = false;
  while (i < len) {
    b = buf[i++];
    if (b === 10) break;
    if (b === 32) continue;
    n++;
    if (n > 34) { bad = true; break; }
    if (b >= 48 && b <= 57) { // digit
      const d = b - 48;
      if (n === 3) d2 = d;
      else if (n === 4) d3 = d;
      else {
        // Consume up to 3 more adjacent digits in this iteration.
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
        const l2 = (i < len ? buf[i] : 10) | 32;
        if (l2 >= 97 && l2 <= 122 && n < 34) {
          i++; n++;
          mod = PAIR[mod * 100 + l - 87];  // letter value 10..35
          mod = PAIR[mod * 100 + l2 - 87];
        } else mod = LET[mod * 26 + (l - 97)];
      } else { bad = true; break; }
    }
  }
  if (bad) { // answer decided; skip to after the LF
    if (i <= len && buf[i - 1] !== 10) {
      const nl = buf.indexOf(10, i);
      i = nl === -1 ? len : nl + 1;
    }
  }

  let valid = false;
  if (!bad && n >= 15 && d2 >= 0 && d3 >= 0) {
    // total = body * 10^6 + prefix, prefix = v0 v1 d2 d3 expanded.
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

const result = out.subarray(0, o);
if (outPath) writeFileSync(outPath, result);
else process.stdout.write(result);
