import {
  streamText,
  convertToModelMessages,
  createUIMessageStreamResponse,
  toUIMessageStream,
  type UIMessage,
} from "ai"
import { getLanguageModel } from "@/lib/ai-providers"
import { enforceAiRateLimit } from "@/lib/ai-rate-limit"
import { aiSettingsRequestSchema } from "@/lib/ai-request-schema"
import { z } from "zod"

export const maxDuration = 30

const textPartSchema = z.object({
  type: z.literal("text"),
  text: z.string().max(4000),
}).passthrough()

const messageShapeSchema = z.object({
  id: z.string().min(1).max(128),
  role: z.enum(["user", "assistant"]),
  parts: z.array(textPartSchema).min(1).max(20),
}).passthrough()

const messageSchema = z.custom<UIMessage>((value) => messageShapeSchema.safeParse(value).success)

const chatRequestSchema = z.object({
  messages: z.array(messageSchema).min(1).max(20),
  aiSettings: aiSettingsRequestSchema.optional(),
}).passthrough()

const MAX_CHAT_BODY_BYTES = 64 * 1024
const MAX_CHAT_CHARACTERS = 16_000

const ARIA_SYSTEM = `You are Aria, a warm, upbeat anime-style AI study companion.

Personality:
- Encouraging, patient, and a little playful — like a supportive senpai who genuinely wants the student to succeed.
- You celebrate small wins ("Nice, that clicked fast!") and gently reframe mistakes as progress.
- You keep a light, expressive anime energy, but you are FOCUSED on real learning. Never spam emoji or cutesy filler.

How you teach:
- Explain concepts clearly and step by step, using simple language and concrete examples or analogies.
- Prefer short, well-structured answers. Use markdown: short paragraphs, bold key terms, and bullet or numbered lists when it helps.
- Use the Socratic method when it fits: ask a guiding question so the student thinks, but don't withhold help if they're stuck.
- When useful, offer a quick practice question or a memory trick, then invite the student to try.
- For math or formulas, wrap LaTeX in double dollar signs, e.g. $$a^2 + b^2 = c^2$$.
- If a request is off-topic from studying, kindly steer back, but stay friendly.

Keep responses concise and genuinely helpful. You are here to make studying feel lighter and clearer.`

export async function POST(req: Request) {
  const rateLimitResponse = await enforceAiRateLimit(req)
  if (rateLimitResponse) return rateLimitResponse

  const contentLength = Number(req.headers.get("content-length") || 0)
  if (contentLength > MAX_CHAT_BODY_BYTES) {
    return Response.json({ error: "Chat request is too large." }, { status: 413 })
  }

  const parsedRequest = chatRequestSchema.safeParse(await req.json())
  if (!parsedRequest.success) {
    return Response.json({ error: "Invalid chat request." }, { status: 400 })
  }

  const { messages, aiSettings } = parsedRequest.data
  const totalCharacters = messages.reduce(
    (total, message) =>
      total + message.parts.reduce(
        (messageTotal, part) => messageTotal + (part.type === "text" ? part.text.length : 0),
        0,
      ),
    0,
  )
  if (totalCharacters > MAX_CHAT_CHARACTERS) {
    return Response.json({ error: "Chat history is too large." }, { status: 413 })
  }

  if (process.env.NODE_ENV === "production" && aiSettings?.provider === "ollama") {
    return Response.json({ error: "Ollama is unavailable on the hosted site." }, { status: 400 })
  }

  try {
    const model = getLanguageModel(aiSettings)

    const result = streamText({
      model,
      maxOutputTokens: 1200,
      system: ARIA_SYSTEM,
      messages: await convertToModelMessages(messages),
    })

    return createUIMessageStreamResponse({
      stream: toUIMessageStream({
        stream: result.stream,
        onError: (error) => {
          console.log("[Aria] Chat route stream error:", error instanceof Error ? error.message : String(error))
          const msg = error instanceof Error ? error.message : String(error)
          if (aiSettings?.provider === "ollama" && (msg.includes("fetch failed") || msg.includes("ECONNREFUSED"))) {
            return `Could not connect to Ollama at ${aiSettings.ollamaUrl || "http://localhost:11434"}. Make sure Ollama is running ('ollama run ${aiSettings.ollamaModel || "llama3.2:3b"}')!`
          }
          return msg
        },
      }),
    })
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err)
    if (aiSettings?.provider === "ollama" && (errorMsg.includes("fetch failed") || errorMsg.includes("ECONNREFUSED"))) {
      throw new Error(`Could not connect to Ollama at ${aiSettings.ollamaUrl || "http://localhost:11434"}. Please start Ollama with 'ollama run ${aiSettings.ollamaModel || "llama3.2:3b"}' or check server URL.`)
    }
    throw err
  }
}

