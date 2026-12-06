// What a draft cost in model tokens, in USD, so the ledger shows it.
// First-party API list prices per million tokens (input, output). Set
// GLOWUP_MODEL_USD_PER_MTOK="in,out" to override (other platforms price differently).
export const PRICES = {
  'claude-opus-5-5': [4, 20],
  'claude-sonnet-5-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-fable-5-2': [8, 40],
};

export function parseRates(text) {
  const [a, b] = String(text ?? '').split(',').map(Number);
  return Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b >= 0 ? [a, b] : null;
}

// Returns a string with 4 decimals, or '0' when the model is unknown or no model ran.
export function modelCostUsd(model, usage, override) {
  const rates = override ?? PRICES[String(model ?? '').replace(/-\d{8}$/, '')];
  if (!rates || !usage) return '0';
  const input = (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) * 1.25 + (usage.cache_read_input_tokens ?? 0) * 0.1;
  const usd = (input * rates[0] + (usage.output_tokens ?? 0) * rates[1]) / 1e6;
  return usd.toFixed(4);
}
