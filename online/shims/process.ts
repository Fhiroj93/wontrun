const chosen = (globalThis as { __system?: string }).__system;
export const process = {
  platform: chosen ?? "linux",
  arch: "x64",
  env: {} as Record<string, string | undefined>,
  versions: {} as Record<string, string | undefined>,
  execPath: "",
  stdout: { isTTY: false, columns: 100 },
  cwd: () => "/project",
  getuid: () => 1000,
};
