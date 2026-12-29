import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import os from "node:os";
import { describe, expect, it } from "vitest";
import { isVersionCommand, TOKENPILOT_VERSION } from "../src/version.js";

describe("TokenPilot CLI identity", { timeout: 15_000 }, () => {
  it("keeps the runtime version synchronized with package metadata", () => {
    const packageMetadata = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")) as { version: string };
    expect(TOKENPILOT_VERSION).toBe(packageMetadata.version);
  });

  it("recognizes every documented version alias", () => {
    expect(["--version", "-V", "version"].every(isVersionCommand)).toBe(true);
    expect(isVersionCommand("--help")).toBe(false);
  });

  it("prints its installed version through the real CLI entrypoint", () => {
    const result = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "--version"], {
      cwd: process.cwd(),
      encoding: "utf8",
      // The installed command shim always sets this before loading cli.js.
      // Match the production entrypoint so Node's experimental SQLite warning
      // cannot make a successful identity command look like an application error.
      env: { ...process.env, NODE_NO_WARNINGS: "1" }
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`tokenpilot ${TOKENPILOT_VERSION}\n`);
    expect(result.stderr).toBe("");
  });

  it("rejects unknown flags instead of ignoring them", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "tokenpilot-unknown-flag-"));
    try {
      const result = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "report", "--json"], {
        cwd: process.cwd(),
        encoding: "utf8",
        env: { ...process.env, HOME: home, USERPROFILE: home, NODE_NO_WARNINGS: "1" }
      });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Unknown flag: --json");
      expect(result.stdout).toBe("");
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it("prints the current mode when tokenpilot mode has no argument", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "tokenpilot-mode-"));
    try {
      const env = { ...process.env, HOME: home, USERPROFILE: home, NODE_NO_WARNINGS: "1" };
      const unset = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "mode"], {
        cwd: process.cwd(),
        encoding: "utf8",
        env
      });
      expect(unset.status).toBe(0);
      expect(unset.stdout).toMatch(/^TokenPilot mode: (observe|reduce|balanced|deep|off)\n$/);
      const set = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "mode", "reduce"], {
        cwd: process.cwd(),
        encoding: "utf8",
        env
      });
      expect(set.status).toBe(0);
      const current = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "mode"], {
        cwd: process.cwd(),
        encoding: "utf8",
        env
      });
      expect(current.status).toBe(0);
      expect(current.stdout).toBe("TokenPilot mode: reduce\n");
      spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "mode", "observe"], {
        cwd: process.cwd(),
        encoding: "utf8",
        env
      });
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it("accepts --flag=value syntax for documented report flags", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "tokenpilot-equals-flag-"));
    try {
      const result = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "report", "--format=json"], {
        cwd: process.cwd(),
        encoding: "utf8",
        env: { ...process.env, HOME: home, USERPROFILE: home, NODE_NO_WARNINGS: "1" }
      });
      expect(result.status).toBe(0);
      expect(() => JSON.parse(result.stdout)).not.toThrow();
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it("does not reject --quality-evidence as an unknown classify flag", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "tokenpilot-quality-flag-"));
    try {
      const result = spawnSync(process.execPath, [
        "--import", "tsx", "src/cli.ts", "classify", "missing-run",
        "--kind=feature", "--outcome=completed", "--quality-evidence=formal-equivalence"
      ], {
        cwd: process.cwd(),
        encoding: "utf8",
        env: { ...process.env, HOME: home, USERPROFILE: home, NODE_NO_WARNINGS: "1" }
      });
      expect(result.stderr).not.toContain("Unknown flag");
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/Run not found|cannot record formal-equivalence/);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it.each([
    ["install", "--help"],
    ["install", "-h"],
    ["uninstall", "--help"],
    ["uninstall", "-h"],
    ["doctor", "--help"],
    ["report", "--help"],
    ["mode", "--help"],
    ["status", "-h"]
  ])("prints help for %s %s without running it", (command, helpFlag) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "tokenpilot-help-"));
    try {
      // --dry-run is an extra safety net: a regression still cannot change anything.
      const result = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", command, "--dry-run", helpFlag], {
        cwd: process.cwd(),
        encoding: "utf8",
        env: { ...process.env, HOME: home, USERPROFILE: home, NODE_NO_WARNINGS: "1" }
      });
      expect(result.status).toBe(0);
      expect(result.stdout.startsWith("TokenPilot — local-first CLI telemetry\n")).toBe(true);
      expect(result.stdout).toContain("Usage:");
      expect(result.stdout).toContain("tokenpilot uninstall [--dry-run]");
      expect(result.stderr).toBe("");
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});
