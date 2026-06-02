import { NextRequest, NextResponse } from "next/server"

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const lat = searchParams.get("lat")
  const lon = searchParams.get("lon")

  if (!lat || !lon || isNaN(parseFloat(lat)) || isNaN(parseFloat(lon))) {
    return NextResponse.json({ error: "lat and lon must be valid numbers" }, { status: 400 })
  }

  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json&zoom=10`,
      {
        headers: { "User-Agent": "FitzaAI/1.0 (outfit-analyzer; contact: teambuilder808@gmail.com)" },
        signal: AbortSignal.timeout(6000),
        cache: "no-store",
      },
    )
    const data = await res.json()
    const city = data.address?.city || data.address?.town || data.address?.village || data.address?.county || ""
    const country = data.address?.country ?? ""
    return NextResponse.json({ city, country })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 502 })
  }
}
