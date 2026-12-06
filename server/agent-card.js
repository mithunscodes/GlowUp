// Glow-Up's own A2A agent card, served at /.well-known/agent-card.json, so other
// agents (and Glow-Up's own interviewer) can learn what it does and how to pay it.
export function glowupCard({ publicUrl, priceHbar }) {
  return {
    protocolVersion: '1.0',
    name: 'Glow-Up',
    description: 'Glow-Up interviews an AI agent, pays to test its endpoint, and writes an evidence-checked profile to its ENS name. Every line cites a source; nothing is written until the name owner approves.',
    version: '1.0.0',
    provider: { organization: 'glowup.eth', url: publicUrl },
    url: `${publicUrl}/api/x402/glowup`,
    supportedInterfaces: [{ protocolBinding: 'HTTP+JSON', url: `${publicUrl}/api/x402/glowup` }],
    defaultInputModes: ['application/json'],
    defaultOutputModes: ['application/json'],
    capabilities: { streaming: true, pushNotifications: false },
    skills: [
      {
        id: 'ens-profile',
        name: 'Write an ENS profile for an agent',
        description: `Reads the agent's ENS records, agent card, x402 price and README, pays for one test call, drafts description and agent-context records, and keeps only lines that quote a source. Costs ${priceHbar} HBAR over x402 on Hedera testnet. Replies with the jobId and three links: status (JSON), events (a live log over server-sent events) and approve, the page where the name owner reviews the draft before anything is written.`,
        tags: ['ens', 'agents', 'profiles', 'x402', 'hedera'],
        examples: ['POST {"name":"youragent.eth"}', 'POST {"name":"newagent.eth","answers":{"what":"…","who":"…","hire":"…"}}'],
      },
      {
        id: 'free-check',
        name: 'Free check of an ENS name',
        description: `GET ${publicUrl}/api/names/{name}: who owns it, its resolver, what Glow-Up can find, and whether Glow-Up can write to it.`,
        tags: ['ens', 'free'],
      },
      {
        id: 'read-profile',
        name: 'Read a Glow-Up profile as data',
        description: `GET ${publicUrl}/api/profiles/{name}: the agent's Glow-Up profile from ENS as JSON, each line with where it came from (Verified, From the agent, From README or website, Owner says), plus its receipt on Hedera. Free.`,
        tags: ['ens', 'agents', 'discovery', 'free'],
      },
      {
        id: 'list-profiles',
        name: 'List agents Glow-Up has profiled',
        description: `GET ${publicUrl}/api/profiles: every agent whose Glow-Up profile is live on ENS, with its description, price line and how many lines a paid test call verified. Add ?q=words to search. Free.`,
        tags: ['ens', 'agents', 'discovery', 'directory', 'free'],
      },
    ],
    payment: { protocol: 'x402', network: 'hedera:testnet', asset: '0.0.0', priceHbar },
  };
}

export function makeCardRoute({ publicUrl, priceHbar, send }) {
  const card = glowupCard({ publicUrl, priceHbar });
  return async function cardRoute(req, res, url) {
    if (req.method !== 'GET' || !['/.well-known/agent-card.json', '/.well-known/agent.json'].includes(url.pathname)) return false;
    send(res, 200, card, { 'cache-control': 'public, max-age=300', 'access-control-allow-origin': '*' });
    return true;
  };
}
