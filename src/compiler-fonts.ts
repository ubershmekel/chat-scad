import { unzipSync } from 'fflate';

type FontModule = {
  FS: {
    mkdir(path: string): void;
    writeFile(path: string, data: string | Uint8Array): void;
  };
  ENV: Record<string, string>;
};

// Fonts belong to the compiler's filesystem, not the browser's CSS font set.
// Configure Fontconfig before callMain() first initializes its font cache.
export function installCompilerFonts(module: FontModule, archive: Uint8Array) {
  const files = unzipSync(archive);
  module.FS.mkdir('/fonts');
  for (const family of ['Sans', 'Serif', 'Mono']) {
    for (const style of ['Regular', 'Bold', 'Italic', 'BoldItalic']) {
      const name = `Liberation${family}-${style}.ttf`;
      const bytes = files[name];
      if (!bytes?.length) throw new Error(`Font archive is missing ${name}. Reload the viewer to try again.`);
      module.FS.writeFile(`/fonts/${name}`, bytes);
    }
  }
  module.FS.writeFile('/fonts/fonts.conf', `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <dir>/fonts</dir>
  <cachedir>/tmp/fontconfig</cachedir>
  <alias><family>sans-serif</family><prefer><family>Liberation Sans</family></prefer></alias>
  <alias><family>serif</family><prefer><family>Liberation Serif</family></prefer></alias>
  <alias><family>monospace</family><prefer><family>Liberation Mono</family></prefer></alias>
</fontconfig>`);
  module.ENV.FONTCONFIG_FILE = '/fonts/fonts.conf';
}

export async function loadCompilerFonts(url: URL): Promise<Uint8Array> {
  const response = await fetch(url, { credentials: 'omit' });
  if (!response.ok) throw new Error(`Font download failed: HTTP ${response.status}. Reload the viewer to try again.`);
  return new Uint8Array(await response.arrayBuffer());
}
