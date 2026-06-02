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

