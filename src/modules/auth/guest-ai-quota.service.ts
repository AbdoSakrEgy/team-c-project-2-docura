import { Inject, Injectable } from '@nestjs/common';
import { REDIS, type RedisClient } from '../../redis/redis.module';
import { AuthErrors } from './auth.errors';
import type { GuestIdentity } from './guest-sessions.service';

const DAILY_LIMIT = 10;
const ONE_DAY_MS = 86_400_000;

@Injectable()
export class GuestAiQuotaService {
  constructor(@Inject(REDIS) private readonly redis: RedisClient) {}

  /** Call exactly once before sending an accepted guest message to the AI provider. */
  async reserveMessage(guest: GuestIdentity): Promise<void> {
    const now = Date.now();
    const day = Math.floor(now / ONE_DAY_MS);
    const retryAfterSeconds = Math.ceil(((day + 1) * ONE_DAY_MS - now) / 1000);
    const key = `docura:v1:quota:guest-ai:${guest.deviceId}:${day}`;
    let reservation: unknown;
    try {
      [reservation] = await this.redis
        .multi()
        .incr(key)
        .expire(key, retryAfterSeconds, 'NX')
        .exec();
    } catch {
      throw AuthErrors.temporarilyUnavailable();
    }
    if (typeof reservation !== 'number')
      throw AuthErrors.temporarilyUnavailable();
    if (reservation > DAILY_LIMIT)
      throw AuthErrors.guestAiLimitReached(retryAfterSeconds);
  }
}
