// file-download (desktop part): draws the files the model offered with `offer_file` as cards with
// a download button below its answer. The server part is ../index.js.

const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")

/** @typedef {{ id: string, name: string, size: number, messageID: string, turn: string[], complete: boolean }} Offer */

const RPC = "file-download"

const BASE64 = new Uint8Array(128)
"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".split("").forEach((c, i) => {
  BASE64[c.charCodeAt(0)] = i
})

/**
 * Decodes base64 into `out` from `at` on and returns the position after the last byte.
 * @param {string} text @param {Uint8Array} out @param {number} at
 */
function decodeInto(text, out, at) {
  let length = text.length
  while (length > 0 && text[length - 1] === "=") length--
  for (let i = 0; i < length; i += 4) {
    const bits =
      (BASE64[text.charCodeAt(i)] << 18) |
      (BASE64[text.charCodeAt(i + 1)] << 12) |
      ((i + 2 < length ? BASE64[text.charCodeAt(i + 2)] : 0) << 6) |
      (i + 3 < length ? BASE64[text.charCodeAt(i + 3)] : 0)
    out[at++] = (bits >> 16) & 255
    if (i + 2 < length) out[at++] = (bits >> 8) & 255
    if (i + 3 < length) out[at++] = bits & 255
  }
  return at
}

/** @param {number} bytes */
function formatSize(bytes) {
  if (bytes < 1000) return `${bytes} B`
  if (bytes < 1000000) return `${(bytes / 1000).toFixed(1)} KB`
  return `${(bytes / 1000000).toFixed(1)} MB`
}

module.exports = plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server")
  const Sessions = ctx.GetService("Sessions")
  const Toast = ctx.GetService("Toast")
  const Workspace = ctx.GetService("Workspace")

  const changed = ctx.CreateSignal()
  /** @type {Map<string, Offer[]>} */
  const offers = new Map()
  /** @type {Map<string, string[]>} */
  const turns = new Map()
  /** @type {Map<string, number>} */
  const progress = new Map()
  /** @type {Map<string, number>} */
  const latest = new Map()


  /** @param {string} sessionId @param {string} method @param {Record<string, unknown>} input */
  async function call(sessionId, method, input) {
    const directory = Sessions.Get(sessionId)?.directory
    const res = await Server.RpcAsync(RPC, method, { sessionID: sessionId, ...input }, directory ? { directory } : {})
    const body = res.json
    if (!res.ok) throw new Error(body?.data?.reason || body?.message || res.error || `HTTP ${res.status}`)
    const output = body?.output ?? body?.data?.output
    if (!output) throw new Error("Unexpected answer from the server")
    return output
  }

  /**
   * After a compaction within the turn the server part doesn't know where the turn began, so
   * the start comes from the stored messages.
   * @param {string} sessionId @param {Offer} offer
   */
  async function findTurn(sessionId, offer) {
    if (offer.complete || turns.has(offer.id)) return
    const path = `/api/session/${Server.EncodeUri(sessionId)}/message?limit=200&order=desc`
    const res = await Server.RequestAsync("GET", path)
    /** @type {{ id: string, type: string }[] | undefined} */
    const messages = res.json?.data
    if (!res.ok || !Array.isArray(messages)) return
    const at = messages.findIndex((m) => m.id === offer.messageID)
    if (at < 0) return
    const turn = []
    for (const m of messages.slice(at)) {
      if (m.type === "user" || m.type === "shell") break
      if (m.type === "assistant") turn.push(m.id)
    }
    turns.set(offer.id, turn)
  }

  /** @param {string | undefined} sessionId */
  function refresh(sessionId) {
    if (!sessionId) return
    const run = (latest.get(sessionId) ?? 0) + 1
    latest.set(sessionId, run)
    task.spawn(async () => {
      try {
        const found = /** @type {Offer[]} */ ((await call(sessionId, "list", {})).offers)
        for (const offer of found) await findTurn(sessionId, offer)
        if (latest.get(sessionId) !== run) return
        offers.set(sessionId, found)
        changed.Fire()
      } catch (error) {
        // A server without the server part has no offers.
        console.debug("file-download: no offers read", String(error))
      }
    })
  }

  /** @param {string} sessionId @param {Offer} offer */
  async function download(sessionId, offer) {
    if (progress.has(offer.id)) return
    progress.set(offer.id, 0)
    changed.Fire()
    try {
      let part = await call(sessionId, "read", { id: offer.id, offset: 0 })
      const version = part.version
      const bytes = new Uint8Array(part.size)
      let at = decodeInto(part.data, bytes, 0)
      while (at < bytes.length) {
        progress.set(offer.id, Math.floor((at / bytes.length) * 100))
        changed.Fire()
        await task.wait()
        part = await call(sessionId, "read", { id: offer.id, offset: at })
        if (part.version !== version || !part.data) throw new Error("The file changed during the download.")
        at = decodeInto(part.data, bytes, at)
      }
      // False also means the user cancelled the dialog, so it isn't reported as a failure.
      if (await Workspace.SaveFileAsAsync(offer.name, bytes)) Toast.Success("Saved", offer.name)
    } catch (error) {
      Toast.Error("Download failed", error instanceof Error ? error.message : String(error))
    } finally {
      progress.delete(offer.id)
      changed.Fire()
    }
  }

  ctx.AddSlot({
    id: "offers",
    at: "session.message.footer",
    render: (view, props) => {
      const { sessionId, messageId } = props
      const version = changed.Version()
      if (!sessionId || !messageId) return null
      const shown = (offers.get(sessionId) ?? []).filter((o) => (turns.get(o.id) ?? o.turn).includes(messageId))
      if (!shown.length) return null
      return view.Memo("offers", `${version}:${messageId}`, () =>
        ui.col(
          { w: "full", gap: 8, py: 8 },
          shown.map((offer) => {
            const percent = progress.get(offer.id)
            return ui.frame(
              {
                key: offer.id,
                direction: "row",
                w: "full",
                maxW: 520,
                px: 12,
                py: 10,
                gap: 12,
                align: "center",
                fill: "surface-1",
                border: "border-weak",
                borderWidth: 1,
                radius: 8,
              },
              [
                ui.icon("file", { size: 20, color: "text-weak" }),
                ui.col({ grow: 1, minW: 0, gap: 2 }, [
                  ui.text(offer.name, { size: 13, weight: "medium", color: "text-strong", truncate: true }),
                  ui.text(formatSize(offer.size), { size: 12, color: "text-weak" }),
                ]),
                ui.button({
                  text: percent === undefined ? "Download" : `${percent} %`,
                  label: `Download: ${offer.name}`,
                  icon: "download",
                  size: "small",
                  disabled: percent !== undefined,
                  onPress: view.Handler(() => download(sessionId, offer)),
                }),
              ],
            )
          }),
        ),
      )
    },
  })

  Server.OnEvent(`rpc.${RPC}.changed`).Connect((event) => {
    refresh(event.data?.sessionID ?? event.data?.data?.sessionID)
  })
  Server.Connected.Connect((connected) => {
    if (connected) refreshOpen()
  })
  Sessions.RoutedChanged.Connect((session) => refresh(session?.id))

  function refreshOpen() {
    const ids = new Set(Sessions.Open().map((s) => s.id))
    const routed = Sessions.Routed()
    if (routed) ids.add(routed.id)
    ids.forEach((id) => refresh(id))
  }
  refreshOpen()
})
