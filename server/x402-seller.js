// Glow-Up sells its own service over x402, so other agents can hire it with no
// website: POST /api/x402/glowup answers 402 with the price, then takes an
// HBAR payment signed by the buyer. Glow-Up acts as its own facilitator on
// Hedera testnet (it pays the network fee and submits the transfer).
import { x402ResourceServer } from '@x402/core/server';
import { x402Facilitator } from '@x402/core/facilitator';
import { encodePaymentRequiredHeader, encodePaymentResponseHeader, decodePaymentSignatureHeader } from '@x402/core/http';
import { ExactHederaScheme as HederaServerScheme } from '@x402/hedera/exact/server';
import { ExactHederaScheme as HederaFacilitatorScheme } from '@x402/hedera/exact/facilitator';
import {
  AccountId, Client, PrivateKey,
  createHederaSignAndSubmitTransaction, createHederaVerifyPayerSignature, createHederaPreflightTransfer,
} from '@x402/hedera';
import { send } from './http.js';
import { hbarToTinybar } from './hedera.js';

export const NETWORK = 'hedera:testnet';

export function makeLocalFacilitator({ accountId, privateKey }) {
  const key = PrivateKey.fromStringECDSA(String(privateKey).replace(/^0x/, ''));
  const build = () => Client.forTestnet().setOperator(AccountId.fromString(accountId), key);
  const signer = {
    getAddresses: () => [accountId],
    signAndSubmitTransaction: createHederaSignAndSubmitTransaction(build, key),
    verifyPayerSignature: createHederaVerifyPayerSignature(),
    preflightTransfer: createHederaPreflightTransfer(),
  };
  const f = new x402Facilitator().register([NETWORK], new HederaFacilitatorScheme(signer, { aliasPolicy: 'allow' }));
  return {
    verify: (payload, reqs) => f.verify(payload, reqs),
    settle: (payload, reqs) => f.settle(payload, reqs),
    getSupported: async () => f.getSupported(),
  };
}

export async function makeResourceServer({ facilitator }) {
  const server = new x402ResourceServer(facilitator).register(NETWORK, new HederaServerScheme());
  await server.initialize();
  return server;
}

/**
 * One paid route. `prepare(body)` runs before any payment is asked for and can
 * refuse the request (for example a blank name without the owner's answers).
 * `onPaid({ body, payment })` runs after settlement and returns the reply body.
 */
export function makeSeller({ server, payTo, priceHbar, resource, description, prepare, onPaid }) {
  let cached;
  async function requirements() {
    cached ??= await server.buildPaymentRequirements({
      scheme: 'exact', network: NETWORK, payTo, maxTimeoutSeconds: 120,
      price: { asset: '0.0.0', amount: hbarToTinybar(priceHbar).toString() },
    });
    return cached;
  }

  return async function handle(req, res, body) {
    const ready = await prepare(body);
    if (!ready.ok) return send(res, ready.status ?? 422, { error: ready.error, ...ready.extra });

    const reqs = await requirements();
    const header = req.headers['payment-signature'] ?? req.headers['x-payment'];
    const info = { url: resource, description, mimeType: 'application/json' };
    if (!header) {
      const required = await server.createPaymentRequiredResponse(reqs, info);
      return send(res, 402, required, { 'payment-required': encodePaymentRequiredHeader(required) });
    }
    let payload;
    try { payload = decodePaymentSignatureHeader(String(header)); } catch { return send(res, 400, { error: 'Unreadable payment header' }); }
    const match = server.findMatchingRequirements(reqs, payload);
    if (!match) {
      const required = await server.createPaymentRequiredResponse(reqs, info, 'That payment does not match the price');
      return send(res, 402, required, { 'payment-required': encodePaymentRequiredHeader(required) });
    }
    const verified = await server.verifyPayment(payload, match);
    if (!verified.isValid) return send(res, 402, { error: `Payment refused: ${verified.invalidReason ?? 'invalid'}` });
    const settled = await server.settlePayment(payload, match);
    if (!settled.success) return send(res, 402, { error: `Payment did not settle: ${settled.errorReason ?? 'failed'}` });
    const proof = { 'payment-response': encodePaymentResponseHeader(settled) };
    let reply;
    try {
      reply = await onPaid({ body, ready, payment: { payer: settled.payer, txId: settled.transaction, amountHbar: priceHbar } });
    } catch (e) {
      // The money has moved: always hand back the settlement, so the payer can prove it and ask for a refund.
      console.error(`x402: paid ${settled.transaction} by ${settled.payer}, but the work failed: ${e.message}`);
      return send(res, 500, { error: `Your payment went through (${settled.transaction}), but the work failed: ${e.message}. Keep this transaction ID.`, transaction: settled.transaction }, proof);
    }
    return send(res, 200, reply, proof);
  };
}
