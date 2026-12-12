/**
 * Phantom injected-provider access (browser only).
 *
 * Connect is read-only: it reveals the public key and nothing else.
 * Signing happens exclusively through `signAndSendUnsignedTransaction`,
 * which the UI calls only from an explicit user click on a prepared,
 * reviewed exit. ExitGuard never sees or stores private keys.
 */

export interface PhantomProvider {
  isPhantom?: boolean;
  publicKey?: { toString(): string } | null;
  connect(options?: { onlyIfTrusted?: boolean }): Promise<{
    publicKey: { toString(): string };
  }>;
  disconnect(): Promise<void>;
  request?(args: {
    method: string;
    params?: Record<string, unknown>;
  }): Promise<unknown>;
  on?(event: string, handler: (...args: unknown[]) => void): void;
  removeListener?(event: string, handler: (...args: unknown[]) => void): void;
}

interface PhantomWindow {
  phantom?: { solana?: PhantomProvider };
  solana?: PhantomProvider;
}

/** The Phantom provider if the extension is installed, else null. */
export function getPhantomProvider(): PhantomProvider | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as PhantomWindow;
  if (w.phantom?.solana) return w.phantom.solana;
  if (w.solana?.isPhantom) return w.solana;
  return null;
}

export const PHANTOM_INSTALL_URL = "https://phantom.app/download";

const BASE58_ALPHABET =
  "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Base58-encode raw bytes (Phantom's request API takes base58 messages). */
export function base58Encode(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits: number[] = [];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let out = "1".repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) {
    out += BASE58_ALPHABET[digits[i]];
  }
  return out;
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Ask Phantom to sign and send a prepared unsigned transaction (base64
 * serialized, as Jupiter returns it). Phantom shows its own approval
 * screen; the user can reject there. Returns the transaction signature.
 */
export async function signAndSendUnsignedTransaction(
  provider: PhantomProvider,
  swapTransactionBase64: string,
): Promise<string> {
  if (!provider.request) {
    throw new Error(
      "This Phantom version does not expose the signing API ExitGuard uses. Update Phantom and retry.",
    );
  }
  const message = base58Encode(base64ToBytes(swapTransactionBase64));
  const result = (await provider.request({
    method: "signAndSendTransaction",
    params: { message },
  })) as { signature?: unknown } | null;
  if (!result || typeof result.signature !== "string") {
    throw new Error("Phantom did not return a transaction signature.");
  }
  return result.signature;
}

/** Human-readable message for a Phantom rejection / failure. */
export function phantomErrorMessage(err: unknown): string {
  const record =
    err !== null && typeof err === "object"
      ? (err as Record<string, unknown>)
      : {};
  if (record.code === 4001) return "Request rejected in Phantom.";
  if (typeof record.message === "string" && record.message !== "") {
    return record.message;
  }
  return err instanceof Error ? err.message : "Phantom request failed.";
}
