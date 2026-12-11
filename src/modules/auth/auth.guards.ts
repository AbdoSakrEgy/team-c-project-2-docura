import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { AuthErrors } from './auth.errors';
import { SessionsService } from './sessions.service';
import type { AccessTokenPayload } from './sessions.service';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface AuthUser {
  userId: string;
  sessionId: string;
  emailVerified: boolean;
}

type AuthRequest = Request & { user?: AuthUser };

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly sessions: SessionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw AuthErrors.unauthenticated();

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token);
    } catch {
      throw AuthErrors.unauthenticated();
    }

    if (
      typeof payload.sub !== 'string' ||
      typeof payload.sid !== 'string' ||
      !UUID.test(payload.sub) ||
      !UUID.test(payload.sid)
    ) {
      throw AuthErrors.unauthenticated();
    }

    const active = await this.sessions.isActive(payload.sid, payload.sub);
    if (!active) throw AuthErrors.unauthenticated();

    request.user = {
      userId: payload.sub,
      sessionId: payload.sid,
      emailVerified: payload.emailVerified,
    };
    return true;
  }
}


@Injectable()
export class EmailVerifiedGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { user } = context.switchToHttp().getRequest<AuthRequest>();
    if (!user) throw AuthErrors.unauthenticated();
    if (!user.emailVerified) throw AuthErrors.emailNotVerified();
    return true;
  }
}
