"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { signOut, useSession } from "next-auth/react"
import { ArrowLeft, Paperclip, Send, Sparkles, Star, X } from "lucide-react"
import Link from "next/link"

type GenerateResult = {
  mainItem: { imageData: string; mimeType: string }
  matchItem: { description: string; imageData: string; mimeType: string } | null
  combinedItem: { imageData: string; mimeType: string } | null
  matchParagraph: string | null
  id?: number | null
}

type RateResult = {
  rating: number
  verdict: string
  feedback: string
  suggestions: { name: string; imageData: string; mimeType: string }[]
}

type Message = {
  id: string
  role: "user" | "assistant"
  text: string
  uploadedImage?: { data: string; mimeType: string }
  loading?: boolean
  error?: string
  generateResult?: GenerateResult
  rateResult?: RateResult
}

const EXAMPLES = [
  "A navy blue blazer with gold buttons",
  "Floral summer dress with strappy sandals",
  "Oversized beige hoodie with wide-leg grey joggers",
  "Black leather jacket with white sneakers",
]

export default function GeneratePage() {
  const { data: session, status } = useSession()
  const userId = (session?.user as { id?: string })?.id ?? undefined

  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Describe a clothing item to generate it along with a matching piece — or attach a photo to get a style score and outfit suggestions.",
    },
  ])
  const [input, setInput] = useState("")
  const [loading, setLoading] = useState(false)
  const [attachedImage, setAttachedImage] = useState<{
    file: File
    preview: string
    mimeType: string
  } | null>(null)

  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const scrollToBottom = useCallback(() => {
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 60)
  }, [])

  useEffect(() => {
    if (session) inputRef.current?.focus()
  }, [session])

  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !file.type.startsWith("image/")) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const dataUrl = ev.target?.result as string
      setAttachedImage({ file, preview: dataUrl, mimeType: file.type || "image/jpeg" })
    }
    reader.readAsDataURL(file)
    e.target.value = ""
  }, [])

  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim()
      if ((!trimmed && !attachedImage) || loading) return

      setInput("")
      const userMsgId = `u-${Date.now()}`
      const asstMsgId = `a-${Date.now()}`
      const imageSnapshot = attachedImage
      const isRateMode = !!imageSnapshot

      setMessages((prev) => [
        ...prev,
        {
          id: userMsgId,
          role: "user",
          text: trimmed,
          uploadedImage: imageSnapshot
            ? { data: imageSnapshot.preview.split(",")[1], mimeType: imageSnapshot.mimeType }
            : undefined,
        },
        { id: asstMsgId, role: "assistant", text: "", loading: true },
      ])
      setAttachedImage(null)
      scrollToBottom()
      setLoading(true)

      try {
        if (isRateMode && imageSnapshot) {
          const fd = new FormData()
          fd.append("image", imageSnapshot.file)
          fd.append("question", trimmed || "Rate this outfit and suggest what goes with it")
          if (userId) fd.append("userId", userId)

          const resp = await fetch("/api/rate-outfit", { method: "POST", body: fd })
          if (!resp.ok) {
            const d = await resp.json().catch(() => null)
            throw new Error(d?.error || `Server returned ${resp.status}`)
          }
          const data = (await resp.json()) as RateResult
          setMessages((prev) =>
            prev.map((m) => (m.id === asstMsgId ? { ...m, loading: false, rateResult: data } : m))
          )
        } else {
          const resp = await fetch("/api/generate-outfit", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ description: trimmed, userId }),
          })
          if (!resp.ok) {
            const d = await resp.json().catch(() => null)
            throw new Error(
              d?.error ||
                (resp.status >= 500
                  ? "Could not reach the server — please try again in a moment."
                  : `Server returned ${resp.status}`),
            )
          }
          const data = await resp.json()
          setMessages((prev) =>
            prev.map((m) =>
              m.id === asstMsgId
                ? {
                    ...m,
                    loading: false,
                    generateResult: {
                      mainItem: data.mainItem,
                      matchItem: data.matchItem ?? null,
                      combinedItem: data.combinedItem ?? null,
                      matchParagraph: data.matchParagraph ?? null,
                      id: data.id,
                    },
                  }
                : m,
            ),
          )
        }
      } catch (err) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === asstMsgId ? { ...m, loading: false, error: (err as Error).message } : m,
          ),
        )
      } finally {
        setLoading(false)
        scrollToBottom()
        inputRef.current?.focus()
      }
    },
    [loading, userId, attachedImage, scrollToBottom],
  )

  if (status === "loading") {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#0a0a0a] text-white">
        <div className="flex gap-1.5">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="h-2 w-2 animate-bounce rounded-full bg-sky-400"
              style={{ animationDelay: `${i * 0.18}s` }}
            />
          ))}
        </div>
      </div>
    )
  }

  if (!session) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-6 bg-[#0a0a0a] px-6 text-white">
        <Sparkles size={40} className="text-sky-300" />
        <div className="text-center">
          <h1 className="text-2xl font-bold">Login required</h1>
          <p className="mt-2 text-sm text-white/55">
            Sign in to access the Outfit Generator and style rating.
          </p>
        </div>
        <div className="flex w-full max-w-xs flex-col gap-3">
          <Link
            href="/login"
            className="block rounded-full bg-sky-400 py-3 text-center font-semibold text-black transition hover:bg-sky-300"
          >
            Log in
          </Link>
          <Link
            href="/"
            className="block rounded-full border border-white/25 py-3 text-center font-semibold text-white/70 transition hover:bg-white/10"
          >
            Back to Home
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-screen w-screen flex-col bg-[#0a0a0a] text-white">
      {/* Header */}
      <header className="flex shrink-0 items-center gap-4 border-b border-white/10 px-5 py-4">
        <Link
          href="/"
          className="grid h-9 w-9 place-items-center rounded-full border border-white/20 text-white/60 transition hover:bg-white/10 hover:text-white"
        >
          <ArrowLeft size={18} />
        </Link>
        <div className="flex items-center gap-2">
          <Sparkles size={18} className="text-sky-300" />
          <span className="font-semibold">Outfit Generator</span>
        </div>
        <span className="ml-auto hidden text-xs text-white/30 md:block">Powered by Gemini AI</span>
        <button
          onClick={() => signOut({ callbackUrl: "/" })}
          className="rounded-full border border-white/20 px-4 py-1.5 text-xs font-semibold text-white/60 transition hover:border-white/40 hover:text-white"
        >
          Sign out
        </button>
      </header>

      {/* Chat messages */}
      <div className="flex-1 overflow-y-auto px-4 py-6 md:px-10">
        <div className="mx-auto max-w-2xl space-y-5">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex items-start gap-3 ${msg.role === "user" ? "flex-row-reverse" : ""}`}
            >
              {msg.role === "assistant" && (
                <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-sky-400/20 text-sky-300">
                  <Sparkles size={14} />
                </div>
              )}

              <div className={`max-w-[85%] ${msg.role === "user" ? "items-end" : ""}`}>
                {msg.role === "user" ? (
                  <div className="rounded-2xl rounded-tr-sm bg-sky-500 px-4 py-3 text-sm font-medium">
                    {msg.uploadedImage && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={`data:${msg.uploadedImage.mimeType};base64,${msg.uploadedImage.data}`}
                        alt="Uploaded item"
                        className="mb-2 max-h-48 w-auto rounded-xl object-contain"
                      />
                    )}
                    {msg.text ? (
                      <p>{msg.text}</p>
                    ) : msg.uploadedImage ? (
                      <p className="text-sky-100">Rate this outfit</p>
                    ) : null}
                  </div>
                ) : msg.loading ? (
                  <div className="flex items-center gap-3 rounded-2xl rounded-tl-sm border border-white/10 bg-white/5 px-5 py-4">
                    <div className="flex gap-1.5">
                      {[0, 1, 2].map((i) => (
                        <span
                          key={i}
                          className="h-2 w-2 animate-bounce rounded-full bg-sky-400"
                          style={{ animationDelay: `${i * 0.18}s` }}
                        />
                      ))}
                    </div>
                    <span className="text-sm text-white/50">Working on it…</span>
                  </div>
                ) : msg.error ? (
                  <div className="rounded-2xl rounded-tl-sm border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-300">
                    {msg.error}
                  </div>
                ) : msg.generateResult ? (
                  <div className="space-y-4 rounded-2xl rounded-tl-sm border border-white/10 bg-white/5 px-4 py-4">
                    {/* Row 1: item + match side by side */}
                    <div className="flex gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="mb-1.5 text-[10px] uppercase tracking-wide text-white/35">Your item</p>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`data:${msg.generateResult.mainItem.mimeType};base64,${msg.generateResult.mainItem.imageData}`}
                          alt="Generated item"
                          className="w-full rounded-xl object-cover aspect-square"
                        />
                      </div>
                      {msg.generateResult.matchItem && (
                        <div className="flex-1 min-w-0">
                          <p className="mb-1.5 text-[10px] uppercase tracking-wide text-white/35">Pairs with</p>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={`data:${msg.generateResult.matchItem.mimeType};base64,${msg.generateResult.matchItem.imageData}`}
                            alt={msg.generateResult.matchItem.description}
                            className="w-full rounded-xl object-cover aspect-square"
                          />
                          <p className="mt-1 text-[11px] text-white/50 truncate">
                            {msg.generateResult.matchItem.description}
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Row 2: combined look */}
                    {msg.generateResult.combinedItem && (
                      <div>
                        <p className="mb-1.5 text-[10px] uppercase tracking-wide text-white/35">The look together</p>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`data:${msg.generateResult.combinedItem.mimeType};base64,${msg.generateResult.combinedItem.imageData}`}
                          alt="Combined outfit look"
                          className="w-full rounded-xl"
                        />
                      </div>
                    )}

                    {/* Match paragraph */}
                    {msg.generateResult.matchParagraph && (
                      <p className="text-sm leading-6 text-white/65 border-t border-white/10 pt-3">
                        {msg.generateResult.matchParagraph}
                      </p>
                    )}
                  </div>
                ) : msg.rateResult ? (
                  <div className="space-y-4 rounded-2xl rounded-tl-sm border border-white/10 bg-white/5 px-4 py-4">
                    {/* Rating */}
                    <div className="flex items-center gap-4">
                      <div className="text-center">
                        <p className="text-4xl font-bold leading-none text-white">
                          {msg.rateResult.rating}
                        </p>
                        <p className="text-sm text-white/40">/10</p>
                      </div>
                      <div>
                        <p className="font-semibold text-white">{msg.rateResult.verdict}</p>
                        <div className="mt-1 flex gap-0.5">
                          {[1, 2, 3, 4, 5].map((i) => (
                            <Star
                              key={i}
                              size={14}
                              className={
                                i <= Math.round(msg.rateResult!.rating / 2)
                                  ? "fill-yellow-400 text-yellow-400"
                                  : "text-white/20"
                              }
                            />
                          ))}
                        </div>
                      </div>
                    </div>

                    <p className="text-sm leading-6 text-white/70">{msg.rateResult.feedback}</p>

                    {msg.rateResult.suggestions.length > 0 && (
                      <div>
                        <p className="mb-2 text-[11px] uppercase tracking-wide text-white/35">
                          Suggested additions
                        </p>
                        <div className="flex flex-wrap gap-3">
                          {msg.rateResult.suggestions.map((s, i) => (
                            <div key={i} className="flex-none">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={`data:${s.mimeType};base64,${s.imageData}`}
                                alt={s.name}
                                className="h-32 w-32 rounded-xl object-cover"
                              />
                              <p className="mt-1 w-32 truncate text-center text-[11px] text-white/50">
                                {s.name}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : msg.text ? (
                  <div className="rounded-2xl rounded-tl-sm border border-white/10 bg-white/5 px-4 py-3">
                    <p className="text-sm text-white/80">{msg.text}</p>
                  </div>
                ) : null}
              </div>
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* Example prompts — visible only on welcome screen */}
      {messages.length === 1 && !loading && (
        <div className="shrink-0 px-4 pb-2 md:px-10">
          <div className="mx-auto max-w-2xl">
            <p className="mb-2 text-xs text-white/30">Generate an outfit:</p>
            <div className="mb-3 flex flex-wrap gap-2">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  onClick={() => sendMessage(ex)}
                  disabled={loading}
                  className="rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/60 transition hover:border-sky-400/40 hover:text-sky-300 disabled:opacity-40"
                >
                  {ex}
                </button>
              ))}
            </div>
            <p className="mb-2 text-xs text-white/30">Or rate a photo:</p>
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={loading}
              className="flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/60 transition hover:border-violet-400/40 hover:text-violet-300 disabled:opacity-40"
            >
              <Paperclip size={11} />
              Upload a clothing photo to get rated
            </button>
          </div>
        </div>
      )}

      {/* Input bar */}
      <div className="shrink-0 border-t border-white/10 px-4 py-4 md:px-10">
        <div className="mx-auto max-w-2xl space-y-2">
          {attachedImage && (
            <div className="relative inline-block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={attachedImage.preview}
                alt="attached"
                className="h-16 w-16 rounded-xl object-cover"
              />
              <button
                onClick={() => setAttachedImage(null)}
                className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-white/70 backdrop-blur transition hover:bg-black hover:text-white"
              >
                <X size={10} />
              </button>
            </div>
          )}

          <div className="flex items-center gap-3">
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={loading}
              title="Attach a clothing photo to rate it"
              className={`grid h-11 w-11 shrink-0 place-items-center rounded-full border transition disabled:opacity-40 ${
                attachedImage
                  ? "border-sky-400/60 bg-sky-400/10 text-sky-300"
                  : "border-white/15 text-white/40 hover:border-white/30 hover:text-white/70"
              }`}
            >
              <Paperclip size={18} />
            </button>

            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault()
                  sendMessage(input)
                }
              }}
              placeholder={
                attachedImage
                  ? "Ask about this item or just send to rate…"
                  : "Describe a clothing item or outfit…"
              }
              disabled={loading}
              className="flex-1 rounded-full border border-white/15 bg-white/5 px-5 py-3 text-sm text-white placeholder:text-white/30 focus:border-sky-400/50 focus:outline-none disabled:opacity-50"
            />

            <button
              onClick={() => sendMessage(input)}
              disabled={(!input.trim() && !attachedImage) || loading}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sky-400 text-black transition hover:bg-sky-300 disabled:cursor-not-allowed disabled:bg-white/20 disabled:text-white/40"
            >
              <Send size={18} />
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileSelect}
          className="hidden"
        />
      </div>
    </div>
  )
}
