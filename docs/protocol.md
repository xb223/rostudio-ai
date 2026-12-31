# RoStudio-AI Bridge Protocol

Transport between the **Roblox Studio plugin** (Luau) and the **local bridge**
(Node.js + TypeScript, Fastify + ws). Bound to `127.0.0.1` only.

## Overview

Every message is JSON-RPC 2.0:

- **Request:** `{ "jsonrpc": "2.0", "id": <id>, "method": <method>, "params": <object> }`
- **Success response:** `{ "jsonrpc": "2.0", "id": <id>, "result": <any> }`
- **Error response:** `{ "jsonrpc": "2.0", "id": <id>, "error": { "code": <int>, "message": <string>, "data?": <any> } }`
- **Notification:** `{ "jsonrpc": "2.0", "method": <method>, "params": <object> }` (no `id`, no response)

Every tool exposed to the agent is a JSON-RPC method namespaced as:

```
rostudio.tools.<toolName>
```

## Transports

| Transport | Endpoint | Notes |
|-----------|----------|-------|
| WebSocket (preferred) | `GET ws://127.0.0.1:8765/api/v1/plugin/ws` | Real-time, bidirectional, heartbeat |
| HTTP RPC (HttpService fallback) | `POST http://127.0.0.1:8765/api/v1/rpc` | Blocking JSON-RPC over HTTP |
| Provider/key REST | `POST http://127.0.0.1:8765/api/v1/providers/...` | Used by the desktop UI, not the plugin |

All endpoints require the random per-session token:

```
Authorization: Bearer <session-token>
X-Session-Token: <session-token>
```

The session token is generated at bridge startup and never changes during the
process lifetime.

## Plugin session lifecycle

1. **Connect** — plugin opens a WebSocket (or POSTs to `/rpc`).
2. **Handshake** — plugin sends `rostudio.handshake` with `{ pluginVersion }`.
   Bridge replies with `{ sessionId, bridgeVersion, protocolVersion }`.
3. **Heartbeat** — bridge sends `rostudio.heartbeat { action: "ping" }`
   every 30s; plugin must respond. Missing 2 heartbeats (60s) marks the
   session dead.
4. **Requests** — plugin sends tool calls; bridge executes and replies.
5. **Disconnect** — session is destroyed; can be resumed within 5 minutes.

## Error codes

| Code | Meaning |
|------|---------|
| -32700 | Parse error |
| -32600 | Invalid request |
| -32601 | Method not found |
| -32602 | Invalid params |
| -32603 | Internal error |
| -32000 | Tool execution error |

## Tool schemas

Each tool below lists its JSON-RPC method, input schema (Zod), and output
schema. `null` fields are optional unless marked required.

### rostudio.tools.ping (handshake)

Round-trip handshake. Safe to call at any time.

**Input**
```json
{
  "type": "object",
  "properties": {
    "message": { "type": "string", "default": "ping" }
  },
  "additionalProperties": false
}
```

**Output**
```json
{
  "type": "object",
  "properties": {
    "pong": { "type": "string" },
    "echo": { "type": "string" },
    "bridgeTime": { "type": "number" }
  },
  "required": ["pong", "bridgeTime"]
}
```

**Example**
```
--> { "id": 1, "method": "rostudio.tools.ping", "params": { "message": "hello" } }
<-- { "id": 1, "result": { "pong": "pong", "echo": "hello", "bridgeTime": 1735689600000 } }
```

---

### Read tools (Step 4)

#### rostudio.tools.get_explorer_tree

Returns the Studio Explorer tree rooted at a path, up to a depth limit.

**Input**
```json
{
  "type": "object",
  "properties": {
    "path": { "type": "string", "description": "Explorer path, e.g. Workspace or game.Players" },
    "depth": { "type": "integer", "minimum": 1, "maximum": 10, "default": 3 }
  },
  "required": ["path"]
}
```

**Output**
```json
{
  "type": "object",
  "properties": {
    "root": { "type": "string" },
    "instances": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "name": { "type": "string" },
          "className": { "type": "string" },
          "path": { "type": "string" },
          "children": { "type": "array" }
        },
        "required": ["name", "className", "path"]
      }
    }
  },
  "required": ["root", "instances"]
}
```

#### rostudio.tools.get_properties

Returns the property bag of a single instance.

**Input**
```json
{
  "type": "object",
  "properties": {
    "path": { "type": "string" }
  },
  "required": ["path"]
}
```

**Output**
```json
{
  "type": "object",
  "properties": {
    "path": { "type": "string" },
    "className": { "type": "string" },
    "properties": { "type": "object" }
  },
  "required": ["path", "className", "properties"]
}
```

#### rostudio.tools.search_instances

Find instances by class name or name query.

**Input**
```json
{
  "type": "object",
  "properties": {
    "query": { "type": "string" },
    "className": { "type": "string" },
    "limit": { "type": "integer", "default": 50 }
  }
}
```

**Output** — array of `{ path, name, className }`.

#### rostudio.tools.read_script

Read the source of a Script/LocalScript/ModuleScript.

**Input**
```json
{
  "type": "object",
  "properties": { "path": { "type": "string" } },
  "required": ["path"]
}
```

**Output**
```json
{
  "type": "object",
  "properties": {
    "path": { "type": "string" },
    "source": { "type": "string" },
    "size": { "type": "integer" }
  },
  "required": ["path", "source"]
}
```

#### rostudio.tools.get_selection

Returns the currently selected instances in Studio.

**Output** — array of `{ path, name, className }`.

#### rostudio.tools.get_output_logs

Recent Studio Output window logs.

**Input**
```json
{
  "type": "object",
  "properties": {
    "limit": { "type": "integer", "default": 100 },
    "level": { "type": "string", "enum": ["Error", "Warning", "Info", "Output"] }
  }
}
```

#### rostudio.tools.get_studio_state

Whether Studio is running, editing, or playtesting; active place name.

---

### Edit tools (Step 4)

All edits run inside `ChangeHistoryService` so they are undoable.

#### rostudio.tools.create_instance
#### rostudio.tools.delete_instance (requires approval)
#### rostudio.tools.set_property
#### rostudio.tools.move_instance / rostudio.tools.clone_instance
#### rostudio.tools.create_script
#### rostudio.tools.edit_script (patch-based diff, not full rewrite)
#### rostudio.tools.insert_toolbox_asset
#### rostudio.tools.set_lighting / rostudio.tools.set_terrain
#### rostudio.tools.run_command_bar_code

Each returns `{ ok: true, changeId, undoAvailable: true }` or an error.

---

### Playtest tools (Step 5)

#### rostudio.tools.start_playtest / rostudio.tools.stop_playtest
#### rostudio.tools.start_server_client_test (N clients)
#### rostudio.tools.capture_output (client + server logs, stack traces)
#### rostudio.tools.run_luau_in_playtest
#### rostudio.tools.take_screenshot / rostudio.tools.get_viewport_state
#### rostudio.tools.read_live_game_state

---

### Self-healing loop (Step 5)

The agent loop: `edit → playtest → capture output → fix → rerun` up to
`iterations` (configurable, default 5). Each iteration is logged as an agent
step with inputs, outputs, and duration. On exhaustion, a summary is reported.

---

### Example session

```
--> { "id": 1, "method": "rostudio.handshake", "params": { "pluginVersion": "0.1.0" } }
<-- { "id": 1, "result": { "sessionId": "abc123", "bridgeVersion": "0.1.0", "protocolVersion": "1.0.0" } }

--> { "id": 2, "method": "rostudio.tools.get_explorer_tree", "params": { "path": "Workspace", "depth": 2 } }
<-- { "id": 2, "result": { "root": "Workspace", "instances": [...] } }

--> { "id": 3, "method": "rostudio.tools.ping", "params": { "message": "hello" } }
<-- { "id": 3, "result": { "pong": "pong", "echo": "hello", "bridgeTime": 1735689600000 } }
```

## Security

- Bridge binds to `127.0.0.1` only (not `0.0.0.0`).
- CORS restricted to `http://localhost:*`.
- Per-session random token required on every request.
- Rate-limited (60 requests/minute).
- API keys never logged; stored in OS keychain or AES-256-GCM encrypted file.
