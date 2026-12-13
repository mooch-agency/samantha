import { NextResponse } from "next/server"

// This route is public and spends our OpenAI key, so clamp what callers can ask for.
// 4096 chars is OpenAI's own per-request TTS limit; the client already chunks below it.
const MAX_TTS_CHARS = 4096
const ALLOWED_TTS_MODELS = new Set(["tts-1", "tts-1-hd", "gpt-4o-mini-tts"])

export async function POST(request: Request) {
  try {
    // Check if API key is available
    const apiKey = process.env.OPENAI_API_KEY
    if (!apiKey) {
      return NextResponse.json({ error: "API key is not configured" }, { status: 500 })
    }

    // Parse request body
    let body
    try {
      body = await request.json()
    } catch (err) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 })
    }

    // Validate request
    const text = body?.text
    const voice = body?.voice || "nova"
    const speed = body?.speed || 1.0
    const model = body?.model || "tts-1"

    if (!text) {
      return NextResponse.json({ error: "Text is required" }, { status: 400 })
    }

    return await generateSpeech(apiKey, text, voice, speed, model)
  } catch (error: any) {
    console.error("Server error:", error)
    return NextResponse.json({ error: `Server error: ${error.message || "Unknown error"}` }, { status: 500 })
  }
}

export async function GET(request: Request) {
  try {
    // Check if API key is available
    const apiKey = process.env.OPENAI_API_KEY
    if (!apiKey) {
      return NextResponse.json({ error: "API key is not configured" }, { status: 500 })
    }

    // Get query parameters
    const { searchParams } = new URL(request.url)
    const text = searchParams.get("text")
    const voice = searchParams.get("voice") || "nova"
    const speed = Number.parseFloat(searchParams.get("speed") || "1.0")
    const model = searchParams.get("model") || "tts-1"

    if (!text) {
      return NextResponse.json({ error: "Text is required" }, { status: 400 })
    }

    return await generateSpeech(apiKey, text, voice, speed, model)
  } catch (error: any) {
    console.error("Server error:", error)
    return NextResponse.json({ error: `Server error: ${error.message || "Unknown error"}` }, { status: 500 })
  }
}

async function generateSpeech(apiKey: string, text: string, voice: string, speed: number, model: string) {
  if (text.length > MAX_TTS_CHARS) {
    return NextResponse.json({ error: `Text must be ${MAX_TTS_CHARS} characters or fewer` }, { status: 413 })
  }
  if (!ALLOWED_TTS_MODELS.has(model)) model = "tts-1"
  console.log(
    `Calling OpenAI TTS API with model: ${model}, voice: ${voice}, speed: ${speed}, text length: ${text.length}`,
  )

  // Prepare the request body
  const requestBody: any = {
    model: model,
    voice: voice,
    input: text,
    speed: speed,
    response_format: "mp3", // Explicitly specify mp3 format
  }

  // Optional voice settings for fine-tuning
  requestBody.voice_settings = {
    stability: 0.5,
    similarity_boost: 0.8,
  }

  // Call OpenAI API directly using fetch
  try {
    const openaiResponse = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(requestBody),
    })

    if (!openaiResponse.ok) {
      const errorData = await openaiResponse.json().catch(() => ({}))
      console.error("OpenAI API error:", errorData)
      return NextResponse.json(
        { error: `OpenAI API error: ${errorData.error?.message || "Unknown error"}` },
        { status: openaiResponse.status },
      )
    }

    // Get the audio data as an ArrayBuffer
    const audioBuffer = await openaiResponse.arrayBuffer()
    console.log(`Successfully received audio data, size: ${audioBuffer.byteLength} bytes`)

    // Return the audio data with appropriate headers
    return new NextResponse(audioBuffer, {
      headers: {
        "Content-Type": "audio/mpeg",
        "Content-Length": audioBuffer.byteLength.toString(),
        "Content-Disposition": `attachment; filename="samantha-audio.mp3"`,
        "Cache-Control": "no-cache, no-store, must-revalidate",
        Pragma: "no-cache",
        Expires: "0",
      },
    })
  } catch (error: any) {
    console.error("OpenAI API request failed:", error)
    return NextResponse.json(
      { error: `OpenAI API request failed: ${error.message || "Unknown error"}` },
      { status: 500 },
    )
  }
}
