# Third-party software

This project reuses these components without implementing an OpenSCAD compiler:

| Component | License | Source |
| --- | --- | --- |
| OpenSCAD compiler | GPL-2.0-or-later, with upstream exception in COPYING | [OpenSCAD source](https://github.com/openscad/openscad) |
| OpenSCAD WASM build | OpenSCAD and bundled dependency licenses apply | [Official build archive](https://files.openscad.org/playground/OpenSCAD-2025.03.25.wasm24456-WebAssembly-web.zip) |
| OpenAI MCP Extensions | Apache-2.0 | [Repository](https://github.com/openai/mcp-extensions) |
| MCP server SDK 2.x | Apache-2.0 | [SDK](https://github.com/modelcontextprotocol/typescript-sdk) |
| MCP TypeScript SDK 1.x / MCP Apps | MIT | [SDK](https://github.com/modelcontextprotocol/typescript-sdk), [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) |
| Three.js | MIT | [Repository](https://github.com/mrdoob/three.js) |
| Zod | MIT | [Repository](https://github.com/colinhacks/zod) |

The build retains esbuild's bundled dependency legal comments in the generated JavaScript. Compiler COPYING is served at `/OPENSCAD-COPYING.txt`. Preserve these notices when distributing the built viewer.

The compiler's dependency/build sources are maintained by [OpenSCAD](https://github.com/openscad/openscad) and its [WASM port](https://github.com/DSchroer/openscad-wasm). The pinned binary is downloaded unmodified. When redistributing it, provide the complete corresponding source, including the build's dependencies and scripts, or another GPL-compliant source offer. An upstream repository link alone does not establish that obligation has been met for a distributed binary.
