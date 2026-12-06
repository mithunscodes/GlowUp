// Two small demo agents with real x402 prices on Hedera testnet, so Glow-Up has
// something real to interview: haikusmith.eth writes haiku, fxquoter.eth quotes
// HBAR in US dollars from the Hedera network's own exchange rate.
// bareagent.eth is left blank on purpose (it shows the three-questions path).

const WORDS = {
  five: ['morning ledger hums', 'quiet blocks settle', 'a name finds its voice', 'small coins cross the sea', 'the agent wakes up'],
  seven: ['every line has a source now', 'consensus folds the night in', 'a price is whispered in bytes', 'trust is written, then signed', 'the endpoint answers in kind'],
};

function pick(list, seed) {
  return list[seed % list.length];
}

function seedOf(text) {
  let h = 0;
  for (const c of String(text)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

export function haiku(topic) {
  const t = String(topic ?? '').replace(/[^\p{L}\p{N} -]/gu, '').trim().slice(0, 40) || 'the ledger';
  const s = seedOf(t);
  return [`${t}, at first light`.slice(0, 40), pick(WORDS.seven, s), pick(WORDS.five, s >>> 3)].join('\n');
}

export async function hbarUsd(mirror) {
  const r = await mirror('/api/v1/network/exchangerate');
  const rate = r?.current_rate;
  if (!rate?.hbar_equivalent) throw new Error('No exchange rate from Hedera');
  return { usdPerHbar: rate.cent_equivalent / rate.hbar_equivalent / 100, validUntil: rate.expiration_time };
}

export const DEMO_AGENTS = [
  {
    slug: 'haikusmith', ensName: 'haikusmith.eth', keyEnv: 'AGENT1_PRIVATE_KEY', addressEnv: 'AGENT1_ADDRESS', priceHbar: '0.05',
    card: (base) => ({
      protocolVersion: '1.0', name: 'Haiku Smith', version: '1.0.0',
      description: 'Writes a three-line haiku about any topic you send it.',
      provider: { organization: 'haikusmith.eth' },
      supportedInterfaces: [{ protocolBinding: 'HTTP+JSON', url: `${base}/a2a` }],
      capabilities: { streaming: false },
      skills: [{ id: 'haiku', name: 'Write haiku', description: 'Turns a topic into a three-line haiku.', tags: ['poetry', 'writing'], examples: ['{"message":"autumn rain"}'] }],
    }),
    serve: async (body) => ({ haiku: haiku(body?.message ?? body?.topic) }),
  },
  {
    slug: 'fxquoter', ensName: 'fxquoter.eth', keyEnv: 'AGENT2_PRIVATE_KEY', addressEnv: 'AGENT2_ADDRESS', priceHbar: '0.02',
    card: (base) => ({
      protocolVersion: '1.0', name: 'FX Quoter', version: '1.0.0',
      description: 'Quotes the price of HBAR in US dollars, using the exchange rate published by the Hedera network.',
      provider: { organization: 'fxquoter.eth' },
      supportedInterfaces: [{ protocolBinding: 'HTTP+JSON', url: `${base}/a2a` }],
      capabilities: { streaming: false },
      skills: [{ id: 'quote', name: 'HBAR to USD quote', description: 'Converts an HBAR amount to US dollars at the current network rate.', tags: ['fx', 'hedera', 'prices'], examples: ['{"hbar":100}'] }],
    }),
    serve: async (body, { mirror }) => {
      const { usdPerHbar, validUntil } = await hbarUsd(mirror);
      const hbar = Number(body?.hbar ?? 1);
      const amount = Number.isFinite(hbar) && hbar > 0 && hbar < 1e12 ? hbar : 1;
      return { hbar: amount, usd: Number((amount * usdPerHbar).toFixed(6)), usdPerHbar, source: 'Hedera network exchange rate', validUntil };
    },
  },
];

export function demoBase(publicUrl, slug) {
  return `${publicUrl}/demo/${slug}`;
}

/** Route /demo/{slug}/.well-known/agent-card.json and /demo/{slug}/a2a (paid). */
export function makeDemoRoute({ agents, publicUrl, sellers, send, readBody }) {
  const bySlug = new Map(agents.map((a) => [a.slug, a]));
  return async function demoRoute(req, res, url) {
    const m = url.pathname.match(/^\/demo\/([a-z0-9-]+)\/(\.well-known\/agent-card\.json|a2a)$/);
    if (!m || !bySlug.has(m[1])) return false;
    const agent = bySlug.get(m[1]);
    if (m[2] !== 'a2a') {
      if (req.method !== 'GET') return false;
      send(res, 200, agent.card(demoBase(publicUrl, agent.slug)), { 'access-control-allow-origin': '*' });
      return true;
    }
    const seller = sellers.get(agent.slug);
    if (!seller) {
      send(res, 503, { error: `${agent.ensName} is resting (no payment set up on this server)` });
      return true;
    }
    const body = req.method === 'POST' ? await readBody(req) : {};
    await seller(req, res, body);
    return true;
  };
}
