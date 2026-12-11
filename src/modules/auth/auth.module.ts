import {
  type MiddlewareConsumer,
  Module,
  type NestModule,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { CorrelationIdMiddleware } from '../../common/events/correlation-id';
import { MailModule } from '../../mail/mail.module';
import { AuthController } from './auth.controller';
import { AccessTokenGuard, EmailVerifiedGuard } from './auth.guards';
import { AuthService } from './auth.service';
import { OtpRateLimiter } from './otp-rate-limiter.service';
import { PasswordResetAuthorizationsRepository } from './repositories/password-reset-authorizations.repository';
import { SessionsRepository } from './repositories/sessions.repository';
import { UsersRepository } from './repositories/users.repository';
import { VerificationCodesRepository } from './repositories/verification-codes.repository';
import { SessionsService } from './sessions.service';
import { VerificationCodesService } from './verification-codes.service';
import { VerificationEmailConsumer } from './verification-email.consumer';

@Module({
  imports: [
    MailModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    UsersRepository,
    VerificationCodesRepository,
    PasswordResetAuthorizationsRepository,
    SessionsRepository,
    VerificationCodesService,
    OtpRateLimiter,
    SessionsService,
    VerificationEmailConsumer,
    AccessTokenGuard,
    EmailVerifiedGuard,
  ],
  exports: [
    JwtModule,
    AccessTokenGuard,
    EmailVerifiedGuard,
    VerificationCodesService,
    OtpRateLimiter,
    SessionsService,
  ],
})
export class AuthModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware).forRoutes(AuthController);
  }
}
