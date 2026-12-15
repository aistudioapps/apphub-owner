// Makes the three sign-in settings for the owner dashboard: node scripts/owner-init.mjs you@example.com
// Prints OWNER_PASSWORD_HASH and OWNER_TOTP_SECRET (type the secret into an authenticator app) and a new password if none was given in OWNER_PASSWORD.
// Nothing is written to a file: copy the lines into the hosting settings (Vercel -> Settings -> Environment Variables).
import { randomBytes, scryptSync } from "node:crypto";

const email = process.argv[2];
if (!email || !email.includes("@")) {
  console.error("Usage: node scripts/owner-init.mjs you@example.com   (optionally OWNER_PASSWORD=... in the environment)");
  process.exit(1);
}
const password = process.env.OWNER_PASSWORD || randomBytes(15).toString("base64url");
const salt = randomBytes(16);
const hash = `scrypt$${salt.toString("base64url")}$${scryptSync(password, salt, 64).toString("base64url")}`;
const b32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
let bits = 0, value = 0, totp = "";
for (const b of randomBytes(20)) { value = (value << 8) | b; bits += 8; while (bits >= 5) { totp += b32[(value >>> (bits - 5)) & 31]; bits -= 5; } }
if (bits) totp += b32[(value << (5 - bits)) & 31];

console.log("Put these in the hosting settings of the owner dashboard:\n");
console.log(`OWNER_EMAIL=${email.trim().toLowerCase()}`);
console.log(`OWNER_PASSWORD_HASH=${hash}`);
console.log(`OWNER_TOTP_SECRET=${totp}`);
console.log(`INSTALL_SECRET_KEY=${randomBytes(32).toString("hex")}   # never change once installations exist`);
console.log(`SESSION_SECRET=${randomBytes(32).toString("hex")}`);
console.log(`\nYour password (not stored anywhere else): ${password}`);
console.log(`Authenticator app: add an account by key, type ${totp} (time-based, 6 digits)`);
console.log(`Or scan: otpauth://totp/App%20Hub%20Owner:${encodeURIComponent(email)}?secret=${totp}&issuer=App%20Hub%20Owner`);
