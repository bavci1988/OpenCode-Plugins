// file-download (server part): lets the model offer files that show up in OpenCode Desktop
// as a card with a download button below its answer.
// For OpenCode V2 (built against 2.6.7). The desktop part, which draws the card, is in gui/.
//
// Only files offered through the tool can be read over the RPC. Files are not copied: the
// download delivers the file as it is at that moment.

import { open, stat } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { homedir } from "node:os"
import path from "node:path"

const MAX_BYTES = 50 * 1024 * 1024 // the desktop part holds the whole file in memory
const CHUNK_BYTES = 192 * 1024 // a multiple of 3, so chunks have no base64 padding in between
const MAX_OFFERS = 100 // per session, the oldest go first

const object = (properties, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
})
const string = { type: "string" }
const integer = { type: "integer", minimum: 0 }

const FileDownload = {
  id: "file-download",
  methods: {
    list: {
      input: object({ sessionID: string }),
      output: object({
        offers: {
          type: "array",
          items: object({
            id: string,
            name: string,
            size: integer,
            messageID: string,
            turn: { type: "array", items: string },
            complete: { type: "boolean" },
          }),
        },
      }),
    },
    read: {
      input: object({ sessionID: string, id: string, offset: integer }),
      output: object({ data: string, size: integer, version: string }),
      errors: { unavailable: object({ reason: string }) },
    },
  },
  events: { changed: { schema: object({ sessionID: string }) } },
}

// OpenCode loads the plugin once per project folder; all copies share one storage.
const queue = (globalThis.__fileDownloadQueue ??= { tail: Promise.resolve() })
function exclusive(work) {
  const run = queue.tail.then(work)
  queue.tail = run.catch(() => {})
  return run
}

const list = (value) => (Array.isArray(value) ? value : (value?.data ?? []))
const key = (sessionID) => `offers/${sessionID}`

function resolvePath(input, directory) {
  const expanded = input === "~" || input.startsWith("~/") ? path.join(homedir(), input.slice(1)) : input
  return path.resolve(directory, expanded)
}

async function inspect(file) {
  const info = await stat(file).catch(() => undefined)
  if (!info) throw new Error(`File not found: ${file}`)
  if (!info.isFile()) throw new Error(`Not a regular file: ${file}. Pack folders into an archive first.`)
  if (info.size > MAX_BYTES)
    throw new Error(`File too large: ${file} has ${info.size} bytes, the limit is ${MAX_BYTES}.`)
  return info
}

// The assistant messages of the running turn. The app keys the area below an answer by the first
// one it knows. A turn starts after a user or shell message, as in the app's own transcript.
// `complete` is false when that start is gone, after a compaction within the turn.
function turnOf(messages, messageID) {
  const at = messages.findIndex((m) => m.id === messageID)
  const before = at < 0 ? messages : messages.slice(0, at)
  const start = before.findLastIndex((m) => m.type === "user" || m.type === "shell")
  const turn = before.slice(start + 1).filter((m) => m.type === "assistant").map((m) => m.id)
  return { turn: [...turn, messageID], complete: start >= 0 }
}

export default {
  id: "file-download",
  async setup(ctx) {
    const offersOf = async (sessionID) => (await ctx.storage.get(key(sessionID))) ?? []

    const rpc = await ctx.rpc.register(FileDownload, {
      async list({ sessionID }) {
        const offers = await offersOf(sessionID)
        return { offers: offers.map(({ path: _, ...offer }) => offer) }
      },
      async read({ sessionID, id, offset }, context) {
        const fail = (reason) => context.error("unavailable", reason, { reason })
        const offer = (await offersOf(sessionID)).find((o) => o.id === id)
        if (!offer) return fail("This file is not offered in this session.")
        let handle
        try {
          await inspect(offer.path)
          handle = await open(offer.path, "r")
          const info = await handle.stat()
          const buffer = Buffer.alloc(Math.max(0, Math.min(CHUNK_BYTES, info.size - offset)))
          let filled = 0
          while (filled < buffer.length) {
            const { bytesRead } = await handle.read(buffer, filled, buffer.length - filled, offset + filled)
            if (!bytesRead) return fail("The file changed while it was read.")
            filled += bytesRead
          }
          return { data: buffer.toString("base64"), size: info.size, version: `${info.mtimeMs}-${info.size}` }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        } finally {
          await handle?.close()
        }
      },
    })

    await ctx.tool.transform((editor) => {
      editor.add({
        name: "offer_file",
        description:
          "Give the user files as a download: a card with a download button appears below your answer in OpenCode Desktop, and the user saves the file on their own computer. Use it when the user asks for a file, a download, or an export. The files stay where they are and must still exist when the user clicks. Folders are not supported: pack them into an archive first. Limit: 50 MB per file.",
        input: object({
          paths: {
            type: "array",
            items: { type: "string", minLength: 1 },
            minItems: 1,
            maxItems: 10,
            description: "Files to offer, absolute or relative to the project folder",
          },
        }),
        options: { codemode: false },
        async execute(input, context) {
          const files = await Promise.all(
            input.paths.map(async (entry) => {
              const file = resolvePath(entry, ctx.location.directory)
              return { path: file, name: path.basename(file), size: (await inspect(file)).size }
            }),
          )
          const messages = list(await ctx.session.context({ sessionID: context.sessionID }))
          const where = { messageID: context.messageID, ...turnOf(messages, context.messageID) }
          await exclusive(async () => {
            // Offering the same file again within an answer replaces its earlier card.
            const kept = (await offersOf(context.sessionID)).filter(
              (o) => !files.some((f) => f.path === o.path && where.turn.includes(o.messageID)),
            )
            const added = files.map((file) => ({ id: randomUUID(), ...file, ...where }))
            await ctx.storage.set(key(context.sessionID), [...kept, ...added].slice(-MAX_OFFERS))
          })
          await rpc.events.emit("changed", { sessionID: context.sessionID })
          return {
            content:
              `Offered for download below your answer: ${files.map((f) => `${f.name} (${f.size} bytes)`).join(", ")}. ` +
              "The button needs this plugin enabled in OpenCode Desktop.",
          }
        },
      })
    })
  },
}
