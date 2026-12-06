# Glow-Up API: what the website expects

The website (`web/`) calls these routes on the same origin (or `VITE_API_BASE`).
`web/mock/server.js` implements all of them with fake data: copy its shapes.
Errors: any non-2xx with `{ "error": "plain sentence for the user" }`.

## Free check
`GET /api/names/:name`
```json
{ "name": "haikusmith.eth", "owner": "0x…", "ownerIsContract": false,
  "resolver": "0x…", "resolverType": "permissioned | public | custom | none", "genuine": true,
  "records": { "description": "…", "agent-endpoint[a2a]": "…" },
  "writePath": "delegated | direct | ens-app | read-only", "priceHbar": "5",
  "freeCheck": { "found": [{ "id": "S1", "title": "Agent card", "label": "From the agent", "origin": "https://…" }],
                 "needsAnswers": false, "questions": [] } }
```
`freeCheck` is `freeCheck({ name })` from `interview/index.js`. `writePath`: `delegated` for a genuine PermissionedResolver whose owner holds the admin role; `direct` when the owner can write but can't grant; `ens-app` when there is no resolver; `read-only` for custom or shared resolvers.

## Jobs
`POST /api/jobs` body `{ name, answers? }` → `{ id, name, priceHbar, payTo (Glow-Up's Hedera EVM address), accountId, expiresAt }`

`POST /api/jobs/:id/pay` body `{ txHash }` (MetaMask tx on Hedera testnet, chain 296) → `{ ok, status }`.
Check on the mirror node: sent to Glow-Up, exactly the quoted price (its last digits tell jobs apart), hash not used before. Then start the interview.
A job expires an hour after it opens (410), but a payment Hedera recorded before then is still accepted. A refused hash stays free to use again.

`POST /api/jobs/:id/answers` body `{ what, who, hire }` → `{ ok }`

`GET /api/jobs/:id`
```json
{ "id": "…", "name": "…", "status": "awaiting_payment | needs_answers | paid | interviewing | draft | writing | done | failed",
  "error": "only when failed", "writePath": "delegated | direct | read-only",
  "before": { "description": "…" },
  "log": [{ "text": "…", "kind": "paid | warn | (none)", "link": "https://…" }],
  "draftedAt": 1733400000000,
  "draft": { "verified": "runInterview().verified", "records": "runInterview().records",
             "sources": "runInterview().sources", "removedFromSources": "runInterview().removedFromSources" },
  "written": { "description": "…" },
  "links": { "payment": "HashScan", "write": "Sepolia tx", "hcs": "HCS message", "ens": "ENS app page" } }
```

`GET /api/jobs/:id/events` server-sent events: each `data:` is one log line `{ text, kind?, link? }`; send `event: done` when the draft is ready (or the job failed). Keep the lines in `job.log` too.

## Approve and write
`POST /api/jobs/:id/retry` runs a failed, paid job again with no new payment (at most 3 times) → `{ ok, status: "paid" }`.

`POST /api/jobs/:id/approve` body `{ fields, mode: "delegated" | "direct", signature, signer, grantTx? }`
- `fields` is the exact record map to write (built in the browser with `buildRecords` after the owner's edits).
- Check: `checkRecords(fields)` is empty; `signature` signs `approvalMessage({ jobId, name, fields })` from `shared/approval.js`; viem `verifyMessage` (handles contract wallets) against the name's owner.
- `delegated`: confirm the grant on-chain (skipped when `grantTx` is left out because Glow-Up already holds the roles), write `fields` with Glow-Up's key in one `multicall`, log to HCS → `{ txHash }`.
- `direct`: → `{ tx: { to, data, chainId: 11155111 } }` (one `multicall` of `setText`), the owner sends it.

`GET /api/names/:name/grant?keys=description,agent-context,…` → `{ keys, tx: { to: resolver, data, chainId } }` (one `multicall` of `grantSetterRoles(setText("0x", key, ""), glowupWriter)`). When Glow-Up already holds the roles for every key, it answers `{ keys, tx: null, alreadyGranted: true }` and there is nothing to send.
`GET /api/names/:name/revoke` → `{ tx }` (`revokeRoles(uint256(keccak256(key)), ROLE_SET_TEXT, writer)` per key).

## Ledger
`GET /api/ledger` → `{ revenueHbar, costsHbar, marginHbar, modelUsd, outsidePayers, outsideJobs, teamJobs, agentJobs, topicLink,
  jobs: [{ at, name, payer, team: bool, stage: 'drafted'|'approved'|'written', via: 'web'|'x402', revenueHbar, costsHbar, modelUsd, sepoliaGasEth, links: [{ label, href }] }] }`

Every number comes from receipts on the HCS topic. A job posts a `drafted` receipt once it is paid and interviewed, and a `written` one once Glow-Up writes it (`approved` when the owner sends the write themselves); the ledger keeps the latest per job, so each job counts once. Team payers (`GLOWUP_TEAM_PAYERS`) earn nothing and are listed apart. Cached for 15 s. If the Hedera mirror node is down, the last good ledger is served with `stale: true` and `staleSince` (ms).

Errors: `400` bad name or path, `403` bad approval signature, `409` wrong job state, `413` body over 256 KB, `429` too many requests or live logs (see `retry-after`), `503` not set up for payments or too many unpaid jobs open.

## For agents (no website)
`POST /api/x402/glowup` body `{ name, answers? }`. Without a payment it answers **402** with the price in the `PAYMENT-REQUIRED` header (x402 v2, `exact` scheme, `hedera:testnet`, asset `0.0.0`, amount in tinybars). Send the signed payment in `PAYMENT-SIGNATURE` and it answers 200 `{ jobId, status, events, approve, note }`, with `PAYMENT-RESPONSE` carrying the settlement. A name with too little public information gets **422** with the three questions, before any money is asked for. `GET` on the same path returns the same 402, for tools that probe with GET.

`GET /api/profiles/:name` (free): a Glow-Up profile read live from ENS, as data → `{ name, avatar, class, receipt, matchesWrite, endpoints: { a2a?, mcp?, web? } (the agent's own https endpoint records), profile: { name, price?, how_to_hire?, updated, description, verified, lines: [{ section, text, label }] } }`. `avatar` is the name's `avatar` record when it is a `data:image/(svg+xml|png|jpeg|webp)` URI or an https URL, else `null`; use it only as an image's `src`, never inline an SVG into a page. `receipt` comes from Glow-Up's own ledger, never from the name's records. `matchesWrite` is `true` when the live `agent-context` is exactly what Glow-Up wrote (written receipts carry a `contextHash`: the first 32 hex characters of its SHA-256), `false` when it was edited since, and `null` for receipts older than this check. `404` when the name has no Glow-Up profile, or has one that Glow-Up's ledger shows it never wrote. For agents choosing whom to hire.

`GET /api/profiles` (free): the directory. Every name the ledger shows as written (or approved) whose Glow-Up profile is still on ENS and unedited, newest first, at most 50 → `{ profiles: [{ name, description, avatar, class, verified, lines, price, updated, profile }] }` (`profile` is the path of the full JSON). `?q=words` keeps profiles whose name, description or lines contain every word (case ignored). Cached for a minute.

`GET /.well-known/agent-card.json`: Glow-Up's A2A card. `GET /llms.txt`: a plain-text summary for visiting agents (how to read profiles and hire Glow-Up).

`GET /demo/{haikusmith|fxquoter}/.well-known/agent-card.json` and `POST /demo/{…}/a2a`: the two demo agents, each paid over x402 to its own Hedera account.

`GET /api/health` returns `{ ok: true, version, commit, takingJobs, hcs, testCalls, model, receiptsPending }`. `commit` is the git commit the server runs (or `GLOWUP_COMMIT`); `check-deploy` warns when it differs from your checkout. `receiptsPending` counts receipts Hedera hasn't taken yet; they are retried every 5 minutes.

## Run the site
- `npm run mock` (fake API on :8787) and `npm run dev` (site on :5173, proxies /api).
- `npm run build` → `web/dist`. `npm start` serves it together with the API on one port. To host the site elsewhere, set `VITE_API_BASE` at build time and add that origin to `GLOWUP_ORIGINS` on the server.
