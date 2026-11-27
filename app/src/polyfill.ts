// The Midnight runtime is written for Node: it reaches for Buffer in a few
// helpers. Browsers have no Buffer, so the demo provides one before anything
// loads the contract.
import { Buffer } from 'buffer';

const g = globalThis as typeof globalThis & { Buffer?: typeof Buffer };
if (!g.Buffer) g.Buffer = Buffer;
