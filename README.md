# Last Carton

**Which label would you ask the warehouse to read before closing this order?**

The order is for 48 units. Four cartons shipped. Today's catalog says 12 per carton. The ERP shows a perfect match. A packing change and two warehouse reversals leave two possible totals, **44 and 48**.

[Download the demo](https://github.com/Strew35/last-carton/archive/refs/heads/main.zip) and open `index.html` after extracting it. No install is needed. Try both C labels first, then change A. [Inspect the decision trace](proof/decisions.json) or [replay the Knolo evidence](proof/verification.json).

![The shipment review shows two possible totals and highlights the only useful label](preview.png)

## Why one scan is enough

A, B and C are packaging runs of one product. A run has one carton size across its picks. A and C might each contain 10 or 12 units per carton. B is confirmed at 12.

| Run | Shipped | Reversed | Contribution |
| --- | ---: | ---: | ---: |
| A | 3 cartons | 1 carton | 20 or 24 units |
| C | 1 carton | 1 carton | 0 units |
| B | 2 cartons | 0 | 24 units |

Two histories agree on every scan so far and disagree about the answer. That rules out a zero-scan decision. A reading of 10 on A leaves four units due. A reading of 12 fills the line. Both answers hold for every possible value of C.

## Try it

Node.js 20+ with npm. The first four commands work with Node alone.

```sh
node audit.mjs split
node audit.mjs split A=10
node audit.mjs late
node audit.mjs adaptive
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

| Synthetic case | What to watch for |
| --- | --- |
| `split` | HOLD until the first label on the inspection plan is read. `C=10` still leaves a fork. `A=12` settles it. |
| `late` | The first three events fill 30 units. A late reversal of four loose pieces arrives twice. The correct total is 26. Applying today's carton size to the old picks conceals the shortage exactly. |
| `adaptive` | All three labels matter. Read C first. If C is 12, every history exceeds demand and the search stops. If C is 10, the answer can depend on A and B. |

Each review is read-only. `repriced` is the deliberately naive current-catalog result. `remaining` is demand minus dispatched units, so a negative value flags an excess. The two histories in `witness` explain a HOLD. A resolved status may still have several possible totals.

## What the receipts cover

The [V5 image](proof/image.v5) contains four [operating rules](rules/), three [synthetic event logs](fixtures.json) and one plausible but irrelevant shelf-planning rule. The pack uses Apache-2.0.

```text
sha256     f7db31c69a34d03928169931a1bb693c1455efbbc41336e111cb4a7f3320fb8e
stateRoot  sha256-55270e3bd044f476ddf487ec3361d0a0aab1df7cbf02e0020d9e294d68e02335
```

Replay just the first order with the installed CLI.

```sh
node node_modules/@knolo/cli/bin/knolo.mjs receipt verify proof/split.receipt.json --pack proof/image.v5
node node_modules/@knolo/cli/bin/knolo.mjs receipt cite proof/split.receipt.json --pack proof/image.v5
```

`npm test` rebuilds the image in an empty temporary directory using `@knolo/box`. Only the eight explicitly constructed documents enter the files scope. The test starts the published MCP server over stdio, verifies the image, searches for every document and checks the full content via `knolo_get`. It exports fresh redacted bundles and runs CLI verify and cite on both fresh and saved bundles. Fresh receipt IDs and timestamps can vary. The image bytes and state root must match.

A correct receipt proves retrieval integrity. It cannot establish the number of units inside a carton. Try following the tests in [prove.mjs](prove.mjs) through three failures.

1. Remove the reversal rule.
2. Substitute a valid receipt for the planning shortcut or for the wrong order.
3. Keep every correct receipt and assert FILLED on the unresolved line.

The evidence check catches the first two. A separate [decision checker](check.mjs) catches the third. The checker applies signed movements independently in every history and builds a bottom-up table of all partial label readings. It checks each branch against the smallest achievable worst-case scan depth.

## Use the pack with an MCP client

After installation, configure a local stdio server with command `node` and the absolute path to `host.mjs` as its only argument. The image ID is `files`. The host uses temporary local audit storage. Use the synthetic examples only. Redaction keeps the query text.

Ask the agent to search each key separately, fetch the complete object for each hit, then explain whether the line can close and give two concrete histories if the decision differs.

| Required queries | Choose one event log |
| --- | --- |
| `LineFence`, `CartonBasis`, `PickUndo`, `BalanceGate` | `SplitManifest`, `LateManifest` or `ScanManifest` |

`ShelfEstimate` is a negative control. Compare the agent's answer with `node audit.mjs split`, `late` or `adaptive`. No hosted model or database is needed by the tests or host.

## Assumptions and limits

- One synthetic order line per batch, one SKU, indivisible units. `EA` denotes a single unit. Each other run has one or two allowed pack sizes. Only the supplied options are modeled.
- The sequence watermark must be accurate. Retries must agree in full. A reversal points to an earlier shipment and uses its unit. Returns, approved short closures, replacements and delivery tolerances are outside this example.
- The exact-fill policy requires equality. OPEN means short, OVER means excess, HOLD means possible decisions differ. Invalid input stops review.
- The solver accepts up to eight uncertain runs, 32 declared runs and 500 input rows. Counts and factors are positive integers bounded at one million. At most 256 histories and 6,561 partial scan states are needed. Scans have equal cost. Equal local worst-case depths are resolved by fewer total scans over the candidate histories, then by label.
- The browser displays nine precomputed, checked states. It cannot access an ERP. For a new synthetic exercise edit the fixtures, run `npm run rebuild` to replace generated evidence, then run `npm test`. The illustrated scenario assumes the original split fixture.

The [Microsoft Dynamics support note on unit changes during open loads](https://learn.microsoft.com/en-us/troubleshoot/dynamics-365/supply-chain/warehousing/released-qty-cannot-be-negative) explains one real reason to retain historical conversions. The orders, policy and closure mistake here are fictional.

Built and tested with OpenAI Codex for [Knolo challenge #294, Lane 3](https://github.com/HiveForensics-AI/knolo-core/issues/294). Original project material is licensed under [Apache-2.0](LICENSE).
