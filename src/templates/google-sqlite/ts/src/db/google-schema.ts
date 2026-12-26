import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, uniqueIndex, check } from "drizzle-orm/sqlite-core";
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
