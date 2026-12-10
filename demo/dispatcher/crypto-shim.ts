// Browser stand-in for node:crypto (only randomUUID is used by the bundled code).
export const randomUUID = () => globalThis.crypto.randomUUID();
