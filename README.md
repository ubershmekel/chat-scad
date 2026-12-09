# chat-scad

<img src="assets/favicon.svg" width="96" height="96" alt="chat-scad logo: a blue cube between code braces">

Preview OpenSCAD models in your browser, or open `.scad` files directly inside ChatGPT with the included plugin.

**[Web viewer](https://ubershmekel.github.io/chat-scad/)** · [Sample model](samples/bracket.scad)

The hosted viewer loads its compiler from OpenSCAD Playground. Compilation runs on your device; an internet connection is needed to load the engine.

## Using the viewer

Drop a `.scad` file into the window, choose **Open .scad**, or open **Sample** to choose an example. The sample links are generated from every `.scad` file in `samples/`. Compilation happens in your browser; your model stays on your device.

- Drag to rotate freely, right-drag to pan, and scroll to zoom.
- The bottom panel has **View**, **Params**, **Source**, **Sample**, and **Export** tabs, leaving the model unobscured. **Open .scad** is a standard keyboard-accessible button.
- **View** contains **Zoom to fit** and native checkboxes for appearance and animation. **Auto rotate model** and **Auto rotate lights** are adjacent and both on by default. They rotate in opposite directions with a one-minute period; exports keep their original coordinates.
- **Render mode** offers **Shaded**, **Wireframe**, and **Shaded + wireframe** to inspect triangle lines over filled, shaded faces. Toggle **No shadows** to remove cast shadows and cavity darkening. **Preview colors** lets you pick the default yellow **Body** and green **Cut faces** colors or reset them. These controls update immediately and apply to subsequent renders; other source colors and export colors stay unchanged.
- **Reset params** in **Params** restores the model’s originally loaded values, including expressions, and clears parameter overrides from the URL. Shared links reset to the underlying model’s defaults. Other source edits and module visibility choices are preserved.
- **Params** lists top-level variables. Numbers have an input and a 0.5×–2× slider that applies on release, then recenters at 1× around the new value. Strings have editable inputs with native suggestions from comments such as `part = "plate"; // [plate,pyramid,handle]`. Booleans use checkboxes; arrays and calculated expressions remain editable as OpenSCAD text. Changes update the source and render automatically, preserving module visibility choices.
- Open **Source** to edit, then **Render changes** (Ctrl/⌘ + Enter). Compiler output and errors appear in this tab too. Open **Export** for STL, colored 3MF, or editable `.scad` source.
- Inside **View**, **Objects** lists the same disconnected solids detected for export. Show or hide each object instantly without recompiling, or use **Show all objects** to restore the layout. **Export** has independent object checkboxes for STL and both 3MF formats, plus optional names shared with View. Touching or fused geometry stays together. Object names, visibility, and export selections reset on each render.
- **Modules (source)** in **View** lets you disable a shape definition and all its calls, then recompiles. Click its line number to edit it. The list includes helper and inactive modules. Source edits reset module choices; source downloads and mesh exports reflect disabled modules.
- Choose [wide_dreidel_v6.scad](samples/wide_dreidel_v6.scad) from **Sample**, then uncheck `handle` or `pyramid` in **View** to hide either part.

Open a URL directly with `?open=./wide_dreidel_v6.scad` or `?open=https%3A%2F%2Fexample.com%2Fmodel.scad`. Relative URLs resolve from the viewer page (including its hosting subpath). Absolute HTTP(S) URLs must return raw SCAD and allow browser CORS requests; no credentials are sent. Source downloads are limited to 2 MiB. For example: [open the dreidel in the web viewer](https://ubershmekel.github.io/chat-scad/?open=./wide_dreidel_v6.scad).

Add `#p.<name>=<value>` in the URL fragment to override top-level variables, for example [a Benchy with custom text and scale](https://ubershmekel.github.io/chat-scad/?open=./benchy.scad#p.stern_text=My+Boat&p.model_scale=1.5). Strings use plain text without quotes, numbers use decimal notation, booleans use `true` or `false`, and arrays or expressions use OpenSCAD syntax. URL-encode special characters (such as `%23` for `#` and `%2B` for `+`). Unknown names and invalid values show an error. Separate fragment fields with `&`. Legacy `?param.*` overrides still load; fragment `p.*` values take precedence, and edits write only the new format.

For samples and models opened by URL, edits in **Params** automatically replace the address bar values; copy that URL to share the tweaks. Returning a parameter to its original value removes its override. Only changed values are included. Parameter-only edits in **Source** also update the link; other source edits and opening local files clear the model URL. Share those models with **Download .scad** instead. Links share parameter values; module visibility choices stay local.

To open generated code without hosting a SCAD file, use `#source=` followed by `encodeURIComponent(source)`. For example: [open a cube from source](https://ubershmekel.github.io/chat-scad/#source=cube%2810%29%3B). The source is carried in the URL fragment and is not fetched from a server. It takes precedence over `?open=`; append parameter overrides in the same fragment, such as `#source=...&p.width=20`. Fragment links keep arbitrary source edits shareable in the address bar, while opening a local file clears the fragment. The decoded UTF-8 source limit is 2 MiB, but browser and chat link limits make short models more practical.

Copy and paste this prompt into ChatGPT, then describe the model you want:

```text
Generate self-contained OpenSCAD code and an "Open in Chat SCAD" Markdown link to https://ubershmekel.github.io/chat-scad/#source= followed by the complete code percent-encoded as with JavaScript encodeURIComponent. Encode newlines, %, #, &, and +. Also encode ( as %28 and ) as %29 so Markdown preserves the complete URL. Do not use a sandbox file URL.
```

The link opens the standalone viewer and needs no MCP server or plugin installation.

For shorter links, open **Export → Copy compact link**. This embeds the current source, parameter edits, and module visibility choices in `#sourcez=` using raw DEFLATE compression and unpadded Base64url. No upload or MCP server is needed. The embedded values become the model's defaults when someone opens the link. If clipboard access is unavailable, the viewer shows a selected link for manual copying. Compressed links support the same fragment `p.*` overrides (for example, `#sourcez=...&p.width=20`), source editing, and 2 MiB decoded source limit as `#source=`.

If ChatGPT can run code, copy this prompt to have it generate a compact link directly:

```text
Generate self-contained OpenSCAD code, then run code to encode its UTF-8 bytes with raw DEFLATE (no zlib or gzip wrapper), followed by URL-safe Base64 with trailing = padding removed. Return an "Open in Chat SCAD" Markdown link to https://ubershmekel.github.io/chat-scad/#sourcez= followed by that payload. Compute the payload by running code; do not guess it or use a sandbox file URL. If you cannot run code, use #source= with the complete SCAD text percent-encoded instead, including ( as %28 and ) as %29.
```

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
