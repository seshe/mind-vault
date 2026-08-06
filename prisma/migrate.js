#!/usr/bin/env node
// Additive SQLite schema bootstrap for container startup.

import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

function databasePathFromUrl(databaseUrl) {
  if (!databaseUrl.startsWith("file:")) {
    throw new Error("DATABASE_URL must use the file: SQLite URL format");
  }

  const value = databaseUrl.slice("file:".length);
  if (!value) {
    throw new Error("DATABASE_URL does not contain a database path");
  }

  return value.startsWith("/") ? value : resolve(process.cwd(), value);
}

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

const databasePath = databasePathFromUrl(databaseUrl);
mkdirSync(dirname(databasePath), { recursive: true });

const db = new DatabaseSync(databasePath);

try {
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS "Note" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "title" TEXT NOT NULL,
      "content" TEXT NOT NULL,
      "contentIv" TEXT,
      "description" TEXT,
      "type" TEXT NOT NULL,
      "summary" TEXT,
      "tags" TEXT NOT NULL DEFAULT '[]',
      "keywords" TEXT NOT NULL DEFAULT '[]',
      "isSensitive" BOOLEAN NOT NULL DEFAULT false,
      "reason" TEXT,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" DATETIME NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "Setting" (
      "key" TEXT NOT NULL PRIMARY KEY,
      "value" TEXT NOT NULL,
      "updatedAt" DATETIME NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "Collection" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "name" TEXT NOT NULL,
      "position" INTEGER NOT NULL DEFAULT 0,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" DATETIME NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "NoteCollection" (
      "noteId" TEXT NOT NULL,
      "collectionId" TEXT NOT NULL,
      "addedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "NoteCollection_pkey" PRIMARY KEY ("noteId", "collectionId"),
      CONSTRAINT "NoteCollection_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "Note"("id") ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT "NoteCollection_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "Collection"("id") ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE INDEX IF NOT EXISTS "Note_type_idx" ON "Note"("type");
    CREATE INDEX IF NOT EXISTS "Note_isSensitive_idx" ON "Note"("isSensitive");
    CREATE INDEX IF NOT EXISTS "Note_createdAt_idx" ON "Note"("createdAt");
    CREATE INDEX IF NOT EXISTS "Collection_position_idx" ON "Collection"("position");
    CREATE INDEX IF NOT EXISTS "NoteCollection_collectionId_idx" ON "NoteCollection"("collectionId");
  `);

  console.log("[mindvault] schema bootstrap complete");
} finally {
  db.close();
}
