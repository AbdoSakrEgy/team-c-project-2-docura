import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';

const wait = (seconds: number): string =>
  seconds > 60 ? `${Math.ceil(seconds / 60)} minute(s)` : `${seconds} seconds`;

const NEW_CODE = { requestNewCode: true };

export const AuthErrors = {
  emailAlreadyRegistered: () =>
    new AppException(
      HttpStatus.CONFLICT,
      'EMAIL_ALREADY_REGISTERED',
      'This email is already registered',
      { field: 'email' },
    ),

  emailAlreadyVerified: () =>
    new AppException(
      HttpStatus.CONFLICT,
      'EMAIL_ALREADY_VERIFIED',
      'This email is already verified. Please sign in.',
    ),

  codeIncorrect: (attemptsLeft: number) =>
    new AppException(
      HttpStatus.BAD_REQUEST,
      'CODE_INCORRECT',
      'The code is incorrect',
      { field: 'code', details: { attemptsLeft } },
    ),

  codeExpired: () =>
    new AppException(
      HttpStatus.BAD_REQUEST,
      'CODE_EXPIRED',
      'This code has expired. Please request a new code.',
      { field: 'code', details: NEW_CODE },
    ),

  codeAttemptsExceeded: () =>
    new AppException(
      HttpStatus.BAD_REQUEST,
      'CODE_ATTEMPTS_EXCEEDED',
      'Too many wrong attempts. Please request a new code.',
      { field: 'code', details: NEW_CODE },
    ),

  codeNoLongerValid: () =>
    new AppException(
      HttpStatus.BAD_REQUEST,
      'CODE_INVALID',
      'This code is no longer valid. Please request a new code.',
      { field: 'code', details: NEW_CODE },
    ),

  resetTokenInvalid: () =>
    new AppException(
      HttpStatus.BAD_REQUEST,
      'RESET_TOKEN_INVALID',
      'This password reset link is no longer valid. Please request a new code.',
      { field: 'resetToken' },
    ),

  passwordSameAsCurrent: () =>
    new AppException(
      HttpStatus.BAD_REQUEST,
      'PASSWORD_SAME_AS_CURRENT',
      'New password must be different from your current password.',
      { field: 'newPassword' },
    ),

  resendTooSoon: (seconds: number) =>
    new AppException(
      HttpStatus.TOO_MANY_REQUESTS,
      'CODE_RESEND_TOO_SOON',
      `Please wait ${wait(seconds)} before requesting a new code.`,
      { details: { retryAfterSeconds: seconds } },
    ),

  resendLimitReached: (seconds: number) =>
    new AppException(
      HttpStatus.TOO_MANY_REQUESTS,
      'CODE_RESEND_LIMIT_REACHED',
      `You have reached the maximum number of resends. Please try again in ${wait(seconds)}.`,
      { details: { retryAfterSeconds: seconds } },
    ),

  hourlyLimitReached: (seconds: number) =>
    new AppException(
      HttpStatus.TOO_MANY_REQUESTS,
      'CODE_HOURLY_LIMIT_REACHED',
      `Too many code requests. Please try again in ${wait(seconds)}.`,
      { details: { retryAfterSeconds: seconds } },
    ),

  temporarilyUnavailable: () =>
    new AppException(
      HttpStatus.SERVICE_UNAVAILABLE,
      'SERVICE_TEMPORARILY_UNAVAILABLE',
      'Something went wrong on our side. Please try again in a moment.',
    ),

  unauthenticated: () =>
    new AppException(
      HttpStatus.UNAUTHORIZED,
      'UNAUTHENTICATED',
      'Please sign in to continue.',
    ),

  emailNotVerified: () =>
    new AppException(
      HttpStatus.FORBIDDEN,
      'EMAIL_NOT_VERIFIED',
      'Please verify your email address to book an appointment.',
      { details: { action: 'VERIFY_EMAIL' } },
    ),
};
