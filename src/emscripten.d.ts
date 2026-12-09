declare module '*openscad.js' {
  type Module = {
    FS: {
      mkdir(path: string): void;
      writeFile(path: string, data: string | Uint8Array): void;
      readFile(path: string): Uint8Array;
    };
    ENV: Record<string, string>;
    callMain(args: string[]): number;
  };
  export default function OpenSCAD(options: {
    noInitialRun: boolean;
    wasmBinary?: Uint8Array;
    locateFile: (name: string) => string;
    print: (line: string) => void;
    printErr: (line: string) => void;
  }): Promise<Module>;
}
