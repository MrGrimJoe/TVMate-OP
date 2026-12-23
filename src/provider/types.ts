/**
 * Wire types for the optional TVmate OP provider integration.
 * The backend is the only authority on validity; nothing here decides whether a token is good.
 */

export type InvitationErrorCode =
  | 'invitation_expired'
  | 'invitation_used'
  | 'invitation_revoked'
  | 'invitation_invalid'
  | 'provider_unavailable'
  | 'provisioning_in_progress'
  | 'provisioning_failed'
  | 'rate_limited'
  | 'disclosure_changed'
  | 'not_configured'
  | 'unsupported_request'
  | 'network';

export const INVITATION_ERROR_COPY: Record<InvitationErrorCode, { title: string; body: string }> = {
  invitation_expired: {
    title: 'Invitation expired',
    body: 'This invitation is no longer valid. Ask your provider to send a new one.',
  },
  invitation_used: {
    title: 'Invitation already used',
    body: 'This invitation has already been redeemed and cannot be used again.',
  },
  invitation_revoked: {
    title: 'Invitation revoked',
    body: 'The provider cancelled this invitation. Contact them if you think this is a mistake.',
  },
  invitation_invalid: {
    title: 'Invitation not recognised',
    body: 'We could not find this invitation. Check the link and try again.',
  },
  provider_unavailable: {
    title: 'Provider temporarily unavailable',
    body: 'The provider could not be reached right now. Your invitation is unused, so you can try again in a few minutes.',
  },
  provisioning_in_progress: {
    title: 'Setting up your account',
    body: 'The provider is still preparing your account. This can take a minute.',
  },
  provisioning_failed: {
    title: 'Account setup failed',
    body: 'The provider could not finish setting up your account. Contact the provider with the reference shown below.',
  },
  rate_limited: {
    title: 'Too many attempts',
    body: 'Please wait a moment before trying again.',
  },
  disclosure_changed: {
    title: 'Invitation terms changed',
    body: 'The provider updated what this invitation shares. Review it again before accepting. Nothing was shared or used.',
  },
  not_configured: {
    title: 'Not available in this build',
    body: 'Provider invitations are not enabled for this installation of TVmate OP. The media player works as normal.',
  },
  unsupported_request: {
    title: 'Update required',
    body: 'This invitation needs a newer version of TVmate OP.',
  },
  network: {
    title: 'No connection',
    body: 'Could not reach TVmate OP. Check your connection and try again. Your invitation has not been used.',
  },
};

/** Personal data fields this app version knows how to supply. Anything else makes the invitation unsupported. */
export type SharedFieldId = 'install_reference' | 'email' | 'phone';

export interface DataSharingField {
  field: SharedFieldId;
  label: string;
  description: string;
  /** Required fields cannot be declined while keeping the invitation. */
  required: boolean;
}

export interface InvitationEntitlement {
  type: string;
  label: string;
  summary: string;
  durationDays?: number;
}

export interface InvitationPreview {
  provider: {
    id: string;
    name: string;
    logoUrl?: string;
    websiteUrl?: string;
  };
  title: string;
  description: string;
  entitlement: InvitationEntitlement;
  /** Epoch ms after which the invitation can no longer be accepted. */
  expiresAt: number;
  dataSharing: {
    fields: DataSharingField[];
    purpose: string;
    privacyPolicyUrl?: string;
    /** Version of the disclosure text; sent back with the consent record. */
    version: string;
  };
}

export type ConnectionStatus =
  | 'provisioning'
  | 'active'
  | 'suspended'
  | 'revoked'
  | 'expired'
  | 'failed';

export interface ProviderEntitlementInfo {
  id: string;
  type: string;
  label: string;
  startsAt: number;
  expiresAt?: number;
}

export interface ProviderConnection {
  id: string;
  providerId: string;
  providerName: string;
  providerLogoUrl?: string;
  status: ConnectionStatus;
  entitlement: ProviderEntitlementInfo;
  /** Support reference shown to the user when something fails. */
  reference?: string;
  connectedAt: number;
  updatedAt: number;
}

/** Service configuration returned by the provider through the TVmate OP backend. Never persisted outside the source/vault. */
export type ProvisionedSource =
  | { type: 'xtream'; url: string; username: string; password: string; name?: string }
  | { type: 'm3u'; url: string; xmltvUrl?: string; name?: string }
  | { type: 'stalker'; url: string; macAddress: string; name?: string };

export interface ConnectionWithSource {
  connection: ProviderConnection;
  source?: ProvisionedSource;
}

export interface RedeemRequest {
  token: string;
  contact?: { email?: string; phone?: string };
  sharedFields: SharedFieldId[];
  disclosureVersion: string;
}

export interface RedeemResponse {
  redemptionId: string;
  connectionId: string;
  status: 'provisioning' | 'active';
}
