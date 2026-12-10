/**
 * "mohamed@example.com" → "m***d@example.com".
 * AUTH-2: only a masked version of the email is ever shown on the verification screen.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  const local = email.slice(0, at);
  const masked =
    local.length <= 2
      ? `${local[0]}***`
      : `${local[0]}***${local[local.length - 1]}`;
  return masked + email.slice(at);
}
