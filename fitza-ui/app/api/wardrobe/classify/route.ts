import { NextRequest, NextResponse } from "next/server"

const VALID_CATEGORIES = ["dress", "top", "bottom", "jacket", "shoes", "hair", "accessories"]

export async function POST(req: NextRequest) {
  const formData = await req.formData().catch(() => null)
  if (!formData) return NextResponse.json({ category: "accessories" })

  const file = formData.get("image") as File | null
  if (!file) return NextResponse.json({ category: "accessories" })

  const geminiKey = process.env.GEMINI_API_KEY
  if (!geminiKey) return NextResponse.json({ category: "accessories" })

  const buffer = await file.arrayBuffer()
  const base64 = Buffer.from(buffer).toString("base64")
  const mimeType = file.type || "image/jpeg"

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            parts: [
              { inlineData: { data: base64, mimeType } },
              { text: "Classify this clothing item. Reply with ONLY one word from this list: dress, top, bottom, jacket, shoes, hair, accessories" },
            ],
          }],
          generationConfig: { maxOutputTokens: 10, temperature: 0.1 },
        }),
        signal: AbortSignal.timeout(12000),
      },
    )
    const data = await res.json()
    const text: string = (data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "").trim().toLowerCase()
    const category = VALID_CATEGORIES.find((v) => text.includes(v)) ?? "accessories"
    return NextResponse.json({ category })
  } catch {
    return NextResponse.json({ category: "accessories" })
  }
}
