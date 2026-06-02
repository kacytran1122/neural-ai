"use client"

import { useCallback, useRef, useState } from "react"
import { signOut, useSession } from "next-auth/react"
import { ArrowLeft, Check, Download, ImageIcon, Sparkles, Upload, X } from "lucide-react"
import Link from "next/link"

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ||
  (typeof window !== "undefined" && !["localhost", "127.0.0.1"].includes(window.location.hostname)
    ? "https://neural-ai-api.onrender.com"
    : "http://localhost:3001")

const STYLES = ["Casual", "Formal", "Smart Casual", "Streetwear", "Bohemian", "Athleisure"]
const OCCASIONS = ["Any", "Everyday", "Work", "Date Night", "Party", "Outdoor", "Travel"]

const STEPS = [
  { key: "analyzing", label: "Analyzing clothing items" },
  { key: "planning",  label: "Planning outfit combinations" },
  { key: "generating", label: "Generating AI illustrations" },
] as const

type Step = "" | "analyzing" | "planning" | "generating"

type Outfit = {
  name: string
  items: number[]
  description: string
  imageData: string | null
  mimeType: string
}

function downloadImage(imageData: string, mimeType: string, name: string) {
  const a = document.createElement("a")
  a.href = `data:${mimeType};base64,${imageData}`
  a.download = `${name.toLowerCase().replace(/\s+/g, "-")}.png`
  a.click()
}

export default function WardrobePage() {
  const { data: session, status } = useSession()

  const [images, setImages]       = useState<{ file: File; preview: string }[]>([])
  const [style, setStyle]         = useState("Casual")
  const [occasion, setOccasion]   = useState("Any")
  const [weather, setWeather]     = useState("")
  const [loading, setLoading]     = useState(false)
  const [outfits, setOutfits]     = useState<Outfit[]>([])
  const [error, setError]         = useState("")
  const [step, setStep]           = useState<Step>("")
  const [mobileView, setMobileView] = useState<"setup" | "results">("setup")
  const [dragging, setDragging]   = useState(false)

  const inputRef = useRef<HTMLInputElement>(null)

  const addFiles = useCallback(
    (files: FileList | File[]) => {
      const allowed = Array.from(files)
        .filter((f) => f.type.startsWith("image/"))
        .slice(0, 15 - images.length)
      if (!allowed.length) return
      setImages((prev) =>
        [...prev, ...allowed.map((f) => ({ file: f, preview: URL.createObjectURL(f) }))].slice(0, 15)
      )
    },
    [images.length]
  )

  const removeImage = (i: number) => {
    setImages((prev) => {
      URL.revokeObjectURL(prev[i].preview)
      return prev.filter((_, idx) => idx !== i)
    })
  }

  const generate = async () => {
    if (!images.length) return
    setLoading(true)
    setOutfits([])
    setError("")
    setStep("analyzing")
    setMobileView("results")

    const t1 = window.setTimeout(() => setStep("planning"), 9000)
    const t2 = window.setTimeout(() => setStep("generating"), 20000)

    const fd = new FormData()
    images.forEach((img) => fd.append("images", img.file))
    fd.append("style", style)
    fd.append("occasion", occasion === "Any" ? "" : occasion)
    fd.append("weather", weather)

    try {
      const resp = await fetch(`${API_BASE}/api/wardrobe-visualize`, { method: "POST", body: fd })
      if (!resp.ok) {
        const d = await resp.json().catch(() => null)
        throw new Error(d?.error || `Server returned ${resp.status}`)
      }
      const d = await resp.json()
      setOutfits(d.outfits || [])
    } catch (err) {
      setError((err as Error).message)
    } finally {
      clearTimeout(t1)
      clearTimeout(t2)
      setLoading(false)
      setStep("")
    }
  }

  const reset = () => {
    setOutfits([])
    setError("")
    setMobileView("setup")
  }

  const currentStepIndex = STEPS.findIndex((s) => s.key === step)

  if (status === "loading") {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#080808] text-white">
        <div className="flex gap-1.5">
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-2 w-2 animate-bounce rounded-full bg-violet-400" style={{ animationDelay: `${i * 0.18}s` }} />
          ))}
        </div>
      </div>
    )
  }

  if (!session) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-6 bg-[#080808] px-6 text-white">
        <Upload size={40} className="text-violet-300" />
        <div className="text-center">
          <h1 className="text-2xl font-bold">Login required</h1>
          <p className="mt-2 text-sm text-white/55">
            Sign in to access the Wardrobe Visualiser and all premium features.
          </p>
        </div>
        <div className="flex flex-col w-full max-w-xs gap-3">
          <Link
            href="/login"
            className="block text-center rounded-full bg-violet-400 py-3 font-semibold text-black transition hover:bg-violet-300"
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
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#080808] text-white">

      {/* ── Header ───────────────────────────────────────────────────── */}
      <header className="flex shrink-0 items-center gap-3 border-b border-white/10 px-5 py-4">
        <Link
          href="/"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/20 text-white/60 transition hover:bg-white/10 hover:text-white"
        >
          <ArrowLeft size={18} />
        </Link>

        <div className="flex items-center gap-2.5">
          <div className="grid h-7 w-7 place-items-center rounded-lg bg-violet-500/20 text-violet-300">
            <Upload size={14} />
          </div>
          <span className="font-semibold">Wardrobe Visualizer</span>
        </div>

        <div className="flex-1" />

        {/* Mobile back button — shown only when viewing results */}
        {mobileView === "results" && (
          <button
            onClick={reset}
            className="flex items-center gap-1 text-sm text-white/40 transition hover:text-white md:hidden"
          >
            <ArrowLeft size={14} />
            Edit
          </button>
        )}

        <span className="hidden text-xs text-white/25 md:block">Powered by Gemini AI</span>

        <button
          onClick={() => signOut({ callbackUrl: "/" })}
          className="rounded-full border border-white/20 px-4 py-1.5 text-xs font-semibold text-white/60 transition hover:border-white/40 hover:text-white"
        >
          Sign out
        </button>
      </header>

      {/* ── Two-column body ───────────────────────────────────────────── */}
      <div className="flex min-h-0 flex-1">

        {/* ── Left panel — setup ─────────────────────────────────────── */}
        <aside
          className={`flex-col border-r border-white/10 md:flex md:w-80 md:shrink-0 lg:w-96 ${
            mobileView === "setup" ? "flex w-full" : "hidden"
          }`}
        >
          {/* Upload zone */}
          <div className="p-5 pb-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-white/30">
                Clothing Items
              </p>
              <span className="text-[11px] text-white/25">{images.length} / 15</span>
            </div>

            <div
              onClick={() => inputRef.current?.click()}
              onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files) }}
              onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
              onDragLeave={() => setDragging(false)}
              className={`relative cursor-pointer rounded-2xl border-2 border-dashed transition ${
                dragging
                  ? "border-violet-400 bg-violet-500/10"
                  : "border-white/15 bg-white/5 hover:border-white/25 hover:bg-white/5"
              }`}
            >
              {images.length === 0 ? (
                <div className="flex flex-col items-center gap-3 py-10 text-center">
                  <div
                    className={`grid h-14 w-14 place-items-center rounded-2xl border border-dashed transition ${
                      dragging ? "border-violet-400 text-violet-300" : "border-white/20 text-white/20"
                    }`}
                  >
                    <Upload size={22} />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-white/50">Drop photos or click to browse</p>
                    <p className="mt-1 text-[11px] text-white/25">JPEG · PNG · WebP · max 10 MB each</p>
                  </div>
                </div>
              ) : (
                <div className="p-3">
                  <div className="grid grid-cols-4 gap-2">
                    {images.map((img, i) => (
                      <div key={i} className="group relative aspect-square overflow-hidden rounded-xl">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={img.preview} alt="" className="h-full w-full object-cover" />
                        <button
                          onClick={(e) => { e.stopPropagation(); removeImage(i) }}
                          className="absolute inset-0 flex items-center justify-center bg-black/0 transition group-hover:bg-black/55"
                        >
                          <X size={14} className="hidden text-white group-hover:block" />
                        </button>
                        <span className="absolute bottom-0.5 left-0.5 rounded bg-black/60 px-1 text-[9px] font-medium text-white/60">
                          {i + 1}
                        </span>
                      </div>
                    ))}

                    {images.length < 15 && (
                      <button
                        onClick={(e) => { e.stopPropagation(); inputRef.current?.click() }}
                        className="flex aspect-square items-center justify-center rounded-xl border border-dashed border-white/15 text-white/25 transition hover:border-white/30 hover:text-white/40"
                      >
                        <Upload size={15} />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => e.target.files && addFiles(e.target.files)}
            />
          </div>

          {/* Preferences */}
          <div className="flex-1 space-y-5 overflow-y-auto px-5 pb-4">
            <div>
              <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-widest text-white/30">Style</p>
              <div className="flex flex-wrap gap-1.5">
                {STYLES.map((s) => (
                  <button
                    key={s}
                    onClick={() => setStyle(s)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                      style === s
                        ? "bg-violet-500 text-white"
                        : "border border-white/15 text-white/50 hover:border-white/30 hover:text-white/80"
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-widest text-white/30">Occasion</p>
              <div className="flex flex-wrap gap-1.5">
                {OCCASIONS.map((o) => (
                  <button
                    key={o}
                    onClick={() => setOccasion(o)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                      occasion === o
                        ? "bg-violet-500 text-white"
                        : "border border-white/15 text-white/50 hover:border-white/30 hover:text-white/80"
                    }`}
                  >
                    {o}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-widest text-white/30">
                Weather{" "}
                <span className="font-normal normal-case text-white/20">(optional)</span>
              </p>
              <input
                value={weather}
                onChange={(e) => setWeather(e.target.value)}
                placeholder="e.g. warm sunny day, cold and rainy…"
                className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm text-white placeholder:text-white/20 focus:border-violet-400/50 focus:outline-none"
              />
            </div>
          </div>

          {/* Generate CTA — pinned to bottom of sidebar */}
          <div className="border-t border-white/10 p-5">
            <button
              onClick={generate}
              disabled={!images.length || loading}
              className={`w-full rounded-2xl py-4 text-sm font-semibold transition ${
                images.length && !loading
                  ? "bg-violet-500 text-white hover:bg-violet-400 active:scale-[0.98]"
                  : "cursor-not-allowed bg-white/10 text-white/25"
              }`}
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2.5">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/20 border-t-white" />
                  Working…
                </span>
              ) : (
                <span className="flex items-center justify-center gap-2">
                  <Sparkles size={15} />
                  Visualize My Outfits
                </span>
              )}
            </button>
            {!images.length && !loading && (
              <p className="mt-2 text-center text-[11px] text-white/20">
                Upload at least one photo to start
              </p>
            )}
          </div>
        </aside>

        {/* ── Right panel — loading / results / empty ─────────────────── */}
        <main
          className={`flex-col flex-1 overflow-y-auto ${
            mobileView === "results" || loading ? "flex" : "hidden md:flex"
          }`}
        >

          {/* Loading state */}
          {loading && (
            <div className="flex flex-1 flex-col items-center justify-center gap-10 px-8 py-20">
              {/* Animated orb */}
              <div className="relative flex h-20 w-20 items-center justify-center">
                <div className="absolute inset-0 animate-ping rounded-full bg-violet-500/20" />
                <div className="absolute inset-2 animate-spin rounded-full border-2 border-transparent border-t-violet-400" />
                <Sparkles size={22} className="relative text-violet-300" />
              </div>

              {/* Step tracker */}
              <div className="w-full max-w-xs space-y-3">
                {STEPS.map((s, i) => {
                  const done   = currentStepIndex > i
                  const active = currentStepIndex === i
                  return (
                    <div
                      key={s.key}
                      className={`flex items-center gap-3 rounded-xl px-4 py-3 transition-all duration-500 ${
                        active
                          ? "border border-violet-500/40 bg-violet-500/15"
                          : done
                          ? "opacity-60"
                          : "opacity-25"
                      }`}
                    >
                      <div
                        className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border transition ${
                          done
                            ? "border-green-400 bg-green-400/20"
                            : active
                            ? "border-violet-400 bg-violet-400/20"
                            : "border-white/20"
                        }`}
                      >
                        {done ? (
                          <Check size={12} className="text-green-400" />
                        ) : active ? (
                          <span className="h-2 w-2 animate-pulse rounded-full bg-violet-400" />
                        ) : (
                          <span className="h-1.5 w-1.5 rounded-full bg-white/30" />
                        )}
                      </div>
                      <span
                        className={`text-sm ${
                          active ? "font-semibold text-white" : done ? "text-white/60" : "text-white/30"
                        }`}
                      >
                        {s.label}
                      </span>
                    </div>
                  )
                })}
              </div>

              <p className="text-xs text-white/25">This takes about 30–60 seconds</p>
            </div>
          )}

          {/* Error state */}
          {!loading && error && (
            <div className="flex flex-1 flex-col items-center justify-center p-8">
              <div className="w-full max-w-sm rounded-2xl border border-red-400/20 bg-red-400/10 px-6 py-6 text-center">
                <p className="font-semibold text-red-300">Something went wrong</p>
                <p className="mt-2 text-sm leading-6 text-red-400/70">{error}</p>
                <button
                  onClick={reset}
                  className="mt-5 rounded-full border border-red-400/30 px-5 py-2 text-xs font-semibold text-red-300 transition hover:bg-red-400/10"
                >
                  Try again
                </button>
              </div>
            </div>
          )}

          {/* Empty state — desktop only */}
          {!loading && !error && !outfits.length && (
            <div className="hidden flex-1 flex-col items-center justify-center gap-5 p-8 text-center md:flex">
              <div className="grid h-20 w-20 place-items-center rounded-3xl border border-dashed border-white/10 text-white/10">
                <ImageIcon size={30} />
              </div>
              <div>
                <p className="font-semibold text-white/25">Your outfits will appear here</p>
                <p className="mt-1 text-sm text-white/15">
                  Upload clothing photos and click Visualize My Outfits
                </p>
              </div>
            </div>
          )}

          {/* Results */}
          {!loading && outfits.length > 0 && (
            <div className="p-6">
              <div className="mb-6 flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold text-white">Your Outfit Combinations</h2>
                  <p className="mt-0.5 text-xs text-white/35">
                    {outfits.length} looks · {style}
                    {occasion !== "Any" ? ` · ${occasion}` : ""}
                  </p>
                </div>
                <button
                  onClick={reset}
                  className="rounded-full border border-white/15 px-4 py-1.5 text-xs text-white/40 transition hover:bg-white/10 hover:text-white"
                >
                  Start over
                </button>
              </div>

              <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {outfits.map((outfit, i) => (
                  <div
                    key={i}
                    className="group overflow-hidden rounded-2xl border border-white/10 bg-white/5 transition hover:border-violet-400/30"
                  >
                    {/* Image */}
                    <div className="relative aspect-[3/4] overflow-hidden bg-white/5">
                      {outfit.imageData ? (
                        <>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={`data:${outfit.mimeType};base64,${outfit.imageData}`}
                            alt={outfit.name}
                            className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.02]"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                          {/* Overlay labels */}
                          <div className="absolute bottom-0 left-0 right-0 p-4">
                            <div className="flex items-end justify-between gap-2">
                              <div>
                                <span className="mb-1.5 inline-block rounded-full bg-violet-500/80 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white backdrop-blur">
                                  Look {i + 1}
                                </span>
                                <h3 className="text-base font-bold leading-tight text-white">{outfit.name}</h3>
                              </div>
                              <button
                                onClick={() =>
                                  outfit.imageData &&
                                  downloadImage(outfit.imageData, outfit.mimeType, outfit.name)
                                }
                                className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/20 text-white backdrop-blur transition hover:bg-white/40"
                              >
                                <Download size={14} />
                              </button>
                            </div>
                          </div>
                        </>
                      ) : (
                        <div className="flex h-full items-center justify-center text-white/10">
                          <Sparkles size={32} />
                        </div>
                      )}
                    </div>

                    {/* Info */}
                    <div className="p-4">
                      <p className="text-xs leading-5 text-white/55">{outfit.description}</p>
                      {outfit.items?.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1">
                          {outfit.items.map((item) => (
                            <span
                              key={item}
                              className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] text-white/30"
                            >
                              Item {item}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
