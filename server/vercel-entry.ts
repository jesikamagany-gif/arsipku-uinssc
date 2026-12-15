import type { Request, Response } from 'express';
import { createApiApp } from './app';

const app = createApiApp();

function normalizeVercelApiUrl(req: Request): string {
  const rawUrl = req.url || '/';
  const parsed = new URL(rawUrl, 'https://arsipku.internal');
  const routeParam = parsed.searchParams.get('route') || parsed.searchParams.get('__route');
  parsed.searchParams.delete('route');
  parsed.searchParams.delete('__route');

  let pathname = parsed.pathname;

  if (
    pathname === '/' ||
    pathname === '/api' ||
    pathname === '/api/' ||
    pathname === '/api/index' ||
    pathname === '/api/index.mjs' ||
    pathname === '/api/[...route]' ||
    pathname === '/api/%5B...route%5D'
  ) {
    if (routeParam !== null) {
      const cleanRoute = routeParam.replace(/^\/+/, '').replace(/^api(?:\/+|$)/, '');
      pathname = cleanRoute ? `/api/${cleanRoute}` : '/api/health';
    } else {
      const originalUri =
        (req.headers['x-vercel-original-uri'] as string | undefined) ||
        (req.headers['x-forwarded-uri'] as string | undefined);
      if (
        originalUri &&
        originalUri.startsWith('/api/') &&
        originalUri !== '/api/' &&
        !originalUri.startsWith('/api/index')
      ) {
        const origParsed = new URL(originalUri, 'https://arsipku.internal');
        pathname = origParsed.pathname;
      } else {
        pathname = '/api/health';
      }
    }
  } else if (!pathname.startsWith('/api')) {
    pathname = `/api${pathname.startsWith('/') ? '' : '/'}${pathname}`;
  }

  const qs = parsed.searchParams.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

export default async function handler(req: Request, res: Response) {
  try {
    const mutableReq = req as Request & {
      _body?: boolean;
      originalUrl?: string;
      readable?: boolean;
      readableEnded?: boolean;
      complete?: boolean;
    };

    const normalizedUrl = normalizeVercelApiUrl(mutableReq);
    mutableReq.url = normalizedUrl;
    mutableReq.originalUrl = normalizedUrl;

    const streamAlreadyDrained =
      mutableReq.readable === false || mutableReq.readableEnded === true;
    if (streamAlreadyDrained && !mutableReq._body) {
      const existingBody = (mutableReq as { body?: unknown }).body;
      if (existingBody !== undefined) {
        if (typeof existingBody === 'string' && existingBody.trim()) {
          try {
            (mutableReq as { body?: unknown }).body = JSON.parse(existingBody);
          } catch {
            // Leave string body as-is if not JSON
          }
        }
        mutableReq._body = true;
      }
    }

    await new Promise<void>((resolve) => {
      res.on('finish', resolve);
      res.on('close', resolve);
      app(mutableReq, res);
    });
  } catch (err: unknown) {
    console.error('ARSIPKU Serverless Handler Error:', err);
    if (!res.headersSent) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Terjadi kesalahan internal pada server.';
      res.status(500).json({ error: message });
    }
  }
}
