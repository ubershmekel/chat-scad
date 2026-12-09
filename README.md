# chat-scad

<img src="assets/favicon.svg" width="96" height="96" alt="chat-scad logo: a blue cube between code braces">

Preview OpenSCAD models in your browser, or open `.scad` files directly inside ChatGPT with the included plugin.

**[Web viewer](https://ubershmekel.github.io/chat-scad/)** · [Sample model](samples/bracket.scad)

The hosted viewer loads its compiler from OpenSCAD Playground. Compilation runs on your device; an internet connection is needed to load the engine.

## Using the viewer

Drop a `.scad` file into the window, choose **Open .scad**, or open **Sample** to choose an example. The sample links are generated from every `.scad` file in `samples/`. Compilation happens in your browser; your model stays on your device.

- Drag to rotate freely, right-drag to pan, and scroll to zoom.
- The bottom panel has **View**, **Params**, **Source**, **Sample**, and **Export** tabs, leaving the model unobscured. **Open .scad** is a standard keyboard-accessible button.
- **View** contains **Zoom to fit** and native checkboxes for appearance and animation. **Auto rotate model** and **Auto rotate lights** are adjacent and both on by default, or off when the system asks for reduced motion. They rotate in opposite directions with a one-minute period; exports keep their original coordinates.
- **Render mode** offers **Shaded**, **Wireframe**, and **Shaded + wireframe** to inspect triangle lines over filled, shaded faces. Uncheck **Show shadows** to remove cast shadows and cavity darkening. **Preview colors** lets you pick the default yellow **Body** and green **Cut faces** colors or reset them. These controls update immediately and apply to subsequent renders; other source colors and export colors stay unchanged.
- **Reset params** in **Params** restores the model’s originally loaded values, including expressions, and clears parameter overrides from the URL. Shared links reset to the underlying model’s defaults. Other source edits and module visibility choices are preserved.
- **Params** lists top-level variables. Numbers have an input and a 0.5×–2× slider that applies on release, then recenters at 1× around the new value. Strings have editable inputs with native suggestions from comments such as `part = "plate"; // [plate,pyramid,handle]`. Booleans use checkboxes; arrays and calculated expressions remain editable as OpenSCAD text. Changes update the source and render automatically, preserving module visibility choices.
- Open **Source** to edit, then **Render changes** (Ctrl/⌘ + Enter). Compiler output and errors appear in this tab too. Open **Export** for STL, colored 3MF, or editable `.scad` source.
- Name objects in source with `part("Body") { ... }` and `part("Handle") { ... }`. Named parts stay separate even when touching or overlapping; their names appear in **View** and **Export**, with no naming fields. View visibility and export selections are independent and reset on each render. Models without `part()` still use automatically detected disconnected solids. See [named-part rules](docs/guide.md#named-parts).
- **Modules (source)** in **View** lets you disable a shape definition and all its calls, then recompiles. Click its line number to edit it. The list includes helper and inactive modules. Source edits reset module choices; source downloads and mesh exports reflect disabled modules.
- Choose [wide_dreidel_v6.scad](samples/wide_dreidel_v6.scad) from **Sample**, then uncheck `handle` or `pyramid` in **View** to hide either part.

Open a URL directly with `?open=./wide_dreidel_v6.scad` or `?open=https%3A%2F%2Fexample.com%2Fmodel.scad`. Relative URLs resolve from the viewer page (including its hosting subpath). Absolute HTTP(S) URLs must return raw SCAD and allow browser CORS requests; no credentials are sent. Source downloads are limited to 2 MiB. For example: [open the dreidel in the web viewer](https://ubershmekel.github.io/chat-scad/?open=./wide_dreidel_v6.scad).

Add `#p.<name>=<value>` in the URL fragment to override top-level variables, for example [a Benchy with custom text and scale](https://ubershmekel.github.io/chat-scad/?open=./benchy.scad#p.stern_text=My+Boat&p.model_scale=1.5). Strings use plain text without quotes, numbers use decimal notation, booleans use `true` or `false`, and arrays or expressions use OpenSCAD syntax. URL-encode special characters (such as `%23` for `#` and `%2B` for `+`). Unknown names and invalid values show an error. Separate fragment fields with `&`. Legacy `?param.*` overrides still load; fragment `p.*` values take precedence, and edits write only the new format.

For samples and models opened by URL, edits in **Params** automatically replace the address bar values; copy that URL to share the tweaks. Returning a parameter to its original value removes its override. Only changed values are included. Parameter-only edits in **Source** also update the link; other source edits and opening local files clear the model URL. Share those models with **Download .scad** instead. Links share parameter values; module visibility choices stay local.

Copy this prompt into ChatGPT, then describe the model you want:

```text
Create self-contained OpenSCAD for my model. Wrap all printable geometry in named part("Descriptive name") { ... } blocks. Keep Boolean operations inside each part and do not nest parts. Include module part(name) { children(); } for compatibility. Return an "Open in Chat SCAD" Markdown link to https://ubershmekel.github.io/chat-scad/#sourcez= followed by the UTF-8 source encoded with raw DEFLATE and unpadded Base64url. Compute the payload. If compression fails, use #source= with the full source percent-encoded, including parentheses.
```

Use **Export → Copy compact link** to share your current model.

Text uses bundled Liberation Sans, Serif, and Mono fonts, each in regular, bold, italic, and bold italic styles. They are loaded into the compiler automatically in both the hosted and local viewer; fonts installed on your computer are not available to the browser compiler. Other font names use Fontconfig fallback, which may change the lettering's appearance and dimensions. Custom fonts, external libraries, and imported files aren't supported yet.

## Run locally

Install Node.js 22 or newer, then run:

```sh
npm ci
npm run setup:wasm
npm run dev
```

Open [localhost:3000](http://localhost:3000). On PowerShell, use `npm.cmd` if `npm` is blocked by your execution policy.

## ChatGPT and Claude

The plugin adds automatic `.scad` file previews in supported ChatGPT desktop clients. Claude can use an optional source-preview tool. Both integrations need a separately hosted MCP server.

See the [setup, deployment, and installation guide](docs/guide.md) for instructions, or [platform notes](docs/api-notes.md) for compatibility and account restrictions.

## License

Our code is [MIT](LICENSE). OpenSCAD retains its GPL license; distributions that include the compiler must meet its source and licensing requirements. See [third-party notices](THIRD_PARTY_NOTICES.md).
