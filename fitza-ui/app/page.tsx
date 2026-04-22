"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { motion } from "framer-motion"

type Detection = {
  label: string
  confidence: number
  x: number
  y: number
  w: number
  h: number
}

export default function Page() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const currentDetections = useRef<Detection[]>([])
  const renderBoxes = useRef<Detection[]>([])

  const [detectedObject, setDetectedObject] = useState<Detection | null>(null)

  const [styleScore, setStyleScore] = useState("Calculating...")
  const [fitContext, setFitContext] = useState("Analyzing...")

  const [entered, setEntered] = useState(false)
  const [activeTab, setActiveTab] = useState("home")

  const homeRef = useRef<HTMLDivElement>(null)
  const featuresRef = useRef<HTMLDivElement>(null)
  const impactRef = useRef<HTMLDivElement>(null)

  /* CAMERA */
  useEffect(() => {
    if (!entered) return
    let stream: MediaStream

    navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } })
      .then(s => {
        stream = s
        if (videoRef.current) videoRef.current.srcObject = stream
      })

    return () => stream?.getTracks().forEach(track => track.stop())
  }, [entered])

  /* DETECTION SIMULATION */
  useEffect(() => {
    if (!entered) return
    const interval = setInterval(generateDetection, 1500)
    return () => clearInterval(interval)
  }, [entered])

  /* USER CONTEXT SIM */
  useEffect(() => {
    const interval = setInterval(() => {
      const scores = ["7.8 / 10", "8.5 / 10", "6.9 / 10", "9.1 / 10"]
      const contexts = ["Casual Day Out", "Streetwear Fit", "Minimalist Style", "Summer Look"]

      setStyleScore(scores[Math.random() * scores.length | 0])
      setFitContext(contexts[Math.random() * contexts.length | 0])
    }, 2000)

    return () => clearInterval(interval)
  }, [])

  const generateDetection = () => {
    if (!canvasRef.current) return
    const canvas = canvasRef.current

    const labels = ["shirt", "pants", "shoes", "jacket"]

    const w = Math.random() * 150 + 80
    const h = Math.random() * 150 + 80
    const x = Math.random() * (canvas.width - w)
    const y = Math.random() * (canvas.height - h)

    const d: Detection = {
      label: labels[Math.random() * labels.length | 0],
      confidence: Math.random(),
      x, y, w, h
    }

    currentDetections.current = [d]
    setDetectedObject(d)

    if (!renderBoxes.current.length) renderBoxes.current = [d]
  }

  const lerp = (a: number, b: number, t: number) => a + (b - a) * t

  useEffect(() => {
    let id: number
    const loop = () => {
      drawBox()
      id = requestAnimationFrame(loop)
    }
    loop()
    return () => cancelAnimationFrame(id)
  }, [])

  const drawBox = () => {
    if (!videoRef.current || !canvasRef.current) return
    const ctx = canvasRef.current.getContext("2d")
    if (!ctx) return

    const video = videoRef.current
    const canvas = canvasRef.current

    canvas.width = video.videoWidth || window.innerWidth
    canvas.height = video.videoHeight || window.innerHeight

    ctx.clearRect(0, 0, canvas.width, canvas.height)

    const target = currentDetections.current[0]
    if (!target) return

    const prev = renderBoxes.current[0] || target

    const smooth = {
      ...target,
      x: lerp(prev.x, target.x, 0.1),
      y: lerp(prev.y, target.y, 0.1),
      w: lerp(prev.w, target.w, 0.1),
      h: lerp(prev.h, target.h, 0.1)
    }

    ctx.strokeStyle = "#00AEEF"
    ctx.lineWidth = 3
    ctx.strokeRect(smooth.x, smooth.y, smooth.w, smooth.h)

    renderBoxes.current = [smooth]
  }

  const recommendation = useMemo(() => {
    if (!detectedObject) return "Scanning outfit..."

    const item = detectedObject.label

    if (item === "shirt") return "Try layering or adjusting color contrast"
    if (item === "pants") return "Consider better fit or proportion"
    if (item === "shoes") return "Shoes can elevate this look"
    if (item === "jacket") return "Layering adds depth to your outfit"

    return "Style looks balanced"
  }, [detectedObject])

  /* SCROLLSPY */
  useEffect(() => {
    const sections = [
      { id: "home", ref: homeRef },
      { id: "features", ref: featuresRef },
      { id: "impact", ref: impactRef }
    ]

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            const id = entry.target.getAttribute("data-section")
            if (id) setActiveTab(id)
          }
        })
      },
      {
        threshold: 0.3,
        rootMargin: "-20% 0px -40% 0px"
      }
    )

    sections.forEach(sec => sec.ref.current && observer.observe(sec.ref.current))
    return () => observer.disconnect()
  }, [])

  /* LANDING PAGE */
  if (!entered) {
    return (
      <div className="h-screen w-screen relative overflow-hidden text-white">

        <video autoPlay loop muted playsInline className="absolute inset-0 w-full h-full object-cover">
          <source src="/fashion.mp4" type="video/mp4" />
        </video>

        <div className="absolute inset-0 bg-black/50" />

        {/* NAV */}
        <div className="absolute top-0 left-0 right-0 z-20 flex justify-between items-center px-10 py-6">
          <h1 className="text-2xl font-semibold">FITZA AI</h1>

          <div className="hidden md:flex gap-10 text-sm relative">
            {["home", "features", "impact"].map(tab => (
              <div key={tab} className="relative">
                <button
                  onClick={() => {
                    const map = { home: homeRef, features: featuresRef, impact: impactRef }
                    map[tab as keyof typeof map]?.current?.scrollIntoView({ behavior: "smooth" })
                  }}
                  className={`pb-2 capitalize transition ${
                    activeTab === tab ? "text-blue-300" : "text-white/70"
                  }`}
                >
                  {tab}
                </button>

                {activeTab === tab && (
                  <motion.div
                    layoutId="underline"
                    className="absolute bottom-0 left-0 right-0 h-[2px] bg-blue-400"
                    transition={{ type: "spring", stiffness: 500, damping: 30 }}
                  />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* SCROLL SECTIONS */}
        <div className="relative z-10 h-full overflow-y-scroll snap-y snap-mandatory">

          {/* HOME */}
          <div ref={homeRef} data-section="home" className="h-screen flex items-center px-16 snap-start">
            <div>
              <h1 className="text-5xl font-bold mb-6">
                Scan Your Outfit. <br /> Dress With Confidence.
              </h1>

              <button
                onClick={() => setEntered(true)}
                className="bg-white/10 px-6 py-3 rounded-full"
              >
                Step into Fitza
              </button>
            </div>
          </div>

          {/* FEATURES */}
          <div ref={featuresRef} data-section="features" className="min-h-screen flex items-center px-16 snap-start">
            <div className="w-full max-w-6xl">

              <h1 className="text-6xl font-bold mb-6">How Fitza AI Thinks</h1>

              <p className="text-white/70 mb-16 max-w-2xl">
                A fashion intelligence loop that analyzes your outfit,
                evaluates style harmony, and delivers instant recommendations.
              </p>

              <div className="space-y-20">

                {[
                  ["Capture", "Scan or upload your outfit instantly."],
                  ["Detect", "AI identifies clothing items and colors."],
                  ["Analyze", "Evaluate color harmony and compatibility."],
                  ["Score", "Generate a confidence score."],
                  ["Recommend", "Get smart outfit improvements."]
                ].map(([title, desc], i) => (
                  <motion.div
                    key={i}
                    initial={{ opacity: 0, y: 60 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.1 }}
                  >
                    <h2 className="text-xl text-blue-300">{title}</h2>
                    <p className="text-white/70">{desc}</p>
                  </motion.div>
                ))}

              </div>
            </div>
          </div>

          {/* IMPACT */}
          <div ref={impactRef} data-section="impact" className="min-h-screen flex items-center px-16 snap-start">
            <div className="w-full max-w-6xl">

              <h1 className="text-6xl font-bold mb-6">
                From Uncertainty → Confidence
              </h1>

              <p className="text-white/70 mb-16 max-w-2xl">
                Fitza AI transforms outfit decisions into fast, confident choices.
              </p>

              <div className="grid md:grid-cols-3 gap-8">

                {[
                  ["Instant Feedback", "Get outfit ratings instantly."],
                  ["Time Saving", "Reduce outfit decisions to seconds."],
                  ["Confidence Boost", "Know your outfit works."],
                  ["Smart Styling", "Improve coordination and color."],
                  ["Less Stress", "Eliminate decision fatigue."],
                  ["Personalized", "AI adapts to your style."]
                ].map(([title, desc], i) => (
                  <motion.div
                    key={i}
                    initial={{ opacity: 0, scale: 0.9 }}
                    whileInView={{ opacity: 1, scale: 1 }}
                    transition={{ delay: i * 0.1 }}
                    className="p-6 rounded-2xl bg-white/10 backdrop-blur"
                  >
                    <h2 className="text-lg font-semibold">{title}</h2>
                    <p className="text-sm text-white/70">{desc}</p>
                  </motion.div>
                ))}

              </div>

            </div>
          </div>

        </div>
      </div>
    )
  }

  /* CAMERA UI */
  return (
    <div className="relative w-screen h-screen bg-black text-white">

      <video ref={videoRef} autoPlay playsInline className="absolute inset-0 w-full h-full object-cover" />
      <canvas ref={canvasRef} className="absolute inset-0" />

      {/* DETECTED */}
      <div className="absolute top-6 left-6 bg-black/50 p-4 rounded-xl">
        <h2 className="text-sm text-blue-300">Detected</h2>
        <p>{detectedObject?.label || "..."}</p>
      </div>

      {/* USERS */}
      <div className="absolute top-24 left-6 bg-black/50 p-4 rounded-xl">
        <h2 className="text-sm text-blue-300">Fit Context</h2>
        <p>{fitContext}</p>
        <p>{styleScore}</p>
      </div>

      {/* RECOMMENDATION */}
      <div className="absolute bottom-10 left-1/2 -translate-x-1/2 bg-white/10 px-6 py-4 rounded-xl backdrop-blur">
        {recommendation}
      </div>

    </div>
  )
}
