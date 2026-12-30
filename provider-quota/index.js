import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

const object = properties => ({
  type: "object", properties, required: Object.keys(properties), additionalProperties: false,
})
const text = { type: "string" }
const contract = {
  id: "provider-quota",
  methods: {
    status: {
      input: object({}),
      output: object({
        checked: { type: "number" },
        providers: { type: "array", items: object({
          name: text, error: text,
          windows: { type: "array", items: object({
            label: text, left: { type: "number" }, reset: { type: "number" },
          }) },
        }) },
      }),
    },
  },
  events: {},
}

async function local(path) {
  return JSON.parse(await readFile(join(homedir(), path), "utf8"))
}

async function request(url, token, headers = {}, body) {
  if (!token) throw new Error("login")
  const res = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { ...headers, Authorization: `Bearer ${token}` },
    body: body && JSON.stringify(body),
    redirect: "error", signal: AbortSignal.timeout(9000),
  })
  if (!res.ok) throw new Error(String(res.status))
  return res.json()
}

function quota(label, used, reset) {
  if (!Number.isFinite(used)) return null
  const left = Math.max(0, Math.min(100, Math.round(100 - used)))
  return { label, left, reset: Number.isFinite(reset) ? reset : 0 }
}

async function openai() {
  const t = (await local(".codex/auth.json")).tokens
  const data = await request("https://chatgpt.com/backend-api/wham/usage", t?.access_token,
    t?.account_id ? { "ChatGPT-Account-Id": t.account_id } : {})
  return [data.rate_limit?.primary_window, data.rate_limit?.secondary_window].map(w => {
    const seconds = w?.limit_window_seconds
    const label = seconds === 604800 ? "7d" : seconds ? `${seconds / 3600}h` : "limit"
    return quota(label, w?.used_percent, w?.reset_at * 1000)
  })
}

async function claude() {
  const t = (await local(".claude/.credentials.json")).claudeAiOauth
  const data = await request("https://api.anthropic.com/api/oauth/usage", t?.accessToken,
    { "anthropic-beta": "oauth-2025-04-20" })
  const limits = Array.isArray(data.limits) ? data.limits : []
  function general(label, kind, legacy) {
    const w = limits.find(item => item?.kind === kind)
    return quota(label, w?.percent ?? legacy?.utilization, Date.parse(w?.resets_at ?? legacy?.resets_at))
  }
  const models = new Map()
  function weekly(name, used, reset) {
    const value = quota(`${name} 7d`, used, Date.parse(reset))
    if (value) models.set(name.toLowerCase(), value)
  }
  for (const name of ["Fable", "Opus", "Sonnet"]) {
    const w = data[`seven_day_${name.toLowerCase()}`]
    weekly(name, w?.utilization, w?.resets_at)
  }
  for (const w of limits) {
    const name = w?.scope?.model?.display_name
    if (w?.kind === "weekly_scoped" && typeof name === "string" && name.trim())
      weekly(name.trim(), w.percent ?? w.percent_precise, w.resets_at)
  }
  return [general("5h", "session", data.five_hour), general("7d", "weekly_all", data.seven_day),
    ...Array.from(models.values()).sort(byLabel)]
}

const byLabel = (a, b) => a.label.localeCompare(b.label, "en", { sensitivity: "base", numeric: true })

async function google() {
  const t = await local(".gemini/oauth_creds.json")
  const project = process.env.GOOGLE_CLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT_ID
  const data = await request("https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota",
    t.access_token, { "Content-Type": "application/json" }, project ? { project } : {})
  return (data.buckets ?? []).filter(b => Number.isFinite(b.remainingFraction))
    .map(b => quota(String(b.modelId || "Gemini").slice(0, 40),
      (1 - b.remainingFraction) * 100, Date.parse(b.resetTime)))
    .sort(byLabel)
}

async function load(name, read) {
  try {
    const windows = (await read()).filter(Boolean)
    return { name, windows, error: windows.length ? "" : "empty" }
  } catch (e) {
    if (e.code === "ENOENT" || ["login", "401"].includes(e.message)) return null
    const error = e.message === "429" ? "retry" : e.message === "403" ? "denied" : "failed"
    return { name, error, windows: [] }
  }
}

// Coalesce simultaneous requests across windows and project folders.
const cache = (globalThis.__providerQuotaV3 ??= { until: 0 })
function status() {
  if (Date.now() >= cache.until) {
    cache.until = Date.now() + 60000
    cache.pending = Promise.all([
      load("OpenAI", openai),
      load("Claude", claude),
      load("Google", google),
    ]).then(providers => ({
      checked: Date.now(),
      providers: providers.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, "en")),
    }))
  }
  return cache.pending
}

export default {
  id: "provider-quota",
  async setup(ctx) {
    await ctx.rpc.register(contract, { status })
  },
}
