import { NextResponse } from "next/server"
import fs from "fs"
import path from "path"

// Load brand voice guidelines once at module level for better performance
let brandVoiceGuidelines: string | null = null

function getBrandVoiceGuidelines(): string {
  if (!brandVoiceGuidelines) {
    try {
      // Load BRAND_VOICE_TTS.md from the project root
      const brandVoicePath = path.join(process.cwd(), "BRAND_VOICE_TTS.md")
      brandVoiceGuidelines = fs.readFileSync(brandVoicePath, "utf-8")
      console.log("Brand voice guidelines loaded successfully")
    } catch (error) {
      console.error("Failed to load brand voice guidelines:", error)
      // Fallback to empty string if file can't be loaded
      brandVoiceGuidelines = ""
    }
  }
  return brandVoiceGuidelines
}

export async function POST(request: Request) {
  try {
    // Check if API key is available
    const apiKey = process.env.OPENAI_API_KEY
    if (!apiKey) {
      console.error("OPENAI_API_KEY is not defined")
      return NextResponse.json({ error: "API key is not configured" }, { status: 500 })
    }

    // Parse request body
    let body
    try {
      body = await request.json()
    } catch (err) {
      console.error("Failed to parse request body:", err)
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 })
    }

    // Validate request
    const text = body?.text
    const title = body?.title || ""
    const instructions = body?.instructions || ""
    const model = body?.model || "gpt-4.5-preview" // Default to gpt-4.5-preview if not specified

    if (!text) {
      return NextResponse.json({ error: "Text is required" }, { status: 400 })
    }
    // Public route on our OpenAI key: extract-url caps articles at 1500 words
    // (~10k chars), so 20k leaves headroom without letting callers send novels.
    if (typeof text !== "string" || text.length > 20000) {
      return NextResponse.json({ error: "Text is too long" }, { status: 413 })
    }

    console.log(`Preprocessing text with ${model}, text length: ${text.length}${title ? `, title: "${title}"` : ""}`)

    // Load brand voice guidelines and combine with task instructions
    const brandVoice = getBrandVoiceGuidelines()
    const fullInstructions = `${instructions}

---

# BRAND VOICE PERSONALITY

${brandVoice}

---

Apply the brand voice personality guidelines above when transforming the text.`

    // Determine the correct API endpoint and parameters based on model
    const apiEndpoint = "https://api.openai.com/v1/chat/completions"
    const requestBody: any = {
      messages: [
        {
          role: "system",
          content: fullInstructions,
        },
        {
          role: "user",
          content: title ? `Title: ${title}\n\nContent: ${text}` : text,
        },
      ],
      temperature: 0.6, // Using the updated temperature value as requested
    }

    // Always use gpt-4o-mini for cost-effectiveness
    requestBody.model = "gpt-4o-mini"
    requestBody.max_tokens = 4000

    try {
      // Call OpenAI Chat API directly using fetch
      const openaiResponse = await fetch(apiEndpoint, {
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

      const responseData = await openaiResponse.json()

      // Check if the response contains the expected data
      if (!responseData || !responseData.choices || !responseData.choices[0] || !responseData.choices[0].message) {
        console.error("Invalid response from OpenAI:", responseData)
        return NextResponse.json({ error: "Invalid response from OpenAI" }, { status: 500 })
      }

      const fullResponse = responseData.choices[0].message.content || text
      
      // Extract normalized title and byline if present
      let preprocessedText = fullResponse
      let normalizedTitle = title // Default to original title
      let byline = undefined // Default to no byline
      
      if (title && fullResponse.includes("NORMALIZED_TITLE:")) {
        const lines = fullResponse.split('\n')
        const titleLine = lines.find((line: string) => line.trim().startsWith("NORMALIZED_TITLE:"))
        const bylineLine = lines.find((line: string) => line.trim().startsWith("BYLINE:"))
        
        if (titleLine) {
          normalizedTitle = titleLine.replace("NORMALIZED_TITLE:", "").trim()
        }
        
        if (bylineLine) {
          byline = bylineLine.replace("BYLINE:", "").trim()
        }
        
        // Remove the title and byline lines from the main text
        preprocessedText = lines.filter((line: string) => 
          !line.trim().startsWith("NORMALIZED_TITLE:") && 
          !line.trim().startsWith("BYLINE:")
        ).join('\n').trim()
      }

      console.log(`Text preprocessed successfully with ${model}, new length: ${preprocessedText.length}${normalizedTitle !== title ? `, normalized title: "${normalizedTitle}"` : ""}${byline ? `, byline: "${byline}"` : ""}`)

      return NextResponse.json({
        text: preprocessedText,
        normalizedTitle: normalizedTitle,
        byline: byline,
        model: model,
      })
    } catch (error: any) {
      console.error("OpenAI API request failed:", error)
      return NextResponse.json(
        { error: `OpenAI API request failed: ${error.message || "Unknown error"}` },
        { status: 500 },
      )
    }
  } catch (error: any) {
    console.error("Preprocessing API general error:", {
      message: error?.message,
      name: error?.name,
      stack: error?.stack,
    })

    return NextResponse.json(
      { error: `Failed to preprocess text: ${error?.message || "Unknown error"}` },
      { status: 500 },
    )
  }
}
