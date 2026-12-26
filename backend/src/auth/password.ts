import { hash, verify } from "@node-rs/argon2";

// Argon2id with the settings OWASP recommends: 19 MiB of memory, 2 passes, 1 lane.
// The library uses Argon2id by default.
const options = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export const hashPassword = (password: string): Promise<string> => hash(password, options);

let decoy: Promise<string> | undefined;

/**
 * Checks a password. When the account does not exist it checks against a decoy, so the answer
 * takes the same time and does not reveal which emails have accounts.
 */
export async function checkPassword(storedHash: string | undefined, password: string): Promise<boolean> {
  decoy ??= hashPassword("this password belongs to nobody");
  const matches = await verify(storedHash ?? (await decoy), password);
  return storedHash !== undefined && matches;
}

// Long enough for the length rule, yet among the first guesses of any attacker.
const tooCommon = new Set([
  "1234567890", "12345678910", "0123456789", "0987654321", "1111111111", "0000000000", "qwertyuiop", "1q2w3e4r5t",
  "password12", "password123", "password1234", "passwordpassword", "iloveyou123", "administrator", "welcome123",
  "qwerty12345", "qwerty123456", "abcdefghij", "abc1234567", "ethiopia123", "addisababa", "addisababa123",
]);

/** Returns what is wrong with a new password, or undefined when it is fine. */
export function passwordProblem(password: string, email: string): string | undefined {
  const lower = password.toLowerCase();
  if (tooCommon.has(lower)) return "This password is one of the first that attackers try. Choose another.";
  if (lower === email.toLowerCase()) return "Do not use your email address as your password.";
  return undefined;
}
