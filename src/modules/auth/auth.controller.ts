import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ZodValidationPipe } from '../../common/pipes/zod.pipe';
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

  @Post('register')
  register(@Body(new ZodValidationPipe(registerSchema)) dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  verifyEmail(
    @Body(new ZodValidationPipe(verifyEmailSchema)) dto: VerifyEmailDto,
  ) {
    return this.auth.verifyEmail(dto);
  }

  @Post('resend-verification-code')
  @HttpCode(HttpStatus.OK)
  resendVerificationCode(
    @Body(new ZodValidationPipe(resendVerificationCodeSchema))
    dto: ResendVerificationCodeDto,
  ) {
    return this.auth.resendVerificationCode(dto);
  }
}
