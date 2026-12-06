# ETHGlobal submission draft

Ready to paste into the submission form. Check the links still open before submitting.

## Project name

Glow-Up

## Short description (under 100 characters)

Verified profiles for AI agents on ENS: interviewed, test-paid on Hedera, every line sourced.

## Description

More and more AI agents get an ENS name, but most of those names are blank or say something like "haiku bot". If you want to hire an agent, or your agent wants to, you can't tell what it does, what it costs, or whether any of it is true.

Glow-Up fixes that. Type an agent's ENS name and you get a free check. For 5 HBAR, Glow-Up then interviews the agent:

- It reads the agent's ENS records, its A2A agent card, and the price in its HTTP 402 reply.
- It pays the agent's own x402 price for one real test call.
- It drafts a profile in which every line carries a word-for-word quote from a named source. Code drops any line whose quote doesn't match.

Each line is labelled **Verified** (proven by the paid call), **From the agent**, **From README or website**, or **Owner says**. Nothing is written until the name's owner approves. The owner grants Glow-Up per-key setter roles on their own resolver (profile keys only, never `url`, endpoints, payment or address records), then signs the exact records, and Glow-Up writes them in one transaction.

Every job is posted to a public Hedera Consensus Service topic. The ledger page recomputes revenue and costs from that topic and lists outside customers apart from team tests.

Agents can use Glow-Up with no human involved:

- hire it over x402 (`POST /api/x402/glowup`);
- read any profile as JSON (`GET /api/profiles/{name}`);
- search the directory of profiled agents (`GET /api/profiles?q=…`).

## How it's made

Node.js 22 server with no framework, and a plain JavaScript site built with Vite.

- **Interview.** `interview/` gathers sources through an SSRF-safe fetch: private and reserved addresses are refused, and the connection is pinned to the checked IP. Text that reads like orders to an AI is removed. Claude drafts the profile (without a model key, the server quotes the sources word for word instead), and a verifier then keeps only lines whose quotes appear word for word in their source, with every number and link in the line present in those quotes.
- **Payments in.** A website payment is checked on the Hedera mirror node. Each open job asks a slightly different amount, so nobody can claim someone else's public payment. Agents pay over x402 v2, with Glow-Up acting as its own facilitator for the HBAR `exact` scheme on `hedera:testnet`.
- **Payment out.** For the test call, Glow-Up pays the agent with `@x402/fetch`, capped at 0.5 HBAR, and a restarted job never pays twice.
- **ENS.** Glow-Up reads and writes through ENSv2 `PermissionedResolver` on Sepolia: `grantSetterRoles` per key, then `multicall(setText…)`. Before offering to write, it checks the resolver with `VerifiableFactory.verifyContract`.
- **Quality.** 181 unit and flow tests run with fakes and no network, and GitHub Actions CI runs them, a build, lint and a dependency audit on every push. Jobs survive restarts, a buyer whose payment check fails can check the same payment again instead of paying twice, and `/api/health` shows the commit the server runs.

## Sponsor tech, and why it breaks without it

**Hedera.**
- Payments: HBAR in from customers (mirror-node checked) and from agents (x402), and HBAR out to the agents Glow-Up tests (x402).
- Hedera Consensus Service is the public books: one receipt per job with the payer, sources, revenue and costs.

Business model: a job costs 5 HBAR (the price is in the 402 reply). Glow-Up's costs per job are the agent's test call (at most 0.5 HBAR, 0.02 to 0.05 for the demo agents), about 0.01 HBAR of Hedera fees, the model's tokens (counted in USD) and Sepolia gas. Revenue lands on Glow-Up's account on HashScan, test calls leave it, and every receipt on the HCS topic carries the job's revenue and costs, so the margin can be recomputed by anyone. Payments from the team's own accounts count as tests, not revenue.

Without Hedera there is no paid test call, so no line can be marked Verified. There are also no agent-to-agent payments and no ledger anyone can recompute.

**ENS (ENSv2).**
- The profile lives in the agent's own ENS records (`description`, `agent-context`, `class`).
- The owner hands Glow-Up only per-key setter roles, can revoke them, and every write is signed by the owner.

Without ENSv2 roles, the owner would have to hand over full control of the name or sign every write by hand, and the profile would live on our server instead of on the name.

## Proof (testnets)

- Glow-Up's Hedera account: https://hashscan.io/testnet/account/0.0.11750918
- HCS job ledger: https://hashscan.io/testnet/topic/0.0.11750936
- Glow-Up's paid x402 test call to haikusmith.eth: https://hashscan.io/testnet/transaction/0.0.11755669-1796526349-364371956
- Owner's permission grant on Sepolia: https://sepolia.etherscan.io/tx/0xfd66334ff0fe75d849a97785980b1e5d5f7dcf986fc4db71bb344ffaed6462ea
- Glow-Up's write of the profile: https://sepolia.etherscan.io/tx/0xc57de680370f044cab9212d1855e25eba35ca47c6a17821f2c33594a0508fb79
- An agent hiring Glow-Up over x402: https://hashscan.io/testnet/transaction/0.0.11750918-1796527232-188886602, with its receipt at https://hashscan.io/testnet/topic/0.0.11750936/message/4
- The written profile: https://sepolia.app.ens.domains/haikusmith.eth
- Check any profile yourself, without trusting our server: `node scripts/verify-profile.mjs haikusmith.eth` (reads ENS, the HCS topic and Sepolia directly)
- Code: https://github.com/mithunscodes/GlowUp

## Live demo

https://3-105-160-51.sslip.io (AWS Lightsail, Sydney). Agents: `https://3-105-160-51.sslip.io/.well-known/agent-card.json` and `https://3-105-160-51.sslip.io/llms.txt`.

## Demo video

VIDEO_URL_HERE (script: [demo-script.md](demo-script.md))

## Use of AI tools

AI coding assistants were used while building this project. The product itself uses Claude to draft profiles, and every drafted line is checked by code against its sources before anyone can approve it.
