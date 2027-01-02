# Development and deployment guide

Run commands from the repository root. For a quick introduction, see the [README](../README.md).

<img src="../assets/favicon.svg" width="96" height="96" alt="chat-scad logo: a blue cube between code braces">

A minimal TypeScript plugin that opens `.scad` files in an interactive OpenSCAD viewer inside ChatGPT. It uses the official file extension entrypoint, reads the selected file through the host, compiles with the existing OpenSCAD WebAssembly build, and renders its colored mesh with Three.js.

Includes rotation, panning, zoom, automatic camera fitting, loading/error messages, cancellation, STL/3MF export, and an editable source panel. **View**, **Params**, **Source**, **Sample**, and **Export** are tabs in the bottom panel; they never cover the model. Only **Open .scad** remains in the header, as a native button supporting keyboard activation. Tabs support Left/Right arrows and Home/End for keyboard navigation. View settings and Boolean parameters are native checkboxes. No framework, database, authentication, server-side compiler, or persistent file storage.

Drag to rotate freely through any number of turns, including over either pole; the view can roll instead of stopping at 180°. Right-drag to pan and scroll to zoom.

The preview preserves OpenSCAD's face colors, including its default yellow body and green cut faces, and combines them with ambient occlusion and shadows from an angled inspection light. Subtle procedural surface grain adds fine bumps and sparse glossier flecks; use **Surface grain** to toggle it. These effects scale with the model and update as you orbit. Rendering pauses when the view is stationary to limit the extra GPU work. Colors, grain, and shadows affect only the preview; STL exports retain the original compiled geometry.

The initial view is a 45° diagonal. Directional lights stay fixed relative to the model as you orbit: a side light separates the upper faces, and a separate lower light reveals underside recesses. Ambient fill is kept low so it does not flatten those differences.

**Auto rotate lights** and **Auto rotate model** are adjacent native checkboxes, both on by default unless the system asks for reduced motion. They rotate the light rig and centered model in opposite directions, with the print plate turning together with the model (one revolution every minute). The camera stays still. Open **View** to freeze either animation at its current angle; animation pauses when the browser page is hidden. Each animation can run independently. Model rotation updates shadows and affects only the preview, leaving exported coordinates unchanged. **View** also contains **Zoom to fit**, **Render mode**, the **Show edges**, **Surface grain**, and **Show shadows** checkboxes, **Preview colors**, the rendered objects, and the module list. Navigating Back to a cached viewer preserves its rendering resources; normal navigation and refresh perform the usual teardown and initialization.

Use **View → Show print plate** to see a textured gold P1S-style plate. Its overall footprint is 257 × 257 mm, and the preview centers it beneath the model's lowest point. **Zoom to fit** frames the plate and model together while the plate is visible. From below, the plate is see-through and only its outline is drawn, so the model's underside stays visible. The plate is a visual size reference. Exports keep the model’s original geometry and coordinates.

**Params** discovers all top-level assignments, including special variables such as `$fn`. Local variables inside modules, functions, loops, or other scopes are excluded. Numeric literals get a native number input and range slider. Dragging previews the value in the input; releasing applies it to the source and recompiles once. The slider spans 0.5×–2× with 1× at its center, then recenters around the new value for the next adjustment. Negative values work; zero values can be edited directly before scaling. Press Enter or leave a field to apply typed changes. Strings get text inputs, or a native select showing every option for same-line annotations such as `part = "plate"; // [plate,pyramid,handle,handle_upright,assembled,fit_tests]`. Booleans use checkboxes; arrays and calculated expressions use textareas with OpenSCAD syntax (Ctrl/⌘ + Enter to apply). Selects support keyboard navigation without filtering against the current value; use Source to enter a value outside the listed choices. No JavaScript evaluation of source expressions is used. Parameter edits preserve comments, other assignments, and hidden-module choices; editing the raw source rebuilds the parameter controls.

Deep shadows retain some light, and ambient occlusion has a minimum brightness contribution, so cavity shading does not turn colored recesses completely black.

**Show edges** adds outlines from surface normals and depth, keeping features such as rounded pyramid ridges visible when adjacent faces receive similar lighting. Coplanar triangle edges stay hidden, and occluded edges do not show through the model. Highlight tone mapping prevents bright faces from washing out to solid yellow. Toggle edges off for a smooth preview.

**Current platform limit:** native file entrypoints are supported on ChatGPT desktop only. The standalone browser viewer works independently. An optional MCP Apps source-preview tool is included for Claude and other compatible hosts, but automatic file opening is ChatGPT-specific. See [API and platform notes](api-notes.md).

## Local development

Requires Node.js 22+ and npm. From PowerShell:

```powershell
npm.cmd ci
npm.cmd run setup:wasm
npm.cmd run dev
```

Open [http://localhost:3000](http://localhost:3000). Drag a `.scad` file onto the page, open **Sample** to choose an example, or use **Open .scad**. The build generates sample links and copies every `.scad` file in `samples/` for both the Node server and Pages; adding an example requires no UI or route edits. Sample links use `?open=./filename.scad`. Drop one file at a time; the same 2 MiB source limit applies. The model compiles entirely in a browser worker. Open the **Source** tab to edit the source and inspect compiler output, then click **Render changes** or press Ctrl/⌘ + Enter. Open **Export** to choose **Download .scad** (edited source with visibility choices), **Export STL** (compiled geometry), or **Export 3MF** (millimeter units and face colors). Both mesh formats keep the original coordinates, and omit preview grain, shading, and light animation. Slicer support for per-face 3MF colors varies; printer/extruder configuration is not included.

**3MF multi-object** appears when the current render contains more than one object. Each selected object keeps its original position, dimensions, and source name, plus its colors when the source calls `color()`. **Objects to export** has checkboxes, without name fields. These apply to STL and both 3MF formats, independently of visibility in View. Select at least one object to enable mesh downloads. **Select all objects** and **Select no objects** change the whole selection. Export uses the compiled meshes without recompiling. Visibility and selections reset after rendering; source-defined names remain. Downloading `.scad` saves source with module choices and a portable `part()` fallback, rather than filtering by the object checkboxes.

Inside **View**, **Objects** lists the same objects. Uncheck one to hide it immediately in any render mode, or use **Show all objects** to restore the layout. Hiding an object leaves its export checkbox unchanged.

Inside **View**, **Modules (source)** lists module definitions from the source, including helpers and modules in inactive branches. It is not an evaluated instance tree; functions compute values and are not listed as objects. Uncheck a module to empty its definition and recompile every call to it. For [the dreidel](../samples/wide_dreidel_v6.scad), uncheck `handle` or `pyramid` to omit that part, including calls through its print wrapper. Its original `part = "plate"` setting is preserved; edit it to `"assembled"` or another supported value in the editor. Click a line number to switch to **Source** and jump to the definition. Editing the source resets module visibility choices. Primitives outside modules can be changed directly in the editor. Emptying a module used in a Boolean operation can also change the resulting shape.

## Named parts

Chat SCAD supports an experimental source convention inspired by [OpenSCAD #1608](https://github.com/openscad/openscad/issues/1608):

```scad
// Keeps the file viewable in ordinary OpenSCAD too.
module part(name) { children(); }

part("Body") {
    difference() { cube(20); cylinder(h=30, r=5); }
}
part("Handle") translate([15, 0, 0]) sphere(8);
```

- Names come from evaluated `part(name)` calls. Variables, expressions, loops, module calls, and conditionals work; inactive branches contribute no parts. Names must be nonblank strings of at most 150 characters. Up to 128 distinct parts are supported.
- Different names remain separate even when their geometry touches or overlaps. Repeated names combine into one object, including disconnected pieces. Empty parts are omitted.
- Put Boolean operations, hulls, extrusions, and other geometry operations **inside** a part. Outside a part boundary, grouping, transforms, and colors are supported. A part inside `difference()`, `union()`, `intersection()`, or another geometry operation produces an error. Nested parts also produce an error.
- Both 3MF buttons preserve named objects, and face colors when the source calls `color()`. STL carries geometry without names or colors. This convention does not implement the issue's proposed volumetric materials or its full Boolean semantics.
- When using named parts, wrap all printable geometry in `part()`; mixing tagged and untagged geometry produces an error. If no part calls are active, the original disconnected-solid detection applies, including cavity grouping; touching or fused geometry stays together.
- Chat SCAD discovers and validates boundaries in the evaluated geometry tree, then compiles each part separately from the original source to preserve numeric precision. Discovery uses render semantics (`$preview=false`) unless the source overrides it. Models with many parts take longer; the normal cancellation and compilation timeout still apply.
- The fallback module is optional in Chat SCAD and added automatically to source downloads when missing. In ordinary OpenSCAD it displays the children with normal union behavior. Chat SCAD reserves `part()`; a user-defined implementation must only call `children()`.

The dreidel sample names its `Pyramid` and `Handle` in source. Its separate `part = "plate"` variable still selects the print layout; use `"assembled"` to inspect the parts together.

Standalone URLs accept `?open=./wide_dreidel_v6.scad` or a URL-encoded absolute HTTP(S) URL. Relative paths resolve against the viewer page, including a GitHub Pages repository subpath. The remote server must serve raw SCAD and allow CORS. Requests omit credentials and referrers, time out after 30 seconds, and enforce the 2 MiB limit while streaming. Includes/imports are not fetched automatically. Embedded viewers continue to receive source from their host and ignore `?open=`.

Model parameter overrides belong in the fragment as `p.<name>=<value>`, for example `?open=./benchy.scad#p.stern_text=My+Boat&p.model_scale=1.5` or `#sourcez=...&p.width=20`. Separate fields with `&` and URL-encode names and values (`%2B` for a literal `+`, `%26` for `&`, `%23` for `#`). For parameter values, `+` means a space. Strings use plain text without quotes, numbers use decimal notation, booleans use `true` or `false`, and arrays or expressions use OpenSCAD syntax. Unknown names and invalid values show an error. Legacy query `param.*` overrides still load; fragment values take precedence, and the last duplicate value wins. Editing migrates legacy links to fragment `p.*` overrides. Reset params removes overrides and restores the underlying source defaults.

For static-only handoff from ChatGPT, use `#source=` plus `encodeURIComponent(source)`, for example `https://ubershmekel.github.io/chat-scad/#source=cube%2810%29%3B`. The `source` field is decoded once as UTF-8; literal `+` is preserved rather than treated as a space. Percent-encode source punctuation such as `&` so it cannot be read as another fragment field. Empty source, malformed encoding, and source larger than 2 MiB produce an error. A source fragment takes precedence over `?open=` (including when invalid, without falling back to a fetch), and supports the same fragment `p.*` overrides and Reset params behavior. Parameter edits retain the original fragment plus overrides; other source edits rewrite the fragment with the full edited code. Local files clear source fragments. Fragment changes also load without refreshing the page. Embedded viewers ignore both URL input paths. The source is not sent in the HTTP request, but is part of the copied link; short models avoid browser/chat URL length limits. No MCP connection is needed for this standalone workflow.

`#sourcez=` carries the same input as compressed UTF-8 source. Its payload is **raw DEFLATE** (RFC 1951, without a zlib/gzip wrapper), encoded as **unpadded Base64url** (`-` and `_` instead of `+` and `/`). For example, in Node.js:

```js
import { deflateRawSync } from 'node:zlib';
const source = 'cube(10);';
const payload = deflateRawSync(Buffer.from(source, 'utf8')).toString('base64url');
const link = 'https://ubershmekel.github.io/chat-scad/#sourcez=' + payload;
```

Use **Export → Copy compact link** to share a model from any input path, including local files and raw source edits. The link embeds the current source with parameter and module visibility edits applied; query `open` and legacy `param.*` inputs and fragment `p.*` overrides are removed, and other query values are preserved. These embedded values become the defaults on reopening. Copying does not change the current address or model. Clipboard failure shows a selected, read-only URL for manual copying. This button is available only in the standalone viewer.

Compressed links take precedence over `?open=`, support the same fragment `p.*` overrides and reset behavior, and retain `#sourcez=` when edited. Opening a local file clears either source fragment. Decoding validates Base64url and UTF-8, rejects malformed or truncated DEFLATE, and stops streaming decompression when output exceeds 2 MiB. Embedded viewers ignore both source fragment formats. No backend is required; code execution is recommended when asking ChatGPT to generate compressed bytes. The README includes one copyable prompt with a fallback to `#source=`.

`setup:wasm` downloads the exact official single-threaded compiler archive used by OpenSCAD Playground, verifies its pinned SHA-256, and installs it in ignored `vendor/`. It needs network access once. The WASM binary is about 9.6 MB uncompressed. The Node build serves it locally; the separate Pages build loads it directly from the upstream Playground as described below.

`dev` builds and starts the server; it does not watch files. After editing TypeScript, HTML, or CSS, stop the server and rerun `npm.cmd run dev`. On other shells, use `npm` in place of `npm.cmd`.

The supplied logo is preserved in `assets/logo.svg` and appears in the header, favicons, touch icon, and social preview. The dark braces sit on a light background so the icon works in dark browser themes. Social metadata uses the GitHub Pages URL by default; set the build-time `SITE_URL` to your site's full URL (including a subpath, if any) before `npm.cmd run build` when hosting elsewhere. To regenerate the checked-in PNG icons and social image after changing the SVG, run `node scripts/generate-icons.mjs` with Google Chrome installed. Normal builds need no browser. `assets/social-preview.png` can also be uploaded in the GitHub repository's social preview settings.

The build hashes the viewer sources, build script, dependency lockfile, and deployment mode into one version identifier. HTML loads `viewer.js?v=…` and `viewer.css?v=…`, the viewer loads a matching compiler-worker URL, and the host bridge versions its viewer URL too. This prevents cached UI code from an older deployment from being paired with new controls. The build identifier is also recorded in the HTML `chat-scad-build` meta tag.

## Deploy

### GitHub Pages (standalone viewer)

The standalone viewer is at [ubershmekel.github.io/chat-scad](https://ubershmekel.github.io/chat-scad/). It supports opening/dropping files, client-side compilation, navigation, and STL/3MF exports. Model source stays in browser memory. Asset URLs work under the repository subpath.

Pages serves static files; it cannot run `/mcp`. Use the Node deployment below for ChatGPT/Claude integration.

The included [.github/workflows/pages.yml](../.github/workflows/pages.yml) builds the static `dist/pages/` artifact and deploys it with the official GitHub Pages actions. To deploy:

1. In the GitHub repository, select **Settings → Pages → Source → GitHub Actions**.
2. Push to `main`, or run **Actions → Deploy viewer to GitHub Pages → Run workflow**. No custom repository variables, source archive, or compiler setup step is required.

`npm.cmd run build:pages` works after `npm.cmd ci`, without downloading or packaging the compiler. The browser loads the loader and WASM directly from `https://openscad.ochafik.com/`, the upstream Playground deployment. Both files are SHA-256 verified against the pins in `src/upstream-compiler.ts`. The verified loader is imported from an in-memory blob, and receives the verified WASM bytes. Compilation and exports remain local; requests to upstream contain no model source, credentials, or referrer.

This needs upstream availability and internet access when loading the compiler. If either file changes, loading fails with a checksum error. Review the new upstream version, update both pins together, and rerun the browser tests before deploying an update. The compiler retains its upstream GPL license; the Pages artifact contains our viewer code and notices, without the compiler binaries. The Node build below continues to serve the compiler locally and has its separate redistribution obligations.

The Pages document CSP permits HTTP(S) connections for `?open=` source downloads and the upstream compiler, plus `blob:` script imports for the verified loader. Cross-origin source servers must allow CORS. Workers still load from our own origin; WebAssembly uses `wasm-unsafe-eval`, without JavaScript `eval`. See [GitHub's custom-workflow instructions](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).

### Node server (MCP integration)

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

Verify `https://your-domain/healthz` returns `ok` and the standalone viewer works through HTTPS. Preserve the server's `Content-Security-Policy` and WASM MIME type. Do not add `X-Frame-Options: DENY`/`SAMEORIGIN`, or a `frame-ancestors` policy that excludes ChatGPT and its sandbox. See [iframe details](api-notes.md#iframe-webassembly-and-worker-security).

For development, an HTTPS forwarding tunnel can expose port 3000. Set `PUBLIC_ORIGIN` to that tunnel's origin and restart. Secure MCP Tunnel can carry MCP traffic, but the viewer iframe and assets **also need a browser-reachable HTTPS origin**; tunneling only MCP does not deliver those assets. Do not use a localhost viewer URL inside the real ChatGPT web sandbox: mixed content and browser local-network access policies can block it.

## Install in ChatGPT

The smallest installation is a custom MCP server connection; ChatGPT creates the plugin from the discovered tools. No conversational invocation or legacy `ai-plugin.json` is required.

1. Deploy or tunnel the server as above.
2. Open [ChatGPT Plugins](https://chatgpt.com/plugins), select **+ → Add custom MCP server**.
3. Enter a name such as **OpenSCAD Preview** and `https://your-domain/mcp`. Choose no authentication, acknowledge the connection warning, and select **Create as a plugin**.
4. Review the discovered `open_scad` tool and install/enable the plugin. The tool declares a `.scad` file entrypoint and is hidden from model tool selection.
5. In the supported **desktop** client, start a chat, ask for a downloadable `.scad` file, and click the resulting file. The host should open this viewer and supply the selected file automatically. If the client offers a viewer chooser, select OpenSCAD Preview.
6. Check rotation, pan, zoom, source expansion, and export. Exports use the host's download UI and may require its confirmation.

After registration or CSP changes, restart the server, **Refresh** the connection in Plugins, and test in a new chat. Account and workspace policies control whether custom connections and file handlers are available; a paid subscription alone does not guarantee this desktop feature. See the dated [plan notes](api-notes.md#chatgpt-plans-and-platforms) and [official installation guide](https://developers.openai.com/plugins/deploy/connect-chatgpt).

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
  → Three.js BufferGeometry + TrackballControls + surface grain/shadows
  → Three.js STLExporter serializes the original mesh as binary STL
  → Export → MCP Apps downloadFile
```

| File | Responsibility |
| --- | --- |
| `src/server.ts` | Stateless MCP registration, HTML resource, static assets |
| `src/bridge.ts` | Official host SDK, selected-file reading, iframe bridge, host export |
| `src/compile-progress.ts` | Progress estimate from compiler stages, and elapsed time |
| `src/compiler.worker.ts` | Fresh OpenSCAD instance and in-memory filesystem per compile |
| `src/off.ts` | Reads compiler geometry and face colors without discarding cut-face colors |
| `src/export-3mf.ts` | Packages welded mesh geometry and optional face colors as Core 3MF |
| `src/viewer.ts` | Rendering, fitting, controls, status/errors and standalone file loading |
| `scripts/setup-wasm.mjs` | Pinned, checksum-verified upstream compiler installation |
| `samples/bracket.scad` | Sample with Boolean operations and mounting holes |

The default file-handler server receives only the selected file's name and opaque URI. File contents go from the host to the viewer; the server does not fetch or interpret that URI. Compilation and source/mesh state remain in client memory. The server provides static assets and registration, and does not log source content.

## Prototype limits

- Self-contained 3D `.scad` files only. Relative `include`, `use`, imported meshes, external libraries and fonts are not mounted. Warnings appear in compiler output; unsupported models may fail or produce incomplete geometry.
- This pins a 2025 OpenSCAD development build, matching Playground's compiler URL at verification time. Syntax/backend behavior can differ from other OpenSCAD releases.
- Source limit: 2 MiB. STL limit: 64 MiB. Compilation timeout: 10 minutes. The progress bar advances with real compiler stages; movement within a stage is an estimate, because OpenSCAD reports no progress while it runs. Browser/host memory and transport limits can be lower. Cancellation terminates the worker; it does not cap peak WASM memory.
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

Browser tests use installed Google Chrome. If needed, change `channel` in `playwright.config.ts` to `msedge`, or remove it and install Playwright Chromium with `npx.cmd playwright install chromium`. Tests start temporary servers on ports 3000–3002 and stop them afterward. If those ports are occupied, set `$env:CHAT_SCAD_TEST_PORT = '43100'` to use 43100–43102 instead. A separate static test server checks the Pages artifact at `/chat-scad/` using the document CSP, without MCP or custom response headers.

The tests cover real WASM compilation, valid binary STL downloads, error recovery, official MCP tool/resource metadata, and a strict CSP wrapper embedding the runtime on a different origin. They also check portable source input without OpenAI file capabilities. Host-specific rollout, permissions, and actual ChatGPT/Claude installation require manual acceptance testing.

## License

Original chat-scad code is **MIT**, copyright 2026 Yuval Greenfield; see [LICENSE](../LICENSE). OpenSCAD is **GPL-2.0-or-later** with its upstream exception, preserved separately in [licenses/OpenSCAD-COPYING.txt](../licenses/OpenSCAD-COPYING.txt). MIT is GPL-compatible, but it does not relicense OpenSCAD. The Pages build loads the compiler directly from upstream. Distributions that include the compiler, such as the Node build, must satisfy the applicable GPL terms, including complete corresponding source. See [third-party notices](../THIRD_PARTY_NOTICES.md).
