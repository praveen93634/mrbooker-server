import { argon2id, hash, verify } from 'argon2';

const ARGON2_OPTIONS = {
  type: argon2id,
  memoryCost: 65536, // 64 MiB
  timeCost: 3,
  parallelism: 1,
} as const;

export const hashPassword = async (password: string): Promise<string> =>
  hash(password, ARGON2_OPTIONS);

export const verifyPassword = async (
  password: string,
  storedHash: string,
): Promise<boolean> => {
  if (!storedHash) {
    return false;
  }

  try {
    return await verify(storedHash, password);
  } catch {
    return false;
  }
};
