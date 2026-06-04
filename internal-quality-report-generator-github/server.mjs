import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "public");
const tmpDir = path.join(__dirname, "tmp");
const parserPath = path.join(__dirname, "parse_scorecard.py");
const pythonExe =
  process.env.PYTHON_EXE ||
  (process.platform === "win32" ? "python" : "python3");

await fs.mkdir(tmpDir, { recursive: true });

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function cleanFileName(name) {
  return String(name || "upload.xlsx").replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 140);
}

async function readBodyToFile(req, filePath) {
  await new Promise((resolve, reject) => {
    const out = createWriteStream(filePath);
    req.pipe(out);
    req.on("error", reject);
    out.on("error", reject);
    out.on("finish", resolve);
  });
}

function runParser(filePath, fileName) {
  return new Promise((resolve, reject) => {
    const child = spawn(pythonExe, [parserPath, filePath, fileName], {
      cwd: __dirname,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr || `Parser exited with code ${code}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(new Error(`Parser returned invalid JSON: ${error.message}`));
      }
    });
  });
}

async function serveStatic(req, res) {
  const url = new URL(req.url, "http://localhost");
  const requested = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname).replace(/^\/+/, "");
  const safePath = path.normalize(requested).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(publicDir, safePath);

  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  try {
    const data = await fs.readFile(filePath);
    res.writeHead(200, {
      "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream",
    });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
}

const server = createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/api/analyze") {
    const fileName = cleanFileName(decodeURIComponent(req.headers["x-file-name"] || ""));
    const uploadPath = path.join(tmpDir, `${Date.now()}-${Math.random().toString(16).slice(2)}-${fileName}`);

    try {
      await readBodyToFile(req, uploadPath);
      const result = await runParser(uploadPath, fileName);
      sendJson(res, 200, { ok: true, result });
    } catch (error) {
      sendJson(res, 422, { ok: false, fileName, error: error.message });
    } finally {
      fs.rm(uploadPath, { force: true }).catch(() => {});
    }
    return;
  }

  if (req.method === "GET") {
    await serveStatic(req, res);
    return;
  }

  res.writeHead(405);
  res.end("Method not allowed");
});

const port = Number(process.env.PORT || 4173);
server.listen(port, () => {
  console.log(`Internal Quality Report Generator running at http://localhost:${port}/`);
});
