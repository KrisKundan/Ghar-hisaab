// Test harness: serves the in-browser engine over HTTP with an in-memory store, so the
// same end-to-end API test used for the laptop version checks every calculation here.
//   npx tsx tests/engine-server.ts 3500
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { MemoryStore } from "../src/engine/store";
import { handle } from "../src/engine/router";
import { env } from "../src/engine/env";
import type { User } from "../src/engine/types";

env.loadFont = async (name) => new Uint8Array(fs.readFileSync(path.join(__dirname, "..", "public", "fonts", name)));

const store = new MemoryStore();
let account: { username: string; password: string } | null = null;
const sessions = new Set<string>();
const user: User = { id: "test-user", username: "tester", display_name: "Tester", email: "tester@example.com" };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url!, "http://x");
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks);
  const send = (status: number, data: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify(data));
  };
  const sid = /gh=(\w+)/.exec(req.headers.cookie ?? "")?.[1];
  // ---- fake auth (Firebase Auth handles this in the real app) ----
  if (url.pathname === "/api/auth/setup") {
    if (req.method === "GET") return send(200, { needsSetup: !account });
    const b = JSON.parse(raw.toString() || "{}");
    account = { username: b.username, password: b.password };
    const s = Math.random().toString(36).slice(2);
    sessions.add(s);
    return send(200, { ok: true }, { "set-cookie": `gh=${s}; Path=/` });
  }
  if (url.pathname === "/api/auth/login") {
    const b = JSON.parse(raw.toString() || "{}");
    if (!account || b.username !== account.username || b.password !== account.password) return send(401, { error: "Wrong email or password." });
    const s = Math.random().toString(36).slice(2);
    sessions.add(s);
    return send(200, { ok: true }, { "set-cookie": `gh=${s}; Path=/` });
  }
  if (!sid || !sessions.has(sid)) return send(401, { error: "Please sign in again." });

  let body: unknown;
  let files: { name: string; data: Uint8Array }[] | undefined;
  let fields: Record<string, string> | undefined;
  const ct = req.headers["content-type"] ?? "";
  if (ct.includes("multipart/form-data")) {
    const fd = await new Request("http://x", { method: "POST", headers: { "content-type": ct }, body: raw }).formData();
    files = [];
    fields = {};
    for (const [k, v] of fd.entries()) {
      if (typeof v === "string") fields[k] = v;
      else files.push({ name: v.name, data: new Uint8Array(await v.arrayBuffer()) });
    }
  } else if (raw.length) body = JSON.parse(raw.toString());
  const r = await handle(store, user, { method: req.method!, path: url.pathname, query: url.searchParams, body, files, fields });
  const d = r.data as { __download?: boolean; name: string; mime: string; data: Uint8Array };
  if (d && d.__download) {
    const disp = url.searchParams.get("download") === "1" || !url.pathname.startsWith("/api/attachments/") ? "attachment" : "inline";
    res.writeHead(200, { "content-type": d.mime, "content-disposition": `${disp}; filename="${encodeURIComponent(d.name)}"` });
    return res.end(Buffer.from(d.data));
  }
  send(r.status, r.data);
});
server.listen(Number(process.argv[2] || 3500), () => console.log("engine test server ready"));
