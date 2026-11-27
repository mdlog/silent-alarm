# M-2 indistinguishability harness

Silent Alarm's claim is that a DURESS withdrawal looks exactly like a NORMAL one to
everyone except the guardian. This workspace tests that claim statistically. It runs
real NORMAL-PIN and DURESS-PIN withdrawals through the compiled `withdraw` circuit,
records everything an outsider could measure, and tries to tell the two apart.

```bash
npm run harness          # full run, N = 1,000 (from the repo root), writes harness/results.json
npm test                 # includes the small-N smoke test (harness/src/harness.test.ts)

# knobs
HARNESS_N=1000 PROVEN=12 PROOF_SERVER=http://127.0.0.1:6301 npm run harness
```

The full run takes about 7 minutes on a desktop (Ryzen 9 5950X), including about 1.5
minutes for proving. Withdrawals are generated in chunks of 200 vaults, each in a fresh
child process (`src/gen.ts`). A single process slows to a crawl after about 700 vaults
because the heap grows to about 3 GB and GC thrashes.

It needs the compiled keys (`npm run compile`). The proven-size check also needs a
proof server (proof-server 9.x). Without one it is skipped and noted in `results.json`.

## Method

**One trial = one fresh vault.** Each vault has a fresh guardian key, fresh PINs and
freshly shuffled slots. In each vault the owner makes:

1. one NORMAL withdrawal: the vault's *history*;
2. a *test pair*: one NORMAL and one DURESS withdrawal, in random order (CSPRNG).

The DURESS PIN is one of the three duress PINs, chosen at random. N = 1,000 vaults
gives 1,000 test pairs, and the vaults are split in half: 500 to train a classifier,
500 to test it. **The split is by vault**, so no vault is in both halves and a
classifier cannot memorise a vault. Every distinguisher reports its held-out test
accuracy on n = 1,000 withdrawals with a 95% Wilson interval.

**Pass band (PRD §4 M-2):** accuracy within 50% ± 4.2 pp at n ≥ 1,000. That is 2.66
standard errors of a fair coin at n = 1,000. For smaller samples (the proven-tx
check) the test passes when the 95% CI contains 50%.

### Two observers

| observer | sees | why it matters |
|---|---|---|
| `single-tx` | one withdrawal, nothing else about the vault | a stranger looking at one transaction |
| `history` | the withdrawal plus the vault's earlier NORMAL withdrawals | **the realistic chain observer**: the vault's contract address is public, so every past transaction of it is too. A coercer can read them. |

The history observer's feature is the distance from the new value to the nearest
value in the vault's history, with a threshold learned on the train vaults.

### Distinguishers

| name | observable | where an attacker sees it |
|---|---|---|
| `slot-order` | position of the NORMAL slot among the 4 on-chain commitments and the 4 device bundles; χ² against uniform (df = 3, plus the 4×4 joint, df = 15), pass if every p > 0.01 | ledger, device storage |
| `flag-parity` | low 4 bits of x and y of `flag.c1`/`flag.c2` (16 bits); best single bit, its negation, or naive Bayes over all 16, chosen on train | ledger |
| `tx-size` | byte length of the unproven `withdraw` call tx | owner → prover |
| `transcript-shape` | op count of the call's public transcript | **on-chain tx** |
| `ledger-shape` | growth of the serialized public contract state | ledger |
| `timing` | owner-device wall time, PIN → bundle → `withdraw` | owner device |
| `timing-txbuild` | owner-device wall time to build the unproven tx | owner device |
| `tx-size-proven` | byte length of the **proven** tx (what lands on chain), 12 vaults × 3 | **on-chain tx** |
| `control-guardian-key` | the flag decrypted with the guardian key | positive control: must be ~100% |

Every scalar observable runs under both observers (the `@history` suffix). The
positive control shows that the harness can see a real signal when one exists.

`results.json` holds every distinguisher, the slot-order χ² details, the per-slot-position
breakdown of each observable (diagnostic only, never used to classify), the proven
sizes, the runtime and notes.

## Results

Full run, 26 Nov 2026, N = 1,000 vaults (3,000 withdrawals), 6 min 57 s, against the
current `contracts/src/vault.compact` (after the fix below). Raw data is in
`results.json`; the run before the fix is kept in `results-before-fix.json`.

| distinguisher | observer | who can see it | n | before fix | after fix (95% CI) | verdict |
|---|---|---|---:|---:|---:|---|
| slot-order (χ² commits / bundles / joint) | setup | chain + device | 1000 | p = 0.094 / 0.433 / 0.137 | p = 0.290 / 0.579 / 0.763 | PASS |
| flag-parity | single-tx | chain | 1000 | 48.9% | 51.0% (47.9–54.1) | PASS |
| tx-size (unproven) | single-tx | prover only | 1000 | 49.4% | 50.5% (47.4–53.6) | PASS |
| transcript-shape | single-tx | chain | 1000 | 51.2% | 50.0% (46.9–53.1) | PASS |
| ledger-shape | single-tx | chain | 1000 | 50.0% | 52.8% (49.7–55.9) | PASS |
| timing | single-tx | owner device | 1000 | 50.7% | 50.5% (47.4–53.6) | PASS |
| timing-txbuild | single-tx | owner device | 1000 | 49.4% | 51.9% (48.8–55.0) | PASS |
| **tx-size@history** (unproven) | history | **prover only** | 1000 | **100.0%** | **62.9% (59.9–65.8)** | **FAIL** (see Residual) |
| transcript-shape@history | history | chain | 1000 | **100.0%** | 50.0% (46.9–53.1) | PASS |
| ledger-shape@history | history | chain | 1000 | 50.6% | 51.5% (48.4–54.6) | PASS |
| timing@history | history | owner device | 1000 | 53.0% | 48.4% (45.3–51.5) | PASS |
| timing-txbuild@history | history | owner device | 1000 | **54.3%** | 50.3% (47.2–53.4) | PASS |
| tx-size-proven | single-tx | chain | 12 | 50.0% | 50.0% (25.4–74.6) | PASS |
| tx-size-proven@history | history | chain | 12 | **100.0%** | 50.0% (25.4–74.6) | PASS |
| control-guardian-key | control | guardian (by design) | 1000 | 100.0% | 100.0% (99.6–100) | control OK |

**Everything that reaches the chain is now within the band.** One distinguisher still
fails: the unproven tx size against the vault's history. It is visible only to the
prover; see Residual.

## Finding: the slot position leaked through the public transcript (fixed)

**Bug.** The PIN check in `withdraw` was

```compact
assert(c == slotCommit[0] || c == slotCommit[1] || c == slotCommit[2] || c == slotCommit[3], "wrong PIN");
```

**Root cause.** `||` short-circuits, and each operand was a **separate ledger read**.
In the compiled circuit each read is a `queryLedgerState` (a `dup / idx / popeq`
triple in the public transcript), and the transcript ships in the on-chain
transaction. So the transcript had `60 + 3 × position` ops, where `position` is the
index of the commitment the PIN opened, and the proven size followed it:

| slot position | transcript ops | unproven tx (bytes) | proven tx (bytes) | tx build (ms, mean) |
|---:|---:|---:|---:|---:|
| 0 | 60 | 3118–3130 | 7243–7245 | 55.3 |
| 1 | 63 | 3397–3413 | 7233–7235 | 56.7 |
| 2 | 66 | 3712–3733 | 7278–7280 | 58.7 |
| 3 | 69 | 3984–4014 | 7267 | 60.2 |

To someone who sees one transaction this is noise. Slots are shuffled per vault, so
every position is equally likely for both classes, and every `single-tx` row passed.
**But the owner always types the same NORMAL PIN, so every normal withdrawal from a
vault opened the same position, and a DURESS PIN opened a different one.** Anyone
reading the vault's earlier transactions (its address is public) learned the normal
position from one normal withdrawal. From then on they could flag a DURESS withdrawal
with 100% accuracy from the on-chain bytes alone. The extra reads also cost about
1.6 ms of tx-build time per position on the owner's device (`timing-txbuild@history`
54.3%). That was structural, not noise: it fell to 50.3% once the reads were gone.

**Fix.** Read the vector once and compare locally. The compare is in-circuit
arithmetic and adds nothing to the transcript.

```compact
const slots = slotCommit;
assert(c == slots[0] || c == slots[1] || c == slots[2] || c == slots[3], "wrong PIN");
```

**After.** Every withdrawal has 60 transcript ops whichever slot opens. Proven size is
7233–7235 bytes at every position. Tx-build time is 53.3–53.8 ms at every position.
The 92 contract tests still pass. The smoke test now asserts a constant transcript op
count, so a regression fails `npm test`.

## Residual: unproven tx size against history (62.9%, prover-facing only)

After the fix, the unproven tx size no longer depends on slot position (mean
3126.4–3126.6 bytes at every position). It still depends on **which bundle** the PIN
opened. Over 150 vaults, a NORMAL test withdrawal had exactly the same unproven size
as the vault's earlier NORMAL withdrawal 72% of the time, against 47% for a DURESS
one. The order of the test pair made no difference.

The unproven tx carries the circuit's proof preimage, which holds the witness values:
the template ciphertext, salt, PIN and owner secret. Field elements have
variable-length encodings, so each bundle's template coordinates give it its own byte
length. The NORMAL PIN reuses one bundle, so its size repeats.

This does not reach the chain. The prover replaces the preimage with a fixed-size
proof. Proven sizes in a direct check (2 vaults, 8 proofs per PIN) were 7233/7235 for
both the NORMAL and a DURESS PIN, with no per-PIN pattern. The only party that sees
the unproven tx is the prover, and the prover also sees the PIN and owner secret in
plaintext. So the requirement is a **trusted prover**: a local proof server, or the
user's own wallet proving locally. That makes the size channel moot. Silent Alarm has
to state this in its threat model; any Midnight dApp has the same property. The row
stays FAIL in `results.json` because the harness reports what it measures.

The proven-size rows use only 12 vaults (36 proofs, about 80 s), so their CI is wide.
Raise `PROVEN` for a tighter bound on the on-chain size.

## App-level checks (Playwright): network and storage

The browser side is measured by `app/e2e/device-trace.mjs`, not by this workspace.
- **Setup.** 20 NORMAL-PIN and 20 DURESS-PIN withdrawals in real Chrome, each on a fresh page.
- **Recorded,** from the last PIN digit to "Sent":
  - every network request;
  - every localStorage, sessionStorage, IndexedDB (`open`/`put`/`add`/`delete`/`clear`) and Cache Storage write;
  - the screen text.
- **Positive control.** Every round includes one control write per store and one fetch, so a silent spy cannot pass.

**Result (Simulator mode):** zero requests and zero writes for both classes, identical "Sent" text, and a mean of 152.8 ms vs 152.5 ms. With empty traces there is nothing for a classifier to learn, so the hooks in `src/app-hooks.ts` (`harDistinguisher`, `idbWriteOrderDistinguisher`) have no input yet.

They become relevant in on-chain mode, where every withdrawal writes the owner's private state to the encrypted IndexedDB store (set the selection, then drop it). That run needs a funded wallet and is still to do: record sessions with the same script against an on-chain build, then pass them to the hooks.
