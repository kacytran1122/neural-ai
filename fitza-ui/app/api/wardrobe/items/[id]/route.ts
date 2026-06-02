import { NextRequest, NextResponse } from "next/server"
import { deleteWardrobeItem } from "@/lib/db"

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const userId = req.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })
  await deleteWardrobeItem(Number(id), userId)
  return NextResponse.json({ success: true })
}
