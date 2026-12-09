import { Injectable } from '@nestjs/common';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import {
  type Database,
  type DbOrTx,
  InjectDb,
  type Transaction,
} from '../../../database/database.module';
import { type CodePurpose, verificationCodes } from '../../../database/schema';

export interface LiveCode {
  id: string;
  codeHash: string;
  failedAttempts: number;
  expired: boolean;
}

const notUsedOrReplaced = and(
  isNull(verificationCodes.consumedAt),
  isNull(verificationCodes.invalidatedAt),
);

@Injectable()
export class VerificationCodesRepository {
  constructor(@InjectDb() private readonly db: Database) {}

  async invalidateLive(
    tx: DbOrTx,
    userId: string,
    purpose: CodePurpose,
  ): Promise<void> {
    await tx
      .update(verificationCodes)
      .set({ invalidatedAt: sql`now()` })
      .where(
        and(
          eq(verificationCodes.userId, userId),
          eq(verificationCodes.purpose, purpose),
          notUsedOrReplaced,
        ),
      );
  }

  async insert(
    tx: DbOrTx,
    code: {
      userId: string;
      purpose: CodePurpose;
      codeHash: string;
      ttlSeconds: number;
    },
  ): Promise<{ id: string; expiresAt: Date }> {
    const [row] = await tx
      .insert(verificationCodes)
      .values({
        userId: code.userId,
        purpose: code.purpose,
        codeHash: code.codeHash,
        expiresAt: sql`now() + make_interval(secs => ${code.ttlSeconds})`,
      })
      .returning({
        id: verificationCodes.id,
        expiresAt: verificationCodes.expiresAt,
      });
    return row;
  }


  async findLiveForUpdate(
    tx: Transaction,
    userId: string,
    purpose: CodePurpose,
  ): Promise<LiveCode | undefined> {
    const [live] = await tx
      .select({
        id: verificationCodes.id,
        codeHash: verificationCodes.codeHash,
        failedAttempts: verificationCodes.failedAttempts,
        expired: sql<boolean>`${verificationCodes.expiresAt} <= now()`,
      })
      .from(verificationCodes)
      .where(
        and(
          eq(verificationCodes.userId, userId),
          eq(verificationCodes.purpose, purpose),
          notUsedOrReplaced,
        ),
      )
      .for('update');
    return live;
  }

  async recordWrongAttempt(
    tx: DbOrTx,
    codeId: string,
    failedAttempts: number,
    invalidate: boolean,
  ): Promise<void> {
    await tx
      .update(verificationCodes)
      .set(
        invalidate
          ? { failedAttempts, invalidatedAt: sql`now()` }
          : { failedAttempts },
      )
      .where(eq(verificationCodes.id, codeId));
  }

  async markConsumed(tx: DbOrTx, codeId: string): Promise<void> {
    await tx
      .update(verificationCodes)
      .set({ verifiedAt: sql`now()`, consumedAt: sql`now()` })
      .where(eq(verificationCodes.id, codeId));
  }

  async isLive(codeId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: verificationCodes.id })
      .from(verificationCodes)
      .where(
        and(
          eq(verificationCodes.id, codeId),
          notUsedOrReplaced,
          gt(verificationCodes.expiresAt, sql`now()`),
        ),
      )
      .limit(1);
    return row !== undefined;
  }
}
