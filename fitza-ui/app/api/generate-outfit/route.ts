import { NextRequest, NextResponse } from "next/server"

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models"

// Try models in order; some keys only have access to specific preview models.
const GEMINI_IMAGE_MODELS = [
  "gemini-2.0-flash-preview-image-generation",
  "gemini-2.5-flash-preview-image-generation",
]

async function callGeminiModel(
  model: string,
  prompt: string,
  apiKey: string,
): Promise<{ imageData: string; mimeType: string }> {
  const res = await fetch(`${GEMINI_BASE}/${model}:generateContent?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
    }),
    signal: AbortSignal.timeout(45000),
  })

  const data = await res.json()

  if (!res.ok) {
    const msg = data?.error?.message ?? `Gemini ${model} returned ${res.status}`
    throw new Error(msg)
  }

  const parts: Array<{ inlineData?: { data: string; mimeType: string } }> =
    data?.candidates?.[0]?.content?.parts ?? []
  const img = parts.find((p) => p.inlineData)
  if (!img) {
    const finishReason: string = data?.candidates?.[0]?.finishReason ?? "unknown"
    throw new Error(`Gemini returned no image (finishReason: ${finishReason})`)
  }
  return { imageData: img.inlineData!.data, mimeType: img.inlineData!.mimeType ?? "image/png" }
}

async function callGemini(
  prompt: string,
  apiKey: string,
): Promise<{ imageData: string; mimeType: string }> {
  let lastError = new Error("No Gemini models tried")
  for (const model of GEMINI_IMAGE_MODELS) {
    try {
      return await callGeminiModel(model, prompt, apiKey)
    } catch (err) {
      lastError = err as Error
      // If this is an auth/permission error, no point trying the next model.
      const msg = (err as Error).message.toLowerCase()
      if (msg.includes("api key") || msg.includes("permission") || msg.includes("403") || msg.includes("401")) {
        throw err
      }
    }
  }
  throw lastError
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
