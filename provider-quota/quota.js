#!/usr/bin/env node
// Prints the remaining provider quotas. Used by /quota and usable in any terminal.
import { collect, language, table } from "./index.js"

const lang = language(process.argv[2]) || language(process.env.LC_ALL || process.env.LANG) || "en"
process.stdout.write(await table(await collect(), lang))
