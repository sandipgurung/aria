import { streamText, Output, createTextStreamResponse, toTextStream } from "ai"
import { quizSchema } from "./schema"
import { getLanguageModel } from "@/lib/ai-providers"
import { enforceAiRateLimit } from "@/lib/ai-rate-limit"
import { aiSettingsRequestSchema } from "@/lib/ai-request-schema"
import { z } from "zod"

export const maxDuration = 30

const quizRequestSchema = z.object({
  topic: z.string().trim().min(1).max(300),
  count: z.coerce.number().int().min(1).max(10),
  difficulty: z.enum(["easy", "medium", "hard"]),
  aiSettings: aiSettingsRequestSchema.optional(),
}).passthrough()

export async function POST(req: Request) {
  const rateLimitResponse = await enforceAiRateLimit(req)
  if (rateLimitResponse) return rateLimitResponse

  const contentLength = Number(req.headers.get("content-length") || 0)
  if (contentLength > 8 * 1024) {
    return Response.json({ error: "Quiz request is too large." }, { status: 413 })
  }

  const parsedRequest = quizRequestSchema.safeParse(await req.json())
  if (!parsedRequest.success) {
    return Response.json({ error: "Invalid quiz request." }, { status: 400 })
  }

  const { topic, count, difficulty, aiSettings } = parsedRequest.data

  if (process.env.NODE_ENV === "production" && aiSettings?.provider === "ollama") {
    return Response.json({ error: "Ollama is unavailable on the hosted site." }, { status: 400 })
  }

  const model = getLanguageModel(aiSettings)

  const result = streamText({
    model,
    maxOutputTokens: 2500,
    output: Output.object({ schema: quizSchema }),
    prompt: `You are Aria, a friendly anime study companion creating a multiple-choice quiz.

Topic: "${topic}"
Number of questions: ${count}
Difficulty: ${difficulty}

Rules:
- Write exactly ${count} questions appropriate for ${difficulty} difficulty.
- Each question has exactly 4 distinct options with only one correct answer.
- Make wrong options plausible, not obviously silly.
- Keep explanations short, clear, and encouraging.
- Cover a range of subtopics so the set feels well-rounded.`,
  })

  return createTextStreamResponse({
    stream: toTextStream({ stream: result.stream }),
  })
}

