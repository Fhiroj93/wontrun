export type Level = "problem" | "warning" | "info" | "ok";
/** machine: only true on this computer. repo: true for everyone who clones the project. */
export type Scope = "machine" | "repo";
export interface Fix {
  text: string;
  /** Shown, and run by "wontrun fix" */ command?: string[];
  cwd?: string;
  /** A change made by wontrun itself */ apply?: () => string;
  /** Can run without asking when --yes is given */ safe?: boolean;
}
export interface Finding {
  id: string;
  level: Level;
  scope: Scope;
  title: string;
  detail?: string;
  where?: string;
  fix?: Fix;
  /** Facts for diagnosis, never secrets */ data?: Record<string, unknown>;
}
export interface Need {
  tool: string;
  name: string;
  range: string;
  raw: string;
  source: string;
}
export interface Ran {
  ok: boolean;
  out: string;
  err: string;
  code: number | null;
}
export interface EnvUse {
  name: string;
  file: string;
  line: number;
  required: boolean;
  /** The program stops without it, not just one feature */ hard: boolean;
  test: boolean;
  dir: string;
}
export interface Port {
  port: number;
  what: string;
  source: string;
  service?: string;
}
