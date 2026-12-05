import path from 'path';

export interface SafeBackupPathResult {
  ok: true;
  filePath: string;
  fileName: string;
}

export interface SafeBackupPathError {
  ok: false;
  error: string;
}

const DEFAULT_BACKUP_FILENAME = 'SiteFlow_Backup_2026-09-30_19-06.json';

/**
 * Resolves a requested backup filename strictly inside `baseDir`,
 * rejecting path traversal sequences, directory separators, and non-JSON files.
 */
export function resolveSafeBackupPath(
  baseDir: string,
  requestedName?: unknown
): SafeBackupPathResult | SafeBackupPathError {
  const raw =
    requestedName !== undefined && requestedName !== null && String(requestedName).trim() !== ''
      ? String(requestedName).trim()
      : DEFAULT_BACKUP_FILENAME;

  if (
    raw.includes('\0') ||
    raw.includes('/') ||
    raw.includes('\\') ||
    raw.includes('..') ||
    path.basename(raw) !== raw
  ) {
    return { ok: false, error: 'Invalid backup filename: path traversal is not allowed.' };
  }

  if (!/^[a-zA-Z0-9._-]+\.json$/i.test(raw)) {
    return { ok: false, error: 'Invalid backup filename: must be a plain .json filename.' };
  }

  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, raw);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return { ok: false, error: 'Invalid backup filename: target escapes backup directory.' };
  }

  return { ok: true, filePath: resolvedTarget, fileName: raw };
}

/**
 * Checks whether an HTTP Origin header is permitted by CORS policy.
 */
export function isAllowedCorsOrigin(
  origin: string | undefined,
  configuredOrigins: string[] = [],
  requestHost?: string
): boolean {
  if (!origin) return true; // Non-browser / same-origin requests without Origin header

  const trimmed = origin.trim();
  if (configuredOrigins.includes(trimmed)) return true;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const originHostWithPort = parsed.host.toLowerCase();

    if (requestHost) {
      const normalizedReqHost = requestHost.split(',')[0].trim().toLowerCase();
      if (
        normalizedReqHost &&
        originHostWithPort === normalizedReqHost &&
        (parsed.protocol === 'https:' ||
          host === 'localhost' ||
          host === '127.0.0.1')
      ) {
        return true;
      }
    }

    const vercelHosts = [
      process.env.VERCEL_URL,
      process.env.VERCEL_BRANCH_URL,
      process.env.VERCEL_PROJECT_PRODUCTION_URL,
    ]
      .filter((v): v is string => Boolean(v && v.trim()))
      .map((v) => v.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0]);

    if (parsed.protocol === 'https:' && vercelHosts.includes(host)) {
      return true;
    }

    if (host === 'localhost' || host === '127.0.0.1') {
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    }
    if (parsed.protocol === 'https:') {
      if (
        host === 'aistudio.google.com' ||
        host.endsWith('.aistudio.google.com') ||
        host.endsWith('.run.app') ||
        host.endsWith('.web.app') ||
        host.endsWith('.firebaseapp.com')
      ) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Validates that a URL points to a public HTTP(S) host and blocks loopback,
 * RFC1918 private networks, link-local metadata endpoints, and internal hostnames (SSRF guard).
 */
export function isValidPublicWebUrl(urlStr: string): boolean {
  if (!urlStr || typeof urlStr !== 'string') return false;
  const trimmed = urlStr.trim();
  if (!trimmed || trimmed.length > 2048) return false;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;

    const rawHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!rawHost) return false;

    // Block localhost and internal DNS suffixes
    if (
      rawHost === 'localhost' ||
      rawHost.endsWith('.localhost') ||
      rawHost.endsWith('.local') ||
      rawHost.endsWith('.internal') ||
      rawHost.endsWith('.localdomain') ||
      rawHost === 'metadata.google.internal'
    ) {
      return false;
    }

    // Block IPv6 loopback, link-local, unique-local, or IPv4-mapped addresses
    if (rawHost.includes(':')) {
      const normalizedV6 = rawHost.toLowerCase();
      if (
        normalizedV6 === '::1' ||
        normalizedV6 === '::' ||
        normalizedV6.startsWith('fe80:') ||
        normalizedV6.startsWith('fc') ||
        normalizedV6.startsWith('fd') ||
        normalizedV6.startsWith('::ffff:')
      ) {
        return false;
      }
      return true;
    }

    // Reject single-label hostnames and integer/hex IP representations (e.g., 2130706433, 0x7f000001)
    if (!rawHost.includes('.') || /^\d+$/.test(rawHost) || /^0x[0-9a-f]+$/i.test(rawHost)) {
      return false;
    }

    // Check IPv4 dotted quad against reserved/private/loopback/metadata CIDR blocks
    const ipv4Match = rawHost.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4Match) {
      const octets = ipv4Match.slice(1).map((n) => Number(n));
      if (octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) return false;
      const [a, b] = octets;

      if (a === 0) return false; // 0.0.0.0/8
      if (a === 10) return false; // 10.0.0.0/8
      if (a === 127) return false; // 127.0.0.0/8 loopback
      if (a === 169 && b === 254) return false; // 169.254.0.0/16 metadata/link-local
      if (a === 172 && b >= 16 && b <= 31) return false; // 172.16.0.0/12
      if (a === 192 && b === 168) return false; // 192.168.0.0/16
      if (a === 100 && b >= 64 && b <= 127) return false; // 100.64.0.0/10 CGNAT
      if (a >= 224) return false; // Multicast/reserved
    }

    return true;
  } catch {
    return false;
  }
}

export interface ManagedUserValidationInput {
  actor: { uid: string; role?: string; shopId?: string };
  body: {
    username?: unknown;
    password?: unknown;
    name?: unknown;
    role?: unknown;
    shopId?: unknown;
    status?: unknown;
    projects?: unknown;
  };
}

export interface ValidatedUserPayload {
  sanitizedUsername: string;
  email: string;
  password: string;
  name: string;
  role: string;
  shopId: string;
  status: 'ACTIVE' | 'INACTIVE';
  assignedProjects: string[];
}

const OWNER_ASSIGNABLE_ROLES = new Set(['OWNER', 'MANAGER', 'STAFF']);
const ADMIN_ASSIGNABLE_ROLES = new Set([
  'ADMIN',
  'OWNER',
  'MANAGER',
  'STAFF',
  'PROJECT_MANAGER',
  'SITE_SUPERVISOR',
  'STORE_KEEPER',
  'QUALITY_ENGINEER',
  'ACCOUNTANT',
]);

export function validateManagedUserCreateRequest(
  input: ManagedUserValidationInput
): { ok: true; data: ValidatedUserPayload } | { ok: false; status: number; error: string } {
  const actorRole = String(input.actor?.role || '').trim().toUpperCase();
  const actorShopId = String(input.actor?.shopId || '').trim();

  if (actorRole !== 'ADMIN' && actorRole !== 'OWNER') {
    return {
      ok: false,
      status: 403,
      error: 'Forbidden: Only Shop Owners or Platform Admins can provision team members.',
    };
  }

  const rawUsername = typeof input.body?.username === 'string' ? input.body.username : '';
  const sanitizedUsername = rawUsername.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (sanitizedUsername.length < 3 || sanitizedUsername.length > 40) {
    return {
      ok: false,
      status: 400,
      error: 'Username must be 3-40 characters using lowercase letters, numbers, or underscores.',
    };
  }

  const password = typeof input.body?.password === 'string' ? input.body.password : '';
  if (password.length < 8) {
    return {
      ok: false,
      status: 400,
      error: 'Password must be at least 8 characters long.',
    };
  }

  const name = typeof input.body?.name === 'string' ? input.body.name.trim() : '';
  if (!name || name.length > 120) {
    return {
      ok: false,
      status: 400,
      error: 'Full name is required (max 120 characters).',
    };
  }

  const requestedRole = String(input.body?.role || '').trim().toUpperCase();
  if (actorRole === 'OWNER') {
    if (!OWNER_ASSIGNABLE_ROLES.has(requestedRole)) {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: Shop Owners can only assign OWNER, MANAGER, or STAFF roles.',
      };
    }
    if (!actorShopId) {
      return {
        ok: false,
        status: 400,
        error: 'Bad Request: Owner account is missing shopId.',
      };
    }
    const requestedShopId =
      typeof input.body?.shopId === 'string' ? input.body.shopId.trim() : '';
    if (requestedShopId && requestedShopId !== actorShopId) {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: Cannot provision users into a different shop tenant.',
      };
    }
  } else if (!ADMIN_ASSIGNABLE_ROLES.has(requestedRole)) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid user role specified.',
    };
  }

  const resolvedShopId =
    actorRole === 'ADMIN'
      ? (typeof input.body?.shopId === 'string' && input.body.shopId.trim()
          ? input.body.shopId.trim()
          : actorShopId)
      : actorShopId;

  const rawStatus = String(input.body?.status || 'ACTIVE').trim().toUpperCase();
  const status: 'ACTIVE' | 'INACTIVE' = rawStatus === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';

  const assignedProjects = Array.isArray(input.body?.projects)
    ? input.body.projects.map((p) => String(p))
    : [];

  return {
    ok: true,
    data: {
      sanitizedUsername,
      email: `${sanitizedUsername}@system.local`,
      password,
      name,
      role: requestedRole,
      shopId: resolvedShopId,
      status,
      assignedProjects,
    },
  };
}

export function authorizePasswordResetRequest(
  actor: { uid: string; role?: string; shopId?: string },
  targetUserData: { role?: string; shopId?: string } | null,
  newPassword: unknown
): { ok: true; password: string } | { ok: false; status: number; error: string } {
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    return {
      ok: false,
      status: 400,
      error: 'New password must be at least 8 characters long.',
    };
  }

  const actorRole = String(actor?.role || '').trim().toUpperCase();
  if (actorRole !== 'ADMIN' && actorRole !== 'OWNER') {
    return {
      ok: false,
      status: 403,
      error: 'Forbidden: Only Shop Owners or Platform Admins can reset user passwords.',
    };
  }

  if (!targetUserData) {
    return {
      ok: false,
      status: 404,
      error: 'Target user profile not found.',
    };
  }

  if (actorRole === 'OWNER') {
    const actorShopId = String(actor?.shopId || '').trim();
    const targetShopId = String(targetUserData?.shopId || '').trim();
    const targetRole = String(targetUserData?.role || '').trim().toUpperCase();

    if (!actorShopId || targetShopId !== actorShopId) {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: Cannot reset password for a user outside your shop.',
      };
    }

    if (targetRole === 'ADMIN') {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: Shop Owners cannot modify Platform Admin accounts.',
      };
    }
  }

  return { ok: true, password: newPassword };
}
