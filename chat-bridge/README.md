# chat-bridge

Ein Plugin für [OpenCode](https://opencode.ai), mit dem sich Chats (Sessions) gegenseitig finden, lesen und benachrichtigen können, auch wenn sie mit verschiedenen Modellen laufen, z. B. Claude, Codex und Gemini.

OpenCode bringt dafür nur Subagenten mit, also Unter-Chats eines Chats. `chat-bridge` verbindet eigenständige Chats miteinander.

## Funktionen

| Werkzeug | Zweck | Parameter |
|---|---|---|
| `chats_list` | Listet andere Chats mit ID, Titel, Modell, Ordner und Status | `search`, `all_folders` (Standard: `false`) |
| `chats_read` | Liest die letzten Nachrichten eines Chats, ohne ihn zu stören | `session_id`, `count` (1–30, Standard: 6) |
| `chats_send` | Schickt einem Chat eine Nachricht und weckt ihn | `session_id`, `message`, `want_answer` (Standard: `true`) |

Die Antwort des anderen Chats wird automatisch als neue Nachricht zurückgeliefert. Arbeitet der Ziel-Chat gerade, erreicht ihn die Nachricht vor seinem nächsten Modellaufruf.

## Voraussetzungen

- OpenCode **V2**, entwickelt und getestet mit 2.6.7. Mit V1 funktioniert das Plugin nicht.
- Keine weiteren Abhängigkeiten.
- Alle beteiligten Chats laufen auf demselben OpenCode-Server. OpenCode unter Windows und OpenCode in WSL sind zwei getrennte Server.

## Installation

Die Datei `chat-bridge.js` gehört in den Plugin-Ordner von OpenCode.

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

**Nur für ein Projekt:** Lege die Datei stattdessen in `.opencode/plugins/` im Projektordner ab.

**Prüfen**

```bash
opencode plugin list
```

In der Liste sollte `chat-bridge` stehen. OpenCode lädt neue Plugins normalerweise von selbst. Falls nicht, hilft `opencode service restart` (unterbricht laufende Chats).

**Aktualisieren:** Installationsbefehl erneut ausführen.
**Entfernen:** `chat-bridge.js` aus dem Plugin-Ordner löschen.

## Verwendung

Gib deinen Chats klare Titel und schreib einfach, was du möchtest:

- „Liste meine anderen Chats auf.“
- „Liste meine Chats in allen Ordnern auf.“
- „Lies nach, was der Chat ‚Backend‘ zuletzt gemacht hat.“
- „Schick dem Chat ‚Backend‘ eine Zusammenfassung und bitte ihn um ein Review.“
- „Sag dem Chat ‚Frontend‘ Bescheid, dass die API fertig ist. Eine Antwort brauche ich nicht.“

## Sicherheit und Datenschutz

- **Rechte:** Der Ziel-Chat arbeitet mit seinen eigenen Rechten. Nachrichten sind als „von einem anderen Chat, nicht vom Nutzer“ gekennzeichnet. Das ist ein Hinweis an das Modell, keine technische Sperre.
- **Datenweitergabe:** Gesendete und gelesene Inhalte gehen an den Modellanbieter des jeweils empfangenden Chats. So kann z. B. Inhalt aus einem Claude-Chat bei OpenAI oder Google landen.
- **Zugriff:** `chats_list` und `chats_read` fragen nicht nach und erreichen auch Chats anderer Projektordner.
- **Senden nur nach Bestätigung:** Standardmäßig wird ohne Rückfrage gesendet. Mit dieser Regel in der `opencode.jsonc` fragt OpenCode jedes Mal nach:

```jsonc
{
  "permissions": [
    { "action": "chats_send", "resource": "*", "effect": "ask" }
  ]
}
```

## Grenzen

- Zwischen zwei Chats sind höchstens 10 Nachrichten in 30 Minuten möglich. Das verhindert Endlosschleifen.
- Auf eine Antwort wird höchstens 2 Stunden gewartet.
- Antworten werden nach 12.000 Zeichen gekürzt.
- Startet OpenCode neu, während eine Antwort aussteht, wird sie nicht mehr automatisch zugestellt. Sie lässt sich mit `chats_read` nachlesen.
- `chats_list` zeigt die 50 neuesten Chats, ohne archivierte Chats und Subagenten.
- Jede Nachricht verbraucht Kontingent beim jeweiligen Modellanbieter.

Die ersten drei Werte stehen als Konstanten am Anfang von `chat-bridge.js` und lassen sich dort ändern.

## Fehlerbehebung

| Problem | Lösung |
|---|---|
| Werkzeuge fehlen | Mit `opencode plugin list` prüfen, ob das Plugin geladen ist, sonst `opencode service restart` |
| Chat wird nicht gefunden | „in allen Ordnern“ dazusagen; prüfen, ob beide Chats auf demselben Server laufen |
| `Limit reached` | 30 Minuten warten oder `MAX_SENDS` erhöhen |
| Antwort kommt nicht | Prüfen, ob der Ziel-Chat auf eine Freigabe wartet |

## Lizenz

[MIT](../LICENSE)
