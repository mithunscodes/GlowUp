# Deploy-day runbook

Do these in order. Each step says what to check before you go on. No step needs a key pasted anywhere: keys stay in the `.env` file named by `GLOWUP_ENV`.

## 1. Create the server (about 10 minutes)

```bash
aws login --region ap-southeast-2
bash deploy/lightsail.sh                                   # shows the plan and the price, creates nothing
GLOWUP_ENV=/path/to/.env bash deploy/lightsail.sh --yes
```

Check: the script ends with `All checks passed` for `https://<ip-with-dashes>.sslip.io`. If the certificate isn't ready yet, run `node scripts/check-deploy.mjs https://<host>` again a minute later.

## 2. Point the ENS names at the live server

```bash
export URL=https://<ip-with-dashes>.sslip.io
GLOWUP_ENV=/path/to/.env node scripts/set-demo-records.mjs --url $URL          # dry run: prints and simulates
GLOWUP_ENV=/path/to/.env node scripts/set-demo-records.mjs --url $URL --send
GLOWUP_ENV=/path/to/.env node scripts/set-glowup-records.mjs --url $URL        # dry run
GLOWUP_ENV=/path/to/.env node scripts/set-glowup-records.mjs --url $URL --send
```

Check: `node scripts/check-deploy.mjs $URL` still passes. The free check on fxquoter.eth on the live site finds its agent card and its 402 price.

## 3. Before recording

- [ ] `ANTHROPIC_API_KEY` is in the server's `~/glowup.env`, and `pm2 restart glowup` was run. `/api/health` shows `"model": true`.
- [ ] fxquoter.eth has had no Glow-Up job yet (it should look blank on the ENS app).
- [ ] The owner wallet for fxquoter.eth (AGENT2) is in MetaMask, with at least 6 HBAR on Hedera testnet and some Sepolia ETH.
- [ ] AGENT2 has about 5 HBAR more for the agent purchase at the end of the video.
- [ ] `/api/health` shows `"receiptsPending": 0`.

Then follow [demo-script.md](demo-script.md).

## 4. After recording

- Put the live URL and the video link into [submission.md](submission.md), then paste it into the ETHGlobal form.
- Check that the proof links in the README still open.

## If something goes wrong

| What you see | What to do |
|---|---|
| The script waits for SSH forever | The server may be on an IPv6-only plan (no public IPv4). The script now skips those; delete the old server (`aws lightsail delete-instance --instance-name glowup --region ap-southeast-2`) and run it again |
| `Your session has expired` from the AWS CLI | `aws login` sessions are short: sign in again, then rerun the script; it carries on where it stopped |
| `check-deploy` fails on health | `ssh -i ~/.ssh/glowup-lightsail-ap-southeast-2.pem ubuntu@<ip> pm2 logs glowup --lines 50` |
| The live log stops streaming | Caddy must not buffer `/api/jobs/*/events`: compare `/etc/caddy/Caddyfile` with `deploy/Caddyfile` |
| `receiptsPending` stays above 0 | Hedera refused the receipts; the server retries every 5 minutes. Check the Glow-Up account's HBAR balance on HashScan |
| A payment isn't found | Payments must be the exact amount the pay screen shows, sent to Glow-Up's account; the mirror node can lag by a few seconds |
| Need to ship a fix | `ssh … 'bash GlowUp/deploy/setup-server.sh <ip>'` pulls, tests, builds and restarts it (a few seconds offline) |
| A deploy broke something | Roll back to the last good commit: `ssh … 'cd GlowUp && git checkout <good-commit> && npm ci && npm run build && GLOWUP_ENV=~/glowup.env pm2 startOrReload deploy/ecosystem.config.cjs --update-env'`, then run `check-deploy` (health shows the commit). When the fix is on `main`, `git checkout main` on the server before running `setup-server.sh` again, since it pulls with `--ff-only` |
| Drafts seem slow | Each job's live log has "Drafting the profile…" then "Draft ready…"; `pm2 logs glowup --lines 400 --nostream` on the server shows errors. The model call gives up after 2 minutes a try, with one retry |
| Not sure the fix is live | `node scripts/check-deploy.mjs $URL` prints the commit the server runs and warns if it isn't your checkout's |
| A buyer's payment check failed | Their payment is kept in their browser: the job page offers "Check the payment again", and a payment made within the job's hour is accepted even if checked later |
