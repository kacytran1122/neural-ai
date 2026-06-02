import { NextRequest, NextResponse } from "next/server"
import { addWardrobeItem, saveGeneratedOutfit } from "@/lib/db"

const GEMINI_V1BETA = "https://generativelanguage.googleapis.com/v1beta/models"
const GEMINI_V1 = "https://generativelanguage.googleapis.com/v1/models"

// Gemini 2.0 Flash — supports image output via responseModalities
async function callGeminiFlash(
  prompt: string,
  apiKey: string,
): Promise<{ imageData: string; mimeType: string }> {
  const res = await fetch(
    `${GEMINI_V1BETA}/gemini-2.0-flash-exp:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
      }),
      signal: AbortSignal.timeout(45000),
    },
  )
  const data = await res.json()
  if (!res.ok) throw new Error(`gemini-2.0-flash-exp: ${data?.error?.message ?? res.status}`)
  const parts: Array<{ inlineData?: { data: string; mimeType: string } }> =
    data?.candidates?.[0]?.content?.parts ?? []
  const img = parts.find((p) => p.inlineData)
  if (!img) {
    const reason: string = data?.candidates?.[0]?.finishReason ?? "unknown"
    throw new Error(`gemini-2.0-flash-exp: no image returned (finishReason: ${reason})`)
  }
  return { imageData: img.inlineData!.data, mimeType: img.inlineData!.mimeType ?? "image/png" }
}

// Imagen 3 — dedicated image model, uses /v1 (not /v1beta) and /predict
async function callImagen3(
  prompt: string,
  apiKey: string,
): Promise<{ imageData: string; mimeType: string }> {
  const res = await fetch(
    `${GEMINI_V1}/models/imagen-3.0-generate-002:predict?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        instances: [{ prompt }],
        parameters: { sampleCount: 1 },
      }),
      signal: AbortSignal.timeout(45000),
    },
  )
  const data = await res.json()
  if (!res.ok) throw new Error(`imagen-3: ${data?.error?.message ?? res.status}`)
  const prediction = data?.predictions?.[0]
  if (!prediction?.bytesBase64Encoded) throw new Error("imagen-3: no image returned")
  return { imageData: prediction.bytesBase64Encoded, mimeType: prediction.mimeType ?? "image/png" }
}

async function callGemini(
  prompt: string,
  apiKey: string,
): Promise<{ imageData: string; mimeType: string }> {
  const errors: string[] = []

  try {
    return await callGeminiFlash(prompt, apiKey)
  } catch (e) {
    errors.push((e as Error).message)
    const msg = (e as Error).message.toLowerCase()
    if (msg.includes("api key") || msg.includes("401") || msg.includes("403") || msg.includes("permission")) {
      throw e
    }
  }

  try {
    return await callImagen3(prompt, apiKey)
  } catch (e) {
    errors.push((e as Error).message)
  }

  throw new Error(errors.join(" | "))
}

async function callOpenAI(
  prompt: string,
  apiKey: string,
): Promise<{ imageData: string; mimeType: string }> {
  const res = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model: "gpt-image-1", prompt, n: 1, size: "1024x1024" }),
    signal: AbortSignal.timeout(120000),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data?.error?.message ?? `OpenAI returned ${res.status}`)
  const b64: string | undefined = data?.data?.[0]?.b64_json
  if (!b64) throw new Error("OpenAI returned no image data")
  return { imageData: b64, mimeType: "image/png" }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const description: string = (body?.description ?? "").trim()
  const userId: string | null = body?.userId ?? null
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
    const result = geminiKey
      ? await callGemini(prompt, geminiKey)
      : await callOpenAI(prompt, openaiKey!)

    const savedId = await saveGeneratedOutfit(userId, description, result.imageData, result.mimeType)

    // Auto-save to wardrobe so it appears in the Wardrobe page
    if (userId) {
      await addWardrobeItem(userId, "outfit", description, "generated", result.imageData, result.mimeType, description)
    }

    return NextResponse.json({ ...result, id: savedId })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
