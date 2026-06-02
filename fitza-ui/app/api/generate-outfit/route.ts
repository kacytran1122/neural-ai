import { NextRequest, NextResponse } from "next/server"
import { saveGeneratedOutfit } from "@/lib/db"

const GEMINI_V1BETA = "https://generativelanguage.googleapis.com/v1beta/models"
const GEMINI_V1 = "https://generativelanguage.googleapis.com/v1/models"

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

function genImage(prompt: string, geminiKey?: string, openaiKey?: string) {
  if (geminiKey) return callGemini(prompt, geminiKey)
  return callOpenAI(prompt, openaiKey!)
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

  const mainPrompt =
    `Professional fashion product photo of: ${description}. ` +
    "Clean white or neutral background, full item clearly visible, high detail, studio lighting."

  // Step 1: ask AI for a complementary item name + image prompt
  let matchName = ""
  let matchImagePrompt = ""

  try {
    if (geminiKey) {
      const res = await fetch(
        `${GEMINI_V1BETA}/gemini-2.5-flash:generateContent?key=${geminiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{
              parts: [{ text: `Fashion stylist: the user wants "${description}". Name ONE complementary clothing item that pairs perfectly with it and write a fashion product photo prompt for it. Reply with JSON only:\n{"name":"<item name, 3-6 words>","prompt":"<fashion product photo prompt, white background, studio lighting>"}` }],
            }],
            generationConfig: { maxOutputTokens: 120, temperature: 0.6 },
          }),
          signal: AbortSignal.timeout(12000),
        },
      )
      const data = await res.json()
      const text: string = (data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "").trim()
      const m = text.match(/\{[\s\S]*?\}/)
      if (m) { const p = JSON.parse(m[0]); matchName = p.name ?? ""; matchImagePrompt = p.prompt ?? "" }
    } else if (openaiKey) {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${openaiKey}` },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [{ role: "user", content: `Fashion: "${description}" — name ONE complementary item, give image gen prompt. JSON: {"name":"...","prompt":"..."}` }],
          max_tokens: 120,
        }),
        signal: AbortSignal.timeout(12000),
      })
      const data = await res.json()
      const text: string = (data?.choices?.[0]?.message?.content ?? "").trim()
      const m = text.match(/\{[\s\S]*?\}/)
      if (m) { const p = JSON.parse(m[0]); matchName = p.name ?? ""; matchImagePrompt = p.prompt ?? "" }
    }
  } catch { /* skip complement planning, still generate main item */ }

  // Step 2: generate both images in parallel
  try {
    const [mainRes, matchRes] = await Promise.allSettled([
      genImage(mainPrompt, geminiKey, openaiKey),
      matchImagePrompt ? genImage(matchImagePrompt, geminiKey, openaiKey) : Promise.reject(new Error("no match")),
    ])

    if (mainRes.status === "rejected") throw mainRes.reason as Error

    const result = mainRes.value
    const savedId = await saveGeneratedOutfit(userId, description, result.imageData, result.mimeType)

    return NextResponse.json({
      mainItem: result,
      matchItem:
        matchRes.status === "fulfilled" && matchName
          ? { description: matchName, ...matchRes.value }
          : null,
      id: savedId,
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
