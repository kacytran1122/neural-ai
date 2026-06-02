import { NextRequest, NextResponse } from "next/server"

export const maxDuration = 120

const GEMINI_V1BETA = "https://generativelanguage.googleapis.com/v1beta/models"

async function generateImage(
  prompt: string,
  geminiKey?: string,
  openaiKey?: string,
): Promise<{ imageData: string; mimeType: string }> {
  if (geminiKey) {
    try {
      const res = await fetch(
        `${GEMINI_V1BETA}/gemini-2.0-flash-exp:generateContent?key=${geminiKey}`,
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
      if (!res.ok) throw new Error(`gemini: ${data?.error?.message ?? res.status}`)
      const parts: Array<{ inlineData?: { data: string; mimeType: string } }> =
        data?.candidates?.[0]?.content?.parts ?? []
      const img = parts.find((p) => p.inlineData)
      if (!img) throw new Error("no image part")
      return { imageData: img.inlineData!.data, mimeType: img.inlineData!.mimeType ?? "image/png" }
    } catch { /* fall through to Imagen3 */ }

    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1/models/imagen-3.0-generate-002:predict?key=${geminiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ instances: [{ prompt }], parameters: { sampleCount: 1 } }),
          signal: AbortSignal.timeout(45000),
        },
      )
      const data = await res.json()
      if (!res.ok) throw new Error(`imagen3: ${data?.error?.message ?? res.status}`)
      const pred = data?.predictions?.[0]
      if (!pred?.bytesBase64Encoded) throw new Error("no image")
      return { imageData: pred.bytesBase64Encoded, mimeType: pred.mimeType ?? "image/png" }
    } catch { /* fall through to OpenAI */ }
  }

  if (!openaiKey) throw new Error("No AI key configured")
  const res = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${openaiKey}` },
    body: JSON.stringify({ model: "gpt-image-1", prompt, n: 1, size: "1024x1024" }),
    signal: AbortSignal.timeout(120000),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data?.error?.message ?? `OpenAI ${res.status}`)
  const b64: string | undefined = data?.data?.[0]?.b64_json
  if (!b64) throw new Error("OpenAI returned no image")
  return { imageData: b64, mimeType: "image/png" }
}

type Analysis = {
  notClothing: boolean
  rating: number
  verdict: string
  feedback: string
  suggestions: { name: string; prompt: string }[]
}

function buildPrompt(question: string, imageCount: number): string {
  const clothingCheck = `IMPORTANT: First check whether ALL ${imageCount} image(s) show clothing items or fashion accessories. If ANY image does not show clothing, respond ONLY with:
{"notClothing":true,"rating":0,"verdict":"","feedback":"","suggestions":[]}`

  if (imageCount > 1) {
    return `${clothingCheck}

If ALL images show clothing, rate how well these ${imageCount} items match together as an outfit combination.
User question: "${question}"

Respond with valid JSON only — no markdown, no code fences:
{"notClothing":false,"rating":8,"verdict":"Great match","feedback":"2-3 sentences on color harmony, style compatibility, and occasion fit.","suggestions":[{"name":"Item name (3-5 words)","prompt":"Professional fashion product photo of [item], white background, studio lighting, full item visible"},{"name":"Item name (3-5 words)","prompt":"Professional fashion product photo of [item], white background, studio lighting, full item visible"}]}`
  }

  return `${clothingCheck}

If the image shows clothing, analyze and rate it.
User question: "${question}"

Respond with valid JSON only — no markdown, no code fences:
{"notClothing":false,"rating":8,"verdict":"Great choice","feedback":"2-3 sentences of specific fashion feedback.","suggestions":[{"name":"Item name (3-5 words)","prompt":"Professional fashion product photo of [item], white background, studio lighting, full item visible"},{"name":"Item name (3-5 words)","prompt":"Professional fashion product photo of [item], white background, studio lighting, full item visible"}]}`
}

export async function POST(req: NextRequest) {
  const formData = await req.formData().catch(() => null)
  if (!formData) return NextResponse.json({ error: "Invalid request" }, { status: 400 })

  const files = (formData.getAll("image") as File[]).filter((f) => f instanceof File && f.size > 0)
  const question = ((formData.get("question") as string | null) ?? "").trim() ||
    (files.length > 1 ? "Do these items match well together?" : "Rate this outfit")

  if (!files.length) return NextResponse.json({ error: "At least one image is required" }, { status: 400 })

  const geminiKey = process.env.GEMINI_API_KEY
  const openaiKey = process.env.OPENAI_API_KEY
  if (!geminiKey && !openaiKey) {
    return NextResponse.json({ error: "AI not configured — set GEMINI_API_KEY or OPENAI_API_KEY" }, { status: 503 })
  }

  // Read all files as base64
  const imageBuffers = await Promise.all(
    files.slice(0, 5).map(async (f) => ({
      data: Buffer.from(await f.arrayBuffer()).toString("base64"),
      mimeType: f.type || "image/jpeg",
    })),
  )

  const analysisPrompt = buildPrompt(question, imageBuffers.length)
  let analysis: Analysis | null = null

  // Step 1: vision analysis
  if (geminiKey) {
    try {
      const imageParts = imageBuffers.map((img) => ({
        inlineData: { data: img.data, mimeType: img.mimeType },
      }))
      const res = await fetch(
        `${GEMINI_V1BETA}/gemini-2.5-flash:generateContent?key=${geminiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [...imageParts, { text: analysisPrompt }] }],
            generationConfig: { maxOutputTokens: 600, temperature: 0.5 },
          }),
          signal: AbortSignal.timeout(30000),
        },
      )
      const data = await res.json()
      const text: string = (data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "").trim()
      const m = text.match(/\{[\s\S]*\}/)
      if (m) analysis = JSON.parse(m[0]) as Analysis
    } catch { /* fall through to OpenAI */ }
  }

  if (!analysis && openaiKey) {
    try {
      const imageContent = imageBuffers.map((img) => ({
        type: "image_url" as const,
        image_url: { url: `data:${img.mimeType};base64,${img.data}` },
      }))
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${openaiKey}` },
        body: JSON.stringify({
          model: "gpt-4o",
          messages: [{ role: "user", content: [...imageContent, { type: "text", text: analysisPrompt }] }],
          max_tokens: 600,
        }),
        signal: AbortSignal.timeout(30000),
      })
      const data = await res.json()
      const text: string = (data?.choices?.[0]?.message?.content ?? "").trim()
      const m = text.match(/\{[\s\S]*\}/)
      if (m) analysis = JSON.parse(m[0]) as Analysis
    } catch { /* fall through */ }
  }

  if (!analysis) {
    return NextResponse.json({ error: "Could not analyze the image — try again" }, { status: 500 })
  }

  // Non-clothing detected — return immediately, no image generation
  if (analysis.notClothing) {
    return NextResponse.json({ notClothing: true })
  }

  // Step 2: generate suggestion images in parallel
  const suggestionResults = await Promise.all(
    (analysis.suggestions ?? []).slice(0, 2).map((s) =>
      generateImage(s.prompt, geminiKey, openaiKey)
        .then((img) => ({ name: s.name, ...img }))
        .catch(() => null),
    ),
  )

  return NextResponse.json({
    notClothing: false,
    rating: Math.min(10, Math.max(1, Math.round(analysis.rating))),
    verdict: analysis.verdict,
    feedback: analysis.feedback,
    suggestions: suggestionResults.filter(Boolean) as { name: string; imageData: string; mimeType: string }[],
  })
}
