# How Glow-Up is built, and what it protects against

## The flow

```mermaid
sequenceDiagram
  participant C as Customer or agent
  participant G as Glow-Up server
  participant H as Hedera testnet
  participant A as The agent being profiled
  participant E as ENS on Sepolia

  C->>G: free check (name)
  G->>E: owner, resolver, records (VerifiableFactory check)
  C->>H: pay 5 HBAR (MetaMask, or x402 signed transfer)
  G->>H: confirm on the mirror node (or settle the x402 transfer itself)
  G->>A: read agent card, 402 price
  G->>H: pay the agent's own x402 price (capped at 0.5 HBAR)
  A-->>G: a real reply = "Verified" evidence
  G->>G: draft, then keep only lines whose quotes match their sources
  G->>H: HCS receipt (drafted)
  C->>E: owner grants per-key setter roles (or signs the write)
  C->>G: owner's signature over the exact records
  G->>E: multicall setText (only the approved keys)
  G->>H: HCS receipt (written)
```

| Part | Where | Notes |
|---|---|---|
| Sources, drafting, quote checks, record rules | `interview/` | No chain or keys; runs in tests with fakes |
| HTTP API and site | `server/app.js`, `server/main.js` | One port; every dependency passed in |
| Jobs | `server/jobs.js`, `server/store.js` | One JSON file, atomic writes; survives restarts |
| Payments in | `server/hedera.js` (mirror node), `server/x402-seller.js` (x402, Glow-Up as facilitator) | |
| Payment out (test call) | `server/testcall.js` | `@x402/fetch` with a cap policy and spend controls |
| ENS reads and writes | `server/ens.js`, `server/ens-tx.js`, `server/ens-write.js` | ENSv2 `PermissionedResolver` roles |
| Public books | `server/hcs.js`, `server/ledger.js` | HCS topic; the ledger is recomputed from it |
| Profiles as data, the directory | `server/profiles.js` | Served only for names the ledger shows Glow-Up wrote; fingerprint compared |
| Independent check | `scripts/verify-profile.mjs`, `server/verify-profile.js` | Reads ENS, HCS and Sepolia directly, no Glow-Up server; the checks are tested in `verify-profile.test.js` |

## Trust boundaries

Everything about an agent (its records, card, README, website and replies) is written by whoever runs that agent. Glow-Up treats all of it as untrusted text.

| Risk | What Glow-Up does | Code | Tests |
|---|---|---|---|
| The browser lies about a payment, or someone claims another customer's payment | The server checks the transaction on the Hedera mirror node: recipient, the exact amount, and that the hash was never used before. Each open job asks a slightly different amount (the price plus up to 0.001 HBAR), so a payment seen on the public chain only fits the job it was made for. The server claims the hash before it checks, so two requests can't race. | `server/hedera.js`, `jobs.pay` | `hedera.test.js`, `jobs.test.js` |
| A made-up line in the draft | Every line must carry a word-for-word quote from a named source, and every number and link in the line must appear in its quotes. Otherwise it is dropped, and the owner sees what was dropped. A line gets the label of the weakest source it cites, so a Verified quote can't lift the agent's own claim. | `interview/verify.js` | `interview.test.js` |
| Prompt injection in an agent's pages | Sentences that give orders to an AI are removed before drafting, and the owner sees them. The model's output is also only data: it can't call tools, and the quote check still applies. | `interview/sanitize.js` | `interview.test.js` |
| A record pointing Glow-Up at its own network (SSRF) | http and https only, no credentials in URLs. Private, loopback, link-local, reserved and IPv6-embedded addresses are refused. The connection uses the address that was checked, so DNS rebinding can't swap it. Redirects are re-checked; time and size are capped. | `interview/safe-fetch.js` | `interview.test.js` |
| Glow-Up writing more than it should | The owner grants setter roles for profile keys only (`description`, `avatar`, `header`, `agent-context`, `class`, `glowup`). `url`, endpoints, payment and address records are never granted or written. The owner signs the exact records, which are checked against the owner's address before writing, and the roles can be revoked from the receipt. | `interview/records.js`, `server/ens-tx.js`, `server/approval.js` | `ens-tx.test.js`, `approval.test.js` |
| Someone faking a Glow-Up profile | Anyone can write `profile_by: glowup.eth` into their own records. The profile API and the directory serve a name only if Glow-Up's ledger (an HCS topic only Glow-Up can post to) shows a write for it, take the receipt link from that ledger and not from the name, and compare the live `agent-context` with the SHA-256 fingerprint in the receipt. Edited profiles are flagged and left out of the directory. | `server/profiles.js`, `server/hcs.js` | `app.test.js`, `hcs.test.js` |
| A fake resolver | Before offering to write, Glow-Up checks the resolver with ENS's `VerifiableFactory.verifyContract` against the official `PermissionedResolver` implementation. | `server/ens.js` | `ens.test.js` |
| Overspending on test calls | HBAR on Hedera testnet only, at most 0.5 HBAR per call. A restarted job never pays the agent twice. | `server/testcall.js`, `jobs.recover` | `testcall.test.js`, `jobs.test.js` |
| Abuse of the API | Per-client rate limits (the client is the address our proxy adds, not one the client claims; IPv6 counts per /64), capped request bodies, capped live-log streams, capped open unpaid jobs, strict ENS name checks. | `server/ratelimit.js`, `server/http.js`, `server/events.js`, `server/names.js` | `ratelimit.test.js`, `http.test.js`, `events.test.js`, `names.test.js` |
| Browser attacks on the site | Every value is HTML-escaped. Pages carry a Content-Security-Policy (no inline scripts, no framing), `nosniff`, `no-referrer`, and HSTS behind Caddy. | `web/src/main.js`, `server/http.js`, `deploy/Caddyfile` | `http.test.js` |
| Vulnerable dependencies | Patched versions of `protobufjs`, `@grpc/grpc-js` and `ws` are pinned under the Hedera SDKs with npm `overrides`. CI fails if `npm audit` finds a high or critical advisory in production dependencies. | `package.json`, `.github/workflows/test.yml` | CI |
| Keys | Never in the repo. They are loaded at runtime from the file named by `GLOWUP_ENV`, which is mode 600 on the server. | `server/env.js` | `env.test.js` |

## Known limits

- The quote check proves a line is backed by its source, not that the source tells the truth. That is why the labels say where each line came from, and why only the paid test call is marked **Verified**. Even then, only what Glow-Up saw itself (it paid, and the endpoint answered) is Verified: the agent's reply is a separate source, labelled **From the agent**.
- The sanitizer catches common instruction patterns, not every possible one. The quote check and the owner's review are the backstops.
- `elliptic` (pulled in by the Hedera SDK's older ethers packages) has a low-severity advisory with no fixed release yet. It stays until the SDK drops it.
- The drafting model gets 2 minutes a try and one retry, so a slow model can hold a job for about 4 minutes. If it still fails, the job shows why and the buyer can run it again with no new payment (up to 3 times).
- Jobs are stored in one JSON file on one server. That is enough for a hackathon, but not for many servers.
- A web payment that Glow-Up couldn't confirm (a slow mirror node) is remembered in the buyer's browser, and the job page can check it again. A buyer who clears their browser data before that needs the transaction hash to be checked by hand.
