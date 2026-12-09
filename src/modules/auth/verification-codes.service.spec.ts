import type { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { Transaction } from '../../database/database.module';
import type { CodePurpose } from '../../database/schema';
import type {
  LiveCode,
  VerificationCodesRepository,
} from './repositories/verification-codes.repository';
import {
  CODE_TTL_SECONDS,
  MAX_FAILED_ATTEMPTS,
  VerificationCodesService,
} from './verification-codes.service';

interface Row {
  id: string;
  userId: string;
  purpose: CodePurpose;
  codeHash: string;
  failedAttempts: number;
  expiresAt: Date;
  consumed: boolean;
  invalidated: boolean;
}

/** In-memory stand-in for the repository, so the code rules run without a database. */
class InMemoryCodes {
  rows: Row[] = [];

  private live(userId: string, purpose: CodePurpose): Row | undefined {
    return this.rows.find(
      (r) =>
        r.userId === userId &&
        r.purpose === purpose &&
        !r.consumed &&
        !r.invalidated,
    );
  }

  invalidateLive(_tx: unknown, userId: string, purpose: CodePurpose) {
    for (const row of this.rows) {
      if (row.userId === userId && row.purpose === purpose && !row.consumed) {
        row.invalidated = true;
      }
    }
    return Promise.resolve();
  }

  insert(
    _tx: unknown,
    code: {
      userId: string;
      purpose: CodePurpose;
      codeHash: string;
      ttlSeconds: number;
    },
  ) {
    const row: Row = {
      id: randomUUID(),
      userId: code.userId,
      purpose: code.purpose,
      codeHash: code.codeHash,
      failedAttempts: 0,
      expiresAt: new Date(Date.now() + code.ttlSeconds * 1000),
      consumed: false,
      invalidated: false,
    };
    this.rows.push(row);
    return Promise.resolve({ id: row.id, expiresAt: row.expiresAt });
  }

  findLiveForUpdate(
    _tx: unknown,
    userId: string,
    purpose: CodePurpose,
  ): Promise<LiveCode | undefined> {
    const row = this.live(userId, purpose);
    return Promise.resolve(
      row && {
        id: row.id,
        codeHash: row.codeHash,
        failedAttempts: row.failedAttempts,
        expired: row.expiresAt.getTime() <= Date.now(),
      },
    );
  }

  recordWrongAttempt(
    _tx: unknown,
    codeId: string,
    failedAttempts: number,
    invalidate: boolean,
  ) {
    const row = this.byId(codeId);
    row.failedAttempts = failedAttempts;
    if (invalidate) row.invalidated = true;
    return Promise.resolve();
  }

  markConsumed(_tx: unknown, codeId: string) {
    this.byId(codeId).consumed = true;
    return Promise.resolve();
  }

  isLive(codeId: string) {
    const row = this.byId(codeId);
    return Promise.resolve(
      !row.consumed && !row.invalidated && row.expiresAt.getTime() > Date.now(),
    );
  }

  byId(id: string): Row {
    const row = this.rows.find((r) => r.id === id);
    if (!row) throw new Error(`no code ${id}`);
    return row;
  }
}

const tx = {} as Transaction;
const USER = 'user-1';
const VERIFY: CodePurpose = 'email_verification';
const RESET: CodePurpose = 'password_reset';
const wrong = (code: string) =>
  String((Number(code) + 1) % 10_000).padStart(4, '0');

describe('VerificationCodesService (BR-05 / BR-08)', () => {
  let repo: InMemoryCodes;
  let codes: VerificationCodesService;

  beforeEach(() => {
    repo = new InMemoryCodes();
    const config = {
      getOrThrow: () => 'unit-test-code-secret-0123456789-abcdefghij',
    } as unknown as ConfigService;
    codes = new VerificationCodesService(
      repo as unknown as VerificationCodesRepository,
      config,
    );
  });

  it('issues a 4-digit code valid for 3 minutes and stores only its hash', async () => {
    const issued = await codes.issue(tx, USER, VERIFY);
    expect(issued.code).toMatch(/^\d{4}$/);
    const secondsValid = (issued.expiresAt.getTime() - Date.now()) / 1000;
    expect(secondsValid).toBeGreaterThan(CODE_TTL_SECONDS - 2);
    expect(secondsValid).toBeLessThanOrEqual(CODE_TTL_SECONDS);
    const [row] = repo.rows;
    expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.codeHash).not.toContain(issued.code);
  });

  it('accepts the right code once (single use)', async () => {
    const { code } = await codes.issue(tx, USER, VERIFY);
    await expect(codes.consume(tx, USER, VERIFY, code)).resolves.toEqual({
      ok: true,
    });
    await expect(codes.consume(tx, USER, VERIFY, code)).resolves.toEqual({
      ok: false,
      reason: 'NO_ACTIVE_CODE',
    });
  });

  it('counts wrong attempts and kills the code on the 5th, even for the right digits next', async () => {
    const { code } = await codes.issue(tx, USER, VERIFY);
    for (let i = 1; i < MAX_FAILED_ATTEMPTS; i++) {
      await expect(
        codes.consume(tx, USER, VERIFY, wrong(code)),
      ).resolves.toEqual({
        ok: false,
        reason: 'WRONG_CODE',
        attemptsLeft: MAX_FAILED_ATTEMPTS - i,
      });
    }
    await expect(codes.consume(tx, USER, VERIFY, wrong(code))).resolves.toEqual(
      { ok: false, reason: 'TOO_MANY_ATTEMPTS' },
    );
    await expect(codes.consume(tx, USER, VERIFY, code)).resolves.toEqual({
      ok: false,
      reason: 'NO_ACTIVE_CODE',
    });
  });

  it('rejects an expired code', async () => {
    const { code } = await codes.issue(tx, USER, VERIFY);
    repo.rows[0].expiresAt = new Date(Date.now() - 1);
    await expect(codes.consume(tx, USER, VERIFY, code)).resolves.toEqual({
      ok: false,
      reason: 'EXPIRED',
    });
  });

  it('a new code stops the previous one from working', async () => {
    const first = await codes.issue(tx, USER, VERIFY);
    const second = await codes.issue(tx, USER, VERIFY);
    await expect(codes.isLive(first.codeId)).resolves.toBe(false);
    await expect(codes.isLive(second.codeId)).resolves.toBe(true);
    if (first.code !== second.code) {
      await expect(
        codes.consume(tx, USER, VERIFY, first.code),
      ).resolves.toMatchObject({ reason: 'WRONG_CODE' });
    }
  });

  it('a password-reset code can never verify an email', async () => {
    const reset = await codes.issue(tx, USER, RESET);
    // no email-verification code exists at all
    await expect(
      codes.consume(tx, USER, VERIFY, reset.code),
    ).resolves.toMatchObject({ reason: 'NO_ACTIVE_CODE' });
    // even if the row were relabelled, the hash is bound to the purpose
    repo.rows[0].purpose = VERIFY;
    await expect(
      codes.consume(tx, USER, VERIFY, reset.code),
    ).resolves.toMatchObject({ reason: 'WRONG_CODE' });
  });

  it("one user's code doesn't work for another user", async () => {
    const mine = await codes.issue(tx, USER, VERIFY);
    repo.rows[0].userId = 'user-2';
    await expect(
      codes.consume(tx, 'user-2', VERIFY, mine.code),
    ).resolves.toMatchObject({ reason: 'WRONG_CODE' });
  });
});
