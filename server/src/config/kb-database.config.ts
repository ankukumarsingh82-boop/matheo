import { registerAs } from '@nestjs/config';

export default registerAs('kbDatabase', () => ({
  url: process.env.KB_DATABASE_URL ?? '',
  enabled: Boolean(process.env.KB_DATABASE_URL?.trim()),
}));
