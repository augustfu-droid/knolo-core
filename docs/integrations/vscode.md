# VS Code / GitHub Copilot

Visual Studio Code and GitHub Copilot Chat can launch the published Knolo MCP server over stdio. The examples are [`examples/vscode/mcp.json`](../../examples/vscode/mcp.json) (VS Code format) and [`examples/vscode/mcp.portable.json`](../../examples/vscode/mcp.portable.json) (portable Copilot format). Knolo does not call a model and does not read an API key. The host owns the model.

## Two formats, two locations

VS Code supports two MCP config formats. They differ in the top-level key and in where the file goes, and they are not interchangeable:

| File                              | Top-level key | Read by                                           |
| --------------------------------- | ------------- | ------------------------------------------------- |
| `.vscode/mcp.json`                | `servers`     | the VS Code workspace and Copilot Chat agent mode |
| `.mcp.json` at the workspace root | `mcpServers`  | the portable Copilot format                       |

A file pasted into the other format's location loads as an empty server list with no error, so check the file name against the key.

VS Code format, `.vscode/mcp.json`:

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

Portable Copilot format, `.mcp.json` at the workspace root:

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

Replace `/absolute/knolo-mcp.json` with the absolute path of a Knolo MCP config that points at a pinned local Knowledge Image. A missing or invalid config fails closed. `npx` and Node must be on the `PATH` VS Code uses. `@knolo/mcp@0.2.5` is the npm release. The server does not listen on a port. There is no remote URL.

## Absolute path instead of editor variables

The `servers` format expands editor variables such as `${workspaceFolder}`. The portable `mcpServers` format does not. A config written with `${workspaceFolder}` therefore works in `.vscode/mcp.json` and silently breaks in `.mcp.json`. Both examples use an absolute path so the same value is correct in either location, and the smoke test asserts that `--config` is absolute.

Both examples omit `env`. The server reads no credential, and a committed placeholder secret is a leak. The smoke test rejects a file that carries `env`.

## Start the server

Open the saved config file in VS Code and select **Start** above the `knolo` entry. VS Code starts the server, prompts for nothing, and discovers its tools. Then open Copilot Chat, switch the agent picker to **Agent**, and open the tool picker to confirm the Knolo tools are listed.

A mount without a `kar` block exposes `knolo_search`, `knolo_get`, `knolo_verify`, and `knolo_status`. A mount with a `kar` block also exposes `knolo_kar_evaluate`, `knolo_kar_verify`, and `knolo_cortex_verify`. Pins, policy, and the audit directory stay in the config file. Tool arguments cannot set the caller, the image, or the policy.

## Verification

`knolo_search` writes an `openclaw-knolo-query-v1` receipt before it returns hits. `knolo_verify` re-checks the image bytes, the state root, and the policy root.

A receipt is an integrity check. It does not mean a claim is proven. `SATISFIED` from `knolo_kar_evaluate` means the evidence requirements in the plan were met. It does not mean a claim is proven.

The server does not download images, write knowledge, or call a model. An unwritable audit directory returns `AUDIT_UNAVAILABLE` and no hits.

Continuous integration starts the workspace stdio server twice, once from each format's own arguments, against a pinned fixture, and lists the four core tools. It checks that `knolo_search` returns a receipt for each format, that a missing config exits before a tool call, and that neither file carries the other format's top-level key. It does not install VS Code.

Run it from the repository root:

```sh
npm run build --workspace @knolo/mcp
node examples/vscode/smoke.mjs
```

Server configuration is documented in the [`@knolo/mcp` README](../../packages/mcp/README.md).
