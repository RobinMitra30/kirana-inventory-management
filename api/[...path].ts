import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from '../server';

const app = createApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.url && !req.url.startsWith('/api')) {
    req.url = `/api${req.url.startsWith('/') ? req.url : `/${req.url}`}`;
  }
  return app(req as any, res as any);
}
