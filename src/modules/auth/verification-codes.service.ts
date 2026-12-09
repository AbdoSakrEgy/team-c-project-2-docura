import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { Transaction } from '../../database/database.module';
import type { CodePurpose } from '../../database/schema';
import { VerificationCodesRepository } from './repositories/verification-codes.repository';

export const CODE_TTL_SECONDS = 180; // 3 minutes (BR-05)
export const MAX_FAILED_ATTEMPTS = 5; // BR-08

export interface IssuedCode {
  codeId: string;
  code: string;
  expiresAt: Date;
}

export type CodeCheck =
  | { ok: true }
  | { ok: false; reason: 'NO_ACTIVE_CODE' | 'EXPIRED' | 'TOO_MANY_ATTEMPTS' }
  | { ok: false; reason: 'WRONG_CODE'; attemptsLeft: number };

export type CodeFailure = Exclude<CodeCheck, { ok: true }>;

/**
 * 4-digit codes for email verification (AUTH-2) and password reset (AUTH-4).
 * Only an HMAC of the code is stored, bound to the user and the purpose, so a
 * password-reset code can never verify an email (and the other way round).
 */
@Injectable()
export class VerificationCodesService {
  private readonly secret: string;

  constructor(
    private readonly codes: VerificationCodesRepository,
    config: ConfigService,
  ) {
    this.secret = config.getOrThrow<string>('CODE_HASH_SECRET');
  }

  /**
   * Kills the user's unused code for this purpose and stores a new one.
   * Call inside a transaction that has locked the user's row.
   */
  async issue(
    tx: Transaction,
    userId: string,
    purpose: CodePurpose,
  ): Promise<IssuedCode> {
    await this.codes.invalidateLive(tx, userId, purpose);
    const code = randomInt(0, 10_000).toString().padStart(4, '0');
    const saved = await this.codes.insert(tx, {
      userId,
      purpose,
      codeHash: this.hash(userId, purpose, code),
      ttlSeconds: CODE_TTL_SECONDS,
    });
    return { codeId: saved.id, code, expiresAt: saved.expiresAt };
  }

  /**
   * Checks a submitted code and uses it up when it is right. Never throws, so the
   * transaction commits and a wrong attempt is always counted.
   */
  async consume(
    tx: Transaction,
    userId: string,
    purpose: CodePurpose,
    code: string,
  ): Promise<CodeCheck> {
    const live = await this.codes.findLiveForUpdate(tx, userId, purpose);
    if (!live) return { ok: false, reason: 'NO_ACTIVE_CODE' };
    if (live.expired) return { ok: false, reason: 'EXPIRED' };
    if (live.failedAttempts >= MAX_FAILED_ATTEMPTS) {
      return { ok: false, reason: 'TOO_MANY_ATTEMPTS' };
    }

    if (!this.matches(live.codeHash, userId, purpose, code)) {
      const failedAttempts = live.failedAttempts + 1;
      const exhausted = failedAttempts >= MAX_FAILED_ATTEMPTS;
      await this.codes.recordWrongAttempt(
        tx,
        live.id,
        failedAttempts,
        exhausted,
      );
      return exhausted
        ? { ok: false, reason: 'TOO_MANY_ATTEMPTS' }
        : {
            ok: false,
            reason: 'WRONG_CODE',
            attemptsLeft: MAX_FAILED_ATTEMPTS - failedAttempts,
          };
    }

    await this.codes.markConsumed(tx, live.id);
    return { ok: true };
  }

  /** True while the code can still be used. The email consumer checks before sending. */
  isLive(codeId: string): Promise<boolean> {
    return this.codes.isLive(codeId);
  }

  private hash(userId: string, purpose: CodePurpose, code: string): string {
    return createHmac('sha256', this.secret)
      .update(`${purpose}:${userId}:${code}`)
      .digest('hex');
  }

  private matches(
    stored: string,
    userId: string,
    purpose: CodePurpose,
    code: string,
  ): boolean {
    const expected = Buffer.from(this.hash(userId, purpose, code), 'hex');
    const actual = Buffer.from(stored, 'hex');
    return (
      actual.length === expected.length && timingSafeEqual(actual, expected)
    );
  }
}
