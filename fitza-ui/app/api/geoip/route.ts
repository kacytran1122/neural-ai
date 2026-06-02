import { NextResponse } from "next/server"

let cache: { lat: number | null; lon: number | null; city: string; country: string } | null = null
let cacheTime = 0
const CACHE_TTL = 3_600_000

export async function GET() {
  const now = Date.now()
  if (cache && now - cacheTime < CACHE_TTL) {
    return NextResponse.json(cache)
  }

  try {
    const res = await fetch("https://ipapi.co/json/", { signal: AbortSignal.timeout(8000), cache: "no-store" })
    if (!res.ok) return NextResponse.json({ lat: null, lon: null, city: "", country: "" })
    const body = await res.json()
    if (body.error) return NextResponse.json({ lat: null, lon: null, city: "", country: "" })
    const result = {
      lat: body.latitude ?? null,
      lon: body.longitude ?? null,
      city: body.city ?? "",
      country: body.country_name ?? "",
    }
    cache = result
    cacheTime = now
    return NextResponse.json(result)
  } catch {
    return NextResponse.json({ lat: null, lon: null, city: "", country: "" })
  }
}
