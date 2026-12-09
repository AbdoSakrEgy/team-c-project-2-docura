import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { AuthErrors } from './auth.errors';
import type { AccessTokenPayload } from './sessions.service';

export interface AuthUser {
  userId: string;
  sessionId: string;
  emailVerified: boolean;
}

type AuthRequest = Request & { user?: AuthUser };

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw AuthErrors.unauthenticated();

    try {
      const payload = await this.jwt.verifyAsync<AccessTokenPayload>(token);
      request.user = {
        userId: payload.sub,
        sessionId: payload.sid,
        emailVerified: payload.emailVerified,
      };
      return true;
    } catch {
      throw AuthErrors.unauthenticated();
    }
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
