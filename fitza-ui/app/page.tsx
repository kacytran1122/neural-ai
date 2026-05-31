"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useSession } from "next-auth/react"
import { ArrowRight, Camera, HelpCircle, Sparkles, Upload } from "lucide-react"
import Link from "next/link"

type Detection = {
  label: string
  confidence: number
  x: number
  y: number
  w: number
  h: number
  color: string
  clothingColor?: string
}

type WeatherData = {
  temp: number | null
  description: string
  rainPercent: number | null
  icon: string
  city: string
  configured: boolean
}

type LocationData = {
  city: string
  country: string
  lang: string
}

type OutfitScore = {
  overall: number
  colorHarmony: number
  compatibility: number
  verdict: string
}

type PoseGuide = {
  quality: number
  suggestions: string[]
  ready: boolean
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
  coverage?: string
  poseGuide?: PoseGuide
}

// ── Recommendation bank ────────────────────────────────────────────────────
// One recommendation fires per completed scoring window, chosen by context
// (which score is weakest) and never repeated within a session.

const RECOMMENDATION_BANK: Record<string, string[]> = {
  harmony_low: [
    "Colour harmony is the piece to improve first. Repeat one visible colour from your top -echo it in your shoes, belt, or bag to pull the look together.",
    "Your palette is competing with itself. Anchor the outfit with one neutral (white, beige, or grey) and keep accent colours to two at most.",
    "Try a tonal approach -different shades of the same hue instantly lift colour harmony without needing a full outfit change.",
    "The colours clash slightly. A classic fix: match your shoe colour to one item already in the outfit to create a visual loop.",
  ],
  compat_low: [
    "Item compatibility is holding the look back. Keep silhouettes in the same family -if one piece is relaxed, soften the rest to match.",
    "Your pieces are speaking different style languages. Pick one clear vibe -casual, smart-casual, or formal -and dress every item to it.",
    "Proportions are slightly off. An oversized top pairs best with slim or tapered bottoms, and vice versa -try balancing the volumes.",
    "Mixing too many textures at once can clash. Let one textured piece lead and keep everything else clean and simple around it.",
  ],
  both_low: [
    "Start with a clean base: one neutral top (white, grey, or navy) plus well-fitting dark jeans covers most contexts and scores well.",
    "Strip back to two pieces you know work together, then add a third only if it shares at least one colour or silhouette quality with the others.",
    "When in doubt, go monochromatic -head-to-toe in one colour or close tones reads as intentional and scores high on both metrics.",
  ],
  good: [
    "Solid coordination. A single tonal accessory -bag, watch, or scarf -in a colour already in your outfit would tie it together further.",
    "Good balance. To sharpen it, check proportions: a cropped top with high-waisted bottoms or a tucked shirt creates intentional structure.",
    "Looking cohesive. The next lever is fit -even well-matched pieces fall flat when the sizing is a touch off.",
    "Well put together. One finishing detail -a clean leather belt or minimal jewellery -often closes the gap between good and great.",
  ],
  strong: [
    "Strong look overall. One detail -a belt, minimal jewellery, or clean shoes -often pushes a great outfit to memorable.",
    "Your colour harmony and compatibility are both in great shape. Texture contrast is the next move: try matte against a subtle sheen.",
    "Excellent coordination. Wear it with confidence -that's the last piece the outfit needs.",
    "This look scores well because every piece earns its place. Next time, try one unexpected accent colour to give it a signature edge.",
  ],
}

function selectRecommendation(score: OutfitScore, seen: Set<string>): string | null {
  const { overall, colorHarmony, compatibility } = score
  let context: string
  if (overall >= 80)                              context = "strong"
  else if (colorHarmony < 50 && compatibility < 50) context = "both_low"
  else if (colorHarmony < compatibility - 8)      context = "harmony_low"
  else if (compatibility < colorHarmony - 8)      context = "compat_low"
  else                                            context = "good"

  const pool = RECOMMENDATION_BANK[context]
  let available = pool.filter((r) => !seen.has(r))
  if (!available.length) {
    // All tips in this context seen -cycle by clearing this pool from seen
    pool.forEach((r) => seen.delete(r))
    available = [...pool]
  }
  return available[Math.floor(Math.random() * available.length)]
}

const tabs = ["home", "features", "impact", "about"] as const
const LOCAL_API_BASE = "http://localhost:3001"
const DEPLOYED_API_BASE = "https://neural-ai-api.onrender.com"
const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ||
  (typeof window !== "undefined" && !["localhost", "127.0.0.1"].includes(window.location.hostname) ? DEPLOYED_API_BASE : LOCAL_API_BASE)
const ANALYSIS_REFRESH_MS = 750
const ANALYSIS_TIMEOUT_MS = 12000
const MAX_ANALYSIS_FRAME_SIZE = 720
const SCORING_WINDOW_MS = 20000
const cameraModes = [
  { label: "Selfie", value: "user" },
  { label: "Back", value: "environment" },
] as const
type CameraMode = (typeof cameraModes)[number]["value"]

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

const normalizeDetections = (result: AnalyzeResponse) => {
  const imageWidth = result.image?.width || MAX_ANALYSIS_FRAME_SIZE
  const imageHeight = result.image?.height || MAX_ANALYSIS_FRAME_SIZE

  return (result.detections ?? [])
    .map((box) => {
      const x = clamp(Number(box.x) || 0, 0, imageWidth - 1)
      const y = clamp(Number(box.y) || 0, 0, imageHeight - 1)
      const w = clamp(Number(box.w) || 0, 1, imageWidth - x)
      const h = clamp(Number(box.h) || 0, 1, imageHeight - y)

      return {
        ...box,
        confidence: clamp(Number(box.confidence) || 0, 0, 1),
        x,
        y,
        w,
        h,
        color: box.color || (box.label === "person" ? "#38bdf8" : "#f97316"),
      }
    })
    .sort((a, b) => (a.label === "person" ? -1 : 0) - (b.label === "person" ? -1 : 0))
}

const isPhoneDevice = () => {
  if (typeof navigator === "undefined" || typeof window === "undefined") return false
  const phoneUserAgent = /Android|iPhone|iPod|IEMobile|Opera Mini/i.test(navigator.userAgent)
  return phoneUserAgent || (navigator.maxTouchPoints > 1 && window.innerWidth <= 768)
}

const isCameraModeDisabled = (mode: CameraMode, isPhone: boolean | null) => {
  if (isPhone === null) return false
  // On phone: only allow back camera (environment), block selfie camera (user)
  if (isPhone) return mode === "user"
  // On desktop/computer: only allow selfie camera (user), block back camera (environment)
  return mode === "environment"
}

export default function Page() {
  const { data: session, status: sessionStatus } = useSession()
  const userIdRef = useRef<string | null>(null)

  useEffect(() => {
    userIdRef.current = (session?.user as { id?: string })?.id ?? null
  }, [session])

  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const cropOffsetRef = useRef<{ srcX: number; srcY: number } | null>(null)

  const currentDetections = useRef<Detection[]>([])
  const renderBoxes = useRef<Detection[]>([])
  const analysisImageSize = useRef<{ width: number; height: number } | null>(null)
  const requestInFlight = useRef(false)
  const displayedScore = useRef<OutfitScore | null>(null)
  const seenRecommendations = useRef<Set<string>>(new Set())
  const lastSpokenScore = useRef<number>(0)
  const scoreOverallRef = useRef<number>(0)
  const scoringGraceRef = useRef<number>(0)
  const recommendationLockedUntilRef = useRef<number>(0)
  const weatherRef = useRef<WeatherData | null>(null)
  const locationRef = useRef<LocationData | null>(null)
  const cropRatioRef = useRef(0.75)
  const scoringWindowRef = useRef<{
    startTime: number
    scores: number[]
    harmonyScores: number[]
    compatibilityScores: number[]
    verdicts: string[]
  } | null>(null)

  const [detections, setDetections] = useState<Detection[]>([])
  const [score, setScore] = useState<OutfitScore>({
    overall: 0,
    colorHarmony: 0,
    compatibility: 0,
    verdict: "Scanning",
  })
  const [fitContext, setFitContext] = useState("Position full outfit in frame")
  const [recommendation, setRecommendation] = useState("")
  const [showRecommendation, setShowRecommendation] = useState(false)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [isScoring, setIsScoring] = useState(false)
  const [scoringProgress, setScoringProgress] = useState(0)
  const [analysisError, setAnalysisError] = useState("")
  const [apiStatus, setApiStatus] = useState<"connecting" | "ready" | "error">("connecting")
  const [cameraMode, setCameraMode] = useState<CameraMode>("environment")
  const [isPhone, setIsPhone] = useState<boolean | null>(null)
  const [cropRatio, setCropRatio] = useState(0.75)

  const [weather, setWeather] = useState<WeatherData | null>(null)
  const [location, setLocation] = useState<LocationData | null>(null)

  const [entered, setEntered] = useState(false)
  const [cameraFailed, setCameraFailed] = useState(false)
  const [cameraKey, setCameraKey] = useState(0)
  const [cropGuide, setCropGuide] = useState<{ left: string; width: string } | null>(null)
  const [activeTab, setActiveTab] = useState<(typeof tabs)[number]>("home")
  // const [showExtensionModal, setShowExtensionModal] = useState(false)
  // const [extensionModalTab, setExtensionModalTab] = useState<"extension" | "bookmarklet">("extension")
  const [showExtGuide, setShowExtGuide] = useState(false)
  const [showConsentModal, setShowConsentModal] = useState(false)
  const [showMeasurementsModal, setShowMeasurementsModal] = useState(false)
  const [userHeightInput, setUserHeightInput] = useState("")
  const [userWidthInput, setUserWidthInput] = useState("")
  const userMeasurementsRef = useRef<{ heightCm: number; widthCm: number } | null>(null)
  const [poseGuide, setPoseGuide] = useState<PoseGuide | null>(null)
  const [walkStep, setWalkStep] = useState<number | null>(null)

  const GUEST_SCAN_LIMIT = 3
  const [guestScans, setGuestScans] = useState(0)
  const [showGuestLimitModal, setShowGuestLimitModal] = useState(false)

  const isGuest = sessionStatus !== "loading" && !session

  const homeRef = useRef<HTMLDivElement>(null)
  const featuresRef = useRef<HTMLDivElement>(null)
  const impactRef = useRef<HTMLDivElement>(null)
  const aboutRef = useRef<HTMLDivElement>(null)
  const landingScrollerRef = useRef<HTMLDivElement>(null)

  const captureFrame = useCallback(() => {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) return Promise.resolve<Blob | null>(null)

    const canvas = captureCanvasRef.current ?? document.createElement("canvas")
    captureCanvasRef.current = canvas

    const isLandscape = video.videoWidth > video.videoHeight
    let srcX = 0
    let srcW = video.videoWidth
    const srcH = video.videoHeight

    if (isLandscape) {
      const ratio = cropRatioRef.current
      if (ratio >= 0) {
        srcW = Math.min(video.videoWidth, Math.round(video.videoHeight * ratio))
        srcX = Math.round((video.videoWidth - srcW) / 2)
        cropOffsetRef.current = { srcX, srcY: 0 }
      } else {
        cropOffsetRef.current = null
      }
    } else {
      cropOffsetRef.current = null
    }

    const scale = Math.min(1, MAX_ANALYSIS_FRAME_SIZE / Math.max(srcW, srcH))
    canvas.width = Math.round(srcW * scale)
    canvas.height = Math.round(srcH * scale)

    const ctx = canvas.getContext("2d")
    if (!ctx) return Promise.resolve<Blob | null>(null)

    ctx.drawImage(video, srcX, 0, srcW, srcH, 0, 0, canvas.width, canvas.height)

    return new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.72)
    })
  }, [])

  const updateCropGuide = useCallback(() => {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCropGuide(null)
      return
    }
    const ratio = cropRatioRef.current
    if (video.videoWidth <= video.videoHeight || ratio < 0) {
      setCropGuide(null)
      return
    }
    const displayW = video.clientWidth || window.innerWidth
    const displayH = video.clientHeight || window.innerHeight
    const coverScale = Math.max(displayW / video.videoWidth, displayH / video.videoHeight)
    const renderedW = video.videoWidth * coverScale
    const offsetX = (displayW - renderedW) / 2
    const cropSrcW = Math.min(video.videoWidth, Math.round(video.videoHeight * ratio))
    const cropSrcX = (video.videoWidth - cropSrcW) / 2
    const cropScreenX = offsetX + cropSrcX * coverScale
    const cropScreenW = cropSrcW * coverScale
    setCropGuide({ left: `${cropScreenX}px`, width: `${cropScreenW}px` })
  }, [])

  const applyAnalysisResult = useCallback((result: AnalyzeResponse, boxes: Detection[]) => {
    currentDetections.current = boxes
    if (!boxes.length) renderBoxes.current = []
    if (!renderBoxes.current.length) renderBoxes.current = boxes
    analysisImageSize.current = result.image ?? null

    setDetections(boxes)
    setFitContext(result.fitContext)
    setAnalysisError("")
    setPoseGuide(result.poseGuide ?? null)

    if (result.score.overall <= 0) {
      if (scoringWindowRef.current) {
        scoringGraceRef.current += 1
        if (scoringGraceRef.current >= 4) {
          scoringWindowRef.current = null
          scoringGraceRef.current = 0
          setIsScoring(false)
          setScoringProgress(0)
        }
        // Within grace period: keep window alive, freeze progress, return early
        // so we don't overwrite the last good score display.
        setFitContext(result.fitContext)
        setAnalysisError("")
        return
      }
      scoringGraceRef.current = 0
      displayedScore.current = null
      setScore(result.score)
      // Keep the last recommendation visible for its full lock window so the
      // user has time to read it even if they briefly step out of frame.
      if (Date.now() >= recommendationLockedUntilRef.current) {
        setRecommendation("")
        setShowRecommendation(false)
      }
      return
    }

    scoringGraceRef.current = 0

    const now = Date.now()
    if (!scoringWindowRef.current) {
      scoringWindowRef.current = { startTime: now, scores: [], harmonyScores: [], compatibilityScores: [], verdicts: [] }
      setIsScoring(true)
      setScoringProgress(0)
    }

    const win = scoringWindowRef.current
    win.scores.push(result.score.overall)
    win.harmonyScores.push(result.score.colorHarmony)
    win.compatibilityScores.push(result.score.compatibility)
    win.verdicts.push(result.score.verdict)

    const elapsed = now - win.startTime
    setScoringProgress(Math.min(100, Math.round((elapsed / SCORING_WINDOW_MS) * 100)))

    if (elapsed >= SCORING_WINDOW_MS) {
      const avg = (arr: number[]) => Math.round(arr.reduce((a, b) => a + b, 0) / arr.length)
      const verdictCounts: Record<string, number> = {}
      win.verdicts.forEach((v: string) => { verdictCounts[v] = (verdictCounts[v] || 0) + 1 })
      const topVerdict = Object.entries(verdictCounts).sort((a, b) => b[1] - a[1])[0][0]

      const finalScore: OutfitScore = {
        overall: avg(win.scores),
        colorHarmony: avg(win.harmonyScores),
        compatibility: avg(win.compatibilityScores),
        verdict: topVerdict,
      }

      displayedScore.current = finalScore
      scoreOverallRef.current = finalScore.overall
      setScore(finalScore)
      setIsScoring(false)
      setScoringProgress(0)
      scoringWindowRef.current = null

      // Ask Gemini for a personalised recommendation; fall back to the static bank.
      // Lock the panel for 20 s so the user has time to read.
      ;(async () => {
        let rec: string | null = null
        try {
          const resp = await fetch(`${API_BASE}/api/recommend`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...finalScore,
              detections: boxes,
              weather: weatherRef.current,
              location: locationRef.current,
            }),
          })
          if (resp.ok) {
            const data = await resp.json()
            rec = data.recommendation ?? null
          }
        } catch {
          // network error -fall through to static bank
        }
        if (!rec) rec = selectRecommendation(finalScore, seenRecommendations.current)
        if (rec) {
          seenRecommendations.current.add(rec)
          setRecommendation(rec)
          setShowRecommendation(true)
          recommendationLockedUntilRef.current = Date.now() + 30_000
        }
      })()

      if (finalScore.overall !== lastSpokenScore.current) {
        lastSpokenScore.current = finalScore.overall
        window.speechSynthesis?.cancel()
        window.speechSynthesis?.speak(new SpeechSynthesisUtterance(`The outfit scores ${finalScore.overall} percent`))
      }
    }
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
      if (userMeasurementsRef.current) {
        formData.append("userHeightCm", String(userMeasurementsRef.current.heightCm))
        formData.append("userWidthCm",  String(userMeasurementsRef.current.widthCm))
      }

      const headers: HeadersInit = {}
      if (userIdRef.current) headers["x-user-id"] = userIdRef.current

      const response = await fetch(`${API_BASE}/api/analyze`, {
        method: "POST",
        headers,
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
      const boxes = result.personDetected ? normalizeDetections(result) : []

      const SHIRT_LABELS = new Set(["top", "torso", "left_shoulder", "right_shoulder", "left_arm", "right_arm", "left_forearm", "right_forearm"])
      const PANTS_LABELS = new Set(["bottom", "left_thigh", "right_thigh", "left_shin", "right_shin"])
      const hasShirt = boxes.some(b => SHIRT_LABELS.has(b.label))
      const hasPants = boxes.some(b => PANTS_LABELS.has(b.label))
      if (!hasShirt || !hasPants) {
        applyAnalysisResult(
          {
            ...result,
            score: { overall: 0, colorHarmony: 0, compatibility: 0, verdict: "Show top and bottom" },
            fitContext: hasShirt ? "Step back -need to see pants too" : "Position full outfit in frame",
          },
          boxes.filter(b => b.label === "person"),
        )
      } else {
        applyAnalysisResult(result, boxes)
      }
    } catch {
      scoringGraceRef.current += 1
      if (scoringGraceRef.current < 4) {
        setAnalysisError("Connection slow -retrying…")
      } else {
        currentDetections.current = []
        renderBoxes.current = []
        analysisImageSize.current = null
        displayedScore.current = null
        scoreOverallRef.current = 0
        scoringWindowRef.current = null
        scoringGraceRef.current = 0
        setIsScoring(false)
        setScoringProgress(0)
        window.speechSynthesis?.cancel()
        setDetections([])
        setScore({
          overall: 0,
          colorHarmony: 0,
          compatibility: 0,
          verdict: "Waiting for full outfit",
        })
        setShowRecommendation(false)
        setFitContext("Position full outfit in frame")
        setAnalysisError("Analyzer is warming up. Keep the full outfit in frame.")
      }
    } finally {
      window.clearTimeout(timeout)
      requestInFlight.current = false
      setIsAnalyzing(false)
    }
  }, [applyAnalysisResult, captureFrame])

  const drawDetections = useCallback(() => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas) return

    const ctx = canvas.getContext("2d")
    if (!ctx) return

    const displayWidth = video.clientWidth || window.innerWidth
    const displayHeight = video.clientHeight || window.innerHeight
    const fullVideoW = video.videoWidth || displayWidth
    const fullVideoH = video.videoHeight || displayHeight

    canvas.width = displayWidth
    canvas.height = displayHeight
    ctx.clearRect(0, 0, canvas.width, canvas.height)

    const targets = currentDetections.current
    if (!targets.length) return

    const coverScale = Math.max(displayWidth / fullVideoW, displayHeight / fullVideoH)
    const renderedWidth = fullVideoW * coverScale
    const renderedHeight = fullVideoH * coverScale
    const offsetX = (displayWidth - renderedWidth) / 2
    const offsetY = (displayHeight - renderedHeight) / 2

    const cropX = cropOffsetRef.current?.srcX ?? 0
    const cropY = cropOffsetRef.current?.srcY ?? 0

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
      const x = offsetX + (box.x + cropX) * coverScale
      const y = offsetY + (box.y + cropY) * coverScale
      const w = box.w * coverScale
      const h = box.h * coverScale

      ctx.strokeStyle = (box.label !== "person" && box.clothingColor) ? box.clothingColor : box.color
      ctx.lineWidth = 4
      ctx.strokeRect(x, y, w, h)

      const label =
        box.label === "person"
          ? `${scoreOverallRef.current > 0 ? "Scoring outfit" : "Person detected"} ${Math.round(box.confidence * 100)}%`
          : box.label

      const hasColorSwatch = !!box.clothingColor
      const swatchW = hasColorSwatch ? 18 : 0
      const bgW = Math.max(178, label.length * 8 + 24 + swatchW + (hasColorSwatch ? 8 : 0))
      const labelTop = Math.max(0, y - 32)

      ctx.fillStyle = "rgba(0, 0, 0, 0.76)"
      ctx.fillRect(x, labelTop, bgW, 32)

      if (hasColorSwatch) {
        const swatchSize = 14
        const swatchX = x + 10
        const swatchY = labelTop + (32 - swatchSize) / 2
        ctx.fillStyle = box.clothingColor!
        ctx.fillRect(swatchX, swatchY, swatchSize, swatchSize)
        ctx.strokeStyle = "rgba(255,255,255,0.45)"
        ctx.lineWidth = 1
        ctx.strokeRect(swatchX, swatchY, swatchSize, swatchSize)
      }

      ctx.fillStyle = "#e0f2fe"
      ctx.font = "600 14px Arial"
      ctx.fillText(label, x + 12 + swatchW, Math.max(20, y - 11))
    })

    renderBoxes.current = smoothBoxes
  }, [])

  useEffect(() => {
    const phone = isPhoneDevice()
    setIsPhone(phone)
    // On phone: use back camera (environment)
    // On desktop: use selfie camera (user)
    setCameraMode(phone ? "environment" : "user")
  }, [])

  useEffect(() => {
    window.addEventListener("resize", updateCropGuide)
    return () => window.removeEventListener("resize", updateCropGuide)
  }, [updateCropGuide])

  useEffect(() => {
    if (!entered) return
    let stream: MediaStream | undefined
    let cancelled = false

    setCameraFailed(false)
    currentDetections.current = []
    renderBoxes.current = []
    analysisImageSize.current = null
    displayedScore.current = null
    seenRecommendations.current = new Set()
    lastSpokenScore.current = 0
    scoreOverallRef.current = 0
    scoringWindowRef.current = null
    scoringGraceRef.current = 0
    setIsScoring(false)
    setScoringProgress(0)
    setDetections([])
    setScore({
      overall: 0,
      colorHarmony: 0,
      compatibility: 0,
      verdict: "Scanning",
    })
    setRecommendation("")
    setShowRecommendation(false)
    setFitContext("Starting camera")
    setAnalysisError("")
    setPoseGuide(null)

    if (!navigator.mediaDevices?.getUserMedia) {
      setFitContext("Camera permission needed")
      setAnalysisError("Open this page on localhost or HTTPS so the browser can use the camera.")
      return
    }

    const phone = isPhoneDevice()
    const preferredConstraints: MediaStreamConstraints = {
      video: {
        facingMode: { ideal: cameraMode },
        width:  { ideal: phone ? 720  : 1280 },
        height: { ideal: phone ? 1280 : 720  },
        aspectRatio: { ideal: phone ? 9 / 16 : 16 / 9 },
      },
      audio: false,
    }
    const fallbackConstraints: MediaStreamConstraints = {
      video: {
        width:  { ideal: phone ? 720  : 1280 },
        height: { ideal: phone ? 1280 : 720  },
      },
      audio: false,
    }

    navigator.mediaDevices
      .getUserMedia(preferredConstraints)
      .catch(() => navigator.mediaDevices.getUserMedia(fallbackConstraints))
      .then((cameraStream) => {
        if (cancelled) {
          cameraStream.getTracks().forEach((track) => track.stop())
          return
        }
        stream = cameraStream
        if (videoRef.current) {
          videoRef.current.srcObject = cameraStream
          videoRef.current.muted = true
          videoRef.current.playsInline = true
          void videoRef.current.play().catch(() => {
            setAnalysisError("Tap the video area if your browser paused the camera preview.")
          })
        }
        setFitContext("Position full outfit in frame")
      })
      .catch((error) => {
        let message = "Camera could not start on this device."
        let details = "Check browser camera permissions and try again."
        
        if (error instanceof DOMException) {
          if (error.name === "NotAllowedError") {
            message = "Camera permission was blocked or denied."
            details = "You need to allow camera access. Check your browser settings:\n• Chrome/Edge: Settings → Privacy → Site settings → Camera\n• Firefox: Settings → Privacy → Permissions → Camera\n• Safari: System Preferences → Security & Privacy → Camera"
          } else if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
            message = "No camera device found."
            details = "Make sure your device has a camera and it's not being used by another app."
          } else if (error.name === "NotReadableError") {
            message = "Camera is already in use."
            details = "Close other apps using the camera and try again."
          }
        }
        
        setCameraFailed(true)
        setFitContext("Camera permission needed")
        setAnalysisError(`${message}\n\n${details}`)
      })

    return () => {
      cancelled = true
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [entered, cameraMode, cameraKey])

  useEffect(() => {
    if (!entered) return

    setApiStatus("connecting")
    setAnalysisError("")

    let cancelled = false
    let backendReachable = false
    const POLL_MS = 2500
    const deadline = Date.now() + 90_000

    const poll = async () => {
      while (!cancelled && Date.now() < deadline) {
        try {
          const ctrl = new AbortController()
          const t = window.setTimeout(() => ctrl.abort(), 5000)
          const res = await fetch(`${API_BASE}/api/health`, {
            cache: "no-store",
            signal: ctrl.signal,
          })
          window.clearTimeout(t)
          if (cancelled) return

          backendReachable = true
          if (res.ok) {
            setApiStatus("ready")
            setAnalysisError("")
            return
          }
          // 503 = backend running but Flask still loading -keep polling
        } catch {
          // ECONNREFUSED or AbortError -backend not yet reachable, keep trying
          if (cancelled) return
        }
        await new Promise<void>((r) => window.setTimeout(r, POLL_MS))
      }
      if (!cancelled) {
        setApiStatus("error")
        setAnalysisError(
          backendReachable
            ? "ML model is still loading -this can take a few minutes on first run. Reload when ready."
            : "Could not reach Fitza AI. Make sure the backend is running on port 3001."
        )
      }
    }

    poll()
    return () => { cancelled = true }
  }, [entered])

  useEffect(() => {
    if (!entered || apiStatus !== "ready") return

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
  }, [entered, apiStatus, analyzeFrame])

  useEffect(() => {
    let id: number

    const loop = () => {
      drawDetections()
      id = requestAnimationFrame(loop)
    }

    loop()
    return () => cancelAnimationFrame(id)
  }, [drawDetections])

  // Fetch geolocation then weather once when the user enters the camera view.
  // Falls back to server-side IP geolocation when the browser blocks it (HTTP / permission denied).
  useEffect(() => {
    if (!entered) return

    const fetchWeatherAndLocation = (lat: number, lon: number) => {
      fetch(`${API_BASE}/api/weather?lat=${lat}&lon=${lon}`, { cache: "no-store" })
        .then((r) => { if (!r.ok) throw new Error(); return r.json() })
        .then((data: WeatherData) => { weatherRef.current = data; setWeather(data) })
        .catch(() => {})

      fetch(`${API_BASE}/api/location?lat=${lat}&lon=${lon}`, { cache: "no-store" })
        .then((r) => { if (!r.ok) throw new Error(); return r.json() })
        .then((data: LocationData) => { locationRef.current = data; setLocation(data) })
        .catch(() => {})
    }

    const tryGeoip = () => {
      fetch(`${API_BASE}/api/geoip`, { cache: "no-store" })
        .then((r) => r.ok ? r.json() : null)
        .then((data) => { if (data?.lat && data?.lon) fetchWeatherAndLocation(data.lat, data.lon) })
        .catch(() => {})
    }

    if (!navigator.geolocation) { tryGeoip(); return }

    navigator.geolocation.getCurrentPosition(
      (pos) => fetchWeatherAndLocation(pos.coords.latitude, pos.coords.longitude),
      () => tryGeoip(),
      { timeout: 8000, enableHighAccuracy: false, maximumAge: 300000 },
    )
  }, [entered])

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
    const closest = sections.reduce<{ id: (typeof tabs)[number]; distance: number } | null>((best, section) => {
      const element = section.ref.current
      if (!element) return best
      const rect = element.getBoundingClientRect()
      const sectionCenter = rect.top + rect.height / 2
      const distance = Math.abs(sectionCenter - scrollerCenter)
      return !best || distance < best.distance ? { id: section.id as (typeof tabs)[number], distance } : best
    }, null)

    if (closest) setActiveTab(closest.id)
  }, [])

  useEffect(() => {
    syncActiveTab()
  }, [syncActiveTab])

  useEffect(() => {
    const stored = parseInt(localStorage.getItem("fitza-guest-scans") || "0", 10)
    setGuestScans(stored)
  }, [])

  const walkthroughOverlay = walkStep !== null ? (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 px-4 pb-8 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#0a0a0a] p-6 shadow-2xl">
        {/* Progress dots */}
        <div className="mb-6 flex justify-center gap-1.5">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                i === walkStep
                  ? "w-5 bg-sky-400"
                  : i < walkStep
                    ? "w-1.5 bg-sky-400/40"
                    : "w-1.5 bg-white/20"
              }`}
            />
          ))}
        </div>

        {/* Illustration */}
        <div className="mb-5 flex h-24 items-center justify-center">
          {walkStep === 0 && <Camera size={60} className="text-sky-300" />}
          {walkStep === 1 && (
            <svg viewBox="0 0 80 192" fill="none" xmlns="http://www.w3.org/2000/svg"
                 className="h-20 w-auto text-sky-300" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="40" cy="14" r="11" stroke="currentColor" strokeWidth="3"/>
              <line x1="40" y1="25" x2="40" y2="93" stroke="currentColor" strokeWidth="3.5"/>
              <line x1="40" y1="38" x2="14" y2="46" stroke="currentColor" strokeWidth="3"/>
              <line x1="14" y1="46" x2="6"  y2="84" stroke="currentColor" strokeWidth="2.5"/>
              <line x1="40" y1="38" x2="66" y2="46" stroke="currentColor" strokeWidth="3"/>
              <line x1="66" y1="46" x2="74" y2="84" stroke="currentColor" strokeWidth="2.5"/>
              <line x1="26" y1="93" x2="54" y2="93" stroke="currentColor" strokeWidth="3"/>
              <line x1="31" y1="93"  x2="26" y2="142" stroke="currentColor" strokeWidth="2.5"/>
              <line x1="26" y1="142" x2="19" y2="187" stroke="currentColor" strokeWidth="2.5"/>
              <line x1="49" y1="93"  x2="54" y2="142" stroke="currentColor" strokeWidth="2.5"/>
              <line x1="54" y1="142" x2="61" y2="187" stroke="currentColor" strokeWidth="2.5"/>
            </svg>
          )}
          {walkStep === 2 && (
            <div className="text-center">
              <span className="text-6xl font-bold text-white leading-none">76</span>
              <span className="text-2xl text-white/35"> / 100</span>
              <p className="mt-2 text-xs text-sky-300 uppercase tracking-wide">Strong match</p>
            </div>
          )}
          {walkStep === 3 && <HelpCircle size={60} className="text-sky-300" />}
        </div>

        {/* Text */}
        <h3 className="mb-2 text-lg font-bold text-white">
          {[
            "Point your camera at your outfit",
            "Match the pose guide",
            "Watch your outfit score",
            "Get a personalized styling tip",
          ][walkStep]}
        </h3>
        <p className="mb-6 text-sm leading-6 text-white/60">
          {[
            "Stand in good lighting with your full outfit visible — top and bottom both in frame. Fitza reads your look in real time, no uploads needed.",
            "A silhouette appears when you step into frame. Stand straight, face forward, and let your arms hang naturally. It turns green when your pose is ready for scanning.",
            "Fitza scans for about 20 seconds, then locks in a score out of 100 — breaking down color harmony and how well your pieces actually go together.",
            "After scoring, tap the glowing help button in the score panel. You'll get an AI recommendation tailored to exactly what Fitza sees you wearing right now.",
          ][walkStep]}
        </p>

        {/* Navigation */}
        <div className="flex gap-3">
          <button
            onClick={() => {
              localStorage.setItem("fitza-walk-done", "1")
              setWalkStep(null)
              if (!entered) setShowMeasurementsModal(true)
            }}
            className="flex-1 cursor-pointer rounded-full border border-white/20 py-2.5 text-sm font-semibold text-white/45 transition hover:border-white/40 hover:text-white"
          >
            Skip
          </button>
          <button
            onClick={() => {
              if (walkStep < 3) {
                setWalkStep(walkStep + 1)
              } else {
                localStorage.setItem("fitza-walk-done", "1")
                setWalkStep(null)
                if (!entered) setShowMeasurementsModal(true)
              }
            }}
            className="flex-[2] cursor-pointer rounded-full bg-sky-400 py-2.5 text-sm font-semibold text-black transition hover:bg-sky-300"
          >
            {walkStep < 3 ? "Next →" : "Let's go!"}
          </button>
        </div>
      </div>
    </div>
  ) : null

  if (!entered) {
    return (
      <div className="relative h-screen w-screen overflow-hidden text-white">
        {/* Extension modal -Coming Soon
        {showExtensionModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
            onClick={() => setShowExtensionModal(false)}
          >
            <div
              className="relative flex max-h-[90vh] w-full max-w-md flex-col rounded-2xl border border-white/15 bg-[#0a0a0a] text-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 px-8 pb-0 pt-8">
                <button
                  onClick={() => setShowExtensionModal(false)}
                  className="absolute right-4 top-4 text-white/40 transition hover:text-white"
                >
                  ✕
                </button>
                <h2 className="mb-5 text-2xl font-bold">Shopping with Fitza</h2>
                <div className="grid grid-cols-2 gap-1 rounded-full bg-white/10 p-1">
                  {(["extension", "bookmarklet"] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => setExtensionModalTab(t)}
                      className={`rounded-full py-2 text-sm font-semibold capitalize transition ${
                        extensionModalTab === t ? "bg-sky-400 text-black" : "text-white/60 hover:text-white"
                      }`}
                    >
                      {t === "extension" ? "Chrome Extension" : "Bookmarklet"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="overflow-y-auto px-8 pb-8 pt-6">
                {extensionModalTab === "extension" ? (
                  <>
                    <p className="mb-6 text-sm leading-6 text-white/60">
                      One click to install. Browse Amazon and Fitza automatically suggests colour-matched pieces for any clothing product you view.
                    </p>
                    <ol className="mb-6 space-y-4">
                      {[
                        ["Open the Chrome Web Store", "Click the button below to go straight to the Fitza listing."],
                        ["Click \"Add to Chrome\"", "Confirm the permissions prompt -the extension only reads Amazon product pages."],
                        ["Shop on Amazon", "Visit any clothing product and Fitza appears automatically near the cart."],
                      ].map(([step, desc], i) => (
                        <li key={step} className="flex gap-3">
                          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-sky-400/20 text-xs font-bold text-sky-300">
                            {i + 1}
                          </span>
                          <span className="text-sm leading-6 text-white/80">
                            <strong className="text-white">{step}</strong> -{desc}
                          </span>
                        </li>
                      ))}
                    </ol>
                    <a
                      href="https://chromewebstore.google.com/search/Fitza%20Outfit%20Match"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block rounded-full bg-sky-400 px-6 py-3 text-center font-semibold text-black transition hover:bg-sky-300"
                    >
                      Add to Chrome →
                    </a>
                    <p className="mt-4 text-center text-xs text-white/30">
                      Prefer to load it manually?{" "}
                      <a href="https://github.com/teambuilder808-web/fitza-ai" target="_blank" rel="noopener noreferrer" className="underline hover:text-white/60">
                        GitHub instructions
                      </a>
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mb-6 text-sm leading-6 text-white/60">
                      No install required. Drag one button to your browser bar -then click it on any Amazon product page for instant outfit suggestions.
                    </p>
                    <ol className="mb-6 space-y-4">
                      {[
                        ["Show your bookmarks bar", "Chrome / Edge: Ctrl+Shift+B  ·  Mac: ⌘+Shift+B"],
                        ["Open the install page", "Click the button below to open the Fitza bookmarklet page."],
                        ["Drag to your bar", "Drag the blue \"Fitza Outfit Match\" button onto your bookmarks bar."],
                        ["Use it on Amazon", "Open any clothing product page and click the bookmark -done."],
                      ].map(([step, desc], i) => (
                        <li key={step} className="flex gap-3">
                          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-sky-400/20 text-xs font-bold text-sky-300">
                            {i + 1}
                          </span>
                          <span className="text-sm leading-6 text-white/80">
                            <strong className="text-white">{step}</strong> -{desc}
                          </span>
                        </li>
                      ))}
                    </ol>
                    <a
                      href="/bookmarklet.html"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block rounded-full bg-sky-400 px-6 py-3 text-center font-semibold text-black transition hover:bg-sky-300"
                    >
                      Open Install Page →
                    </a>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
        */}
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
              <span className="text-xs text-sky-300/70 font-medium">Signed in</span>
            ) : null}
          </div>
        </div>

        <div ref={landingScrollerRef} onScroll={syncActiveTab} className="relative z-10 h-full snap-y snap-mandatory overflow-y-scroll">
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
                Fitza scores your outfit in real-time, breaks down what works and what doesn&apos;t, and tells you exactly how to fix it. No stylist. No second-guessing.
              </p>

              <div className="flex flex-col items-start gap-6">
                {/* Primary CTA */}
                <div className="flex flex-col gap-1.5">
                  <button
                    onClick={() => {
                      if (isGuest && guestScans >= GUEST_SCAN_LIMIT) {
                        setShowGuestLimitModal(true)
                        return
                      }
                      setWalkStep(0)
                    }}
                    className="group inline-flex cursor-pointer items-center gap-2.5 rounded-full bg-white px-7 py-3.5 text-base font-semibold text-black transition hover:bg-sky-100 active:scale-95"
                  >
                    Try Fitza Free
                    <ArrowRight size={16} className="transition group-hover:translate-x-0.5" />
                  </button>
                  {isGuest && (
                    <p className="text-xs text-white/35 pl-1">
                      {Math.max(0, GUEST_SCAN_LIMIT - guestScans)} free scan{Math.max(0, GUEST_SCAN_LIMIT - guestScans) !== 1 ? "s" : ""} remaining ·{" "}
                      <Link href="/login" className="underline hover:text-white/60">Log in for unlimited</Link>
                    </p>
                  )}
                </div>

                {/* Feature cards */}
                <div className="flex flex-col gap-3 sm:flex-row">
                  <Link
                    href="/generate"
                    className="group flex items-center gap-3.5 rounded-2xl border border-white/10 bg-white/5 px-5 py-3.5 backdrop-blur-sm transition hover:border-sky-400/40 hover:bg-sky-400/5"
                  >
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sky-400/15 text-sky-300">
                      <Sparkles size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white">Generate an Outfit</p>
                      <p className="text-xs text-white/40">Describe it, Fitza renders it</p>
                    </div>
                    <ArrowRight size={14} className="ml-1 shrink-0 text-white/20 transition group-hover:translate-x-0.5 group-hover:text-sky-300" />
                  </Link>

                  <Link
                    href="/wardrobe"
                    className="group flex items-center gap-3.5 rounded-2xl border border-white/10 bg-white/5 px-5 py-3.5 backdrop-blur-sm transition hover:border-violet-400/40 hover:bg-violet-400/5"
                  >
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-400/15 text-violet-300">
                      <Upload size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white">Visualize My Wardrobe</p>
                      <p className="text-xs text-white/40">Upload clothes, get AI looks</p>
                    </div>
                    <ArrowRight size={14} className="ml-1 shrink-0 text-white/20 transition group-hover:translate-x-0.5 group-hover:text-violet-300" />
                  </Link>
                </div>

                <button
                  onClick={() => setShowExtGuide(true)}
                  className="cursor-pointer text-sm text-white/45 transition hover:text-white/80"
                >
                  🛍 Shop smarter with Fitza →
                </button>
              </div>

              {showExtGuide && (
                <div
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
                  onClick={() => setShowExtGuide(false)}
                >
                  <div
                    className="relative w-full max-w-md rounded-3xl border border-white/15 bg-[#0d0d0d] p-8 shadow-2xl"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      onClick={() => setShowExtGuide(false)}
                      className="absolute right-4 top-4 text-white/30 hover:text-white/70 transition text-xl leading-none"
                    >
                      ✕
                    </button>

                    <div className="mb-5 flex items-center gap-3">
                      <span className="text-3xl">🛍</span>
                      <div>
                        <p className="font-bold text-white text-lg">Shopping with Fitza</p>
                        <p className="text-xs text-white/40">Chrome Extension</p>
                      </div>
                    </div>

                    <p className="mb-6 text-sm text-white/60 leading-relaxed">
                      Fitza overlays colour-match suggestions directly on product pages so you can build a complete outfit while you shop.
                    </p>

                    <div className="mb-6 flex gap-2 flex-wrap">
                      {["Amazon", "SHEIN", "Temu", "Walmart"].map((site) => (
                        <span key={site} className="rounded-full border border-white/15 px-3 py-1 text-xs text-white/50">
                          {site}
                        </span>
                      ))}
                    </div>

                    <ol className="mb-7 space-y-3">
                      {[
                        "Install the extension from the Chrome Web Store.",
                        "Go to any product page on a supported shopping site.",
                        'Click the "Fitza: Build Your Formal Look" button near Add to Cart.',
                        "Choose your style and let Fitza suggest colour-matched pieces.",
                      ].map((step, i) => (
                        <li key={i} className="flex gap-3 text-sm text-white/70">
                          <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-sky-400/20 text-xs font-bold text-sky-400">
                            {i + 1}
                          </span>
                          {step}
                        </li>
                      ))}
                    </ol>

                    <a
                      href="https://chromewebstore.google.com/detail/fitza-outfit-match/dkdkfhgdkgkcfhapbfonfleliapleboc"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-center gap-2 rounded-full bg-sky-400 px-5 py-3 text-sm font-semibold text-black transition hover:bg-sky-300"
                    >
                      Add to Chrome, It&rsquo;s Free
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>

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

          <div ref={impactRef} data-section="impact" className="flex min-h-screen snap-start items-center px-6 md:px-16">
            <div className="w-full max-w-6xl">
              <h1 className="mb-6 text-4xl font-bold md:text-6xl">You&apos;ll Actually Dress Better</h1>

              <p className="mb-14 max-w-2xl text-white/70">
                Whether it&apos;s a first date, a job interview, or just Tuesday, looking put-together shouldn&apos;t require a fashion degree.
              </p>

              <div className="grid gap-6 md:grid-cols-3">
                {[
                  ["No More 'Does This Look Okay?'", "Get an honest answer in seconds, not a polite lie from someone who doesn't want the conversation."],
                  ["Stop Wasting Time Getting Dressed", "Know what works before you're already running late. Find the winner faster, every time."],
                  ["Build a Wardrobe That Makes Sense", "Generate outfit ideas, see what goes together, and stop buying things that don't match anything."],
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
                <h1 className="mb-6 text-4xl font-bold md:text-6xl">Built by Students Who Got Tired of Guessing</h1>
                <p className="max-w-xl text-base leading-7 text-white/75 md:text-lg">
                  We stood in front of mirrors every morning asking the same question. Eventually, we just built something that answers it.
                </p>
              </div>

              <div className="relative pl-10">
                <div className="absolute bottom-2 left-3 top-2 w-px bg-white/20" />

                {[
                  ["It started in class", "A prototype. A camera. A wild idea that an AI could score an outfit better than asking your roommate."],
                  ["Turns out everyone has this problem", "We shared it, and people got it immediately. Nobody wants to leave the house unsure. So we kept building."],
                  ["Now it's your personal stylist", "Real-time scoring, AI outfit generation, and smart shopping suggestions. All in one place, all free to try."],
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

        {walkthroughOverlay}

        {showGuestLimitModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm">
            <div className="relative w-full max-w-md rounded-2xl border border-white/15 bg-[#0a0a0a] p-8 text-white shadow-2xl">
              <button
                onClick={() => setShowGuestLimitModal(false)}
                className="absolute right-4 top-4 text-white/30 hover:text-white/70 transition text-xl leading-none"
              >
                ✕
              </button>
              <div className="mb-6 text-center">
                <p className="text-5xl mb-4">🔒</p>
                <h2 className="text-xl font-bold">You&apos;ve used your {GUEST_SCAN_LIMIT} free scans</h2>
                <p className="mt-2 text-sm leading-6 text-white/60">
                  Log in to unlock unlimited outfit scanning, outfit generation, and wardrobe visualisation — all free.
                </p>
              </div>
              <div className="flex flex-col gap-3">
                <Link
                  href="/login"
                  className="block text-center w-full rounded-full bg-sky-400 py-3 font-semibold text-black transition hover:bg-sky-300"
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

        {showMeasurementsModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm">
            <div className="relative w-full max-w-md rounded-2xl border border-white/15 bg-[#0a0a0a] p-8 text-white shadow-2xl">
              <div className="mb-2 flex items-center gap-3">
                <span className="text-2xl">📏</span>
                <h2 className="text-xl font-bold">Quick body measurements</h2>
              </div>
              <p className="mb-6 text-sm leading-6 text-white/60">
                Your height and shoulder width help Fitza size the bounding boxes accurately for your body.
              </p>

              <div className="mb-4 flex flex-col gap-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-white/50">
                    Height (cm)
                  </label>
                  <input
                    type="number"
                    min={100}
                    max={250}
                    placeholder="e.g. 175"
                    value={userHeightInput}
                    onChange={(e) => setUserHeightInput(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-sm text-white placeholder:text-white/25 focus:border-sky-400/50 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-white/50">
                    Shoulder width (cm)
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={70}
                    placeholder="e.g. 42  (measure across shoulders)"
                    value={userWidthInput}
                    onChange={(e) => setUserWidthInput(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-sm text-white placeholder:text-white/25 focus:border-sky-400/50 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => {
                    setShowMeasurementsModal(false)
                    setShowConsentModal(true)
                  }}
                  className="flex-1 cursor-pointer rounded-full border border-white/20 py-3 text-sm font-semibold text-white/45 transition hover:border-white/40 hover:text-white"
                >
                  Skip
                </button>
                <button
                  onClick={() => {
                    const h = parseFloat(userHeightInput)
                    const w = parseFloat(userWidthInput)
                    if (h > 0 && w > 0) {
                      userMeasurementsRef.current = { heightCm: h, widthCm: w }
                    }
                    setShowMeasurementsModal(false)
                    setShowConsentModal(true)
                  }}
                  className="flex-[2] cursor-pointer rounded-full bg-sky-400 py-3 text-sm font-semibold text-black transition hover:bg-sky-300"
                >
                  Continue →
                </button>
              </div>
            </div>
          </div>
        )}

        {showConsentModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm">
            <div className="relative flex w-full max-w-md flex-col rounded-2xl border border-white/15 bg-[#0a0a0a] p-8 text-white shadow-2xl">
              <div className="mb-2 flex items-center gap-3">
                <Camera className="shrink-0 text-sky-300" size={24} />
                <h2 className="text-xl font-bold">We need your camera</h2>
              </div>

              <p className="mb-4 text-sm leading-6 text-white/70">
                Fitza reads your outfit live through your camera. That&apos;s how it scores in real-time. Your frames are sent to our server for analysis and deleted immediately after.
              </p>

              <p className="mb-6 rounded-lg border border-sky-400/20 bg-sky-400/10 px-4 py-3 text-sm leading-6 text-sky-200">
                <span className="font-semibold">We don&apos;t save your images.</span> Every frame is deleted the moment scoring is done. We don&apos;t store it, sell it, or look at it.
              </p>

              <div className="flex gap-3">
                <button
                  onClick={() => {
                    const stored = parseInt(localStorage.getItem("fitza-guest-scans") || "0", 10)
                    if (isGuest && stored >= GUEST_SCAN_LIMIT) {
                      setShowConsentModal(false)
                      setShowGuestLimitModal(true)
                      return
                    }
                    if (isGuest) {
                      const newCount = stored + 1
                      localStorage.setItem("fitza-guest-scans", String(newCount))
                      setGuestScans(newCount)
                    }
                    setShowConsentModal(false)
                    setEntered(true)
                  }}
                  className="flex-1 cursor-pointer rounded-full bg-white py-3 font-semibold text-black transition hover:bg-sky-100"
                >
                  Let&apos;s Go
                </button>
                <button
                  onClick={() => setShowConsentModal(false)}
                  className="flex-1 cursor-pointer rounded-full border border-white/25 py-3 font-semibold text-white transition hover:bg-white/10"
                >
                  Not Now
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-black text-white">
      <video ref={videoRef} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" onLoadedMetadata={updateCropGuide} />
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-black/35" />

      {cropGuide && (
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute inset-y-0 left-0 bg-black/55" style={{ width: cropGuide.left }} />
          <div className="absolute inset-y-0 right-0 bg-black/55" style={{ left: `calc(${cropGuide.left} + ${cropGuide.width})` }} />
          <div
            className="absolute inset-y-0 flex flex-col items-center justify-end pb-24"
            style={{ left: cropGuide.left, width: cropGuide.width }}
          >
            <div className="absolute inset-0 rounded-sm border border-dashed border-white/40" />
            <div className="absolute left-0 top-0 h-6 w-6 border-l-2 border-t-2 border-white/80" />
            <div className="absolute right-0 top-0 h-6 w-6 border-r-2 border-t-2 border-white/80" />
            <div className="absolute bottom-0 left-0 h-6 w-6 border-b-2 border-l-2 border-white/80" />
            <div className="absolute bottom-0 right-0 h-6 w-6 border-b-2 border-r-2 border-white/80" />
            <p className="relative rounded bg-black/60 px-3 py-1 text-xs font-medium text-white/80 backdrop-blur-sm">
              Stand within this zone
            </p>
          </div>
        </div>
      )}

      {/* Huawei-style Pose Guide overlay — visible while person is in frame but scoring hasn't started */}
      {poseGuide && detections.some((d) => d.label === "person") && score.overall === 0 && !isScoring && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2">
          <p className="text-[10px] font-medium uppercase tracking-widest text-white/35">Pose Guide</p>

          {/* Silhouette — color reflects pose quality */}
          <div
            className="transition-colors duration-500"
            style={{
              color: poseGuide.ready ? "#4ade80" : poseGuide.quality >= 50 ? "#facc15" : "#f87171",
              opacity: 0.38,
            }}
          >
            <svg
              viewBox="0 0 80 192"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="h-56 w-auto"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {/* Head */}
              <circle cx="40" cy="14" r="11" stroke="currentColor" strokeWidth="3" />
              {/* Neck + spine */}
              <line x1="40" y1="25" x2="40" y2="93" stroke="currentColor" strokeWidth="3.5" />
              {/* Left shoulder → arm (slightly away) */}
              <line x1="40" y1="38" x2="14" y2="46" stroke="currentColor" strokeWidth="3" />
              <line x1="14" y1="46" x2="6"  y2="84" stroke="currentColor" strokeWidth="2.5" />
              {/* Right shoulder → arm (slightly away) */}
              <line x1="40" y1="38" x2="66" y2="46" stroke="currentColor" strokeWidth="3" />
              <line x1="66" y1="46" x2="74" y2="84" stroke="currentColor" strokeWidth="2.5" />
              {/* Hip bar */}
              <line x1="26" y1="93" x2="54" y2="93" stroke="currentColor" strokeWidth="3" />
              {/* Left leg */}
              <line x1="31" y1="93"  x2="26" y2="142" stroke="currentColor" strokeWidth="2.5" />
              <line x1="26" y1="142" x2="19" y2="187" stroke="currentColor" strokeWidth="2.5" />
              {/* Right leg */}
              <line x1="49" y1="93"  x2="54" y2="142" stroke="currentColor" strokeWidth="2.5" />
              <line x1="54" y1="142" x2="61" y2="187" stroke="currentColor" strokeWidth="2.5" />
            </svg>
          </div>

          {/* Suggestion pills */}
          <div className="flex flex-col items-center gap-1.5">
            {poseGuide.suggestions.map((s, i) => (
              <div key={i} className="rounded-full bg-black/72 px-4 py-1.5 backdrop-blur-sm">
                <p
                  className={`text-sm font-medium ${
                    poseGuide.quality >= 75
                      ? "text-green-300"
                      : poseGuide.quality >= 50
                        ? "text-yellow-300"
                        : "text-red-300"
                  }`}
                >
                  {s}
                </p>
              </div>
            ))}
            {poseGuide.ready && (
              <div className="rounded-full border border-green-400/40 bg-green-500/20 px-4 py-1.5">
                <p className="text-sm font-semibold text-green-300">Hold still — scanning outfit</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Step-by-step walkthrough guide ──────────────────────────── */}
      {walkthroughOverlay}

      <section className="absolute left-4 top-4 w-[calc(100%-2rem)] rounded-lg border border-white/15 bg-black/55 p-4 backdrop-blur md:left-6 md:top-6 md:w-80">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <p className="text-xs uppercase text-sky-300">Live styling</p>
            <h2 className="text-lg font-semibold">Live Outfit Check</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setWalkStep(0)}
              title="Show guide"
              className="grid h-7 w-7 cursor-pointer place-items-center rounded-full border border-white/20 text-xs font-bold text-white/45 transition hover:border-white/40 hover:text-white"
            >
              ?
            </button>
            <button
              type="button"
              onClick={() => setEntered(false)}
              className="rounded-full border border-white/20 px-3 py-1 text-xs font-semibold text-white/55 transition hover:border-white/40 hover:text-white"
            >
              ← Back
            </button>
            <Sparkles className="text-sky-300" size={24} />
          </div>
        </div>

        <div className="mb-3 grid grid-cols-2 gap-2 rounded-full bg-white/10 p-1">
          {cameraModes.map((mode) => (
            <button
              key={mode.value}
              type="button"
              disabled={isCameraModeDisabled(mode.value, isPhone)}
              title={isCameraModeDisabled(mode.value, isPhone) ? (isPhone ? "Selfie camera is blocked on phone devices" : "Back camera is blocked on computer devices") : mode.label}
              onClick={() => {
                if (!isCameraModeDisabled(mode.value, isPhone)) setCameraMode(mode.value)
              }}
              className={`flex items-center justify-center gap-2 rounded-full px-3 py-2 text-sm font-semibold transition ${
                cameraMode === mode.value
                  ? "cursor-pointer bg-sky-400 text-black"
                  : isCameraModeDisabled(mode.value, isPhone)
                    ? "cursor-not-allowed text-white/35"
                    : "cursor-pointer text-white/75 hover:bg-white/10 hover:text-white"
              }`}
            >
              <Camera size={15} />
              {mode.label}
            </button>
          ))}
        </div>

        <div className="mt-2">
          <p className="mb-1 text-[10px] uppercase tracking-wide text-white/45">Crop zone</p>
          <div className="grid grid-cols-3 gap-1 rounded-full bg-white/10 p-1">
            {([
              { label: "9∶16", ratio: 0.5625 },
              { label: "3∶4",  ratio: 0.75   },
              { label: "Full", ratio: -1      },
            ] as const).map(({ label, ratio }) => (
              <button
                key={label}
                type="button"
                onClick={() => { cropRatioRef.current = ratio; setCropRatio(ratio); updateCropGuide() }}
                className={`rounded-full px-2 py-1.5 text-xs font-semibold transition ${
                  cropRatio === ratio
                    ? "bg-sky-400 text-black"
                    : "cursor-pointer text-white/70 hover:bg-white/10 hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <span className="rounded-full bg-white/12 px-3 py-1 text-sm">
            {apiStatus === "connecting"
              ? "Connecting to AI..."
              : score.overall > 0
                ? "Full outfit detected"
                : score.verdict === "Top only visible"
                  ? "Top only -step back"
                  : detections.length
                    ? "Person detected"
                    : score.verdict === "One person at a time"
                      ? "One person at a time"
                      : score.verdict === "Show top and bottom"
                        ? "Show top and bottom"
                        : "Waiting for full outfit"}
          </span>
        </div>
        <p className="mt-3 text-xs text-white/60">
          {isAnalyzing
            ? "Analyzing live frame..."
            : apiStatus === "connecting"
              ? "Connecting to Fitza AI analyzer..."
              : analysisError || "Live analysis refreshes every few seconds."}
        </p>
        {cameraFailed && (
          <div className="mt-3 flex gap-2">
            <button
              onClick={() => { setEntered(false); setCameraFailed(false) }}
              className="rounded-full border border-white/25 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/10"
            >
              Go Back
            </button>
            <button
              onClick={() => { setCameraFailed(false); setCameraKey((k) => k + 1) }}
              className="rounded-full bg-sky-400 px-3 py-1.5 text-xs font-semibold text-black transition hover:bg-sky-300"
            >
              Try Again
            </button>
          </div>
        )}
      </section>

      <section className="absolute bottom-5 left-4 right-4 rounded-lg border border-white/15 bg-black/65 p-4 backdrop-blur md:bottom-8 md:left-auto md:right-8 md:w-96">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase text-sky-300">{fitContext}</p>
            {isScoring ? (
              <div className="mt-2">
                <p className="text-sm font-semibold text-white">Reading your outfit…</p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full rounded-full bg-sky-400 transition-all duration-700"
                    style={{ width: `${scoringProgress}%` }}
                  />
                </div>
                <p className="mt-1 text-xs text-white/40">{scoringProgress}% analyzed</p>
              </div>
            ) : score.overall === 0 && apiStatus === "ready" ? (
              <div className="mt-2 flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-sky-400" />
                </span>
                <p className="text-sm text-white/60">
                  {analysisError ? analysisError : "Scanning for outfit…"}
                </p>
              </div>
            ) : (
              <>
                <div className="mt-1 flex items-end gap-3">
                  <h2 className="text-5xl font-bold leading-none">{score.overall || "--"}</h2>
                  <span className="pb-1 text-sm text-white/65">/ 100</span>
                </div>
                <p className="mt-1 text-sm text-white/75">{score.verdict}</p>
              </>
            )}
          </div>

          <button
            type="button"
            aria-label="Show outfit recommendation"
            title="Show outfit recommendation"
            disabled={!recommendation}
            onClick={() => {
              setShowRecommendation((current: boolean) => {
                if (!current && recommendation) {
                  window.speechSynthesis?.cancel()
                  window.speechSynthesis?.speak(new SpeechSynthesisUtterance(recommendation))
                } else {
                  window.speechSynthesis?.cancel()
                }
                return !current
              })
            }}
            className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full bg-sky-400 text-black transition hover:bg-sky-300 disabled:cursor-not-allowed disabled:bg-white/20 disabled:text-white/40"
          >
            <HelpCircle size={22} />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <ScoreMeter label="Color harmony" value={score.colorHarmony} />
          <ScoreMeter label="Item compatibility" value={score.compatibility} />
        </div>

        {showRecommendation && recommendation && (
          <div className="mt-4 rounded-lg bg-white/10 p-4">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-sky-200">
              <Sparkles size={16} />
              Recommendation
            </div>
            <p className="text-sm leading-6 text-white/80">{recommendation}</p>
          </div>
        )}
      </section>

      {/* ── Corner widgets (desktop only) ─────────────────────────────── */}
      <div className="absolute right-4 top-4 hidden flex-col gap-2 md:flex md:right-6 md:top-6">
        <LocationBox location={location} />
        <WeatherBox weather={weather} />
      </div>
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

function WeatherBox({ weather }: { weather: WeatherData | null }) {
  return (
    <div className="w-36 rounded-lg border border-white/15 bg-black/60 px-3 py-2 backdrop-blur">
      <p className="mb-1 text-[10px] uppercase tracking-wide text-sky-300">Weather</p>
      {!weather ? (
        <p className="text-xs text-white/40">Locating…</p>
      ) : weather.configured === false ? (
        <p className="text-[10px] leading-5 text-white/40">
          Add <span className="font-mono text-white/60">OPENWEATHER_API_KEY</span> to backend .env
        </p>
      ) : (
        <>
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`https://openweathermap.org/img/wn/${weather.icon}.png`}
              alt={weather.description}
              width={28}
              height={28}
              className="shrink-0"
            />
            <span className="text-lg font-bold leading-none">
              {weather.temp !== null ? `${weather.temp}°` : "--"}
            </span>
          </div>
          <p className="mt-1 truncate text-[11px] capitalize text-white/65">{weather.description || "--"}</p>
          <p className="mt-0.5 text-[11px] text-sky-200">
            🌧 {weather.rainPercent !== null ? `${weather.rainPercent}% rain` : "--"}
          </p>
        </>
      )}
    </div>
  )
}

function LocationBox({ location }: { location: LocationData | null }) {
  return (
    <div className="w-36 rounded-lg border border-white/15 bg-black/60 px-3 py-2 backdrop-blur">
      <p className="mb-1 text-[10px] uppercase tracking-wide text-sky-300">Location</p>
      {!location ? (
        <p className="text-xs text-white/40">Locating…</p>
      ) : (
        <>
          <p className="truncate text-[12px] font-semibold leading-tight text-white">{location.city}</p>
          <p className="truncate text-[10px] leading-tight text-white/50">{location.country}</p>
        </>
      )}
    </div>
  )
}
