-- TVmate OP provider platform: Cloudflare D1 reference schema (SQLite dialect).
-- Times are epoch milliseconds. IDs are random, prefix-tagged strings (e.g. prv_, inv_, red_, ent_, con_, ins_).
-- This is a starting point for the site/backend. The app only depends on the HTTP contract in docs/PROVIDER_PLATFORM.md.

PRAGMA foreign_keys = ON;

CREATE TABLE providers (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  legal_name       TEXT,
  logo_url         TEXT,               -- https only; shown in the app confirmation sheet
  website_url      TEXT,
  privacy_url      TEXT,
  status           TEXT NOT NULL CHECK (status IN ('pending','approved','suspended','rejected')),
  verification     TEXT NOT NULL DEFAULT 'unverified' CHECK (verification IN ('unverified','in_review','verified')),
  created_at       INTEGER NOT NULL,
  approved_at      INTEGER,
  suspended_at     INTEGER
);

CREATE TABLE provider_users (
  id               TEXT PRIMARY KEY,
  provider_id      TEXT NOT NULL REFERENCES providers(id),
  email            TEXT NOT NULL UNIQUE,
  role             TEXT NOT NULL CHECK (role IN ('owner','admin','billing','developer','support')),
  password_hash    TEXT,               -- or SSO subject; use a slow hash (argon2id/scrypt) or delegate to an IdP
  totp_secret_enc  TEXT,
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  created_at       INTEGER NOT NULL
);

-- Machine credentials for the provider's server-to-server calls. Store only a hash of the secret.
CREATE TABLE provider_api_keys (
  id               TEXT PRIMARY KEY,   -- public key id, safe to log
  provider_id      TEXT NOT NULL REFERENCES providers(id),
  environment      TEXT NOT NULL CHECK (environment IN ('development','production')),
  secret_hash      TEXT NOT NULL,
  scopes           TEXT NOT NULL,      -- space separated, e.g. 'invitations:write connections:read'
  created_at       INTEGER NOT NULL,
  expires_at       INTEGER,
  revoked_at       INTEGER,
  last_used_at     INTEGER
);

-- Where and how TVmate OP calls the provider.
CREATE TABLE provider_integrations (
  id               TEXT PRIMARY KEY,
  provider_id      TEXT NOT NULL REFERENCES providers(id),
  environment      TEXT NOT NULL CHECK (environment IN ('development','production')),
  adapter          TEXT NOT NULL,      -- adapter id, e.g. 'webhook-v1'
  webhook_url      TEXT NOT NULL,      -- https only
  signing_secret_ref TEXT NOT NULL,    -- name of a Workers secret / encrypted blob, never the secret itself
  status           TEXT NOT NULL DEFAULT 'unverified' CHECK (status IN ('unverified','verified','failing','disabled')),
  last_verified_at INTEGER,
  UNIQUE (provider_id, environment)
);

-- A licensed bundle of activations the provider has paid for.
CREATE TABLE entitlement_packages (
  id               TEXT PRIMARY KEY,
  provider_id      TEXT NOT NULL REFERENCES providers(id),
  type             TEXT NOT NULL,      -- 'provider_account','provider_subscription','provider_feature','trial','tvmate_premium','custom'
  label            TEXT NOT NULL,
  summary          TEXT,
  duration_days    INTEGER,            -- NULL = no fixed term
  policy_tags      TEXT,               -- e.g. 'play_billing_restricted'; keeps store-policy treatment configurable
  active           INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE license_allocations (
  id               TEXT PRIMARY KEY,
  provider_id      TEXT NOT NULL REFERENCES providers(id),
  package_id       TEXT NOT NULL REFERENCES entitlement_packages(id),
  total            INTEGER NOT NULL CHECK (total >= 0),
  used             INTEGER NOT NULL DEFAULT 0 CHECK (used >= 0),
  valid_from       INTEGER NOT NULL,
  valid_until      INTEGER,
  CHECK (used <= total)               -- the database itself refuses over-allocation
);

CREATE TABLE invitations (
  id               TEXT PRIMARY KEY,
  provider_id      TEXT NOT NULL REFERENCES providers(id),
  package_id       TEXT NOT NULL REFERENCES entitlement_packages(id),
  allocation_id    TEXT NOT NULL REFERENCES license_allocations(id),
  token_hash       TEXT NOT NULL UNIQUE,  -- SHA-256 (or HMAC-SHA-256 with a server pepper) of the token. Plaintext is never stored.
  status           TEXT NOT NULL CHECK (status IN ('created','active','redeemed','expired','revoked','provisioning','provisioning_failed')),
  customer_ref     TEXT,                  -- provider's own reference; opaque to us
  created_by       TEXT NOT NULL REFERENCES provider_users(id),
  created_at       INTEGER NOT NULL,
  expires_at       INTEGER NOT NULL,
  redeemed_at      INTEGER,
  revoked_at       INTEGER
);
CREATE INDEX idx_invitations_provider ON invitations(provider_id, created_at DESC);

CREATE TABLE installs (
  id               TEXT PRIMARY KEY,      -- ins_...
  public_key_jwk   TEXT NOT NULL,         -- ECDSA P-256 public key registered by the app
  platform         TEXT,
  app_version      TEXT,
  created_at       INTEGER NOT NULL,
  deleted_at       INTEGER
);

CREATE TABLE redemptions (
  id               TEXT PRIMARY KEY,
  invitation_id    TEXT NOT NULL UNIQUE REFERENCES invitations(id),  -- UNIQUE: at most one redemption per token, ever
  provider_id      TEXT NOT NULL REFERENCES providers(id),
  install_id       TEXT NOT NULL REFERENCES installs(id),
  idempotency_key  TEXT NOT NULL,
  consent_version  TEXT NOT NULL,
  consent_fields   TEXT NOT NULL,         -- JSON array of field ids the user agreed to share
  created_at       INTEGER NOT NULL,
  UNIQUE (install_id, idempotency_key)
);

CREATE TABLE connections (
  id               TEXT PRIMARY KEY,      -- con_...
  redemption_id    TEXT NOT NULL UNIQUE REFERENCES redemptions(id),
  provider_id      TEXT NOT NULL REFERENCES providers(id),
  install_id       TEXT NOT NULL REFERENCES installs(id),
  status           TEXT NOT NULL CHECK (status IN ('provisioning','active','suspended','revoked','expired','failed')),
  provider_account_ref TEXT,              -- the provider's id for this customer account
  source_config_enc TEXT,                 -- encrypted service config returned by the provider (see below)
  failure_reference TEXT,
  connected_at     INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
);

CREATE TABLE entitlements (
  id               TEXT PRIMARY KEY,      -- ent_...
  connection_id    TEXT NOT NULL REFERENCES connections(id),
  provider_id      TEXT NOT NULL REFERENCES providers(id),
  package_id       TEXT NOT NULL REFERENCES entitlement_packages(id),
  type             TEXT NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('pending','active','suspended','revoked','expired')),
  starts_at        INTEGER NOT NULL,
  expires_at       INTEGER,
  revoked_at       INTEGER
);

-- Outbound events to providers and inbound callbacks from them. event_id is the replay-protection key.
CREATE TABLE webhook_events (
  id               TEXT PRIMARY KEY,
  provider_id      TEXT NOT NULL REFERENCES providers(id),
  direction        TEXT NOT NULL CHECK (direction IN ('outbound','inbound')),
  event_id         TEXT NOT NULL,
  type             TEXT NOT NULL,
  payload_json     TEXT NOT NULL,         -- no credentials, no full stream URLs
  status           TEXT NOT NULL CHECK (status IN ('pending','delivered','failed','rejected')),
  attempts         INTEGER NOT NULL DEFAULT 0,
  next_attempt_at  INTEGER,
  created_at       INTEGER NOT NULL,
  UNIQUE (provider_id, direction, event_id)
);

CREATE TABLE audit_log (
  id               TEXT PRIMARY KEY,
  at               INTEGER NOT NULL,
  actor_type       TEXT NOT NULL CHECK (actor_type IN ('provider_user','provider_api_key','admin','system','install')),
  actor_id         TEXT,
  provider_id      TEXT,
  action           TEXT NOT NULL,         -- e.g. 'invitation.create', 'invitation.revoke', 'apikey.rotate', 'provider.suspend'
  target_type      TEXT,
  target_id        TEXT,
  ip_hash          TEXT,                  -- salted hash, not the raw address
  detail_json      TEXT                   -- never tokens, passwords or credentials
);
CREATE INDEX idx_audit_provider ON audit_log(provider_id, at DESC);

CREATE TABLE billing_records (
  id               TEXT PRIMARY KEY,
  provider_id      TEXT NOT NULL REFERENCES providers(id),
  kind             TEXT NOT NULL CHECK (kind IN ('allocation_purchase','invoice','credit','adjustment')),
  allocation_id    TEXT REFERENCES license_allocations(id),
  amount_minor     INTEGER,
  currency         TEXT,
  external_ref     TEXT,                  -- invoice / payment-processor id; B2B billing is separate from consumer purchases
  at               INTEGER NOT NULL
);
