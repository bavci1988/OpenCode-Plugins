# provider-quota

See how much of your usage allowance remains in the lower-left corner of [OpenCode Desktop](https://opencode.ai). Click **Quota left** to see when each limit resets in your local time.

The sidebar refreshes every five minutes. Click **↻** or run **Refresh quotas** from the command palette to check again. The server caches results for one minute across windows and projects.

## Check quotas in a chat

Run **/quota** in any session, including from the OpenCode mobile app or the web UI. The table appears in the transcript as a shell message, so no model turn runs and no tokens are used.

```text
Remaining quotas · As of 12/31/26, 12:22 AM

Provider      Window  Left  Resets
────────────  ──────  ────  ───────────────
Claude        5 h      90%  12/31, 01:40 AM
Claude Fable  7 d      99%  01/05, 10:00 AM
OpenAI        5 h      39%  12/31, 02:39 AM
```

The table uses the language last reported by OpenCode Desktop. Pass a language code to override it, for example `/quota de`. Without Desktop, it falls back to `LANG` and then English. Like any shell message, the output becomes part of the session context for later prompts.

You can also print the table in a terminal on the server with `node quota.js [language]`.

## Supported accounts

The plugin reads existing CLI sign-ins on the **OpenCode server**. If your server runs in WSL, sign in to the CLIs inside WSL. The account used by a CLI may differ from the account selected in OpenCode.

| Provider | Sign-in source | What the sidebar shows |
|---|---|---|
| OpenAI | Codex with ChatGPT sign-in | Primary and secondary windows, typically five hours and seven days |
| Claude | Claude Code with OAuth | Five-hour and weekly limits, plus separate weekly quotas for Fable, Opus, Sonnet, and other models when reported |
| Google | Gemini CLI with OAuth | The model with the lowest remaining percentage, plus all reported model quotas in the expanded view |

Providers and model names are sorted alphabetically. Claude's model-specific percentages refer to each model's own weekly allowance. Expand the section to see individual reset times.

Providers without a local token or returning HTTP 401 are hidden. The section disappears when all providers are hidden. Temporary errors appear on the affected provider's row. Bars turn amber at 25% remaining and red at 10%.

The interface follows the OpenCode language setting. Translations are available in English, German, French, Spanish, Italian, Dutch, Polish, Japanese, and Simplified Chinese. Other languages fall back to English.

## Requirements

- OpenCode V2 and OpenCode Desktop with [GUI plugin API](https://opencode.ai/docs/build/plugins/gui) contract 1.22 or later in the 1.x series.
- A file-based OAuth sign-in for at least one supported CLI. API keys and credentials stored exclusively in a system keychain are unsupported.
- Node.js 18 or later on the server's `PATH` for `/quota`. The sidebar works without it.
- Git for the steps below. No build step or additional packages are required.

## Installation

Clone the repository on the machine running the OpenCode server:

```sh
git clone https://github.com/bavci1988/OpenCode-Plugins.git
cd OpenCode-Plugins
```

### Linux, macOS, or WSL

```sh
mkdir -p ~/.config/opencode/plugins/provider-quota
cp -R provider-quota/. ~/.config/opencode/plugins/provider-quota/
opencode plugin list
```

Look for `provider-quota`. If Desktop runs on the same operating system as the server, skip to [Enable and test](#enable-and-test).

### WSL server with Windows Desktop

After installing the package in WSL, copy the GUI to your Windows profile. From the repository root in WSL, run:

```bash
ps=/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe
win_home=$(wslpath -u "$("$ps" -NoProfile -Command '$env:USERPROFILE' | tr -d '\r')")
gui="$win_home/.config/opencode/plugins/provider-quota-gui"
mkdir -p "$gui"
cp -R provider-quota/gui/. "$gui/"
```

Keep both copies up to date. The Windows GUI uses the active server's RPC connection to request quota data.

### Windows with a local Windows server

Run these commands in PowerShell from the repository root:

```powershell
$dest = "$HOME\.config\opencode\plugins\provider-quota"
New-Item -ItemType Directory -Force $dest | Out-Null
Copy-Item -Recurse -Force .\provider-quota\* $dest
opencode plugin list
```

### Enable and test

1. In Desktop, open **Settings → Extensions → Plugins** and enable **Provider Quotas**. Review the `server-rpc` permission.
2. Set **Tab position** to **Side** and open the sidebar.
3. Check the percentages and expand the section to see reset times.

To check the server independently, run this from a Linux or WSL shell:

```sh
opencode api post /api/rpc/provider-quota/status --data '{"input":{}}'
```

An empty `providers` array means no supported login was detected or accepted. If a token has expired, open the corresponding CLI to renew the session, then refresh after the one-minute cache expires.

## Privacy and limitations

The [server plugin](index.js) reads `~/.codex/auth.json`, `~/.claude/.credentials.json`, and `~/.gemini/oauth_creds.json`. It sends each access token only to its provider's HTTPS usage endpoint. For Google, it includes `GOOGLE_CLOUD_PROJECT` or `GOOGLE_CLOUD_PROJECT_ID` when set. It never writes credentials or refreshes tokens. It stores only the desktop language code in `~/.cache/opencode-provider-quota.json`.

The [desktop plugin](gui/init.ts) receives provider names, quota labels, percentages, timestamps, and error codes. Any client with access to the server's quota RPC can see this information. Install the plugin only on a server you trust.

`/quota` posts its shell message through the server's `opencode api` command. It reaches the background service; a separate `opencode serve` instance is not supported.

Provider endpoints and response formats can change. Live quota retrieval was verified for Codex and Claude Code on OpenCode 2.6.7 in WSL. Gemini CLI support has not been verified against a live account.
