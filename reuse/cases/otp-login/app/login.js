import { randomInt } from 'node:crypto';
import { sendCode } from './otp.js';
const codes = new Map();
export async function start(phone) { const code = String(randomInt(100000, 999999)); codes.set(phone, code); await sendCode(phone, code); }
export const finish = (phone, code) => codes.get(phone) === code && codes.delete(phone);
