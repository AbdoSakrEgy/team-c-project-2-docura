import { Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import type { AppException } from '../../common/errors/app.exception';
import { createEvent, EventBus } from '../../common/events/event-bus';
import { maskEmail } from '../../common/utils/mask-email';
import { type Database, InjectDb } from '../../database/database.module';
import type { User } from '../../database/schema';
import { AuthErrors } from './auth.errors';
import { AuthEventNames } from './auth.events';
import type {
  RegisterDto,
  ResendVerificationCodeDto,
  VerifyEmailDto,
} from './dto/registration.dto';
import { OTP_LIMITS, OtpRateLimiter } from './otp-rate-limiter.service';
import { UsersRepository } from './repositories/users.repository';
import { type AuthTokens, SessionsService } from './sessions.service';
import {
  CODE_TTL_SECONDS,
  type CodeFailure,
  type IssuedCode,
  VerificationCodesService,
} from './verification-codes.service';

const PURPOSE = 'email_verification';
const BCRYPT_ROUNDS = 12;

@Injectable()
export class AuthService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly users: UsersRepository,
    private readonly codes: VerificationCodesService,
    private readonly limiter: OtpRateLimiter,
    private readonly sessions: SessionsService,
    private readonly events: EventBus,
  ) {}

  /**
   * Creates an unverified account (or resumes an abandoned one), emails a code and signs
   * the user in. The tokens say emailVerified: false, so EmailVerifiedGuard still blocks
   * holding a slot or booking (BR-07) until the email is verified.
   * Responds with the tokens only.
   */
  async register(dto: RegisterDto): Promise<AuthTokens> {
    const existing = await this.users.findByEmail(dto.email);
    if (existing?.emailVerifiedAt) throw AuthErrors.emailAlreadyRegistered();

    await this.limiter.reserve(PURPOSE, dto.email, 'first');
    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);

    const result = await this.db.transaction(async (tx) => {
      const user = await this.users.saveUnverified(tx, {
        name: dto.name,
        email: dto.email,
        phone: dto.phone,
        gender: dto.gender,
        passwordHash,
      });
      if (!user) return null; // verified by someone else in the meantime

      // Registering again replaces the password, so sessions started with the old
      // details end: whoever registered this email before can't keep access.
      if (!user.isNew) await this.sessions.endAll(tx, user.id);

      const issued = await this.codes.issue(tx, user.id, PURPOSE);
      const tokens = await this.sessions.start(tx, {
        id: user.id,
        emailVerified: false,
      });
      return { user, issued, tokens };
    });
    if (!result) throw AuthErrors.emailAlreadyRegistered();

    const { user, issued, tokens } = result;
    if (user.isNew) {
      this.events.publish(
        createEvent(AuthEventNames.userRegistered, { userId: user.id }),
      );
    }
    this.publishCodeIssued(user, issued); // the email consumer sends the code
    return tokens;
  }

  async resendVerificationCode({ email }: ResendVerificationCodeDto) {
    await this.limiter.reserve(PURPOSE, email, 'resend');

    const issued = await this.db.transaction(async (tx) => {
      const user = await this.users.findByEmailForUpdate(tx, email);
      if (!user || user.emailVerifiedAt) return null;
      return { user, code: await this.codes.issue(tx, user.id, PURPOSE) };
    });

    if (!issued) {
      return this.codeSentResponse(
        email,
        new Date(Date.now() + CODE_TTL_SECONDS * 1000),
      );
    }
    this.publishCodeIssued(issued.user, issued.code);
    return this.codeSentResponse(issued.user.email, issued.code.expiresAt);
  }

  async verifyEmail({ email, code }: VerifyEmailDto) {
    const user = await this.users.findByEmail(email);
    if (!user) throw AuthErrors.codeNoLongerValid();
    if (user.emailVerifiedAt) throw AuthErrors.emailAlreadyVerified();

    const outcome = await this.db.transaction(async (tx) => {
      const check = await this.codes.consume(tx, user.id, PURPOSE, code);
      if (!check.ok) return check; // commits, so the wrong attempt is counted

      const verified = await this.users.markEmailVerified(tx, user.id);
      const tokens = await this.sessions.start(tx, {
        id: verified.id,
        emailVerified: true,
      });
      return { ok: true as const, user: verified, tokens };
    });
    if (!outcome.ok) throw codeFailureError(outcome);

    this.events.publish(
      createEvent(AuthEventNames.emailVerified, {
        userId: outcome.user.id,
        verifiedAt: (outcome.user.emailVerifiedAt ?? new Date()).toISOString(),
      }),
    );
    return {
      code: 'EMAIL_VERIFIED',
      message: 'Your email has been verified',
      data: { user: toPublicUser(outcome.user), tokens: outcome.tokens },
    };
  }

  private publishCodeIssued(
    user: { id: string; name: string; email: string },
    issued: IssuedCode,
  ): void {
    this.events.publish(
      createEvent(AuthEventNames.verificationCodeIssued, {
        userId: user.id,
        codeId: issued.codeId,
        purpose: PURPOSE,
        email: user.email,
        name: user.name,
        code: issued.code,
        expiresAt: issued.expiresAt.toISOString(),
      }),
    );
  }

  private codeSentResponse(email: string, expiresAt: Date) {
    const maskedEmail = maskEmail(email);
    return {
      code: 'VERIFICATION_CODE_SENT',
      message: `Please enter the 4 digit code sent to ${maskedEmail}`,
      data: {
        email: maskedEmail,
        codeExpiresAt: expiresAt.toISOString(),
        codeExpiresInSeconds: CODE_TTL_SECONDS,
        resendAvailableInSeconds: OTP_LIMITS.COOLDOWN_SECONDS,
      },
    };
  }
}

function codeFailureError(failure: CodeFailure): AppException {
  switch (failure.reason) {
    case 'WRONG_CODE':
      return AuthErrors.codeIncorrect(failure.attemptsLeft);
    case 'EXPIRED':
      return AuthErrors.codeExpired();
    case 'TOO_MANY_ATTEMPTS':
      return AuthErrors.codeAttemptsExceeded();
    case 'NO_ACTIVE_CODE':
      return AuthErrors.codeNoLongerValid();
  }
}

function toPublicUser(user: User) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    gender: user.gender,
    emailVerified: user.emailVerifiedAt !== null,
    createdAt: user.createdAt.toISOString(),
  };
}
