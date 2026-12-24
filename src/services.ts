import { dirOf, isOps, isSide, type Project } from "./project";
import type { EnvState } from "./env";
import { howTo } from "./install";
import { holderOf, LINUX, listening, MAC, openPort, run, which, WIN, type Holder } from "./sys";
import type { Finding, Port } from "./types";

const KNOWN: Record<number, string> = {
  5432: "PostgreSQL",
  3306: "MySQL",
  6379: "Redis",
  27017: "MongoDB",
  5672: "RabbitMQ",
  9092: "Kafka",
  9200: "Elasticsearch",
  11211: "Memcached",
  1433: "SQL Server",
  4222: "NATS",
  9000: "MinIO",
  1025: "a mail catcher",
  8123: "ClickHouse",
  7687: "Neo4j",
  6333: "Qdrant",
};
const SCHEME: Record<string, number> = {
  postgres: 5432,
  postgresql: 5432,
  "postgresql+psycopg2": 5432,
  "postgresql+asyncpg": 5432,
  "postgresql+psycopg": 5432,
  mysql: 3306,
  "mysql+pymysql": 3306,
  mysql2: 3306,
  mariadb: 3306,
  redis: 6379,
  rediss: 6379,
  mongodb: 27017,
  amqp: 5672,
  nats: 4222,
  clickhouse: 8123,
  bolt: 7687,
  neo4j: 7687,
};
export interface Service {
  name: string;
  image: string;
  file: string;
  ports: { host: number; inside: number }[];
}
/** Services from compose files. Variables are filled in from .env the way Docker does it. */
export function composeServices(p: Project, s: EnvState): Service[] {
  const out: Service[] = [];
  for (const f of p.files
    .filter((x) => /(^|\/)(docker-)?compose([.-](dev|development|local|override|services))?\.ya?ml$/.test(x))
    .sort((a, b) => a.split("/").length - b.split("/").length || a.length - b.length)) {
    if (isSide(f) || isOps(f)) continue;
    const y = p.yaml<any>(f);
    if (!y?.services || typeof y.services !== "object") continue;
    const dir = dirOf(f),
      fill = (t: unknown) => String(t).replace(/\$\{(\w+)(?::?[-?+]([^}]*))?\}|\$(\w+)/g, (_m, a, d, b) => s.value(a ?? b, dir) || d || "");
    for (const [name, v] of Object.entries<any>(y.services)) {
      const ports: Service["ports"] = [];
      for (const x of v?.ports ?? []) {
        if (typeof x === "object" && x) {
          const h = Number(fill(x.published ?? "")),
            i = Number(x.target);
          if (h && x.protocol !== "udp") ports.push({ host: h, inside: i });
          continue;
        }
        const c = fill(x).replace(/\/(tcp)$/, "");
        if (c.endsWith("/udp")) continue;
        const m = c.replace(/^(\[.*?\]|\d+\.\d+\.\d+\.\d+|localhost):/, "").split(":");
        if (m.length === 2 && /^\d+$/.test(m[0]) && /^\d+$/.test(m[1])) ports.push({ host: +m[0], inside: +m[1] });
      }
      const old = out.findIndex((o) => o.name === name && dirOf(o.file) === dir);
      if (old >= 0) {
        if (ports.length) out[old].ports = ports;
      } else out.push({ name, image: fill(v?.image ?? ""), file: f, ports });
    }
  }
  return out;
}
export interface Target {
  env: string;
  host: string;
  port: number;
  kind: string;
  file: string;
  line: number;
  dir: string;
}
/** Addresses of databases and similar in the person's settings. Passwords are never kept. */
export function targets(s: EnvState): Target[] {
  const out: Target[] = [],
    dirs = new Set([...s.dirs, ""]);
  for (const dir of dirs)
    for (const f of s.files(dir)) {
      if (dirOf(f.file) !== dir) continue;
      for (const v of f.vars.values()) {
        const val = (s.value(v.name, dir) ?? v.value).replace(/\$\{?(\w+)\}?/g, (_m, n) => s.value(n, dir) ?? ""),
          m = /^([a-z][a-z0-9+]*):\/\/(?:[^@/?#]*@)?(\[[^\]]+\]|[^:/?#,]+)(?::(\d+))?/i.exec(val);
        if (m && SCHEME[m[1].toLowerCase()])
          out.push({
            env: v.name,
            host: m[2],
            port: Number(m[3]) || SCHEME[m[1].toLowerCase()],
            kind: KNOWN[SCHEME[m[1].toLowerCase()]],
            file: f.file,
            line: v.line,
            dir,
          });
        else {
          const h = /^(.*?)(_?HOST|_?HOSTNAME)$/.exec(v.name),
            port = h && Number(s.value(`${h[1]}_PORT`, dir) ?? s.value(`${h[1]}PORT`, dir));
          if (
            h &&
            port &&
            /^[\w.-]+$/.test(val) &&
            (KNOWN[port] || /DB|DATABASE|PG|POSTGRES|MYSQL|REDIS|MONGO|RABBIT|KAFKA|ELASTIC/i.test(h[1]))
          )
            out.push({ env: v.name, host: val, port, kind: KNOWN[port] ?? h[1].toLowerCase(), file: f.file, line: v.line, dir });
        }
      }
    }
  return out.filter((t, i, a) => a.findIndex((x) => x.host === t.host && x.port === t.port && x.dir === t.dir) === i);
}
const local = (h: string) => /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?|0\.0\.0\.0)$/i.test(h);
export interface Docker {
  installed: boolean;
  running: boolean;
  compose: string[] | null;
  denied?: boolean;
  ports: Map<number, { name: string; project: string; dir: string }>;
}
const PS = [
  "ps",
  "--format",
  '{{.Names}}\t{{.Ports}}\t{{.Label "com.docker.compose.project"}}\t{{.Label "com.docker.compose.project.working_dir"}}',
];
export const dockerQuestions: [string, string[], number][] = [
  ["docker", PS, 6000],
  ["docker", ["compose", "version"], 6000],
];
let dockerState: Docker | null = null;
export function docker(): Docker {
  if (dockerState) return dockerState;
  const none: Docker = { installed: false, running: false, compose: null, ports: new Map() };
  if (!which("docker")) return (dockerState = none);
  const r = run("docker", PS, { timeout: 6000 }),
    ports: Docker["ports"] = new Map();
  if (r.ok)
    for (const l of r.out.split("\n")) {
      const [name, ps = "", project = "", dir = ""] = l.split("\t");
      for (const m of ps.matchAll(/:(\d+)(?:-(\d+))?->/g))
        for (let i = +m[1]; i <= +(m[2] ?? m[1]); i++) ports.set(i, { name, project, dir });
    }
  return (dockerState = {
    installed: true,
    running: r.ok,
    denied: /permission denied/i.test(r.err),
    compose: run("docker", ["compose", "version"]).ok ? ["docker", "compose"] : which("docker-compose") ? ["docker-compose"] : null,
    ports,
  });
}
export const forgetDocker = () => {
  dockerState = null;
};
export const startDocker = () => (MAC || WIN ? "Open Docker Desktop and wait until it says it's running" : "sudo systemctl start docker");
const isDocker = (h: Holder | null) => !!h && /docker|com\.docke|vpnkit|rootlesskit|wslrelay|containerd/i.test(h.name);

export function appPorts(p: Project, s: EnvState): Port[] {
  const out: Port[] = [];
  for (const dir of new Set([...s.dirs, ""]))
    for (const f of s.files(dir))
      if (dirOf(f.file) === dir)
        for (const n of ["PORT", "APP_PORT", "SERVER_PORT", "API_PORT", "HTTP_PORT"]) {
          const v = f.vars.get(n);
          if (v && /^\d{2,5}$/.test(v.value)) out.push({ port: +v.value, what: "this project", source: `${f.file}:${v.line}` });
        }
  for (const f of p.named("package.json")) {
    if (isSide(f)) continue;
    const sc = p.json<{ scripts?: Record<string, string> }>(f)?.scripts ?? {};
    for (const n of ["dev", "start", "serve"]) {
      const m = /(?:--port[= ]|-p[ =]?|PORT=)(\d{4,5})\b/.exec(sc[n] ?? "");
      if (m) out.push({ port: +m[1], what: `"npm run ${n}"${dirOf(f) ? ` in ${dirOf(f)}` : ""}`, source: f });
    }
  }
  for (const n of p.config.ports ?? []) out.push({ port: n, what: "this project", source: ".wontrun.json" });
  return out.filter((x, i, a) => a.findIndex((y) => y.port === x.port) === i);
}
export async function checkServices(p: Project, s: EnvState, o: { network?: boolean } = {}): Promise<Finding[]> {
  const out: Finding[] = [],
    svc = composeServices(p, s),
    t = targets(s),
    d = svc.length ? docker() : null,
    up = (names: string[]) => [...(d?.compose ?? ["docker", "compose"]), "up", "-d", ...names],
    names = new Map(svc.map((x) => [x.name, x])),
    waiting = new Set<string>();
  /** A compose file can also be there only to deploy the app. Then nobody needs Docker to work on it. */
  const infra = svc.filter(
      (x) =>
        x.ports.some((q) => KNOWN[q.inside]) ||
        /postgres|mysql|mariadb|redis|valkey|mongo|rabbit|kafka|elastic|opensearch|minio|mailhog|mailpit|clickhouse|localstack/i.test(
          x.image,
        ),
    ),
    lv = infra.length ? (t.some((x) => local(x.host) || names.has(x.host)) ? "problem" : "warning") : "info";
  if (d && !d.installed)
    out.push({
      id: "docker.missing",
      level: lv,
      scope: "machine",
      title: "Docker isn't installed",
      detail: `The project starts ${(infra.length ? infra : svc)
        .map((x) => x.name)
        .slice(0, 5)
        .join(", ")} with it.`,
      where: svc[0].file,
      fix: { text: howTo("docker") },
    });
  else if (d && !d.running)
    out.push({
      id: "docker.stopped",
      level: lv,
      scope: "machine",
      title: d.denied ? "You aren't allowed to use Docker" : "Docker is installed, but it isn't running",
      where: svc[0].file,
      fix: { text: d.denied ? "sudo usermod -aG docker $USER, then sign out and in again" : startDocker() },
    });
  else if (d && !d.compose)
    out.push({
      id: "docker.compose",
      level: lv,
      scope: "machine",
      title: "Docker Compose isn't installed",
      where: svc[0].file,
      fix: { text: LINUX ? "sudo apt install docker-compose-v2" : howTo("docker") },
    });
  for (const x of t) {
    const at = `${x.file}:${x.line}`,
      inside = names.get(x.host),
      base = svc.find((q) => q.ports.some((r) => r.inside === x.port)) ?? svc.find((q) => q.ports.some((r) => KNOWN[r.inside] === x.kind));
    if (inside && !local(x.host)) {
      const pub = inside.ports.find((r) => r.inside === x.port);
      out.push({
        id: `service.dockername:${x.env}`,
        level: "problem",
        scope: "machine",
        title: `${x.env} points to "${x.host}", which only exists inside Docker`,
        detail: `That works when the app itself runs in Docker. When you start it on your computer, use localhost${pub ? ` and port ${pub.host}` : ""}.${pub ? "" : ` ${x.host} also needs a "ports" entry in ${inside.file}.`}`,
        where: at,
        fix: { text: `In ${x.file}, change ${x.host}:${x.port} to localhost:${pub?.host ?? x.port}` },
        data: { host: x.host },
      });
      continue;
    }
    if (x.host === "host.docker.internal" && !d) continue;
    if (local(x.host)) {
      if (await openPort(x.port)) {
        const c = d?.ports.get(x.port),
          h = !c && base ? holderOf(x.port) : null;
        if (h && !isDocker(h) && base?.ports.some((r) => r.host === x.port))
          out.push({
            id: `service.shadow:${x.port}`,
            level: "warning",
            scope: "machine",
            title: `Port ${x.port} belongs to ${h.name}, not to the ${base.name} container`,
            detail: `A ${x.kind} installed on this computer answers instead of the one in ${base.file}. Logins and data will be different.`,
            where: at,
            fix: { text: `Stop the other one, or change the port in ${base.file} and ${x.file}` },
          });
        else
          out.push({
            id: `service.up:${x.port}`,
            level: "ok",
            scope: "machine",
            title: `${x.kind} answers on port ${x.port}`,
            detail: c ? `container ${c.name}` : undefined,
          });
        continue;
      }
      const other = base?.ports.find((r) => KNOWN[r.inside] === x.kind || r.inside === x.port);
      if (other && other.host !== x.port) {
        out.push({
          id: `service.port:${x.env}`,
          level: "problem",
          scope: "machine",
          title: `${x.env} uses port ${x.port}, but ${base!.name} is published on ${other.host}`,
          detail: `${base!.file} maps it to port ${other.host} on your computer.`,
          where: at,
          fix: { text: `In ${x.file}, change the port of ${x.env} to ${other.host}` },
        });
        if (!(await openPort(other.host))) waiting.add(base!.name);
      } else if (base) waiting.add(base.name);
      else
        out.push({
          id: `service.down:${x.port}`,
          level: "problem",
          scope: "machine",
          title: `${x.kind[0].toUpperCase() + x.kind.slice(1)} isn't running on port ${x.port}`,
          detail: `${x.env} needs it.`,
          where: at,
          fix: { text: startLocal(x.kind) },
          data: { port: x.port, kind: x.kind },
        });
    } else if (o.network && !(await listening(x.port, x.host, 4000)))
      out.push({
        id: `service.remote:${x.env}`,
        level: "warning",
        scope: "machine",
        title: `${x.host}:${x.port} can't be reached`,
        detail: `${x.env} needs it. Check your VPN, firewall or the address.`,
        where: at,
      });
  }
  if (waiting.size) {
    const w = [...waiting],
      bad = d && (!d.installed || !d.running);
    out.push({
      id: "service.compose",
      level: "problem",
      scope: "machine",
      title: `${w.join(" and ")} ${w.length > 1 ? "aren't" : "isn't"} running`,
      detail: bad ? "Start Docker first." : undefined,
      where: names.get(w[0])?.file,
      fix: { text: up(w).join(" "), command: up(w), cwd: p.abs(dirOf(names.get(w[0])!.file) || "."), safe: true },
      data: { services: w },
    });
  }
  // Ports that containers or the app want, but another program has.
  for (const x of svc)
    for (const q of x.ports) {
      const c = d?.ports.get(q.host);
      if (c || !(await openPort(q.host))) {
        if (c && c.dir && c.name && !c.name.includes(x.name))
          out.push({
            id: `port.${q.host}`,
            level: "problem",
            scope: "machine",
            title: `Port ${q.host} is taken by another container, ${c.name}`,
            detail: `${x.name} needs it.`,
            where: x.file,
            fix: { text: `docker stop ${c.name}` },
          });
        continue;
      }
      const h = holderOf(q.host);
      if (isDocker(h) || out.some((o) => o.id === `service.shadow:${q.host}`)) continue;
      out.push({
        id: `port.${q.host}`,
        level: "problem",
        scope: "machine",
        title: `Port ${q.host} is taken${h ? ` by ${h.name}` : ""}, so ${x.name} can't start`,
        detail: h?.command ? `Process ${h.pid}: ${h.command}` : undefined,
        where: `${x.file}:${p.line(x.file, String(q.host))}`,
        fix: { text: h ? stop(h.pid) : `Find it with: ${LINUX ? `sudo ss -ltnp 'sport = :${q.host}'` : `lsof -i :${q.host}`}` },
      });
    }
  for (const x of appPorts(p, s))
    if (!svc.some((v) => v.ports.some((q) => q.host === x.port)) && (await openPort(x.port))) {
      const h = holderOf(x.port);
      out.push({
        id: `port.${x.port}`,
        level: "warning",
        scope: "machine",
        title: `Port ${x.port} is already in use${h ? ` by ${h.name}` : ""}`,
        detail: `${x.what[0].toUpperCase() + x.what.slice(1)} wants it. If that is this project already running, all is well.${h?.command ? ` Process ${h.pid}: ${h.command}` : ""}`,
        where: x.source,
        fix: { text: h ? stop(h.pid) : "Stop the other program or choose another port." },
        data: { port: x.port },
      });
    }
  for (const x of p.config.services ?? [])
    if (!(await openPort(x.port)))
      out.push({
        id: `service.down:${x.port}`,
        level: "problem",
        scope: "machine",
        title: `${x.name} isn't running on port ${x.port}`,
        where: ".wontrun.json",
        fix: { text: x.start ?? startLocal(x.name) },
      });
  return out;
}
export const stop = (pid: number) => (WIN ? `taskkill /PID ${pid} /F` : `kill ${pid}`);
/** How to start a local service without a compose file. */
export function startLocal(kind: string): string {
  const u: Record<string, [string, string, string]> = {
    PostgreSQL: ["postgresql", "postgresql@17", "docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:17"],
    Redis: ["redis-server", "redis", "docker run -d -p 6379:6379 redis:8"],
    MySQL: ["mysql", "mysql", "docker run -d -p 3306:3306 -e MYSQL_ROOT_PASSWORD=root mysql:8"],
    MongoDB: ["mongod", "mongodb-community", "docker run -d -p 27017:27017 mongo:8"],
    RabbitMQ: ["rabbitmq-server", "rabbitmq", "docker run -d -p 5672:5672 rabbitmq:4"],
  };
  const x = u[kind];
  if (!x) return `Start ${kind}`;
  const bin: Record<string, string> = {
    PostgreSQL: "postgres",
    Redis: "redis-server",
    MySQL: "mysqld",
    MongoDB: "mongod",
    RabbitMQ: "rabbitmq-server",
  };
  const here = which(bin[kind]) || (kind === "PostgreSQL" && which("pg_ctlcluster"));
  if (here) return MAC ? `brew services start ${x[1]}` : LINUX ? `sudo systemctl start ${x[0]}` : `Start the ${kind} service`;
  return x[2];
}
