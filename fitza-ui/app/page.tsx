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

type RecommendationSubject = {
  centerX: number
  centerY: number
  width: number
  height: number
  colorHarmony: number
  compatibility: number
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
const ENABLE_LOCAL_ANALYZER = process.env.NEXT_PUBLIC_ENABLE_LOCAL_ANALYZER !== "false"
const SCORE_UPDATE_THRESHOLD = 3
const SUBJECT_CENTER_SHIFT_THRESHOLD = 0.22
const SUBJECT_SIZE_SHIFT_THRESHOLD = 0.3
const SUBJECT_STYLE_SHIFT_THRESHOLD = 12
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

const getRecommendationSubject = (result: AnalyzeResponse, box: Detection): RecommendationSubject => {
  const imageWidth = result.image?.width || 1
  const imageHeight = result.image?.height || 1

  return {
    centerX: (box.x + box.w / 2) / imageWidth,
    centerY: (box.y + box.h / 2) / imageHeight,
    width: box.w / imageWidth,
    height: box.h / imageHeight,
    colorHarmony: result.score.colorHarmony,
    compatibility: result.score.compatibility,
  }
}

const isNewRecommendationSubject = (previous: RecommendationSubject | null, current: RecommendationSubject) => {
  if (!previous) return true

  const centerShift = Math.hypot(current.centerX - previous.centerX, current.centerY - previous.centerY)
  const sizeShift = Math.max(Math.abs(current.width - previous.width), Math.abs(current.height - previous.height))
  const styleShift = Math.max(Math.abs(current.colorHarmony - previous.colorHarmony), Math.abs(current.compatibility - previous.compatibility))

  return centerShift >= SUBJECT_CENTER_SHIFT_THRESHOLD || sizeShift >= SUBJECT_SIZE_SHIFT_THRESHOLD || styleShift >= SUBJECT_STYLE_SHIFT_THRESHOLD
}

const uniqueRecommendation = (tips: string[]) => Array.from(new Set(tips)).join(" ")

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

const rgbToHsv = ([r, g, b]: [number, number, number]) => {
  const red = r / 255
  const green = g / 255
  const blue = b / 255
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)
  const delta = max - min
  let hue = 0

  if (delta !== 0) {
    if (max === red) hue = (60 * ((green - blue) / delta) + 360) % 360
    else if (max === green) hue = 60 * ((blue - red) / delta) + 120
    else hue = 60 * ((red - green) / delta) + 240
  }

  return { hue, saturation: max === 0 ? 0 : delta / max, value: max }
}

const hueDistance = (a: number, b: number) => {
  const diff = Math.abs(a - b)
  return Math.min(diff, 360 - diff)
}

const colorDistance = (a: [number, number, number], b: [number, number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

const colorSpread = ([r, g, b]: [number, number, number]) => Math.max(r, g, b) - Math.min(r, g, b)

const scoreColorHarmony = (colors: [number, number, number][]) => {
  const hsv = colors.map(rgbToHsv)
  const scores: number[] = []

  for (let i = 0; i < hsv.length; i += 1) {
    for (let j = i + 1; j < hsv.length; j += 1) {
      const distance = hueDistance(hsv[i].hue, hsv[j].hue)
      const saturationBalance = 1 - Math.min(1, Math.abs(hsv[i].saturation - hsv[j].saturation))
      const valueBalance = 1 - Math.min(1, Math.abs(hsv[i].value - hsv[j].value))
      const hueScore = distance < 35 ? 0.96 : distance >= 165 && distance <= 195 ? 0.9 : distance >= 95 && distance <= 145 ? 0.78 : distance < 70 ? 0.68 : 0.48
      scores.push(hueScore * 0.65 + saturationBalance * 0.2 + valueBalance * 0.15)
    }
  }

  return scores.length ? scores.reduce((sum, value) => sum + value, 0) / scores.length : 0
}

const scoreCompatibility = (colors: [number, number, number][]) => {
  const hsv = colors.map(rgbToHsv)
  const values = hsv.map((color) => color.value)
  const saturations = hsv.map((color) => color.saturation)
  const hues = hsv.map((color) => color.hue)
  const contrast = clamp((Math.max(...values) - Math.min(...values)) * 1.25, 0, 1)
  const saturationAverage = saturations.reduce((sum, value) => sum + value, 0) / saturations.length
  const saturationSpread = Math.sqrt(saturations.reduce((sum, value) => sum + (value - saturationAverage) ** 2, 0) / saturations.length)
  const saturationControl = 1 - clamp(saturationSpread * 1.7, 0, 1)
  const huePairs = hues.flatMap((hue, index) => hues.slice(index + 1).map((nextHue) => hueDistance(hue, nextHue)))
  const hueSpread = huePairs.reduce((sum, value) => sum + value, 0) / Math.max(1, huePairs.length)
  const paletteIntent = hueSpread < 55 || (hueSpread >= 145 && hueSpread <= 205) ? 0.9 : 0.68
  return contrast * 0.3 + saturationControl * 0.32 + paletteIntent * 0.38
}

const localRecommendation = (overall: number, harmony: number, compatibility: number, lighting: number, pose: "upright" | "reclined") => {
  const tips: string[] = []
  const poseNote = pose === "reclined" ? "From this reclined angle, " : ""
  const weakest = [
    { key: "color", value: harmony },
    { key: "compatibility", value: compatibility },
    { key: "lighting", value: lighting },
  ].sort((a, b) => a.value - b.value)[0]

  if (overall >= 86) {
    tips.push(`This look is already cohesive at ${overall}/100. Keep the main pieces and add one small accessory that repeats the strongest visible color.`)
  } else if (weakest.key === "color") {
    tips.push(`Color harmony is the piece to improve first at ${harmony}/100. Repeat one visible color from the top, bottom, or shoes so the outfit feels more connected.`)
  } else if (weakest.key === "compatibility") {
    tips.push(`Item compatibility is the main opportunity at ${compatibility}/100. Balance the relaxed piece with something cleaner, like structured pants, a sharper jacket, or a simpler outer layer.`)
  } else {
    const lightingLead = poseNote ? `${poseNote}lighting` : "Lighting"
    tips.push(`${lightingLead} is holding the read back at ${lighting}/100. Move toward softer, brighter light before changing the outfit itself.`)
  }

  if (overall < 66) tips.push(`Keep the change focused: swap one anchor piece first, then rescan before changing the whole look.`)
  return uniqueRecommendation(tips)
}

const localVerdict = (overall: number) => {
  if (overall >= 86) return "Very cohesive"
  if (overall >= 76) return "Strong match"
  if (overall >= 66) return "Good base"
  return "Needs balance"
}

const averageRegionColor = (image: ImageData, x1: number, y1: number, x2: number, y2: number): [number, number, number] => {
  const left = Math.max(0, Math.floor(x1))
  const top = Math.max(0, Math.floor(y1))
  const right = Math.min(image.width, Math.ceil(x2))
  const bottom = Math.min(image.height, Math.ceil(y2))
  let r = 0
  let g = 0
  let b = 0
  let count = 0

  for (let y = top; y < bottom; y += 4) {
    for (let x = left; x < right; x += 4) {
      const index = (y * image.width + x) * 4
      r += image.data[index]
      g += image.data[index + 1]
      b += image.data[index + 2]
      count += 1
    }
  }

  return count ? [r / count, g / count, b / count] : [128, 128, 128]
}

const averageBorderColor = (image: ImageData): [number, number, number] => {
  const thickness = Math.max(8, Math.round(Math.min(image.width, image.height) * 0.08))
  const regions: Array<[number, number, number, number]> = [
    [0, 0, image.width, thickness],
    [0, image.height - thickness, image.width, image.height],
    [0, 0, thickness, image.height],
    [image.width - thickness, 0, image.width, image.height],
  ]
  let r = 0
  let g = 0
  let b = 0

  regions.forEach((region) => {
    const color = averageRegionColor(image, ...region)
    r += color[0]
    g += color[1]
    b += color[2]
  })

  return [r / regions.length, g / regions.length, b / regions.length]
}

const regionHasClothingSignal = (image: ImageData, borderColor: [number, number, number], region: [number, number, number, number]) => {
  const color = averageRegionColor(image, ...region)
  return colorDistance(color, borderColor) > 26 || colorSpread(color) > 28
}

const analyzeCanvasLocally = (canvas: HTMLCanvasElement | null, cameraMode: CameraMode): AnalyzeResponse | null => {
  if (!canvas?.width || !canvas.height) return null
  const context = canvas.getContext("2d", { willReadFrequently: true })
  if (!context) return null

  const image = context.getImageData(0, 0, canvas.width, canvas.height)
  const step = 6
  const gridWidth = Math.ceil(canvas.width / step)
  const gridHeight = Math.ceil(canvas.height / step)
  const foregroundMask = new Uint8Array(gridWidth * gridHeight)
  let luminanceSum = 0
  let luminanceSquaredSum = 0
  let sampleCount = 0
  let foregroundSamples = 0

  const borderColor = averageBorderColor(image)

  for (let gy = 0; gy < gridHeight; gy += 1) {
    const y = Math.min(canvas.height - 1, gy * step)
    for (let gx = 0; gx < gridWidth; gx += 1) {
      const x = Math.min(canvas.width - 1, gx * step)
      const index = (y * canvas.width + x) * 4
      const r = image.data[index]
      const g = image.data[index + 1]
      const b = image.data[index + 2]
      const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
      luminanceSum += luminance
      luminanceSquaredSum += luminance * luminance
      sampleCount += 1

      const colorDistance = Math.hypot(r - borderColor[0], g - borderColor[1], b - borderColor[2])
      const channelSpread = Math.max(r, g, b) - Math.min(r, g, b)
      if (colorDistance > 34 || channelSpread > 42) {
        foregroundSamples += 1
        foregroundMask[gy * gridWidth + gx] = 1
      }
    }
  }

  const mean = luminanceSum / Math.max(1, sampleCount)
  const variance = luminanceSquaredSum / Math.max(1, sampleCount) - mean * mean
  const contrast = Math.sqrt(Math.max(0, variance))
  const exposure = 1 - Math.min(1, Math.abs(mean - 135) / 135)
  const lighting = Math.round(clamp(exposure * 0.62 + Math.min(1, contrast / 62) * 0.38, 0, 1) * 100)

  const sampledPixels = Math.max(1, gridWidth * gridHeight)
  const foregroundRatio = foregroundSamples / sampledPixels

  const visited = new Uint8Array(foregroundMask.length)
  let best = { samples: 0, minGX: gridWidth, minGY: gridHeight, maxGX: 0, maxGY: 0 }
  const queue: number[] = []

  for (let index = 0; index < foregroundMask.length; index += 1) {
    if (!foregroundMask[index] || visited[index]) continue

    let head = 0
    let samples = 0
    let minGX = gridWidth
    let minGY = gridHeight
    let maxGX = 0
    let maxGY = 0
    visited[index] = 1
    queue.length = 0
    queue.push(index)

    while (head < queue.length) {
      const current = queue[head]
      head += 1
      const gx = current % gridWidth
      const gy = Math.floor(current / gridWidth)
      samples += 1
      minGX = Math.min(minGX, gx)
      maxGX = Math.max(maxGX, gx)
      minGY = Math.min(minGY, gy)
      maxGY = Math.max(maxGY, gy)

      const neighbors = [current - 1, current + 1, current - gridWidth, current + gridWidth]
      for (const next of neighbors) {
        if (next < 0 || next >= foregroundMask.length || visited[next] || !foregroundMask[next]) continue
        const nextGX = next % gridWidth
        if (Math.abs(nextGX - gx) > 1) continue
        visited[next] = 1
        queue.push(next)
      }
    }

    if (samples > best.samples) best = { samples, minGX, minGY, maxGX, maxGY }
  }

  const subjectForegroundRatio = best.samples / sampledPixels
  const minX = best.minGX * step
  const minY = best.minGY * step
  const maxX = Math.min(canvas.width - 1, best.maxGX * step)
  const maxY = Math.min(canvas.height - 1, best.maxGY * step)
  const hasForeground =
    best.samples > 0 &&
    maxX > minX &&
    maxY > minY &&
    (maxX - minX) * (maxY - minY) > canvas.width * canvas.height * 0.035 &&
    subjectForegroundRatio >= 0.018 &&
    foregroundRatio <= 0.72
  if (!hasForeground || contrast < 8) {
    return {
      personDetected: false,
      personCount: 0,
      image: { width: canvas.width, height: canvas.height },
      detections: [],
      score: { overall: 0, colorHarmony: 0, compatibility: 0, lighting: 0, verdict: "Waiting for full outfit" },
      fitContext: "Position full outfit in frame",
      recommendation: "",
    }
  }

  const x = clamp(minX - (maxX - minX) * 0.12, 0, canvas.width - 1)
  const y = clamp(minY - (maxY - minY) * 0.08, 0, canvas.height - 1)
  const right = clamp(maxX + (maxX - minX) * 0.12, x + 1, canvas.width)
  const bottom = clamp(maxY + (maxY - minY) * 0.08, y + 1, canvas.height)
  const width = right - x
  const height = bottom - y
  const boxAreaRatio = (width * height) / (canvas.width * canvas.height)
  const foregroundDensity = subjectForegroundRatio / Math.max(boxAreaRatio, 0.01)
  const isReclined = width > height * 1.15
  const coverageRatio = isReclined ? width / canvas.width : height / canvas.height
  const crossAxisRatio = isReclined ? height / canvas.height : width / canvas.width
  const bottomVisible = isReclined ? right > canvas.width * 0.66 : bottom > canvas.height * 0.68
  const minimumCoverage = cameraMode === "user" ? 0.54 : 0.5
  const subjectShapeLooksHuman = isReclined
    ? width / canvas.width >= 0.52 && height / canvas.height >= 0.2 && height / canvas.height <= 0.72
    : height / canvas.height >= minimumCoverage && width / canvas.width >= 0.14 && height > width * 0.85
  const topRegion: [number, number, number, number] = isReclined
    ? [x + width * 0.12, y + height * 0.18, x + width * 0.42, y + height * 0.78]
    : [x + width * 0.16, y + height * 0.18, x + width * 0.84, y + height * 0.5]
  const bottomRegion: [number, number, number, number] = isReclined
    ? [x + width * 0.42, y + height * 0.22, x + width * 0.82, y + height * 0.82]
    : [x + width * 0.2, y + height * 0.5, x + width * 0.8, y + height * 0.86]
  const hasTopAndBottom =
    subjectShapeLooksHuman &&
    coverageRatio >= minimumCoverage &&
    crossAxisRatio >= 0.2 &&
    bottomVisible &&
    foregroundDensity >= 0.08 &&
    regionHasClothingSignal(image, borderColor, topRegion) &&
    regionHasClothingSignal(image, borderColor, bottomRegion)

  if (!hasTopAndBottom) {
    return {
      personDetected: false,
      personCount: 0,
      image: { width: canvas.width, height: canvas.height },
      detections: [],
      score: { overall: 0, colorHarmony: 0, compatibility: 0, lighting: 0, verdict: "Show top and bottom" },
      fitContext: "Move back to show outfit",
      recommendation: "",
    }
  }

  const colors: [number, number, number][] = isReclined
    ? [
        averageRegionColor(image, ...topRegion),
        averageRegionColor(image, ...bottomRegion),
        averageRegionColor(image, x + width * 0.7, y + height * 0.28, x + width * 0.96, y + height * 0.86),
      ]
    : [
        averageRegionColor(image, ...topRegion),
        averageRegionColor(image, ...bottomRegion),
        averageRegionColor(image, x + width * 0.2, y + height * 0.72, x + width * 0.8, y + height * 0.92),
      ]
  const harmony = Math.round(scoreColorHarmony(colors) * 100)
  const compatibility = Math.round(scoreCompatibility(colors) * 100)
  const overall = Math.round(harmony * 0.4 + compatibility * 0.45 + lighting * 0.15)

  return {
    personDetected: true,
    personCount: 1,
    image: { width: canvas.width, height: canvas.height },
    detections: [{ label: "person", confidence: hasForeground ? 0.72 : 0.55, x, y, w: width, h: height, color: "#38bdf8" }],
    score: { overall, colorHarmony: harmony, compatibility, lighting, verdict: localVerdict(overall) },
    fitContext: isReclined ? "Reclined outfit analysis" : "Live outfit analysis",
    recommendation: localRecommendation(overall, harmony, compatibility, lighting, isReclined ? "reclined" : "upright"),
  }
}

export default function Page() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const currentDetections = useRef<Detection[]>([])
  const renderBoxes = useRef<Detection[]>([])
  const analysisImageSize = useRef<{ width: number; height: number } | null>(null)
  const requestInFlight = useRef(false)
  const displayedScore = useRef<OutfitScore | null>(null)
  const recommendationSubject = useRef<RecommendationSubject | null>(null)
  const lastRecommendation = useRef("")

  const [detections, setDetections] = useState<Detection[]>([])
  const [score, setScore] = useState<OutfitScore>({
    overall: 0,
    colorHarmony: 0,
    compatibility: 0,
    lighting: 0,
    verdict: "Scanning",
  })
  const [fitContext, setFitContext] = useState("Position full outfit in frame")
  const [recommendation, setRecommendation] = useState("")
  const [showRecommendation, setShowRecommendation] = useState(false)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [analysisError, setAnalysisError] = useState("")
  const [cameraMode, setCameraMode] = useState<CameraMode>("environment")
  const [isPhone, setIsPhone] = useState<boolean | null>(null)

  const [entered, setEntered] = useState(false)
  const [activeTab, setActiveTab] = useState<(typeof tabs)[number]>("home")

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

  const applyAnalysisResult = useCallback((result: AnalyzeResponse, boxes: Detection[]) => {
    currentDetections.current = boxes
    if (!boxes.length) renderBoxes.current = []
    if (!renderBoxes.current.length) renderBoxes.current = boxes
    analysisImageSize.current = result.image ?? null

    setDetections(boxes)
    setFitContext(result.fitContext)
    setAnalysisError("")

    if (result.score.overall <= 0) {
      displayedScore.current = null
      recommendationSubject.current = null
      lastRecommendation.current = ""
      setScore(result.score)
      setRecommendation("")
      setShowRecommendation(false)
      return
    }

    const subjectBox = boxes.find((box) => box.label === "person")
    if (!subjectBox) return

    const nextSubject = getRecommendationSubject(result, subjectBox)
    if (isNewRecommendationSubject(recommendationSubject.current, nextSubject) && result.recommendation !== lastRecommendation.current) {
      recommendationSubject.current = nextSubject
      lastRecommendation.current = result.recommendation
      setRecommendation(result.recommendation)
    }

    const previous = displayedScore.current
    if (!previous || Math.abs(result.score.overall - previous.overall) >= SCORE_UPDATE_THRESHOLD) {
      displayedScore.current = result.score
      setScore(result.score)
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
      const boxes = result.personDetected ? normalizeDetections(result) : []

      applyAnalysisResult(result, boxes)
    } catch {
      const localResult = ENABLE_LOCAL_ANALYZER ? analyzeCanvasLocally(captureCanvasRef.current, cameraMode) : null
      if (localResult) {
        const boxes = localResult.personDetected ? normalizeDetections(localResult) : []

        applyAnalysisResult(localResult, boxes)
      } else {
        currentDetections.current = []
        renderBoxes.current = []
        analysisImageSize.current = null
        displayedScore.current = null
        recommendationSubject.current = null
        lastRecommendation.current = ""
        setDetections([])
        setScore({
          overall: 0,
          colorHarmony: 0,
          compatibility: 0,
          lighting: 0,
          verdict: "Waiting for full outfit",
        })
        setFitContext("Position full outfit in frame")
        setAnalysisError("Analyzer is warming up. Keep the full outfit in frame.")
      }
    } finally {
      window.clearTimeout(timeout)
      requestInFlight.current = false
      setIsAnalyzing(false)
    }
  }, [applyAnalysisResult, cameraMode, captureFrame])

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

    const targets = currentDetections.current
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

      const label =
        box.label === "person"
          ? `${score.overall > 0 ? "Scoring outfit" : "Person detected"} ${Math.round(box.confidence * 100)}%`
          : box.label
      ctx.fillStyle = "rgba(0, 0, 0, 0.76)"
      ctx.fillRect(x, Math.max(0, y - 32), Math.max(178, label.length * 8 + 24), 32)
      ctx.fillStyle = "#e0f2fe"
      ctx.font = "600 14px Arial"
      ctx.fillText(label, x + 12, Math.max(20, y - 11))
    })

    renderBoxes.current = smoothBoxes
  }, [score.overall])

  useEffect(() => {
    const phone = isPhoneDevice()
    setIsPhone(phone)
    // On phone: use back camera (environment)
    // On desktop: use selfie camera (user)
    setCameraMode(phone ? "environment" : "user")
  }, [])

  useEffect(() => {
    if (!entered) return
    let stream: MediaStream | undefined
    let cancelled = false

    currentDetections.current = []
    renderBoxes.current = []
    analysisImageSize.current = null
    displayedScore.current = null
    recommendationSubject.current = null
    lastRecommendation.current = ""
    setDetections([])
    setScore({
      overall: 0,
      colorHarmony: 0,
      compatibility: 0,
      lighting: 0,
      verdict: "Scanning",
    })
    setRecommendation("")
    setShowRecommendation(false)
    setFitContext("Starting camera")
    setAnalysisError("")

    if (!navigator.mediaDevices?.getUserMedia) {
      setFitContext("Camera permission needed")
      setAnalysisError("Open this page on localhost or HTTPS so the browser can use the camera.")
      return
    }

    const preferredConstraints: MediaStreamConstraints = {
      video: {
        facingMode: { ideal: cameraMode },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    }
    const fallbackConstraints: MediaStreamConstraints = {
      video: {
        width: { ideal: 1280 },
        height: { ideal: 720 },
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
        
        setFitContext("Camera permission needed")
        setAnalysisError(`${message}\n\n${details}`)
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
                    setActiveTab(tab)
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

        <div ref={landingScrollerRef} onScroll={syncActiveTab} className="relative z-10 h-full snap-y snap-mandatory overflow-y-scroll">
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
                <h1 className="mb-6 text-4xl font-bold md:text-6xl">From Class Project to Your Outfit Assistant</h1>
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
              disabled={isCameraModeDisabled(mode.value, isPhone)}
              title={isCameraModeDisabled(mode.value, isPhone) ? (isPhone ? "Selfie camera is blocked on phone devices" : "Back camera is blocked on computer devices") : mode.label}
              onClick={() => {
                if (!isCameraModeDisabled(mode.value, isPhone)) setCameraMode(mode.value)
              }}
              className={`flex items-center justify-center gap-2 rounded-full px-3 py-2 text-sm font-semibold transition ${
                cameraMode === mode.value
                  ? "bg-sky-400 text-black"
                  : isCameraModeDisabled(mode.value, isPhone)
                    ? "cursor-not-allowed text-white/35"
                    : "text-white/75 hover:bg-white/10 hover:text-white"
              }`}
            >
              <Camera size={15} />
              {mode.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <span className="rounded-full bg-white/12 px-3 py-1 text-sm">
            {score.overall > 0 ? "Full outfit detected" : detections.length ? "Person detected" : score.verdict === "Show top and bottom" ? "Show top and bottom" : "Waiting for full outfit"}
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
            disabled={!recommendation}
            onClick={() => setShowRecommendation((current) => !current)}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sky-400 text-black transition hover:bg-sky-300 disabled:cursor-not-allowed disabled:bg-white/20 disabled:text-white/40"
          >
            <HelpCircle size={22} />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <ScoreMeter label="Color harmony" value={score.colorHarmony} />
          <ScoreMeter label="Item compatibility" value={score.compatibility} />
          <ScoreMeter label="Lighting" value={score.lighting} />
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
