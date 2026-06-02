import { NextRequest, NextResponse } from "next/server"
import { getWardrobeItemsByIds } from "@/lib/db"

export const maxDuration = 120

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const itemIds: number[] = (body?.itemIds ?? []).map(Number).filter(Boolean)
  const userId: string | null = body?.userId ?? null

  if (!itemIds.length) return NextResponse.json({ error: "No items selected" }, { status: 400 })
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

  const geminiKey = process.env.GEMINI_API_KEY
  const openaiKey = process.env.OPENAI_API_KEY
  if (!geminiKey && !openaiKey) {
    return NextResponse.json({ error: "AI not configured — set GEMINI_API_KEY or OPENAI_API_KEY" }, { status: 503 })
  }

  const items = await getWardrobeItemsByIds(itemIds, userId)
  if (!items.length) return NextResponse.json({ error: "Items not found" }, { status: 404 })

  // Step 1: describe the clothing items with Gemini vision (or GPT-4o)
  let outfitDescription = ""

  if (geminiKey) {
    try {
      const parts = [
        ...items.map((item) => ({ inlineData: { data: item.image_data, mimeType: item.mime_type } })),
        {
          text: `Describe these ${items.length} clothing item(s) for a fashion illustration. Write a single outfit description (under 150 words) for generating a cute anime girl wearing ALL items together. Just the illustration prompt text, no intro.`,
        },
      ]
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: { maxOutputTokens: 250, temperature: 0.4 },
          }),
          signal: AbortSignal.timeout(30000),
        },
      )
      const data = await res.json()
      outfitDescription = (data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "").trim()
    } catch { /* fall through */ }
  } else if (openaiKey) {
    try {
      const content = [
        ...items.map((item) => ({
          type: "image_url" as const,
          image_url: { url: `data:${item.mime_type};base64,${item.image_data}` },
        })),
        {
          type: "text" as const,
          text: `Describe these clothing items as a single outfit prompt for an anime fashion illustration. Under 150 words. Just the prompt.`,
        },
      ]
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${openaiKey}` },
        body: JSON.stringify({
          model: "gpt-4o",
          messages: [{ role: "user", content }],
          max_tokens: 250,
        }),
        signal: AbortSignal.timeout(30000),
      })
      const data = await res.json()
      outfitDescription = (data?.choices?.[0]?.message?.content ?? "").trim()
    } catch { /* fall through */ }
  }

  if (!outfitDescription) {
    outfitDescription = items.map((i) => i.category).join(", ") + " outfit"
  }

  // Step 2: Generate the avatar image
  const avatarPrompt =
    `Cute full-body anime-style fashion illustration of a stylish girl wearing: ${outfitDescription}. ` +
    "Natural standing pose, soft pastel background, high quality anime fashion art, full body visible."

  if (geminiKey) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-exp:generateContent?key=${geminiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: avatarPrompt }] }],
            generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
          }),
          signal: AbortSignal.timeout(60000),
        },
      )
      const data = await res.json()
      const imgPart = (data?.candidates?.[0]?.content?.parts ?? []).find(
        (p: { inlineData?: unknown }) => p.inlineData,
      ) as { inlineData: { data: string; mimeType: string } } | undefined

      if (imgPart) {
        return NextResponse.json({
          imageData: imgPart.inlineData.data,
          mimeType: imgPart.inlineData.mimeType || "image/png",
        })
      }
    } catch { /* fall through to OpenAI */ }
  }

  if (openaiKey) {
    try {
      const res = await fetch("https://api.openai.com/v1/images/generations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${openaiKey}` },
        body: JSON.stringify({ model: "gpt-image-1", prompt: avatarPrompt, n: 1, size: "1024x1024" }),
        signal: AbortSignal.timeout(120000),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error?.message ?? `OpenAI ${res.status}`)
      const b64: string | undefined = data?.data?.[0]?.b64_json
      if (b64) return NextResponse.json({ imageData: b64, mimeType: "image/png" })
    } catch (err) {
      return NextResponse.json({ error: (err as Error).message }, { status: 500 })
    }
  }

  return NextResponse.json({ error: "Image generation failed" }, { status: 500 })
}
