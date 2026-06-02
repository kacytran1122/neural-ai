import { NextRequest, NextResponse } from "next/server"

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models"

// gemini-2.0-flash-exp supports image output via responseModalities.
// Imagen 3 uses a separate /predict endpoint and is Google's dedicated image model.
async function callGeminiFlash(
  prompt: string,
  apiKey: string,
): Promise<{ imageData: string; mimeType: string }> {
  const res = await fetch(
    `${GEMINI_BASE}/gemini-2.0-flash-exp:generateContent?key=${apiKey}`,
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
  if (!res.ok) throw new Error(data?.error?.message ?? `Gemini returned ${res.status}`)

  const parts: Array<{ inlineData?: { data: string; mimeType: string } }> =
    data?.candidates?.[0]?.content?.parts ?? []
  const img = parts.find((p) => p.inlineData)
  if (!img) {
    const reason: string = data?.candidates?.[0]?.finishReason ?? "unknown"
    throw new Error(`Gemini returned no image (finishReason: ${reason})`)
  }
  return { imageData: img.inlineData!.data, mimeType: img.inlineData!.mimeType ?? "image/png" }
}

async function callImagen3(
  prompt: string,
  apiKey: string,
): Promise<{ imageData: string; mimeType: string }> {
  const res = await fetch(
    `${GEMINI_BASE}/imagen-3.0-generate-002:predict?key=${apiKey}`,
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
  if (!res.ok) throw new Error(data?.error?.message ?? `Imagen 3 returned ${res.status}`)

  const prediction = data?.predictions?.[0]
  if (!prediction?.bytesBase64Encoded) throw new Error("Imagen 3 returned no image")
  return { imageData: prediction.bytesBase64Encoded, mimeType: prediction.mimeType ?? "image/png" }
}

async function callGemini(
  prompt: string,
  apiKey: string,
): Promise<{ imageData: string; mimeType: string }> {
  // Try Gemini Flash (generative image output) first, then Imagen 3.
  try {
    return await callGeminiFlash(prompt, apiKey)
  } catch (flashErr) {
    const msg = (flashErr as Error).message.toLowerCase()
    // Auth failures — no point trying another model.
    if (msg.includes("api key") || msg.includes("401") || msg.includes("403") || msg.includes("permission")) {
      throw flashErr
    }
    // Model unavailable or no image returned — try Imagen 3.
    return await callImagen3(prompt, apiKey)
  }
}

async function callOpenAI(
  prompt: string,
  apiKey: string,
): Promise<{ imageData: string; mimeType: string }> {
  const res = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model: "dall-e-3", prompt, n: 1, size: "1024x1024", response_format: "b64_json" }),
    signal: AbortSignal.timeout(60000),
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
      return NextResponse.json({ ...result, id: null })
    }
    const result = await callOpenAI(prompt, openaiKey!)
    return NextResponse.json({ ...result, id: null })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
