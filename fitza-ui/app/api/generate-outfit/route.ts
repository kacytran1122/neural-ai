import { NextRequest, NextResponse } from "next/server"

const GEMINI_IMAGE_MODEL =
  "gemini-2.5-flash-preview-image-generation"
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models"

async function callGemini(
  prompt: string,
  apiKey: string,
): Promise<{ imageData: string; mimeType: string } | null> {
  const res = await fetch(`${GEMINI_BASE}/${GEMINI_IMAGE_MODEL}:generateContent?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
    }),
    signal: AbortSignal.timeout(45000),
  })
  if (!res.ok) return null
  const data = await res.json()
  const parts: Array<{ inlineData?: { data: string; mimeType: string } }> =
    data?.candidates?.[0]?.content?.parts ?? []
  const img = parts.find((p) => p.inlineData)
  return img
    ? { imageData: img.inlineData!.data, mimeType: img.inlineData!.mimeType ?? "image/png" }
    : null
}

async function callOpenAI(
  prompt: string,
  apiKey: string,
): Promise<{ imageData: string; mimeType: string }> {
  const res = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: "dall-e-3",
      prompt,
      n: 1,
      size: "1024x1024",
      response_format: "b64_json",
    }),
    signal: AbortSignal.timeout(60000),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => null)
    throw new Error(err?.error?.message ?? `OpenAI returned ${res.status}`)
  }
  const data = await res.json()
  const b64: string | undefined = data?.data?.[0]?.b64_json
  if (!b64) throw new Error("OpenAI returned no image data")
  return { imageData: b64, mimeType: "image/png" }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const description: string | undefined = (body?.description ?? "").trim()
  if (!description) {
    return NextResponse.json({ error: "Description is required" }, { status: 400 })
  }

  const geminiKey = process.env.GEMINI_API_KEY
  const openaiKey = process.env.OPENAI_API_KEY
  if (!geminiKey && !openaiKey) {
    return NextResponse.json(
      { error: "Image generation not available — set GEMINI_API_KEY or OPENAI_API_KEY" },
      { status: 503 },
    )
  }

  const prompt =
    `Professional fashion product photo of: ${description}. ` +
    "Clean white or neutral background, full item clearly visible, high detail, studio lighting."

  try {
    if (geminiKey) {
      const result = await callGemini(prompt, geminiKey)
      if (result) return NextResponse.json({ ...result, id: null })
    }
    if (openaiKey) {
      const result = await callOpenAI(prompt, openaiKey)
      return NextResponse.json({ ...result, id: null })
    }
    return NextResponse.json({ error: "Image generation failed" }, { status: 500 })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
