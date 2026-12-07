# Third-party software

This project reuses these components without implementing an OpenSCAD compiler:

Original chat-scad source code is MIT-licensed; see [LICENSE](LICENSE). MIT is GPL-compatible. This does not relicense OpenSCAD or make the complete compiler-containing application MIT-only. Distribute a combined GPL-covered work under the applicable GPL terms, preserving each component's notices and providing complete corresponding source.

| Component | License | Source |
| --- | --- | --- |
| OpenSCAD compiler | GPL-2.0-or-later, with upstream exception in COPYING | [OpenSCAD source](https://github.com/openscad/openscad) |
| OpenSCAD WASM build | OpenSCAD and bundled dependency licenses apply | [Official build archive](https://files.openscad.org/playground/OpenSCAD-2025.03.25.wasm24456-WebAssembly-web.zip) |
| OpenAI MCP Extensions | Apache-2.0 | [Repository](https://github.com/openai/mcp-extensions) |
| MCP server SDK 2.x | Apache-2.0 | [SDK](https://github.com/modelcontextprotocol/typescript-sdk) |
| MCP TypeScript SDK 1.x / MCP Apps | MIT | [SDK](https://github.com/modelcontextprotocol/typescript-sdk), [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) |
| Three.js | MIT | [Repository](https://github.com/mrdoob/three.js) |
| Zod | MIT | [Repository](https://github.com/colinhacks/zod) |
| fflate (ZIP packaging) | MIT | [Repository](https://github.com/101arrowz/fflate) |

The build retains esbuild's bundled dependency legal comments in the generated JavaScript. The compiler's original license is preserved in [licenses/OpenSCAD-COPYING.txt](licenses/OpenSCAD-COPYING.txt) and served beside the assets as `OPENSCAD-COPYING.txt`. Preserve these notices when distributing the built viewer.

The compiler's dependency/build sources are maintained by [OpenSCAD](https://github.com/openscad/openscad) and its [WASM port](https://github.com/DSchroer/openscad-wasm). The pinned binary is downloaded unmodified. When redistributing it, provide the complete corresponding source, including the build's dependencies and scripts, or another GPL-compliant source offer. An upstream repository link alone does not establish that obligation has been met for a distributed binary.

The pinned WASM identifies its compiler revision as `ce5039f8a` ([full commit](https://github.com/openscad/openscad/commit/ce5039f8a9545ad5a8cf197b3ca11c0939bc67f1)); its release recipe is in that revision's `.circleci/config.yml`. The build uses an external `openscad/wasm-base` image. This repository has not verified a complete matching dependency source archive. Public Pages deployment therefore stays disabled until the publisher supplies and verifies one, as described in the [deployment guide](docs/guide.md#github-pages-standalone-viewer). Changing our source license to GPL would not remove this source-distribution requirement.
