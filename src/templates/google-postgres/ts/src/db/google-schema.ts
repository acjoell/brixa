import { sql } from "drizzle-orm";
import { pgTable, text, uuid, timestamp, uniqueIndex, check } from "drizzle-orm/pg-core";
import { users } from "./schema.js";

const instant = (name: string) => timestamp(name, { withTimezone: true });
export const externalIdentities = pgTable(
  "external_identities",
  {
    userId: uuid("user_id")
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
    check("external_subject_format", sql`subject ~ '^[!-~]{1,255}$'`),
  ],
);
