// Correctness tests: compares main.ts against an independent reference
// (string + BigInt mod-97) on generated valid IBANs for every length
// 15..34 and many country codes, corrupted variants, forced check
// digits (00/01/02/97/98/99), layouts (spaces/case), junk lines, and
// file-edge cases (empty, no trailing LF, spaces only).
// Usage: node test.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

let seed = 123456789;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const ri = (n) => Math.floor(rnd() * n);
const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// Independent reference, straight from the brief.
function reference(line) {
  const s = line.replace(/ /g, '').toUpperCase();
  if (!/^[A-Z]{2}/.test(s)) return 'XX INVALID';
  const cc = s.slice(0, 2);
  if (s.length < 15 || s.length > 34 || !/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(s))
    return cc + ' INVALID';
  const r = s.slice(4) + s.slice(0, 4);
  let num = '';
  for (const ch of r)
    num += ch >= '0' && ch <= '9' ? ch : String(ch.charCodeAt(0) - 55);
  return cc + (BigInt(num) % 97n === 1n ? ' VALID' : ' INVALID');
}

// Build a valid IBAN: choose CC + body, solve check digits with BigInt.
function makeValid(cc, totalLen, letterHeavy) {
  const bodyLen = totalLen - 4;
  let body = '';
  for (let k = 0; k < bodyLen; k++)
    body += letterHeavy && rnd() < 0.8
      ? LETTERS[ri(26)] : ALNUM[ri(36)];
  // check = 98 - ((body + CC + '00') mod 97), in 02..98 normally; the
  // brief also accepts 00/01/99 when the total is 1 mod 97 (searched below).
  let num = '';
  for (const ch of body + cc + '00')
    num += ch >= '0' && ch <= '9' ? ch : String(ch.charCodeAt(0) - 55);
  const check = 98 - Number(BigInt(num) % 97n);
  return cc + String(check).padStart(2, '0') + body;
}

// Force a specific check-digit pair by tweaking the body's last chars.
function makeValidWithCheck(cc, totalLen, want) {
  for (let t = 0; t < 100000; t++) {
    const v = makeValid(cc, totalLen, false);
    // Recompute what check digits this body needs; keep bodies whose
    // required value, shifted by 97, equals `want` (00/01/99 cases), or
    // whose required value is exactly `want`.
    const body = v.slice(4);
    let num = '';
    for (const ch of body + cc + '00')
      num += ch >= '0' && ch <= '9' ? ch : String(ch.charCodeAt(0) - 55);
    const need = 98 - Number(BigInt(num) % 97n); // 2..98
    if (need === want || need - 97 === want || need + 97 === want)
      return cc + String(want).padStart(2, '0') + body;
  }
  throw new Error('could not force check digits ' + want);
}

function layout(s) {
  const kind = ri(5);
  if (kind === 0) return s;
  if (kind === 1) return s.replace(/(.{4})/g, '$1 ').trim();
  if (kind === 2) return s.toLowerCase();
  if (kind === 3) // random spaces + mixed case
    return [...s].map((c) =>
      (rnd() < 0.25 ? ' ' : '') + (rnd() < 0.5 ? c.toLowerCase() : c)).join('');
  return '  ' + s + '   ';
}

const countries = ['GB', 'DE', 'FR', 'NO', 'PL', 'AZ', 'AL', 'BX', 'VA',
  'RS', 'IL', 'XX', 'ZZ', 'AA', 'CH', 'ES', 'IT', 'NL', 'BE', 'AT'];
const lines = [];
let validCount = 0;

// Valid IBANs: every length 15..34, many countries, digit/letter bodies.
for (let len = 15; len <= 34; len++)
  for (let k = 0; k < 400; k++) {
    const v = makeValid(countries[ri(countries.length)], len, k % 3 === 0);
    lines.push(layout(v)); validCount++;
  }
// Forced check digits incl. 00/01/99, and invalid twins with same digits.
for (const want of [0, 1, 2, 97, 98, 99])
  for (let k = 0; k < 60; k++) {
    const v = makeValidWithCheck(countries[ri(countries.length)], 15 + ri(20), want);
    lines.push(layout(v)); validCount++;
    const bad = v.slice(0, -1) + (v.endsWith('0') ? '1' : '0');
    lines.push(layout(bad));
  }
// Corrupted: flip a char, swap neighbours, change check digits, truncate,
// extend to 35, insert punctuation / non-ASCII, letter in check digits.
for (let k = 0; k < 20000; k++) {
  const v = makeValid(countries[ri(countries.length)], 15 + ri(20), k % 4 === 0);
  const a = [...v];
  const pos = ri(a.length);
  switch (ri(8)) {
    case 0: a[pos] = ALNUM[ri(36)]; break;
    case 1: if (pos + 1 < a.length) [a[pos], a[pos + 1]] = [a[pos + 1], a[pos]]; break;
    case 2: a[2] = String(ri(10)); a[3] = String(ri(10)); break;
    case 3: a.length = 13 + ri(3); break;              // 13..15 chars
    case 4: while (a.length < 35 + ri(20)) a.push(ALNUM[ri(36)]); break;
    case 5: a[pos] = '-@#[]`{}'[ri(8)]; break;
    case 6: a[pos] = 'ÉéßΩωЖж'[ri(7)]; break;
    case 7: a[2 + ri(2)] = LETTERS[ri(26)]; break;
  }
  lines.push(layout(a.join('')));
}
// Junk: fewer than 2 leading letters, empty, spaces, digits, punctuation.
for (let k = 0; k < 20000; k++) {
  switch (ri(8)) {
    case 0: lines.push(''); break;
    case 1: lines.push(' '.repeat(ri(10))); break;
    case 2: lines.push(String(ri(10 ** 6))); break;
    case 3: lines.push(LETTERS[ri(26)]); break;
    case 4: lines.push(LETTERS[ri(26)] + ri(10) + 'ABC123'); break;
    case 5: lines.push('-@#`['[ri(5)] + 'GB82WEST12345698765432'); break;
    case 6: lines.push('ÉéΩЖ'[ri(4)] + 'B82WEST12345698765432'); break;
    case 7: lines.push([...Array(ri(40))].map(() =>
      ' ABCXYZ019-@é'[ri(13)]).join('')); break;
  }
}
// Shuffle deterministically.
for (let k = lines.length - 1; k > 0; k--) {
  const j = ri(k + 1); [lines[k], lines[j]] = [lines[j], lines[k]];
}

function runMain(input) {
  return execFileSync('node', ['main.ts'], { input, maxBuffer: 1 << 28 })
    .toString('utf8');
}

const expected = lines.map(reference).join('\n') + '\n';
const got = runMain(lines.join('\n') + '\n');
if (got !== expected) {
  const g = got.split('\n'), e = expected.split('\n');
  for (let k = 0; k < e.length; k++)
    if (g[k] !== e[k]) {
      console.error(`MISMATCH line ${k}: input=${JSON.stringify(lines[k])} got=${g[k]} want=${e[k]}`);
      process.exit(1);
    }
  console.error('length mismatch'); process.exit(1);
}
const validAnswers = expected.split('\n').filter((l) => l.endsWith(' VALID')).length;
const xxAnswers = expected.split('\n').filter((l) => l.startsWith('XX ')).length;
if (validAnswers < 8000) { console.error('too few VALID: ' + validAnswers); process.exit(1); }
console.log(`generated: ${lines.length} lines (${validCount} constructed valid, ` +
  `${validAnswers} VALID answers, ${xxAnswers} XX answers) — all match reference`);

// File-edge cases.
const edges = [
  ['', ''],
  ['GB82WEST12345698765432', 'GB VALID\n'],          // no trailing LF
  ['   ', 'XX INVALID\n'],                            // spaces, no LF
  ['\n', 'XX INVALID\n'],
  ['\n\n\n', 'XX INVALID\nXX INVALID\nXX INVALID\n'],
  ['AB\n', 'AB INVALID\n'],
  ['a', 'XX INVALID\n'],
  ['GB82WEST12345698765432\n   ', 'GB VALID\nXX INVALID\n'],
];
for (const [input, want] of edges) {
  const out = runMain(input);
  if (out !== want) {
    console.error(`EDGE MISMATCH input=${JSON.stringify(input)} got=${JSON.stringify(out)} want=${JSON.stringify(want)}`);
    process.exit(1);
  }
}
console.log(`edges: ${edges.length} file-edge cases pass`);

// Official examples, byte-identical (kit path overridable via argv[2]).
const kit = process.argv[2];
if (kit) {
  for (const name of ['ex1-brief', 'ex2-edges', 'p1-practice']) {
    const input = readFileSync(`${kit}/examples/input/${name}.in`);
    const want = readFileSync(`${kit}/examples/reference/${name}.out`);
    const out = execFileSync('node', ['main.ts'], { input, maxBuffer: 1 << 28 });
    if (!out.equals(want)) { console.error(name + ' differs'); process.exit(1); }
    console.log(`${name}: byte-identical (${want.toString().split('\n').length - 1} lines)`);
  }
}
console.log('ALL TESTS PASS');
