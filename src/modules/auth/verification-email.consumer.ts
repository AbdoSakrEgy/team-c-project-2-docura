import { Injectable, type OnModuleInit } from '@nestjs/common';
import { EventBus } from '../../common/events/event-bus';
import { MailService, type MailMessage } from '../../mail/mail.module';
import {
  AuthEventNames,
  type PasswordChangedEvent,
  type VerificationCodeIssuedEvent,
} from './auth.events';
import { VerificationCodesService } from './verification-codes.service';

@Injectable()
export class VerificationEmailConsumer implements OnModuleInit {
  constructor(
    private readonly events: EventBus,
    private readonly mail: MailService,
    private readonly codes: VerificationCodesService,
  ) {}

  onModuleInit(): void {
    this.events.subscribe<VerificationCodeIssuedEvent>(
      AuthEventNames.verificationCodeIssued,
      VerificationEmailConsumer.name,
      (event) => this.handleCodeIssued(event),
      { maxAttempts: 4, baseDelayMs: 2_000 },
    );

    this.events.subscribe<PasswordChangedEvent>(
      AuthEventNames.passwordChanged,
      `${VerificationEmailConsumer.name}.passwordChanged`,
      (event) => this.handlePasswordChanged(event),
      { maxAttempts: 4, baseDelayMs: 2_000 },
    );
  }

  async handleCodeIssued({
    payload,
  }: VerificationCodeIssuedEvent): Promise<void> {
    if (!(await this.codes.isLive(payload.codeId))) return;

    if (payload.purpose === 'email_verification') {
      await this.mail.send(
        verificationEmail(payload.email, payload.name, payload.code),
      );
      return;
    }

    if (payload.purpose === 'password_reset') {
      await this.mail.send(
        passwordResetEmail(payload.email, payload.name, payload.code),
      );
    }
  }

  async handlePasswordChanged({
    payload,
  }: PasswordChangedEvent): Promise<void> {
    await this.mail.send(
      passwordChangedEmail(payload.email, payload.name, payload.changedAt),
    );
  }
}

export function verificationEmail(
  to: string,
  name: string,
  code: string,
): MailMessage {
  const safeName = escapeHtml(name);
  return {
    to,
    subject: 'Your DOCURA verification code',
    text:
      `Hi ${name},\n\nYour DOCURA verification code is ${code}.\n` +
      `It expires in 3 minutes and can be used once.\n\n` +
      `If you didn't create a DOCURA account, you can ignore this email.`,
    html:
      `<p>Hi ${safeName},</p>` +
      `<p>Your DOCURA verification code is:</p>` +
      `<p style="font-size:28px;font-weight:bold;letter-spacing:8px">${code}</p>` +
      `<p>It expires in <strong>3 minutes</strong> and can be used once.</p>` +
      `<p>If you didn't create a DOCURA account, you can ignore this email.</p>`,
  };
}

export function passwordResetEmail(
  to: string,
  name: string,
  code: string,
): MailMessage {
  const safeName = escapeHtml(name);
  return {
    to,
    subject: 'Reset your DOCURA password',
    text:
      `Hi ${name},\n\nYour DOCURA password reset code is ${code}.\n` +
      `It expires in 3 minutes and can be used once.\n\n` +
      `If you didn't request a password reset, you can ignore this email. Your password will not change.`,
    html:
      `<p>Hi ${safeName},</p>` +
      `<p>We received a request to reset your DOCURA password. Your password reset code is:</p>` +
      `<p style="font-size:28px;font-weight:bold;letter-spacing:8px">${code}</p>` +
      `<p>It expires in 3 minutes and can be used once.</p>` +
      `<p>If you didn't request a password reset, you can ignore this email. Your password will not change.</p>`,
  };
}

export function passwordChangedEmail(
  to: string,
  name: string,
  changedAt: string,
): MailMessage {
  const safeName = escapeHtml(name);
  const when = new Date(changedAt).toUTCString();
  return {
    to,
    subject: 'Your DOCURA password was changed',
    text:
      `Hi ${name},\n\nYour DOCURA password was changed on ${when}.\n` +
      `All active sessions were signed out for security.\n\n` +
      `If you did not make this change, please contact support immediately.`,
    html:
      `<p>Hi ${safeName},</p>` +
      `<p>Your DOCURA password was changed on <strong>${escapeHtml(when)}</strong>.</p>` +
      `<p>All active sessions were signed out for security.</p>` +
      `<p>If you did not make this change, please contact support immediately.</p>`,
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
