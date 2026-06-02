"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { signOut, useSession } from "next-auth/react"
import { ArrowLeft, Check, Plus, Sparkles, Trash2, Upload, X } from "lucide-react"
import Link from "next/link"

const CATEGORIES = [
  { key: "all",         label: "All",        emoji: "🗂️" },
  { key: "outfit",      label: "Outfits",    emoji: "✨" },
  { key: "dress",       label: "Dress",      emoji: "👗" },
  { key: "jacket",      label: "Jacket",     emoji: "🧥" },
  { key: "top",         label: "Top",        emoji: "👕" },
  { key: "bottom",      label: "Bottom",     emoji: "👖" },
  { key: "shoes",       label: "Shoes",      emoji: "👠" },
  { key: "accessories", label: "Accessories",emoji: "💍" },
  { key: "hair",        label: "Hair",       emoji: "💇" },
] as const

type CategoryKey = (typeof CATEGORIES)[number]["key"]

type WardrobeItem = {
  id: number
  category: string
  name: string | null
  source: string
  image_data: string
  mime_type: string
  description: string | null
  created_at: string
}

function AvatarSilhouette() {
  return (
    <svg viewBox="0 0 80 200" fill="none" xmlns="http://www.w3.org/2000/svg"
      className="h-52 w-auto opacity-15" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="40" cy="14" r="11" stroke="white" strokeWidth="2.5" />
      <line x1="40" y1="25" x2="40" y2="95" stroke="white" strokeWidth="3" />
      <line x1="40" y1="38" x2="12" y2="48" stroke="white" strokeWidth="2.5" />
      <line x1="12" y1="48" x2="5"  y2="88" stroke="white" strokeWidth="2" />
      <line x1="40" y1="38" x2="68" y2="48" stroke="white" strokeWidth="2.5" />
      <line x1="68" y1="48" x2="75" y2="88" stroke="white" strokeWidth="2" />
      <line x1="25" y1="95" x2="55" y2="95" stroke="white" strokeWidth="2.5" />
      <line x1="30" y1="95"  x2="25" y2="148" stroke="white" strokeWidth="2" />
      <line x1="25" y1="148" x2="18" y2="196" stroke="white" strokeWidth="2" />
      <line x1="50" y1="95"  x2="55" y2="148" stroke="white" strokeWidth="2" />
      <line x1="55" y1="148" x2="62" y2="196" stroke="white" strokeWidth="2" />
    </svg>
  )
}

export default function WardrobePage() {
  const { data: session, status } = useSession()
  const userId = (session?.user as { id?: string })?.id ?? null

  const [items, setItems] = useState<WardrobeItem[]>([])
  const [activeCategory, setActiveCategory] = useState<CategoryKey>("all")
  const [selected, setSelected] = useState<Record<string, number>>({})
  const [avatarImage, setAvatarImage] = useState<{ imageData: string; mimeType: string } | null>(null)
  const [generating, setGenerating] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [loadingItems, setLoadingItems] = useState(true)
  const [error, setError] = useState("")
  const [mobileView, setMobileView] = useState<"wardrobe" | "tryon">("wardrobe")

  const inputRef = useRef<HTMLInputElement>(null)

  const loadItems = useCallback(async () => {
    if (!userId) { setLoadingItems(false); return }
    try {
      const resp = await fetch(`/api/wardrobe/items?userId=${userId}`)
      if (resp.ok) setItems(await resp.json())
    } catch { /* network error */ }
    finally { setLoadingItems(false) }
  }, [userId])

  useEffect(() => { loadItems() }, [loadItems])

  const handleUpload = useCallback(async (files: FileList | null) => {
    if (!files?.length || !userId) return
    setUploading(true)
    setError("")

    for (const file of Array.from(files).slice(0, 5)) {
      if (!file.type.startsWith("image/")) continue

      let category: string = activeCategory
      if (category === "all" || category === "outfit") {
        try {
          const fd = new FormData()
          fd.append("image", file)
          const cr = await fetch("/api/wardrobe/classify", { method: "POST", body: fd })
          if (cr.ok) category = (await cr.json()).category || "accessories"
        } catch { category = "accessories" }
      }

      const fd = new FormData()
      fd.append("image", file)
      fd.append("userId", userId)
      fd.append("category", category)
      fd.append("source", "upload")
      try {
        const resp = await fetch("/api/wardrobe/items", { method: "POST", body: fd })
        if (!resp.ok) {
          const d = await resp.json().catch(() => null)
          setError(d?.error || "Upload failed")
        }
      } catch { setError("Upload failed") }
    }

    setUploading(false)
    await loadItems()
  }, [userId, activeCategory, loadItems])

  const toggleSelect = useCallback((item: WardrobeItem) => {
    const cat = item.category
    setSelected(prev => {
      if (prev[cat] === item.id) {
        const next = { ...prev }
        delete next[cat]
        return next
      }
      return { ...prev, [cat]: item.id }
    })
    setAvatarImage(null)
  }, [])

  const generateTryOn = useCallback(async () => {
    const itemIds = Object.values(selected)
    if (!itemIds.length || !userId) return
    setGenerating(true)
    setError("")
    setMobileView("tryon")
    try {
      const resp = await fetch("/api/wardrobe/try-on", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemIds, userId }),
      })
      if (!resp.ok) {
        const d = await resp.json().catch(() => null)
        throw new Error(d?.error || "Try-on failed")
      }
      const data = await resp.json()
      setAvatarImage({ imageData: data.imageData, mimeType: data.mimeType })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setGenerating(false)
    }
  }, [selected, userId])

  const deleteItem = useCallback(async (id: number, e: React.MouseEvent) => {
    e.stopPropagation()
    if (!userId) return
    await fetch(`/api/wardrobe/items/${id}?userId=${userId}`, { method: "DELETE" })
    setItems(prev => prev.filter(i => i.id !== id))
    setSelected(prev => {
      const next = { ...prev }
      for (const [cat, selId] of Object.entries(next)) {
        if (selId === id) delete next[cat]
      }
      return next
    })
    setAvatarImage(null)
  }, [userId])

  const filteredItems = activeCategory === "all" ? items : items.filter(i => i.category === activeCategory)
  const selectedItems = items.filter(i => Object.values(selected).includes(i.id))
  const selectedCount = selectedItems.length

  // ── Auth gates ───────────────────────────────────────────────────────────
  if (status === "loading") {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#080808] text-white">
        <div className="flex gap-1.5">
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-2 w-2 animate-bounce rounded-full bg-violet-400"
              style={{ animationDelay: `${i * 0.18}s` }} />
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
          <p className="mt-2 text-sm text-white/55">Sign in to access the Wardrobe Visualiser.</p>
        </div>
        <div className="flex w-full max-w-xs flex-col gap-3">
          <Link href="/login"
            className="block rounded-full bg-violet-400 py-3 text-center font-semibold text-black transition hover:bg-violet-300">
            Log in
          </Link>
          <Link href="/"
            className="block rounded-full border border-white/25 py-3 text-center font-semibold text-white/70 transition hover:bg-white/10">
            Back to Home
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#080808] text-white">

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <header className="flex shrink-0 items-center gap-3 border-b border-white/10 px-5 py-4">
        <Link href="/"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/20 text-white/60 transition hover:bg-white/10 hover:text-white">
          <ArrowLeft size={18} />
        </Link>

        <div className="flex items-center gap-2.5">
          <div className="grid h-7 w-7 place-items-center rounded-lg bg-violet-500/20 text-violet-300">
            <Upload size={14} />
          </div>
          <span className="font-semibold">Wardrobe</span>
        </div>

        <div className="flex-1" />

        {/* Mobile tab toggle */}
        <div className="flex gap-1 rounded-full border border-white/10 p-0.5 md:hidden">
          {(["wardrobe", "tryon"] as const).map((v) => (
            <button key={v} onClick={() => setMobileView(v)}
              className={`rounded-full px-3 py-1 text-xs font-semibold capitalize transition ${
                mobileView === v ? "bg-violet-500 text-white" : "text-white/50"
              }`}>
              {v === "tryon" ? "Try-On" : "Wardrobe"}
            </button>
          ))}
        </div>

        <span className="hidden text-xs text-white/25 md:block">Powered by Gemini AI</span>
        <button onClick={() => signOut({ callbackUrl: "/" })}
          className="rounded-full border border-white/20 px-4 py-1.5 text-xs font-semibold text-white/60 transition hover:border-white/40 hover:text-white">
          Sign out
        </button>
      </header>

      {/* ── Body ───────────────────────────────────────────────────────────── */}
      <div className="flex min-h-0 flex-1">

        {/* ── Left: Avatar / Try-On ───────────────────────────────────────── */}
        <div className={`flex-col border-r border-white/10 bg-[#0a0a0a] md:flex md:w-[42%] md:shrink-0 ${
          mobileView === "tryon" ? "flex w-full" : "hidden"
        }`}>

          {/* Avatar display */}
          <div className="flex flex-1 flex-col items-center justify-center gap-5 px-6 py-8">
            {generating ? (
              <div className="flex flex-col items-center gap-6 text-center">
                <div className="relative flex h-24 w-24 items-center justify-center">
                  <div className="absolute inset-0 animate-ping rounded-full bg-violet-500/20" />
                  <div className="absolute inset-2 animate-spin rounded-full border-2 border-transparent border-t-violet-400" />
                  <Sparkles size={28} className="relative text-violet-300" />
                </div>
                <div>
                  <p className="font-semibold text-white">Creating your look…</p>
                  <p className="mt-1 text-sm text-white/35">Generating AI fashion illustration</p>
                  <p className="mt-1 text-xs text-white/20">This may take up to 60 seconds</p>
                </div>
              </div>
            ) : avatarImage ? (
              <div className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`data:${avatarImage.mimeType};base64,${avatarImage.imageData}`}
                  alt="Your outfit try-on"
                  className="max-h-[58vh] rounded-2xl object-contain shadow-2xl ring-1 ring-white/10"
                />
                <button
                  onClick={() => setAvatarImage(null)}
                  className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-black/60 text-white/60 transition hover:bg-black hover:text-white"
                >
                  <X size={14} />
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 text-center">
                <div className="flex h-64 w-44 flex-col items-center justify-center rounded-3xl border-2 border-dashed border-white/10 bg-white/[0.03]">
                  <AvatarSilhouette />
                </div>
                <p className="font-medium text-white/25">
                  {selectedCount > 0
                    ? `${selectedCount} item${selectedCount !== 1 ? "s" : ""} selected`
                    : "Select items to try on"}
                </p>
                <p className="text-xs text-white/15">
                  {selectedCount > 0
                    ? `Click "Try On" to generate your look`
                    : "Tap clothing items in your wardrobe"}
                </p>
              </div>
            )}

            {error && (
              <div className="w-full max-w-xs rounded-xl border border-red-400/20 bg-red-400/10 px-4 py-3 text-center text-sm text-red-300">
                {error}
              </div>
            )}
          </div>

          {/* Selected chips + Try On CTA */}
          <div className="shrink-0 space-y-3 border-t border-white/10 p-4">
            {selectedCount > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selectedItems.map((item) => (
                  <div key={item.id}
                    className="flex items-center gap-1.5 rounded-full border border-violet-400/30 bg-violet-500/10 px-2.5 py-1">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`data:${item.mime_type};base64,${item.image_data}`}
                      alt="" className="h-5 w-5 rounded-full object-cover" />
                    <span className="text-[11px] capitalize text-violet-300">{item.category}</span>
                    <button onClick={() => toggleSelect(item)} className="text-violet-300/50 transition hover:text-violet-200">
                      <X size={10} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <button
              onClick={generateTryOn}
              disabled={!selectedCount || generating}
              className={`w-full rounded-2xl py-3.5 text-sm font-semibold transition ${
                selectedCount && !generating
                  ? "bg-violet-500 text-white hover:bg-violet-400 active:scale-[0.98]"
                  : "cursor-not-allowed bg-white/10 text-white/25"
              }`}
            >
              {generating ? (
                <span className="flex items-center justify-center gap-2.5">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/20 border-t-white" />
                  Generating…
                </span>
              ) : (
                <span className="flex items-center justify-center gap-2">
                  <Sparkles size={15} />
                  {selectedCount > 0 ? `Try On (${selectedCount} items)` : "Try On"}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* ── Right: Wardrobe ─────────────────────────────────────────────── */}
        <div className={`flex-col md:flex md:flex-1 ${mobileView === "wardrobe" ? "flex w-full" : "hidden"}`}>

          {/* Category tabs */}
          <div className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-white/10 px-3 py-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.key}
                onClick={() => setActiveCategory(cat.key as CategoryKey)}
                className={`flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  activeCategory === cat.key
                    ? "bg-violet-500 text-white"
                    : "border border-white/15 text-white/50 hover:border-white/30 hover:text-white/80"
                }`}
              >
                <span className="text-sm leading-none">{cat.emoji}</span>
                {cat.label}
              </button>
            ))}
          </div>

          {/* Upload button */}
          <div className="shrink-0 border-b border-white/10 px-3 py-2">
            <button
              onClick={() => inputRef.current?.click()}
              disabled={uploading}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 py-2.5 text-sm text-white/45 transition hover:border-violet-400/40 hover:text-violet-300 disabled:opacity-50"
            >
              {uploading ? (
                <>
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/20 border-t-white/60" />
                  Uploading…
                </>
              ) : (
                <>
                  <Plus size={14} />
                  Add to {activeCategory === "all" ? "Wardrobe" : CATEGORIES.find(c => c.key === activeCategory)?.label ?? "Wardrobe"}
                </>
              )}
            </button>
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => handleUpload(e.target.files)}
            />
          </div>

          {/* Items grid */}
          <div className="flex-1 overflow-y-auto p-3">
            {loadingItems ? (
              <div className="flex items-center justify-center py-20">
                <div className="flex gap-1.5">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="h-2 w-2 animate-bounce rounded-full bg-violet-400"
                      style={{ animationDelay: `${i * 0.18}s` }} />
                  ))}
                </div>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="flex flex-col items-center gap-4 py-16 text-center">
                <div className="grid h-16 w-16 place-items-center rounded-2xl border border-dashed border-white/10 text-3xl">
                  {CATEGORIES.find(c => c.key === activeCategory)?.emoji ?? "🗂️"}
                </div>
                <div>
                  <p className="font-medium text-white/25">No items yet</p>
                  <p className="mt-1 text-sm text-white/15">
                    {activeCategory === "outfit"
                      ? "Generate outfits in the AI chat and they'll appear here"
                      : "Upload clothing photos to build your wardrobe"}
                  </p>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {filteredItems.map((item) => {
                  const isSelected = Object.values(selected).includes(item.id)
                  return (
                    <div
                      key={item.id}
                      onClick={() => toggleSelect(item)}
                      className={`group relative cursor-pointer overflow-hidden rounded-xl border-2 transition ${
                        isSelected
                          ? "border-violet-400 ring-1 ring-violet-400/30"
                          : "border-transparent hover:border-white/20"
                      }`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`data:${item.mime_type};base64,${item.image_data}`}
                        alt={item.name ?? item.category}
                        className="aspect-square w-full object-cover"
                      />

                      {/* Selection indicator */}
                      {isSelected && (
                        <div className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-violet-500 shadow">
                          <Check size={11} className="text-white" />
                        </div>
                      )}

                      {/* Delete button (appears on hover) */}
                      <button
                        onClick={(e) => deleteItem(item.id, e)}
                        className="absolute left-1.5 top-1.5 hidden h-6 w-6 place-items-center rounded-full bg-black/60 text-white/60 transition hover:bg-red-500/90 hover:text-white group-hover:grid"
                      >
                        <Trash2 size={11} />
                      </button>

                      {/* Category label + AI badge */}
                      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/75 to-transparent px-2 py-1.5">
                        <div className="flex items-center gap-1">
                          <p className="text-[10px] capitalize text-white/70">{item.category}</p>
                          {item.source === "generated" && (
                            <span className="rounded-full bg-violet-500/60 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-white">
                              AI
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
