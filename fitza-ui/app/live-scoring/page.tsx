"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useSession } from "next-auth/react"
import { Camera, HelpCircle, Sparkles } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"

type Detection = {
  label: string
  confidence: number
  x: number
  y: number
  w: number
  h: number
  color: string
  clothingColor?: string
  angle?: number
}

type WeatherData = {
  temp: number | null
  description: string
  rainPercent: number | null
  icon: string
  city: string
  configured: boolean
  available?: boolean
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
  image?: { width: number; height: number }
  detections: Detection[]
  score: OutfitScore
  fitContext: string
  recommendation: string
  coverage?: string
  poseGuide?: PoseGuide
}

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
  if (overall >= 80) context = "strong"
  else if (colorHarmony < 50 && compatibility < 50) context = "both_low"
  else if (colorHarmony < compatibility - 8) context = "harmony_low"
  else if (compatibility < colorHarmony - 8) context = "compat_low"
  else context = "good"

  const pool = RECOMMENDATION_BANK[context]
  let available = pool.filter((r) => !seen.has(r))
  if (!available.length) {
    pool.forEach((r) => seen.delete(r))
    available = [...pool]
  }
  return available[Math.floor(Math.random() * available.length)]
}

const LOCAL_API_BASE = "http://localhost:3001"
const DEPLOYED_API_BASE = "https://neural-ai-api.onrender.com"
const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ||
  (typeof window !== "undefined" && !["localhost", "127.0.0.1"].includes(window.location.hostname)
    ? DEPLOYED_API_BASE
    : LOCAL_API_BASE)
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

const DEBUG_PALETTE: Record<string, string> = {
  person: "#00ffff",
  torso: "#ff2222",
  left_arm: "#00ff44",
  right_arm: "#ffff00",
  left_leg: "#ff00ff",
  right_leg: "#ff8800",
  top: "#00ff44",
  bottom: "#ff00ff",
}

const boostSaturation = (hex: string, factor = 2.2): string => {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) / 255,
    g = ((n >> 8) & 0xff) / 255,
    b = (n & 0xff) / 255
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    d = max - min
  if (d === 0) return hex
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  const s = Math.min(1, (d / max) * factor)
  const c = max * s,
    x = c * (1 - Math.abs((h % 2) - 1)),
    m = max - c
  const [r2, g2, b2] =
    h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x]
  const ch = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, "0")
  return `#${ch(r2)}${ch(g2)}${ch(b2)}`
}

const normalizeDetections = (result: AnalyzeResponse) => {
  const imageWidth = result.image?.width || MAX_ANALYSIS_FRAME_SIZE
  const imageHeight = result.image?.height || MAX_ANALYSIS_FRAME_SIZE
  return (result.detections ?? [])
    .map((box) => {
      const obb = box.angle !== undefined
      const x = obb ? Number(box.x) || 0 : clamp(Number(box.x) || 0, 0, imageWidth - 1)
      const y = obb ? Number(box.y) || 0 : clamp(Number(box.y) || 0, 0, imageHeight - 1)
      const w = obb ? Number(box.w) || 0 : clamp(Number(box.w) || 0, 1, imageWidth - x)
      const h = obb ? Number(box.h) || 0 : clamp(Number(box.h) || 0, 1, imageHeight - y)
      return {
        ...box,
        confidence: clamp(Number(box.confidence) || 0, 0, 1),
        x, y, w, h,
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
  if (isPhone) return mode === "user"
  return mode === "environment"
}

export default function LiveScoringPage() {
  const { data: session, status: sessionStatus } = useSession()
  const router = useRouter()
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
  const httpFailRef = useRef<number>(0)
  const debugColorsRef = useRef(false)
  const recommendationLockedUntilRef = useRef<number>(0)
  const scoreFrozenRef = useRef(false)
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
  const [score, setScore] = useState<OutfitScore>({ overall: 0, colorHarmony: 0, compatibility: 0, verdict: "Scanning" })
  const [fitContext, setFitContext] = useState("Position full outfit in frame")
  const [recommendation, setRecommendation] = useState("")
  const [showRecommendation, setShowRecommendation] = useState(false)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [isScoring, setIsScoring] = useState(false)
  const [scoringProgress, setScoringProgress] = useState(0)
  const [analysisError, setAnalysisError] = useState("")
  const [debugColors, setDebugColors] = useState(false)
  const [ultralyticsMissing, setUltralyticsMissing] = useState(false)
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
  const [showConsentModal, setShowConsentModal] = useState(false)
  const [poseGuide, setPoseGuide] = useState<PoseGuide | null>(null)
  const [walkStep, setWalkStep] = useState<number | null>(null)

  const GUEST_SCAN_LIMIT = 3
  const [guestScans, setGuestScans] = useState(0)
  const [showGuestLimitModal, setShowGuestLimitModal] = useState(false)
  const isGuest = sessionStatus !== "loading" && !session

  // Determine starting state on mount
  useEffect(() => {
    if (sessionStatus === "loading") return

    const stored = parseInt(localStorage.getItem("fitza-guest-scans") || "0", 10)
    setGuestScans(stored)

    if (isGuest && stored >= GUEST_SCAN_LIMIT) {
      setShowGuestLimitModal(true)
      return
    }

    setShowConsentModal(true)
  }, [sessionStatus, isGuest])

  useEffect(() => {
    const phone = isPhoneDevice()
    setIsPhone(phone)
    setCameraMode(phone ? "environment" : "user")
  }, [])

  const updateCropGuide = useCallback(() => {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) { setCropGuide(null); return }
    const ratio = cropRatioRef.current
    if (video.videoWidth <= video.videoHeight || ratio < 0) { setCropGuide(null); return }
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

  useEffect(() => {
    window.addEventListener("resize", updateCropGuide)
    return () => window.removeEventListener("resize", updateCropGuide)
  }, [updateCropGuide])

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
    return new Promise<Blob | null>((resolve) => { canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.72) })
  }, [])

  const applyAnalysisResult = useCallback((result: AnalyzeResponse, boxes: Detection[]) => {
    httpFailRef.current = 0
    currentDetections.current = boxes
    if (!boxes.length) renderBoxes.current = []
    if (!renderBoxes.current.length) renderBoxes.current = boxes
    analysisImageSize.current = result.image ?? null
    setDetections(boxes)
    setFitContext(result.fitContext)
    setAnalysisError("")
    setPoseGuide(result.poseGuide ?? null)

    if (scoreFrozenRef.current) return

    if (result.score.overall <= 0) {
      if (scoringWindowRef.current) {
        scoringGraceRef.current += 1
        if (scoringGraceRef.current >= 10) {
          scoringWindowRef.current = null
          scoringGraceRef.current = 0
          setIsScoring(false)
          setScoringProgress(0)
        }
        setFitContext(result.fitContext)
        setAnalysisError("")
        return
      }
      scoringGraceRef.current = 0
      displayedScore.current = null
      setScore(result.score)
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
      ;(async () => {
        scoreFrozenRef.current = true
        let rec: string | null = null
        try {
          const resp = await fetch(`${API_BASE}/api/recommend`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...finalScore, detections: boxes, weather: weatherRef.current, location: locationRef.current }),
          })
          if (resp.ok) {
            const data = await resp.json()
            rec = data.recommendation ?? null
          }
        } catch { /* fall through to static bank */ }
        if (!rec) {
          scoreFrozenRef.current = false
          rec = selectRecommendation(finalScore, seenRecommendations.current)
        }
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
      const headers: HeadersInit = {}
      if (userIdRef.current) headers["x-user-id"] = userIdRef.current
      const response = await fetch(`${API_BASE}/api/analyze`, {
        method: "POST", headers, body: formData, cache: "no-store", signal: controller.signal,
      })
      if (!response.ok) {
        const details = await response.json().catch(() => null)
        const serverError = details?.error || details?.message || ""
        throw new Error(serverError.toLowerCase().includes("log in") ? "Fitza analyzer is updating. Please try again in a moment." : serverError || `Analyzer returned ${response.status}`)
      }
      const result = (await response.json()) as AnalyzeResponse
      const boxes = result.personDetected ? normalizeDetections(result) : []
      applyAnalysisResult(result, boxes)
    } catch {
      httpFailRef.current += 1
      if (scoringWindowRef.current) {
        if (httpFailRef.current >= 8) {
          scoringWindowRef.current = null
          scoringGraceRef.current = 0
          setIsScoring(false)
          setScoringProgress(0)
          setFitContext("Position full outfit in frame")
          setAnalysisError("Analyzer is warming up. Keep the full outfit in frame.")
        } else {
          setAnalysisError("Connection slow — retrying…")
        }
      } else {
        if (httpFailRef.current < 4) {
          setAnalysisError("Connection slow — retrying…")
        } else {
          if (httpFailRef.current === 4) {
            currentDetections.current = []
            renderBoxes.current = []
            analysisImageSize.current = null
            displayedScore.current = null
            scoreOverallRef.current = 0
            setIsScoring(false)
            setScoringProgress(0)
            window.speechSynthesis?.cancel()
            setDetections([])
            setScore({ overall: 0, colorHarmony: 0, compatibility: 0, verdict: "Waiting for full outfit" })
            setShowRecommendation(false)
            setFitContext("Position full outfit in frame")
          }
          setAnalysisError("Analyzer is warming up. Keep the full outfit in frame.")
        }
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
        angle: target.angle !== undefined ? lerp(prev.angle ?? target.angle, target.angle, 0.12) : undefined,
      }
    })
    smoothBoxes.forEach((box) => {
      const sx = offsetX + (box.x + cropX) * coverScale
      const sy = offsetY + (box.y + cropY) * coverScale
      const sw = box.w * coverScale
      const sh = box.h * coverScale
      const debugColor = debugColorsRef.current ? (DEBUG_PALETTE[box.label] ?? "#ffffff") : null
      ctx.strokeStyle = debugColor ?? (box.label !== "person" && box.clothingColor ? boostSaturation(box.clothingColor) : box.color)
      ctx.lineWidth = 4
      let labelX: number
      let labelY: number
      if (box.angle !== undefined) {
        const ang = box.angle
        const hw = sw / 2, hh = sh / 2
        ctx.save()
        ctx.translate(sx, sy)
        ctx.rotate(ang)
        ctx.strokeRect(-hw, -hh, sw, sh)
        ctx.restore()
        const aabbHW = Math.abs(hw * Math.cos(ang)) + Math.abs(hh * Math.sin(ang))
        const aabbHH = Math.abs(hh * Math.cos(ang)) + Math.abs(hw * Math.sin(ang))
        labelX = sx - aabbHW
        labelY = Math.max(0, sy - aabbHH - 32)
      } else {
        ctx.strokeRect(sx, sy, sw, sh)
        labelX = sx
        labelY = Math.max(0, sy - 32)
      }
      const label =
        box.label === "person"
          ? `${scoreOverallRef.current > 0 ? "Scoring outfit" : "Person detected"} ${Math.round(box.confidence * 100)}%`
          : box.label
      const hasColorSwatch = !!box.clothingColor
      const swatchW = hasColorSwatch ? 18 : 0
      const bgW = Math.max(178, label.length * 8 + 24 + swatchW + (hasColorSwatch ? 8 : 0))
      ctx.fillStyle = "rgba(0, 0, 0, 0.76)"
      ctx.fillRect(labelX, labelY, bgW, 32)
      if (hasColorSwatch) {
        const swatchSize = 14
        const swatchX = labelX + 10
        const swatchY = labelY + (32 - swatchSize) / 2
        ctx.fillStyle = debugColor ?? boostSaturation(box.clothingColor!)
        ctx.fillRect(swatchX, swatchY, swatchSize, swatchSize)
        ctx.strokeStyle = "rgba(255,255,255,0.45)"
        ctx.lineWidth = 1
        ctx.strokeRect(swatchX, swatchY, swatchSize, swatchSize)
      }
      ctx.fillStyle = "#e0f2fe"
      ctx.font = "600 14px Arial"
      ctx.fillText(label, labelX + 12 + swatchW, Math.max(20, labelY + 21))
    })
    renderBoxes.current = smoothBoxes
  }, [])

  // Camera stream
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
    httpFailRef.current = 0
    setIsScoring(false)
    setScoringProgress(0)
    setDetections([])
    setScore({ overall: 0, colorHarmony: 0, compatibility: 0, verdict: "Scanning" })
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
        width: { ideal: phone ? 720 : 1280 },
        height: { ideal: phone ? 1280 : 720 },
        aspectRatio: { ideal: phone ? 9 / 16 : 16 / 9 },
      },
      audio: false,
    }
    const fallbackConstraints: MediaStreamConstraints = {
      video: { width: { ideal: phone ? 720 : 1280 }, height: { ideal: phone ? 1280 : 720 } },
      audio: false,
    }

    navigator.mediaDevices
      .getUserMedia(preferredConstraints)
      .catch(() => navigator.mediaDevices.getUserMedia(fallbackConstraints))
      .then((cameraStream) => {
        if (cancelled) { cameraStream.getTracks().forEach((track) => track.stop()); return }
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
            details = "You need to allow camera access. Check your browser settings."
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

  // Health polling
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
          const res = await fetch(`${API_BASE}/api/health`, { cache: "no-store", signal: ctrl.signal })
          window.clearTimeout(t)
          if (cancelled) return
          backendReachable = true
          if (res.ok) {
            const data = await res.json().catch(() => null)
            if (data?.ultralytics === false) setUltralyticsMissing(true)
            setApiStatus("ready")
            setAnalysisError("")
            return
          }
        } catch {
          if (cancelled) return
        }
        await new Promise<void>((r) => window.setTimeout(r, POLL_MS))
      }
      if (!cancelled) {
        setApiStatus("error")
        setAnalysisError(
          backendReachable
            ? "ML model is still loading — this can take a few minutes on first run. Reload when ready."
            : "Could not reach Fitza AI. Make sure the backend is running on port 3001.",
        )
      }
    }
    poll()
    return () => { cancelled = true }
  }, [entered])

  // Analysis loop
  useEffect(() => {
    if (!entered || apiStatus !== "ready") return
    let cancelled = false
    let timer: number
    const runAnalysisLoop = async () => {
      await analyzeFrame()
      if (!cancelled) timer = window.setTimeout(runAnalysisLoop, ANALYSIS_REFRESH_MS)
    }
    timer = window.setTimeout(runAnalysisLoop, 500)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [entered, apiStatus, analyzeFrame])

  // Draw loop
  useEffect(() => {
    let id: number
    const loop = () => { drawDetections(); id = requestAnimationFrame(loop) }
    loop()
    return () => cancelAnimationFrame(id)
  }, [drawDetections])

  // Weather & location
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
        .then((r) => (r.ok ? r.json() : null))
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

  const walkthroughOverlay = walkStep !== null ? (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 px-4 pb-8 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#0a0a0a] p-6 shadow-2xl">
        <div className="mb-6 flex justify-center gap-1.5">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                i === walkStep ? "w-5 bg-sky-400" : i < walkStep ? "w-1.5 bg-sky-400/40" : "w-1.5 bg-white/20"
              }`}
            />
          ))}
        </div>
        <div className="mb-5 flex h-24 items-center justify-center">
          {walkStep === 0 && <Camera size={60} className="text-sky-300" />}
          {walkStep === 1 && (
            <svg viewBox="0 0 80 192" fill="none" xmlns="http://www.w3.org/2000/svg"
              className="h-20 w-auto text-sky-300" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="40" cy="14" r="11" stroke="currentColor" strokeWidth="3"/>
              <line x1="40" y1="25" x2="40" y2="93" stroke="currentColor" strokeWidth="3.5"/>
              <line x1="40" y1="38" x2="14" y2="46" stroke="currentColor" strokeWidth="3"/>
              <line x1="14" y1="46" x2="6" y2="84" stroke="currentColor" strokeWidth="2.5"/>
              <line x1="40" y1="38" x2="66" y2="46" stroke="currentColor" strokeWidth="3"/>
              <line x1="66" y1="46" x2="74" y2="84" stroke="currentColor" strokeWidth="2.5"/>
              <line x1="26" y1="93" x2="54" y2="93" stroke="currentColor" strokeWidth="3"/>
              <line x1="31" y1="93" x2="26" y2="142" stroke="currentColor" strokeWidth="2.5"/>
              <line x1="26" y1="142" x2="19" y2="187" stroke="currentColor" strokeWidth="2.5"/>
              <line x1="49" y1="93" x2="54" y2="142" stroke="currentColor" strokeWidth="2.5"/>
              <line x1="54" y1="142" x2="61" y2="187" stroke="currentColor" strokeWidth="2.5"/>
            </svg>
          )}
          {walkStep === 2 && (
            <div className="text-center">
              <span className="text-6xl font-bold leading-none text-white">76</span>
              <span className="text-2xl text-white/35"> / 100</span>
              <p className="mt-2 text-xs uppercase tracking-wide text-sky-300">Strong match</p>
            </div>
          )}
          {walkStep === 3 && <HelpCircle size={60} className="text-sky-300" />}
        </div>
        <h3 className="mb-2 text-lg font-bold text-white">
          {["Point your camera at your outfit", "Match the pose guide", "Watch your outfit score", "Get a personalized styling tip"][walkStep]}
        </h3>
        <p className="mb-6 text-sm leading-6 text-white/60">
          {[
            "Stand in good lighting with your full outfit visible — top and bottom both in frame. Fitza reads your look in real time, no uploads needed.",
            "A silhouette appears when you step into frame. Stand straight, face forward, and let your arms hang naturally. It turns green when your pose is ready for scanning.",
            "Fitza scans for about 20 seconds, then locks in a score out of 100 — breaking down color harmony and how well your pieces actually go together.",
            "After scoring, tap the glowing help button in the score panel. You'll get an AI recommendation tailored to exactly what Fitza sees you wearing right now.",
          ][walkStep]}
        </p>
        <div className="flex gap-3">
          <button
            onClick={() => {
              localStorage.setItem("fitza-walk-done", "1")
              setWalkStep(null)
              if (!entered) setEntered(true)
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
                if (!entered) setEntered(true)
              }
            }}
            className="flex-[2] cursor-pointer rounded-full bg-sky-400 py-2.5 text-sm font-semibold text-black transition hover:bg-sky-300"
          >
            {walkStep < 3 ? "Next" : "Let's go!"}
          </button>
        </div>
      </div>
    </div>
  ) : null

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-black text-white">
      <video ref={videoRef} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" onLoadedMetadata={updateCropGuide} />
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-black/35" />

      {cropGuide && (
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute inset-y-0 left-0 bg-black/55" style={{ width: cropGuide.left }} />
          <div className="absolute inset-y-0 right-0 bg-black/55" style={{ left: `calc(${cropGuide.left} + ${cropGuide.width})` }} />
          <div className="absolute inset-y-0 flex flex-col items-center justify-end pb-24" style={{ left: cropGuide.left, width: cropGuide.width }}>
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

      {poseGuide && detections.some((d) => d.label === "person") && score.overall === 0 && !isScoring && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2">
          <p className="text-[10px] font-medium uppercase tracking-widest text-white/35">Pose Guide</p>
          <div className="transition-colors duration-500" style={{ color: poseGuide.ready ? "#4ade80" : poseGuide.quality >= 50 ? "#facc15" : "#f87171", opacity: 0.38 }}>
            <svg viewBox="0 0 80 192" fill="none" xmlns="http://www.w3.org/2000/svg" className="h-56 w-auto" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="40" cy="14" r="11" stroke="currentColor" strokeWidth="3" />
              <line x1="40" y1="25" x2="40" y2="93" stroke="currentColor" strokeWidth="3.5" />
              <line x1="40" y1="38" x2="14" y2="46" stroke="currentColor" strokeWidth="3" />
              <line x1="14" y1="46" x2="6" y2="84" stroke="currentColor" strokeWidth="2.5" />
              <line x1="40" y1="38" x2="66" y2="46" stroke="currentColor" strokeWidth="3" />
              <line x1="66" y1="46" x2="74" y2="84" stroke="currentColor" strokeWidth="2.5" />
              <line x1="26" y1="93" x2="54" y2="93" stroke="currentColor" strokeWidth="3" />
              <line x1="31" y1="93" x2="26" y2="142" stroke="currentColor" strokeWidth="2.5" />
              <line x1="26" y1="142" x2="19" y2="187" stroke="currentColor" strokeWidth="2.5" />
              <line x1="49" y1="93" x2="54" y2="142" stroke="currentColor" strokeWidth="2.5" />
              <line x1="54" y1="142" x2="61" y2="187" stroke="currentColor" strokeWidth="2.5" />
            </svg>
          </div>
          <div className="flex flex-col items-center gap-1.5">
            {poseGuide.suggestions.map((s, i) => (
              <div key={i} className="rounded-full bg-black/72 px-4 py-1.5 backdrop-blur-sm">
                <p className={`text-sm font-medium ${poseGuide.quality >= 75 ? "text-green-300" : poseGuide.quality >= 50 ? "text-yellow-300" : "text-red-300"}`}>{s}</p>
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
              onClick={() => router.push("/")}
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
              onClick={() => { if (!isCameraModeDisabled(mode.value, isPhone)) setCameraMode(mode.value) }}
              className={`flex items-center justify-center gap-2 rounded-full px-3 py-2 text-sm font-semibold transition ${
                cameraMode === mode.value ? "cursor-pointer bg-sky-400 text-black" : isCameraModeDisabled(mode.value, isPhone) ? "cursor-not-allowed text-white/35" : "cursor-pointer text-white/75 hover:bg-white/10 hover:text-white"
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
            {([{ label: "9∶16", ratio: 0.5625 }, { label: "3∶4", ratio: 0.75 }, { label: "Full", ratio: -1 }] as const).map(({ label, ratio }) => (
              <button
                key={label}
                type="button"
                onClick={() => { cropRatioRef.current = ratio; setCropRatio(ratio); updateCropGuide() }}
                className={`rounded-full px-2 py-1.5 text-xs font-semibold transition ${cropRatio === ratio ? "bg-sky-400 text-black" : "cursor-pointer text-white/70 hover:bg-white/10 hover:text-white"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-2">
          <button
            type="button"
            onClick={() => { const v = !debugColors; setDebugColors(v); debugColorsRef.current = v }}
            className={`w-full rounded-full px-3 py-1.5 text-xs font-semibold transition ${debugColors ? "bg-yellow-400 text-black" : "cursor-pointer text-white/60 hover:bg-white/10 hover:text-white"}`}
          >
            {debugColors ? "Debug colours: ON" : "Debug colours: OFF"}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <span className="rounded-full bg-white/12 px-3 py-1 text-sm">
            {apiStatus === "connecting" ? "Connecting to AI..." : score.overall > 0 ? "Full outfit detected" : score.verdict === "Top only visible" ? "Top only — step back" : detections.length ? "Person detected" : score.verdict === "One person at a time" ? "One person at a time" : score.verdict === "Show top and bottom" ? "Show top and bottom" : "Waiting for full outfit"}
          </span>
        </div>
        <p className="mt-3 text-xs text-white/60">
          {isAnalyzing ? "Analyzing live frame..." : apiStatus === "connecting" ? "Connecting to Fitza AI analyzer..." : analysisError || "Live analysis refreshes every few seconds."}
        </p>
        {cameraFailed && (
          <div className="mt-3 flex gap-2">
            <button onClick={() => router.push("/")} className="rounded-full border border-white/25 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/10">Go Back</button>
            <button onClick={() => { setCameraFailed(false); setCameraKey((k) => k + 1) }} className="rounded-full bg-sky-400 px-3 py-1.5 text-xs font-semibold text-black transition hover:bg-sky-300">Try Again</button>
          </div>
        )}
      </section>

      <section className="absolute bottom-5 left-4 right-4 max-h-[80vh] overflow-y-auto rounded-lg border border-white/15 bg-black/65 p-4 backdrop-blur md:bottom-8 md:left-auto md:right-8 md:w-96">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase text-sky-300">{fitContext}</p>
            {isScoring ? (
              <div className="mt-2">
                <p className="text-sm font-semibold text-white">Reading your outfit…</p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                  <div className="h-full rounded-full bg-sky-400 transition-all duration-700" style={{ width: `${scoringProgress}%` }} />
                </div>
                <p className="mt-1 text-xs text-white/40">{scoringProgress}% analyzed</p>
              </div>
            ) : score.overall === 0 && apiStatus === "ready" ? (
              <div className="mt-2 flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-sky-400" />
                </span>
                <p className="text-sm text-white/60">{analysisError ? analysisError : "Scanning for outfit…"}</p>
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
            disabled={!recommendation}
            onClick={() => {
              setShowRecommendation((current: boolean) => {
                if (!current && recommendation) {
                  window.speechSynthesis?.cancel()
                  window.speechSynthesis?.speak(new SpeechSynthesisUtterance(recommendation))
                } else {
                  window.speechSynthesis?.cancel()
                  scoreFrozenRef.current = false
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
            <p className="whitespace-pre-wrap text-sm leading-6 text-white/80">{recommendation}</p>
          </div>
        )}
      </section>

      <div className="absolute right-4 top-4 hidden flex-col gap-2 md:flex md:right-6 md:top-6">
        <LocationBox location={location} />
        <WeatherBox weather={weather} />
      </div>

      {ultralyticsMissing && (
        <div className="absolute bottom-5 left-4 md:bottom-8 md:left-6">
          <p className="text-xs font-bold text-red-500">⚠ ultralytics not installed — running in fallback mode</p>
        </div>
      )}

      {showConsentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm">
          <div className="relative flex w-full max-w-md flex-col rounded-2xl border border-white/15 bg-[#0a0a0a] p-8 text-white shadow-2xl">
            <div className="mb-2 flex items-center gap-3">
              <Camera className="shrink-0 text-sky-300" size={24} />
              <h2 className="text-xl font-bold">Webcam Access Request</h2>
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
                  if (!localStorage.getItem("fitza-walk-done")) {
                    setWalkStep(0)
                  } else {
                    setEntered(true)
                  }
                }}
                className="flex-1 cursor-pointer rounded-full bg-white py-3 font-semibold text-black transition hover:bg-sky-100"
              >
                Let&apos;s Go
              </button>
              <button
                onClick={() => router.push("/")}
                className="flex-1 cursor-pointer rounded-full border border-white/25 py-3 font-semibold text-white transition hover:bg-white/10"
              >
                Not Now
              </button>
            </div>
          </div>
        </div>
      )}

      {showGuestLimitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm">
          <div className="relative w-full max-w-md rounded-2xl border border-white/15 bg-[#0a0a0a] p-8 text-white shadow-2xl">
            <button onClick={() => router.push("/")} className="absolute right-4 top-4 text-xl leading-none text-white/30 transition hover:text-white/70">✕</button>
            <div className="mb-6 text-center">
              <p className="mb-4 text-5xl">🔒</p>
              <h2 className="text-xl font-bold">You&apos;ve used your {GUEST_SCAN_LIMIT} free scans</h2>
              <p className="mt-2 text-sm leading-6 text-white/60">Log in to unlock unlimited outfit scanning — all free.</p>
            </div>
            <div className="flex flex-col gap-3">
              <Link href="/login" className="block w-full rounded-full bg-sky-400 py-3 text-center font-semibold text-black transition hover:bg-sky-300">Log in to continue</Link>
              <button onClick={() => router.push("/")} className="w-full cursor-pointer rounded-full border border-white/25 py-3 font-semibold text-white transition hover:bg-white/10">Back to Home</button>
            </div>
          </div>
        </div>
      )}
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
        <p className="text-[10px] leading-5 text-white/40">Add <span className="font-mono text-white/60">OPENWEATHER_API_KEY</span> to backend .env</p>
      ) : weather.available === false ? (
        <p className="text-[10px] leading-5 text-white/40" title={weather.description}>Weather unavailable — key may still be activating</p>
      ) : (
        <>
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`https://openweathermap.org/img/wn/${weather.icon}.png`} alt={weather.description} width={28} height={28} className="shrink-0" />
            <span className="text-lg font-bold leading-none">{weather.temp !== null ? `${weather.temp}°` : "--"}</span>
          </div>
          <p className="mt-1 truncate text-[11px] capitalize text-white/65">{weather.description || "--"}</p>
          <p className="mt-0.5 text-[11px] text-sky-200">🌧 {weather.rainPercent !== null ? `${weather.rainPercent}% rain` : "--"}</p>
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
