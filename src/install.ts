import { LINUX, MAC, which, WIN } from "./sys";
/** How to install a program here: [mac brew, windows winget, apt, dnf, pacman, apk]. "" means the package has the same name everywhere it's listed. */
const P: Record<string, [string, string, string, string?, string?, string?]> = {
  git: ["git", "Git.Git", "git", "git", "git", "git"],
  jq: ["jq", "jqlang.jq", "jq", "jq", "jq", "jq"],
  ffmpeg: ["ffmpeg", "Gyan.FFmpeg", "ffmpeg", "ffmpeg-free", "ffmpeg", "ffmpeg"],
  make: ["make", "ezwinports.make", "make", "make", "make", "make"],
  cmake: ["cmake", "Kitware.CMake", "cmake", "cmake", "cmake", "cmake"],
  curl: ["curl", "cURL.cURL", "curl", "curl", "curl", "curl"],
  wget: ["wget", "JernejSimoncic.Wget", "wget", "wget2", "wget", "wget"],
  unzip: ["unzip", "GnuWin32.UnZip", "unzip", "unzip", "unzip", "unzip"],
  openssl: ["openssl", "ShiningLight.OpenSSL.Light", "openssl", "openssl", "openssl", "openssl"],
  psql: ["libpq", "PostgreSQL.PostgreSQL.17", "postgresql-client", "postgresql", "postgresql", "postgresql-client"],
  pg_config: ["libpq", "PostgreSQL.PostgreSQL.17", "libpq-dev", "libpq-devel", "postgresql-libs", "postgresql-dev"],
  mysql: ["mysql-client", "Oracle.MySQL", "default-mysql-client", "mysql", "mariadb-clients", "mysql-client"],
  mysql_config: ["mysql-client pkg-config", "", "default-libmysqlclient-dev pkg-config", "mysql-devel", "mariadb-libs", "mariadb-dev"],
  "redis-cli": ["redis", "", "redis-tools", "redis", "redis", "redis"],
  sqlite3: ["sqlite", "SQLite.SQLite", "sqlite3", "sqlite", "sqlite", "sqlite"],
  gh: ["gh", "GitHub.cli", "gh", "gh", "github-cli", "github-cli"],
  docker: ["--cask docker", "Docker.DockerDesktop", "docker.io docker-compose-v2", "docker", "docker", "docker"],
  protoc: ["protobuf", "Google.Protobuf", "protobuf-compiler", "protobuf-compiler", "protobuf", "protobuf"],
  magick: ["imagemagick", "ImageMagick.ImageMagick", "imagemagick", "ImageMagick", "imagemagick", "imagemagick"],
  pandoc: ["pandoc", "JohnMacFarlane.Pandoc", "pandoc", "pandoc", "pandoc", "pandoc"],
  "git-lfs": ["git-lfs", "GitHub.GitLFS", "git-lfs", "git-lfs", "git-lfs", "git-lfs"],
  just: ["just", "Casey.Just", "just", "just", "just", "just"],
  task: ["go-task", "Task.Task", "", "", "go-task", "go-task"],
  kubectl: ["kubectl", "Kubernetes.kubectl", "", "", "kubectl", "kubectl"],
  helm: ["helm", "Helm.Helm", "", "helm", "helm", "helm"],
  terraform: ["hashicorp/tap/terraform", "Hashicorp.Terraform", "", "", "terraform", ""],
  aws: ["awscli", "Amazon.AWSCLI", "awscli", "awscli2", "aws-cli", "aws-cli"],
  gcloud: ["--cask google-cloud-sdk", "Google.CloudSDK", "", "", "", ""],
  az: ["azure-cli", "Microsoft.AzureCLI", "", "azure-cli", "azure-cli", ""],
  stripe: ["stripe/stripe-cli/stripe", "Stripe.StripeCli", "", "", "", ""],
  ngrok: ["ngrok", "Ngrok.Ngrok", "", "", "", ""],
  gcc: ["gcc", "", "build-essential", "gcc-c++ make", "base-devel", "build-base"],
  watchman: ["watchman", "", "watchman", "", "", ""],
  pkg_config: ["pkg-config", "", "pkg-config", "pkgconf", "pkgconf", "pkgconf"],
  graphviz: ["graphviz", "Graphviz.Graphviz", "graphviz", "graphviz", "graphviz", "graphviz"],
  tesseract: ["tesseract", "UB-Mannheim.TesseractOCR", "tesseract-ocr", "tesseract", "tesseract", "tesseract-ocr"],
  pdftotext: ["poppler", "oschwartz10612.Poppler", "poppler-utils", "poppler-utils", "poppler", "poppler-utils"],
  rsync: ["rsync", "", "rsync", "rsync", "rsync", "rsync"],
  zip: ["zip", "GnuWin32.Zip", "zip", "zip", "zip", "zip"],
  go: ["go", "GoLang.Go", "golang-go", "golang", "go", "go"],
  ruby: ["ruby", "RubyInstallerTeam.RubyWithDevKit.3.4", "ruby-full", "ruby", "ruby", "ruby"],
  php: ["php", "PHP.PHP.8.4", "php-cli", "php-cli", "php", "php"],
  composer: ["composer", "", "composer", "composer", "composer", "composer"],
  mvn: ["maven", "Apache.Maven", "maven", "maven", "maven", "maven"],
  gradle: ["gradle", "Gradle.Gradle", "gradle", "gradle", "gradle", "gradle"],
  deno: ["deno", "DenoLand.Deno", "", "", "deno", "deno"],
  bun: ["oven-sh/bun/bun", "Oven-sh.Bun", "", "", "", ""],
  uv: ["uv", "astral-sh.uv", "", "uv", "uv", "uv"],
  elixir: ["elixir", "Elixir.Elixir", "elixir", "elixir", "elixir", "elixir"],
  flutter: ["--cask flutter", "Google.Flutter", "", "", "", ""],
};
const LINK: Record<string, string> = {
  task: "https://taskfile.dev/installation/",
  kubectl: "https://kubernetes.io/docs/tasks/tools/",
  helm: "https://helm.sh/docs/intro/install/",
  terraform: "https://developer.hashicorp.com/terraform/install",
  gcloud: "https://cloud.google.com/sdk/docs/install",
  az: "https://learn.microsoft.com/cli/azure/install-azure-cli",
  stripe: "https://docs.stripe.com/stripe-cli",
  ngrok: "https://ngrok.com/download",
  deno: "https://deno.com",
  bun: "https://bun.sh",
  uv: "https://docs.astral.sh/uv/",
  flutter: "https://docs.flutter.dev/get-started/install",
  composer: "https://getcomposer.org/download/",
  supabase: "https://supabase.com/docs/guides/cli",
  firebase: "https://firebase.google.com/docs/cli",
};
const alias: Record<string, string> = {
  convert: "magick",
  identify: "magick",
  "docker-compose": "docker",
  "g++": "gcc",
  cc: "gcc",
  dot: "graphviz",
  "pkg-config": "pkg_config",
  mysqldump: "mysql",
  pg_dump: "psql",
  createdb: "psql",
  pg_restore: "psql",
};
/** A command that installs the program on this system, or a link. */
export function howTo(tool: string): string {
  const k = alias[tool] ?? tool,
    p = P[k];
  if (p) {
    if (MAC && p[0]) return `brew install ${p[0]}`;
    if (WIN && p[1]) return `winget install ${p[1]}`;
    if (LINUX) {
      const i = which("apt-get") ? 2 : which("dnf") ? 3 : which("pacman") ? 4 : which("apk") ? 5 : 2,
        c = ["", "", "sudo apt install", "sudo dnf install", "sudo pacman -S", "sudo apk add"][i];
      if (p[i]) return `${c} ${p[i]}`;
    }
  }
  return LINK[k] ?? "";
}
/** Commands that change the version of a language, using the version manager that is already here. */
export function switchTo(tool: string, v: string): string {
  const major = v.split(".")[0],
    two = v.split(".").slice(0, 2).join("."),
    mise = which("mise"),
    asdf = which("asdf");
  if (mise) return `mise use ${tool === "nodejs" ? "node" : tool}@${v}`;
  const h = process.env;
  switch (tool) {
    case "node":
      return which("fnm")
        ? `fnm use --install-if-missing ${v}`
        : which("volta")
          ? `volta install node@${v}`
          : h.NVM_DIR || (WIN && h.NVM_HOME)
            ? WIN
              ? `nvm install ${v} && nvm use ${v}`
              : `nvm install ${v}`
            : asdf
              ? `asdf install nodejs ${v}`
              : WIN
                ? `winget install OpenJS.NodeJS${+major % 2 ? "" : ".LTS"}`
                : MAC && which("brew")
                  ? `brew install node@${major}`
                  : `https://nodejs.org/en/download (choose v${major}), or install fnm and run: fnm use ${v}`;
    case "python":
      return which("uv")
        ? `uv python install ${two}`
        : which("pyenv")
          ? `pyenv install ${two}`
          : MAC
            ? `brew install python@${two}`
            : WIN
              ? `winget install Python.Python.${two}`
              : which("apt-get")
                ? `sudo apt install python${two} python${two}-venv`
                : which("dnf")
                  ? `sudo dnf install python${two}`
                  : "https://www.python.org/downloads/";
    case "java":
      return h.SDKMAN_DIR
        ? `sdk install java ${major}-tem`
        : MAC
          ? `brew install --cask temurin@${major}`
          : WIN
            ? `winget install EclipseAdoptium.Temurin.${major}.JDK`
            : which("apt-get")
              ? `sudo apt install openjdk-${major}-jdk`
              : which("dnf")
                ? `sudo dnf install java-${major}-openjdk-devel`
                : `https://adoptium.net/temurin/releases/?version=${major}`;
    case "ruby":
      return which("rbenv") ? `rbenv install ${v}` : which("rvm") ? `rvm install ${v}` : howTo("ruby");
    case "rust":
      return which("rustup") ? `rustup toolchain install ${v || "stable"}` : WIN ? "winget install Rustlang.Rustup" : "https://rustup.rs";
    case "go":
      return `https://go.dev/dl/ (choose ${v})`;
    case "dotnet":
      return WIN
        ? `winget install Microsoft.DotNet.SDK.${major}`
        : MAC
          ? "brew install --cask dotnet-sdk"
          : `https://dotnet.microsoft.com/download/dotnet/${major}.0`;
    default:
      return howTo(tool);
  }
}
