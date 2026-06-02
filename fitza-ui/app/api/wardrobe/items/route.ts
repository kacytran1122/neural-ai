import { NextRequest, NextResponse } from "next/server"
import { addWardrobeItem, getWardrobeItems } from "@/lib/db"

export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })
  const items = await getWardrobeItems(userId)
  return NextResponse.json(items)
}

export async function POST(req: NextRequest) {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: "DATABASE_URL is not configured — wardrobe requires a Neon DB connection" }, { status: 503 })
  }

  const formData = await req.formData().catch(() => null)
  if (!formData) return NextResponse.json({ error: "Invalid request" }, { status: 400 })

  const userId = formData.get("userId") as string | null
  const category = formData.get("category") as string | null
  const name = (formData.get("name") as string | null) || null
  const source = (formData.get("source") as string) || "upload"
  const description = (formData.get("description") as string | null) || null

  if (!userId || !category) {
    return NextResponse.json({ error: "userId and category required" }, { status: 400 })
  }

  const file = formData.get("image") as File | null
  if (!file) return NextResponse.json({ error: "Image file required" }, { status: 400 })

  const buffer = await file.arrayBuffer()
  const imageData = Buffer.from(buffer).toString("base64")
  const mimeType = file.type || "image/jpeg"

  const id = await addWardrobeItem(userId, category, name, source, imageData, mimeType, description)
  if (id === null) {
    return NextResponse.json({ error: "Failed to save item — database error" }, { status: 500 })
  }
  return NextResponse.json({ id })
}
