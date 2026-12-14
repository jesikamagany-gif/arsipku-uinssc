import type { Request, Response } from 'express';
import { createApiApp } from '../server/app';

const app = createApiApp();

export default function handler(req: Request, res: Response) {
  const mutableReq = req as Request & { _body?: boolean; readableEnded?: boolean; complete?: boolean };

  // Normalize URL if Vercel rewrote /api/* -> /api or stripped the /api prefix
  const currentUrl = mutableReq.url || '/';
  if (currentUrl === '/api' || currentUrl === '/api/index' || currentUrl.startsWith('/api/index?')) {
    const originalUri =
      (mutableReq.headers['x-vercel-original-uri'] as string | undefined) ||
      (mutableReq.headers['x-forwarded-uri'] as string | undefined);
    if (originalUri && originalUri.startsWith('/api/')) {
      mutableReq.url = originalUri;
    }
  } else if (!currentUrl.startsWith('/api')) {
    mutableReq.url = `/api${currentUrl.startsWith('/') ? '' : '/'}${currentUrl}`;
  }

  // If Vercel's Node runtime already parsed the request body and drained the stream,
  // inform Express body-parser so it does not hang trying to re-read the stream.
  if (
    mutableReq.body !== undefined &&
    typeof mutableReq.body === 'object' &&
    (mutableReq.readableEnded || mutableReq.complete)
  ) {
    mutableReq._body = true;
  }

  return app(mutableReq, res);
}
