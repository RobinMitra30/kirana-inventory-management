import { parseWorkbookSafelyFromBytes } from '../utils/spreadsheetSafety';

interface WorkerParseRequest {
  buffer: ArrayBuffer;
  extension: string;
  options?: {
    maxSheets?: number;
    maxRows?: number;
    maxCols?: number;
  };
}

self.onmessage = (event: MessageEvent<WorkerParseRequest>) => {
  try {
    const { buffer, extension, options } = event.data;
    const payload = parseWorkbookSafelyFromBytes(buffer, extension, options);
    self.postMessage({ ok: true, payload });
  } catch (err: any) {
    self.postMessage({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to parse spreadsheet file.',
    });
  }
};
