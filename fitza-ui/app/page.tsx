"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { signOut, useSession } from "next-auth/react"
import { Sparkles } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"

const tabs = ["home", "features", "impact", "about"] as const

export default function Page() {
  const { data: session, status: sessionStatus } = useSession()
  const router = useRouter()
  const isGuest = sessionStatus !== "loading" && !session

  const GUEST_SCAN_LIMIT = 3
  const [guestScans, setGuestScans] = useState(0)
  const [showGuestLimitModal, setShowGuestLimitModal] = useState(false)
  const [activeTab, setActiveTab] = useState<(typeof tabs)[number]>("home")

  const homeRef = useRef<HTMLDivElement>(null)
  const featuresRef = useRef<HTMLDivElement>(null)
  const impactRef = useRef<HTMLDivElement>(null)
  const aboutRef = useRef<HTMLDivElement>(null)
  const landingScrollerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const stored = parseInt(localStorage.getItem("fitza-guest-scans") || "0", 10)
    // localStorage is client-only, so this must run after mount rather than as a
    // lazy initializer (which would cause a server/client hydration mismatch).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGuestScans(stored)
  }, [])

  const syncActiveTab = useCallback(() => {
    const scroller = landingScrollerRef.current
    if (!scroller) return
    const sections = [
      { id: "home", ref: homeRef },
      { id: "features", ref: featuresRef },
      { id: "impact", ref: impactRef },
      { id: "about", ref: aboutRef },
    ]
    const scrollerRect = scroller.getBoundingClientRect()
    const scrollerCenter = scrollerRect.top + scrollerRect.height / 2
    const closest = sections.reduce<{ id: (typeof tabs)[number]; distance: number } | null>(
      (best, section) => {
        const element = section.ref.current
        if (!element) return best
        const rect = element.getBoundingClientRect()
        const sectionCenter = rect.top + rect.height / 2
        const distance = Math.abs(sectionCenter - scrollerCenter)
        return !best || distance < best.distance ? { id: section.id as (typeof tabs)[number], distance } : best
      },
      null,
    )
    if (closest) setActiveTab(closest.id)
  }, [])

  useEffect(() => {
    syncActiveTab()
  }, [syncActiveTab])

  const handleTryFitza = useCallback(() => {
    if (isGuest && guestScans >= GUEST_SCAN_LIMIT) {
      setShowGuestLimitModal(true)
      return
    }
    router.push("/live-scoring")
  }, [isGuest, guestScans, router])

  return (
    <div className="relative h-screen w-screen overflow-hidden text-white">
      <video autoPlay loop muted playsInline className="absolute inset-0 h-full w-full object-cover">
        <source src="/fashion.mp4" type="video/mp4" />
      </video>
      <div className="absolute inset-0 bg-black/55" />

      <div className="absolute left-0 right-0 top-0 z-20 flex items-center justify-between px-6 py-5 md:px-10">
        <h1 className="text-2xl font-semibold tracking-normal">FITZA AI</h1>
        <div className="flex items-center gap-5">
          <div className="flex gap-4 text-[11px] md:gap-10 md:text-sm">
            {tabs.map((tab) => (
              <button
                key={tab}
                onClick={() => {
                  const map = { home: homeRef, features: featuresRef, impact: impactRef, about: aboutRef }
                  setActiveTab(tab)
                  map[tab].current?.scrollIntoView({ behavior: "smooth" })
                }}
                className={`cursor-pointer border-b-2 pb-2 capitalize transition ${
                  activeTab === tab ? "border-sky-400 text-sky-300" : "border-transparent text-white/70"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
          {isGuest ? (
            <Link
              href="/login"
              className="rounded-full border border-white/25 px-4 py-1.5 text-xs font-semibold text-white/70 transition hover:border-white/50 hover:text-white"
            >
              Log in
            </Link>
          ) : session ? (
            <button
              onClick={async () => { await signOut({ redirect: false }); window.location.href = "/" }}
              className="cursor-pointer rounded-full border border-white/25 px-4 py-1.5 text-xs font-semibold text-white/70 transition hover:border-white/50 hover:text-white"
            >
              Sign out
            </button>
          ) : null}
        </div>
      </div>

      <div
        ref={landingScrollerRef}
        onScroll={syncActiveTab}
        className="relative z-10 h-full snap-y snap-mandatory overflow-y-scroll"
      >
        {/* Home */}
        <div ref={homeRef} data-section="home" className="flex h-screen snap-start items-center px-6 md:px-16">
          <div className="max-w-3xl">
            <h1 className="mb-6 text-3xl font-bold leading-tight md:text-5xl lg:text-6xl">
              <span className="hero-title-animate">
                Fit Your Best
                <br />
                Shine with Zest
              </span>
            </h1>
            <p className="mb-8 max-w-xl text-base text-white/75 md:text-lg">
              Fitza scores your outfit in real-time, breaks down what works and what doesn&apos;t, and tells you
              exactly how to fix it. No stylist. No second-guessing.
            </p>
            <div className="flex flex-col items-start gap-6">
              <div className="flex flex-col gap-1.5">
                <button
                  onClick={handleTryFitza}
                  className="inline-flex cursor-pointer items-center rounded-full bg-white px-7 py-3.5 text-base font-semibold text-black transition hover:bg-sky-100 active:scale-95"
                >
                  Try Fitza Free
                </button>
                {isGuest && (
                  <p className="pl-1 text-xs text-white/35">
                    {Math.max(0, GUEST_SCAN_LIMIT - guestScans)} free scan
                    {Math.max(0, GUEST_SCAN_LIMIT - guestScans) !== 1 ? "s" : ""} remaining &middot;{" "}
                    <Link href="/login" className="underline hover:text-white/60">
                      Log in for unlimited
                    </Link>
                  </p>
                )}
              </div>
              <Link
                href="/generate"
                className="group flex items-center gap-3.5 rounded-2xl border border-white/10 bg-white/5 px-5 py-3.5 backdrop-blur-sm transition hover:border-sky-400/40 hover:bg-sky-400/5"
              >
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sky-400/15 text-sky-300">
                  <Sparkles size={18} />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">Matching Outfit</p>
                  <p className="text-xs text-white/40">Generate or rate — AI styles it</p>
                </div>
              </Link>
            </div>
          </div>
        </div>

        {/* Features */}
        <div ref={featuresRef} data-section="features" className="flex min-h-screen snap-start items-center px-6 md:px-16">
          <div className="w-full max-w-6xl">
            <h1 className="mb-6 text-4xl font-bold md:text-6xl">What Fitza Actually Does</h1>
            <p className="mb-14 max-w-2xl text-white/70">
              Real feedback. No fluff. No &ldquo;you look fine&rdquo; from someone who doesn&apos;t want the drama.
            </p>
            <div className="relative mt-12 max-w-3xl">
              <div className="absolute bottom-0 left-5 top-0 w-px bg-white/20" />
              <div className="relative grid gap-8">
                {[
                  ["Point Your Camera", "Aim at your full outfit. Fitza starts reading your look instantly. No upload, no waiting."],
                  ["Get a Real Score", "See a live score for color harmony and how well your pieces actually go together."],
                  ["Find Out What's Off", "Fitza tells you exactly what's working and what isn't. Specific, not vague."],
                  ["Fix It or Own It", "Swap a piece, try a different color, or wear it with full confidence. Your move."],
                  ["Generate Something New", "Stuck for ideas? Describe an outfit and Fitza creates it for you on the spot."],
                ].map(([title, desc], index) => (
                  <div key={title} className="relative flex gap-5 pl-14">
                    <div className="absolute left-0 top-0 grid h-10 w-10 place-items-center rounded-full border border-sky-300/60 bg-black/70 text-sm font-semibold text-sky-200 backdrop-blur">
                      {String(index + 1).padStart(2, "0")}
                    </div>
                    <div>
                      <h2 className="mb-2 text-lg font-semibold text-sky-300">{title}</h2>
                      <p className="max-w-xs text-sm leading-6 text-white/70">{desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Impact */}
        <div ref={impactRef} data-section="impact" className="flex min-h-screen snap-start items-center px-6 md:px-16">
          <div className="w-full max-w-6xl">
            <h1 className="mb-6 text-4xl font-bold md:text-6xl">You&apos;ll Actually Dress Better</h1>
            <p className="mb-14 max-w-2xl text-white/70">
              Whether it&apos;s a first date, a job interview, or just Tuesday, looking put-together shouldn&apos;t
              require a fashion degree.
            </p>
            <div className="grid gap-6 md:grid-cols-3">
              {[
                [
                  "No More 'Does This Look Okay?'",
                  "Get an honest answer in seconds, not a polite lie from someone who doesn't want the conversation.",
                ],
                [
                  "Stop Wasting Time Getting Dressed",
                  "Know what works before you're already running late. Find the winner faster, every time.",
                ],
                [
                  "Build a Wardrobe That Makes Sense",
                  "Generate outfit ideas, see what goes together, and stop buying things that don't match anything.",
                ],
              ].map(([title, desc]) => (
                <div key={title} className="rounded-lg bg-white/10 p-6 backdrop-blur">
                  <h2 className="mb-2 text-lg font-semibold">{title}</h2>
                  <p className="text-sm text-white/70">{desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* About */}
        <div ref={aboutRef} data-section="about" className="flex min-h-screen snap-start items-center px-6 md:px-16">
          <div className="grid w-full max-w-6xl gap-10 md:grid-cols-[0.9fr_1.1fr] md:items-center">
            <div>
              <p className="mb-4 text-sm font-semibold uppercase text-sky-300">About Fitza</p>
              <h1 className="mb-6 text-4xl font-bold md:text-6xl">Built by Students Who Got Tired of Guessing</h1>
              <p className="max-w-xl text-base leading-7 text-white/75 md:text-lg">
                We stood in front of mirrors every morning asking the same question. Eventually, we just built
                something that answers it.
              </p>
            </div>
            <div className="relative pl-10">
              <div className="absolute bottom-2 left-3 top-2 w-px bg-white/20" />
              {[
                [
                  "It started in class",
                  "A prototype. A camera. A wild idea that an AI could score an outfit better than asking your roommate.",
                ],
                [
                  "Turns out everyone has this problem",
                  "We shared it, and people got it immediately. Nobody wants to leave the house unsure. So we kept building.",
                ],
                [
                  "Now it's your personal stylist",
                  "Real-time scoring, AI outfit generation, and smart shopping suggestions. All in one place, all free to try.",
                ],
              ].map(([title, desc]) => (
                <div key={title} className="relative pb-9 last:pb-0">
                  <div className="absolute -left-10 top-1 h-6 w-6 rounded-full border border-sky-300/70 bg-black shadow-[0_0_22px_rgba(56,189,248,0.35)]" />
                  <h2 className="mb-2 text-xl font-semibold text-white">{title}</h2>
                  <p className="max-w-2xl text-sm leading-6 text-white/70 md:text-base">{desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {showGuestLimitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm">
          <div className="relative w-full max-w-md rounded-2xl border border-white/15 bg-[#0a0a0a] p-8 text-white shadow-2xl">
            <button
              onClick={() => setShowGuestLimitModal(false)}
              className="absolute right-4 top-4 text-xl leading-none text-white/30 transition hover:text-white/70"
            >
              ✕
            </button>
            <div className="mb-6 text-center">
              <p className="mb-4 text-5xl">🔒</p>
              <h2 className="text-xl font-bold">You&apos;ve used your {GUEST_SCAN_LIMIT} free scans</h2>
              <p className="mt-2 text-sm leading-6 text-white/60">
                Log in to unlock unlimited outfit scanning, outfit generation, and AI style rating — all free.
              </p>
            </div>
            <div className="flex flex-col gap-3">
              <Link
                href="/login"
                className="block w-full rounded-full bg-sky-400 py-3 text-center font-semibold text-black transition hover:bg-sky-300"
              >
                Log in to continue
              </Link>
              <button
                onClick={() => setShowGuestLimitModal(false)}
                className="w-full cursor-pointer rounded-full border border-white/25 py-3 font-semibold text-white transition hover:bg-white/10"
              >
                Maybe later
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
