import { sanitizeText, sanitizeUrl } from '../security/cryptoVault';
import {
  loadOrCreateIdentity,
  saveInstallId,
  signRequest,
  type StoredIdentity,
} from './installIdentity';
import type {
  ConnectionStatus,
  ConnectionWithSource,
  DataSharingField,
  InvitationErrorCode,
  InvitationPreview,
  ProviderConnection,
  ProvisionedSource,
  RedeemRequest,
  RedeemResponse,
  SharedFieldId,
} from './types';

const API_BASE = (import.meta.env.VITE_TVMATE_API_URL as string | undefined)?.replace(/\/+$/, '') ?? '';

export function isProviderApiConfigured(): boolean {
  return API_BASE.length > 0;
}

export class ProviderApiError extends Error {
  constructor(
    public code: InvitationErrorCode,
    message?: string,
    public retryAfterSeconds?: number,
    public reference?: string
  ) {
    super(message ?? code);
  }
}

const KNOWN_ERROR_CODES = new Set<InvitationErrorCode>([
  'invitation_expired',
  'invitation_used',
  'invitation_revoked',
  'invitation_invalid',
  'provider_unavailable',
  'provisioning_in_progress',
  'provisioning_failed',
  'rate_limited',
  'unsupported_request',
]);

const KNOWN_FIELDS = new Set<SharedFieldId>(['install_reference', 'email', 'phone']);
const KNOWN_STATUSES = new Set<ConnectionStatus>([
  'provisioning',
  'active',
  'suspended',
  'revoked',
  'expired',
  'failed',
]);

interface RequestOptions {
  method: 'GET' | 'POST';
  path: string;
  body?: unknown;
  idempotencyKey?: string;
  signed?: boolean;
  signal?: AbortSignal;
}

let identityPromise: Promise<StoredIdentity> | null = null;

/** Loads the device key and registers its public half with the backend once. */
async function ensureRegistered(signal?: AbortSignal): Promise<StoredIdentity> {
  if (!identityPromise) {
    identityPromise = (async () => {
      let identity = await loadOrCreateIdentity();
      if (!identity.installId) {
        const res = await rawFetch(
          {
            method: 'POST',
            path: '/v1/installs',
            body: { publicKey: identity.publicJwk, appVersion: __APP_VERSION__ },
            signed: false,
          },
          identity,
          signal
        );
        const installId = typeof res?.installId === 'string' ? res.installId : '';
        if (!installId) throw new ProviderApiError('provider_unavailable', 'Install registration failed.');
        identity = await saveInstallId(identity, installId);
      }
      return identity;
    })().catch((err) => {
      identityPromise = null;
      throw err;
    });
  }
  return identityPromise;
}

export function resetApiSession(): void {
  identityPromise = null;
}

async function rawFetch(
  opts: RequestOptions,
  identity: StoredIdentity | null,
  signal?: AbortSignal
): Promise<any> {
  const bodyText = opts.body === undefined ? '' : JSON.stringify(opts.body);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (bodyText) headers['Content-Type'] = 'application/json';
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;

  if (opts.signed !== false && identity?.installId) {
    const sig = await signRequest(identity, opts.method, opts.path, bodyText);
    headers['X-TVmate-Install'] = identity.installId;
    headers['X-TVmate-Timestamp'] = sig.timestamp;
    headers['X-TVmate-Nonce'] = sig.nonce;
    headers['X-TVmate-Signature'] = sig.signature;
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${opts.path}`, {
      method: opts.method,
      headers,
      body: bodyText || undefined,
      // Invitation tokens must never leak through the Referer header or be cached.
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      credentials: 'omit',
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ProviderApiError('network');
  }

  let json: any = null;
  try {
    json = await res.json();
  } catch {
    // non-JSON body
  }

  if (!res.ok) {
    const rawCode = json?.error?.code;
    const code: InvitationErrorCode = KNOWN_ERROR_CODES.has(rawCode)
      ? rawCode
      : res.status === 429
        ? 'rate_limited'
        : res.status >= 500
          ? 'provider_unavailable'
          : 'invitation_invalid';
    const retry = Number(res.headers.get('Retry-After') ?? json?.error?.retryAfterSeconds);
    throw new ProviderApiError(
      code,
      undefined,
      Number.isFinite(retry) ? retry : undefined,
      typeof json?.error?.reference === 'string' ? sanitizeText(json.error.reference, 64) : undefined
    );
  }
  return json;
}

async function request(opts: RequestOptions): Promise<any> {
  if (!isProviderApiConfigured()) throw new ProviderApiError('not_configured');
  const identity = await ensureRegistered(opts.signal);
  return rawFetch(opts, identity, opts.signal);
}

// ---------- response validation ----------

function httpsUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const res = sanitizeUrl(value);
  return res.valid && res.protocol === 'https:' ? res.url : undefined;
}

function str(value: unknown, max = 300): string {
  return typeof value === 'string' ? sanitizeText(value, max) : '';
}

export function parseInvitationPreview(raw: any): InvitationPreview {
  const inv = raw?.invitation;
  const bad = () => new ProviderApiError('provider_unavailable', 'Unexpected response from server.');
  if (!inv || typeof inv !== 'object') throw bad();

  const providerName = str(inv.provider?.name, 80);
  const providerId = str(inv.provider?.id, 80);
  if (!providerName || !providerId) throw bad();

  const fields: DataSharingField[] = [];
  const rawFields: unknown[] = Array.isArray(inv.dataSharing?.fields) ? inv.dataSharing.fields : [];
  for (const f of rawFields as any[]) {
    if (!KNOWN_FIELDS.has(f?.field)) {
      // A newer backend asked for data this app version cannot supply: refuse rather than guess.
      throw new ProviderApiError('unsupported_request');
    }
    fields.push({
      field: f.field,
      label: str(f.label, 60) || f.field,
      description: str(f.description, 200),
      required: Boolean(f.required),
    });
  }

  const expiresAt = Number(inv.expiresAt);
  if (!Number.isFinite(expiresAt)) throw bad();

  return {
    provider: {
      id: providerId,
      name: providerName,
      logoUrl: httpsUrl(inv.provider?.logoUrl),
      websiteUrl: httpsUrl(inv.provider?.websiteUrl),
    },
    title: str(inv.title, 120) || `Connect to ${providerName}`,
    description: str(inv.description, 600),
    entitlement: {
      type: str(inv.entitlement?.type, 60),
      label: str(inv.entitlement?.label, 100) || 'Provider service',
      summary: str(inv.entitlement?.summary, 300),
      durationDays: Number.isFinite(Number(inv.entitlement?.durationDays))
        ? Number(inv.entitlement.durationDays)
        : undefined,
    },
    expiresAt,
    dataSharing: {
      fields,
      purpose: str(inv.dataSharing?.purpose, 400),
      privacyPolicyUrl: httpsUrl(inv.dataSharing?.privacyPolicyUrl),
      version: str(inv.dataSharing?.version, 40) || '1',
    },
  };
}

export function parseConnection(raw: any): ProviderConnection {
  const bad = () => new ProviderApiError('provider_unavailable', 'Unexpected response from server.');
  if (!raw || typeof raw !== 'object') throw bad();
  const status = raw.status as ConnectionStatus;
  if (!KNOWN_STATUSES.has(status)) throw bad();
  const id = str(raw.id, 80);
  const providerName = str(raw.providerName, 80);
  if (!id || !providerName) throw bad();
  return {
    id,
    providerId: str(raw.providerId, 80),
    providerName,
    providerLogoUrl: httpsUrl(raw.providerLogoUrl),
    status,
    entitlement: {
      id: str(raw.entitlement?.id, 80),
      type: str(raw.entitlement?.type, 60),
      label: str(raw.entitlement?.label, 100) || 'Provider service',
      startsAt: Number(raw.entitlement?.startsAt) || Date.now(),
      expiresAt: Number.isFinite(Number(raw.entitlement?.expiresAt)) ? Number(raw.entitlement.expiresAt) : undefined,
    },
    reference: raw.reference ? str(raw.reference, 64) : undefined,
    connectedAt: Number(raw.connectedAt) || Date.now(),
    updatedAt: Number(raw.updatedAt) || Date.now(),
  };
}

export function parseProvisionedSource(raw: any): ProvisionedSource | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const name = raw.name ? str(raw.name, 80) : undefined;
  const url = sanitizeUrl(String(raw.url ?? ''));
  if (!url.valid) return undefined;
  if (raw.type === 'xtream') {
    const username = str(raw.username, 120);
    const password = typeof raw.password === 'string' ? raw.password : '';
    if (!username || !password) return undefined;
    return { type: 'xtream', url: url.url, username, password, name };
  }
  if (raw.type === 'm3u') {
    const xml = raw.xmltvUrl ? sanitizeUrl(String(raw.xmltvUrl)) : null;
    return { type: 'm3u', url: url.url, xmltvUrl: xml?.valid ? xml.url : undefined, name };
  }
  if (raw.type === 'stalker') {
    const mac = str(raw.macAddress, 32);
    if (!/^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(mac)) return undefined;
    return { type: 'stalker', url: url.url, macAddress: mac, name };
  }
  return undefined;
}

function parseConnectionWithSource(raw: any): ConnectionWithSource {
  return {
    connection: parseConnection(raw?.connection ?? raw),
    source: parseProvisionedSource(raw?.source),
  };
}

// ---------- public API ----------

export async function previewInvitation(token: string, signal?: AbortSignal): Promise<InvitationPreview> {
  // POST keeps the token out of URLs/logs. This endpoint is read-only and never consumes the invitation.
  const json = await request({ method: 'POST', path: '/v1/invitations/preview', body: { token }, signal });
  return parseInvitationPreview(json);
}

export async function redeemInvitation(
  body: RedeemRequest,
  idempotencyKey: string,
  signal?: AbortSignal
): Promise<RedeemResponse> {
  const json = await request({
    method: 'POST',
    path: '/v1/invitations/redeem',
    body,
    idempotencyKey,
    signal,
  });
  const status = json?.status === 'active' ? 'active' : 'provisioning';
  const redemptionId = str(json?.redemptionId, 80);
  const connectionId = str(json?.connectionId, 80);
  if (!redemptionId || !connectionId) {
    throw new ProviderApiError('provider_unavailable', 'Unexpected response from server.');
  }
  return { redemptionId, connectionId, status };
}

export async function fetchConnection(id: string, signal?: AbortSignal): Promise<ConnectionWithSource> {
  const json = await request({ method: 'GET', path: `/v1/connections/${encodeURIComponent(id)}`, signal });
  return parseConnectionWithSource(json);
}

export async function disconnectConnection(id: string, signal?: AbortSignal): Promise<void> {
  await request({ method: 'POST', path: `/v1/connections/${encodeURIComponent(id)}/disconnect`, body: {}, signal });
}

export async function requestDataDeletion(signal?: AbortSignal): Promise<{ requestId: string }> {
  const json = await request({ method: 'POST', path: '/v1/installs/me/data-deletion', body: {}, signal });
  return { requestId: str(json?.requestId, 80) };
}
