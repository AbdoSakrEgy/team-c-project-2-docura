import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';
import type { DbOrTx } from '../../database/database.module';
import { SessionsRepository } from './repositories/sessions.repository';

export interface AccessTokenPayload {
  sub: string; // user id
  sid: string; // session id
  emailVerified: boolean;
}

export interface AuthTokens {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: string;
}

/** Refresh tokens are random, so a plain SHA-256 is enough; only the hash is stored. */
export const hashRefreshToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

/**
 * Signs a user in on one device: a short-lived access token plus a long-lived refresh
 * token. AUTH-3 builds login, refresh rotation and sign-out on top of this.
 */
@Injectable()
export class SessionsService {
  private readonly accessTtlSeconds: number;
  private readonly refreshTtlDays: number;

  constructor(
    private readonly jwt: JwtService,
    private readonly sessions: SessionsRepository,
    config: ConfigService,
  ) {
    // Values from .env.dev are text. "900" must become the number 900:
    // the JWT library reads the text "900" as 900 milliseconds, not seconds.
    this.accessTtlSeconds = Number(
      config.getOrThrow<string>('JWT_ACCESS_TTL_SECONDS'),
    );
    this.refreshTtlDays = Number(
      config.getOrThrow<string>('JWT_REFRESH_TTL_DAYS'),
    );
  }

  /** Signs the user out on every device. Returns how many sessions were ended. */
  endAll(db: DbOrTx, userId: string): Promise<number> {
    return this.sessions.revokeAllForUser(db, userId);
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
}
