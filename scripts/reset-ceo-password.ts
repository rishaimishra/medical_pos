/**
 * CLI Utility Script to Reset a Platform CEO Password (`PlatformUser`)
 *
 * Usage:
 *   node ./node_modules/tsx/dist/cli.mjs scripts/reset-ceo-password.ts <new_password> [username_or_email]
 * Or via env vars:
 *   NEW_CEO_PASSWORD=<new_password> [CEO_IDENTIFIER=<username_or_email>] node ./node_modules/tsx/dist/cli.mjs scripts/reset-ceo-password.ts
 */

import fs from "fs";
import path from "path";

/** Loads `.env` key-value pairs into `process.env` when `DATABASE_URL` is not already set. */
function loadLocalEnv(): void {
  if (process.env.DATABASE_URL) return;

  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;

  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;

    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }

    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

async function main(): Promise<void> {
  loadLocalEnv();

  const newPassword = String(process.argv[2] ?? process.env.NEW_CEO_PASSWORD ?? "");
  const identifier = (process.argv[3] ?? process.env.CEO_IDENTIFIER ?? "").trim();

  if (newPassword.length < 8) {
    console.error("Error: New CEO password must be at least 8 characters long.");
    console.error(
      "Usage: node ./node_modules/tsx/dist/cli.mjs scripts/reset-ceo-password.ts <new_password> [username_or_email]"
    );
    process.exit(1);
  }

  const [{ prisma }, { hashPassword, verifyPassword }] = await Promise.all([
    import("../src/lib/prisma"),
    import("../src/lib/auth"),
  ]);

  try {
    const whereClause = identifier
      ? {
          OR: [
            { username: { equals: identifier, mode: "insensitive" as const } },
            { email: { equals: identifier, mode: "insensitive" as const } },
          ],
        }
      : { role: "ceo" };

    const targets = await prisma.platformUser.findMany({
      where: whereClause,
      select: { id: true, name: true, username: true, email: true, role: true, active: true },
    });

    if (targets.length === 0) {
      console.error(
        identifier
          ? `Error: No platform user found matching "${identifier}".`
          : 'Error: No PlatformUser found with role="ceo". Run scripts/seed-super-admin.ts first.'
      );
      process.exit(1);
    }

    const passwordHash = await hashPassword(newPassword);
    const verifiedHash = await verifyPassword(newPassword, passwordHash);
    if (!verifiedHash) {
      throw new Error("Generated BCrypt hash failed self-verification.");
    }

    const now = new Date();
    for (const user of targets) {
      await prisma.$transaction(async (tx) => {
        await tx.platformUser.update({
          where: { id: user.id },
          data: { password: passwordHash },
        });

        await tx.passwordResetOtp.updateMany({
          where: { panel: "super_admin", targetUserId: user.id, usedAt: null },
          data: { usedAt: now },
        });

        await tx.loginAttempt.deleteMany({
          where: {
            context: {
              in: [
                "super_admin",
                `super_admin:${user.username.toLowerCase()}`.slice(0, 50),
                `super_admin:${user.email.toLowerCase()}`.slice(0, 50),
              ],
            },
          },
        });

        await tx.platformAuditLog.create({
          data: {
            platformUserId: user.id,
            action: "PLATFORM_CEO_PASSWORD_RESET_CLI",
            entity: "platform_users",
            entityId: user.id,
            details: JSON.stringify({
              username: user.username,
              email: user.email,
              role: user.role,
            }),
            ipAddress: "127.0.0.1",
          },
        });
      });

      console.log(
        `✔ Password updated for ${user.role} account id=${user.id}, username="${user.username}", email="${user.email}", active=${user.active}`
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("CEO password reset error:", err);
  process.exit(1);
});
