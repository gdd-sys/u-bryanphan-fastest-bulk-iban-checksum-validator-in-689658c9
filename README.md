# Fastest Bulk IBAN Checksum Validator in Node

[![make.fun · u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![rank](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/gdd-sys/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![reward](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/gdd-sys/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)

Validates ~100,000 IBAN lines per run under Node.js 22 (standard library
only). For each line: spaces are removed and the rest upper-cased; if the
first two characters are not both `A-Z` the answer is `XX INVALID`;
otherwise the line is `CC VALID` iff it is 15–34 characters, matches
`/^[A-Z]{2}\d{2}[A-Z0-9]+$/`, and moving the first 4 characters to the end
(with `A=10 … Z=35`) gives a number that is 1 mod 97. No country/length
table is consulted, per the brief — `XX` itself can be VALID, and check
digits `00`/`01`/`99` pass when the checksum does.

The program is `main.ts` (plain JavaScript; Node 22 runs it directly). In
grading it reads the single `/input/<id>.in` file and writes
`/output/<id>.out`; locally it falls back to stdin → stdout:

```sh
node main.ts < sample.txt
```

## Algorithm

- **One pass over the raw input `Buffer`** — no UTF-8 decoding, no
  `split`, no regex, no per-line allocation. Case folding is a single
  `byte | 32` range check (bytes ≥ 128 can never fold into `a-z`, so
  non-ASCII letters are rejected exactly as the brief requires).
- **Mod-97 by transition tables, zero division in the hot loop:**
  digit `97×10`, letter `97×26`, digit-pair `97×100`. Adjacent digits are
  consumed **four at a time** (two pair lookups in one iteration — the
  common group-of-four layout), and a pair of letters goes through the
  pair table too, since a letter's value 10–35 is a two-digit number.
- **Prefix folded in at end-of-line:** the body (chars 5+) is accumulated
  streaming; the first 4 chars expand to 6 digits, so the total is
  `body·10⁶ + prefix (mod 97)` with `10⁶ mod 97 = 27`.
- **Early exit per line:** once the answer is decided (bad leading
  letters, a punctuation/non-ASCII byte, a letter in the check digits,
  or a 35th non-space character), the rest of the line is skipped with
  `Buffer.indexOf` (native memchr) — long junk lines cost almost nothing.
- **Answers are raw bytes** written into one preallocated `Buffer`
  (grown by doubling only if a test is mostly empty lines).

## Benchmarks

In-process core-loop timing on the public practice input (95,189 lines,
2.70 MB), interleaved rounds, best of 25 (`node bench.mjs`):

| variant | best |
|---|---:|
| **this entry (pair×2 + letter-pair)** | **20.6 ms** |
| pair×2 (digits only) | 20.9 ms |
| digit-pair | 21.7 ms |
| quad table (97×10000) | 23.8 ms |
| byte-class + unified table | 25.4 ms |
| chunked accumulation | 26.5 ms |
| single-char tables | 27.2 ms |
| direct `% 97` per char | 32.0 ms |
| naive string/regex implementation | 206.7 ms |

≈10× the naive implementation, ≈1.3× the straightforward table version.
End-to-end on the practice input the whole `node main.ts` run (startup
included) finishes in ~0.22 s on this machine, against a 1.9 s cap.
Synthetic 100k-line mixes (letter-heavy bodies, grouped lower-case,
all-junk/empty, 64-char overlong lines) all produce correct output;
the overlong and junk mixes are dominated by the memchr line skip.

## Verification

`node test.mjs <kit-dir>` — all passing:

- **Official examples byte-identical:** brief (3 lines), edges (32),
  practice (95,189 lines).
- **48,720 generated lines** checked against an independent
  string + BigInt mod-97 reference: valid IBANs at **every length
  15–34** across 20 country codes (incl. `XX`/`ZZ`), digit- and
  letter-heavy bodies, forced check digits `00/01/02/97/98/99` (valid
  and invalid twins), layouts (compact, groups of four, random/doubled/
  leading/trailing spaces, lower/mixed case), 20,000 corrupted variants
  (char flip, neighbour swap, check-digit change, 13–15-char truncation,
  35+-char extension, punctuation, non-ASCII letters, letter in check
  digits), and 20,000 junk lines (empty, spaces-only, digits-only,
  one letter, digit/punctuation/non-ASCII first or second).
  Result: 8,625 VALID and 21,311 XX answers, zero mismatches.
- **File edges:** empty input, missing trailing LF, spaces-only without
  LF, consecutive empty lines — plus a live `/input/<id>.in` →
  `/output/<id>.out` run in grading mode.

## Files

- `main.ts` — the entry (the only file grading runs).
- `test.mjs` — correctness suite vs an independent BigInt reference.
- `bench.mjs` — the variant benchmark above; every variant's output is
  checked identical before timing.

## License

MIT — see `LICENSE`.
