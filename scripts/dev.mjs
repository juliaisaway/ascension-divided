import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";

const rootDir = process.cwd();
const publicDir = path.join(rootDir, "public");
const dataDir = path.join(rootDir, "data");
const stylesDir = path.join(publicDir, "styles");
const args = new Set(process.argv.slice(2));
const isServeOnly = args.has("--serve-only");
const port = Number(process.env.PORT ?? 4173);
const devClients = new Set();

function runNodeScript(scriptPath) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath], {
      cwd: rootDir,
      stdio: "inherit"
    });

    child.once("exit", (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(`${path.basename(scriptPath)} exited with code ${code}`));
    });
  });
}

function getSassBuildCommand() {
  if (process.platform === "win32") {
    return {
      command: "cmd.exe",
      args: ["/d", "/s", "/c", "npx sass public/styles/main.scss public/styles/main.css"]
    };
  }

  return {
    command: "npx",
    args: ["sass", "public/styles/main.scss", "public/styles/main.css"]
  };
}

function runBuildData() {
  return runNodeScript(path.join(rootDir, "scripts", "build-data.mjs"));
}

function runBuildStyles() {
  const sass = getSassBuildCommand();

  return new Promise((resolve, reject) => {
    const child = spawn(sass.command, sass.args, {
      cwd: rootDir,
      stdio: "inherit"
    });

    child.once("exit", (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(`sass build exited with code ${code}`));
    });

    child.once("error", reject);
  });
}

function contentTypeFor(filePath) {
  const extension = path.extname(filePath).toLowerCase();

  switch (extension) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".js":
      return "application/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    default:
      return "text/plain; charset=utf-8";
  }
}

function broadcastReload() {
  for (const response of devClients) {
    response.write("event: reload\n");
    response.write("data: now\n\n");
  }
}

function createServer() {
  return http.createServer((request, response) => {
    const requestUrl = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);

    if (requestUrl.pathname === "/__dev/events") {
      response.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
        Connection: "keep-alive"
      });
      response.write("retry: 1000\n\n");
      devClients.add(response);
      request.on("close", () => {
        devClients.delete(response);
      });
      return;
    }

    const requestedPath = decodeURIComponent(requestUrl.pathname === "/" ? "/index.html" : requestUrl.pathname);
    const normalizedPath = path.normalize(requestedPath).replace(/^(\.\.[/\\])+/, "");
    const filePath = path.join(publicDir, normalizedPath);

    if (!filePath.startsWith(publicDir)) {
      response.writeHead(403);
      response.end("Forbidden");
      return;
    }

    fs.readFile(filePath, (error, content) => {
      if (error) {
        response.writeHead(error.code === "ENOENT" ? 404 : 500);
        response.end(error.code === "ENOENT" ? "Not found" : "Server error");
        return;
      }

      response.writeHead(200, {
        "Content-Type": contentTypeFor(filePath),
        "Cache-Control": "no-store"
      });
      response.end(content);
    });
  });
}

function createDebouncer(task, delay = 120) {
  let timer = null;

  return () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      task().catch((error) => {
        console.error(error);
      });
    }, delay);
  };
}

async function start() {
  await runBuildData();
  await runBuildStyles();

  const server = createServer();
  server.on("error", (error) => {
    console.error(error);
    process.exitCode = 1;
  });
  server.listen(port, () => {
    console.log(`Serving http://localhost:${port}`);
  });

  if (isServeOnly) {
    return;
  }

  const scheduleDataRebuild = createDebouncer(async () => {
    await runBuildData();
    broadcastReload();
  });

  const scheduleStyleRebuild = createDebouncer(async () => {
    await runBuildStyles();
    broadcastReload();
  });

  const schedulePublicReload = createDebouncer(async () => {
    broadcastReload();
  }, 80);

  fs.watch(dataDir, { recursive: true }, (_eventType, filename) => {
    if (filename?.endsWith(".md")) {
      scheduleDataRebuild();
    }
  });

  fs.watch(stylesDir, { recursive: true }, (_eventType, filename) => {
    if (filename?.endsWith(".scss")) {
      scheduleStyleRebuild();
    }
  });

  fs.watch(publicDir, { recursive: true }, (_eventType, filename) => {
    if (!filename) {
      return;
    }

    if (filename.endsWith(".html") || filename.endsWith(".js") || filename.endsWith(".png") || filename.endsWith(".svg")) {
      schedulePublicReload();
    }
  });

  process.on("SIGINT", () => {
    for (const response of devClients) {
      response.end();
    }

    server.close(() => process.exit(0));
  });
}

start().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
