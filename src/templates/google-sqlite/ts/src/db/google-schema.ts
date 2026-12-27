import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, uniqueIndex, index, check } from "drizzle-orm/sqlite-core";
import { users } from "./schema.js";

const instant = (name: string) => integer(name, { mode: "timestamp_ms" });
export const externalIdentities = sqliteTable(
  "external_identities",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    issuer: text("issuer").notNull(),
    subject: text("subject").notNull(),
    createdAt: instant("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("external_subject").on(table.issuer, table.subject),
    uniqueIndex("external_user").on(table.userId, table.issuer),
    check("external_issuer", sql`issuer = 'https://accounts.google.com'`),
    check(
      "external_subject_format",
      sql`typeof(subject) = 'text' AND length(subject) BETWEEN 1 AND 255 AND subject NOT GLOB '*[^!-~]*' AND instr(subject, char(0)) = 0`,
    ),
  ],
);

export const attempts = sqliteTable(
  "oidc_attempts",
  {
    stateHash: text("state_hash").primaryKey().notNull(),
    browserHash: text("browser_hash").notNull(),
    nonce: text("nonce").notNull(),
    purpose: text("purpose", { enum: ["login", "link", "first", "verified", "enroll"] }).notNull(),
    userId: text("user_id").references(() => users.id),
    linkDigest: text("link_digest"),
    sessionHash: text("session_hash"),
    expiresAt: instant("expires_at").notNull(),
  },
  (table) => [
    index("oidc_expiry").on(table.expiresAt),
    uniqueIndex("oidc_browser").on(table.browserHash),
    check(
      "oidc_purpose",
      sql`(purpose = 'login' AND user_id IS NULL AND session_hash IS NULL) OR (purpose IN ('link','first','verified') AND user_id IS NOT NULL AND session_hash IS NOT NULL) OR (purpose = 'enroll' AND session_hash IS NULL)`,
    ),
    check(
      "oidc_hashes",
      sql`length(state_hash) = 64 AND length(browser_hash) = 64 AND (session_hash IS NULL OR length(session_hash) = 64)`,
    ),
  ],
);
