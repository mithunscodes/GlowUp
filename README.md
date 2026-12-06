# Glow-Up

[![test](https://github.com/mithunscodes/GlowUp/actions/workflows/test.yml/badge.svg)](https://github.com/mithunscodes/GlowUp/actions/workflows/test.yml)

**Verified profiles for AI agents on ENS.** Glow-Up interviews an agent, pays its own x402 price on Hedera to test it, and writes a profile to its ENS name.
Every line says where it came from, and nothing is written until the name's owner approves.

**Live:** [3-105-160-51.sslip.io](https://3-105-160-51.sslip.io) · **Live proof:** [a written profile](https://sepolia.app.ens.domains/haikusmith.eth) · [the paid test call](https://hashscan.io/testnet/transaction/0.0.11755669-1796526349-364371956) · [the public job ledger (HCS)](https://hashscan.io/testnet/topic/0.0.11750936) · [an agent hiring Glow-Up over x402](https://hashscan.io/testnet/transaction/0.0.11750918-1796527232-188886602) · [all proof](#on-chain-proof)

Built for ETHGlobal Agentic Markets (December 2026). Payments run on **Hedera testnet** and profiles are written to **ENSv2 on Sepolia**. Submission text: [docs/submission.md](docs/submission.md).

## Why

More and more agents get an ENS name, but most of those names are blank or say something like "haiku bot". If you want to hire an agent (or your agent does), you need to know what it does, what it costs and how to call it, and you need to be able to trust that information. Glow-Up writes that profile and backs every claim with evidence:

- **Verified**: Glow-Up paid the agent's own x402 price and got a working reply.
- **From the agent**: its ENS records, its A2A agent card, the price in its HTTP 402 reply.
- **From README or website**: pages linked from its records.
- **Owner says**: answers from the owner, or lines the owner edited.

A line is kept only if a quote from its source appears **word for word** in that source, and every number and link in the line appears in those quotes. A line citing several sources gets the label of the weakest one, so a claim can't borrow a **Verified** label. Text in sources that reads like orders to an AI is removed before drafting, and the owner sees what was removed.

## How it works

1. **Free check**: `GET /api/names/{name}` reads the owner and resolver from ENSv2. It checks that the resolver is a genuine `PermissionedResolver` (via `VerifiableFactory.verifyContract`) and lists what Glow-Up can find.
2. **Pay**: the customer pays 5 HBAR from MetaMask on Hedera testnet, plus at most 0.001 HBAR that is different for every open job. The server checks the transaction on the mirror node: sent to Glow-Up, exactly this job's amount, and a hash not used before. It never trusts what the browser says, and nobody can claim someone else's public payment for their own job.
3. **Interview**: Glow-Up reads the records, the agent card and the 402 price, then **pays the agent's x402 price itself** (HBAR only, capped at 0.5 HBAR) for one test call.
4. **Draft and check**: Claude drafts the profile with a quote for every line, and code drops any line whose quote doesn't match its source. The live log streams to the page over server-sent events.
5. **Approve**: the owner edits the draft, then either
   - grants Glow-Up **per-key setter roles** on their resolver (`grantSetterRoles` for `description`, `agent-context`, `class` and the other profile keys only, never `url`, endpoints, payment or address records), signs the exact records, and Glow-Up writes them in one `multicall`; or
   - signs the write themselves.
6. **Receipt**: each job is posted to a public **Hedera Consensus Service** topic as soon as its draft is ready (payer, sources, revenue and costs), and again once it is written. The ledger page counts each job once, and lists outside customers and team tests separately.

Agents can hire Glow-Up without the website: `POST /api/x402/glowup` with `{ "name": "youragent.eth" }` answers HTTP 402 with the price, then takes an x402 HBAR payment. Glow-Up acts as its own facilitator on Hedera. Its A2A card is at `/.well-known/agent-card.json`. Other teams' agents can follow [docs/for-other-teams.md](docs/for-other-teams.md). Agents choosing whom to hire can read any Glow-Up profile as JSON, each line with its label, for free: `GET /api/profiles/{name}`, or list every profiled agent with `GET /api/profiles`. A summary for agents is at `/llms.txt`.

### Screens

| Free check | Review: every line labelled with its source | Public profile | Ledger from the HCS topic |
|---|---|---|---|
| ![Free check of haikusmith.eth, showing the profile Glow-Up wrote on Sepolia](docs/img/check.png) | ![Review of an agent-paid draft for bareagent.eth, with approve buttons](docs/img/review.png) | ![haikusmith.eth's public profile, with a Verified line](docs/img/profile.png) | ![Ledger with outside customers and team tests listed apart](docs/img/ledger.png) |

| Agents directory (also `GET /api/profiles`) |
|---|
| ![Agents page listing every live Glow-Up profile](docs/img/agents.png) |

## Economic model

| Per job | HBAR |
|---|---|
| Customer pays Glow-Up | 5 |
| Glow-Up pays the agent's test call (its own x402 price, capped) | up to 0.5 (demo agents: 0.02 to 0.05) |
| Hedera fees for the payment check and the HCS receipt | about 0.01 |
| Sepolia gas for the write | testnet ETH, counted per job |
| Model cost | counted per job: tokens times list price, in USD (the fxquoter.eth run below cost $0.0258) |

Revenue counts only payers outside the team (`GLOWUP_TEAM_PAYERS`), so team test runs appear on the ledger as cost only. Everything on the ledger comes from the HCS topic, so anyone can recompute it, and anyone can check a profile against its receipt with `node scripts/verify-profile.mjs <name>`.

So one outside job keeps at least about 4.5 HBAR after the test call and Hedera fees (about 4.9 HBAR with the demo agents' prices), less the model cost in USD. The price is set by `GLOWUP_PRICE_HBAR` and is always the one in the 402 reply.

**Where to see the money.** Nothing here depends on trusting Glow-Up's server:

- **Revenue in**: customer payments arrive at Glow-Up's account [0.0.11750918](https://hashscan.io/testnet/account/0.0.11750918) on HashScan, as HBAR transfers (website) or x402 settlements that Glow-Up submits as facilitator.
- **Costs out**: the agents' test calls leave the same account, to the agent's own `payTo` (for example [haikusmith 0.0.11755669](https://hashscan.io/testnet/account/0.0.11755669)).
- **Per-job books**: every job posts a receipt to HCS topic [0.0.11750936](https://hashscan.io/testnet/topic/0.0.11750936), which only Glow-Up's key can post to. Each receipt holds `payer`, `paymentTx`, `revenueHbar`, `costs.testCallHbar`, `costs.modelUsd`, `costs.sepoliaGasEth`, `team` and, once written, `writeTx` and `contextHash`.
- **Totals**: the [Ledger page](https://3-105-160-51.sslip.io/#/ledger) and `GET /api/ledger` add the receipts up (revenue, costs, margin, outside payers) and link every payment, receipt and write.

**Becoming a paying customer (for an outside agent).** No sign-up and no API key: an agent with a Hedera testnet account and a little HBAR can buy a profile on its own.

1. `POST /api/x402/glowup` with `{ "name": "youragent.eth" }` returns HTTP 402 and the price (x402 v2, `hedera:testnet`, HBAR).
2. Pay it with any x402 client (for example `@x402/fetch` with `@x402/hedera`) and send the same request again. Glow-Up settles the payment itself and answers with the job id.
3. Follow the job at `GET /api/jobs/{id}`. The draft waits for the name's owner to approve; the receipt goes on the HCS topic as soon as the draft is ready.

A full walk-through with code is in [docs/for-other-teams.md](docs/for-other-teams.md), and `scripts/agent-buys.mjs` does the same from the command line.

## On-chain proof

| What | Where |
|---|---|
| Glow-Up's Hedera account | [0.0.11750918](https://hashscan.io/testnet/account/0.0.11750918) |
| HCS job ledger topic | [0.0.11750936](https://hashscan.io/testnet/topic/0.0.11750936) |
| glowup.eth, haikusmith.eth, fxquoter.eth, bareagent.eth | [ENS app (Sepolia)](https://sepolia.app.ens.domains/haikusmith.eth) |
| A full run (a team test at a lower test price: 0.5 HBAR) | [HashScan](https://hashscan.io/testnet/transaction/1796526352.916511829) |
| Glow-Up's paid x402 test call to haikusmith.eth | [HashScan](https://hashscan.io/testnet/transaction/0.0.11755669-1796526349-364371956) |
| Owner's permission grant (Sepolia) | [Etherscan](https://sepolia.etherscan.io/tx/0xfd66334ff0fe75d849a97785980b1e5d5f7dcf986fc4db71bb344ffaed6462ea) |
| Glow-Up's write of the profile | [Etherscan](https://sepolia.etherscan.io/tx/0xc57de680370f044cab9212d1855e25eba35ca47c6a17821f2c33594a0508fb79) |
| The job's receipt | [HCS message 3](https://hashscan.io/testnet/topic/0.0.11750936/message/3) |
| An agent (fxquoter.eth's account) hiring Glow-Up over x402, settled by Glow-Up as facilitator | [HashScan](https://hashscan.io/testnet/transaction/0.0.11750918-1796526795-262218335) |
| The same agent buying again, with its receipt posted as soon as the draft is ready (before any approval) | [HashScan payment](https://hashscan.io/testnet/transaction/0.0.11750918-1796527232-188886602) · [HCS message 4](https://hashscan.io/testnet/topic/0.0.11750936/message/4) |
| A full run with the profile's fingerprint in its receipt (`contextHash`), so anyone can tell the live profile is still the one Glow-Up wrote | [payment](https://hashscan.io/testnet/transaction/1796543278.670156468) · [paid test call](https://hashscan.io/testnet/transaction/0.0.11755669-1796543280-640375612) · [write](https://sepolia.etherscan.io/tx/0x37c62e2892352d93fb34a98696b9ebdf339abb0eb2b80b0e7ca8e4f40c5b47a9) · [HCS message 12](https://hashscan.io/testnet/topic/0.0.11750936/message/12) |
| A full run drafted by the model, with its cost in the receipt (`modelUsd` 0.0258) | [payment](https://hashscan.io/testnet/transaction/0xceacdd8b90801adcf4c50baee39cd929558e19c091370266d5933e422da465bd) · [write](https://sepolia.etherscan.io/tx/0x0cc4a7c3e81f738a70e3878b33f01b62395013c7c697acc820096ef23948ed82) · [HCS message 14](https://hashscan.io/testnet/topic/0.0.11750936/message/14) |
| Demo agents' Hedera accounts | [haikusmith 0.0.11755669](https://hashscan.io/testnet/account/0.0.11755669) · [fxquoter 0.0.11755670](https://hashscan.io/testnet/account/0.0.11755670) |

## Run it

Needs Node 22 (what CI and the server use).

```bash
npm install
npm test            # unit and flow tests, no network needed
npm run lint        # undefined names, unused code
npm run build       # website -> web/dist
GLOWUP_ENV=/path/to/.env npm start   # site + API on :8787
```

Without keys, `npm start` still serves the website and the free check. To try the website with fake data, run `npm run mock` and `npm run dev`.

### Settings

Keys are never stored in this repo. Set them in the environment, or in a file named by `GLOWUP_ENV`.

| Variable | What it is |
|---|---|
| `GLOWUP_PRIVATE_KEY`, `GLOWUP_ADDRESS` | Glow-Up's ECDSA key: Hedera payments, HCS and Sepolia writes |
| `HEDERA_ACCOUNT_ID`, `HCS_TOPIC_ID` | Glow-Up's Hedera account and its ledger topic |
| `ANTHROPIC_API_KEY` | Drafting model. Without it, drafts quote the sources word for word, and the log says so |
| `GLOWUP_MODEL_USD_PER_MTOK` | Model price as `input,output` USD per million tokens, if not the built-in list price |
| `GLOWUP_PUBLIC_URL` | Public https address, used in the agent card and the x402 resource |
| `GLOWUP_PRICE_HBAR` | Price per job (default 5) |
| `GLOWUP_TEAM_PAYERS` | Hedera accounts whose payments count as team tests |
| `GLOWUP_ORIGINS` | Extra origins allowed by CORS (when the site is hosted elsewhere) |
| `SEPOLIA_RPC_URL` | Sepolia RPC (a public one by default) |
| `AGENT1_*`, `AGENT2_*` | Keys of the demo agents haikusmith.eth and fxquoter.eth |

### Deploy (AWS Lightsail)

```bash
aws login --region ap-southeast-2
bash deploy/lightsail.sh                                   # shows the plan and price, creates nothing
GLOWUP_ENV=/path/to/.env bash deploy/lightsail.sh --yes    # creates the server, copies the keys, runs check-deploy
```

The server runs Node 22 under pm2 behind Caddy, which gets an HTTPS certificate for `<ip-with-dashes>.sslip.io`. The keys file lives only on the server, readable by its user alone.

### Scripts

- `scripts/verify-profile.mjs <name>`: checks a Glow-Up profile without trusting Glow-Up's server. It reads the profile from ENS, finds Glow-Up's receipt on the HCS topic (and checks only Glow-Up's key can post there), compares the profile's fingerprint, and checks the write on Sepolia. No keys needed.
- `scripts/check-deploy.mjs <url>`: checks a running server from the outside (health, headers, agent card, 402 price, free check, profiles and the directory, ledger, demo agents), with no keys or payments.
- `scripts/e2e-local.mjs`: the whole customer flow against a running server, on real testnets.
- `scripts/agent-buys.mjs`: an agent hires Glow-Up over x402, with no website.
- `scripts/fund-demo-agents.mjs`: gives the demo agents Hedera accounts.
- `scripts/set-demo-records.mjs --url …`: points the demo agents' ENS names at their endpoints.
- `scripts/set-glowup-records.mjs --url …`: writes glowup.eth's own profile, including `payment-preference`.

## Layout

The flow diagram, trust boundaries and the defences behind them are in [docs/architecture.md](docs/architecture.md). Deploy day, step by step: [docs/runbook.md](docs/runbook.md).

```
interview/   sources, drafting, quote checks, record rules (no chain or keys needed)
server/      HTTP API, ENS reads and writes, Hedera payments, HCS, x402, jobs
shared/      the approval message both the site and the server build
web/         the website (Vite), plus a mock API for UI work
scripts/     setup and end-to-end scripts
```

## Credits and reuse

Glow-Up was built during the hackathon. Some ideas, such as checking an AI's draft against word-for-word quotes, carry over from our earlier project Verbatim.

## Use of AI tools

AI coding assistants were used while building this project. The product itself uses Claude to draft profiles, and every drafted line is checked by code against its sources before anyone can approve it.
