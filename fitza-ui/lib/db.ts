import { neon } from "@neondatabase/serverless"

const sql = process.env.DATABASE_URL ? neon(process.env.DATABASE_URL) : null

// ── Generated outfits ────────────────────────────────────────────────────────

export async function ensureOutfitsTable() {
  if (!sql) return
  await sql`
    CREATE TABLE IF NOT EXISTS generated_outfits (
      id        SERIAL PRIMARY KEY,
      user_id   TEXT,
      description TEXT NOT NULL,
      image_data  TEXT,
      mime_type   TEXT DEFAULT 'image/png',
      created_at  TIMESTAMPTZ DEFAULT NOW()
    )
  `
}

export async function saveGeneratedOutfit(
  userId: string | null,
  description: string,
  imageData: string,
  mimeType: string,
): Promise<number | null> {
  if (!sql) return null
  try {
    await ensureOutfitsTable()
    const rows = await sql`
      INSERT INTO generated_outfits (user_id, description, image_data, mime_type)
      VALUES (${userId}, ${description}, ${imageData}, ${mimeType})
      RETURNING id
    `
    return (rows[0] as { id: number }).id
  } catch {
    return null
  }
}

export async function getGeneratedOutfits(userId: string): Promise<
  { id: number; description: string; image_data: string; mime_type: string; created_at: string }[]
> {
  if (!sql) return []
  try {
    await ensureOutfitsTable()
    const rows = await sql`
      SELECT id, description, image_data, mime_type, created_at
      FROM generated_outfits
      WHERE user_id = ${userId}
      ORDER BY created_at DESC
      LIMIT 50
    `
    return rows as { id: number; description: string; image_data: string; mime_type: string; created_at: string }[]
  } catch {
    return []
  }
}

// ── Wardrobe items ───────────────────────────────────────────────────────────

export type WardrobeItem = {
  id: number
  category: string
  name: string | null
  source: string
  image_data: string
  mime_type: string
  description: string | null
  created_at: string
}

async function ensureWardrobeTable() {
  if (!sql) return
  await sql`
    CREATE TABLE IF NOT EXISTS wardrobe_items (
      id          SERIAL PRIMARY KEY,
      user_id     TEXT NOT NULL,
      category    TEXT NOT NULL,
      name        TEXT,
      source      TEXT DEFAULT 'upload',
      image_data  TEXT NOT NULL,
      mime_type   TEXT DEFAULT 'image/jpeg',
      description TEXT,
      created_at  TIMESTAMPTZ DEFAULT NOW()
    )
  `
}

export async function getWardrobeItems(userId: string): Promise<WardrobeItem[]> {
  if (!sql) return []
  try {
    await ensureWardrobeTable()
    const rows = await sql`
      SELECT id, category, name, source, image_data, mime_type, description, created_at
      FROM wardrobe_items
      WHERE user_id = ${userId}
      ORDER BY created_at DESC
    `
    return rows as WardrobeItem[]
  } catch {
    return []
  }
}

export async function addWardrobeItem(
  userId: string,
  category: string,
  name: string | null,
  source: string,
  imageData: string,
  mimeType: string,
  description: string | null,
): Promise<number | null> {
  if (!sql) return null
  try {
    await ensureWardrobeTable()
    const rows = await sql`
      INSERT INTO wardrobe_items (user_id, category, name, source, image_data, mime_type, description)
      VALUES (${userId}, ${category}, ${name}, ${source}, ${imageData}, ${mimeType}, ${description})
      RETURNING id
    `
    return (rows[0] as { id: number }).id
  } catch {
    return null
  }
}

export async function deleteWardrobeItem(id: number, userId: string): Promise<boolean> {
  if (!sql) return false
  try {
    await sql`DELETE FROM wardrobe_items WHERE id = ${id} AND user_id = ${userId}`
    return true
  } catch {
    return false
  }
}

export async function getWardrobeItemsByIds(ids: number[], userId: string): Promise<WardrobeItem[]> {
  if (!sql || !ids.length) return []
  try {
    const rows = await sql`
      SELECT id, category, image_data, mime_type
      FROM wardrobe_items
      WHERE user_id = ${userId} AND id = ANY(${ids})
    `
    return rows as WardrobeItem[]
  } catch {
    return []
  }
}
