import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Headers,
  Post,
} from '@nestjs/common';
import { ZodValidationPipe } from '../../common/pipes/zod.pipe';
import { Public } from './auth.guards';
import { GUEST_TOKEN_HEADER } from './guest-sessions.service';
import { AuthService } from './auth.service';
import {
  type RegisterDto,
  registerSchema,
  type ResendVerificationCodeDto,
  resendVerificationCodeSchema,
  type VerifyEmailDto,
  verifyEmailSchema,
} from './dto/registration.dto';

@Controller('api/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('register')
  register(@Body(new ZodValidationPipe(registerSchema)) dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Public()
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  verifyEmail(
    @Body(new ZodValidationPipe(verifyEmailSchema)) dto: VerifyEmailDto,
    @Headers(GUEST_TOKEN_HEADER) guestToken?: string,
  ) {
    return this.auth.verifyEmail(dto, guestToken);
  }

  @Public()
  @Post('resend-verification-code')
  @HttpCode(HttpStatus.OK)
  resendVerificationCode(
    @Body(new ZodValidationPipe(resendVerificationCodeSchema))
    dto: ResendVerificationCodeDto,
  ) {
    return this.auth.resendVerificationCode(dto);
  }
}
