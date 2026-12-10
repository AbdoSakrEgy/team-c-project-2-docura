import { Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { DbOrTx } from '../../../database/database.module';
import { refreshTokens, userSessions } from '../../../database/schema';

@Injectable()
export class SessionsRepository {
  /** Ends every active session of the user. Returns how many were ended. */
  async revokeAllForUser(db: DbOrTx, userId: string): Promise<number> {
    const ended = await db
      .update(userSessions)
      .set({ revokedAt: sql`now()` })
      .where(
        and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt)),
      )
      .returning({ id: userSessions.id });
    return ended.length;
  }

  async createSession(db: DbOrTx, userId: string): Promise<string> {
    const [session] = await db
      .insert(userSessions)
      .values({ userId })
      .returning({ id: userSessions.id });
    return session.id;
  }

  async createRefreshToken(
    db: DbOrTx,
    token: { sessionId: string; tokenHash: string; ttlDays: number },
  ): Promise<Date> {
    const [row] = await db
      .insert(refreshTokens)
      .values({
        sessionId: token.sessionId,
        tokenHash: token.tokenHash,
        expiresAt: sql`now() + make_interval(days => ${token.ttlDays})`,
      })
      .returning({ expiresAt: refreshTokens.expiresAt });
    return row.expiresAt;
  }
}
