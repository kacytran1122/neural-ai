"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Camera, HelpCircle, Sparkles } from "lucide-react"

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
  lighting: number
  verdict: string
}

type AnalyzeResponse = {
  personDetected: boolean
  personCount: number
  image?: {
    width: number
    height: number
  }
  detections: Detection[]
  score: OutfitScore
  fitContext: string
  recommendation: string
}

const tabs = ["home", "features", "impact", "about"] as const
const LOCAL_API_BASE = "http://localhost:3001"
const DEPLOYED_API_BASE = "https://neural-ai-api.onrender.com"
const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ||
  (typeof window !== "undefined" && !["localhost", "127.0.0.1"].includes(window.location.hostname) ? DEPLOYED_API_BASE : LOCAL_API_BASE)
const ANALYSIS_REFRESH_MS = 1000
const ANALYSIS_TIMEOUT_MS = 12000
const MAX_ANALYSIS_FRAME_SIZE = 720
const cameraModes = [
  { label: "Selfie", value: "user" },
  { label: "Back", value: "environment" },
] as const

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

export default function Page() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const currentDetections = useRef<Detection[]>([])
  const renderBoxes = useRef<Detection[]>([])
  const analysisImageSize = useRef<{ width: number; height: number } | null>(null)
  const requestInFlight = useRef(false)

  const [detections, setDetections] = useState<Detection[]>([])
  const [score, setScore] = useState<OutfitScore>({
    overall: 0,
    colorHarmony: 0,
    compatibility: 0,
    lighting: 0,
    verdict: "Scanning",
  })
  const [fitContext, setFitContext] = useState("Position one person in frame")
  const [recommendation, setRecommendation] = useState("Position one full outfit in view so Fitza can complete a detailed analysis.")
  const [showRecommendation, setShowRecommendation] = useState(false)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [analysisError, setAnalysisError] = useState("")
  const [cameraMode, setCameraMode] = useState<(typeof cameraModes)[number]["value"]>("environment")

  const [entered, setEntered] = useState(false)
  const [activeTab, setActiveTab] = useState<(typeof tabs)[number]>("home")

  const homeRef = useRef<HTMLDivElement>(null)
  const featuresRef = useRef<HTMLDivElement>(null)
  const impactRef = useRef<HTMLDivElement>(null)
  const aboutRef = useRef<HTMLDivElement>(null)

  const captureFrame = useCallback(() => {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) return Promise.resolve<Blob | null>(null)

    const canvas = captureCanvasRef.current ?? document.createElement("canvas")
    captureCanvasRef.current = canvas
    const scale = Math.min(1, MAX_ANALYSIS_FRAME_SIZE / Math.max(video.videoWidth, video.videoHeight))
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)

    const ctx = canvas.getContext("2d")
    if (!ctx) return Promise.resolve<Blob | null>(null)

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)

    return new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.72)
    })
  }, [])

  const analyzeFrame = useCallback(async () => {
    if (requestInFlight.current) return

    const blob = await captureFrame()
    if (!blob) return

    requestInFlight.current = true
    setIsAnalyzing(true)
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), ANALYSIS_TIMEOUT_MS)

    try {
      const formData = new FormData()
      formData.append("image", blob, "camera-frame.jpg")

      const response = await fetch(`${API_BASE}/api/analyze`, {
        method: "POST",
        body: formData,
        cache: "no-store",
        signal: controller.signal,
      })

      if (!response.ok) {
        const details = await response.json().catch(() => null)
        const serverError = details?.error || details?.message || ""
        throw new Error(serverError.toLowerCase().includes("log in") ? "Fitza analyzer is updating. Please try again in a moment." : serverError || `Analyzer returned ${response.status}`)
      }

      const result = (await response.json()) as AnalyzeResponse
      const boxes =
        result.personDetected && result.personCount === 1
          ? (result.detections ?? [])
              .filter((box) => box.label === "person")
              .slice(0, 1)
              .map((box) => ({ ...box, color: "#38bdf8" }))
          : []

      currentDetections.current = boxes
      if (!boxes.length) renderBoxes.current = []
      if (!renderBoxes.current.length) renderBoxes.current = boxes
      analysisImageSize.current = result.image ?? null

      setDetections(boxes)
      setScore(result.score)
      setFitContext(result.fitContext)
      setRecommendation(result.recommendation)
      setAnalysisError("")
    } catch (error) {
      setAnalysisError(error instanceof Error ? error.message : "Unable to analyze frame")
      currentDetections.current = []
      renderBoxes.current = []
      analysisImageSize.current = null
      setDetections([])
      setScore({
        overall: 0,
        colorHarmony: 0,
        compatibility: 0,
        lighting: 0,
        verdict: "Analyzer offline",
      })
      setFitContext(typeof window !== "undefined" && window.location.hostname === "localhost" ? "Start the backend on port 3001" : "Fitza service unavailable")
    } finally {
      window.clearTimeout(timeout)
      requestInFlight.current = false
      setIsAnalyzing(false)
    }
  }, [captureFrame])

  const drawDetections = useCallback(() => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas) return

    const ctx = canvas.getContext("2d")
    if (!ctx) return

    const displayWidth = video.clientWidth || window.innerWidth
    const displayHeight = video.clientHeight || window.innerHeight
    const videoWidth = analysisImageSize.current?.width || video.videoWidth || displayWidth
    const videoHeight = analysisImageSize.current?.height || video.videoHeight || displayHeight

    canvas.width = displayWidth
    canvas.height = displayHeight
    ctx.clearRect(0, 0, canvas.width, canvas.height)

    const targets = currentDetections.current.slice(0, 1)
    if (!targets.length) return

    const coverScale = Math.max(displayWidth / videoWidth, displayHeight / videoHeight)
    const renderedWidth = videoWidth * coverScale
    const renderedHeight = videoHeight * coverScale
    const offsetX = (displayWidth - renderedWidth) / 2
    const offsetY = (displayHeight - renderedHeight) / 2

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
      const x = offsetX + box.x * coverScale
      const y = offsetY + box.y * coverScale
      const w = box.w * coverScale
      const h = box.h * coverScale

      ctx.strokeStyle = box.color
      ctx.lineWidth = 4
      ctx.strokeRect(x, y, w, h)

      const label = `Analyzing outfit ${Math.round(box.confidence * 100)}%`
      ctx.fillStyle = "rgba(0, 0, 0, 0.76)"
      ctx.fillRect(x, Math.max(0, y - 32), Math.max(178, label.length * 8 + 24), 32)
      ctx.fillStyle = "#e0f2fe"
      ctx.font = "600 14px Arial"
      ctx.fillText(label, x + 12, Math.max(20, y - 11))
    })

    renderBoxes.current = smoothBoxes
  }, [])

  useEffect(() => {
    if (!entered) return
    let stream: MediaStream | undefined
    let cancelled = false

    currentDetections.current = []
    renderBoxes.current = []
    analysisImageSize.current = null
    setDetections([])
    setFitContext("Starting camera")
    setAnalysisError("")

    navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode: { ideal: cameraMode },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      })
      .then((cameraStream) => {
        if (cancelled) {
          cameraStream.getTracks().forEach((track) => track.stop())
          return
        }
        stream = cameraStream
        if (videoRef.current) {
          videoRef.current.srcObject = cameraStream
          void videoRef.current.play().catch(() => {})
        }
        setFitContext("Position one person in frame")
      })
      .catch(() => {
        setFitContext("Camera permission needed")
      })

    return () => {
      cancelled = true
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [entered, cameraMode])

  useEffect(() => {
    if (!entered) return

    let cancelled = false
    let timer: number

    const runAnalysisLoop = async () => {
      await analyzeFrame()
      if (!cancelled) timer = window.setTimeout(runAnalysisLoop, ANALYSIS_REFRESH_MS)
    }

    timer = window.setTimeout(runAnalysisLoop, 500)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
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
      { id: "about", ref: aboutRef },
    ]

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const id = entry.target.getAttribute("data-section")
            if (id === "home" || id === "features" || id === "impact" || id === "about") setActiveTab(id)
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
                    const map = { home: homeRef, features: featuresRef, impact: impactRef, about: aboutRef }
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
          </div>
        </div>

        <div className="relative z-10 h-full snap-y snap-mandatory overflow-y-scroll">
          <div ref={homeRef} data-section="home" className="flex h-screen snap-start items-center px-6 md:px-16">
            <div className="max-w-3xl">
              <h1 className="mb-6 text-3xl font-bold leading-tight md:text-5xl lg:text-6xl">
                <span className="hero-title-animate">
                  Know Your Best Look
                  <br />
                  Before You Walk Out
                </span>
              </h1>

              <p className="mb-8 max-w-xl text-base text-white/75 md:text-lg">
                Fitza helps you feel confident in what you wear by giving quick, clear feedback on your outfit before the moment matters.
              </p>

              <button
                onClick={() => {
                  setEntered(true)
                }}
                className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 font-semibold text-black transition hover:bg-sky-100"
              >
                Try Fitza
              </button>
            </div>
          </div>

          <div ref={featuresRef} data-section="features" className="flex min-h-screen snap-start items-center px-6 md:px-16">
            <div className="w-full max-w-6xl">
              <h1 className="mb-6 text-4xl font-bold md:text-6xl">How Fitza Helps You Choose</h1>

              <p className="mb-14 max-w-2xl text-white/70">
                From a quick outfit check to clear styling guidance, Fitza helps you feel more certain about what you wear.
              </p>

              <div className="relative mt-12 max-w-3xl">
                <div className="absolute bottom-0 left-5 top-0 w-px bg-white/20" />
                <div className="relative grid gap-8">
                  {[
                    ["Check Your Look", "Open Fitza when you want a second opinion before heading out."],
                    ["See the Whole Outfit", "Review how your pieces work together as one complete look."],
                    ["Understand the Balance", "Get a clearer sense of what feels polished, coordinated, or unfinished."],
                    ["Compare With Confidence", "Use a simple rating to decide whether to keep, adjust, or try another outfit."],
                    ["Get Style Direction", "Receive practical suggestions that help you improve the look without overthinking it."],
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

          <div ref={impactRef} data-section="impact" className="flex min-h-screen snap-start items-center px-6 md:px-16">
            <div className="w-full max-w-6xl">
              <h1 className="mb-6 text-4xl font-bold md:text-6xl">Feel Confident in Every Look</h1>

              <p className="mb-14 max-w-2xl text-white/70">
                Fitza AI helps you understand what feels polished, balanced, and ready to wear before you step out.
              </p>

              <div className="grid gap-6 md:grid-cols-3">
                {[
                  ["Dress With Clarity", "See whether your outfit feels coordinated, balanced, and put together."],
                  ["Save Time Choosing", "Get quick feedback when you are deciding between looks or finishing an outfit."],
                  ["Shop More Intentionally", "Understand what works with your style before adding new pieces to your wardrobe."],
                ].map(([title, desc]) => (
                  <div key={title} className="rounded-lg bg-white/10 p-6 backdrop-blur">
                    <h2 className="mb-2 text-lg font-semibold">{title}</h2>
                    <p className="text-sm text-white/70">{desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div ref={aboutRef} data-section="about" className="flex min-h-screen snap-start items-center px-6 md:px-16">
            <div className="grid w-full max-w-6xl gap-10 md:grid-cols-[0.9fr_1.1fr] md:items-center">
              <div>
                <p className="mb-4 text-sm font-semibold uppercase text-sky-300">About Fitza</p>
                <h1 className="mb-6 text-4xl font-bold md:text-6xl">From Class Project to B2C Product</h1>
                <p className="max-w-xl text-base leading-7 text-white/75 md:text-lg">
                  Fitza began as a student-built idea with a practical goal: help people answer one everyday question with more confidence.
                </p>
              </div>

              <div className="relative pl-10">
                <div className="absolute bottom-2 left-3 top-2 w-px bg-white/20" />

                {[
                  ["Classroom start", "A simple prototype for turning outfit feedback into something fast, visual, and easy to understand."],
                  ["Real customer problem", "The idea grew around everyday moments: choosing an outfit, checking a look, or deciding what to buy next."],
                  ["Consumer product vision", "Fitza is becoming a personal styling companion built for real wardrobes, real choices, and real confidence."],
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
            <p className="text-xs uppercase text-sky-300">Live styling</p>
            <h2 className="text-lg font-semibold">Live Outfit Check</h2>
          </div>
          <Sparkles className="text-sky-300" size={24} />
        </div>

        <div className="mb-3 grid grid-cols-2 gap-2 rounded-full bg-white/10 p-1">
          {cameraModes.map((mode) => (
            <button
              key={mode.value}
              type="button"
              onClick={() => setCameraMode(mode.value)}
              className={`flex items-center justify-center gap-2 rounded-full px-3 py-2 text-sm font-semibold transition ${
                cameraMode === mode.value ? "bg-sky-400 text-black" : "text-white/75 hover:bg-white/10 hover:text-white"
              }`}
            >
              <Camera size={15} />
              {mode.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <span className="rounded-full bg-white/12 px-3 py-1 text-sm">
            {detections.length === 1 ? "One person detected" : "Waiting for one person"}
          </span>
        </div>
        <p className="mt-3 text-xs text-white/60">
          {isAnalyzing ? "Analyzing live frame..." : analysisError || "Live analysis refreshes every few seconds."}
        </p>
      </section>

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

        <div className="grid grid-cols-3 gap-3">
          <ScoreMeter label="Color harmony" value={score.colorHarmony} />
          <ScoreMeter label="Compatibility" value={score.compatibility} />
          <ScoreMeter label="Lighting" value={score.lighting} />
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
