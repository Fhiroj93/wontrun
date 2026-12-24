import fs from "node:fs";
import os from "node:os";
import path from "node:path";
/** Writes a small project into a temporary folder. */
export function project(files: Record<string, string>): string {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "wontrun-")));
  for (const [f, t] of Object.entries(files)) {
    fs.mkdirSync(path.join(d, path.dirname(f)), { recursive: true });
    fs.writeFileSync(path.join(d, f), t);
  }
  return d;
}
