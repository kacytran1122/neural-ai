import { NextRequest, NextResponse } from "next/server"

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const lat = searchParams.get("lat")
  const lon = searchParams.get("lon")

  if (!lat || !lon || isNaN(parseFloat(lat)) || isNaN(parseFloat(lon))) {
    return NextResponse.json({ error: "lat and lon must be valid numbers" }, { status: 400 })
  }

  const apiKey = process.env.OPENWEATHER_API_KEY
  if (!apiKey) {
    return NextResponse.json({
      temp: null, description: "Weather unavailable", rainPercent: null,
      icon: "01d", city: "Unknown", configured: false,
    })
  }

  try {
    const url = `https://api.openweathermap.org/data/2.5/forecast?lat=${lat}&lon=${lon}&cnt=2&units=metric&appid=${apiKey}`
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), cache: "no-store" })
    const body = await res.json()

    if (!res.ok) {
      const reason = res.status === 401 ? "API key not yet active" : (body.message || `Weather API error (${res.status})`)
      return NextResponse.json({ temp: null, description: reason, rainPercent: null, icon: "01d", city: "", configured: true, available: false })
    }

    const item = body.list?.[0]
    return NextResponse.json({
      temp: item ? Math.round(item.main.temp) : null,
      description: item?.weather?.[0]?.description ?? "",
      rainPercent: item ? Math.round((item.pop ?? 0) * 100) : null,
      icon: item?.weather?.[0]?.icon ?? "01d",
      city: body.city?.name ?? "",
      configured: true,
      available: true,
    })
  } catch (err) {
    return NextResponse.json({
      temp: null, description: (err as Error).message, rainPercent: null,
      icon: "01d", city: "", configured: true, available: false,
    })
  }
}
