// Stands in for Herdr's "herdr" module under Node, for tests.
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
const run = (cmd, args, opts = {}) => new Promise((res) => {
  execFile(cmd, args, { cwd: opts.cwd, maxBuffer: 8 << 20, timeout: opts.timeout ?? 30000 }, (err, stdout, stderr) =>
    res({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr) }));
});
export const exec = run;
export const hc = (args) => run("hc", args);
export const home = () => os.homedir();
export const readTextFile = async (p) => { try { return await fs.readFile(p, "utf8"); } catch { return null; } };
