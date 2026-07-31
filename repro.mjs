import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "pty-role-repro-"));
const source = path.join(root, "pty-source");
const sessionRoot = path.join(root, "sessions");
fs.mkdirSync(sessionRoot);
process.env.PTY_ROOT = sessionRoot;

execFileSync(
  "git",
  ["clone", "--quiet", "https://github.com/compoundingtech/pty.git", source],
  { stdio: "inherit" },
);
execFileSync(
  "git",
  ["-C", source, "checkout", "--quiet", "d5fabc3917407aeb937a012bd97679c303e18033"],
  { stdio: "inherit" },
);
execFileSync("npm", ["ci", "--quiet"], { cwd: source, stdio: "inherit" });
execFileSync("npm", ["run", "build", "--silent"], {
  cwd: source,
  stdio: "inherit",
});

const distUrl = (file) => pathToFileURL(path.join(source, "dist", file)).href;
const { getSocketPath } = await import(distUrl("client-api.js"));
const { PtyServer } = await import(distUrl("server.js"));
const {
  MessageType,
  PacketReader,
  encodeAttach,
  encodeData,
  encodePeek,
  encodeStatus,
} = await import(distUrl("protocol.js"));

const name = "role-transition";
const server = new PtyServer({
  name,
  command: "cat",
  args: [],
  displayCommand: "cat",
  cwd: sessionRoot,
  rows: 24,
  cols: 80,
});
await server.ready;

const socket = net.createConnection(getSocketPath(name));
await new Promise((resolve, reject) => {
  socket.once("connect", resolve);
  socket.once("error", reject);
});

const reader = new PacketReader();
const packets = [];
let wake;
socket.on("data", (data) => {
  packets.push(...reader.feed(data));
  wake?.();
});

const waitFor = async (predicate, timeoutMs = 2000) => {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("timed out waiting for server packet")),
        Math.max(0, deadline - Date.now()),
      );
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
    wake = undefined;
  }
};

try {
  socket.write(encodePeek());
  await waitFor(() => packets.some((packet) => packet.type === MessageType.SCREEN));

  socket.write(encodeAttach(20, 70));
  await waitFor(
    () => packets.filter((packet) => packet.type === MessageType.SCREEN).length === 2,
  );
  socket.write(encodeStatus());
  await waitFor(() => packets.some((packet) => packet.type === MessageType.STATUS));

  const statusPacket = packets.filter((packet) => packet.type === MessageType.STATUS).at(-1);
  const stats = JSON.parse(statusPacket.payload.toString());
  console.log("expected role after PEEK -> ATTACH: writable");
  console.log("actual client counts:", stats.clients);
  assert.equal(stats.clients.attached, 1);
  assert.equal(stats.clients.readOnly, 0);

  socket.write(encodeData("writable-again\n"));
  await waitFor(() =>
    packets.some(
      (packet) =>
        packet.type === MessageType.DATA &&
        packet.payload.toString().includes("writable-again"),
    ),
  );
} finally {
  socket.destroy();
  await server.close();
  fs.rmSync(root, { recursive: true, force: true });
}
