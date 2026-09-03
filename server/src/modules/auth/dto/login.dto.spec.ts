import { validate } from 'class-validator';
import { LoginDto, isSeededAccountEmail } from './login.dto';

function dto(email: string, password: string) {
  const body = new LoginDto();
  body.email = email;
  body.password = password;
  return body;
}

describe('LoginDto seeded accounts', () => {
  it('recognizes @edubase and @vedora.local emails', () => {
    expect(isSeededAccountEmail('prateek@edubase')).toBe(true);
    expect(isSeededAccountEmail('  Student1@Vedora.local ')).toBe(true);
    expect(isSeededAccountEmail('student@school.edu')).toBe(false);
  });

  it('accepts a seeded email and a short name password', async () => {
    const errors = await validate(dto('prateek@edubase', 'Prateek'));
    expect(errors).toHaveLength(0);
  });

  it('still requires a real email and 8+ password for normal accounts', async () => {
    const errors = await validate(dto('not-an-email', 'short'));
    const fields = errors.map((error) => error.property).sort();
    expect(fields).toEqual(['email', 'password']);
  });
});
