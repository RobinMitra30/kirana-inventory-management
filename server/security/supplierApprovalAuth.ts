export interface VerifiedApproverContext {
  uid: string;
  email?: string;
  shopId: string;
  role: 'OWNER' | 'MANAGER' | 'ADMIN';
  name: string;
}

export interface SupplierApprovalAuthDeps {
  isAdminReady: () => boolean;
  verifyIdToken: (token: string) => Promise<{ uid: string; email?: string }>;
  getUserDoc: (uid: string) => Promise<Record<string, any> | null>;
  getMembershipDoc: (shopId: string, uid: string) => Promise<Record<string, any> | null>;
}

export type AuthorizeSupplierApprovalResult =
  | { ok: true; actor: VerifiedApproverContext; targetShopId: string }
  | { ok: false; status: number; error: string };

const ALLOWED_APPROVER_ROLES = new Set(['OWNER', 'MANAGER', 'ADMIN']);

export async function authorizeSupplierMappingApproval(
  authHeader: string | undefined,
  body: Record<string, any> | null | undefined,
  deps: SupplierApprovalAuthDeps
): Promise<AuthorizeSupplierApprovalResult> {
  if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'Unauthorized: Missing or invalid authentication token.' };
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return { ok: false, status: 401, error: 'Unauthorized: Missing authentication token.' };
  }

  if (!deps.isAdminReady()) {
    return {
      ok: false,
      status: 503,
      error: 'Service unavailable: server-side authentication and supplier approval persistence are not configured.',
    };
  }

  let verifiedUser: { uid: string; email?: string };
  try {
    verifiedUser = await deps.verifyIdToken(token);
  } catch {
    return { ok: false, status: 401, error: 'Unauthorized: Invalid or expired authentication token.' };
  }

  if (!verifiedUser?.uid) {
    return { ok: false, status: 401, error: 'Unauthorized: Invalid authentication token.' };
  }

  const userData = await deps.getUserDoc(verifiedUser.uid);
  if (!userData) {
    return { ok: false, status: 403, error: 'Forbidden: User profile not found.' };
  }

  if (String(userData.status || '').toUpperCase() !== 'ACTIVE') {
    return { ok: false, status: 403, error: 'Forbidden: User account is not active.' };
  }

  const userRole = String(userData.role || '').toUpperCase();
  if (!ALLOWED_APPROVER_ROLES.has(userRole)) {
    return {
      ok: false,
      status: 403,
      error: 'Forbidden: Only Shop Owners and Managers can approve supplier mappings.',
    };
  }

  const userShopId = typeof userData.shopId === 'string' ? userData.shopId.trim() : '';
  const requestedShopId = typeof body?.shopId === 'string' ? body.shopId.trim() : '';

  if (userRole !== 'ADMIN') {
    if (!userShopId) {
      return { ok: false, status: 403, error: 'Forbidden: User is not assigned to an active shop.' };
    }
    if (requestedShopId && requestedShopId !== userShopId) {
      return { ok: false, status: 403, error: 'Forbidden: Cross-shop access denied.' };
    }
  }

  const targetShopId = userRole === 'ADMIN' ? (requestedShopId || userShopId) : userShopId;
  if (!targetShopId) {
    return { ok: false, status: 400, error: 'Bad Request: A valid shopId is required.' };
  }

  if (userRole !== 'ADMIN') {
    const membership = await deps.getMembershipDoc(targetShopId, verifiedUser.uid);
    if (!membership) {
      return { ok: false, status: 403, error: 'Forbidden: Active shop membership record not found.' };
    }

    const membershipStatus = String(membership.status || '').toUpperCase();
    const membershipRole = String(membership.role || '').toUpperCase();
    const membershipUid = typeof membership.uid === 'string' ? membership.uid.trim() : '';
    const membershipShopId = typeof membership.shopId === 'string' ? membership.shopId.trim() : '';

    if (
      membershipStatus !== 'ACTIVE' ||
      membershipUid !== verifiedUser.uid ||
      membershipShopId !== targetShopId ||
      !ALLOWED_APPROVER_ROLES.has(membershipRole)
    ) {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: Active OWNER or MANAGER shop membership is required.',
      };
    }
  }

  return {
    ok: true,
    targetShopId,
    actor: {
      uid: verifiedUser.uid,
      email: verifiedUser.email,
      shopId: targetShopId,
      role: userRole as 'OWNER' | 'MANAGER' | 'ADMIN',
      name: String(userData.name || userData.username || verifiedUser.email || 'Manager/Owner'),
    },
  };
}

export function sanitizeSupplierApprovalError(err: unknown): { status: number; error: string } {
  const message = err instanceof Error ? err.message : String(err || '');
  if (message.includes('Cross-shop access denied') || message.includes('Forbidden') || message.includes('Only Shop Owners and Managers')) {
    return { status: 403, error: message };
  }
  if (message.includes('Invalid') || message.includes('required') || message.includes('must be')) {
    return { status: 400, error: message };
  }
  return { status: 500, error: 'Failed to approve supplier mapping due to an internal persistence error.' };
}
