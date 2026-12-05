import { auth } from '@/lib/firebase';
import {
  StructuredSupplierCandidate,
  SupplierResearchTrace,
  SupplierMappingApprovalPayload,
  SupplierVerificationCategory,
  FieldVerificationStatus
} from '@/types';

export interface ResearchSuppliersParams {
  shopId: string;
  productId?: string;
  productName: string;
  brand?: string;
  sku?: string;
  category?: string;
  uom?: string;
  packSize?: number;
  location?: string;
  forceFresh?: boolean;
}

export interface ResearchSuppliersResponse {
  success: boolean;
  isConfigured: boolean;
  trace: SupplierResearchTrace;
  candidates: StructuredSupplierCandidate[];
  error?: string;
  message?: string;
  isCached?: boolean;
}

export interface ApproveMappingResponse {
  success: boolean;
  supplierId: string;
  mappingId: string;
  isIdempotentReplay?: boolean;
  message: string;
}

/**
 * Gets the current user's Firebase ID token for authenticated server API calls.
 */
async function getAuthToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('User is not authenticated. Please log in.');
  }
  return await user.getIdToken();
}

/**
 * Generates a collision-resistant idempotency key for mapping approvals.
 */
export function generateIdempotencyKey(prefix: string = 'appr'): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).substring(2, 9);
  return `${prefix}_${ts}_${rand}`;
}

export const SupplierIntelligenceService = {
  /**
   * Checks the status and availability of the Olostep module on the server
   */
  getStatus: async (): Promise<{
    isConfigured: boolean;
    service: string;
    unreachable?: boolean;
    statusCode?: number;
  }> => {
    try {
      const res = await fetch('/api/supplier-intelligence/status');
      if (!res.ok) {
        return {
          isConfigured: false,
          service: 'Olostep Live Web Data',
          unreachable: true,
          statusCode: res.status
        };
      }
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        return {
          isConfigured: false,
          service: 'Olostep Live Web Data',
          unreachable: true,
          statusCode: res.status
        };
      }
      const data = await res.json();
      if (typeof data?.isConfigured !== 'boolean') {
        return {
          isConfigured: false,
          service: 'Olostep Live Web Data',
          unreachable: true,
          statusCode: res.status
        };
      }
      return data;
    } catch {
      return {
        isConfigured: false,
        service: 'Olostep Live Web Data',
        unreachable: true
      };
    }
  },

  /**
   * Researches live public suppliers and distributors for a given catalog product
   */
  researchSuppliers: async (params: ResearchSuppliersParams): Promise<ResearchSuppliersResponse> => {
    const token = await getAuthToken();
    const res = await fetch('/api/supplier-intelligence/research', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(params)
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.message || data?.error || `Research failed with status ${res.status}`);
    }
    return data;
  },

  /**
   * Scrapes an individual source URL for deep inspection
   */
  scrapeSource: async (url: string, shopId: string): Promise<{ success: boolean; data?: any; error?: string }> => {
    const token = await getAuthToken();
    const res = await fetch('/api/supplier-intelligence/scrape', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ url, shopId })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.message || data?.error || `Scrape failed with status ${res.status}`);
    }
    return data;
  },

  /**
   * Retrieves recent research activity traces for the shop (observability & demo)
   */
  getRecentTraces: async (shopId: string): Promise<SupplierResearchTrace[]> => {
    const token = await getAuthToken();
    const res = await fetch(`/api/supplier-intelligence/trace?shopId=${encodeURIComponent(shopId)}`, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return [];
    }
    return Array.isArray(data?.traces) ? data.traces : [];
  },

  /**
   * Submits a human-reviewed and verified supplier mapping for approval and persistence.
   * Includes idempotencyKey to prevent duplicate submissions.
   */
  approveMapping: async (payload: SupplierMappingApprovalPayload): Promise<ApproveMappingResponse> => {
    const token = await getAuthToken();
    const res = await fetch('/api/supplier-intelligence/approve-mapping', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.message || data?.error || `Approval failed with status ${res.status}`);
    }
    return data;
  }
};
