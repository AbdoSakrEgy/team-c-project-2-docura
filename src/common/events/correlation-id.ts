import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

export const CORRELATION_ID_HEADER = 'x-correlation-id';

/** Letters, digits and dashes only, so a caller can't write arbitrary text into our logs. */
const SAFE_ID = /^[A-Za-z0-9-]{8,64}$/;

const storage = new AsyncLocalStorage<string>();

/** Runs `fn` with this correlation id; events created inside it carry the id. */
export function runWithCorrelationId<T>(id: string, fn: () => T): T {
  return storage.run(id, fn);
}

/** The correlation id of the request being handled, if there is one. */
export function currentCorrelationId(): string | undefined {
  return storage.getStore();
}

/**
 * §2.2: "events are logged with correlation IDs". Gives each request a correlation id
 * (the caller's X-Correlation-Id when it is safe, otherwise a new UUID), returns it in
 * the same response header, and attaches it to every event the request publishes, so
 * one id answers "why did this user get two emails?" across the request and its consumers.
 */
@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const sent = req.header(CORRELATION_ID_HEADER);
    const id = sent && SAFE_ID.test(sent) ? sent : randomUUID();
    res.setHeader(CORRELATION_ID_HEADER, id);
    runWithCorrelationId(id, next);
  }
}
