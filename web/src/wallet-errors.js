// Turn wallet (EIP-1193) errors into one plain sentence a person can act on.
export function walletMessage(error) {
  const code = error?.code ?? error?.data?.originalError?.code;
  const text = String(error?.message ?? error ?? '');
  if (code === 4001 || /user (rejected|denied)/i.test(text)) return 'You cancelled this in MetaMask. Nothing was sent; press the button again when ready.';
  if (code === -32002) return 'MetaMask is already waiting for you. Open MetaMask and finish or cancel that request.';
  if (code === 4100) return 'MetaMask has not connected this site yet. Unlock MetaMask and connect this account.';
  if (code === 4902) return 'MetaMask does not know this network yet. Allow it to add the network, then try again.';
  if (/insufficient funds/i.test(text)) return 'This account does not have enough to pay this and the network fee. Add funds, then try again.';
  return text || 'The wallet returned an error.';
}
