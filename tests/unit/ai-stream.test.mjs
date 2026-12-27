import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function loadStream(listen) {
  const source = readFileSync(new URL("../../src/lib/ai-stream.ts", import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(js, {
    exports,
    require: (name) => {
      if (name === "@tauri-apps/api/event") return { listen };
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return exports.listenAiStream;
}

test("cleans up successful listeners when another registration fails", async () => {
  const closed = [];
  const listenAiStream = loadStream((name) => name === "ai-stream-done"
    ? Promise.reject(new Error("registration failed"))
    : Promise.resolve(() => closed.push(name)));
  await assert.rejects(listenAiStream("id", {}), /registration failed/);
  assert.deepEqual(closed.sort(), ["ai-stream-chunk", "ai-stream-error"]);
});

test("filters requests and releases listeners exactly once on completion", async () => {
  const callbacks = new Map();
  let closed = 0;
  const listenAiStream = loadStream((name, callback) => {
    callbacks.set(name, callback);
    return Promise.resolve(() => { closed++; });
  });
  const chunks = [];
  const done = [];
  const release = await listenAiStream("wanted", {
    onChunk: (text) => chunks.push(text),
    onDone: (text) => done.push(text),
  });
  callbacks.get("ai-stream-chunk")({ payload: { request_id: "other", delta: "no" } });
  callbacks.get("ai-stream-chunk")({ payload: { request_id: "wanted", delta: "yes" } });
  callbacks.get("ai-stream-done")({ payload: { request_id: "wanted", full_text: "yes" } });
  release();
  assert.deepEqual(chunks, ["yes"]);
  assert.deepEqual(done, ["yes"]);
  assert.equal(closed, 3);
});
