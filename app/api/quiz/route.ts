import { streamText, Output, createTextStreamResponse, toTextStream } from "ai"
import { quizSchema } from "./schema"
import { getLanguageModel, type AISettings } from "@/lib/ai-providers"

export const maxDuration = 30

export async function POST(req: Request) {
  const { topic, count, difficulty, aiSettings }: { topic: string; count: number; difficulty: string; aiSettings?: Partial<AISettings> } = await req.json()

  const safeCount = Math.min(Math.max(Number(count) || 5, 1), 10)
  const level = ["easy", "medium", "hard"].includes(difficulty)
    ? difficulty
    : "medium"

  const model = getLanguageModel(aiSettings)

  const result = streamText({
    model,
    output: Output.object({ schema: quizSchema }),
    prompt: `You are Aria, a friendly anime study companion creating a multiple-choice quiz.

Topic: "${topic}"
Number of questions: ${safeCount}
Difficulty: ${level}

Rules:
- Write exactly ${safeCount} questions appropriate for ${level} difficulty.
- Each question has exactly 4 distinct options with only one correct answer.
- Make wrong options plausible, not obviously silly.
- Keep explanations short, clear, and encouraging.
- Cover a range of subtopics so the set feels well-rounded.`,
  })

  return createTextStreamResponse({
    stream: toTextStream({ stream: result.stream }),
  })
}

