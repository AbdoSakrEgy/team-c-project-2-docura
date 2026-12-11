import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';
import type { DbOrTx } from '../../database/database.module';
import { SessionsRepository } from './repositories/sessions.repository';
import type { Transaction } from '../../database/database.module';

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  emailVerified: boolean;
}

export interface AuthTokens {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: string;
}

export const hashRefreshToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');


@Injectable()
export class SessionsService {
  private readonly accessTtlSeconds: number;
  private readonly refreshTtlDays: number;

  constructor(
    private readonly jwt: JwtService,
    private readonly sessions: SessionsRepository,
    config: ConfigService,
  ) {

    this.accessTtlSeconds = Number(
      config.getOrThrow<string>('JWT_ACCESS_TTL_SECONDS'),
    );
    this.refreshTtlDays = Number(
      config.getOrThrow<string>('JWT_REFRESH_TTL_DAYS'),
    );
  }

  async start(
    db: DbOrTx,
    user: { id: string; emailVerified: boolean },
  ): Promise<AuthTokens> {
    const sessionId = await this.sessions.createSession(db, user.id);

    const refreshToken = randomBytes(32).toString('base64url');
    const refreshTokenExpiresAt = await this.sessions.createRefreshToken(db, {
      sessionId,
      tokenHash: hashRefreshToken(refreshToken),
      ttlDays: this.refreshTtlDays,
    });

    const payload: AccessTokenPayload = {
      sub: user.id,
      sid: sessionId,
      emailVerified: user.emailVerified,
    };
    const accessToken = await this.jwt.signAsync(payload, {
      expiresIn: this.accessTtlSeconds,
    });

    return {
      accessToken,
      accessTokenExpiresIn: this.accessTtlSeconds,
      refreshToken,
      refreshTokenExpiresAt: refreshTokenExpiresAt.toISOString(),
    };
  }

  async revokeAllForUser(tx: Transaction, userId: string): Promise<number> {
    return this.sessions.revokeAllForUser(tx, userId);
  }

  async isActive(sessionId: string, userId: string): Promise<boolean> {
    return this.sessions.isActiveForUser(sessionId, userId);
  }
}
