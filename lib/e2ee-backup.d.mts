export type E2eeKeyPair = { priv: JsonWebKey; pub: JsonWebKey };
export function encryptE2eeBackupKeys(keys: E2eeKeyPair, passphrase: string): Promise<string>;
export function decryptE2eeBackupCode(passphrase: string, code: string): Promise<E2eeKeyPair>;
export function verifyE2eeBackupCode(
  passphrase: string,
  code: string,
  currentKeys?: E2eeKeyPair | null,
): Promise<{ ok: true; matchesCurrent: boolean | null }>;
