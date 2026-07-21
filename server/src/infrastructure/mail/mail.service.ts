import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmailClient } from '@azure/communication-email';
import nodemailer, { type Transporter } from 'nodemailer';

type MailProvider = 'azure' | 'smtp' | 'stub';

/**
 * Real email delivery priority:
 * 1) Azure Communication Services Email — AZURE_COMMUNICATION_CONNECTION_STRING
 * 2) Generic SMTP (Nodemailer) — SMTP_HOST (+ optional SMTP_USER/SMTP_PASS)
 * 3) Stub — console logs only (local/dev)
 *
 * MAIL_FROM must be a verified sender for the chosen provider
 * (ACS: DoNotReply@<resource>.azurecomm.net or your custom domain).
 */
@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger(MailService.name);
  private provider: MailProvider = 'stub';
  private emailClient: EmailClient | null = null;
  private transporter: Transporter | null = null;

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    const acsConnection =
      this.config.get<string>('AZURE_COMMUNICATION_CONNECTION_STRING')?.trim()
      || this.config.get<string>('COMMUNICATION_SERVICES_CONNECTION_STRING')?.trim();

    if (acsConnection) {
      this.emailClient = new EmailClient(acsConnection);
      this.provider = 'azure';
      this.logger.log('Mail provider: Azure Communication Services Email');
      return;
    }

    const host = this.config.get<string>('SMTP_HOST')?.trim();
    if (host) {
      const port = Number(this.config.get<string>('SMTP_PORT') ?? 587);
      const user = this.config.get<string>('SMTP_USER')?.trim();
      const pass = this.config.get<string>('SMTP_PASS') ?? '';
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: user ? { user, pass } : undefined,
      });
      this.provider = 'smtp';
      this.logger.log(`Mail provider: SMTP → ${host}:${port}`);
      return;
    }

    this.provider = 'stub';
    this.logger.warn(
      'Mail provider: stub (set AZURE_COMMUNICATION_CONNECTION_STRING or SMTP_HOST for real delivery)',
    );
  }

  getProvider(): MailProvider {
    return this.provider;
  }

  private appUrl(): string {
    return this.config.get<string>('app.webOrigin') ?? 'http://localhost:5173';
  }

  private mailFrom(): string {
    return (
      this.config.get<string>('MAIL_FROM')?.trim()
      || this.config.get<string>('AZURE_EMAIL_SENDER')?.trim()
      || 'noreply@edvera.app'
    );
  }

  private shouldExposeStubSecrets(): boolean {
    return this.config.get<string>('MAIL_STUB_EXPOSE_TOKENS') === 'true';
  }

  private async dispatch(to: string, subject: string, text: string, html: string): Promise<void> {
    if (this.provider === 'azure' && this.emailClient) {
      const senderAddress = this.mailFrom();
      const poller = await this.emailClient.beginSend({
        senderAddress,
        content: {
          subject,
          plainText: text,
          html,
        },
        recipients: {
          to: [{ address: to }],
        },
      });
      const result = await poller.pollUntilDone();
      this.logger.log(
        `ACS email sent → ${to} (status=${result.status}, id=${result.id ?? 'n/a'})`,
      );
      return;
    }

    if (this.provider === 'smtp' && this.transporter) {
      await this.transporter.sendMail({
        from: this.mailFrom(),
        to,
        subject,
        text,
        html,
      });
      this.logger.log(`SMTP email sent → ${to}`);
      return;
    }

    this.logger.warn(`[MAIL stub] ${subject} → ${to}`);
  }

  async sendPasswordResetEmail(to: string, token: string): Promise<void> {
    const link = `${this.appUrl()}/reset-password?token=${encodeURIComponent(token)}`;
    const subject = 'Reset your Vedora password';
    const text = `Reset your password using this link (valid for 30 minutes):\n\n${link}\n\nIf you did not request this, you can ignore this email.`;
    const html = `<p>Reset your password using this link (valid for 30 minutes):</p><p><a href="${link}">${link}</a></p><p>If you did not request this, you can ignore this email.</p>`;

    if (this.provider === 'stub') {
      this.logger.warn(`[MAIL stub] password-reset → ${to}`);
      if (this.shouldExposeStubSecrets()) {
        this.logger.warn(`           link: ${link}`);
      }
      return;
    }

    await this.dispatch(to, subject, text, html);
  }

  /** @deprecated Prefer sendEmailOtp — kept for any legacy link callers. */
  async sendEmailVerification(to: string, token: string): Promise<void> {
    const link = `${this.appUrl()}/verify-email?token=${encodeURIComponent(token)}`;
    const subject = 'Verify your Vedora email';
    const text = `Verify your email:\n\n${link}\n`;
    const html = `<p>Verify your email:</p><p><a href="${link}">${link}</a></p>`;

    if (this.provider === 'stub') {
      this.logger.warn(`[MAIL stub] verify-email → ${to}`);
      if (this.shouldExposeStubSecrets()) {
        this.logger.warn(`           link: ${link}`);
      }
      return;
    }

    await this.dispatch(to, subject, text, html);
  }

  async sendEmailOtp(to: string, code: string, ttlMinutes = 10): Promise<void> {
    const subject = 'Your Vedora verification code';
    const text = `Your Vedora verification code is ${code}.\n\nIt expires in ${ttlMinutes} minutes. If you did not create an account, you can ignore this email.`;
    const html = `<p>Your Vedora verification code is:</p><p style="font-size:28px;letter-spacing:6px;font-weight:700">${code}</p><p>It expires in ${ttlMinutes} minutes. If you did not create an account, you can ignore this email.</p>`;

    if (this.provider === 'stub') {
      this.logger.warn(`[MAIL stub] OTP → ${to}`);
      this.logger.warn(`           code: ${code}`);
      return;
    }

    await this.dispatch(to, subject, text, html);
  }
}
