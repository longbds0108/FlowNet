// The Stellar SDK and @flownet/schema use Buffer; browsers do not ship it.
import { Buffer } from 'buffer'

const g = globalThis as unknown as { Buffer?: typeof Buffer }
if (!g.Buffer) g.Buffer = Buffer
