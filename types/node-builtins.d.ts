// Minimal declarations for the Node.js built-ins this project uses. The project deliberately has
// zero npm dependencies (including @types/node), so only the surface we call is described here.

interface ImportMeta {
  readonly dirname: string;
  readonly filename: string;
}

declare const process: {
  env: Record<string, string | undefined>;
  exitCode: number | undefined;
  exit(code?: number): never;
  on(event: 'SIGTERM' | 'SIGINT', listener: () => void): unknown;
};

declare module 'node:http' {
  export interface IncomingMessage extends AsyncIterable<Uint8Array> {
    headers: Record<string, string | string[] | undefined>;
    url?: string;
    method?: string;
    socket: { remoteAddress?: string };
  }
  export interface ServerResponse {
    readonly headersSent: boolean;
    writeHead(status: number, headers?: Record<string, string>): this;
    end(chunk?: Uint8Array | string): this;
  }
  export interface Server {
    listen(port: number, host: string, callback?: () => void): this;
    close(callback?: (error?: Error) => void): this;
    address(): { port: number; address: string; family: string } | string | null;
  }
  export function createServer(
    listener: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>,
  ): Server;
}

declare module 'node:fs/promises' {
  export interface Dirent {
    name: string;
    isDirectory(): boolean;
  }
  export function readdir(path: string, options: { withFileTypes: true }): Promise<Dirent[]>;
  export function readFile(path: string): Promise<Uint8Array>;
  export function readFile(path: string, encoding: 'utf8'): Promise<string>;
  export function writeFile(path: string, data: string | Uint8Array): Promise<void>;
  export function mkdir(path: string, options: { recursive: true }): Promise<string | undefined>;
  export function rm(
    path: string,
    options: { recursive?: boolean; force?: boolean },
  ): Promise<void>;
  export function cp(
    source: string,
    destination: string,
    options: { recursive: true },
  ): Promise<void>;
}

declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string;
}

declare module 'node:path' {
  export const sep: string;
  export function join(...paths: string[]): string;
  export function dirname(path: string): string;
  export function extname(path: string): string;
  export function relative(from: string, to: string): string;
  export function normalize(path: string): string;
}

declare module 'node:zlib' {
  export const constants: { readonly BROTLI_PARAM_QUALITY: number };
  export function gzipSync(data: Uint8Array, options?: { level?: number }): Uint8Array;
  export function brotliCompressSync(
    data: Uint8Array,
    options?: { params?: Record<number, number> },
  ): Uint8Array;
}

declare module 'node:crypto' {
  export interface Hash {
    update(data: Uint8Array | string): Hash;
    digest(encoding: 'base64url' | 'hex'): string;
  }
  export function createHash(algorithm: 'sha256'): Hash;
}

declare module 'node:module' {
  export function stripTypeScriptTypes(
    code: string,
    options?: { mode?: 'strip' | 'transform'; sourceMap?: boolean; sourceUrl?: string },
  ): string;
}

declare module 'node:test' {
  type Body = () => void | Promise<void>;
  export function describe(name: string, body: Body): void;
  export function it(name: string, body: Body): void;
  export function before(body: Body): void;
  export function after(body: Body): void;
}

declare module 'node:assert/strict' {
  interface Assert {
    (value: unknown, message?: string): asserts value;
    ok(value: unknown, message?: string): asserts value;
    equal<T>(actual: unknown, expected: T, message?: string): asserts actual is T;
    notEqual(actual: unknown, expected: unknown, message?: string): void;
    deepEqual<T>(actual: unknown, expected: T, message?: string): asserts actual is T;
    match(value: string, pattern: RegExp, message?: string): void;
    doesNotMatch(value: string, pattern: RegExp, message?: string): void;
    throws(fn: () => unknown, expected?: RegExp, message?: string): void;
    doesNotThrow(fn: () => unknown, message?: string): void;
    rejects(fn: () => Promise<unknown>, expected?: RegExp, message?: string): Promise<void>;
  }
  const assert: Assert;
  export default assert;
}
