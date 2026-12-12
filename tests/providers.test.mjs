import { test } from "node:test";
import assert from "node:assert/strict";
import { PROVIDERS, providerFor, startArgv, parseCodexModels, parseOpencodeModels, parseOpencodeApiModels, parseOmpModels } from "../mods/agents-ui/core/providers.js";
import { ADAPTERS } from "../mods/agents-ui/adapters/index.js";

test("every provider has an adapter to read its chat", () => {
  for (const p of PROVIDERS) assert.ok(ADAPTERS.some((a) => a.id === p.key), p.key);
});

test("start commands carry the model the way each CLI takes it", () => {
  assert.deepEqual(startArgv(providerFor("claude"), ["claude"], "opus"), ["claude", "--model", "opus"]);
  assert.deepEqual(startArgv(providerFor("codex"), ["codex", "--no-daemon"], "gpt-6.3-astra"), ["codex", "--no-daemon", "-m", "gpt-6.3-astra"]);
  assert.deepEqual(startArgv(providerFor("omp"), null, "anthropic/claude-fable-5"), ["omp", "--model=anthropic/claude-fable-5"]);
  assert.deepEqual(startArgv(providerFor("opencode"), ["opencode"], "opencode/big-pickle"), ["env", 'OPENCODE_CONFIG_CONTENT={"model":"opencode/big-pickle"}', "opencode", "--standalone"]);
  assert.deepEqual(startArgv(providerFor("claude"), ["my-claude"], null), ["my-claude"]); // Herdr's run wins
});

test("codex models: listed ones, in priority order", () => {
  const text = JSON.stringify({ models: [
    { slug: "b", display_name: "B", visibility: "list", priority: 2 },
    { slug: "hidden", display_name: "H", visibility: "hide", priority: 0 },
    { slug: "a", display_name: "A", visibility: "list", priority: 1 },
  ] });
  assert.deepEqual(parseCodexModels(text).map((m) => m.id), ["a", "b"]);
  assert.deepEqual(parseCodexModels("not json"), []);
});

test("opencode models: provider/model lines", () => {
  const out = parseOpencodeModels("opencode/big-pickle\nwarning: x\nanthropic/claude-sonnet-4-5\n");
  assert.deepEqual(out, [
    { id: "opencode/big-pickle", label: "big-pickle", group: "opencode" },
    { id: "anthropic/claude-sonnet-4-5", label: "claude-sonnet-4-5", group: "anthropic" },
  ]);
});

test("omp models: chat models by selector", () => {
  const text = JSON.stringify({ models: [
    { provider: "anthropic", kind: "chat", id: "claude-fable-5", selector: "anthropic/claude-fable-5", name: "Claude Fable 5" },
    { provider: "openai", kind: "embedding", id: "e", selector: "openai/e", name: "E" },
  ] });
  assert.deepEqual(parseOmpModels(text), [{ id: "anthropic/claude-fable-5", label: "Claude Fable 5", group: "anthropic", efforts: [] }]);
});

test("opencode api models: variants are the efforts", () => {
  const text = JSON.stringify({ data: [
    { id: "deepseek-v4.1-flash-free", providerID: "opencode", name: "DeepSeek V4.1 Flash Free", variants: [{ id: "low" }, { id: "high" }, { id: "max" }], enabled: true },
    { id: "big-pickle", providerID: "opencode", name: "Big Pickle", variants: [] },
    { id: "off", providerID: "x", name: "Off", enabled: false },
  ] });
  assert.deepEqual(parseOpencodeApiModels(text), [
    { id: "opencode/deepseek-v4.1-flash-free", label: "DeepSeek V4.1 Flash Free", group: "opencode", efforts: ["low", "high", "max"] },
    { id: "opencode/big-pickle", label: "Big Pickle", group: "opencode", efforts: [] },
  ]);
});
