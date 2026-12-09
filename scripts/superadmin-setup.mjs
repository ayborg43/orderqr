#!/usr/bin/env node
// Makes the values for the platform super admin login (/superadmin), so no plaintext password has to sit in the
// environment and sign-in needs a code from an authenticator app.
//
//   node scripts/superadmin-setup.mjs            type a password when asked (hidden); also makes a 2FA secret
//   node scripts/superadmin-setup.mjs --no-2fa   only the password hash
//   node scripts/superadmin-setup.mjs --user owner   the username shown in the authenticator app (default: owner)
//
// Put the printed SUPERADMIN_PASSWORD_HASH and SUPERADMIN_TOTP_SECRET in the environment (Dokploy: Environment tab),
// remove SUPERADMIN_PASSWORD, and redeploy. Scan the QR code (or enter the secret) in Google Authenticator, 1Password,
// Authy or similar. Nothing is stored by this script.
import crypto from "node:crypto";
import readline from "node:readline";

const args = process.argv.slice(2);
const want2fa = !args.includes("--no-2fa");
const user = args.includes("--user") ? args[args.indexOf("--user") + 1] : "owner";

function askHidden(question) {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) { // piped: read one line
      const rl = readline.createInterface({ input: process.stdin });
      rl.once("line", (l) => { rl.close(); resolve(l); });
      return;
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(question)) process.stdout.write(s); }; // hide what is typed
    rl.question(question, (a) => { rl.close(); process.stdout.write("\n"); resolve(a); });
  });
}

const password = await askHidden("Super admin password (12+ characters): ");
if (password.length < 12) { console.error("Use at least 12 characters."); process.exit(1); }
if (process.stdin.isTTY && (await askHidden("Type it again: ")) !== password) { console.error("They don't match."); process.exit(1); }

// Same scrypt hashing the server uses for staff passwords. Printed with dots instead of dollar signs because Docker
// Compose and shells treat a dollar-word in an environment value as a variable and would silently mangle the hash.
const salt = crypto.randomBytes(16).toString("base64url");
const hash = await new Promise((res, rej) => crypto.scrypt(password, salt, 32, (e, k) => (e ? rej(e) : res(k.toString("base64url")))));
console.log("\nSUPERADMIN_PASSWORD_HASH=" + `scrypt.${salt}.${hash}`);

if (want2fa) {
  const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bytes = crypto.randomBytes(20);
  let bits = "", secret = "";
  for (const b of bytes) bits += b.toString(2).padStart(8, "0");
  for (let i = 0; i < bits.length; i += 5) secret += B32[parseInt(bits.slice(i, i + 5), 2)];
  const uri = `otpauth://totp/Chopdesk:${encodeURIComponent(user)}?secret=${secret}&issuer=Chopdesk&algorithm=SHA1&digits=6&period=30`;
  console.log("SUPERADMIN_TOTP_SECRET=" + secret);
  console.log("\nAdd it to your authenticator app: scan the QR code below, or enter the secret by hand.\n" + uri + "\n");
  try {
    const QR = (await import("qrcode")).default;
    console.log(await QR.toString(uri, { type: "terminal", small: true }));
  } catch { /* the qrcode package is optional; the secret and link above are enough */ }
}
console.log("Then remove SUPERADMIN_PASSWORD, keep SUPERADMIN_USER, and redeploy.");
