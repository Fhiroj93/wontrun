import "@fontsource-variable/atkinson-hyperlegible-next/index.css";
import "./style.css";
import { inspect, type Result } from "../src/engine";
import { explain } from "../src/explain";
import type { Finding } from "../src/types";
import { mount } from "./shims/fs";
import { setMessage } from "./shims/sys";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const box = $<HTMLTextAreaElement>("message"),
  answers = $("answers"),
  folder = $("folder-result"),
  status = $("status");
let result: Result,
  chosen = "";

const el = (tag: string, props: Record<string, string> = {}, ...kids: (Node | string | null | undefined | false)[]) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) e.setAttribute(k, v);
  e.append(...kids.filter((k): k is Node | string => !!k));
  return e;
};
/** Commands get a copy button. Advice in words doesn't. */
function fix(text: string) {
  const command =
    /^(npm|npx|pnpm|yarn|pip|python3?|py|docker|git|cd|sudo|brew|apt|winget|choco|corepack|uv|poetry|bundle|gem|composer|php|cargo|rustup|go|chmod|sed|node|export|bun|make|createdb|taskkill|kill|uvicorn|flask|gradle|\.\/)\b/.test(
      text,
    ) && !/[.!?]$/.test(text);
  if (!command) return el("p", { class: "fix" }, el("b", {}, "Fix: "), text);
  const b = el("button", { type: "button", class: "copy" }, "Copy");
  b.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text);
      b.textContent = "Copied";
    } catch {
      b.textContent = "Select the text to copy it";
    }
    setTimeout(() => (b.textContent = "Copy"), 2000);
  };
  return el("div", { class: "command" }, el("code", {}, text), b);
}
const card = (x: { title: string; text?: string; fix?: string; where?: string; level?: string }) =>
  el(
    "article",
    { class: x.level ?? "problem" },
    el("h3", {}, x.title),
    x.text && el("p", {}, x.text),
    x.fix && fix(x.fix),
    x.where && el("p", { class: "where" }, x.where),
  );

function show() {
  const text = box.value.trim();
  try {
    sessionStorage.setItem("message", box.value);
  } catch {
    /* only a convenience */
  }
  if (!text) return answers.replaceChildren();
  setMessage(text);
  const e = explain(text, result);
  if (e.answers.length) {
    answers.replaceChildren(
      el("h2", {}, e.answers.length === 1 ? "Why it failed" : "Why it probably failed"),
      ...e.answers.slice(0, 3).map((a) => card({ title: a.what, text: a.why, fix: a.fix?.text, where: a.at })),
      !chosen ? el("p", { class: "tip" }, "Add the project folder below and the answer can name the exact file, port or setting.") : "",
    );
    return;
  }
  const report = `https://github.com/Fhiroj93/wontrun/issues/new?title=${encodeURIComponent(`Unknown error: ${(e.line ?? "").slice(0, 80)}`)}`;
  answers.replaceChildren(
    el("h2", {}, "This error isn't known yet"),
    ...(e.line ? [el("p", {}, "This line matters most:"), el("pre", {}, e.line)] : []),
    el("p", {}, "Paste more of the output if you have it, or ", el("a", { href: report }, "suggest it as a new rule"), "."),
  );
}

// Reading a project folder
const SKIP =
    /(^|\/)(node_modules|\.git|dist|build|out|\.next|\.nuxt|target|vendor|\.?venv|__pycache__|coverage|\.turbo|\.cache|\.gradle|Pods)(\/|$)/,
  BINARY =
    /\.(png|jpe?g|gif|webp|avif|ico|pdf|zip|gz|tgz|7z|rar|mp[34]|mov|webm|wav|woff2?|ttf|otf|eot|exe|dll|so|dylib|jar|class|wasm|db|sqlite|psd|pyc|bin)$/i,
  MAX_FILES = 20_000;
type Found = Map<string, File>;
async function fromHandle(d: FileSystemDirectoryHandle, base = "", out: Found = new Map()): Promise<Found> {
  for await (const [name, h] of (d as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
    const p = base + name;
    if (SKIP.test(p) || out.size >= MAX_FILES) continue;
    if (h.kind === "directory") await fromHandle(h as FileSystemDirectoryHandle, p + "/", out);
    else out.set(p, await (h as FileSystemFileHandle).getFile());
  }
  return out;
}
async function fromEntry(d: FileSystemDirectoryEntry, base = "", out: Found = new Map()): Promise<Found> {
  const r = d.createReader();
  for (;;) {
    const l = await new Promise<FileSystemEntry[]>((ok, no) => r.readEntries(ok, no));
    if (!l.length) return out;
    for (const e of l) {
      const p = base + e.name;
      if (SKIP.test(p) || out.size >= MAX_FILES) continue;
      if (e.isDirectory) await fromEntry(e as FileSystemDirectoryEntry, p + "/", out);
      else out.set(p, await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no)));
    }
  }
}
async function use(name: string, found: Found) {
  if (!found.size) throw new Error("That folder has no files to read");
  const texts = new Map<string, string | null>();
  let n = 0;
  for (const [p, f] of found) {
    texts.set(p, BINARY.test(p) || f.size > 4e6 ? null : await f.text());
    if (++n % 200 === 0) status.textContent = `Reading ${n} of ${found.size} files…`;
  }
  mount(texts);
  setMessage("");
  result = await inspect("/project");
  chosen = name;
  // The rest would be guesses about a computer that this page can't see.
  const visible = (f: Finding) =>
      f.scope === "repo" || f.id.startsWith("env.") || f.id.startsWith("service.dockername") || f.id.startsWith("service.port:"),
    list = result.findings.filter((f) => (f.level === "problem" || f.level === "warning") && visible(f)),
    group = (level: string, title: string) => {
      const l = list.filter((f) => f.level === level);
      return l.length
        ? [el("h2", {}, title), ...l.map((f) => card({ title: f.title, text: f.detail, fix: f.fix?.text, where: f.where, level }))]
        : [];
    },
    needs = [
      ...new Map(
        result.needs.filter((x) => !x.source.includes("/")).map((x) => [x.name, `${x.name} ${x.range === "*" ? "" : x.raw}`.trim()]),
      ).values(),
    ];
  folder.replaceChildren(
    ...group("problem", `Stops ${name} from running`),
    ...group("warning", "May cause trouble"),
    list.length ? "" : el("h2", {}, `No problems found in the files of ${name}`),
    needs.length ? el("p", {}, el("b", {}, "It needs: "), needs.join(", ")) : "",
    el(
      "p",
      { class: "tip" },
      "A website can't see your computer. For installed versions, packages, running databases and ports, run the command at the bottom of this page in the project's folder.",
    ),
  );
  status.textContent = `${found.size.toLocaleString("en")} files of ${name} read in this browser. Nothing was uploaded.`;
  show();
}
const attempt = async (f: () => Promise<void>) => {
  status.textContent = "Reading the folder…";
  try {
    await f();
  } catch (e) {
    status.textContent = (e as Error).name === "AbortError" ? "" : `The folder couldn't be read: ${(e as Error).message}`;
  }
};
const picker = (window as { showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker,
  input = $<HTMLInputElement>("folder");
$("choose").onclick = () =>
  picker
    ? attempt(async () => {
        const d = await picker.call(window);
        await use(d.name, await fromHandle(d));
      })
    : input.click();
input.onchange = () =>
  attempt(async () => {
    const all = [...(input.files ?? [])],
      name = all[0]?.webkitRelativePath.split("/")[0] ?? "project";
    await use(
      name,
      new Map(
        all
          .map((f) => [f.webkitRelativePath.split("/").slice(1).join("/"), f] as const)
          .filter(([p]) => !SKIP.test(p))
          .slice(0, MAX_FILES),
      ),
    );
  });
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", (e) => {
  const x = e.dataTransfer?.items[0]?.webkitGetAsEntry();
  if (!x) return;
  e.preventDefault();
  if (x.isDirectory) attempt(async () => use(x.name, await fromEntry(x as FileSystemDirectoryEntry)));
  else if (e.dataTransfer!.files[0].size < 4e6)
    e.dataTransfer!.files[0].text().then((t) => {
      box.value = t;
      show();
    });
});

// Everything else
const system = $<HTMLSelectElement>("system");
system.value = process.platform;
system.onchange = () => {
  // Fixes are worked out when the page starts, so start again with the other system.
  try {
    localStorage.setItem("system", system.value);
    location.reload();
  } catch {
    status.textContent = "Your browser doesn't allow this page to remember your system.";
  }
};
let wait = 0;
box.oninput = () => {
  clearTimeout(wait);
  wait = window.setTimeout(show, 250);
};
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-example]"))
  b.onclick = () => {
    box.value = b.dataset.example!.replace(/\\n/g, "\n");
    show();
    answers.scrollIntoView({ block: "nearest" });
  };
$("command").replaceChildren(fix("npx github:Fhiroj93/wontrun"));
mount(new Map());
inspect("/project").then((r) => {
  result = r;
  try {
    box.value ||= sessionStorage.getItem("message") ?? "";
  } catch {
    /* only a convenience */
  }
  show();
});
