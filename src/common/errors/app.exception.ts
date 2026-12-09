import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Error body with a stable, machine-readable `code` (BR-46 / D12), so the app can show
 * Arabic text later without the API changing. Same shape as ZodValidationPipe errors.
 */
export interface ErrorBody {
  statusCode: number;
  code: string;
  message: string;
  errors?: { field: string; message: string; code: string }[];
  details?: Record<string, unknown>;
}

export class AppException extends HttpException {
  constructor(
    status: HttpStatus,
    code: string,
    message: string,
    options: { field?: string; details?: Record<string, unknown> } = {},
  ) {
    const body: ErrorBody = { statusCode: status, code, message };
    if (options.field) body.errors = [{ field: options.field, message, code }];
    if (options.details) body.details = options.details;
    super(body, status);
  }
}
