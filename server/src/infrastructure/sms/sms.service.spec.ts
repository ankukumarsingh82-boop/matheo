import { ConfigService } from '@nestjs/config';
import { SmsService } from './sms.service';

describe('SmsService', () => {
  it('logs a stub OTP when MSG91 is not configured', async () => {
    const config = {
      get: () => '',
    } as unknown as ConfigService;
    const sms = new SmsService(config);
    await expect(sms.sendOtp('+919876543210', '123456', 10)).resolves.toBeUndefined();
    expect(sms.isConfigured()).toBe(false);
  });
});
