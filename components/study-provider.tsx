"use client"

import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react"
import { DEFAULT_AI_SETTINGS, type AISettings } from "@/lib/ai-providers"

export type StudyStats = {
  focusMinutes: number
  sessionsCompleted: number
  quizzesTaken: number
  questionsAnswered: number
  correctAnswers: number
  streak: number
}

type StudyContextValue = {
  stats: StudyStats
  addFocusMinutes: (mins: number) => void
  completeSession: () => void
  recordQuiz: (correct: number, total: number) => void
  aiSettings: AISettings
  updateAiSettings: (settings: Partial<AISettings>) => void
}

const defaultStats: StudyStats = {
  focusMinutes: 0,
  sessionsCompleted: 0,
  quizzesTaken: 0,
  questionsAnswered: 0,
  correctAnswers: 0,
  streak: 1,
}

const StudyContext = createContext<StudyContextValue | null>(null)

export function StudyProvider({ children }: { children: ReactNode }) {
  const [stats, setStats] = useState<StudyStats>(defaultStats)
  const [aiSettings, setAiSettings] = useState<AISettings>(DEFAULT_AI_SETTINGS)

  useEffect(() => {
    try {
      const saved = localStorage.getItem("aria_ai_settings")
      if (saved) {
        const parsed = JSON.parse(saved)
        setAiSettings((prev) => ({
          ...prev,
          ...parsed,
          ...(process.env.NODE_ENV === "production" ? { provider: "gemini" } : {}),
        }))
      }
    } catch {}
  }, [])

  const updateAiSettings = useCallback((newSettings: Partial<AISettings>) => {
    setAiSettings((prev) => {
      const updated = { ...prev, ...newSettings }
      try {
        localStorage.setItem("aria_ai_settings", JSON.stringify(updated))
      } catch {}
      return updated
    })
  }, [])

  const addFocusMinutes = useCallback((mins: number) => {
    setStats((s) => ({ ...s, focusMinutes: s.focusMinutes + mins }))
  }, [])

  const completeSession = useCallback(() => {
    setStats((s) => ({ ...s, sessionsCompleted: s.sessionsCompleted + 1 }))
  }, [])

  const recordQuiz = useCallback((correct: number, total: number) => {
    setStats((s) => ({
      ...s,
      quizzesTaken: s.quizzesTaken + 1,
      questionsAnswered: s.questionsAnswered + total,
      correctAnswers: s.correctAnswers + correct,
    }))
  }, [])

  return (
    <StudyContext.Provider
      value={{
        stats,
        addFocusMinutes,
        completeSession,
        recordQuiz,
        aiSettings,
        updateAiSettings,
      }}
    >
      {children}
    </StudyContext.Provider>
  )
}

export function useStudy() {
  const ctx = useContext(StudyContext)
  if (!ctx) throw new Error("useStudy must be used within StudyProvider")
  return ctx
}

