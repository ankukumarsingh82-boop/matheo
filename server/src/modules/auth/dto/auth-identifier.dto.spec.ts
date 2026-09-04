import { validate } from 'class-validator';
import { AuthIdentifierDto, FinishSignupDto } from './auth-identifier.dto';
import { LoginDto } from './login.dto';

const pipeOptions = { whitelist: true, forbidNonWhitelisted: true };

describe('AuthIdentifierDto', () => {
  it('accepts email only', async () => {
    const dto = Object.assign(new AuthIdentifierDto(), { email: 'ada@example.com' });
    expect(await validate(dto, pipeOptions)).toHaveLength(0);
  });

  it('rejects phone only', async () => {
    const dto = Object.assign(new AuthIdentifierDto(), { phone: '9876543210' });
    expect(await validate(dto, pipeOptions)).not.toHaveLength(0);
  });

  it('rejects email plus phone', async () => {
    const dto = Object.assign(new AuthIdentifierDto(), { email: 'ada@example.com', phone: '9876543210' });
    expect(await validate(dto, pipeOptions)).not.toHaveLength(0);
  });

  it('rejects empty identifier', async () => {
    const dto = new AuthIdentifierDto();
    expect(await validate(dto, pipeOptions)).not.toHaveLength(0);
  });
});

describe('LoginDto', () => {
  it('requires password plus email', async () => {
    const dto = Object.assign(new LoginDto(), { email: 'ada@example.com', password: 'password1' });
    expect(await validate(dto, pipeOptions)).toHaveLength(0);
    const missing = Object.assign(new LoginDto(), { password: 'password1' });
    expect(await validate(missing, pipeOptions)).not.toHaveLength(0);
    const phoneOnly = Object.assign(new LoginDto(), { phone: '9876543210', password: 'password1' });
    expect(await validate(phoneOnly, pipeOptions)).not.toHaveLength(0);
  });
});

describe('FinishSignupDto', () => {
  it('requires ticket, name, and password', async () => {
    const dto = Object.assign(new FinishSignupDto(), {
      ticket: 'ticket-1',
      name: 'Ada',
      password: 'password1',
    });
    expect(await validate(dto, pipeOptions)).toHaveLength(0);
  });
});
