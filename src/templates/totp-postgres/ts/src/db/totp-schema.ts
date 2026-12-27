import { sql } from "drizzle-orm";
import { pgTable, uuid, integer, text, index, check } from "drizzle-orm/pg-core";
import { users } from "./schema.js";

export const factors = pgTable(
  "totp_factors",
  {
    userId: uuid("user_id")
      .primaryKey()
      .notNull()
      .references(() => users.id),
    version: text("version").notNull(),
    keyId: text("key_id").notNull(),
    sealed: text("sealed"),
    lastStep: integer("last_step").notNull(),
  },
  () => [
    check(
      "totp_state",
      sql`(sealed is null and last_step = -1) or (sealed is not null and last_step >= 0)`,
    ),
  ],
);

export const challenges = pgTable(
  "totp_challenges",
  {
    digest: text("digest").primaryKey().notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    version: text("version").notNull(),
    method: text("method").notNull(),
    transport: text("transport").notNull(),
    purpose: text("purpose").notNull(),
    binding: text("binding"),
    pending: text("pending"),
    expires: integer("expires").notNull(),
    tries: integer("tries").notNull().default(0),
  },
  (t) => [
    index("totp_user").on(t.userId),
    index("totp_expiry").on(t.expires),
    check("totp_attempts", sql`tries between 0 and 5`),
    check(
      "totp_context",
      sql`method in ('password','google') and transport in ('cookie','bearer') and purpose in ('login','setup','replace','restore','emergency')`,
    ),
  ],
);

export const backups = pgTable(
  "totp_backups",
  {
    digest: text("digest").primaryKey().notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    version: text("version").notNull(),
    reservation: text("reservation"),
    until: integer("until"),
  },
  (t) => [index("totp_backup_user").on(t.userId)],
);
