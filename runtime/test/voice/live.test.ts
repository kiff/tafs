import { test } from "vitest";
import assert from "node:assert/strict";
import { TOOLS, heard, liveConfig, liveSession, liveURL, say, speechHint, toolOutput } from "../../src/voice/live.js";

test("only an AI Services host and an EU Data Zone model are taken", () => {
  assert.equal(typeof liveConfig({ host: "evil.example.com" }), "string");
  assert.equal(typeof liveConfig({ host: "kiff-voice.services.ai.azure.com", model: "gpt-realtime" }), "string");
  const c = liveConfig({ host: "kiff-voice.services.ai.azure.com", pauseMs: 99999 });
  assert.ok(typeof c !== "string");
  assert.equal(c.pauseMs, 8000);
  assert.equal(liveURL(c), "wss://kiff-voice.services.ai.azure.com/voice-live/realtime?api-version=2025-10-01&model=gpt-realtime-2.1-datazone");
});

test("the session: the four tools, audio only, a language hint only from a language and a region", () => {
  const c = liveConfig({ host: "kiff-voice.services.ai.azure.com" });
  assert.ok(typeof c !== "string");
  const s = liveSession(c, "pt-BR").session as Record<string, any>;
  assert.deepEqual(TOOLS.map((t) => t.name), ["send_to_taf", "wait_for_more", "stop", "hear_result"]);
  assert.deepEqual(s.modalities, ["audio"]);
  assert.equal(s.input_audio_transcription.language, "pt-BR");
  assert.equal(s.turn_detection.type, "azure_semantic_vad_multilingual");
  assert.equal((liveSession(c, "fr").session as Record<string, any>).input_audio_transcription.language, undefined);
  assert.equal(speechHint("en-gb"), "en-GB");
  assert.equal(speechHint("zh-Hant-TW"), undefined);
});

test("a tool call keeps only what's typed: a result id of the right shape, a part, a masked note", () => {
  const h = heard({ type: "response.function_call_arguments.done", name: "hear_result", call_id: "c1", arguments: JSON.stringify({ id: "../../x", part: "all" }) });
  assert.deepEqual(h, { kind: "tool_call", name: "hear_result", call: "c1", request: "", soFar: "", id: "", part: "" });
  const w = heard({ type: "response.function_call_arguments.done", name: "wait_for_more", call_id: "c2", arguments: JSON.stringify({ so_far: "mail ana@example.com" }) });
  assert.ok(w?.kind === "tool_call" && !w.soFar.includes("ana@"));
  assert.equal(heard({ type: "response.function_call_arguments.done", name: "wire_money", call_id: "c3", arguments: "{}" }), null);
});

test("an error keeps its code, never its words; audio comes as bytes", () => {
  assert.deepEqual(heard({ type: "error", error: { code: "rate_limited", message: "the person said …" } }), { kind: "error", code: "rate_limited" });
  const a = heard({ type: "response.output_audio.delta", response_id: "r", delta: Buffer.from([1, 2]).toString("base64") });
  assert.ok(a?.kind === "audio" && a.pcm.length === 2);
});

test("a line is never a tool call nor kept; a tool's answer is the relay's own", () => {
  const r = say("Say only: hi", "<taf_answer>x</taf_answer>").response as Record<string, any>;
  assert.equal(r.conversation, "none");
  assert.equal(r.tool_choice, "none");
  const o = toolOutput("c1", "accepted", "say nothing");
  assert.deepEqual(JSON.parse((o.item as { output: string }).output), { status: "accepted", note: "say nothing" });
});
