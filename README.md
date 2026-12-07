# chat-scad

A minimal TypeScript plugin that opens `.scad` files in an interactive OpenSCAD viewer inside ChatGPT. It uses the official file extension entrypoint, reads the selected file through the host, compiles with the existing OpenSCAD WebAssembly build, and renders its colored mesh with Three.js.

Includes rotation, panning, zoom, automatic camera fitting, loading/error messages, cancellation, STL export, and a collapsible source panel. No framework, database, authentication, server-side compiler, or persistent file storage.

The preview preserves OpenSCAD's face colors, including its default yellow body and green cut faces, and combines them with ambient occlusion and shadows from an angled inspection light. Subtle procedural surface grain adds fine bumps and sparse glossier flecks; use **Surface grain** to toggle it. These effects scale with the model and update as you orbit. Rendering pauses when the view is stationary to limit the extra GPU work. Colors, grain, and shadows affect only the preview; STL exports retain the original compiled geometry.

The initial view is a 45° diagonal. Directional lights stay fixed relative to the model as you orbit: a side light separates the upper faces, and a separate lower light reveals underside recesses. Ambient fill is kept low so it does not flatten those differences.

Deep shadows retain some light, and ambient occlusion has a minimum brightness contribution, so cavity shading does not turn colored recesses completely black.

**Show edges** adds outlines from surface normals and depth, keeping features such as rounded pyramid ridges visible when adjacent faces receive similar lighting. Coplanar triangle edges stay hidden, and occluded edges do not show through the model. Highlight tone mapping prevents bright faces from washing out to solid yellow. Toggle edges off for a smooth preview.

**Current platform limit:** native file entrypoints are supported on ChatGPT desktop only. The standalone browser viewer works independently. An optional MCP Apps source-preview tool is included for Claude and other compatible hosts, but automatic file opening is ChatGPT-specific. See [API and platform notes](docs/api-notes.md).

## Local development

Requires Node.js 22+ and npm. From PowerShell:

```powershell
npm.cmd ci
npm.cmd run setup:wasm
npm.cmd run dev
```

Open [http://localhost:3000](http://localhost:3000). Drag a `.scad` file onto the page, click **Sample**, or use **Open .scad** to select [samples/bracket.scad](samples/bracket.scad). Drop one file at a time; the same 2 MiB source limit applies. The model compiles entirely in a browser worker. Expand **OpenSCAD source** to inspect it, and click **Export STL** to download the original compiled geometry.

`setup:wasm` downloads the exact official single-threaded compiler archive used by OpenSCAD Playground, verifies its pinned SHA-256, and installs it in ignored `vendor/`. It needs network access once. The WASM binary is about 9.6 MB uncompressed. No CDN is used at runtime.

`dev` builds and starts the server; it does not watch files. After editing TypeScript, HTML, or CSS, stop the server and rerun `npm.cmd run dev`. On other shells, use `npm` in place of `npm.cmd`.

## Deploy

Host one Node process behind an HTTPS reverse proxy. Serve both `/mcp` and the viewer assets from the **same public origin**; all paths are relative to the origin root.

```powershell
npm.cmd ci
npm.cmd run setup:wasm
npm.cmd run build
$env:HOST = '0.0.0.0'
$env:PORT = '3000'
$env:PUBLIC_ORIGIN = 'https://scad.example.com'
npm.cmd start
```

Replace the example origin with your actual deployment. `PUBLIC_ORIGIN` is a runtime setting, so changing it requires a restart, not a rebuild. For a production artifact, retain `dist/`, `package.json`, `package-lock.json`, and production `node_modules/`. Build/setup require the development dependencies; they can be omitted after building.

| Setting | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bind address; use `0.0.0.0` inside a container |
| `PORT` | `3000` | Internal HTTP port |
| `PUBLIC_ORIGIN` | `http://localhost:PORT` | Public origin used by the embedded viewer and CSP |
| `ENABLE_SOURCE_TOOL` | unset | Set to `1` to expose the optional source-preview tool |

Verify `https://your-domain/healthz` returns `ok` and the standalone viewer works through HTTPS. Preserve the server's `Content-Security-Policy` and WASM MIME type. Do not add `X-Frame-Options: DENY`/`SAMEORIGIN`, or a `frame-ancestors` policy that excludes ChatGPT and its sandbox. See [iframe details](docs/api-notes.md#iframe-webassembly-and-worker-security).

For development, an HTTPS forwarding tunnel can expose port 3000. Set `PUBLIC_ORIGIN` to that tunnel's origin and restart. Secure MCP Tunnel can carry MCP traffic, but the viewer iframe and assets **also need a browser-reachable HTTPS origin**; tunneling only MCP does not deliver those assets. Do not use a localhost viewer URL inside the real ChatGPT web sandbox: mixed content and browser local-network access policies can block it.

## Install in ChatGPT

The smallest installation is a custom MCP server connection; ChatGPT creates the plugin from the discovered tools. No conversational invocation or legacy `ai-plugin.json` is required.

1. Deploy or tunnel the server as above.
2. Open [ChatGPT Plugins](https://chatgpt.com/plugins), select **+ → Add custom MCP server**.
3. Enter a name such as **OpenSCAD Preview** and `https://your-domain/mcp`. Choose no authentication, acknowledge the connection warning, and select **Create as a plugin**.
4. Review the discovered `open_scad` tool and install/enable the plugin. The tool declares a `.scad` file entrypoint and is hidden from model tool selection.
5. In the supported **desktop** client, start a chat, ask for a downloadable `.scad` file, and click the resulting file. The host should open this viewer and supply the selected file automatically. If the client offers a viewer chooser, select OpenSCAD Preview.
6. Check rotation, pan, zoom, source expansion, and export. Exports use the host's download UI and may require its confirmation.

After registration or CSP changes, restart the server, **Refresh** the connection in Plugins, and test in a new chat. Account and workspace policies control whether custom connections and file handlers are available; a paid subscription alone does not guarantee this desktop feature. See the dated [plan notes](docs/api-notes.md#chatgpt-plans-and-platforms) and [official installation guide](https://developers.openai.com/plugins/deploy/connect-chatgpt).

This repository has been tested with the real compiler and a simulated MCP Apps host. It has **not** been deployed or installed into your ChatGPT account; final acceptance requires the desktop test above.

## Claude / portable MCP Apps mode

Claude supports MCP Apps, but its documented APIs do not provide the OpenAI file-extension entrypoint or OpenAI host file-resource extension. A custom connector cannot automatically take over `.scad` attachment clicks through this API.

To try the optional source-based preview, start the same server with:

```powershell
$env:ENABLE_SOURCE_TOOL = '1'
$env:PUBLIC_ORIGIN = 'https://scad.example.com'
npm.cmd start
```

In Claude, go to **Customize → Connectors → + → Add custom connector**, enter the public HTTPS `/mcp` endpoint, connect it, and ask Claude to use `preview_scad_source` with self-contained OpenSCAD source. This tool passes source as ordinary MCP tool arguments, so it travels through the server in memory. Compilation still happens in the browser; nothing is saved. It accepts up to 200,000 source characters.

The portable input path is tested in the local host simulation. Actual Claude rendering remains conditional on that client's MCP Apps and nested-iframe policy. The standalone page is available if the host does not permit it. STL export is enabled only if the host advertises `downloadFile`. This optional tool is disabled by default and does not change ChatGPT's file-handler registration.

## Implementation

```text
Click .scad in ChatGPT
  → open_scad file entrypoint
  → MCP App receives { file: { name, resourceUri } }
  → OpenAIExtensions.resources.read({ uri, representation: 'text' })
  → source sent to same-deployment viewer iframe
  → dedicated Worker → OpenSCAD WASM → colored OFF mesh
  → Three.js BufferGeometry + OrbitControls + surface grain/shadows
  → Three.js STLExporter serializes the original mesh as binary STL
  → Export → MCP Apps downloadFile
```

| File | Responsibility |
| --- | --- |
| `src/server.ts` | Stateless MCP registration, HTML resource, static assets |
| `src/bridge.ts` | Official host SDK, selected-file reading, iframe bridge, host export |
| `src/compiler.worker.ts` | Fresh OpenSCAD instance and in-memory filesystem per compile |
| `src/off.ts` | Reads compiler geometry and face colors without discarding cut-face colors |
| `src/viewer.ts` | Rendering, fitting, controls, status/errors and standalone file loading |
| `scripts/setup-wasm.mjs` | Pinned, checksum-verified upstream compiler installation |
| `samples/bracket.scad` | Sample with Boolean operations and mounting holes |

The default file-handler server receives only the selected file's name and opaque URI. File contents go from the host to the viewer; the server does not fetch or interpret that URI. Compilation and source/mesh state remain in client memory. The server provides static assets and registration, and does not log source content.

## Prototype limits

- Self-contained 3D `.scad` files only. Relative `include`, `use`, imported meshes, external libraries and fonts are not mounted. Warnings appear in compiler output; unsupported models may fail or produce incomplete geometry.
- This pins a 2025 OpenSCAD development build, matching Playground's compiler URL at verification time. Syntax/backend behavior can differ from other OpenSCAD releases.
- Source limit: 2 MiB. STL limit: 64 MiB. Compilation timeout: 60 seconds. Browser/host memory and transport limits can be lower. Cancellation terminates the worker; it does not cap peak WASM memory.
- STL contains geometry, without materials or unit metadata. OpenSCAD coordinates are conventionally millimeters. The worker serializes the original mesh before the renderer centers or textures the preview. Preview colors use RGB; material transparency is not currently supported.
- Requires WebGL2, WebAssembly, module workers, and an allowed nested iframe. Uses single-threaded WASM inside one worker, so `SharedArrayBuffer`, COOP, and COEP are unnecessary.
- Opening a file triggers compilation. This prototype does not subscribe to later file edits or write back source changes.
- The server has no accounts or private user data. Keep source-preview mode disabled if you only need ChatGPT file handling.

## Validation

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run test:e2e
```

Browser tests use installed Google Chrome. If needed, change `channel` in `playwright.config.ts` to `msedge`, or remove it and install Playwright Chromium with `npx.cmd playwright install chromium`. Tests start temporary servers on ports 3000 and 3001; stop your development server first.

The tests cover real WASM compilation, valid binary STL downloads, error recovery, official MCP tool/resource metadata, and a strict CSP wrapper embedding the runtime on a different origin. They also check portable source input without OpenAI file capabilities. Host-specific rollout, permissions, and actual ChatGPT/Claude installation require manual acceptance testing.

## License

GPL-2.0-or-later; see [LICENSE](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.md). The compiler is redistributed unmodified from OpenSCAD's official build archive. Preserve its license and satisfy corresponding-source requirements when distributing compiled assets.
