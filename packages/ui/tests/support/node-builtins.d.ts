declare module "node:fs" {
  export function readFileSync(path: string | URL, encoding: "utf8"): string;
}

declare module "node:module" {
  export function createRequire(filename: string | URL): {
    readonly resolve: (id: string) => string;
  };
}
