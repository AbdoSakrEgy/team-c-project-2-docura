import { Logger } from '@nestjs/common';
import { FakeRedis } from '../../../test/support/fake-redis';
import type { RedisClient } from '../../redis/redis.module';
import { OTP_LIMITS, OtpRateLimiter } from './otp-rate-limiter.service';

const EMAIL = 'mohamed@example.com';
const PURPOSE = 'email_verification';

async function codeOf(attempt: Promise<void>): Promise<string | undefined> {
  try {
    await attempt;
    return undefined;
  } catch (error) {
    return (error as { response?: { code?: string } }).response?.code;
  }
}

describe('OtpRateLimiter (BR-08 / D3)', () => {
  let redis: FakeRedis;
  let limiter: OtpRateLimiter;

  beforeEach(() => {
    redis = new FakeRedis();
    limiter = new OtpRateLimiter(redis as unknown as RedisClient);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('allows the first code', async () => {
    await expect(
      limiter.reserve(PURPOSE, EMAIL, 'first'),
    ).resolves.toBeUndefined();
  });

  it('refuses a second code within 60 seconds and says how long to wait', async () => {
    await limiter.reserve(PURPOSE, EMAIL, 'first');
    const error = await limiter
      .reserve(PURPOSE, EMAIL, 'resend')
      .catch((e: { getStatus(): number; response: unknown }) => e);
    expect(error).toMatchObject({
      response: {
        code: 'CODE_RESEND_TOO_SOON',
        details: { retryAfterSeconds: expect.any(Number) },
      },
    });
    expect((error as { getStatus(): number }).getStatus()).toBe(429);
  });

  it('allows 3 resends per code, then refuses', async () => {
    await limiter.reserve(PURPOSE, EMAIL, 'first');
    for (let i = 0; i < OTP_LIMITS.MAX_RESENDS_PER_CODE; i++) {
      redis.passCooldown(EMAIL);
      expect(
        await codeOf(limiter.reserve(PURPOSE, EMAIL, 'resend')),
      ).toBeUndefined();
    }
    redis.passCooldown(EMAIL);
    expect(await codeOf(limiter.reserve(PURPOSE, EMAIL, 'resend'))).toBe(
      'CODE_RESEND_LIMIT_REACHED',
    );
  });

  it('allows 5 codes per hour per email in total, then refuses everything', async () => {
    await limiter.reserve(PURPOSE, EMAIL, 'first'); // 1
    for (let i = 0; i < 3; i++) {
      redis.passCooldown(EMAIL);
      await limiter.reserve(PURPOSE, EMAIL, 'resend'); // 2, 3, 4
    }
    redis.passCooldown(EMAIL);
    await limiter.reserve(PURPOSE, EMAIL, 'first'); // 5 (a new registration resets resends)

    redis.passCooldown(EMAIL);
    expect(await codeOf(limiter.reserve(PURPOSE, EMAIL, 'resend'))).toBe(
      'CODE_HOURLY_LIMIT_REACHED',
    );
    redis.passCooldown(EMAIL);
    expect(await codeOf(limiter.reserve(PURPOSE, EMAIL, 'first'))).toBe(
      'CODE_HOURLY_LIMIT_REACHED',
    );
  });

  it('keeps separate limits per email and per purpose', async () => {
    await limiter.reserve(PURPOSE, EMAIL, 'first');
    expect(
      await codeOf(limiter.reserve(PURPOSE, 'other@example.com', 'first')),
    ).toBeUndefined();
    expect(
      await codeOf(limiter.reserve('password_reset', EMAIL, 'first')),
    ).toBeUndefined();
  });

  it('gives every key it writes an expiry, so nothing grows forever', async () => {
    await limiter.reserve(PURPOSE, EMAIL, 'first');
    redis.passCooldown(EMAIL);
    await limiter.reserve(PURPOSE, EMAIL, 'resend');
    const prefix = `docura:v1:ratelimit:otp:${PURPOSE}:${EMAIL}`;
    expect(redis.secondsLeft(`${prefix}:cooldown`)).toBeLessThanOrEqual(60);
    expect(redis.secondsLeft(`${prefix}:hourly`)).toBeLessThanOrEqual(3600);
    expect(redis.secondsLeft(`${prefix}:resends`)).toBeLessThanOrEqual(3600);
    for (const key of redis.store.keys()) {
      expect(redis.secondsLeft(key)).toBeGreaterThan(0);
    }
  });

  it('fails closed with 503 when Redis is down', async () => {
    redis.failing = true;
    expect(await codeOf(limiter.reserve(PURPOSE, EMAIL, 'first'))).toBe(
      'SERVICE_TEMPORARILY_UNAVAILABLE',
    );
  });
});
