export const ALLOWED_INVOICE_DATA_MIMES = new Set<string>([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

export type SafeInvoiceUrlValidation =
  | {
      ok: true;
      kind: 'data';
      mimeType: string;
      base64Data: string;
      normalizedUrl: string;
      isPdf: boolean;
    }
  | {
      ok: true;
      kind: 'https';
      mimeType: string;
      normalizedUrl: string;
      isPdf: boolean;
    }
  | {
      ok: false;
      reason: string;
    };

const DATA_URL_BASE64_REGEX = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i;

export function sanitizeAttachmentFileName(
  fileName: unknown,
  fallback: string = 'vendor-invoice'
): string {
  if (typeof fileName !== 'string') return fallback;
  const cleaned = fileName
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}

export function validateInvoiceAttachmentUrl(
  rawUrl: unknown,
  declaredFileType?: string,
  declaredFileName?: string
): SafeInvoiceUrlValidation {
  if (typeof rawUrl !== 'string') {
    return { ok: false, reason: 'Attachment URL is missing or invalid.' };
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, reason: 'Attachment URL is empty.' };
  }

  // Block control characters or raw HTML/script markers immediately
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return { ok: false, reason: 'Attachment URL contains invalid control characters.' };
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:') ||
    lower.startsWith('about:') ||
    lower.startsWith('blob:')
  ) {
    return { ok: false, reason: 'Unsupported or unsafe URL scheme blocked.' };
  }

  if (lower.startsWith('data:')) {
    const match = trimmed.match(DATA_URL_BASE64_REGEX);
    if (!match) {
      return {
        ok: false,
        reason: 'Only base64-encoded PDF or raster image data URLs are permitted.',
      };
    }

    const mimeType = match[1].toLowerCase();
    const base64Data = match[2].replace(/\s+/g, '');

    if (!ALLOWED_INVOICE_DATA_MIMES.has(mimeType)) {
      return {
        ok: false,
        reason: `Disallowed attachment MIME type "${mimeType}". Only PDF, PNG, JPEG, WEBP, or GIF are permitted.`,
      };
    }

    if (!base64Data || base64Data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64Data)) {
      return { ok: false, reason: 'Attachment contains malformed base64 payload.' };
    }

    const normalizedMime = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType;
    return {
      ok: true,
      kind: 'data',
      mimeType: normalizedMime,
      base64Data,
      normalizedUrl: `data:${normalizedMime};base64,${base64Data}`,
      isPdf: normalizedMime === 'application/pdf',
    };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return {
        ok: false,
        reason: `Unsupported URL protocol "${parsed.protocol}". Only HTTPS attachment URLs are permitted.`,
      };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, reason: 'Embedded credentials in attachment URL are not permitted.' };
    }

    const pathLower = parsed.pathname.toLowerCase();
    const isPdf =
      pathLower.endsWith('.pdf') ||
      String(declaredFileType || '').toLowerCase().includes('pdf') ||
      String(declaredFileName || '').toLowerCase().endsWith('.pdf');

    return {
      ok: true,
      kind: 'https',
      mimeType: isPdf ? 'application/pdf' : 'image/*',
      normalizedUrl: parsed.toString(),
      isPdf,
    };
  } catch {
    return { ok: false, reason: 'Attachment URL is malformed.' };
  }
}

export function createBlobFromValidatedDataUrl(
  validation: Extract<SafeInvoiceUrlValidation, { ok: true; kind: 'data' }>
): Blob {
  const binary = atob(validation.base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: validation.mimeType });
}
