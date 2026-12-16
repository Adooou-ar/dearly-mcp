import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const notes = sqliteTable("notes", {
  owner: text("owner").notNull(),
  slot: text("slot").notNull(),
  note: text("note").notNull(),
  proof: text("proof").notNull(),
  digest: text("digest").notNull(),
  created: integer("created").notNull(),
  unlock: integer("unlock").notNull()
}, table => [primaryKey({ columns: [table.owner, table.slot] })]);

export const presents = sqliteTable("presents", {
  owner: text("owner").notNull(),
  slot: text("slot").notNull(),
  title: text("title").notNull(),
  eventDate: text("event_date").notNull(),
  prepare: integer("prepare").notNull(),
  unlock: integer("unlock").notNull(),
  recipient: text("recipient").notNull(),
  sender: text("sender").notNull(),
  state: text("state").notNull(),
  preset: text("preset"),
  greeting: text("greeting"),
  card: text("card"),
  kind: text("kind"),
  extra: text("extra"),
  sealed: integer("sealed"),
  released: integer("released"),
  opened: integer("opened"),
  token: text("token").notNull().unique()
}, table => [primaryKey({ columns: [table.owner, table.slot] })]);
