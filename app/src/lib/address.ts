// Destination and recovery addresses: a bech32m unshielded address (mn_addr_…)
// or 64 hex characters, as the 32 bytes a Compact UserAddress holds.
import { MidnightBech32m, UnshieldedAddress } from '@midnightntwrk/wallet-sdk-address-format';
import { fromHex } from './format';

export function parseUserAddress(text: string, networkIds: readonly string[] = ['preprod', 'preview']): Uint8Array {
  const t = text.trim();
  if (/^(0x)?[0-9a-fA-F]{64}$/.test(t)) return fromHex(t);
  let last: unknown = null;
  for (const id of networkIds) {
    try {
      return new Uint8Array(MidnightBech32m.parse(t).decode(UnshieldedAddress, id).data);
    } catch (e) {
      last = e;
    }
  }
  throw new Error(`Not an unshielded address or 64 hex characters${last instanceof Error ? ` (${last.message})` : ''}`);
}
