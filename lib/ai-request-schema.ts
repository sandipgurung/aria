import { z } from "zod"

export const aiSettingsRequestSchema = z.object({
  provider: z.enum(["gemini", "ollama"]).optional(),
  geminiModel: z.string().max(100).optional(),
  ollamaModel: z.string().max(100).optional(),
  ollamaUrl: z.string().max(2048).optional(),
})
