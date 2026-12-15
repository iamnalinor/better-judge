declare module "browsercc/dist/clang.js" {
  type Tool = {
    FS: {
      writeFile: (path: string, data: string | Uint8Array) => void;
      readFile: (path: string) => Uint8Array<ArrayBuffer>;
    };
    callMain: (args: string[]) => number;
  };
  export default function instantiate(options: {
    thisProgram?: string;
    instantiateWasm?: (
      imports: WebAssembly.Imports,
      ready: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void,
    ) => void;
    locateFile?: (name: string) => string;
    printErr: (text: string) => void;
    print: (text: string) => void;
  }): Promise<Tool>;
}
declare module "browsercc/dist/lld.js" {
  export { default } from "browsercc/dist/clang.js";
}
