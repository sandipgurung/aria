import { createHash } from "node:crypto"
import { Ratelimit } from "@upstash/ratelimit"
import { Redis } from "@upstash/redis"

let minuteLimiter: Ratelimit | undefined
let dailyLimiter: Ratelimit | undefined

function rateLimitUnavailable() {
  return Response.json({ error: "AI service is temporarily unavailable." }, { status: 503 })
}

function getClientIdentifier(request: Request) {
  const forwardedFor =
    request.headers.get("x-vercel-forwarded-for") ??
    request.headers.get("x-forwarded-for")
  const ip = forwardedFor?.split(",")[0]?.trim()

  if (!ip && process.env.NODE_ENV === "production") return null

  return createHash("sha256")
    .update(ip || "local-development")
    .digest("hex")
}

function getLimiters() {
  if (!minuteLimiter || !dailyLimiter) {
    const redis = Redis.fromEnv()
    minuteLimiter = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(10, "1 m"),
      prefix: "aria:ai:minute",
      timeout: 2000,
    })
    dailyLimiter = new Ratelimit({
      redis,
      limiter: Ratelimit.fixedWindow(100, "1 d"),
      prefix: "aria:ai:daily",
      timeout: 2000,
    })
  }

  return [minuteLimiter, dailyLimiter] as const
}

export async function enforceAiRateLimit(request: Request): Promise<Response | null> {
  if (process.env.NODE_ENV !== "production") return null

  const identifier = getClientIdentifier(request)
  if (!identifier || !process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
    return rateLimitUnavailable()
  }

  try {
    const results = await Promise.all(
      getLimiters().map((limiter) => limiter.limit(identifier)),
    )

    if (results.some((result) => result.reason === "timeout")) {
      return rateLimitUnavailable()
    }

    const blocked = results.find((result) => !result.success)
    if (!blocked) return null

    return Response.json(
      { error: "Too many AI requests. Please try again later." },
      {
        status: 429,
        headers: {
          "Retry-After": String(Math.max(1, Math.ceil((blocked.reset - Date.now()) / 1000))),
        },
      },
    )
  } catch {
    console.error("[Aria] Rate-limit service unavailable; rejecting AI request.")
    return rateLimitUnavailable()
  }
}
