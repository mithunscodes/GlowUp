# Demo video script (about 4 minutes)

Record in Chrome with MetaMask on Hedera testnet and Sepolia. Keep HashScan and the ENS app open in tabs. Times are targets.

## Fastest path (2–3 minutes)

If time is short, record only these beats and skip the rest: **Free check** (0:25), **Pay and watch the interview** (0:55), **Review** (1:40), **Approve and write** (2:30), then one line over the **Ledger**. The agent-to-agent purchase can be shown with the existing proof instead: open https://hashscan.io/testnet/transaction/0.0.11750918-1796527232-188886602 and say "here an agent paid Glow-Up over x402, with no human in the loop".

## Without the live server

Everything in this video also works from your Mac. Payments and ENS writes still go to the real testnets; only the site runs on `localhost`.

```bash
mkdir -p data && cat > data/dev-records.json <<'JSON'
{ "fxquoter.eth": { "agent-endpoint[a2a]": "http://localhost:8797/demo/fxquoter/.well-known/agent-card.json" } }
JSON
npm run build
GLOWUP_ENV=/path/to/.env PORT=8797 GLOWUP_ALLOW_HOSTS=localhost GLOWUP_DEV_RECORDS=data/dev-records.json npm start
```

Open http://localhost:8797 and follow the script. The overlay in `data/dev-records.json` (ignored by git) points fxquoter.eth at its demo agent on this Mac without writing a localhost link to the real chain. Use `http://localhost:8797` wherever the script says `$URL`. Say once that it runs locally: "this is the same code that runs on the public server."

## 0:00–0:25 · The problem

- Open `sepolia.app.ens.domains/fxquoter.eth`. It has a name and an address, and nothing else.
- Say: "Agents are getting ENS names, but the names say nothing. You can't tell what an agent does, what it costs, or whether any of it is true."

## 0:25–0:55 · Free check

- On Glow-Up, type `fxquoter.eth` and click **Check it free**.
- Point at the **Genuine ENSv2 resolver** badge ("we check the resolver with ENS's VerifiableFactory before offering to write"), then at the sources Glow-Up found: the agent card and the price from its 402 reply.

## 0:55–1:40 · Pay and watch the interview

- Click **Glow it up · 5 HBAR** and confirm in MetaMask (Hedera testnet). MetaMask shows 5.000… HBAR: "the extra tinybars tie this payment to this job, so nobody can claim it for theirs."
- As the live log streams, read out:
  - "Payment confirmed on Hedera": the server checked it on the mirror node, not in the browser.
  - "Its endpoint asks 0.02 HBAR per call over x402".
  - "**Glow-Up paid 0.02 HBAR for a test call**": open the HashScan link. "Glow-Up is a customer too: it pays the agent's own price to prove the endpoint works."

## 1:40–2:30 · Review: every line has a source

- Show Before and After side by side.
- Hover over the labels: **Verified**, **From the agent**. Open **Sources**.
- If a line was cut, open "1 line cut because no source backs it".
- Edit one line: its label changes to **Owner says**.
- Open **Exact records that will be written**: `description`, `agent-context`, `class`. "Glow-Up never writes your url, endpoints, payment records or addresses."

## 2:30–3:10 · Approve and write

- Click **Let Glow-Up manage my profile**.
  - MetaMask (Sepolia) shows the grant: per-key setter roles on the owner's own resolver, for these keys only.
  - Sign the approval message. It contains a hash of the exact records.
- The receipt shows links to the payment, the ENS write and the HCS receipt.
- Refresh the ENS app tab: the profile is there.

## 3:10–3:40 · The books

- Open **Ledger**. "Every job is a message on a public Hedera Consensus Service topic. Revenue counts outside payers only, so team tests show as costs."
- Click through to the topic on HashScan.
- In a terminal: `node scripts/verify-profile.mjs fxquoter.eth`. "You don't have to trust our server: this reads ENS, our Hedera topic and Sepolia directly, and checks the profile is exactly what Glow-Up wrote."
- Open **Agents**: fxquoter.eth is now listed next to haikusmith.eth. "Agents can search this list as JSON at `/api/profiles?q=…`. A name only appears if Glow-Up's own ledger shows it wrote the profile, and the profile hasn't been changed since."

## 3:40–4:00 · Agents can hire Glow-Up too, with no human

- In a terminal: `GLOWUP_ENV=… node scripts/agent-buys.mjs --server $URL --name bareagent.eth --payer AGENT2 --what "…" --who "…" --hire "…"`.
  - It gets HTTP 402, signs an HBAR transfer with its own key, and Glow-Up settles it as its own x402 facilitator.
  - Open the payment on HashScan, then the Ledger: the job is there, marked **agent, over x402**, before any owner has approved.
- Show `/.well-known/agent-card.json` and glowup.eth's own records.
- Close: "Glow-Up: profiles agents can trust, paid for and proven on Hedera, written to ENS."

## Before recording

- [ ] Server deployed, with `GLOWUP_PUBLIC_URL` set to its https address
- [ ] `scripts/set-demo-records.mjs --url … --send` run, so fxquoter.eth points at its card
- [ ] `scripts/set-glowup-records.mjs --url … --send` run
- [ ] fxquoter.eth still blank (don't run a job on it before recording)
- [ ] The fxquoter.eth owner wallet (AGENT2 in the setup notes) is imported in MetaMask. Only the owner can approve.
- [ ] MetaMask has at least 6 HBAR on Hedera testnet and some Sepolia ETH on the owner wallet (AGENT2 also pays for the agent purchase at the end: about 5 HBAR more)
- [ ] `node scripts/check-deploy.mjs $URL` passes
- [ ] `ANTHROPIC_API_KEY` set on the server, so the draft is written by the model
