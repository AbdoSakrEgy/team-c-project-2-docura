import { Logger } from '@nestjs/common';
import { FakeRedis } from '../../../test/support/fake-redis';
import type { RedisClient } from '../../redis/redis.module';
import { runWithCorrelationId } from './correlation-id';
import {
  createEvent,
  DEAD_LETTER_KEY,
  type DomainEvent,
  EventBus,
} from './event-bus';

const waitFor = async (condition: () => boolean, timeoutMs = 1_000) => {
  const deadline = Date.now() + timeoutMs;
  while (!condition() && Date.now() < deadline) {
    await new Promise((done) => setTimeout(done, 5));
  }
};

describe('EventBus', () => {
  let redis: FakeRedis;
  let bus: EventBus;
  let logged: string[];

  beforeEach(() => {
    redis = new FakeRedis();
    bus = new EventBus(redis as unknown as RedisClient);
    logged = [];
    for (const level of ['log', 'warn', 'error', 'debug'] as const) {
      jest
        .spyOn(Logger.prototype, level)
        .mockImplementation((...args: unknown[]) => {
          logged.push(String(args[0]));
        });
    }
  });

  afterEach(() => jest.restoreAllMocks());

  it('publish returns at once and never throws, even when a consumer fails', async () => {
    bus.subscribe(
      'thing.happened',
      'Broken',
      () => Promise.reject(new Error('boom')),
      { maxAttempts: 1 },
    );
    expect(() =>
      bus.publish(createEvent('thing.happened', { id: 1 })),
    ).not.toThrow();
    await waitFor(() => redis.lists.has(DEAD_LETTER_KEY));
  });

  it('handles the same event only once per consumer, even if delivered twice', async () => {
    const handled: string[] = [];
    bus.subscribe('thing.happened', 'Counter', (event) => {
      handled.push(event.eventId);
      return Promise.resolve();
    });
    const event = createEvent('thing.happened', { id: 1 });
    bus.publish(event);
    bus.publish(event);
    await waitFor(() => handled.length > 0);
    await new Promise((done) => setTimeout(done, 20));
    expect(handled).toEqual([event.eventId]);
  });

  it('lets each consumer handle the event independently', async () => {
    const handledBy: string[] = [];
    for (const name of ['First', 'Second']) {
      bus.subscribe('thing.happened', name, () => {
        handledBy.push(name);
        return Promise.resolve();
      });
    }
    bus.publish(createEvent('thing.happened', {}));
    await waitFor(() => handledBy.length === 2);
    expect(handledBy.sort()).toEqual(['First', 'Second']);
  });

  it('retries a failing consumer with backoff until it succeeds', async () => {
    let calls = 0;
    bus.subscribe(
      'thing.happened',
      'Flaky',
      () =>
        ++calls < 3 ? Promise.reject(new Error('down')) : Promise.resolve(),
      { maxAttempts: 4, baseDelayMs: 1 },
    );
    bus.publish(createEvent('thing.happened', {}));
    await waitFor(() => calls === 3);
    expect(calls).toBe(3);
    expect(redis.lists.get(DEAD_LETTER_KEY)).toBeUndefined();
  });

  it('dead-letters an event after the last attempt, without its payload', async () => {
    bus.subscribe(
      'thing.happened',
      'AlwaysFails',
      () => Promise.reject(new Error('down')),
      { maxAttempts: 2, baseDelayMs: 1 },
    );
    const event = createEvent('thing.happened', { secret: 'do-not-store' });
    bus.publish(event);
    await waitFor(() => (redis.lists.get(DEAD_LETTER_KEY)?.length ?? 0) > 0);

    const [entry] = redis.lists.get(DEAD_LETTER_KEY) ?? [];
    expect(JSON.parse(entry)).toMatchObject({
      eventId: event.eventId,
      name: 'thing.happened',
      consumer: 'AlwaysFails',
    });
    expect(entry).not.toContain('do-not-store');
    // the "handled" mark is removed so the event can be replayed by hand
    expect(
      redis.store.has(`docura:v1:events:handled:AlwaysFails:${event.eventId}`),
    ).toBe(false);
  });

  it('still handles events when Redis is down (no idempotency check)', async () => {
    redis.failing = true;
    let handled = false;
    bus.subscribe('thing.happened', 'Worker', () => {
      handled = true;
      return Promise.resolve();
    });
    bus.publish(createEvent('thing.happened', {}));
    await waitFor(() => handled);
    expect(handled).toBe(true);
  });

  it('logs names, ids and correlation ids, never payloads', async () => {
    bus.subscribe('thing.happened', 'Worker', () => Promise.resolve());
    const event = runWithCorrelationId('request-1234-abcd', () =>
      createEvent('thing.happened', { email: 'someone@example.com' }),
    );
    bus.publish(event);
    await waitFor(() => logged.some((l) => l.endsWith('handled')));
    expect(logged.join('\n')).toContain(
      `thing.happened published (eventId=${event.eventId}, correlationId=request-1234-abcd)`,
    );
    expect(logged.join('\n')).not.toContain('someone@example.com');
  });

  it('uses the event id as correlation id outside a request', () => {
    const event: DomainEvent = createEvent('thing.happened', {});
    expect(event.correlationId).toBe(event.eventId);
  });
});
