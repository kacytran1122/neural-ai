"use client"

import { useCallback, useRef, useState } from "react"
import { ArrowLeft, Sparkles, Upload, X, Loader2 } from "lucide-react"
import Link from "next/link"

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ||
  (typeof window !== "undefined" && !["localhost", "127.0.0.1"].includes(window.location.hostname)
    ? "https://neural-ai-api.onrender.com"
    : "http://localhost:3001")

const STYLES = ["Casual", "Formal", "Smart Casual", "Streetwear", "Bohemian", "Athleisure"]
const OCCASIONS = ["", "Everyday", "Work", "Date Night", "Party", "Outdoor", "Travel"]

type Outfit = {
  name: string
  items: number[]
  description: string
  imageData: string | null
  mimeType: string
}

export default function WardrobePage() {
  const [images, setImages] = useState<{ file: File; preview: string }[]>([])
  const [style, setStyle] = useState("Casual")
  const [occasion, setOccasion] = useState("")
  const [weather, setWeather] = useState("")
  const [loading, setLoading] = useState(false)
  const [outfits, setOutfits] = useState<Outfit[]>([])
  const [error, setError] = useState("")
  const [step, setStep] = useState<"analyzing" | "planning" | "generating" | "">("")

  const inputRef = useRef<HTMLInputElement>(null)
  const dropRef = useRef<HTMLDivElement>(null)

  const addFiles = useCallback((files: FileList | File[]) => {
    const allowed = Array.from(files)
      .filter((f) => f.type.startsWith("image/"))
      .slice(0, 15 - images.length)
    if (!allowed.length) return
    const entries = allowed.map((f) => ({ file: f, preview: URL.createObjectURL(f) }))
    setImages((prev) => [...prev, ...entries].slice(0, 15))
  }, [images.length])

  const removeImage = (index: number) => {
    setImages((prev) => {
      URL.revokeObjectURL(prev[index].preview)
      return prev.filter((_, i) => i !== index)
    })
  }

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    dropRef.current?.classList.remove("border-sky-400")
    addFiles(e.dataTransfer.files)
  }, [addFiles])

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    dropRef.current?.classList.add("border-sky-400")
  }

  const onDragLeave = () => {
    dropRef.current?.classList.remove("border-sky-400")
  }

  const generate = async () => {
    if (!images.length) return
    setLoading(true)
    setOutfits([])
    setError("")
    setStep("analyzing")

    const formData = new FormData()
    images.forEach((img) => formData.append("images", img.file))
    formData.append("style", style)
    formData.append("occasion", occasion)
    formData.append("weather", weather)

    try {
      setTimeout(() => setStep("planning"), 8000)
      setTimeout(() => setStep("generating"), 18000)

      const resp = await fetch(`${API_BASE}/api/wardrobe-visualize`, {
        method: "POST",
        body: formData,
      })

      if (!resp.ok) {
        const data = await resp.json().catch(() => null)
        throw new Error(data?.error || `Server returned ${resp.status}`)
      }

      const data = await resp.json()
      setOutfits(data.outfits || [])
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
      setStep("")
    }
  }

  const stepLabel = step === "analyzing"
    ? "Analyzing your clothing items…"
    : step === "planning"
    ? "Planning outfit combinations…"
    : step === "generating"
    ? "Generating outfit illustrations…"
    : ""

  return (
    <div className="min-h-screen w-screen bg-[#0a0a0a] text-white">
      {/* Header */}
      <header className="flex items-center gap-4 border-b border-white/10 px-5 py-4">
        <Link
          href="/"
          className="grid h-9 w-9 place-items-center rounded-full border border-white/20 text-white/60 transition hover:bg-white/10 hover:text-white"
        >
          <ArrowLeft size={18} />
        </Link>
        <div className="flex items-center gap-2">
          <Sparkles size={18} className="text-sky-300" />
          <span className="font-semibold">Wardrobe Visualizer</span>
        </div>
        <span className="ml-auto text-xs text-white/30">Powered by Gemini AI</span>
      </header>

      <div className="mx-auto max-w-4xl px-5 py-10">
        {/* Upload area */}
        <div
          ref={dropRef}
          onClick={() => !images.length && inputRef.current?.click()}
          onDrop={onDrop}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          className={`mb-6 flex min-h-[180px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-white/20 bg-white/5 transition hover:border-white/40 ${
            images.length ? "cursor-default" : ""
          }`}
        >
          {images.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <Upload size={36} className="text-white/30" />
              <p className="text-sm font-semibold text-white/60">Drop clothing photos here or click to browse</p>
              <p className="text-xs text-white/30">Up to 15 images · JPEG, PNG, WebP · 10 MB each</p>
            </div>
          ) : (
            <div className="w-full p-4">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-xs text-white/40">{images.length}/15 items uploaded</p>
                <button
                  onClick={(e) => { e.stopPropagation(); inputRef.current?.click() }}
                  className="rounded-full border border-white/20 px-3 py-1 text-xs text-white/60 transition hover:bg-white/10"
                >
                  + Add more
                </button>
              </div>
              <div className="flex flex-wrap gap-3">
                {images.map((img, i) => (
                  <div key={i} className="group relative h-24 w-24 overflow-hidden rounded-xl">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={img.preview} alt={`Item ${i + 1}`} className="h-full w-full object-cover" />
                    <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition group-hover:bg-black/40">
                      <button
                        onClick={(e) => { e.stopPropagation(); removeImage(i) }}
                        className="hidden rounded-full bg-white/20 p-1 text-white backdrop-blur transition hover:bg-red-500/80 group-hover:flex"
                      >
                        <X size={14} />
                      </button>
                    </div>
                    <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white/70">
                      {i + 1}
                    </span>
                  </div>
                ))}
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

        {/* Preferences */}
        <div className="mb-8 grid gap-5 sm:grid-cols-3">
          {/* Style */}
          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-white/40">Style</label>
            <div className="flex flex-wrap gap-2">
              {STYLES.map((s) => (
                <button
                  key={s}
                  onClick={() => setStyle(s)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    style === s
                      ? "bg-sky-400 text-black"
                      : "border border-white/15 bg-white/5 text-white/60 hover:border-sky-400/40 hover:text-sky-300"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {/* Occasion */}
          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-white/40">Occasion</label>
            <div className="flex flex-wrap gap-2">
              {OCCASIONS.map((o) => (
                <button
                  key={o || "any"}
                  onClick={() => setOccasion(o)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    occasion === o
                      ? "bg-sky-400 text-black"
                      : "border border-white/15 bg-white/5 text-white/60 hover:border-sky-400/40 hover:text-sky-300"
                  }`}
                >
                  {o || "Any"}
                </button>
              ))}
            </div>
          </div>

          {/* Weather */}
          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-white/40">
              Weather (optional)
            </label>
            <input
              value={weather}
              onChange={(e) => setWeather(e.target.value)}
              placeholder="e.g. warm, rainy, cold…"
              className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm text-white placeholder:text-white/25 focus:border-sky-400/50 focus:outline-none"
            />
          </div>
        </div>

        {/* Generate button */}
        <div className="mb-10 flex justify-center">
          <button
            onClick={generate}
            disabled={!images.length || loading}
            className="inline-flex items-center gap-2 rounded-full bg-sky-400 px-8 py-3.5 font-semibold text-black transition hover:bg-sky-300 disabled:cursor-not-allowed disabled:bg-white/20 disabled:text-white/40"
          >
            {loading ? (
              <>
                <Loader2 size={18} className="animate-spin" />
                {stepLabel || "Working…"}
              </>
            ) : (
              <>
                <Sparkles size={18} />
                Visualize My Outfits
              </>
            )}
          </button>
        </div>

        {/* Error */}
        {error && (
          <div className="mb-8 rounded-xl border border-red-400/30 bg-red-400/10 px-5 py-4 text-sm text-red-300">
            {error}
          </div>
        )}

        {/* Loading skeleton */}
        {loading && (
          <div className="grid gap-6 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="overflow-hidden rounded-2xl border border-white/10 bg-white/5">
                <div className="aspect-[3/4] animate-pulse bg-white/10" />
                <div className="p-4 space-y-2">
                  <div className="h-4 w-2/3 animate-pulse rounded bg-white/10" />
                  <div className="h-3 w-full animate-pulse rounded bg-white/10" />
                  <div className="h-3 w-4/5 animate-pulse rounded bg-white/10" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Results */}
        {!loading && outfits.length > 0 && (
          <>
            <h2 className="mb-6 text-center text-xl font-bold">Your Outfit Combinations</h2>
            <div className="grid gap-6 sm:grid-cols-3">
              {outfits.map((outfit, i) => (
                <div
                  key={i}
                  className="overflow-hidden rounded-2xl border border-white/10 bg-white/5 transition hover:border-sky-400/30"
                >
                  {outfit.imageData ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`data:${outfit.mimeType};base64,${outfit.imageData}`}
                      alt={outfit.name}
                      className="aspect-[3/4] w-full object-cover"
                    />
                  ) : (
                    <div className="flex aspect-[3/4] items-center justify-center bg-white/5 text-white/20">
                      <Sparkles size={32} />
                    </div>
                  )}
                  <div className="p-4">
                    <div className="mb-1 flex items-center gap-2">
                      <span className="rounded-full bg-sky-400/20 px-2 py-0.5 text-xs font-bold text-sky-300">
                        {i + 1}
                      </span>
                      <h3 className="font-semibold text-white">{outfit.name}</h3>
                    </div>
                    <p className="text-xs leading-5 text-white/60">{outfit.description}</p>
                    {outfit.items?.length > 0 && (
                      <p className="mt-2 text-[11px] text-white/30">
                        Uses items: {outfit.items.join(", ")}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-10 flex justify-center">
              <button
                onClick={() => { setOutfits([]); setImages([]); setError("") }}
                className="rounded-full border border-white/20 px-6 py-2.5 text-sm text-white/60 transition hover:bg-white/10 hover:text-white"
              >
                Start Over
              </button>
            </div>
          </>
        )}

        {/* Empty state */}
        {!loading && outfits.length === 0 && !error && images.length === 0 && (
          <div className="mt-4 text-center text-sm text-white/30">
            Upload photos of your clothing items and Fitza will create outfit combinations with AI illustrations.
          </div>
        )}
      </div>
    </div>
  )
}
