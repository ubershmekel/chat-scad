# Verified API and platform notes

Verified on **2026-12-06** against the official documentation, OpenAI MCP Extensions repository, installed SDK declarations, and upstream OpenSCAD Playground configuration.

## File extension registration

The MCP tool carries:

```ts
_meta: {
  ui: {
    resourceUri: 'ui://chat-scad/viewer.html',
    visibility: ['app'],
  },
  'openai/ui': {
    entrypoints: [{ type: 'file', extensions: ['.scad'] }],
  },
}
```

Use the leading dot. The high-level extensions page contains a dotless example, but the formal specification requires the extension form of HTML's `accept` attribute. The implementation follows the formal specification and SDK schema.

The host invokes the tool and sends the UI `ui/notifications/tool-input` containing `{ file: { name, resourceUri } }`. `OpenAIFileEntrypointInputSchema` validates that envelope. The listener is installed before `app.connect()` so the initial file is not missed. The tool's response is empty because opening the viewer does not require server computation.

References: [file entrypoint specification](https://github.com/openai/mcp-extensions/blob/main/docs/spec.md#file-extension-entrypoint), [TypeScript SDK guide](https://github.com/openai/mcp-extensions/blob/main/typescript/README.md#file-extension-handlers), [official extensions overview](https://developers.openai.com/plugins/build/extensions).

## Receiving the actual file

`resourceUri` is an opaque identifier, not a URL or filesystem path. The viewer uses:

```ts
const extensions = new OpenAIExtensions(app);
const result = await extensions.resources.read({
  uri: input.file.resourceUri,
  representation: 'text',
});
```

The resources capability is available when the host advertises `experimental['openai/resource']`. ChatGPT intercepts this resource read and serves the opened file. The MCP server implements no filesystem proxy. The decoder accepts UTF-8 text and base64 blob responses, enforces source size, and rejects missing/ambiguous contents.

## Iframe, WebAssembly and worker security

The standard MCP Apps CSP metadata currently exposes origin allowlists (`connectDomains`, `resourceDomains`, `frameDomains`, `baseUriDomains`). It does **not** expose a standardized `wasmUnsafeEval` or `workerDomains` switch in the pinned SDK. Those names appear in open proposals; this implementation does not claim they are supported APIs.

The architecture therefore uses two documents:

1. The MCP App wrapper bundles the official host SDK inline and requests `ui.csp.frameDomains: [PUBLIC_ORIGIN]`. It contains no WASM or workers.
2. The wrapper embeds `PUBLIC_ORIGIN/?embedded=1`. This ordinary HTTPS document has its own response CSP and starts a same-origin module worker. Its compiler JS and WASM are served from that same origin.

The viewer's response CSP is:

```text
default-src 'none';
script-src 'self' 'wasm-unsafe-eval';
worker-src 'self';
connect-src 'self' https: http:;
style-src 'self';
img-src 'self' data:;
base-uri 'none';
form-action 'none'
```

The Node/MCP build uses no JavaScript `eval`, blob worker, multithreading, SharedArrayBuffer, or cross-origin compiler fetch. The wrapper's explicit sandbox grants `allow-scripts allow-same-origin` to the child; the host must also allow the relevant ancestor sandbox permissions. Browser sandbox restrictions propagate to descendants, so a host can still prevent this from working. Neither response headers nor HTML can override the host's policy.

The separate standalone **Pages build** fetches the compiler JS and WASM directly from `https://openscad.ochafik.com/`, without bundling them into the published artifact. Its document CSP adds `blob:` to `script-src`. Both builds permit HTTP(S) connections for the standalone `?open=` source loader; cross-origin source fetches still require CORS and omit credentials and referrers. `src/upstream-compiler.ts` verifies both compiler SHA-256 hashes before importing the loader blob or instantiating WASM. It passes the verified WASM bytes to the loader, uses anonymous requests with no referrer, and sends no model source upstream. This delivery mode requires internet access and upstream availability; changed files fail closed with a checksum error. The MCP host and its CSP metadata are unchanged.

Messages validate the exact sending window and a random per-view channel. The wrapper also checks the viewer's exact origin and sends file content only to that origin. The child learns the parent's origin from the first authenticated message. Opaque host origins require `targetOrigin: '*'` on replies; the window/channel checks still bind the exchange. No source is put in iframe URLs, query parameters, or logs.

ChatGPT's current documentation permits iframe pages from the MCP server's own registrable domain. This project uses exactly the same origin. Directory submission still requires an iframe justification and review; embedding does not guarantee approval. A suitable justification is: “The first-party viewer frame provides a controlled CSP for the existing OpenSCAD WASM compiler and its cancellable worker. It is hosted and controlled with the MCP endpoint.”

References: [MCP Apps CSP types](https://github.com/modelcontextprotocol/ext-apps/blob/main/src/spec.types.ts), [WASM support proposal](https://github.com/modelcontextprotocol/ext-apps/issues/605), [worker support proposal](https://github.com/modelcontextprotocol/ext-apps/issues/566), [OpenAI iframe guidance](https://developers.openai.com/plugins/build/chatgpt-ui#configure-content-security-policy-csp).

## Model export

In standalone mode, export uses a local Blob download. In an embedded host, the child transfers the selected file bytes back to the wrapper, which calls `app.downloadFile()` with an embedded `model/stl` or `model/3mf` resource. A sandboxed anchor download is not assumed to work. Hosts without the download capability see disabled export buttons; host cancellation/denial is displayed as an error. Host resource/message size limits may restrict large exports below the prototype's mesh limit.

3MF uses the [Core package format](https://github.com/3MFConsortium/spec_core): a ZIP with a model part, content types, and a package relationship. Shared vertices are welded, units are millimeters, and compiler colors are preserved as base-material face properties when the source contains a `color()` call outside comments and strings. Otherwise color data, including OpenSCAD's default yellow and green, is omitted so that Bambu Studio does not open its color-matching dialog on import. It includes no slicer-specific printer configuration or preview texture.

## ChatGPT plans and platforms

The OpenAI extensions support matrix currently lists **file entrypoints and host file resources on desktop only**, with no support on Work web, iOS, or Android. In that matrix “web” means the Work browser, excluding classic ChatGPT. Do not infer classic ChatGPT web support from ordinary MCP Apps support.

OpenAI's current custom-server help article documents full MCP support for Business and Enterprise/Edu. Business creation/publishing is restricted to admins/owners; Enterprise/Edu can grant creation rights through RBAC, while publishing remains an admin/owner action. It separately says Pro can build Apps SDK apps and connect read/fetch custom MCP servers. This plugin is read-only, but those statements do not guarantee file-entrypoint availability on every Pro account, nor document universal Free/Plus access. Check the installed client's Plugins controls and workspace policy.

Connection creation and desktop file opening are separate surfaces: add the endpoint through the documented Plugins flow, then test file clicks in the supported desktop experience. The current connection flow does not require a global Developer Mode toggle. Public deployment or a supported tunnel is required for MCP reachability; the viewer still requires its own browser-reachable origin.

References: [OpenAI platform support](https://github.com/openai/mcp-extensions/blob/main/docs/spec.md#platform-support), [custom MCP server availability](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt), [connect and test](https://developers.openai.com/plugins/deploy/connect-chatgpt).

## Claude compatibility

Anthropic documents MCP Apps interactive connectors and a standard JSON-RPC iframe bridge. No equivalent to OpenAI's `openai/ui` file-extension registration or `openai/resource` host file access is documented in the sources checked. Claude's file-transfer help also says custom connectors are excluded from that feature.

The optional `preview_scad_source` tool uses ordinary source arguments and the shared MCP Apps UI resource. It does not depend on OpenAI file resources. Its protocol path passes the local browser harness; it has not been certified in a live Claude session. The host must support MCP Apps, approve the viewer frame origin, and permit WASM/workers in that child. This fallback cannot promise native `.scad` attachment click handling.

References: [Claude interactive connectors](https://claude.com/resources/articles/interactive-connectors-full-tool), [custom connector setup](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp), [Claude file-transfer restrictions](https://support.claude.com/en/articles/18534325-send-files-to-connected-apps-and-save-files-from-them).

## Compiler provenance and SDK versions

The setup script uses `OpenSCAD-2025.03.25.wasm24456-WebAssembly-web.zip`, as referenced by [OpenSCAD Playground's configuration](https://github.com/openscad/openscad-playground/blob/main/libs-config.json), with SHA-256 `0968af31b9c9b3bba68d9031de1695ccae51c32231a1aab4ef27b18c86379f3b`. Mesh compilation uses `--backend=Manifold --export-format=off` to preserve face colors, as Playground does. Models using `part(name)` first export an evaluated CSG tree with temporary part markers, then compile each named part separately from the original source with its transforms and colors, avoiding precision loss from serialized CSG. Discovery defaults to `$preview=false` to match mesh export. Parts keep their source names and identities in 3MF; models with no active part calls use disconnected-solid detection. The worker uses Three.js STLExporter for an untextured binary STL of the original coordinates. Each compiler invocation gets a fresh Emscripten runtime after `callMain`; the outer worker remains cancellable. See [named-part rules](guide.md#named-parts).

OpenAI Extensions 0.2.1 currently expects MCP server SDK 2.x and MCP Apps 1.7.5/SDK 1.x for the frontend. That mixed SDK dependency set is intentional and matches the official package's peer dependencies. The server uses the official SDK 2 HTTP handler with stateless legacy fallback. Zod is overridden to a patched 4.6.6+ release because the extensions package pins an older vulnerable version. Typechecking, actual MCP requests, and browser integration tests verify compatibility with the lockfile.
