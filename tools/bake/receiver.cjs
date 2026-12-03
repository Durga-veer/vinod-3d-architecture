// usage: node receiver.cjs <outDir> [port]
// Tiny local-only receiver for the bake export: the dev page POSTs the exported villa
// (GLB) and its metadata (JSON) here, and they are written into <outDir>.
const http = require("http");
const fs = require("fs");
const path = require("path");

const outDir = process.argv[2];
const port = Number(process.argv[3] || 8765);
fs.mkdirSync(outDir, { recursive: true });
const allowed = new Set(["villa_export.glb", "villa_export.json"]);

http
  .createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "http://localhost:8080");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") return res.end();
    const name = decodeURIComponent((req.url || "").replace(/^\//, ""));
    if (req.method !== "POST" || !allowed.has(name)) {
      res.statusCode = 404;
      return res.end("no");
    }
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const buf = Buffer.concat(chunks);
      fs.writeFileSync(path.join(outDir, name), buf);
      console.log(`saved ${name} ${buf.length} bytes`);
      res.end("ok");
    });
  })
  .listen(port, "127.0.0.1", () => console.log(`receiver on 127.0.0.1:${port}`));
