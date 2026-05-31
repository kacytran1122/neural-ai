"use client"

import { signIn } from "next-auth/react"
import { useState } from "react"
import { useRouter } from "next/navigation"

export default function LoginPage() {
  const router = useRouter()
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const [isHuman, setIsHuman] = useState(false)
  const [humanError, setHumanError] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!isHuman) {
      setHumanError(true)
      return
    }
    setLoading(true)
    setError("")
    setHumanError(false)

    const result = await signIn("credentials", {
      username,
      password,
      redirect: false,
    })

    if (result?.error) {
      setError("Incorrect username or password.")
      setLoading(false)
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

            <label
              className={`flex cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 transition select-none ${
                humanError
                  ? "border-red-500/60 bg-red-500/10"
                  : isHuman
                  ? "border-sky-400/50 bg-sky-400/10"
                  : "border-white/15 bg-white/5 hover:border-white/30"
              }`}
            >
              <div
                className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border-2 transition ${
                  isHuman ? "border-sky-400 bg-sky-400" : humanError ? "border-red-400" : "border-white/40"
                }`}
              >
                {isHuman && (
                  <svg className="h-3 w-3 text-black" viewBox="0 0 12 12" fill="none">
                    <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </div>
              <input
                type="checkbox"
                className="sr-only"
                checked={isHuman}
                onChange={(e) => { setIsHuman(e.target.checked); setHumanError(false) }}
              />
              <span className="text-sm text-white/70">I am not a robot</span>
            </label>
            {humanError && <p className="text-sm text-red-400">Please confirm you are human.</p>}

            {error && <p className="text-sm text-red-400">{error}</p>}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-full bg-sky-400 py-3 font-semibold text-black transition hover:bg-sky-300 disabled:opacity-50"
            >
              {loading ? "Signing in…" : "Sign In"}
            </button>
          </form>
        </div>
      </div>
    </main>
  )
}
