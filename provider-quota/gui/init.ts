import plugin from "@opencode/plugin"
import ui from "@opencode/ui"

type Limit = { label: string; left: number; reset: number }
type Provider = { name: string; error: string; windows: Limit[] }
type Snapshot = { checked: number; providers: Provider[] }

export default plugin.defineWindow(ctx => {
  const server = ctx.GetService("Server")
  const lang = ctx.GetService("I18n")
  const app = ctx.GetService("App")
  // Use the same desktop locale as the file-download plugin, even if the
  // translation service is still using its English fallback at startup.
  const german: Record<string, string> = {
    left: "Kontingent übrig", reset: "Rest · Reset", refresh: "Kontingente aktualisieren",
    h: "{{n}} h", d: "{{n}} T", limit: "Limit", empty: "Keine Limitdaten",
    retry: "Später erneut versuchen", denied: "Zugriff verweigert", failed: "Abruf fehlgeschlagen",
    unavailable: "Kontingente nicht erreichbar", offline: "Server offline",
  }
  function t(key: string, n = "") {
    if (app.Locale().toLowerCase().startsWith("de") && german[key])
      return german[key].replace("{{n}}", n)
    return lang.T(key, { n })
  }
  const percent = (n: number) => lang.Number(n / 100, { style: "percent" })
  function duration(label: string) {
    if (label === "limit") return t("limit")
    const match = /^(.* )?(\d+(?:\.\d+)?)(h|d)$/.exec(label)
    if (!match) return label
    return (match[1] || "") + t(match[3], lang.Number(Number(match[2])))
  }
  const changed = ctx.CreateSignal()
  let data: Snapshot | undefined
  let busy = false
  let details = false
  let error = ""
  let attempt = 0

  function refresh() {
    if (busy) return
    const id = ++attempt
    busy = true
    changed.Fire()
    task.spawn(async () => {
      try {
        const res = await server.RpcAsync("provider-quota", "status", {}, { timeout: 15 })
        if (id !== attempt) return
        const result = res.json?.output ?? res.json?.data?.output
        if (!res.ok || !Array.isArray(result?.providers)) throw new Error()
        data = result
        error = ""
      } catch {
        if (id === attempt) error = "unavailable"
      } finally {
        if (id === attempt) {
          busy = false
          changed.Fire()
        }
      }
    })
  }

  function meter(limit: Limit) {
    const { left, label } = limit
    return ui.col({ grow: 1, shrink: true, gap: 3 }, [
      ui.row({ justify: "between", gap: 4 }, [
        ui.text(duration(label), { size: 11, color: "text-weak" }),
        ui.text(percent(left), { size: 12, weight: "semibold" }),
      ]),
      ui.progressBar({ value: left, max: 100, height: 4, w: "full",
        tone: left <= 10 ? "danger" : left <= 25 ? "warning" : "success" }),
    ])
  }

  function provider(p: Provider) {
    const title = ui.text(p.name, { size: 12, weight: "semibold", w: 48 })
    const models = p.name === "Claude" ? p.windows.filter(w => w.label.endsWith(" 7d")) : []
    const summary = p.name === "Google" && p.windows.length
      ? [p.windows.reduce((a, b) => a.left <= b.left ? a : b)]
      : p.windows.filter(w => !models.includes(w)).slice(0, 2)
    const row = ui.row({ w: "full", align: "center", gap: 9 }, [
      title, ...(p.error ? [ui.text(t(p.error), { size: 11, color: "text-weak" })]
        : summary.map(meter)),
    ])
    if (!details && models.length) return ui.col({ w: "full", gap: 5 }, [
      row, ...models.map(w => ui.row({ w: "full", pl: 57 }, [meter(w)])),
    ])
    if (!details || p.error) return row
    return ui.col({ w: "full", gap: 4 }, [
      row, ...p.windows.map(w =>
        ui.row({ w: "full", justify: "between" }, [
          ui.text(`${duration(w.label)} · ${percent(w.left)}`, { size: 11 }),
          ui.text(w.reset ? lang.Date(w.reset, "monthDayTime") : "–", { size: 11, color: "text-weak" }),
        ])),
    ])
  }

  ctx.AddSlot({
    id: "remaining", at: "sidebar.footer",
    render: view => {
      const version = changed.Version()
      if (!data?.providers.length && !error) return null
      return view.Memo("quota", `${app.Locale()}:${version}`, () =>
      ui.col({ w: "full", px: 12, py: 8, gap: 9 }, [
        ui.row({ w: "full", align: "center", justify: "between" }, [
          ui.button({ text: details ? t("reset") + "  ▴" : t("left") + "  ▾",
            size: "small", variant: "ghost",
            onPress: view.Handler(() => { details = !details; changed.Fire() }) }),
          ui.button({ text: busy ? "…" : data ? `${lang.Date(data.checked, "time")} ↻` : "↻",
            size: "small", variant: "ghost-muted", disabled: busy,
            onPress: view.Handler(refresh) }),
        ]),
        ...(error ? [ui.text(t(error), { size: 11, color: "status-danger" })] : []),
        ...(data?.providers.map(provider) ?? []),
      ]))
    },
  })
  // Lets /quota in the chat use the desktop language, also from the mobile app.
  function shareLocale() {
    task.spawn(async () => {
      try { await server.RpcAsync("provider-quota", "locale", { locale: app.Locale() }, { timeout: 15 }) } catch {}
    })
  }
  const register = () => ctx.AddCommand({ id: "refresh", title: t("refresh"), run: refresh })
  let command = register()
  lang.Changed.Connect(() => {
    command.Withdraw()
    command = register()
    changed.Fire()
    shareLocale()
  })
  server.Connected.Connect(live => {
    ++attempt
    busy = false
    data = undefined
    error = live ? "" : "offline"
    changed.Fire()
    if (live) { refresh(); shareLocale() }
  })
  setInterval(refresh, 300000)
  refresh()
})
