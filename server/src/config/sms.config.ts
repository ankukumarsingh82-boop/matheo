import { registerAs } from '@nestjs/config';

export default registerAs('sms', () => ({
  authKey: process.env.MSG91_AUTH_KEY ?? '',
  templateId: process.env.MSG91_OTP_TEMPLATE_ID ?? '',
  senderId: process.env.MSG91_SENDER_ID ?? 'VEDORA',
  baseUrl: process.env.MSG91_API_BASE_URL ?? 'https://control.msg91.com/api/v5',
}));
