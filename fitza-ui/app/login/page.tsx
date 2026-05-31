"use client"

import { signIn } from "next-auth/react"
import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"

type Challenge = { a: number; op: "+" | "-" | "×"; b: number; answer: number }

function makeChallenge(): Challenge {
  const ops = ["+", "-", "×"] as const
  const op = ops[Math.floor(Math.random() * ops.length)]
  let a: number, b: number, answer: number
  if (op === "+") {
    a = Math.floor(Math.random() * 15) + 2
    b = Math.floor(Math.random() * 15) + 2
    answer = a + b
  } else if (op === "-") {
    a = Math.floor(Math.random() * 15) + 8
    b = Math.floor(Math.random() * (a - 1)) + 1
    answer = a - b
  } else {
    a = Math.floor(Math.random() * 9) + 2
    b = Math.floor(Math.random() * 9) + 2
    answer = a * b
  }
  return { a, op, b, answer }
}

export default function LoginPage() {
  const router = useRouter()
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)

  const [challenge, setChallenge] = useState<Challenge | null>(null)
  const [captchaInput, setCaptchaInput] = useState("")
  const [captchaError, setCaptchaError] = useState("")
  const [captchaSolved, setCaptchaSolved] = useState(false)

  useEffect(() => { setChallenge(makeChallenge()) }, [])

  const refreshChallenge = useCallback(() => {
    setChallenge(makeChallenge())
    setCaptchaInput("")
    setCaptchaError("")
    setCaptchaSolved(false)
  }, [])

  function handleCaptchaChange(val: string) {
    if (!challenge) return
    setCaptchaInput(val)
    setCaptchaError("")
    setCaptchaSolved(val.trim() === String(challenge.answer))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()

    if (!challenge || !captchaSolved) {
      if (!captchaInput.trim()) {
        setCaptchaError("Please solve the challenge.")
      } else {
        setCaptchaError("Incorrect answer. Try again.")
        refreshChallenge()
      }
      return
    }

    setLoading(true)
    setError("")

    const result = await signIn("credentials", {
      username,
      password,
      redirect: false,
    })

    if (result?.error) {
      setError("Incorrect username or password.")
      setLoading(false)
      refreshChallenge()
    } else {
      router.push("/")
    }
  }

  return (
    <main className="relative min-h-screen flex items-center justify-center bg-black overflow-hidden">
      <video autoPlay loop muted playsInline className="absolute inset-0 h-full w-full object-cover opacity-40">
        <source src="/fashion.mp4" type="video/mp4" />
      </video>
      <div className="absolute inset-0 bg-black/50" />

      <div className="relative z-10 w-full max-w-sm px-4">
        <p className="mb-8 text-center text-2xl font-bold tracking-wide text-white">FITZA AI</p>
        <div className="rounded-2xl border border-white/15 bg-[#0a0a0a]/90 p-8 shadow-2xl backdrop-blur-sm">
          <h2 className="mb-1 text-lg font-bold text-white">Sign in</h2>
          <p className="mb-6 text-sm text-white/50">Enter your credentials to continue.</p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-white/50">
                Username
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-white/5 px-4 py-3 text-sm text-white placeholder-white/30 outline-none focus:border-sky-400/50 focus:ring-1 focus:ring-sky-400/30"
                placeholder="Enter username"
                autoComplete="username"
                autoFocus
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-white/50">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-white/15 bg-white/5 px-4 py-3 text-sm text-white placeholder-white/30 outline-none focus:border-sky-400/50 focus:ring-1 focus:ring-sky-400/30"
                placeholder="Enter password"
                autoComplete="current-password"
              />
            </div>

            {/* Human challenge */}
            <div
              className={`rounded-lg border px-4 py-3 transition ${
                captchaError
                  ? "border-red-500/60 bg-red-500/10"
                  : captchaSolved
                  ? "border-sky-400/50 bg-sky-400/10"
                  : "border-white/15 bg-white/5"
              }`}
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-white/50">
                  Verify you&rsquo;re human
                </span>
                <button
                  type="button"
                  onClick={refreshChallenge}
                  className="text-xs text-white/30 hover:text-white/60 transition"
                  title="New challenge"
                >
                  ↻ refresh
                </button>
              </div>

              <div className="flex items-center gap-3">
                <span className="flex-shrink-0 rounded-md bg-white/10 px-3 py-2 font-mono text-sm font-bold text-white tracking-widest">
                  {challenge ? `${challenge.a} ${challenge.op} ${challenge.b} =` : "…"}
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  value={captchaInput}
                  onChange={(e) => handleCaptchaChange(e.target.value)}
                  placeholder="?"
                  className={`w-20 rounded-md border bg-white/5 px-3 py-2 text-center font-mono text-sm text-white placeholder-white/30 outline-none focus:ring-1 transition ${
                    captchaSolved
                      ? "border-sky-400/60 focus:border-sky-400 focus:ring-sky-400/30"
                      : captchaError
                      ? "border-red-400/60 focus:border-red-400 focus:ring-red-400/30"
                      : "border-white/15 focus:border-sky-400/50 focus:ring-sky-400/30"
                  }`}
                />
                {captchaSolved && (
                  <span className="text-sky-400 text-lg">✓</span>
                )}
              </div>
            </div>
            {captchaError && <p className="text-sm text-red-400">{captchaError}</p>}

            {error && <p className="text-sm text-red-400">{error}</p>}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-full bg-sky-400 py-3 font-semibold text-black transition hover:bg-sky-300 disabled:opacity-50"
            >
              {loading ? "Signing in…" : "Sign In"}
            </button>
          </form>

          <div className="mt-5 text-center">
            <p className="text-sm text-white/40">
              No account?{" "}
              <Link
                href="/"
                className="text-white/60 underline underline-offset-2 transition hover:text-white"
              >
                Continue as Guest
              </Link>
              <span className="block mt-1 text-xs text-white/25">3 free scans · extension access</span>
            </p>
          </div>
        </div>
      </div>
    </main>
  )
}
