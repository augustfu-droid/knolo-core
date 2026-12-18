// Offline smoke test for examples/vscode/mcp.json and mcp.portable.json.
//
// VS Code ships two MCP config formats that look similar and are not
// interchangeable:
//
//   .vscode/mcp.json     VS Code format        -> top-level "servers"
//   <root>/.mcp.json     portable Copilot fmt  -> top-level "mcpServers"
//
// A file pasted into the wrong location loads as an empty server list with no
// error, so the shape check below is the point of this test, not a formality.
//
// Beyond the shape, it drives the workspace @knolo/mcp stdio server against
// the pinned examples/glama image through the arguments taken from each file,
// and checks initialize, tools/list, knolo_status, knolo_search + receipt
// creation, and that a missing config fails closed.
//
// Usage: node examples/vscode/smoke.mjs
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

const READ_ONLY_TOOLS = [
  'knolo_get',
  'knolo_search',
  'knolo_status',
  'knolo_verify',
];

// Both formats are checked against the key each one requires. Swapping them is
// the failure this catches.
const FORMATS = [
  { file: 'mcp.json', key: 'servers', label: 'VS Code (.vscode/mcp.json)' },
  {
    file: 'mcp.portable.json',
    key: 'mcpServers',
    label: 'portable Copilot (.mcp.json)',
  },
];

const readJson = async (name) =>
  JSON.parse(await readFile(path.join(here, name), 'utf8'));

const bin = path.join(repoRoot, 'packages/mcp/bin/knolo-mcp.mjs');
const demoDir = path.join(repoRoot, 'examples/glama');
const pins = JSON.parse(
  await readFile(path.join(demoDir, 'pins.json'), 'utf8')
);

// Each entry yields the npx args a host would run.
const resolved = [];
for (const format of FORMATS) {
  const doc = await readJson(format.file);
  const other = format.key === 'servers' ? 'mcpServers' : 'servers';
  assert.ok(
    doc[format.key],
    `${format.label} must use the top-level "${format.key}" key`
  );
  assert.equal(
    doc[other],
    undefined,
    `${format.label} must not also carry "${other}"; the two schemas are not interchangeable`
  );
  const server = doc[format.key].knolo;
  assert.ok(server, `${format.label} must define servers.knolo`);
  assert.equal(server.command, 'npx', `${format.label} must start npx`);
  assert.ok(
    Array.isArray(server.args) && server.args.includes('@knolo/mcp@0.2.5'),
    `${format.label} must pin @knolo/mcp@0.2.5`
  );
  const configFlag = server.args.indexOf('--config');
  const exampleConfig = server.args[configFlag + 1];
  assert.ok(
    configFlag >= 0 &&
      typeof exampleConfig === 'string' &&
      path.posix.isAbsolute(exampleConfig),
    `${format.label} --config path must be absolute; a relative or variable path fails closed`
  );
  assert.equal(
    server.env,
    undefined,
    `${format.label} must not carry env: the server needs no credential`
  );
  resolved.push({ label: format.label, args: server.args });
}

const runServer = async ({ label, args }, configPath, auditDir) => {
  // The host hands `npx -y @knolo/mcp@0.2.5 --config <path>` to npx, which drops
  // its own flags and runs the package bin with everything from `--config` on.
  // Keep exactly that suffix so the run uses the arguments the example ships.
  const configFlag = args.indexOf('--config');
  const runtimeArgs = args
    .slice(configFlag)
    .map((arg) => (arg === '/absolute/knolo-mcp.json' ? configPath : arg));

  const child = spawn(process.execPath, [bin, ...runtimeArgs], {
    cwd: repoRoot,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stdoutBuf = '';
  let stderrBuf = '';
  const messages = [];
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdoutBuf += chunk;
    const lines = stdoutBuf.split('\n');
    stdoutBuf = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('{')) messages.push(JSON.parse(trimmed));
    }
  });
  child.stderr.on('data', (chunk) => {
    stderrBuf += chunk;
  });

  const send = (payload) => child.stdin.write(`${JSON.stringify(payload)}\n`);
  const waitForId = (id, timeoutMs = 15000) =>
    new Promise((resolve, reject) => {
      const start = Date.now();
      const timer = setInterval(() => {
        const found = messages.find((msg) => msg.id === id);
        if (found) {
          clearInterval(timer);
          resolve(found);
          return;
        }
        if (Date.now() - start > timeoutMs) {
          clearInterval(timer);
          reject(
            new Error(`[${label}] timed out on id=${id}. stderr=${stderrBuf}`)
          );
        }
      }, 20);
    });

  try {
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'vscode-smoke', version: '0.0.0' },
      },
    });
    const initResp = await waitForId(1);
    assert.equal(
      initResp.result?.serverInfo?.name,
      'knolo',
      `[${label}] server name`
    );

    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const listResp = await waitForId(2);
    const toolNames = (listResp.result?.tools ?? []).map((t) => t.name).sort();
    for (const name of READ_ONLY_TOOLS) {
      assert.ok(toolNames.includes(name), `[${label}] missing tool ${name}`);
    }

    send({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'knolo_status', arguments: {} },
    });
    const statusResp = await waitForId(3);
    assert.ok(!statusResp.error, `[${label}] knolo_status should succeed`);

    send({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'knolo_search',
        arguments: { imageId: 'glama-demo', query: 'policy', limit: 3 },
      },
    });
    const searchResp = await waitForId(4);
    assert.ok(!searchResp.error, `[${label}] knolo_search should succeed`);
    const searchText = (searchResp.result?.content ?? [])
      .map((item) => item.text ?? '')
      .join('\n');
    assert.match(
      searchText,
      /qr_[a-f0-9]{24}/,
      `[${label}] search must return a qr_ receipt`
    );

    const auditFiles = (await readdir(auditDir)).filter((name) =>
      /^qr_[a-f0-9]{24}\.json$/.test(name)
    );
    assert.ok(
      auditFiles.length >= 1,
      `[${label}] auditDir must contain a qr_ receipt file`
    );
    return { label, tools: toolNames, receiptsWritten: auditFiles.length };
  } finally {
    child.kill();
  }
};

const tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'knolo-vscode-smoke-'));
try {
  // Fail-closed check once: a missing config must exit non-zero before serving.
  const missing = spawnSync(
    process.execPath,
    [bin, '--config', path.join(tmpRoot, 'missing-knolo-mcp.json')],
    { cwd: repoRoot, encoding: 'utf8' }
  );
  assert.notEqual(missing.status, 0, 'missing config must fail closed');

  const results = [];
  for (const entry of resolved) {
    // A fresh audit dir per format keeps the receipt counts independent.
    const auditDir = path.join(tmpRoot, `audit-${entry.label.split(' ')[0]}`);
    await mkdir(auditDir, { recursive: true });
    const configPath = path.join(tmpRoot, `knolo-mcp-${auditDir.length}.json`);
    const config = {
      agentId: 'vscode',
      auditDir,
      mounts: [
        {
          id: 'glama-demo',
          path: path.join(demoDir, 'demo.v5'),
          sha256: pins.sha256,
          stateRoot: pins.stateRoot,
          policyPath: path.join(demoDir, 'policy.json'),
          agents: ['vscode'],
          principal: 'mcp:reader',
        },
      ],
    };
    await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`);
    results.push(await runServer(entry, configPath, auditDir));
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        host: 'vscode',
        formats: results,
        schemaKeysDistinct: true,
        missingConfigFailedClosed: true,
        envRejected: true,
      },
      null,
      2
    )
  );
} finally {
  await rm(tmpRoot, { recursive: true, force: true });
}
