"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { HelpCircle, LogOut, ScanLine, Sparkles, UserRound } from "lucide-react"

type Detection = {
  label: string
  confidence: number
  x: number
  y: number
  w: number
  h: number
  color: string
}

type OutfitScore = {
  overall: number
  colorHarmony: number
  compatibility: number
  verdict: string
}

type AnalyzeResponse = {
  personDetected: boolean
  personCount: number
  detections: Detection[]
  score: OutfitScore
  fitContext: string
  recommendation: string
}

type UserSession = {
  token: string
  user: {
    id: string
    name: string
    email: string
  }
}

const tabs = ["home", "features", "impact"] as const
const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

export default function Page() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const currentDetections = useRef<Detection[]>([])
  const renderBoxes = useRef<Detection[]>([])
  const requestInFlight = useRef(false)

  const [detections, setDetections] = useState<Detection[]>([])
  const [score, setScore] = useState<OutfitScore>({
    overall: 0,
    colorHarmony: 0,
    compatibility: 0,
    verdict: "Scanning",
  })
  const [fitContext, setFitContext] = useState("Point camera at one person")
  const [recommendation, setRecommendation] = useState("Point the camera at one full person so Fitza can analyze the outfit.")
  const [showRecommendation, setShowRecommendation] = useState(false)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [analysisError, setAnalysisError] = useState("")

  const [entered, setEntered] = useState(false)
  const [activeTab, setActiveTab] = useState<(typeof tabs)[number]>("home")
  const [session, setSession] = useState<UserSession | null>(null)
  const [showAuth, setShowAuth] = useState(false)
  const [authMode, setAuthMode] = useState<"login" | "signup">("login")
  const [authName, setAuthName] = useState("")
  const [authEmail, setAuthEmail] = useState("")
  const [authPassword, setAuthPassword] = useState("")
  const [authError, setAuthError] = useState("")
  const [authLoading, setAuthLoading] = useState(false)

  const homeRef = useRef<HTMLDivElement>(null)
  const featuresRef = useRef<HTMLDivElement>(null)
  const impactRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const saved = window.localStorage.getItem("fitza_session")
    if (!saved) return

    try {
      setSession(JSON.parse(saved) as UserSession)
    } catch {
      window.localStorage.removeItem("fitza_session")
    }
  }, [])

  const saveSession = (nextSession: UserSession) => {
    window.localStorage.setItem("fitza_session", JSON.stringify(nextSession))
    setSession(nextSession)
    setShowAuth(false)
    setEntered(true)
  }

  const logout = () => {
    window.localStorage.removeItem("fitza_session")
    setSession(null)
    setEntered(false)
    setShowAuth(false)
    currentDetections.current = []
    renderBoxes.current = []
    setDetections([])
  }

  const submitAuth = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setAuthError("")
    setAuthLoading(true)

    try {
      const response = await fetch(`${API_BASE}/api/auth/${authMode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: authName,
          email: authEmail,
          password: authPassword,
        }),
      })

      const data = await response.json()
      if (!response.ok) throw new Error(data.error || "Authentication failed")

      saveSession(data as UserSession)
      setAuthPassword("")
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "Authentication failed")
    } finally {
      setAuthLoading(false)
    }
  }

  const captureFrame = useCallback(() => {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) return Promise.resolve<Blob | null>(null)

    const canvas = captureCanvasRef.current ?? document.createElement("canvas")
    captureCanvasRef.current = canvas
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight

    const ctx = canvas.getContext("2d")
    if (!ctx) return Promise.resolve<Blob | null>(null)

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)

    return new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.82)
    })
  }, [])

  const analyzeFrame = useCallback(async () => {
    if (requestInFlight.current) return

    const blob = await captureFrame()
    if (!blob) return

    requestInFlight.current = true
    setIsAnalyzing(true)

    try {
      const formData = new FormData()
      formData.append("image", blob, "camera-frame.jpg")

      const response = await fetch(`${API_BASE}/api/analyze`, {
        method: "POST",
        headers: session ? { Authorization: `Bearer ${session.token}` } : undefined,
        body: formData,
      })

      if (!response.ok) {
        const details = await response.json().catch(() => null)
        throw new Error(details?.error || `Analyzer returned ${response.status}`)
      }

      const result = (await response.json()) as AnalyzeResponse
      const boxes = result.personDetected && result.personCount === 1 ? result.detections ?? [] : []

      currentDetections.current = boxes
      if (!boxes.length) renderBoxes.current = []
      if (!renderBoxes.current.length) renderBoxes.current = boxes

      setDetections(boxes)
      setScore(result.score)
      setFitContext(result.fitContext)
      setRecommendation(result.recommendation)
      setAnalysisError("")
    } catch (error) {
      setAnalysisError(error instanceof Error ? error.message : "Unable to analyze frame")
      if (error instanceof Error && error.message.toLowerCase().includes("log in")) logout()
      currentDetections.current = []
      renderBoxes.current = []
      setDetections([])
      setScore({
        overall: 0,
        colorHarmony: 0,
        compatibility: 0,
        verdict: "Analyzer offline",
      })
      setFitContext("Start the backend on port 3001")
    } finally {
      requestInFlight.current = false
      setIsAnalyzing(false)
    }
  }, [captureFrame, session])

  const drawDetections = useCallback(() => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas) return

    const ctx = canvas.getContext("2d")
    if (!ctx) return

    canvas.width = video.videoWidth || window.innerWidth
    canvas.height = video.videoHeight || window.innerHeight
    ctx.clearRect(0, 0, canvas.width, canvas.height)

    const targets = currentDetections.current
    if (!targets.length) return

    const smoothBoxes = targets.map((target, index) => {
      const prev = renderBoxes.current[index] || target
      return {
        ...target,
        x: lerp(prev.x, target.x, 0.12),
        y: lerp(prev.y, target.y, 0.12),
        w: lerp(prev.w, target.w, 0.12),
        h: lerp(prev.h, target.h, 0.12),
      }
    })

    smoothBoxes.forEach((box) => {
      ctx.strokeStyle = box.color
      ctx.lineWidth = box.label === "person" ? 4 : 3
      ctx.strokeRect(box.x, box.y, box.w, box.h)

      ctx.fillStyle = box.label === "person" ? "rgba(0, 0, 0, 0.72)" : box.color
      ctx.fillRect(box.x, Math.max(0, box.y - 28), Math.max(92, box.label.length * 10 + 58), 28)
      ctx.fillStyle = box.label === "person" ? "#ffffff" : "#111827"
      ctx.font = "600 14px Arial"
      ctx.fillText(`${box.label} ${Math.round(box.confidence * 100)}%`, box.x + 10, Math.max(18, box.y - 9))
    })

    renderBoxes.current = smoothBoxes
  }, [])

  useEffect(() => {
    if (!entered) return
    let stream: MediaStream | undefined

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: "environment" } } })
      .then((cameraStream) => {
        stream = cameraStream
        if (videoRef.current) videoRef.current.srcObject = cameraStream
      })
      .catch(() => {
        setFitContext("Camera permission needed")
      })

    return () => stream?.getTracks().forEach((track) => track.stop())
  }, [entered])

  useEffect(() => {
    if (!entered) return

    const firstFrame = window.setTimeout(analyzeFrame, 1000)
    const interval = window.setInterval(analyzeFrame, 7000)
    return () => {
      window.clearTimeout(firstFrame)
      clearInterval(interval)
    }
  }, [entered, analyzeFrame])

  useEffect(() => {
    let id: number

    const loop = () => {
      drawDetections()
      id = requestAnimationFrame(loop)
    }

    loop()
    return () => cancelAnimationFrame(id)
  }, [drawDetections])

  useEffect(() => {
    const sections = [
      { id: "home", ref: homeRef },
      { id: "features", ref: featuresRef },
      { id: "impact", ref: impactRef },
    ]

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const id = entry.target.getAttribute("data-section")
            if (id === "home" || id === "features" || id === "impact") setActiveTab(id)
          }
        })
      },
      {
        threshold: 0.3,
        rootMargin: "-20% 0px -40% 0px",
      }
    )

    sections.forEach((sec) => sec.ref.current && observer.observe(sec.ref.current))
    return () => observer.disconnect()
  }, [])

  if (showAuth && !session) {
    return (
      <div className="relative min-h-screen w-screen overflow-hidden bg-black text-white">
        <video autoPlay loop muted playsInline className="absolute inset-0 h-full w-full object-cover">
          <source src="/fashion.mp4" type="video/mp4" />
        </video>
        <div className="absolute inset-0 bg-black/65" />

        <div className="relative z-10 flex min-h-screen items-center justify-center px-5 py-10">
          <div className="w-full max-w-md rounded-lg border border-white/15 bg-black/65 p-6 backdrop-blur">
            <div className="mb-6">
              <h1 className="text-2xl font-semibold">FITZA AI</h1>
              <p className="mt-2 text-sm text-white/65">Sign in to start the one-person outfit detector.</p>
            </div>

            <div className="mb-5 grid grid-cols-2 rounded-full bg-white/10 p-1">
              <button
                type="button"
                onClick={() => {
                  setAuthMode("login")
                  setAuthError("")
                }}
                className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                  authMode === "login" ? "bg-white text-black" : "text-white/70"
                }`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode("signup")
                  setAuthError("")
                }}
                className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                  authMode === "signup" ? "bg-white text-black" : "text-white/70"
                }`}
              >
                Sign up
              </button>
            </div>

            <form onSubmit={submitAuth} className="space-y-4">
              {authMode === "signup" && (
                <label className="block text-sm">
                  <span className="mb-2 block text-white/70">Name</span>
                  <input
                    value={authName}
                    onChange={(event) => setAuthName(event.target.value)}
                    className="w-full rounded-lg border border-white/15 bg-white/10 px-4 py-3 text-white outline-none transition placeholder:text-white/35 focus:border-sky-300"
                    placeholder="Your name"
                  />
                </label>
              )}

              <label className="block text-sm">
                <span className="mb-2 block text-white/70">Email</span>
                <input
                  type="email"
                  value={authEmail}
                  onChange={(event) => setAuthEmail(event.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-white/10 px-4 py-3 text-white outline-none transition placeholder:text-white/35 focus:border-sky-300"
                  placeholder="you@example.com"
                />
              </label>

              <label className="block text-sm">
                <span className="mb-2 block text-white/70">Password</span>
                <input
                  type="password"
                  value={authPassword}
                  onChange={(event) => setAuthPassword(event.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-white/10 px-4 py-3 text-white outline-none transition placeholder:text-white/35 focus:border-sky-300"
                  placeholder="At least 6 characters"
                />
              </label>

              {authError && <p className="rounded-lg bg-red-500/15 px-4 py-3 text-sm text-red-100">{authError}</p>}

              <button
                type="submit"
                disabled={authLoading}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-sky-400 px-5 py-3 font-semibold text-black transition hover:bg-sky-300 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <UserRound size={18} />
                {authLoading ? "Please wait..." : authMode === "login" ? "Login" : "Create account"}
              </button>
            </form>
          </div>
        </div>
      </div>
    )
  }

  if (!entered) {
    return (
      <div className="relative h-screen w-screen overflow-hidden text-white">
        <video autoPlay loop muted playsInline className="absolute inset-0 h-full w-full object-cover">
          <source src="/fashion.mp4" type="video/mp4" />
        </video>

        <div className="absolute inset-0 bg-black/55" />

        <div className="absolute left-0 right-0 top-0 z-20 flex items-center justify-between px-6 py-5 md:px-10">
          <h1 className="text-2xl font-semibold tracking-normal">FITZA AI</h1>

          <div className="flex items-center gap-5">
            <div className="hidden gap-10 text-sm md:flex">
              {tabs.map((tab) => (
                <button
                  key={tab}
                  onClick={() => {
                    const map = { home: homeRef, features: featuresRef, impact: impactRef }
                    map[tab].current?.scrollIntoView({ behavior: "smooth" })
                  }}
                  className={`border-b-2 pb-2 capitalize transition ${
                    activeTab === tab ? "border-sky-400 text-sky-300" : "border-transparent text-white/70"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
            {session && (
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm text-white/80 transition hover:bg-white/20"
              >
                <LogOut size={16} />
                Logout
              </button>
            )}
          </div>
        </div>

        <div className="relative z-10 h-full snap-y snap-mandatory overflow-y-scroll">
          <div ref={homeRef} data-section="home" className="flex h-screen snap-start items-center px-6 md:px-16">
            <div className="max-w-3xl">
              <h1 className="mb-6 text-4xl font-bold leading-tight md:text-6xl">
                Detect the outfit. Score the harmony.
              </h1>

              <p className="mb-8 max-w-xl text-base text-white/75 md:text-lg">
                Point your camera at one person and Fitza checks color harmony, item compatibility, and overall outfit balance.
              </p>

              <button
                onClick={() => {
                  if (session) {
                    setEntered(true)
                    return
                  }

                  setShowAuth(true)
                }}
                className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 font-semibold text-black transition hover:bg-sky-100"
              >
                <ScanLine size={18} />
                Start detection
              </button>
            </div>
          </div>

          <div ref={featuresRef} data-section="features" className="flex min-h-screen snap-start items-center px-6 md:px-16">
            <div className="w-full max-w-6xl">
              <h1 className="mb-6 text-4xl font-bold md:text-6xl">How Fitza AI Thinks</h1>

              <p className="mb-14 max-w-2xl text-white/70">
                A fashion intelligence loop that detects a full outfit, evaluates color harmony, and scores item compatibility.
              </p>

              <div className="grid gap-5 md:grid-cols-5">
                {[
                  ["Capture", "Open the camera."],
                  ["Detect", "Find the person and clothing regions."],
                  ["Analyze", "Read colors and outfit balance."],
                  ["Score", "Show a clear outfit rating."],
                  ["Recommend", "Reveal advice when asked."],
                ].map(([title, desc]) => (
                  <div key={title} className="rounded-lg border border-white/15 bg-black/25 p-5 backdrop-blur">
                    <h2 className="mb-2 text-lg font-semibold text-sky-300">{title}</h2>
                    <p className="text-sm text-white/70">{desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div ref={impactRef} data-section="impact" className="flex min-h-screen snap-start items-center px-6 md:px-16">
            <div className="w-full max-w-6xl">
              <h1 className="mb-6 text-4xl font-bold md:text-6xl">From uncertainty to confidence</h1>

              <p className="mb-14 max-w-2xl text-white/70">
                Fitza AI turns a quick camera scan into a practical score and a styling next step.
              </p>

              <div className="grid gap-6 md:grid-cols-3">
                {[
                  ["Full Outfit Detection", "Focus on one person instead of classifying a single item."],
                  ["Harmony Score", "Judge whether the outfit colors work together."],
                  ["Compatibility Score", "Estimate how well the pieces belong in the same look."],
                ].map(([title, desc]) => (
                  <div key={title} className="rounded-lg bg-white/10 p-6 backdrop-blur">
                    <h2 className="mb-2 text-lg font-semibold">{title}</h2>
                    <p className="text-sm text-white/70">{desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-black text-white">
      <video ref={videoRef} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" />
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-black/35" />

      <section className="absolute left-4 top-4 w-[calc(100%-2rem)] rounded-lg border border-white/15 bg-black/55 p-4 backdrop-blur md:left-6 md:top-6 md:w-80">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <p className="text-xs uppercase text-sky-300">Detection task</p>
            <h2 className="text-lg font-semibold">Trained person detector</h2>
            <p className="text-xs text-white/55">{session?.user.name}</p>
          </div>
          <UserRound className="text-sky-300" size={24} />
        </div>

        <div className="flex flex-wrap gap-2">
          <span className="rounded-full bg-white/12 px-3 py-1 text-sm">
            {detections.length === 1 ? "One person locked" : "Waiting for one person"}
          </span>
        </div>
        <p className="mt-3 text-xs text-white/60">
          {isAnalyzing ? "Analyzing live frame..." : analysisError || "Live ML scan refreshes every few seconds."}
        </p>
      </section>

      <button
        type="button"
        onClick={logout}
        aria-label="Logout"
        title="Logout"
        className="absolute right-4 top-4 grid h-11 w-11 place-items-center rounded-full border border-white/15 bg-black/55 text-white backdrop-blur transition hover:bg-black/70 md:right-6 md:top-6"
      >
        <LogOut size={20} />
      </button>

      <section className="absolute bottom-5 left-4 right-4 rounded-lg border border-white/15 bg-black/65 p-4 backdrop-blur md:bottom-8 md:left-auto md:right-8 md:w-96">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase text-sky-300">{fitContext}</p>
            <div className="mt-1 flex items-end gap-3">
              <h2 className="text-5xl font-bold leading-none">{score.overall || "--"}</h2>
              <span className="pb-1 text-sm text-white/65">/ 100</span>
            </div>
            <p className="mt-1 text-sm text-white/75">{score.verdict}</p>
          </div>

          <button
            type="button"
            aria-label="Show outfit recommendation"
            title="Show outfit recommendation"
            onClick={() => setShowRecommendation((current) => !current)}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sky-400 text-black transition hover:bg-sky-300"
          >
            <HelpCircle size={22} />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <ScoreMeter label="Color harmony" value={score.colorHarmony} />
          <ScoreMeter label="Compatibility" value={score.compatibility} />
        </div>

        {showRecommendation && (
          <div className="mt-4 rounded-lg bg-white/10 p-4">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-sky-200">
              <Sparkles size={16} />
              Recommendation
            </div>
            <p className="text-sm leading-6 text-white/80">{recommendation}</p>
          </div>
        )}
      </section>
    </main>
  )
}

function ScoreMeter({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2 text-xs text-white/70">
        <span>{label}</span>
        <span>{value || "--"}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-white/15">
        <div className="h-full rounded-full bg-sky-400 transition-all" style={{ width: `${value || 0}%` }} />
      </div>
    </div>
  )
}
