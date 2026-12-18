# VS Code / GitHub Copilot

MCP server config for Visual Studio Code and GitHub Copilot Chat. The server
runs over stdio and does not need an API key. Copilot owns the model; Knolo
only reads a pinned local Knowledge Image.

## Two formats, not one

VS Code ships two MCP config formats that look alike and are **not**
interchangeable. Pasting one into the other's location loads an empty server
list with no error, so pick by where the file goes:

| File                              | Top-level key | Read by                                    |
| --------------------------------- | ------------- | ------------------------------------------ |
| `.vscode/mcp.json`                | `servers`     | VS Code workspace, Copilot Chat agent mode |
| `.mcp.json` at the workspace root | `mcpServers`  | portable Copilot format                    |

Both samples are in this directory:

- [`mcp.json`](mcp.json) — VS Code format, copy to `.vscode/mcp.json`
- [`mcp.portable.json`](mcp.portable.json) — portable Copilot format, copy to
  `.mcp.json` at the workspace root

`.vscode/` is in this repository's `.gitignore`, which is why the samples live
under `examples/vscode/` instead of in `.vscode/` directly.

## Configuration

VS Code format (`.vscode/mcp.json`):

```json
{
  "servers": {
    "knolo": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@knolo/mcp@0.2.5", "--config", "/absolute/knolo-mcp.json"]
    }
  }
}
```

Portable Copilot format (`.mcp.json`):

```json
{
  "mcpServers": {
    "knolo": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@knolo/mcp@0.2.5", "--config", "/absolute/knolo-mcp.json"]
    }
  }
}
```

Replace `/absolute/knolo-mcp.json` with the absolute path to a Knolo MCP
config that points at a pinned local Knowledge Image. `npx` and Node 20+ must
be on the `PATH` VS Code uses. The server does not listen on a port and has no
remote URL.

A missing or relative path fails closed: the server exits before serving and
no tool is listed.

### Why an absolute path, not `${workspaceFolder}`

VS Code expands `${workspaceFolder}` in the `servers` format, but the portable
`mcpServers` format does not support editor variables. A config written with
`${workspaceFolder}` works in one file and silently breaks in the other.
Both samples use an absolute path so the same value is correct in either
location.

For the same reason both samples omit `env`. The server reads no credential,
so a placeholder secret would be a leak with no benefit. The smoke test
rejects a file that carries `env`.

## Start the server

1. Save the file, then open it in VS Code. A **Start** button appears above
   the `knolo` entry.
2. Select **Start**. VS Code starts the server and discovers its tools.
3. Open Copilot Chat and switch the agent picker to **Agent**.
4. Open the tool picker to confirm `knolo_search`, `knolo_get`,
   `knolo_verify` and `knolo_status` are listed.

A mount without a `kar` block exposes those four tools. A mount with a `kar`
block also exposes `knolo_kar_evaluate`, `knolo_kar_verify` and
`knolo_cortex_verify`.

## Smoke test

From the repository root, after building `@knolo/mcp`:

```sh
npm run build --workspace @knolo/mcp
node examples/vscode/smoke.mjs
```

The smoke test checks both files: that each uses its own top-level key and
does **not** also carry the other one, that the command pins
`@knolo/mcp@0.2.5`, that `--config` is absolute, and that `env` is absent. It
then starts the workspace stdio server twice — once per format, using the
arguments that file ships — against the pinned `examples/glama` image, and
confirms:

- `initialize` reports the `knolo` server,
- `tools/list` exposes the four read-only tools,
- `knolo_status` succeeds,
- `knolo_search` returns a `qr_` receipt and writes it under `auditDir`,
- a missing config exits non-zero before serving.

No network, no model, no API key. It does not install VS Code.

## Receipts

A receipt is an integrity check. It does not mean a claim is proven.
Verification checks the image bytes, the state root and the policy root.

## Related

- [VS Code / Copilot integration](../../docs/integrations/vscode.md)
- [`@knolo/mcp` README](../../packages/mcp/README.md) for server config details
- [`examples/windsurf`](../windsurf) for the same stdio pattern in another VS
  Code family host

---

## License

Apache-2.0
