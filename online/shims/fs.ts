/** The files of the project that the visitor chose, held in memory. */
const files = new Map<string, string | null>(),
  dirs = new Map<string, Set<string>>();
export const ROOT = "/project";
export function mount(all: Map<string, string | null>) {
  files.clear();
  dirs.clear();
  dirs.set(ROOT, new Set());
  for (const [name, text] of all) {
    const parts = `${ROOT}/${name}`.split("/");
    files.set(parts.join("/"), text);
    for (let i = parts.length - 1; i > 1; i--) {
      const d = parts.slice(0, i).join("/");
      if (!dirs.has(d)) dirs.set(d, new Set());
      dirs.get(d)!.add(parts[i]);
    }
  }
}
const clean = (p: string) => p.replace(/\/+$/, "") || "/";
const missing = (p: string) => Object.assign(new Error(`ENOENT: ${p}`), { code: "ENOENT" });
const stat = (p: string) => {
  const f = files.has(clean(p)),
    d = dirs.has(clean(p));
  if (!f && !d) throw missing(p);
  return {
    isFile: () => f,
    isDirectory: () => d && !f,
    size: files.get(clean(p))?.length ?? 0,
    uid: 1000,
    mode: 0o755,
    mtimeMs: Date.now(),
  };
};
const refuse = () => {
  throw new Error("The web version changes nothing");
};
const fs = {
  constants: { X_OK: 1 },
  statSync: stat,
  lstatSync: stat,
  accessSync: (p: string) => void stat(p),
  existsSync: (p: string) => files.has(clean(p)) || dirs.has(clean(p)),
  realpathSync: (p: string) => p,
  readFileSync(p: string) {
    const t = files.get(clean(p));
    if (t === undefined || t === null) throw missing(p);
    return t;
  },
  readdirSync(p: string, o?: { withFileTypes?: boolean }) {
    const d = dirs.get(clean(p));
    if (!d) throw missing(p);
    const names = [...d].sort();
    return o?.withFileTypes
      ? names.map((name) => ({ name, isDirectory: () => dirs.has(`${clean(p)}/${name}`), isFile: () => !dirs.has(`${clean(p)}/${name}`) }))
      : names;
  },
  statfsSync: () => ({ bavail: 1e9, bsize: 4096, blocks: 1e9 }),
  writeFileSync: refuse,
  copyFileSync: refuse,
  chmodSync: refuse,
};
export default fs;
