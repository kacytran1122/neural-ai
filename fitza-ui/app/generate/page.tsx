"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useSession } from "next-auth/react"
import { ArrowLeft, Send, Sparkles, ImageIcon } from "lucide-react"
import Link from "next/link"

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ||
  (typeof window !== "undefined" && !["localhost", "127.0.0.1"].includes(window.location.hostname)
    ? "https://neural-ai-api.onrender.com"
    : "http://localhost:3001")

type Message = {
  id: string
  role: "user" | "assistant"
  text: string
  imageData?: string
  mimeType?: string
  savedId?: number | null
  loading?: boolean
  error?: string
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
      text: "Describe any clothing or outfit you want to see — I'll generate an image and save it to your wardrobe.",
    },
  ])
  const [input, setInput] = useState("")
  const [loading, setLoading] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const scrollToBottom = useCallback(() => {
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 60)
  }, [])

  useEffect(() => {
    if (session) inputRef.current?.focus()
  }, [session])

  const sendMessage = useCallback(async (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || loading) return

    setInput("")
    const userMsgId = `u-${Date.now()}`
    const asstMsgId = `a-${Date.now()}`

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", text: trimmed },
      { id: asstMsgId, role: "assistant", text: "", loading: true },
    ])
    scrollToBottom()
    setLoading(true)

    try {
      const resp = await fetch(`${API_BASE}/api/generate-outfit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: trimmed, userId }),
      })

      if (!resp.ok) {
        const data = await resp.json().catch(() => null)
        throw new Error(data?.error || `Server returned ${resp.status}`)
      }

      const data = await resp.json()
      setMessages((prev) =>
        prev.map((m) =>
          m.id === asstMsgId
            ? {
                ...m,
                loading: false,
                text: "Here's your generated outfit!",
                imageData: data.imageData,
                mimeType: data.mimeType,
                savedId: data.id,
              }
            : m
        )
      )
    } catch (err) {
      const raw = (err as Error).message
      const friendly =
        raw === "Failed to fetch" || raw.includes("NetworkError") || raw.includes("ECONNREFUSED")
          ? "Could not reach the server. The AI backend may be starting up — please try again in a moment."
          : raw
      setMessages((prev) =>
        prev.map((m) =>
          m.id === asstMsgId
            ? { ...m, loading: false, text: "", error: friendly }
            : m
        )
      )
    } finally {
      setLoading(false)
      scrollToBottom()
      inputRef.current?.focus()
    }
  }, [loading, userId, scrollToBottom])

  // ── Auth gate (after all hooks) ──────────────────────────────────────────
  if (status === "loading") {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#0a0a0a] text-white">
        <div className="flex gap-1.5">
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-2 w-2 animate-bounce rounded-full bg-sky-400" style={{ animationDelay: `${i * 0.18}s` }} />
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
            Sign in to access the Outfit Generator and all premium features.
          </p>
        </div>
        <div className="flex flex-col w-full max-w-xs gap-3">
          <Link
            href="/login"
            className="block text-center rounded-full bg-sky-400 py-3 font-semibold text-black transition hover:bg-sky-300"
          >
            Log in
          </Link>
          <Link
            href="/"
            className="block text-center rounded-full border border-white/25 py-3 font-semibold text-white/70 transition hover:bg-white/10"
          >
            ← Back to Home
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
        <span className="ml-auto text-xs text-white/30">Powered by Gemini AI</span>
      </header>

      {/* Chat area */}
      <div className="flex-1 overflow-y-auto px-4 py-6 md:px-10">
        <div className="mx-auto max-w-2xl space-y-5">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex items-start gap-3 ${msg.role === "user" ? "flex-row-reverse" : ""}`}
            >
              {/* Avatar */}
              {msg.role === "assistant" && (
                <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-sky-400/20 text-sky-300">
                  <Sparkles size={14} />
                </div>
              )}

              {/* Bubble */}
              <div className={`max-w-[80%] ${msg.role === "user" ? "items-end" : ""}`}>
                {msg.role === "user" ? (
                  <div className="rounded-2xl rounded-tr-sm bg-sky-500 px-4 py-3 text-sm font-medium">
                    {msg.text}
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
                    <span className="text-sm text-white/50">Generating outfit image…</span>
                  </div>
                ) : msg.error ? (
                  <div className="rounded-2xl rounded-tl-sm border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-300">
                    {msg.error}
                  </div>
                ) : (
                  <div className="rounded-2xl rounded-tl-sm border border-white/10 bg-white/5 px-4 py-3">
                    {msg.text && <p className="mb-3 text-sm text-white/80">{msg.text}</p>}
                    {msg.imageData ? (
                      <div>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`data:${msg.mimeType || "image/png"};base64,${msg.imageData}`}
                          alt="Generated outfit"
                          className="w-full max-w-sm rounded-xl"
                        />
                        {msg.savedId != null && (
                          <p className="mt-2 text-xs text-sky-300">
                            ✓ Saved to wardrobe (#{msg.savedId})
                          </p>
                        )}
                      </div>
                    ) : !msg.text ? null : null}
                  </div>
                )}
              </div>
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* Example prompts — shown only when no user message sent yet */}
      {messages.length === 1 && (
        <div className="shrink-0 px-4 pb-2 md:px-10">
          <div className="mx-auto max-w-2xl">
            <p className="mb-2 text-xs text-white/30">Try an example:</p>
            <div className="flex flex-wrap gap-2">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  onClick={() => sendMessage(ex)}
                  disabled={loading}
                  className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/60 transition hover:border-sky-400/40 hover:text-sky-300 disabled:opacity-40"
                >
                  <ImageIcon size={11} />
                  {ex}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Input bar */}
      <div className="shrink-0 border-t border-white/10 px-4 py-4 md:px-10">
        <div className="mx-auto flex max-w-2xl items-center gap-3">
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
            placeholder="Describe a clothing item or full outfit…"
            disabled={loading}
            className="flex-1 rounded-full border border-white/15 bg-white/5 px-5 py-3 text-sm text-white placeholder:text-white/30 focus:border-sky-400/50 focus:outline-none disabled:opacity-50"
          />
          <button
            onClick={() => sendMessage(input)}
            disabled={!input.trim() || loading}
            className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full bg-sky-400 text-black transition hover:bg-sky-300 disabled:cursor-not-allowed disabled:bg-white/20 disabled:text-white/40"
          >
            <Send size={18} />
          </button>
        </div>
      </div>
    </div>
  )
}
