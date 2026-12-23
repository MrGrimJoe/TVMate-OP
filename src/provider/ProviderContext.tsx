import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import type { MediaSource } from '../types/media';
import {
  disconnectConnection,
  fetchConnection,
  isProviderApiConfigured,
  previewInvitation,
  ProviderApiError,
  redeemInvitation,
  requestDataDeletion,
  resetApiSession,
} from './api';
import { idbClear, idbDelete, idbGetAll, idbPut, resetIdentity, STORES } from './installIdentity';
import {
  clearPendingInvitation,
  extractInvitationToken,
  readPendingInvitation,
  savePendingInvitation,
} from './invite';
import type {
  InvitationErrorCode,
  InvitationPreview,
  ProviderConnection,
  ProvisionedSource,
  SharedFieldId,
} from './types';

export type InvitationPhase = 'loading' | 'ready' | 'redeeming' | 'provisioning' | 'success' | 'error';

export interface InvitationState {
  phase: InvitationPhase;
  preview?: InvitationPreview;
  connection?: ProviderConnection;
  errorCode?: InvitationErrorCode;
  reference?: string;
}

interface ProviderContextValue {
  providerApiAvailable: boolean;
  connections: ProviderConnection[];
  invitation: InvitationState | null;
  /** Starts the confirmation flow from a pasted link or token. Never consumes the invitation. */
  openInvitation: (input: string) => { ok: boolean; message?: string };
  /** Declining leaves the invitation unused. */
  declineInvitation: () => void;
  acceptInvitation: (choice: { sharedFields: SharedFieldId[]; email?: string; phone?: string }) => Promise<void>;
  retryPreview: () => void;
  /** After a transient failure with the invitation still unused, go back to the confirmation step. */
  returnToReview: () => void;
  refreshConnections: () => Promise<void>;
  disconnect: (connectionId: string) => Promise<{ ok: boolean; message: string }>;
  requestDeletion: () => Promise<{ ok: boolean; message: string }>;
}

const ProviderContext = createContext<ProviderContextValue | null>(null);

const POLL_DELAYS_MS = [1200, 1500, 2000, 3000, 4000, 5000];
const MAX_POLL_MS = 2 * 60 * 1000;

function sourceIdFor(connectionId: string): string {
  return `src_prov_${connectionId}`;
}

function toMediaSource(
  provisioned: ProvisionedSource,
  connection: ProviderConnection,
  profileIds: string[]
): { source: MediaSource; secret?: string } {
  const base: MediaSource = {
    id: sourceIdFor(connection.id),
    name: provisioned.name || connection.providerName,
    type: provisioned.type,
    enabled: connection.status === 'active',
    isDefault: false,
    profileIds,
    providerConnectionId: connection.id,
    url: provisioned.url,
    status: { state: 'idle' },
  };
  if (provisioned.type === 'xtream') {
    return { source: { ...base, username: provisioned.username }, secret: provisioned.password };
  }
  if (provisioned.type === 'stalker') {
    return { source: { ...base, macAddress: provisioned.macAddress } };
  }
  return { source: { ...base, xmltvUrl: provisioned.xmltvUrl } };
}

export const ProviderProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { ready, sources, profiles, saveSource, deleteSource, toggleSourceEnabled } = useApp();
  const [connections, setConnections] = useState<ProviderConnection[]>([]);
  const [invitation, setInvitation] = useState<InvitationState | null>(null);

  // Held in refs so tokens never sit in React state or devtools snapshots longer than needed.
  const tokenRef = useRef<string | null>(null);
  const idempotencyKeyRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;
  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;

  const providerApiAvailable = isProviderApiConfigured();

  const persistConnection = useCallback(async (connection: ProviderConnection) => {
    await idbPut(STORES.connections, connection).catch(() => {});
    setConnections((prev) => [connection, ...prev.filter((c) => c.id !== connection.id)]);
  }, []);

  /** Turns a provisioned service into a normal source. Idempotent: same connection always maps to the same source id. */
  const applyProvisionedSource = useCallback(
    async (provisioned: ProvisionedSource, connection: ProviderConnection) => {
      const profileIds = profilesRef.current.map((p) => p.id);
      const { source, secret } = toMediaSource(provisioned, connection, profileIds.length ? profileIds : ['profile_default']);
      const existing = sourcesRef.current.find((s) => s.id === source.id);
      if (existing) return; // already delivered; do not overwrite user edits or re-sync needlessly
      await saveSource(source, { plainSecret: secret, syncAfterSave: true });
    },
    [saveSource]
  );

  // Load saved connections once the app is ready, and pick up an invitation captured from the URL.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    idbGetAll<ProviderConnection>(STORES.connections)
      .then((rows) => {
        if (!cancelled) setConnections(rows.sort((a, b) => b.connectedAt - a.connectedAt));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [ready]);

  const loadPreview = useCallback(async (token: string) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    tokenRef.current = token;
    idempotencyKeyRef.current = idempotencyKeyRef.current ?? crypto.randomUUID();
    setInvitation({ phase: 'loading' });
    try {
      const preview = await previewInvitation(token, ctrl.signal);
      setInvitation({ phase: 'ready', preview });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const code = err instanceof ProviderApiError ? err.code : 'network';
      setInvitation({ phase: 'error', errorCode: code });
      // A terminal answer means the stored token is useless; a transient one keeps it for retry.
      if (code !== 'network' && code !== 'provider_unavailable' && code !== 'rate_limited') {
        clearPendingInvitation();
      }
    }
  }, []);

  const openToken = useCallback(
    (token: string) => {
      idempotencyKeyRef.current = crypto.randomUUID();
      savePendingInvitation(token);
      void loadPreview(token);
    },
    [loadPreview]
  );

  useEffect(() => {
    if (!ready) return;
    const pending = readPendingInvitation();
    if (pending) openToken(pending);
  }, [ready, openToken]);

  const openInvitation = useCallback(
    (input: string) => {
      const token = extractInvitationToken(input);
      if (!token) return { ok: false, message: 'That does not look like a TVmate OP invitation link.' };
      openToken(token);
      return { ok: true };
    },
    [openToken]
  );

  const declineInvitation = useCallback(() => {
    abortRef.current?.abort();
    tokenRef.current = null;
    idempotencyKeyRef.current = null;
    clearPendingInvitation();
    setInvitation(null);
  }, []);

  const retryPreview = useCallback(() => {
    if (tokenRef.current) void loadPreview(tokenRef.current);
  }, [loadPreview]);

  const returnToReview = useCallback(() => {
    setInvitation((cur) => (cur?.preview && tokenRef.current ? { phase: 'ready', preview: cur.preview } : cur));
  }, []);

  const pollUntilSettled = useCallback(
    async (connectionId: string, signal: AbortSignal): Promise<ProviderConnection | null> => {
      const started = Date.now();
      let attempt = 0;
      while (!signal.aborted && Date.now() - started < MAX_POLL_MS) {
        const delay = POLL_DELAYS_MS[Math.min(attempt, POLL_DELAYS_MS.length - 1)];
        await new Promise((r) => setTimeout(r, delay));
        attempt++;
        try {
          const { connection, source } = await fetchConnection(connectionId, signal);
          await persistConnection(connection);
          if (connection.status === 'active') {
            if (!source) throw new ProviderApiError('provisioning_failed');
            await applyProvisionedSource(source, connection);
            return connection;
          }
          if (connection.status !== 'provisioning') return connection;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return null;
          if (!(err instanceof ProviderApiError) || err.code === 'network' || err.code === 'rate_limited') continue;
          throw err;
        }
      }
      return null;
    },
    [persistConnection, applyProvisionedSource]
  );

  const acceptInvitation = useCallback(
    async (choice: { sharedFields: SharedFieldId[]; email?: string; phone?: string }) => {
      const token = tokenRef.current;
      const key = idempotencyKeyRef.current;
      const preview = invitation?.preview;
      if (!token || !key || !preview) return;

      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setInvitation({ phase: 'redeeming', preview });

      try {
        const res = await redeemInvitation(
          {
            token,
            sharedFields: choice.sharedFields,
            disclosureVersion: preview.dataSharing.version,
            contact:
              choice.sharedFields.includes('email') || choice.sharedFields.includes('phone')
                ? {
                    email: choice.sharedFields.includes('email') ? choice.email : undefined,
                    phone: choice.sharedFields.includes('phone') ? choice.phone : undefined,
                  }
                : undefined,
          },
          key,
          ctrl.signal
        );
        // The token is spent (or being spent). Drop every local copy.
        tokenRef.current = null;
        clearPendingInvitation();

        // Track the connection immediately so a dropped network never loses it: refreshConnections finishes the job later.
        const now = Date.now();
        const placeholder: ProviderConnection = {
          id: res.connectionId,
          providerId: preview.provider.id,
          providerName: preview.provider.name,
          providerLogoUrl: preview.provider.logoUrl,
          status: 'provisioning',
          entitlement: { id: '', type: preview.entitlement.type, label: preview.entitlement.label, startsAt: now },
          connectedAt: now,
          updatedAt: now,
        };
        await persistConnection(placeholder);

        setInvitation({ phase: 'provisioning', preview });
        let settled: ProviderConnection | null = null;
        try {
          const { connection, source } = await fetchConnection(res.connectionId, ctrl.signal);
          await persistConnection(connection);
          if (connection.status === 'active' && source) {
            await applyProvisionedSource(source, connection);
            settled = connection;
          } else if (connection.status === 'provisioning' || connection.status === 'active') {
            settled = await pollUntilSettled(res.connectionId, ctrl.signal);
          } else {
            settled = connection;
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          // The invitation is already spent, so this is never a "try redeeming again" situation.
          setInvitation({ phase: 'error', preview, errorCode: 'provisioning_in_progress' });
          return;
        }

        if (!settled) {
          setInvitation({ phase: 'error', preview, errorCode: 'provisioning_in_progress' });
        } else if (settled.status === 'active') {
          setInvitation({ phase: 'success', preview, connection: settled });
        } else {
          setInvitation({
            phase: 'error',
            preview,
            connection: settled,
            errorCode: settled.status === 'failed' ? 'provisioning_failed' : 'provider_unavailable',
            reference: settled.reference,
          });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const code = err instanceof ProviderApiError ? err.code : 'network';
        if (code !== 'network' && code !== 'provider_unavailable' && code !== 'rate_limited' && code !== 'disclosure_changed') {
          clearPendingInvitation();
          tokenRef.current = null;
        }
        setInvitation({
          phase: 'error',
          preview,
          errorCode: code,
          reference: err instanceof ProviderApiError ? err.reference : undefined,
        });
      }
    },
    [invitation?.preview, persistConnection, applyProvisionedSource, pollUntilSettled]
  );

  const refreshConnections = useCallback(async () => {
    if (!providerApiAvailable) return;
    const rows = await idbGetAll<ProviderConnection>(STORES.connections).catch(() => []);
    for (const row of rows) {
      try {
        const { connection, source } = await fetchConnection(row.id);
        await persistConnection(connection);
        if (connection.status === 'active' && source) await applyProvisionedSource(source, connection);
        // Suspended, revoked or expired services stay listed but stop being used.
        const linked = sourcesRef.current.find((s) => s.id === sourceIdFor(connection.id));
        if (linked && linked.enabled !== (connection.status === 'active')) {
          await toggleSourceEnabled(linked.id);
        }
      } catch {
        // Offline or provider down: keep the last known state.
      }
    }
  }, [providerApiAvailable, persistConnection, applyProvisionedSource, toggleSourceEnabled]);

  // Refresh quietly after startup, off the critical path.
  useEffect(() => {
    if (!ready || !providerApiAvailable) return;
    const run = () => void refreshConnections();
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 8000 });
    else setTimeout(run, 3000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, providerApiAvailable]);

  const disconnect = useCallback(
    async (connectionId: string) => {
      let remoteOk = true;
      try {
        await disconnectConnection(connectionId);
      } catch (err) {
        // A 404-style answer means the backend no longer has it; anything else we report.
        remoteOk = false;
        if (err instanceof ProviderApiError && err.code === 'invitation_invalid') remoteOk = true;
      }
      // The user's intent is to stop using the service here, so local removal always happens.
      const linked = sourcesRef.current.filter((s) => s.providerConnectionId === connectionId);
      for (const s of linked) await deleteSource(s.id);
      await idbDelete(STORES.connections, connectionId).catch(() => {});
      setConnections((prev) => prev.filter((c) => c.id !== connectionId));
      return remoteOk
        ? { ok: true, message: 'Provider disconnected and its source removed.' }
        : {
            ok: true,
            message:
              'The source was removed from this device, but the provider could not be notified. Contact them if you also want the account closed.',
          };
    },
    [deleteSource]
  );

  const requestDeletion = useCallback(async () => {
    try {
      const { requestId } = await requestDataDeletion();
      return {
        ok: true,
        message: requestId
          ? `Deletion requested (reference ${requestId}). Provider-held data is handled under each provider's own policy.`
          : 'Deletion requested.',
      };
    } catch (err) {
      const code = err instanceof ProviderApiError ? err.code : 'network';
      return {
        ok: false,
        message: code === 'not_configured' ? 'Provider services are not enabled in this build.' : 'Could not send the request. Try again later.',
      };
    }
  }, []);

  // Wipe provider state together with "reset all app data".
  useEffect(() => {
    const onReset = () => {
      void Promise.all([idbClear(STORES.connections), resetIdentity()]).catch(() => {});
      resetApiSession();
      clearPendingInvitation();
      setConnections([]);
    };
    window.addEventListener('tvmate:reset', onReset);
    return () => window.removeEventListener('tvmate:reset', onReset);
  }, []);

  const value = useMemo<ProviderContextValue>(
    () => ({
      providerApiAvailable,
      connections,
      invitation,
      openInvitation,
      declineInvitation,
      acceptInvitation,
      retryPreview,
      returnToReview,
      refreshConnections,
      disconnect,
      requestDeletion,
    }),
    [providerApiAvailable, connections, invitation, openInvitation, declineInvitation, acceptInvitation, retryPreview, returnToReview, refreshConnections, disconnect, requestDeletion]
  );

  return <ProviderContext.Provider value={value}>{children}</ProviderContext.Provider>;
};

export function useProvider(): ProviderContextValue {
  const ctx = useContext(ProviderContext);
  if (!ctx) throw new Error('useProvider must be used inside ProviderProvider');
  return ctx;
}
