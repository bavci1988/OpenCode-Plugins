# chat-bridge

A plugin for [OpenCode](https://opencode.ai) that lets chats (sessions) find, read and message each other, even when they run on different models such as Claude, Codex and Gemini.

Out of the box, OpenCode only offers subagents, which are child chats of a single chat. `chat-bridge` connects independent chats.

## Features

| Tool | Purpose | Parameters |
|---|---|---|
| `chats_list` | Lists other chats with ID, title, model, folder and status | `search`, `all_folders` (default: `false`) |
| `chats_read` | Reads the latest messages of a chat without disturbing it | `session_id`, `count` (1–30, default: 6) |
| `chats_send` | Sends a message to a chat and wakes it | `session_id`, `message`, `want_answer` (default: `true`) |

The other chat's answer is delivered back automatically as a new message. If the target chat is busy, the message reaches it before its next model call.

## Requirements

- OpenCode **V2**, developed and tested with 2.6.7. The plugin does not work with V1.
- No other dependencies.
- All chats involved must run on the same OpenCode server. OpenCode on Windows and OpenCode in WSL are two separate servers.

## Installation

The file `chat-bridge.js` goes into OpenCode's plugin folder.

**Linux, macOS, WSL**

```bash
mkdir -p ~/.config/opencode/plugins
curl -fsSL https://raw.githubusercontent.com/bavci1988/OpenCode-Plugins/main/chat-bridge/chat-bridge.js \
  -o ~/.config/opencode/plugins/chat-bridge.js
```

**Windows (PowerShell)**

```powershell
New-Item -ItemType Directory -Force "$HOME\.config\opencode\plugins" | Out-Null
Invoke-WebRequest "https://raw.githubusercontent.com/bavci1988/OpenCode-Plugins/main/chat-bridge/chat-bridge.js" -OutFile "$HOME\.config\opencode\plugins\chat-bridge.js"
```

**For a single project only:** put the file into `.opencode/plugins/` in the project folder instead.

**Verify**

```bash
opencode plugin list
```

The list should contain `chat-bridge`. OpenCode normally picks up new plugins on its own. If it does not, run `opencode service restart` (this interrupts running chats).

**Update:** run the installation command again.

**Uninstall:** delete `chat-bridge.js` from the plugin folder.

## Usage

Give your chats clear titles and simply write what you want:

- "List my other chats."
- "List my chats in all folders."
- "Check what the 'Backend' chat did last."
- "Send the 'Backend' chat a summary and ask it for a review."
- "Tell the 'Frontend' chat that the API is ready. I don't need an answer."

## Security and privacy

- **Permissions:** The target chat works with its own permissions. Messages are marked as coming from another chat, not from the user. This is a hint to the model, not a technical barrier.
- **Data sharing:** Content that is sent or read goes to the model provider of the receiving chat. For example, content from a Claude chat can end up at OpenAI or Google.
- **Access:** `chats_list` and `chats_read` do not ask for permission and can also reach chats in other project folders.
- **Confirm before sending:** By default, messages are sent without asking. With this rule in your `opencode.jsonc`, OpenCode asks every time:

```jsonc
{
  "permissions": [
    { "action": "chats_send", "resource": "*", "effect": "ask" }
  ]
}
```

## Limits

- At most 10 messages between two chats within 30 minutes. This prevents endless loops.
- The plugin waits at most 2 hours for an answer.
- Answers are truncated after 12,000 characters.
- If OpenCode restarts while an answer is pending, the answer is no longer delivered automatically. You can still read it with `chats_read`.
- `chats_list` shows the 50 most recent chats, excluding archived chats and subagents.
- Every message uses up quota with the respective model provider.

The values of the first three limits are constants at the top of `chat-bridge.js` and can be changed there.

## Troubleshooting

| Problem | Solution |
|---|---|
| Tools are missing | Check with `opencode plugin list` that the plugin is loaded, otherwise run `opencode service restart` |
| Chat is not found | Ask for chats "in all folders"; check that both chats run on the same server |
| `Limit reached` | Wait 30 minutes or increase `MAX_SENDS` |
| No answer arrives | Check whether the target chat is waiting for a permission |

## License

[MIT](../LICENSE)
