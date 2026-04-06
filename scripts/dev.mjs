import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const rootDir = process.cwd();
const dataDir = path.join(rootDir, "data");
const children = [];
let buildDataChild = null;
let buildDataTimer = null;

function startProcess(command, args, name) {
  const child = spawn(command, args, {
    cwd: rootDir,
    stdio: "inherit",
    shell: process.platform === "win32"
  });

  child.on("exit", (code) => {
    if (code && code !== 0) {
      console.error(`${name} exited with code ${code}`);
      shutdown(code);
    }
  });

  children.push(child);
  return child;
}

function shutdown(exitCode = 0) {
  if (buildDataTimer) {
    clearTimeout(buildDataTimer);
  }

  if (buildDataChild && !buildDataChild.killed) {
    buildDataChild.kill("SIGINT");
  }

  for (const child of children) {
    if (!child.killed) {
      child.kill("SIGINT");
    }
  }

  process.exit(exitCode);
}

function runBuildData() {
  if (buildDataChild) {
    return;
  }

  buildDataChild = spawn("node", ["scripts/build-data.mjs"], {
    cwd: rootDir,
    stdio: "inherit",
    shell: process.platform === "win32"
  });

  buildDataChild.on("exit", () => {
    buildDataChild = null;
  });
}

function scheduleBuildData() {
  if (buildDataTimer) {
    clearTimeout(buildDataTimer);
  }

  buildDataTimer = setTimeout(() => {
    runBuildData();
  }, 120);
}

fs.watch(dataDir, { recursive: true }, (_eventType, filename) => {
  if (filename?.endsWith(".md")) {
    scheduleBuildData();
  }
});

startProcess("node", ["scripts/serve.mjs"], "serve");
startProcess("npx", ["sass", "--watch", "public/styles/main.scss:public/styles/main.css"], "sass");

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
