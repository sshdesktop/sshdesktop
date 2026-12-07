import { create } from 'zustand';
import {
  HostKeyVerification,
  sshTrustHostKey,
  sshVerifyHostKey,
} from './tauri-bridge';

export interface HostKeyVerifyDeps {
  verify: (host: string, port?: number) => Promise<HostKeyVerification>;
  trust: (
    host: string,
    port: number,
    keyType: string,
    publicKeyB64: string,
  ) => Promise<void>;
}

export interface HostKeyVerifyRequest {
  id: string;
  host: string;
  port: number;
  label: string;
  verify: HostKeyVerification;
  trustFn: HostKeyVerifyDeps['trust'];
  resolve: (trusted: boolean) => void;
}

interface HostKeyVerifyState {
  current: HostKeyVerifyRequest | null;
  queue: HostKeyVerifyRequest[];
  isSubmitting: boolean;
  errorMessage: string | null;
  enqueue: (req: HostKeyVerifyRequest) => void;
  trustCurrent: () => Promise<boolean>;
  cancelCurrent: () => void;
}

let nextRequestId = 1;

export const useHostKeyVerifyStore = create<HostKeyVerifyState>((set, get) => ({
  current: null,
  queue: [],
  isSubmitting: false,
  errorMessage: null,

  enqueue: (req) => {
    const { current, queue } = get();
    if (!current) {
      set({ current: req, isSubmitting: false, errorMessage: null });
    } else {
      set({ queue: [...queue, req] });
    }
  },

  trustCurrent: async () => {
    const { current, queue, isSubmitting } = get();
    if (!current || isSubmitting) return false;

    const { verify } = current;
    if (
      verify.status !== 'not_found' ||
      !verify.key_type ||
      !verify.raw_public_key_b64
    ) {
      set({
        errorMessage:
          verify.message ||
          'Host key cannot be automatically trusted because it changed or lacks public key data.',
      });
      return false;
    }

    set({ isSubmitting: true, errorMessage: null });
    try {
      await current.trustFn(
        current.host,
        current.port,
        verify.key_type,
        verify.raw_public_key_b64,
      );
      const resolver = current.resolve;
      const [next, ...rest] = queue;
      set({
        current: next || null,
        queue: rest,
        isSubmitting: false,
        errorMessage: null,
      });
      resolver(true);
      return true;
    } catch (err: any) {
      const msg =
        typeof err === 'string'
          ? err
          : err?.message || 'Failed to save host key to known_hosts.';
      set({ isSubmitting: false, errorMessage: msg });
      return false;
    }
  },

  cancelCurrent: () => {
    const { current, queue, isSubmitting } = get();
    if (!current || isSubmitting) return;
    const resolver = current.resolve;
    const [next, ...rest] = queue;
    set({
      current: next || null,
      queue: rest,
      isSubmitting: false,
      errorMessage: null,
    });
    resolver(false);
  },
}));

/**
 * Verifies the remote server's SSH host key before calling `connect(...)`.
 * Prompts the user with the HostKeyVerifyModal when the key is unknown (`not_found`)
 * or displays a security warning when the key has changed (`changed`).
 *
 * Returns `true` when trusted or freshly accepted by the user, `false` if cancelled,
 * and throws an Error when the server is unreachable or verification fails.
 */
export async function ensureHostKeyVerified(
  host: string,
  port: number = 22,
  label?: string,
  deps: HostKeyVerifyDeps = {
    verify: sshVerifyHostKey,
    trust: sshTrustHostKey,
  },
): Promise<boolean> {
  const cleanHost = (host || '').trim();
  const cleanPort = Number(port) || 22;
  const displayLabel = (label || cleanHost).trim() || cleanHost;

  if (!cleanHost) {
    throw new Error('Server host is required for SSH host key verification.');
  }

  const verify = await deps.verify(cleanHost, cleanPort);

  if (verify.status === 'trusted') {
    return true;
  }

  if (verify.status === 'failed' || verify.status === 'error') {
    throw new Error(
      `Server '${displayLabel}' (${cleanHost}:${cleanPort}) is inactive or unreachable: ${verify.message || 'Host key verification failed'}`,
    );
  }

  return new Promise<boolean>((resolve) => {
    useHostKeyVerifyStore.getState().enqueue({
      id: `hk-${Date.now()}-${nextRequestId++}`,
      host: cleanHost,
      port: cleanPort,
      label: displayLabel,
      verify,
      trustFn: deps.trust,
      resolve,
    });
  });
}
