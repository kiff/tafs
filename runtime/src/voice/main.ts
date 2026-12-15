import { liveConfig } from "./live.js";
import { cachedToken, managedIdentityToken, relayServer, TOKENS_EVERY_MS, WARM_AHEAD_MS, warmTokens } from "./relay.js";

/**
 * The relay's process. Its settings are names in its environment; a missing or wrong one stops it at start, named,
 * never echoed. It holds no key: both tokens come from its managed identity.
 */
const env = process.env;
const need = (name: string): string => {
  const v = env[name];
  if (!v) {
    console.error(`voice relay: ${name} is not set`);
    process.exit(2);
  }
  return v;
};
const https = (name: string): string => {
  const v = need(name).replace(/\/+$/, "");
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(v)) {
    console.error(`voice relay: ${name} is an https origin`);
    process.exit(2);
  }
  return v;
};

const live = liveConfig({ host: need("VOICE_LIVE_HOST"), model: env.VOICE_LIVE_MODEL, voice: env.VOICE_LIVE_VOICE, apiVersion: env.VOICE_LIVE_API_VERSION, pauseMs: Number(env.VOICE_LIVE_PAUSE_MS), allToTaf: env.VOICE_ALL_TO_TAF === "on" });
if (typeof live === "string") {
  console.error(`voice relay: ${live}`);
  process.exit(2);
}
const tafs = https("TAFS_API");
const audience = need("TAFS_RELAY_AUDIENCE");
const relayToken = cachedToken(() => managedIdentityToken(audience));
const voiceToken = cachedToken(() => managedIdentityToken("https://cognitiveservices.azure.com"));
const log = (fields: Record<string, string | number>) => console.log(JSON.stringify({ at: new Date().toISOString(), ...fields }));
const server = relayServer({
  endpoints: { tafs, stream: env.TAFS_STREAM_API ? https("TAFS_STREAM_API") : tafs, kiff: https("KIFF_API") },
  live,
  relayToken,
  voiceToken,
  log,
});
// Both tokens fetched now and kept fresh, so no call waits on them; a call that comes first shares the fetch.
const warm = () => void warmTokens({ relay: () => relayToken(WARM_AHEAD_MS), voice: () => voiceToken(WARM_AHEAD_MS) }, log);
warm();
setInterval(warm, TOKENS_EVERY_MS).unref();
server.listen(Number(env.PORT) || 8080, () => console.log(JSON.stringify({ event: "listening" })));
