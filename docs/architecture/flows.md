# Flows

Layer: across

## Somebody presses Run

The code runs once, in one browser. The [room](room.md) only receives the finished [recording](recording.md).

```mermaid
sequenceDiagram
    actor Ana
    participant Page as Website
    participant Frame as Runner
    participant Room
    actor Noor
    Ana->>Page: Run
    Page->>Frame: source, in a new sealed frame
    Frame->>Frame: record every step
    Frame-->>Page: recording
    Page->>Room: POST /api/rooms/ID/runs with the edit key
    Room->>Room: check shape and size, then store
    Room-->>Noor: "there is a new run"
    Noor->>Room: GET /api/rooms/ID/runs/RUN
    Room-->>Noor: the same recording
```

Parts: [website](website.md), [runner](runner.md), [recorder](recorder.md), [front door](front-door.md).

## Somebody types while the connection drops

```mermaid
sequenceDiagram
    actor Ana
    participant Room
    actor Noor
    Ana->>Room: edit
    Room-->>Noor: edit
    Note over Ana: offline, typing goes on locally
    Noor->>Room: edit
    Ana->>Room: reconnect, "this is what I have"
    Room-->>Ana: what Ana missed
    Ana->>Room: what the room missed
    Room-->>Noor: what Ana typed offline
```

## An assistant suggests a fix

```mermaid
sequenceDiagram
    participant Assistant
    participant Worker as Front door
    participant MCP as MCP server
    participant Room
    actor Ana
    Assistant->>Worker: POST /mcp, propose_change
    Worker->>Worker: count the request
    Worker->>MCP: pass it on
    MCP->>Room: POST /changes with the key from the link
    Room-->>Ana: a suggestion
    Ana->>Room: Accept
    Room->>Room: edit the text, if it still matches exactly once
```

Parts: [MCP server](mcp-server.md), [limits](limits.md).
