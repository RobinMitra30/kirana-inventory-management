import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from '../server.js';

let cachedApp: ReturnType<typeof createApp> | null = null;

function getApp() {
  if (!cachedApp) {
    cachedApp = createApp();
  }
  return cachedApp;
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    if (req.url) {
      const urlObj = new URL(req.url, 'http://localhost');
      const rewrittenPath = urlObj.searchParams.get('__vercel_api_path');
      if (rewrittenPath !== null) {
        urlObj.searchParams.delete('__vercel_api_path');
        const qs = urlObj.searchParams.toString();
        const cleanSubpath = rewrittenPath.replace(/^\/+/, '');
        req.url = cleanSubpath ? `/api/${cleanSubpath}${qs ? `?${qs}` : ''}` : `/api${qs ? `?${qs}` : ''}`;
      } else if (!req.url.startsWith('/api')) {
        req.url = `/api${req.url.startsWith('/') ? req.url : `/${req.url}`}`;
      }
    }

    const app = getApp();
    return app(req as any, res as any);
  } catch (err: any) {
    console.error('[VercelAPI] Invocation error:', err?.message || 'Unexpected runtime failure');
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Internal server error handling API request' }));
    }
  }
}
