// Air-Gapped ES256 (ECDSA P-256) Offline Pro License Verifier for RunnerBillGuard
// Zero outbound network calls, zero telemetry — SOC2 & enterprise FinOps safe.
import crypto from 'node:crypto';

export const PRODUCT_ID = 'runnerbill-guard';
export const TOKEN_PREFIX = 'RBGPRO-1.';

// Replaced deterministically by scripts/generate-pro-keys.mjs (PUBLIC KEY ONLY — safe for public repo)
export const EMBEDDED_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEyzNgSIbdiUZmOEgnb39kZqDVJz0B
5q6fzHx7hFJvOLN54i9V5aBDNe2OKJrI4jMtGQzdqM0EjCLmowmS/N2kPA==
-----END PUBLIC KEY-----`;

export const FREE_LIMITS = {
  maxWorkflows: 5,
  maxRepos: 1
};

function base64UrlToBuffer(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]+$/.test(str)) {
    throw new Error('Invalid base64url encoding');
  }
  const padLen = (4 - (str.length % 4)) % 4;
  const base64 = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(base64, 'base64');
}

/**
 * Verify an offline ES256 RunnerBillGuard Pro license token.
 * Token format: RBGPRO-1.<base64url-json-payload>.<base64url-ieee-p1363-sig>
 */
export function verifyLicenseKey(token, options = {}) {
  const publicKeyPem = options.publicKeyPem || EMBEDDED_PUBLIC_KEY_PEM;
  const repoOwner = (options.repoOwner || process.env.GITHUB_REPOSITORY_OWNER || '').toLowerCase();
  const now = options.now instanceof Date ? options.now : new Date();

  if (!token || typeof token !== 'string' || !token.trim()) {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: null,
      org: null,
      reason: 'No Pro license key provided — running Free Core tier (up to 5 workflows).'
    };
  }

  const trimmed = token.trim();
  if (!trimmed.startsWith(TOKEN_PREFIX)) {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: null,
      org: null,
      reason: 'Malformed license prefix (expected RBGPRO-1.<payload>.<signature>). Falling back to Free Core tier.'
    };
  }

  const body = trimmed.slice(TOKEN_PREFIX.length);
  const parts = body.split('.');
  if (parts.length !== 2) {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: null,
      org: null,
      reason: 'Malformed license structure. Falling back to Free Core tier.'
    };
  }

  const [payloadB64, sigB64] = parts;
  let payloadBuf;
  let sigBuf;
  try {
    payloadBuf = base64UrlToBuffer(payloadB64);
    sigBuf = base64UrlToBuffer(sigB64);
  } catch {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: null,
      org: null,
      reason: 'Invalid base64url license token. Falling back to Free Core tier.'
    };
  }

  if (!publicKeyPem.includes('BEGIN PUBLIC KEY') || publicKeyPem.length < 100) {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: null,
      org: null,
      reason: 'Public verification key not configured in build.'
    };
  }

  let verified = false;
  try {
    const signingInput = Buffer.from(`${TOKEN_PREFIX}${payloadB64}`, 'utf8');
    verified = crypto.verify(
      'sha256',
      signingInput,
      { key: publicKeyPem, dsaEncoding: 'ieee-p1363' },
      sigBuf
    );
  } catch {
    verified = false;
  }

  if (!verified) {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: null,
      org: null,
      reason: 'Cryptographic ES256 signature verification failed. Falling back to Free Core tier.'
    };
  }

  let payload;
  try {
    payload = JSON.parse(payloadBuf.toString('utf8'));
  } catch {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: null,
      org: null,
      reason: 'License payload JSON corrupted. Falling back to Free Core tier.'
    };
  }

  if (payload.product !== PRODUCT_ID) {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: payload.keyId || null,
      org: null,
      reason: `License product mismatch (${payload.product || 'unknown'}). Falling back to Free Core tier.`
    };
  }

  if (!['team', 'org', 'agency', 'pro'].includes(String(payload.tier || '').toLowerCase())) {
    return {
      valid: false,
      tier: 'free',
      isPro: false,
      keyId: payload.keyId || null,
      org: null,
      reason: 'Unsupported license tier. Falling back to Free Core tier.'
    };
  }

  if (payload.expiresAt) {
    const exp = new Date(payload.expiresAt);
    if (Number.isNaN(exp.getTime()) || now > exp) {
      return {
        valid: false,
        tier: 'free',
        isPro: false,
        keyId: payload.keyId || null,
        org: payload.org || null,
        reason: `License ${payload.keyId || ''} expired on ${payload.expiresAt}. Falling back to Free Core tier.`
      };
    }
  }

  if (payload.org && payload.org !== '*' && repoOwner) {
    const allowedOrgs = Array.isArray(payload.org)
      ? payload.org.map((o) => String(o).toLowerCase())
      : [String(payload.org).toLowerCase()];
    if (!allowedOrgs.includes(repoOwner)) {
      return {
        valid: false,
        tier: 'free',
        isPro: false,
        keyId: payload.keyId || null,
        org: payload.org,
        reason: `License ${payload.keyId || ''} is scoped to org "${allowedOrgs.join(', ')}", not "${repoOwner}".`
      };
    }
  }

  return {
    valid: true,
    tier: String(payload.tier).toLowerCase(),
    isPro: true,
    keyId: payload.keyId || 'PRO',
    org: payload.org || '*',
    issuedAt: payload.issuedAt || null,
    expiresAt: payload.expiresAt || null,
    reason: `Verified offline ES256 Pro license (${payload.tier}, keyId=${payload.keyId || 'PRO'}).`
  };
}
