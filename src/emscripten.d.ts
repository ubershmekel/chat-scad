declare module '*openscad.js' {
  type Module = {
    FS: {
      writeFile(path: string, data: string): void;
      readFile(path: string): Uint8Array;
    };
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
