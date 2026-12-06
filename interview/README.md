# Interview engine

Finds out what an agent does from sources it can check, drafts its ENS profile with Claude, and keeps only lines that quote a source word for word.

## Use

```js
import { freeCheck, runInterview, applyOwnerEdits, buildRecords } from './interview/index.js';

// Free, before payment: what Glow-Up found, and whether to ask the 3 owner questions.
const check = await freeCheck({ name: 'haikusmith.eth' });

// After payment: draft + checked lines + the records to preview.
const out = await runInterview({
  name: 'haikusmith.eth',
  ownerAnswers: { what, who, hire },   // only if check.needsAnswers
  paidTest: { ok: true, endpoint, amount: '0.05 HBAR', txId, reply }, // from the Hedera side, optional
  jobRef: 'hcs:<topic>/<sequence>',    // optional, written to the `glowup` record
  avatar,                              // optional data: SVG from the avatar step
});
// out.status: 'needs_answers' | 'draft'
// out.verified.lines: [{ section, text, label, evidence }], out.verified.dropped: what was cut and why
// out.records: { description, 'agent-context', class, glowup?, avatar?, header? }

// Owner edits in the preview (edited lines become "Owner says"; empty string removes a line):
const edited = applyOwnerEdits(out.verified, { 0: 'new text', description: 'new bio' });
const records = buildRecords({ name, verified: edited, jobRef, avatar });
```

## Environment

- `ANTHROPIC_API_KEY` (or `ant auth login` locally)
- `SEPOLIA_RPC_URL` (paid RPC recommended)
- `GLOWUP_MODEL` (optional, default `claude-opus-5-5`)

## Rules it enforces

- Only writes `description`, `avatar`, `header`, `agent-context`, `class`, `glowup`. Never `url`, `agent-endpoint[...]`, `payment-preference`, addresses.
- A line survives only if a quote matches its source and every number and link in it is in a quote.
- Source text that reads like orders to an AI is removed before the model sees it, and reported in `removedFromSources`.
- Links from records are fetched with a guard: no private, local, reserved or IPv6-embedded addresses; the connection goes only to the address that was checked (no DNS rebinding); every redirect is re-checked; 8 s timeout, 300 KB cap.
- Every line stays on one line in `agent-context`, so no source or edit can add headings or front matter.
- Without `ANTHROPIC_API_KEY`, `extractiveClient()` drafts by quoting the sources directly, and the same checks apply.

## Checked on Sepolia

`ens-read.js` has been run against Sepolia through the server's free check (`GET /api/names/haikusmith.eth`) and the end-to-end script (`scripts/e2e-local.mjs`).

Tests: `npm test` (no network, fake chain/web/model).
