# file-download

Save files directly from a chat in [OpenCode Desktop](https://opencode.ai). For example, ask the assistant:

> Offer the compiled firmware and its checksum file for download.

Each file appears below the reply with its name, size, and a **Download** button. Click the button to transfer the file and choose where to save it. You can build a project in WSL and save the result on Windows without running a separate web server.

## Requirements

- OpenCode V2 and OpenCode Desktop. The original plugin was tested with OpenCode 2.6.7 in WSL and the Windows desktop app.
- Git for the installation steps below. No build step or additional packages are required.
- The desktop component uses the experimental [OpenCode GUI plugin API](https://opencode.ai/docs/build/plugins/gui).

## Installation

Clone the repository on the machine running the OpenCode server. If you use WSL, run these commands in your Linux shell.

```sh
git clone https://github.com/bavci1988/OpenCode-Plugins.git
cd OpenCode-Plugins
```

### Linux, macOS, or WSL

Copy the entire plugin into the global plugin directory:

```sh
mkdir -p ~/.config/opencode/plugins/file-download
cp -R file-download/. ~/.config/opencode/plugins/file-download/
opencode plugin list
```

Look for `file-download` in the output. If Desktop runs on the same operating system as the server, skip to [Enable and test](#enable-and-test).

### WSL server with Windows Desktop

After installing the package in WSL, copy the GUI to your Windows profile. The tested desktop version loads the GUI from a local directory. Run these commands in the same WSL terminal with Windows interoperability enabled:

```bash
win_home=$(wslpath -u "$(powershell.exe -NoProfile -Command '$env:USERPROFILE' | tr -d '\r')")
gui="$win_home/.config/opencode/plugins/file-download-gui"
mkdir -p "$gui"
cp -R file-download/gui/. "$gui/"
```

Check that `plugin.toml` sits directly inside `%USERPROFILE%\.config\opencode\plugins\file-download-gui\`.

### Windows with a local Windows server

Run these commands in PowerShell from the repository root:

```powershell
$dest = "$HOME\.config\opencode\plugins\file-download"
New-Item -ItemType Directory -Force $dest | Out-Null
Copy-Item -Recurse -Force .\file-download\* $dest
opencode plugin list
```

### Enable and test

1. In OpenCode Desktop, open **Settings → Extensions → Plugins**, enable **File Download**, and review the requested permissions.
2. Ask the assistant: “Create `test.txt` containing `Hello` and use `offer_file` to offer it for download.”
3. Click **Download** below the reply, choose a destination, and open the saved file to verify its contents.

## How it works

The [server component](index.js) registers the `offer_file` tool. It accepts absolute paths and paths relative to the project directory on the server:

```json
{ "paths": ["build/firmware.bin", "build/SHA256SUMS.txt"] }
```

The [desktop component](gui/init.js) lists offers through OpenCode RPC. When you click **Download**, it reads the file in 192 KiB chunks, assembles it in memory, and opens the native Save As dialog.

| Limit | Value |
|---|---|
| Files per tool call | 1–10 regular files. Archive directories first. |
| Maximum file size | 50 MiB per file |
| Offers retained | The latest 100 per chat |

**Offers point to live files.** Replacing a file changes what the button downloads. Moving or deleting it breaks the offer. Use versioned filenames if you need to keep several builds available.

## Permissions and privacy

The [GUI manifest](gui/plugin.toml) requests `server-rpc` to communicate with the server and `workspace-write` for `Workspace.SaveFileAsAsync`. The latter also permits changes to workspace files. This GUI uses it only for the Save As dialog.

The server reads files with the permissions of the OpenCode process. It accepts paths outside the project directory and follows symbolic links. The read method checks the offer ID against the specified session. Use the plugin on trusted servers and review the files you offer. Firmware and other build artifacts can contain credentials.

## Troubleshooting

| Symptom | What to check |
|---|---|
| `offer_file` is missing | Run `opencode plugin list` on the server. Check that `package.json` is directly inside `plugins/file-download/`. Try `/reload`. |
| The tool succeeds but no card appears | Enable **File Download** in Desktop. For WSL, check the Windows GUI directory above and click **Reload** in the plugin settings. |
| `SaveFileAsAsync` reports a missing capability | Check that the installed `plugin.toml` includes `workspace-write`. Reload the GUI and approve the updated permissions. |
| A download fails | Check that the file still exists, is readable, and has finished building. Ask the assistant to offer it again. |

## Updating and removing

To update, run `git pull --ff-only` in the repository and repeat the relevant copy steps. With WSL, update the Windows GUI copy as well. Desktop may ask you to approve changed plugin files again.

To uninstall, remove the installed `file-download` directory and, if applicable, the separate Windows `file-download-gui` directory. Files you previously saved remain in place.

## License

[MIT](../LICENSE)
