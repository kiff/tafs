// Why a test account's runs didn't run to done, over the last days (default 3): read only, printed as counts by cause
// (src/cloud/runcauses.ts), every value from a closed list, so the output can be posted as it is. Only an account in
// runcauses.ts TEST_ACCOUNTS (by its id's sha256) is read.
// It reads each taf from tafs cloud's table (GetItem on `tafs#<account>` only) and its runs from kiff/agents, signed with
// the AWS credentials in the environment. It changes nothing.
//   npx esbuild scripts/runs-read.ts --bundle --platform=node --format=esm --outfile=/tmp/runs-read.mjs \
//     '--banner:js=import{createRequire}from"module";const require=createRequire(import.meta.url);'
// A read that fails prints one line (`read_failed: dynamo`, `read_failed: agents <status>`), never the error's words.
//   ACCOUNT=<account> AGENTS_URL=<kiff/agents' URL> TABLE=<tafs cloud's table> node /tmp/runs-read.mjs [days]
import { DynamoDBClient, GetItemCommand } from "@aws-sdk/client-dynamodb";
import { Agents, envCredentials, type Run } from "../src/cloud/agents.js";
import { type BrowserWay, isTestAccount, readFailed, summary } from "../src/cloud/runcauses.js";

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

const account = need("ACCOUNT");
// A test account's alone (runcauses.ts TEST_ACCOUNTS): a real person's runs are theirs, and reading them is the owner's word.
if (!isTestAccount(account)) throw new Error("ACCOUNT isn't one of the test accounts this read may be run on (runcauses.ts TEST_ACCOUNTS)");
const days = Number(process.argv[2] ?? "3");
const region = process.env.AGENTS_REGION ?? "eu-west-1";
const now = new Date();
const since = now.getTime() - days * 86_400_000;

/** Stops the read with one fixed line: an error's own message or stack can carry an id, so it's never printed. */
function stop(where: "dynamo" | "agents", err: unknown): never {
  console.log(readFailed(where, err));
  process.exit(1);
}

const dynamo = new DynamoDBClient({ region: process.env.DATA_REGION ?? region });
const item = await dynamo.send(new GetItemCommand({ TableName: need("TABLE"), Key: { id: { S: `tafs#${account}` } }, ConsistentRead: true }))
  .catch((err: unknown) => stop("dynamo", err));
const tafs = Object.values(item.Item?.tafs?.M ?? {}).flatMap((v) => {
  try { return [JSON.parse(v.S ?? "") as { id: string; browse?: { way?: string } }]; } catch { return []; }
});
const agents = new Agents({ url: need("AGENTS_URL"), region, credentials: envCredentials });
const read: Array<{ run: Run; way: BrowserWay }> = [];
for (const taf of tafs) {
  const way: BrowserWay = taf.browse?.way === "cloud" || taf.browse?.way === "chrome" ? taf.browse.way : "none";
  const runs = await agents.runs(account, taf.id, false, 100).catch((err: unknown) => stop("agents", err));
  for (const run of runs) if (Date.parse(run.created) >= since) read.push({ run, way });
}
console.log(`${tafs.length} tafs, ${read.length} runs in the last ${days} days`);
for (const line of summary(read, now)) console.log(line);
