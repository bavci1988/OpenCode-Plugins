import { mkdir, readFile, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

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
    locale: {
      input: object({ locale: text }),
      output: object({}),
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

export async function collect() {
  const providers = await Promise.all([
    load("OpenAI", openai),
    load("Claude", claude),
    load("Google", google),
  ])
  return {
    checked: Date.now(),
    providers: providers.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, "en")),
  }
}

// Coalesce simultaneous requests across windows and project folders.
const cache = (globalThis.__providerQuotaV3 ??= { until: 0 })
function status() {
  if (Date.now() >= cache.until) {
    cache.until = Date.now() + 60000
    cache.pending = collect()
  }
  return cache.pending
}

const here = dirname(fileURLToPath(import.meta.url))
const languages = ["de", "en", "es", "fr", "it", "ja", "nl", "pl", "zh"]
export function language(value) {
  const code = String(value || "").toLowerCase().replace("_", "-").split(/[-.]/)[0]
  return languages.includes(code) ? code : ""
}

// The desktop GUI reports its language so /quota in other clients matches it.
const settings = join(homedir(), ".cache", "opencode-provider-quota.json")
async function savedLanguage() {
  try { return language(JSON.parse(await readFile(settings, "utf8")).locale) } catch { return "" }
}
async function saveLanguage({ locale }) {
  const code = language(locale)
  if (code && code !== await savedLanguage()) {
    await mkdir(dirname(settings), { recursive: true })
    await writeFile(settings, JSON.stringify({ locale: code }) + "\n")
  }
  return {}
}

async function rows(snapshot, lang) {
  const code = language(lang) || "en"
  const read = async c => JSON.parse(await readFile(join(here, "gui", "locales", `${c}.json`), "utf8"))
  const words = { ...await read("en"), ...await read(code) }
  const t = (key, n = "") => String(words[key] ?? key).replace("{{n}}", n)
  const locale = code === "zh" ? "zh-CN" : code
  const number = n => new Intl.NumberFormat(locale).format(n)
  const percent = n => new Intl.NumberFormat(locale, { style: "percent" }).format(n / 100)
  const date = (n, style) => new Intl.DateTimeFormat(locale, style).format(n)
  const short = { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }
  function window(label) {
    if (label === "limit") return t("limit")
    const match = /^(\d+(?:\.\d+)?)(h|d)$/.exec(label)
    return match ? t(match[2], number(Number(match[1]))) : label
  }
  const list = []
  for (const p of snapshot.providers) {
    if (p.error) { list.push([p.name, "", t(p.error), ""]); continue }
    for (const w of p.windows) {
      // Claude model limits arrive as "Fable 7d"; show them as "Claude Fable".
      const model = p.name === "Claude" && /^(.+) (\d+(?:\.\d+)?[hd])$/.exec(w.label)
      list.push([model ? `${p.name} ${model[1]}` : p.name, window(model ? model[2] : w.label),
        percent(w.left), w.reset ? date(w.reset, short) : "–"])
    }
  }
  const checked = t("chat.checked", date(snapshot.checked, { dateStyle: "short", timeStyle: "short" }))
  const head = [t("chat.provider"), t("chat.window"), t("chat.left"), t("chat.reset")]
  return { t, list, head, title: t("chat.title"), checked }
}

// Aligned plain-text table for terminals.
export async function table(snapshot, lang) {
  const { t, list, head, title, checked } = await rows(snapshot, lang)
  if (!list.length) return `${title} · ${checked}\n\n${t("chat.none")}\n`
  const width = s => Array.from(s).reduce((n, c) => n + (/[\u1100-\uffff]/.test(c) ? 2 : 1), 0)
  const sizes = head.map((_, i) => Math.max(...[head, ...list].map(r => width(r[i]))))
  const pad = (s, i) => i === 2 ? " ".repeat(sizes[i] - width(s)) + s : s + " ".repeat(sizes[i] - width(s))
  const line = r => r.map(pad).join("  ").trimEnd()
  return [`${title} · ${checked}`, "", line(head), sizes.map(n => "─".repeat(n)).join("  "),
    ...list.map(line)].join("\n") + "\n"
}

// Markdown table for the chat transcript.
export async function markdown(snapshot, lang) {
  const { t, list, head, title, checked } = await rows(snapshot, lang)
  if (!list.length) return `**${title}** · ${checked}\n\n${t("chat.none")}`
  const cell = s => s.replace(/\|/g, "\\|") || " "
  const line = r => `| ${r.map(cell).join(" | ")} |`
  return [`**${title}** · ${checked}`, "", line(head), "|---|---|---:|---|", ...list.map(line)].join("\n")
}

// Short lines for a phone notification, where columns do not align.
export async function notice(snapshot, lang) {
  const { t, list, title, checked } = await rows(snapshot, lang)
  const body = list.map(([name, span, left, reset]) =>
    span ? `${name} ${span}: ${left}${reset !== "–" ? ` · ${t("chat.reset")} ${reset}` : ""}` : `${name}: ${left}`)
  return { title: `${title} · ${checked}`, body: (body.length ? body : [t("chat.none")]).join("\n") }
}

export default {
  id: "provider-quota",
  async setup(ctx) {
    await ctx.rpc.register(contract, { status, locale: saveLanguage })
    await ctx.command.transform(editor => {
      editor.add({
        name: "quota",
        description: "Show remaining provider quotas in this chat",
        execute: async ({ sessionID, prompt }) => {
          const lang = language(prompt?.text?.trim()) || await savedLanguage()
            || language(process.env.LC_ALL || process.env.LANG) || "en"
          // Plugins cannot write to the transcript directly, so the session's model repeats the table.
          const text = await markdown(await status(), lang)
          await ctx.session.synthetic({
            sessionID, description: "/quota",
            text: "The user ran /quota. Reply with exactly the following Markdown, unchanged, "
              + "and nothing else. Do not call tools.\n\n" + text,
          })
        },
      })
    })
  },
}
