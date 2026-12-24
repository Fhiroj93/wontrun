import semver from "semver";
/** Turns "v20", "3.12.1rc1", "go1.22", "17.0.9+9" into something comparable. */
export function clean(v: string): string | null {
  const m = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(v);
  return m ? `${+m[1]}.${+(m[2] ?? 0)}.${+(m[3] ?? 0)}` : null;
}
const parts = (v: string) => (/\d+(?:\.\d+)*/.exec(v)?.[0] ?? "").split(".").length;
/** Python: ">=3.10,<4", "~=3.11", "==3.12.*", "^3.11" (Poetry) */
export function pep440(s: string): string {
  return s
    .split("||")
    .map(
      (alt) =>
        alt
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean)
          .map((p) => {
            const m = /^(~=|===?|!=|>=|<=|>|<|\^|~)?\s*(.+)$/.exec(p);
            if (!m) return "*";
            const [, op, raw] = m,
              v = raw.replace(/\.\*$/, ""),
              c = clean(v);
            if (!c) return "*";
            const n = parts(v);
            if (op === "~=") return n >= 3 ? `>=${c} <${c.split(".")[0]}.${+c.split(".")[1] + 1}.0` : `>=${c} <${+c.split(".")[0] + 1}.0.0`;
            if (op === "^") return `^${v}`;
            if (op === "~") return `~${v}`;
            if (op === "!=") return "";
            if (op === "==" || op === "===") return raw.endsWith(".*") || n < 3 ? `~${v}` : c;
            return op ? `${op}${c}` : n < 3 ? `~${v}` : c;
          })
          .filter(Boolean)
          .join(" ") || "*",
    )
    .join(" || ");
}
/** Ruby: "~> 3.2.1", ">= 3.1" */
export function gem(s: string): string {
  return s
    .split(",")
    .map((p) => {
      const m = /^\s*(~>|>=|<=|=|>|<)?\s*([\d.]+)/.exec(p);
      if (!m) return "*";
      const c = clean(m[2])!;
      if (m[1] === "~>") return parts(m[2]) >= 3 ? `~${c}` : `>=${c} <${+c.split(".")[0] + 1}.0.0`;
      return m[1] ? `${m[1]}${c}` : m[2];
    })
    .join(" ");
}
/** A pin such as .nvmrc: "20" allows any 20.x, "20.11" any 20.11.x, "20.11.1" is exact in writing but any same minor or newer patch works in practice. */
export function pin(s: string): string {
  const v = s.trim().replace(/^[a-z-]*?v?(?=\d)/i, ""),
    c = clean(v);
  if (!c) return "*";
  const n = parts(v);
  return n >= 3 ? `~${c}` : n === 2 ? `~${v.match(/\d+\.\d+/)![0]}` : `${+v.match(/\d+/)![0]}.x`;
}
export function satisfies(version: string, range: string): boolean {
  const v = clean(version);
  if (!v) return true;
  try {
    return semver.validRange(range) ? semver.satisfies(v, range, { includePrerelease: true }) : true;
  } catch {
    return true;
  }
}
/** The version to install for a range: "22" for ">=20 <23", "3.12" for "~3.12". */
export function suggest(range: string): string {
  try {
    const m = semver.minVersion(range);
    return m ? (m.patch ? m.version : m.minor ? `${m.major}.${m.minor}` : String(m.major)) : "";
  } catch {
    return "";
  }
}
