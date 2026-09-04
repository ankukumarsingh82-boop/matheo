import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { phoneToMsg91Mobile } from '../../common/utils/phone.util';

@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);

  constructor(private readonly config: ConfigService) {}

  isConfigured(): boolean {
    return Boolean(this.authKey() && this.templateId());
  }

  async sendOtp(e164Phone: string, code: string, ttlMinutes = 10): Promise<void> {
    const mobile = phoneToMsg91Mobile(e164Phone);
    if (!this.isConfigured()) {
      this.logger.warn(`SMS OTP stub phone=${mobile} code=${code} ttl=${ttlMinutes}m`);
      return;
    }

    const baseUrl = (this.config.get<string>('sms.baseUrl') ?? 'https://control.msg91.com/api/v5').replace(/\/$/, '');
    const response = await fetch(`${baseUrl}/otp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        authkey: this.authKey(),
      },
      body: JSON.stringify({
        template_id: this.templateId(),
        mobile,
        otp: code,
        sender: this.config.get<string>('sms.senderId') ?? 'VEDORA',
      }),
    });

    const raw = await response.text();
    if (!response.ok) {
      this.logger.warn(`MSG91 OTP failed status=${response.status} body=${raw.slice(0, 240)}`);
      throw new Error(`SMS OTP failed (${response.status})`);
    }
  }

  private authKey(): string {
    return this.config.get<string>('sms.authKey') ?? '';
  }

  private templateId(): string {
    return this.config.get<string>('sms.templateId') ?? '';
  }
}
