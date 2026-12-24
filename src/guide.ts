import { installCommand, manager } from "./deps";
import type { Result } from "./engine";
import { dirOf, isSide } from "./project";
import { nameOf } from "./runtimes";
import { composeServices } from "./services";
import { usedTools } from "./checks";
/** Setup instructions from what the project really needs, so that they can't go out of date unnoticed. */
export function guide(r: Result): string {
  const p = r.project,
    out: string[] = [],
    needs = new Map<string, { raw: string; source: string }>();
  for (const n of r.needs)
    if (!needs.has(n.tool) || needs.get(n.tool)!.raw === "any version") needs.set(n.tool, { raw: n.raw, source: n.source });
  const pkg = p.json<any>("package.json"),
    name = pkg?.name ?? p.toml<any>("pyproject.toml")?.project?.name ?? p.root.split(/[\\/]/).at(-1),
    svc = composeServices(p, r.env),
    tools = [...usedTools(p)].filter(
      ([t]) => !needs.has(t) && !["python3", "cargo", "curl", "docker-compose"].includes(t) && !(t === "docker" && svc.length),
    );
  out.push(
    `# Setting up ${name}`,
    "",
    "## What you need",
    "",
    ...[...needs].map(([t, n]) => `- ${nameOf(t)}${n.raw === "any version" ? "" : ` ${n.raw}`}`),
    ...(svc.length ? ["- Docker"] : []),
    ...tools.map(([t]) => `- ${t}`),
    "",
    "## Steps",
    "",
  );
  let i = 1;
  const step = (t: string, code?: string) => {
    out.push(`${i++}. ${t}`);
    if (code) out.push("", "   ```bash", ...code.split("\n").map((l) => "   " + l), "   ```");
    out.push("");
  };
  if (p.has(".gitmodules")) step("Download the submodules.", "git submodule update --init --recursive");
  const roots = new Map<string, string>();
  for (const f of p.named("package.json"))
    if (!isSide(f)) {
      const m = manager(p, dirOf(f));
      if (!roots.has(m.root)) roots.set(m.root, installCommand(m.pm, !!m.lock).join(" "));
    }
  const ws = pkg?.workspaces || p.has("pnpm-workspace.yaml");
  for (const [d, c] of roots) if (!d || !ws) step(`Install the packages${d ? ` in \`${d}\`` : ""}.`, d ? `cd ${d}\n${c}` : c);
  const py = p.named("requirements.txt", "pyproject.toml").find((f) => !isSide(f));
  if (py)
    step(
      "Create a Python environment and install the packages.",
      p.named("uv.lock").length
        ? "uv sync"
        : p.named("poetry.lock").length
          ? "poetry install"
          : `python3 -m venv .venv\nsource .venv/bin/activate   # Windows: .venv\\Scripts\\activate\npip install ${py.endsWith(".txt") ? `-r ${py}` : `-e ${dirOf(py) || "."}`}`,
    );
  if (p.named("composer.json").some((f) => !isSide(f))) step("Install the PHP packages.", "composer install");
  if (p.named("Gemfile").some((f) => !isSide(f))) step("Install the Ruby packages.", "bundle install");
  for (const d of r.env.dirs) {
    const ex = r.env.example(d),
      uses = r.env.uses.filter((u) => u.dir === d && !u.test),
      need = [...new Set(uses.filter((u) => u.required).map((u) => u.name))].sort(),
      opt = [...new Set(uses.map((u) => u.name))].filter((n) => !need.includes(n)).sort();
    if (!ex && !need.length) continue;
    const own = ex && dirOf(ex.file) === d;
    step(
      own
        ? `Create your settings file${d ? ` in \`${d}\`` : ""} and fill it in.`
        : `Create a file called \`${d ? d + "/" : ""}.env\` with your settings.`,
      own ? `cp ${ex.file} ${d ? d + "/" : ""}.env` : undefined,
    );
    if (need.length || opt.length)
      out.push(
        ...(need.length
          ? [
              "   | Required setting | Used in |",
              "   |---|---|",
              ...need.map((n) => {
                const u = uses.find((x) => x.name === n)!;
                return `   | \`${n}\` | \`${u.file}\` |`;
              }),
              "",
            ]
          : []),
        ...(opt.length ? [`   Optional: ${opt.map((n) => `\`${n}\``).join(", ")}`, ""] : []),
      );
  }
  if (svc.length) step(`Start ${svc.map((s) => s.name).join(", ")}.`, "docker compose up -d");
  const mig = p.named("schema.prisma").some((f) => !isSide(f))
    ? "npx prisma migrate dev"
    : p.named("manage.py").length
      ? "python manage.py migrate"
      : p.has("bin/rails")
        ? "bin/rails db:prepare"
        : p.has("artisan")
          ? "php artisan key:generate\nphp artisan migrate"
          : p.named("alembic.ini").length
            ? "alembic upgrade head"
            : "";
  if (mig) step("Create the database tables.", mig);
  const sc = pkg?.scripts ?? {},
    pm = manager(p, "").pm,
    start = ["dev", "start", "serve", "develop"].find((x) => sc[x]),
    go = start
      ? `${pm} run ${start}`
      : p.has("manage.py")
        ? "python manage.py runserver"
        : p.has("bin/rails")
          ? "bin/rails server"
          : p.has("artisan")
            ? "php artisan serve"
            : p.has("go.mod")
              ? "go run ."
              : p.has("Cargo.toml")
                ? "cargo run"
                : "";
  if (go) step("Start it.", go);
  if (sc.test) step("Run the tests.", `${pm} test`);
  out.push(
    "## When something doesn't work",
    "",
    "```bash",
    "npx github:Fhiroj93/wontrun",
    "```",
    "",
    "This checks your computer against everything above and tells you what to fix.",
    "",
  );
  return out.join("\n");
}
