import bcrypt from 'bcryptjs';

const SALT_ROUNDS = Number(process.env.BCRYPT_ROUNDS || 12);

export const hashPassword = (plain) => bcrypt.hash(plain, SALT_ROUNDS);
export const comparePassword = (plain, hash) => bcrypt.compare(plain, hash);
