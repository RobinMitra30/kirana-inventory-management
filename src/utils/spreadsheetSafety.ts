import * as XLSX from 'xlsx';

export const MAX_SPREADSHEET_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_SPREADSHEET_SHEETS = 10;
export const MAX_SPREADSHEET_ROWS = 1000;
export const MAX_SPREADSHEET_COLS = 50;
export const WORKER_PARSE_TIMEOUT_MS = 8000;

export const ALLOWED_SPREADSHEET_EXTENSIONS = new Set(['.xlsx', '.xls', '.csv']);

const BLOCKED_MIME_PREFIXES = [
  'text/html',
  'application/javascript',
  'text/javascript',
  'application/xhtml',
  'image/',
  'audio/',
  'video/',
  'application/pdf',
  'application/x-msdownload',
  'application/x-sh',
];

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function getFileExtension(fileName: string): string {
  const lower = String(fileName || '').trim().toLowerCase();
  const lastDot = lower.lastIndexOf('.');
  return lastDot >= 0 ? lower.slice(lastDot) : '';
}

export function validateSpreadsheetFile(file: {
  name: string;
  size: number;
  type?: string;
}): { ok: true; extension: string } | { ok: false; error: string } {
  const extension = getFileExtension(file.name);
  if (!ALLOWED_SPREADSHEET_EXTENSIONS.has(extension)) {
    return {
      ok: false,
      error: `Unsupported file format "${extension || 'unknown'}". Only .xlsx, .xls, and .csv files are permitted.`,
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      ok: false,
      error: 'Uploaded spreadsheet file is empty (0 bytes).',
    };
  }

  if (file.size > MAX_SPREADSHEET_FILE_BYTES) {
    return {
      ok: false,
      error: `File size (${(file.size / (1024 * 1024)).toFixed(2)} MB) exceeds the 5 MB limit.`,
    };
  }

  const mime = String(file.type || '').trim().toLowerCase();
  if (mime) {
    if (BLOCKED_MIME_PREFIXES.some((prefix) => mime.startsWith(prefix))) {
      return {
        ok: false,
        error: `Unsupported file MIME type "${mime}". Please upload a valid Excel or CSV spreadsheet.`,
      };
    }
  }

  return { ok: true, extension };
}

export function validateSpreadsheetBufferSignature(
  buffer: ArrayBuffer,
  extension: string
): { ok: true } | { ok: false; error: string } {
  if (!buffer || buffer.byteLength <= 0) {
    return { ok: false, error: 'Uploaded file contains no readable bytes.' };
  }
  if (buffer.byteLength > MAX_SPREADSHEET_FILE_BYTES) {
    return { ok: false, error: 'File payload exceeds the 5 MB maximum limit.' };
  }

  const bytes = new Uint8Array(buffer);
  const ext = extension.toLowerCase();

  if (ext === '.xlsx') {
    const isZip =
      bytes.length >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06));
    if (!isZip) {
      return {
        ok: false,
        error: 'Invalid .xlsx file signature. The file does not appear to be a valid Excel OpenXML workbook.',
      };
    }
    return { ok: true };
  }

  if (ext === '.xls') {
    const isOle2 =
      bytes.length >= 8 &&
      bytes[0] === 0xd0 &&
      bytes[1] === 0xcf &&
      bytes[2] === 0x11 &&
      bytes[3] === 0xe0;
    if (!isOle2) {
      return {
        ok: false,
        error: 'Invalid .xls file signature. The file does not appear to be a valid binary Excel workbook.',
      };
    }
    return { ok: true };
  }

  if (ext === '.csv') {
    // Reject obvious binary/executable/ZIP/PDF headers or NUL bytes in CSV
    const checkLen = Math.min(bytes.length, 4096);
    for (let i = 0; i < checkLen; i++) {
      if (bytes[i] === 0x00) {
        return { ok: false, error: 'CSV file appears to contain binary NUL bytes and was rejected.' };
      }
    }
    if (
      (bytes[0] === 0x50 && bytes[1] === 0x4b) || // PK zip
      (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) || // %PDF
      (bytes[0] === 0x4d && bytes[1] === 0x5a) // MZ exe
    ) {
      return { ok: false, error: 'Binary file disguised with a .csv extension was rejected.' };
    }
    const headText = new TextDecoder('utf-8', { fatal: false })
      .decode(bytes.subarray(0, Math.min(bytes.length, 512)))
      .trimStart()
      .toLowerCase();
    if (headText.startsWith('<!doctype html') || headText.startsWith('<html') || headText.startsWith('<script')) {
      return { ok: false, error: 'HTML/script content disguised as CSV was rejected.' };
    }
    return { ok: true };
  }

  return { ok: false, error: `Unsupported spreadsheet extension "${ext}".` };
}

export function sanitizeSpreadsheetCell(value: unknown): unknown {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  }
  return String(value);
}

export function sanitizeSpreadsheetObjectRow(row: Record<string, unknown>): Record<string, unknown> {
  const safeRow: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(row || {})) {
    const cleanKey = String(key).trim();
    if (!cleanKey || DANGEROUS_KEYS.has(cleanKey)) continue;
    safeRow[cleanKey] = sanitizeSpreadsheetCell(val);
  }
  return safeRow;
}

export function inspectWorksheetBounds(
  ws: XLSX.WorkSheet,
  sheetName: string,
  options?: { maxRows?: number; maxCols?: number }
): { ok: true; rowCount: number; colCount: number } | { ok: false; error: string } {
  const maxRows = options?.maxRows ?? MAX_SPREADSHEET_ROWS + 25;
  const maxCols = options?.maxCols ?? MAX_SPREADSHEET_COLS;

  const ref = ws?.['!ref'];
  if (!ref || typeof ref !== 'string') {
    return { ok: true, rowCount: 0, colCount: 0 };
  }

  let range: XLSX.Range;
  try {
    range = XLSX.utils.decode_range(ref);
  } catch {
    return { ok: false, error: `Worksheet "${sheetName}" has a malformed cell range reference.` };
  }

  const rowCount = range.e.r - range.s.r + 1;
  const colCount = range.e.c - range.s.c + 1;

  if (rowCount < 0 || colCount < 0) {
    return { ok: false, error: `Worksheet "${sheetName}" contains an invalid cell range.` };
  }

  if (colCount > maxCols) {
    return {
      ok: false,
      error: `Worksheet "${sheetName}" has ${colCount} columns, exceeding the maximum allowed ${maxCols} columns.`,
    };
  }

  if (rowCount > maxRows) {
    return {
      ok: false,
      error: `Worksheet "${sheetName}" spans ${rowCount} rows, exceeding the maximum allowed ${maxRows} rows.`,
    };
  }

  return { ok: true, rowCount, colCount };
}

export interface SafeParsedWorkbookPayload {
  sheetNames: string[];
  sheets2D: Record<string, unknown[][]>;
  sheetsObjects: Record<string, Record<string, unknown>[]>;
}

export function parseWorkbookSafelyFromBytes(
  buffer: ArrayBuffer,
  extension: string,
  options?: {
    maxSheets?: number;
    maxRows?: number;
    maxCols?: number;
  }
): SafeParsedWorkbookPayload {
  const sig = validateSpreadsheetBufferSignature(buffer, extension);
  if ('error' in sig) {
    throw new Error(sig.error);
  }

  const maxSheets = options?.maxSheets ?? MAX_SPREADSHEET_SHEETS;
  const maxRows = options?.maxRows ?? MAX_SPREADSHEET_ROWS;
  const maxCols = options?.maxCols ?? MAX_SPREADSHEET_COLS;
  // Allow modest header/banner slack for multi-row template headers while failing fast on huge sheets
  const hardSheetRowBound = maxRows + 25;

  const wb = XLSX.read(new Uint8Array(buffer), {
    type: 'array',
    cellHTML: false,
    cellFormula: false,
    cellStyles: false,
    cellNF: false,
    bookVBA: false,
    sheetRows: hardSheetRowBound + 1,
  });

  const sheetNames = Array.isArray(wb.SheetNames) ? wb.SheetNames.slice() : [];
  if (sheetNames.length === 0) {
    throw new Error('The uploaded workbook contains no worksheets.');
  }
  if (sheetNames.length > maxSheets) {
    throw new Error(`Workbook contains ${sheetNames.length} worksheets, exceeding the maximum allowed ${maxSheets}.`);
  }

  const sheets2D: Record<string, unknown[][]> = {};
  const sheetsObjects: Record<string, Record<string, unknown>[]> = {};

  for (const name of sheetNames) {
    if (DANGEROUS_KEYS.has(name)) {
      throw new Error(`Worksheet name "${name}" is not permitted.`);
    }
    const ws = wb.Sheets[name];
    if (!ws) continue;

    const bounds = inspectWorksheetBounds(ws, name, {
      maxRows: hardSheetRowBound,
      maxCols,
    });
    if ('error' in bounds) {
      throw new Error(bounds.error);
    }

    const raw2D = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: true,
    });
    sheets2D[name] = raw2D.map((row) =>
      Array.isArray(row) ? row.map((cell) => sanitizeSpreadsheetCell(cell)) : []
    );

    const rawObjs = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
      defval: '',
    });
    if (rawObjs.length > hardSheetRowBound) {
      throw new Error(
        `Worksheet "${name}" contains ${rawObjs.length} rows, exceeding the maximum limit of ${maxRows} data rows.`
      );
    }
    sheetsObjects[name] = rawObjs.map((r) => sanitizeSpreadsheetObjectRow(r));
  }

  return {
    sheetNames,
    sheets2D,
    sheetsObjects,
  };
}

export async function parseSpreadsheetWithWorkerTimeout(
  buffer: ArrayBuffer,
  extension: string,
  options?: {
    maxSheets?: number;
    maxRows?: number;
    maxCols?: number;
    timeoutMs?: number;
  }
): Promise<SafeParsedWorkbookPayload> {
  const sig = validateSpreadsheetBufferSignature(buffer, extension);
  if ('error' in sig) {
    throw new Error(sig.error);
  }

  if (typeof Worker === 'undefined') {
    return parseWorkbookSafelyFromBytes(buffer, extension, options);
  }

  const timeoutMs = options?.timeoutMs ?? WORKER_PARSE_TIMEOUT_MS;
  const workerBuffer = buffer.slice(0);

  return await new Promise<SafeParsedWorkbookPayload>((resolve, reject) => {
    let settled = false;
    let worker: Worker;

    try {
      worker = new Worker(new URL('../workers/xlsxParseWorker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      // Fallback safely to bounded synchronous parsing if Worker instantiation is unavailable
      try {
        resolve(parseWorkbookSafelyFromBytes(buffer, extension, options));
      } catch (err) {
        reject(err);
      }
      return;
    }

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      worker.terminate();
      reject(new Error('Spreadsheet parsing timed out. The file may be malformed or overly complex.'));
    }, timeoutMs);

    worker.onmessage = (evt: MessageEvent<{ ok: true; payload: SafeParsedWorkbookPayload } | { ok: false; error: string }>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      if (evt.data && 'payload' in evt.data && evt.data.ok) {
        resolve(evt.data.payload);
      } else {
        const errMsg = evt.data && 'error' in evt.data ? evt.data.error : undefined;
        reject(new Error(errMsg || 'Failed to parse spreadsheet safely.'));
      }
    };

    worker.onerror = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      reject(new Error(err?.message || 'Spreadsheet parser worker encountered an error.'));
    };

    worker.postMessage(
      {
        buffer: workerBuffer,
        extension,
        options: {
          maxSheets: options?.maxSheets ?? MAX_SPREADSHEET_SHEETS,
          maxRows: options?.maxRows ?? MAX_SPREADSHEET_ROWS,
          maxCols: options?.maxCols ?? MAX_SPREADSHEET_COLS,
        },
      },
      [workerBuffer]
    );
  });
}

export function rebuildSanitizedWorkbook(payload: SafeParsedWorkbookPayload): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  for (const sheetName of payload.sheetNames) {
    const rows2D = payload.sheets2D[sheetName] || [];
    const ws = XLSX.utils.aoa_to_sheet(rows2D);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  }
  return wb;
}
