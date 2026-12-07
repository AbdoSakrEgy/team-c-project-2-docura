import { z } from 'zod';
import { genderEnum } from '../../database/schema/enums';

/*
 * Reusable zod fields for the Sprint 1 auth forms. Build request schemas with
 * z.strictObject so unknown fields are rejected.
 */

/** Messages shown on the fields (copy from sprint-1-auth-stories.md where it exists). */
export const ValidationMessages = {
  REQUIRED: 'This field is required',
  INVALID: 'Invalid value',
  INVALID_EMAIL: 'Invalid email address',
  INVALID_PHONE: 'Please enter a valid Egyptian mobile number',
  WEAK_PASSWORD:
    'Password is too weak. Please use at least 8 characters, including a mix of letters, numbers, and symbols.',
  PASSWORD_TOO_LONG: 'Password is too long',
  PASSWORDS_DO_NOT_MATCH: 'Passwords do not match',
  INVALID_CODE: 'Please enter the 4-digit code',
} as const;

const M = ValidationMessages;

/** Missing value → "required", wrong type → "invalid". */
export const fieldError = (issue: { input?: unknown }): string =>
  issue.input === undefined ? M.REQUIRED : M.INVALID;

export const requiredString = () => z.string({ error: fieldError });

export const nameField = requiredString()
  .trim()
  .min(1, { error: M.REQUIRED })
  .max(100);

/** Stored lower-cased; the users.email column is CITEXT as well (BR-03). */
export const emailField = requiredString()
  .trim()
  .toLowerCase()
  .pipe(
    z.email({ error: M.INVALID_EMAIL }).max(254, { error: M.INVALID_EMAIL }),
  );

/** Same pattern as the users_phone_egyptian_mobile CHECK constraint. */
export const EGYPTIAN_MOBILE = /^01[0125][0-9]{8}$/;

/** Egyptian mobile, e.g. 01012345678. "+20 101 234 5678" is accepted and normalized. */
export const phoneField = requiredString()
  .transform((value) =>
    value.replace(/[\s-]/g, '').replace(/^(\+20|0020)(?=1)/, '0'),
  )
  .pipe(z.string().regex(EGYPTIAN_MOBILE, { error: M.INVALID_PHONE }));

/** 'male' | 'female' (case-insensitive input). */
export const genderField = requiredString()
  .trim()
  .toLowerCase()
  .pipe(z.enum(genderEnum.enumValues, { error: M.INVALID }));

export const PASSWORD_MIN_LENGTH = 8;
const BCRYPT_MAX_BYTES = 72; // bcrypt ignores everything after 72 bytes

/** BR-04: at least 8 characters with letters, numbers and symbols. */
export const isStrongPassword = (value: string): boolean =>
  value.length >= PASSWORD_MIN_LENGTH &&
  /\p{L}/u.test(value) && // a letter
  /\p{Nd}/u.test(value) && // a number
  /[^\p{L}\p{Nd}\s]/u.test(value); // a symbol

/** New password (register, reset). Never trimmed. */
export const newPasswordField = requiredString()
  .refine(isStrongPassword, { error: M.WEAK_PASSWORD, abort: true })
  .refine((value) => Buffer.byteLength(value, 'utf8') <= BCRYPT_MAX_BYTES, {
    error: M.PASSWORD_TOO_LONG,
  });

/** Existing password (sign in): only required; strength is checked on creation. */
export const currentPasswordField = requiredString().min(1, {
  error: M.REQUIRED,
});

/** Confirm Password must match Password exactly (AUTH-2, AUTH-4). */
export const passwordsMatch = {
  check: (data: { password: string; confirmPassword: string }) =>
    data.password === data.confirmPassword,
  params: {
    path: ['confirmPassword'],
    error: M.PASSWORDS_DO_NOT_MATCH,
    // Report a mismatch even when another field (e.g. email) is invalid
    when: ({ value }: { value: unknown }) => {
      const data = value as Partial<Record<string, unknown>> | undefined;
      return (
        typeof data?.password === 'string' &&
        typeof data.confirmPassword === 'string'
      );
    },
  },
};

/** 4-digit verification / reset code (BR-05). */
export const verificationCodeField = requiredString()
  .trim()
  .regex(/^[0-9]{4}$/, { error: M.INVALID_CODE });

export const uuidField = z.uuid({ error: M.INVALID });
