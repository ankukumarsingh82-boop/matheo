const JOIN_TOKEN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const JOIN_TOKEN_LENGTH = 8;

export function randomSchoolJoinToken() {
  let token = '';
  for (let i = 0; i < JOIN_TOKEN_LENGTH; i += 1) {
    token += JOIN_TOKEN_ALPHABET[Math.floor(Math.random() * JOIN_TOKEN_ALPHABET.length)];
  }
  return token;
}

export function isUniqueConstraintError(error: unknown) {
  return Boolean(
    error
    && typeof error === 'object'
    && 'code' in error
    && (error as { code?: string }).code === 'P2002',
  );
}
