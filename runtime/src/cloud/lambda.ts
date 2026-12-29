import { planqueBound } from "./planque-bound.js";
import { accessRecords, accessTable, type AccessRecords } from "./access-record.js";
import { frontDoorKeys, type FrontDoor } from "./front-door.js";
import { connectLines, connectLinesConfig } from "./doors/connect.js";
import { chatLinesAccess } from "./chatlines.js";
import { withCommit } from "./commit.js";
import { type DataExportPayload, isDataExportJob, runDataExport } from "./data-export-job.js";
import { invokeSelf } from "./self-invoke.js";
import { deviceItem, deviceOf } from "./push-store.js";
import { type AttributeValue, ConditionalCheckFailedException, DeleteItemCommand, DynamoDBClient, GetItemCommand, PutItemCommand, ScanCommand, UpdateItemCommand } from "@aws-sdk/client-dynamodb";
import { CreateSecretCommand, DeleteSecretCommand, GetSecretValueCommand, PutSecretValueCommand, ResourceExistsException, ResourceNotFoundException, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { appSecret } from "./appsecret.js";
import { hpkeOpen, sealedClaimKey } from "./sealed_claim.js";
import { picturesKeys } from "./planque-pictures.js";
import { productsKey } from "./planque-products.js";
import { accountIndex } from "./accountindex.js";
import { GROUPS, SWEEPS, sweepsFor, tick } from "./tick.js";
import { accountItems, accountPrefixes, isAccountItem } from "./account.js";
import { type AccountStore, agentAlertSecrets, keepAccount } from "./accounts.js";
import { agentKeys } from "./agentkeys.js";
import { claimItem, claimOf } from "./claim-item.js";
import { Agents, envCredentials } from "./agents.js";
import { apnsSender, type ProviderToken, type TokenStore } from "./apns.js";
import { type Deletion, type Deletions, httpPeer } from "./deletion.js";
import type { DeletionHalt, DeletionHalts } from "./kiffdeletion.js";
import { fcmSender } from "./fcm.js";
import { KIFF_API } from "./kiff.js";
import { planqueURL } from "./setupdef.js";
import { forwardAlert, forwardHand, handsAddress, type ReadyRun } from "./forward.js";
import { type AccountData, type Accounts, dataExportDeps, type Archived, type Claims, type Deps, handle, handleStream, sweepConsent, type HTTPEvent, type HTTPResult, type Keys, type Names, type Removals, type Slots, type Taf, type Tafs, skillStores } from "./handler.js";
import { runUpgrade, type UpgradePass, upgradeAskedBy } from "./upgrade.js";
import { routing, silencing, type Device, type PushStore } from "./push.js";
import { appendKeptPut, appendKeptUpdate, appendKeptWrites, type CoachStore, extendUpdate } from "./coach.js";
import { type DoorsConfig, type DoorsDeps, loadedDoors } from "./doors/doors.js";
import { doorSteerFrom } from "./doors/steer.js";
import { haltAccountsFrom } from "./haltwatch.js";
import { emailAPIBase, emailProvider } from "./doors/email.js";
import type { DoorSecrets, DoorStore } from "./doors/model.js";
import { whatsappClient } from "./doors/whatsapp.js";
import { type JsonWebKey, type VoiceConfig, type VoiceDeps, voiceAccess } from "./voice.js";
import { eventLog } from "./events.js";
import type { ReportsDeps } from "./reports.js";
import { errorKind } from "./logsafe.js";
import { loadReaders } from "./words/told.js";

// Before the first call is taken: nobody's message waits for the language libraries (words/told.ts).
await loadReaders();

/**
 * kiff/agents, where every taf runs: its API (AWS_IAM function URL, signed
 * with this function's role), its alerts URL, and the region of both, whose
 * Secrets Manager holds the tafs' KIFF keys and the accounts' alert secrets.
 */
function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}
const AGENTS_REGION = process.env.AGENTS_REGION ?? "eu-west-1";
/** Where kiff/agents reads each taf's key: <prefix><tenant>/<key_ref>, key_ref being kiff/<taf>. */
const KEYS_PREFIX = process.env.AGENTS_SECRETS_PREFIX ?? "agents/";
/** Where kiff/agents' alerts function reads each KIFF account's alert secret: <prefix><account>. */
const ACCOUNTS_PREFIX = process.env.KIFF_ACCOUNTS_PREFIX ?? "agents-accounts/";

let agentsClient: Agents | undefined;
function agents(): Agents {
  agentsClient ??= new Agents({ url: need("AGENTS_URL"), region: AGENTS_REGION, credentials: envCredentials });
  return agentsClient;
}

const secrets = new SecretsManagerClient({ region: AGENTS_REGION, maxAttempts: 5 });

/** tafs cloud's own keys: one secret (TAFS_SECRET_ID), falling back to each key's old secret until it's proven live. */
const ownKeys = appSecret(
  async (id, region) => (await new SecretsManagerClient({ region }).send(new GetSecretValueCommand({ SecretId: id }))).SecretString,
  process.env,
  // The push keys were read in DATA_REGION, else the function's own region, as the SDK picks it.
  { agents: AGENTS_REGION, data: process.env.DATA_REGION || process.env.AWS_REGION || AGENTS_REGION },
);

/**
 * tafs cloud's key for opening a Setup claim KIFF sealed to it (sealed_claim.ts): its own secret, SEALED_CLAIM_SECRET_ID
 * (SEALED_CLAIM_SECRET_REGION for another region), holding `<kid>:<base64url X25519 private key>`. Unset: no sealed start.
 */
const sealedClaimSecret = process.env.SEALED_CLAIM_SECRET_ID
  ? sealedClaimKey(async () => (await new SecretsManagerClient({ region: process.env.SEALED_CLAIM_SECRET_REGION || AGENTS_REGION })
    .send(new GetSecretValueCommand({ SecretId: process.env.SEALED_CLAIM_SECRET_ID }))).SecretString?.trim() || undefined)
  : undefined;

/**
 * What tells a call that came through CloudFront from one that came past it (front-door.ts): the front door's key, in its own
 * secret, FRONT_DOOR_SECRET_ID (FRONT_DOOR_SECRET_REGION for another region). Unset: nothing is asked. TAFS_FRONT_DOOR_ONLY
 * "on" has a person's routes refuse what came past it; until then it's counted.
 */
const frontDoor: FrontDoor | undefined = process.env.FRONT_DOOR_SECRET_ID
  ? {
    keys: frontDoorKeys(async () => (await new SecretsManagerClient({ region: process.env.FRONT_DOOR_SECRET_REGION || AGENTS_REGION })
      .send(new GetSecretValueCommand({ SecretId: process.env.FRONT_DOOR_SECRET_ID }))).SecretString),
    only: process.env.TAFS_FRONT_DOOR_ONLY === "on",
  }
  : undefined;

/**
 * planque's keys for reading an account's picture yes (`ownKeys`, part `planque_pictures`). With none set, the read
 * answers 503 and planque takes no screenshots: the part is added only on the owner's line, beside planque's own.
 */
const planquePicturesKeys = async (): Promise<string[]> =>
  ownKeys.configured("planque_pictures") ? picturesKeys(await ownKeys.text("planque_pictures")) : [];

/**
 * tafs cloud's key for reading back a product read planque kept (`ownKeys`, part `tafs_products`). With none set, a taf's
 * products item is refused and nothing is kept: the part is added only on the owner's line, beside planque's own.
 */
const planqueProductsKey = async (): Promise<string | undefined> =>
  ownKeys.configured("tafs_products") ? productsKey(await ownKeys.text("tafs_products")) : undefined;

/** Makes the secret, or gives it a new value when it exists. */
async function putSecret(name: string, value: string, description: string): Promise<void> {
  try {
    await secrets.send(new CreateSecretCommand({ Name: name, SecretString: value, Description: description }));
  } catch (err) {
    if (!(err instanceof ResourceExistsException)) throw err;
    await secrets.send(new PutSecretValueCommand({ SecretId: name, SecretString: value }));
  }
}

const secretKeys: Keys = {
  put: (tenant, tafID, key) => putSecret(`${KEYS_PREFIX}${tenant}/kiff/${tafID}`, key, "A taf's KIFF agent key, for kiff/agents"),
  async remove(tenant, tafID) {
    try {
      // For good, at once: a removed taf's key must not outlive it.
      await secrets.send(new DeleteSecretCommand({ SecretId: `${KEYS_PREFIX}${tenant}/kiff/${tafID}`, ForceDeleteWithoutRecovery: true }));
    } catch (err) {
      if (!(err instanceof ResourceNotFoundException)) throw err;
    }
  },
};

/** The tafs' keys go through kiff/agents once it keeps them; until then, a secret each (secretKeys). */
const keys: Keys = agentKeys({
  putKey: (tenant, tafID, key) => agents().putKey(tenant, tafID, key),
  removeKey: (tenant, tafID) => agents().removeKey(tenant, tafID),
}, secretKeys);

/** Each account's alert secret for kiff/agents, with the hash of what was written (account#id) beside it in the table. */
const accountStore: AccountStore = {
  async hash(account) {
    const out = await dynamo.send(new GetItemCommand({ TableName: TABLE, Key: { id: { S: `account#${account}` } }, ConsistentRead: true }));
    return out.Item?.hash?.S;
  },
  async swapHash(account, prev, next) {
    try {
      await dynamo.send(new PutItemCommand({
        TableName: TABLE,
        Item: { id: { S: `account#${account}` }, hash: { S: next } },
        ConditionExpression: prev === undefined ? "attribute_not_exists(#h)" : "#h = :prev",
        ExpressionAttributeNames: { "#h": "hash" },
        ...(prev === undefined ? {} : { ExpressionAttributeValues: { ":prev": { S: prev } } }),
      }));
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  },
  // Through kiff/agents once it keeps them; until then, a secret each.
  writeSecret: agentAlertSecrets(
    { putAlertSecret: (tenant, secret) => agents().putAlertSecret(tenant, secret) },
    (account, tenant, secret) =>
      putSecret(`${ACCOUNTS_PREFIX}${account}`, JSON.stringify({ tenant, secret }), "A KIFF account's alert secret, for kiff/agents' alerts"),
  ),
};
const accounts: Accounts = { put: (account, tenant, secret) => keepAccount(accountStore, account, tenant, secret) };

/** KIFF's alert, handed to kiff/agents' alerts function (forward.ts). */
function forward(signature: string, raw: string): Promise<ReadyRun | undefined> {
  return forwardAlert(fetch, need("AGENTS_ALERTS_URL"), signature, raw);
}

/**
 * planque's note that a hand-over was answered, handed to kiff/agents' alerts function at its own path
 * (AGENTS_HANDS_URL, https only); with none set, or one that isn't https, POST /v1/planque/hands is 404.
 */
const handsURL = handsAddress(process.env.AGENTS_HANDS_URL);
if (process.env.AGENTS_HANDS_URL && !handsURL) console.error("hand: AGENTS_HANDS_URL isn't an https address; the route stays off");
const forwardHandTo = handsURL
  ? (signature: string, body: Uint8Array<ArrayBuffer>) => forwardHand(fetch, handsURL, signature, body) : undefined;

/**
 * Where tafs cloud keeps its data: its table and its push key. DATA_REGION
 * when set (eu-west-1), else this function's own region. It lets the data
 * move to the EU before the functions do, so the URLs the app and the email
 * door already call keep working meanwhile.
 */
const DATA_REGION = process.env.DATA_REGION || undefined;

/** Taf names per account, claimed with a conditional write so only one request wins. */
// Up to five tries, backing off by how often the table refuses for its rate: a burst waits rather than failing (busy.ts).
const dynamo = new DynamoDBClient({ region: DATA_REGION, maxAttempts: 5, retryMode: "adaptive" });
/** The record of a person's use from Brazil, in its own table (ACCESS_RECORDS_TABLE). Unset: none is kept. */
const access: AccessRecords | undefined = process.env.ACCESS_RECORDS_TABLE
  ? accessRecords(accessTable(process.env.ACCESS_RECORDS_TABLE, (put) => dynamo.send(put)))
  : undefined;
const names: Names = {
  async claim(tenant, name, owner) {
    try {
      await dynamo.send(new PutItemCommand({
        TableName: process.env.NAMES_TABLE ?? "tafs-cloud-names",
        Item: { id: { S: `${tenant}#${name}` }, owner: { S: owner }, at: { S: new Date().toISOString() } },
        ConditionExpression: "attribute_not_exists(id)",
      }));
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  },
  async release(tenant, name, owner) {
    try {
      await dynamo.send(new DeleteItemCommand({
        TableName: process.env.NAMES_TABLE ?? "tafs-cloud-names",
        Key: { id: { S: `${tenant}#${name}` } },
        // Only this owner's claim, or one from before owners: never a newer start's.
        ConditionExpression: owner ? "attribute_not_exists(#o) OR #o = :o" : "attribute_not_exists(#o)",
        ExpressionAttributeNames: { "#o": "owner" },
        ...(owner ? { ExpressionAttributeValues: { ":o": { S: owner } } } : {}),
      }));
    } catch (err) {
      if (!(err instanceof ConditionalCheckFailedException)) throw err;
    }
  },
};

/**
 * Chat message slots, in the same table: one item per slot, claimed with
 * attribute_not_exists, and a ttl so DynamoDB removes old windows.
 */
const slots: Slots = {
  async claim(key, expiresAt) {
    try {
      await dynamo.send(new PutItemCommand({
        TableName: process.env.NAMES_TABLE ?? "tafs-cloud-names",
        Item: { id: { S: key }, ttl: { N: String(Math.floor(expiresAt.getTime() / 1000)) } },
        // DynamoDB removes expired items late, so an expired claim is free too.
        ConditionExpression: "attribute_not_exists(id) OR #ttl < :now",
        ExpressionAttributeNames: { "#ttl": "ttl" },
        ExpressionAttributeValues: { ":now": { N: String(Math.floor(Date.now() / 1000)) } },
      }));
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  },
  async keep(key, expiresAt) {
    await dynamo.send(new PutItemCommand({
      TableName: TABLE,
      Item: { id: { S: key }, ttl: { N: String(Math.floor(expiresAt.getTime() / 1000)) } },
    }));
  },
  async release(key) {
    await dynamo.send(new DeleteItemCommand({ TableName: TABLE, Key: { id: { S: key } } }));
  },
  async held(key) {
    const out = await dynamo.send(new GetItemCommand({ TableName: TABLE, Key: { id: { S: key } }, ConsistentRead: true }));
    const ttl = Number(out.Item?.ttl?.N ?? 0);
    return Boolean(out.Item) && ttl * 1000 > Date.now();
  },
};

const TABLE = process.env.NAMES_TABLE ?? "tafs-cloud-names";

/**
 * Each account's phones and KIFF target secrets, in one item of the same
 * table (push#tenant): devices and secrets are maps, each entry set or
 * removed on its own, so two phones registering at once both land.
 */
const MAX_SECRETS = 5;
const push: PushStore = {
  async get(tenant) {
    const out = await dynamo.send(new GetItemCommand({ TableName: TABLE, Key: { id: { S: `push#${tenant}` } }, ConsistentRead: true }));
    const devices: Device[] = Object.entries(out.Item?.devices?.M ?? {}).flatMap(([token, v]) => {
      const d = deviceOf(token, v.M ?? {});
      return d ? [d] : [];
    });
    const secrets = Object.values(out.Item?.secrets?.M ?? {})
      .map((v) => ({ s: v.M?.secret?.S ?? "", at: v.M?.at?.S ?? "" }))
      .filter((x) => x.s)
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((x) => x.s);
    return { devices, secrets };
  },
  async addDevice(tenant, d) {
    await setEntry(tenant, "devices", d.token, deviceItem(d));
  },
  async removeDevice(tenant, token) {
    await dynamo.send(new UpdateItemCommand({
      TableName: TABLE, Key: { id: { S: `push#${tenant}` } },
      UpdateExpression: "REMOVE devices.#k", ExpressionAttributeNames: { "#k": token },
    }));
  },
  async addSecret(tenant, targetID, secret, at) {
    await setEntry(tenant, "secrets", targetID, { secret: { S: secret }, at: { S: at } });
    // Keep the newest few: older targets were replaced in KIFF and sign nothing more.
    const out = await dynamo.send(new GetItemCommand({ TableName: TABLE, Key: { id: { S: `push#${tenant}` } }, ConsistentRead: true }));
    const old = Object.entries(out.Item?.secrets?.M ?? {})
      .sort(([, a], [, b]) => (b.M?.at?.S ?? "").localeCompare(a.M?.at?.S ?? ""))
      .slice(MAX_SECRETS)
      .map(([id]) => id);
    if (old.length === 0) return;
    await dynamo.send(new UpdateItemCommand({
      TableName: TABLE, Key: { id: { S: `push#${tenant}` } },
      UpdateExpression: `REMOVE ${old.map((_, i) => `secrets.#o${i}`).join(", ")}`,
      ExpressionAttributeNames: Object.fromEntries(old.map((id, i) => [`#o${i}`, id])),
    }));
  },
};

/** Sets map.key on the account's item, making the item and the map first if need be. */
async function setEntry(tenant: string, map: "devices" | "secrets", key: string, value: Record<string, AttributeValue>) {
  const Key = { id: { S: `push#${tenant}` } };
  await dynamo.send(new UpdateItemCommand({
    TableName: TABLE, Key,
    UpdateExpression: "SET #m = if_not_exists(#m, :empty)",
    ExpressionAttributeNames: { "#m": map }, ExpressionAttributeValues: { ":empty": { M: {} } },
  }));
  await dynamo.send(new UpdateItemCommand({
    TableName: TABLE, Key,
    UpdateExpression: "SET #m.#k = :v",
    ExpressionAttributeNames: { "#m": map, "#k": key }, ExpressionAttributeValues: { ":v": { M: value } },
  }));
}

/**
 * Google push for Android phones, with the Firebase project's service-account key, read from Secrets Manager on first
 * use (`ownKeys`, part `fcm`). Off unless FCM_PROJECT_ID is set and the key can be read: an Android phone's registration
 * is then refused.
 */
const fcm = process.env.FCM_PROJECT_ID && ownKeys.configured("fcm")
  ? fcmSender({
    projectId: process.env.FCM_PROJECT_ID,
    credentials: async () => JSON.parse((await ownKeys.text("fcm")) ?? "") as { client_email: string; private_key: string; token_uri?: string },
  })
  : undefined;

/**
 * The one APNs provider token every instance of tafs cloud uses (apns.ts, TokenStore): one item in the table, replaced
 * only if it's still the token the replacing instance read. Its ttl lets DynamoDB remove one long past its hour.
 */
const APNS_TOKEN_KEY = { id: { S: "apns#provider-token" } };
const apnsTokens: TokenStore = {
  async get() {
    const out = await dynamo.send(new GetItemCommand({ TableName: TABLE, Key: APNS_TOKEN_KEY, ConsistentRead: true }));
    const value = out.Item?.token?.S;
    const at = Number(out.Item?.at?.N);
    return value && Number.isFinite(at) ? { value, at } : undefined;
  },
  async swap(prev: ProviderToken | undefined, next: ProviderToken) {
    try {
      await dynamo.send(new PutItemCommand({
        TableName: TABLE,
        Item: { ...APNS_TOKEN_KEY, token: { S: next.value }, at: { N: String(next.at) }, ttl: { N: String(Math.floor(next.at / 1000) + 2 * 3600) } },
        ConditionExpression: prev === undefined ? "attribute_not_exists(id)" : "#at = :prev",
        ...(prev === undefined ? {} : { ExpressionAttributeNames: { "#at": "at" }, ExpressionAttributeValues: { ":prev": { N: String(prev.at) } } }),
      }));
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  },
};

/**
 * Push to every phone: Apple's with the "tafs push" key, read from Secrets Manager on first use, for an iPhone; Google's
 * for an Android phone. Quiet on the phones whose Sound for alerts is off.
 */
const apns = silencing(routing({
  ios: apnsSender({
    keyPEM: async () => {
      if (!ownKeys.configured("apns")) throw new Error("neither TAFS_SECRET_ID nor APNS_SECRET_ID is set");
      return ((await ownKeys.text("apns")) ?? "").trim();
    },
    keyID: process.env.APNS_KEY_ID ?? "",
    teamID: process.env.APNS_TEAM_ID ?? "",
    topic: process.env.APNS_TOPIC ?? "bot.tafs.app",
    // macOS 12's own app (kiff/tafs-macos), registered as `macos`: the same team's key, its own topic.
    macTopic: process.env.APNS_MAC_TOPIC ?? "bot.tafs.macos",
    // One token for every instance: each minting its own was refused as TooManyProviderTokenUpdates.
    tokens: apnsTokens,
  }),
  android: fcm,
}));

const withTafs = accountIndex((c) => dynamo.send(c as never), TABLE);

/**
 * Each account's tafs, in one item (tafs#tenant): a map of taf id → the taf
 * as JSON, each entry set or removed on its own.
 */
const tafs: Tafs = {
  async list(tenant) {
    const out = await dynamo.send(new GetItemCommand({ TableName: TABLE, Key: { id: { S: `tafs#${tenant}` } }, ConsistentRead: true }));
    return Object.values(out.Item?.tafs?.M ?? {}).flatMap((v) => {
      try { return [JSON.parse(v.S ?? "") as Taf]; } catch { return []; }
    });
  },
  async get(tenant, id) {
    return (await this.list(tenant)).find((t) => t.id === id);
  },
  async put(tenant, taf) {
    const Key = { id: { S: `tafs#${tenant}` } };
    // The account's first taf makes its item, and puts the account in the sweeps' index.
    try {
      await dynamo.send(new UpdateItemCommand({ TableName: TABLE, Key, UpdateExpression: "SET tafs = :empty", ConditionExpression: "attribute_not_exists(tafs)", ExpressionAttributeValues: { ":empty": { M: {} } } }));
      await withTafs.add(tenant);
    } catch (err) {
      if (!(err instanceof ConditionalCheckFailedException)) throw err;
    }
    await dynamo.send(new UpdateItemCommand({ TableName: TABLE, Key, UpdateExpression: "SET tafs.#id = :taf", ExpressionAttributeNames: { "#id": taf.id }, ExpressionAttributeValues: { ":taf": { S: JSON.stringify(taf) } } }));
  },
  async putIf(tenant, taf, read) {
    try {
      await dynamo.send(new UpdateItemCommand({
        TableName: TABLE, Key: { id: { S: `tafs#${tenant}` } },
        UpdateExpression: "SET tafs.#id = :taf", ConditionExpression: "tafs.#id = :read",
        ExpressionAttributeNames: { "#id": taf.id },
        ExpressionAttributeValues: { ":taf": { S: JSON.stringify(taf) }, ":read": { S: JSON.stringify(read) } },
      }));
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  },
  async remove(tenant, id) {
    await dynamo.send(new UpdateItemCommand({ TableName: TABLE, Key: { id: { S: `tafs#${tenant}` } }, UpdateExpression: "REMOVE tafs.#id", ExpressionAttributeNames: { "#id": id } }));
  },
  /** The accounts with tafs, from the index (accountindex.ts), not a scan of the table. */
  async tenants() {
    return withTafs.list(Date.now());
  },
};

/**
 * Claimed drafts, in the same table: the taf whose key each one's is (never
 * the key), kept 30 days so a failed start can resume. An app's goes once its taf starts; a draft of
 * Coach's stays and says that its taf was made (`made`), so for those 30 days no old start makes it again.
 */
const claims: Claims = {
  async get(tenant, draftID) {
    const out = await dynamo.send(new GetItemCommand({
      TableName: process.env.NAMES_TABLE ?? "tafs-cloud-names",
      Key: { id: { S: `draft#${tenant}#${draftID}` } },
      ConsistentRead: true,
    }));
    return claimOf(out.Item);
  },
  async put(tenant, draftID, c) {
    await dynamo.send(new PutItemCommand({
      TableName: process.env.NAMES_TABLE ?? "tafs-cloud-names",
      Item: {
        id: { S: `draft#${tenant}#${draftID}` },
        ...claimItem(c),
        ttl: { N: String(Math.floor(Date.now() / 1000) + 30 * 24 * 3600) },
      },
    }));
  },
  async remove(tenant, draftID) {
    await dynamo.send(new DeleteItemCommand({
      TableName: process.env.NAMES_TABLE ?? "tafs-cloud-names",
      Key: { id: { S: `draft#${tenant}#${draftID}` } },
    }));
  },
};

/**
 * Removals not finished, per account, in one item (removing#tenant): a map of
 * deployment id → taf name, each entry set or removed on its own.
 */
const removals: Removals = {
  async list(tenant) {
    const out = await dynamo.send(new GetItemCommand({ TableName: process.env.NAMES_TABLE ?? "tafs-cloud-names", Key: { id: { S: `removing#${tenant}` } }, ConsistentRead: true }));
    return Object.entries(out.Item?.tafs?.M ?? {}).map(([id, v]) => ({ id, name: v.S ?? "" }));
  },
  async add(tenant, r) {
    const TableName = process.env.NAMES_TABLE ?? "tafs-cloud-names";
    const Key = { id: { S: `removing#${tenant}` } };
    await dynamo.send(new UpdateItemCommand({ TableName, Key, UpdateExpression: "SET tafs = if_not_exists(tafs, :empty)", ExpressionAttributeValues: { ":empty": { M: {} } } }));
    await dynamo.send(new UpdateItemCommand({ TableName, Key, UpdateExpression: "SET tafs.#id = :name", ExpressionAttributeNames: { "#id": r.id }, ExpressionAttributeValues: { ":name": { S: r.name } } }));
  },
  async done(tenant, id) {
    await dynamo.send(new UpdateItemCommand({
      TableName: process.env.NAMES_TABLE ?? "tafs-cloud-names", Key: { id: { S: `removing#${tenant}` } },
      UpdateExpression: "REMOVE tafs.#id", ExpressionAttributeNames: { "#id": id },
    }));
  },
};

/**
 * The chats each taf's owner archived while tafs cloud kept archives (kiff/tafs#82),
 * in one item per taf (archived#tenant#taf): a string set of sessions, to move to
 * kiff/agents. Its ttl takes it past when kiff/agents deletes the chats.
 */
const archived: Archived = {
  async list(tenant, tafID) {
    const out = await dynamo.send(new GetItemCommand({ TableName: TABLE, Key: { id: { S: `archived#${tenant}#${tafID}` } }, ConsistentRead: true }));
    return out.Item?.chats?.SS ?? [];
  },
  async remove(tenant, tafID) {
    await dynamo.send(new DeleteItemCommand({ TableName: TABLE, Key: { id: { S: `archived#${tenant}#${tafID}` } } }));
  },
};

/**
 * What tafs cloud keeps for an account beyond its tafs, erased when its owner
 * deletes it (kiff/tafs#185): every table item whose id names the account
 * (account.ts), found by a scan, and the account's old alert secret for
 * kiff/agents (`agents-accounts/<tenant>`): kiffalerts still falls back to it
 * until the old secrets are deleted. The copy kiff/agents keeps in its table
 * goes with its own erase (DELETE /tenant), just before. The tafs' keys go
 * with each taf's removal, before this.
 */
const accountData: AccountData = {
  async erase(tenant) {
    const ids = new Set(accountItems(tenant));
    const prefixes = accountPrefixes(tenant);
    let start: Record<string, AttributeValue> | undefined;
    do {
      const page = await dynamo.send(new ScanCommand({
        TableName: TABLE, ProjectionExpression: "id", ExclusiveStartKey: start,
        FilterExpression: prefixes.map((_, i) => `begins_with(id, :p${i})`).join(" OR "),
        ExpressionAttributeValues: Object.fromEntries(prefixes.map((p, i) => [`:p${i}`, { S: p }])),
      }));
      for (const item of page.Items ?? []) if (item.id?.S && isAccountItem(item.id.S, tenant)) ids.add(item.id.S);
      start = page.LastEvaluatedKey;
    } while (start);
    for (const id of ids) await dynamo.send(new DeleteItemCommand({ TableName: TABLE, Key: { id: { S: id } } }));
    await withTafs.drop(tenant);
    try {
      await secrets.send(new DeleteSecretCommand({ SecretId: `${ACCOUNTS_PREFIX}${tenant}`, ForceDeleteWithoutRecovery: true }));
    } catch (err) {
      if (!(err instanceof ResourceNotFoundException)) throw err;
    }
  },
};

/**
 * What Coach's tools keep (kiff/tafs#206), in the same table, each item under
 * its account's prefix and with a ttl: used permits, operations' answers,
 * tasks handed over, and the lines Coach hasn't read.
 */
const coach: CoachStore = {
  async once(key, expiresAt) {
    try {
      await dynamo.send(new PutItemCommand({
        TableName: TABLE,
        Item: { id: { S: key }, ttl: { N: String(Math.floor(expiresAt.getTime() / 1000)) } },
        ConditionExpression: "attribute_not_exists(id) OR #ttl < :now",
        ExpressionAttributeNames: { "#ttl": "ttl" },
        ExpressionAttributeValues: { ":now": { N: String(Math.floor(Date.now() / 1000)) } },
      }));
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  },
  async get(key) {
    const out = await dynamo.send(new GetItemCommand({ TableName: TABLE, Key: { id: { S: key } }, ConsistentRead: true }));
    if (!out.Item || Number(out.Item.ttl?.N ?? 0) * 1000 <= Date.now()) return undefined;
    if (out.Item.doc?.S !== undefined) return JSON.parse(out.Item.doc.S);
    if (out.Item.list?.L) return out.Item.list.L.map((v) => JSON.parse(v.S ?? "null"));
    return undefined;
  },
  async put(key, value, expiresAt) {
    await dynamo.send(new PutItemCommand({
      TableName: TABLE,
      Item: { id: { S: key }, doc: { S: JSON.stringify(value) }, ttl: { N: String(Math.floor(expiresAt.getTime() / 1000)) } },
    }));
  },
  async putAt(key, value, expiresAt, from) {
    const now = { N: String(Math.floor(Date.now() / 1000)) };
    try {
      await dynamo.send(new PutItemCommand({
        TableName: TABLE,
        Item: { id: { S: key }, doc: { S: JSON.stringify(value) }, ver: { N: String(from + 1) }, ttl: { N: String(Math.floor(expiresAt.getTime() / 1000)) } },
        ...(from === 0
          ? { ConditionExpression: "attribute_not_exists(id) OR #ttl < :now", ExpressionAttributeValues: { ":now": now } }
          : { ConditionExpression: "#ver = :from AND #ttl >= :now", ExpressionAttributeNames: { "#ver": "ver", "#ttl": "ttl" },
            ExpressionAttributeValues: { ":from": { N: String(from) }, ":now": now } }),
        ...(from === 0 ? { ExpressionAttributeNames: { "#ttl": "ttl" } } : {}),
      }));
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  },
  async extend(key, expiresAt, from) {
    try {
      await dynamo.send(new UpdateItemCommand(extendUpdate(TABLE, key, expiresAt, from, new Date())));
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  },
  async append(key, item, expiresAt) {
    await dynamo.send(new UpdateItemCommand({
      TableName: TABLE,
      Key: { id: { S: key } },
      UpdateExpression: "SET #l = list_append(if_not_exists(#l, :empty), :item), #ttl = :ttl",
      ExpressionAttributeNames: { "#l": "list", "#ttl": "ttl" },
      ExpressionAttributeValues: {
        ":empty": { L: [] }, ":item": { L: [{ S: JSON.stringify(item) }] },
        ":ttl": { N: String(Math.floor(expiresAt.getTime() / 1000)) },
      },
    }));
  },
  async appendKept(key, item, expiresAt) {
    // A list past its ttl, not yet deleted, starts again with this item, unless another writer started it first.
    await appendKeptWrites({
      update: () => dynamo.send(new UpdateItemCommand(appendKeptUpdate(TABLE, key, item, expiresAt, new Date()))),
      put: () => dynamo.send(new PutItemCommand(appendKeptPut(TABLE, key, item, expiresAt, new Date()))),
    }, (err) => err instanceof ConditionalCheckFailedException);
  },
  async take(key) {
    const out = await dynamo.send(new DeleteItemCommand({ TableName: TABLE, Key: { id: { S: key } }, ReturnValues: "ALL_OLD" }));
    if (!out.Attributes || Number(out.Attributes.ttl?.N ?? 0) * 1000 <= Date.now()) return [];
    return (out.Attributes.list?.L ?? []).map((v) => JSON.parse(v.S ?? "null"));
  },
  async remove(key) {
    await dynamo.send(new DeleteItemCommand({ TableName: TABLE, Key: { id: { S: key } } }));
  },
};

/**
 * What doors keep (doors/model.ts), in the same table: each item a JSON doc
 * with an optional ttl, and a day's count as a number (`n`) that only grows
 * to its limit.
 */
const doorStore: DoorStore = {
  async get(key) {
    const out = await dynamo.send(new GetItemCommand({ TableName: TABLE, Key: { id: { S: key } }, ConsistentRead: true }));
    const ttl = out.Item?.ttl?.N;
    if (!out.Item || (ttl && Number(ttl) * 1000 <= Date.now())) return undefined;
    if (out.Item.n?.N !== undefined) return Number(out.Item.n.N);
    return out.Item.doc?.S !== undefined ? JSON.parse(out.Item.doc.S) : undefined;
  },
  async put(key, value, expiresAt) {
    await dynamo.send(new PutItemCommand({
      TableName: TABLE,
      Item: { id: { S: key }, doc: { S: JSON.stringify(value) }, ...(expiresAt ? { ttl: { N: String(Math.floor(expiresAt.getTime() / 1000)) } } : {}) },
    }));
  },
  async create(key, value, expiresAt) {
    try {
      await dynamo.send(new PutItemCommand({
        TableName: TABLE,
        Item: { id: { S: key }, doc: { S: JSON.stringify(value) }, ...(expiresAt ? { ttl: { N: String(Math.floor(expiresAt.getTime() / 1000)) } } : {}) },
        ConditionExpression: "attribute_not_exists(id) OR #ttl < :now",
        ExpressionAttributeNames: { "#ttl": "ttl" },
        ExpressionAttributeValues: { ":now": { N: String(Math.floor(Date.now() / 1000)) } },
      }));
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  },
  async remove(key) {
    await dynamo.send(new DeleteItemCommand({ TableName: TABLE, Key: { id: { S: key } } }));
  },
  async swap(key, prev, next, expiresAt) {
    try {
      await dynamo.send(new PutItemCommand({
        TableName: TABLE,
        Item: { id: { S: key }, doc: { S: JSON.stringify(next) }, ...(expiresAt ? { ttl: { N: String(Math.floor(expiresAt.getTime() / 1000)) } } : {}) },
        // What get read: the same JSON, written by JSON.stringify, read back by JSON.parse.
        ...(prev === undefined
          ? { ConditionExpression: "attribute_not_exists(id) OR #ttl < :now", ExpressionAttributeNames: { "#ttl": "ttl" }, ExpressionAttributeValues: { ":now": { N: String(Math.floor(Date.now() / 1000)) } } }
          : { ConditionExpression: "#doc = :prev", ExpressionAttributeNames: { "#doc": "doc" }, ExpressionAttributeValues: { ":prev": { S: JSON.stringify(prev) } } }),
      }));
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  },
  async bump(key, max, expiresAt) {
    try {
      await dynamo.send(new UpdateItemCommand({
        TableName: TABLE, Key: { id: { S: key } },
        UpdateExpression: "ADD n :one SET #ttl = :ttl",
        ConditionExpression: "attribute_not_exists(n) OR n < :max",
        ExpressionAttributeNames: { "#ttl": "ttl" },
        ExpressionAttributeValues: { ":one": { N: "1" }, ":max": { N: String(max) }, ":ttl": { N: String(Math.floor(expiresAt.getTime() / 1000)) } },
      }));
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  },
};

/** A door's secrets (a WhatsApp number's business token), beside the tafs' keys. */
const doorSecrets: DoorSecrets = {
  async get(name) {
    try {
      return (await secrets.send(new GetSecretValueCommand({ SecretId: name }))).SecretString;
    } catch (err) {
      if (err instanceof ResourceNotFoundException) return undefined;
      throw err;
    }
  },
  put: (name, value) => putSecret(name, value, "A taf door's token"),
  async remove(name) {
    try {
      await secrets.send(new DeleteSecretCommand({ SecretId: name, ForceDeleteWithoutRecovery: true }));
    } catch (err) {
      if (!(err instanceof ResourceNotFoundException)) throw err;
    }
  },
};

/**
 * Doors' setup, read once per container: the deployment's URL and email
 * domain from the environment, and the providers' keys from tafs cloud's
 * secret (`ownKeys`, part `doors`, JSON). A provider whose keys aren't there isn't offered.
 */
let doorsConfig: Promise<DoorsConfig> | undefined;
function readDoorsConfig(): Promise<DoorsConfig> {
  doorsConfig ??= (async () => {
    const raw = ownKeys.configured("doors") ? (await ownKeys.text("doors")) ?? "{}" : "{}";
    const k = JSON.parse(raw) as Record<string, unknown>;
    const str = (name: string) => (typeof k[name] === "string" ? (k[name] as string) : "");
    const cfg: DoorsConfig = {
      publicURL: (process.env.DOORS_PUBLIC_URL ?? "").replace(/\/+$/, ""),
      secretsPrefix: process.env.DOORS_SECRETS_PREFIX ?? "tafs-doors/",
    };
    // The provider's API: Resend's unless the secret names another (email_api_base, https only). One it names that isn't
    // a usable https URL turns the email door off, never back to Resend with the other provider's key.
    const emailBase = emailAPIBase(k.email_api_base);
    // Whether the owner's own door message goes to their run at work (doors/steer.ts): off unless set, some accounts or all.
    cfg.ownerSteer = doorSteerFrom(process.env);
    if (process.env.DOORS_EMAIL_DOMAIN && str("email_api_key") && str("email_webhook_secret")) {
      if (emailBase === undefined) {
        console.error("doors: email_api_base isn't an https URL, so the email door is off");
      } else {
        cfg.emailDomain = process.env.DOORS_EMAIL_DOMAIN;
        cfg.ownMailDomains = (process.env.DOORS_OWN_MAIL_DOMAINS ?? "").split(/[;,]/).map((d) => d.trim()).filter(Boolean);
        cfg.email = emailProvider(str("email_api_key"), fetch, emailBase);
        cfg.emailWebhookSecret = str("email_webhook_secret");
      }
    }
    if (str("whatsapp_app_id") && str("whatsapp_app_secret") && str("whatsapp_config_id") && str("whatsapp_verify_token")) {
      cfg.whatsapp = {
        client: whatsappClient({ id: str("whatsapp_app_id"), secret: str("whatsapp_app_secret") }),
        appID: str("whatsapp_app_id"), appSecret: str("whatsapp_app_secret"), configID: str("whatsapp_config_id"),
        verifyToken: str("whatsapp_verify_token"), ...(process.env.DOORS_WHATSAPP_REGION ? { region: process.env.DOORS_WHATSAPP_REGION } : {}),
      };
    }
    // The Slack door: planque hands its Slack bot's messages over, signed with this (POST /v1/doors/planque).
    if (str("planque_handoff_secret")) cfg.planqueHandoffSecret = str("planque_handoff_secret");
    // The phone door's claim relay: only with the phone role, the desk's instance and the door's flow, each well-formed.
    const phone = connectLinesConfig(k);
    if (phone) cfg.phone = connectLines(phone);
    // Which doors the secret turned on, by name only, once a cold start: the settings read back without a call.
    console.log(JSON.stringify({ level: "INFO", event: "doors_config_loaded", doors: loadedDoors(cfg) }));
    return cfg;
  })().catch((err) => {
    doorsConfig = undefined;
    throw err;
  });
  return doorsConfig;
}

/** Halts, resumes and door events, in the same table as the doors (kiff/tafs#236). */
const events = eventLog(doorStore);

/** Reports of answers (reports.ts), in the same table, emailed from the doors' email domain when it's set up. */
const reports: ReportsDeps = {
  store: doorStore,
  email: async () => {
    const cfg = await readDoorsConfig();
    return { send: cfg.email ? (e) => cfg.email!.send(e) : undefined, domain: cfg.emailDomain };
  },
};

/** Doors run only where the deployment says where it is: its runs must be able to announce they ended. */
const doors: DoorsDeps | undefined = process.env.DOORS_PUBLIC_URL ? { store: doorStore, secrets: doorSecrets, config: readDoorsConfig } : undefined;

/** The relay's signing keys, read from its tenant's published set at most hourly. */
let relayKeys: { at: number; keys: JsonWebKey[] } | undefined;
async function readRelayKeys(url: string): Promise<JsonWebKey[]> {
  if (relayKeys && Date.now() - relayKeys.at < 3600_000) return relayKeys.keys;
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`relay keys: ${res.status}`);
  const keys = ((await res.json()) as { keys?: unknown }).keys;
  if (!Array.isArray(keys)) throw new Error("relay keys: no keys");
  relayKeys = { at: Date.now(), keys: keys as JsonWebKey[] };
  return relayKeys.keys;
}

/**
 * Voice calls (voice.ts), off unless TAFS_VOICE is "on", and then only for the accounts in TAFS_VOICE_TENANTS when it's
 * set (";" between them), and only for accounts of the kinds in TAFS_VOICE_KINDS ("personal", "company") when that's set,
 * never for the store review accounts in TAFS_VOICE_REVIEW, which Talk beyond a TAFS_VOICE_TENANTS list needs. The relay's address and its Entra identity (issuers, tafs cloud's audience, the managed identity's object id and
 * the tenant's keys) are settings, never secrets: a ticket is redeemed only by a token Entra signed for that identity.
 */
function readVoiceConfig(): VoiceConfig {
  const list = (v: string | undefined) => (v ?? "").split(";").map((x) => x.trim()).filter(Boolean);
  const relayURL = process.env.TAFS_VOICE_RELAY_URL ?? "";
  const issuers = list(process.env.TAFS_VOICE_RELAY_ISSUERS), audience = process.env.TAFS_VOICE_RELAY_AUDIENCE ?? "";
  const objectID = process.env.TAFS_VOICE_RELAY_OBJECT_ID ?? "", keysURL = process.env.TAFS_VOICE_RELAY_KEYS_URL ?? "";
  return {
    ...voiceAccess(process.env),
    ...(relayURL.startsWith("wss://") ? { relayURL } : {}),
    ...(issuers.length && audience && objectID && keysURL.startsWith("https://") ? { relay: { issuers, audience, objectID, keys: () => readRelayKeys(keysURL) } } : {}),
  };
}
const voice: VoiceDeps = { store: doorStore, config: async () => readVoiceConfig() };

/** tafs cloud's own address behind CloudFront (TAFS_PUBLIC_URL); unset, each request's host. */
const publicURL = (process.env.TAFS_PUBLIC_URL ?? "").replace(/\/+$/, "");

/**
 * Deletions driven by tafs cloud, kept in one item, `deletions`, by account, until each is finished:
 * outside every account's own items, so erasing the account keeps it. A finished one leaves only
 * that it was finished, and when, in the log.
 */
const deletions: Deletions = {
  async get(tenant) {
    return (await this.pending()).find((d) => d.tenant === tenant);
  },
  async put(d) {
    await dynamo.send(new UpdateItemCommand({
      TableName: TABLE, Key: { id: { S: "deletions" } },
      UpdateExpression: "SET #m = if_not_exists(#m, :empty)",
      ExpressionAttributeNames: { "#m": "pending" }, ExpressionAttributeValues: { ":empty": { M: {} } },
    }));
    await dynamo.send(new UpdateItemCommand({
      TableName: TABLE, Key: { id: { S: "deletions" } },
      UpdateExpression: "SET #m.#k = :v",
      ExpressionAttributeNames: { "#m": "pending", "#k": d.tenant }, ExpressionAttributeValues: { ":v": { S: JSON.stringify(d) } },
    }));
  },
  async pending() {
    const out = await dynamo.send(new GetItemCommand({ TableName: TABLE, Key: { id: { S: "deletions" } }, ConsistentRead: true }));
    return Object.values(out.Item?.pending?.M ?? {}).flatMap((v) => {
      try { return [JSON.parse(v.S ?? "") as Deletion]; } catch { return []; }
    });
  },
  async finished(tenant, at, outcome) {
    await dynamo.send(new UpdateItemCommand({
      TableName: TABLE, Key: { id: { S: "deletions" } },
      UpdateExpression: "REMOVE #m.#k", ExpressionAttributeNames: { "#m": "pending", "#k": tenant },
    }));
    // A dropped deletion deleted nothing: the log never says otherwise.
    console.log(outcome === "deleted" ? `account deleted: ${tenant} at ${at}` : `account deletion dropped, nothing deleted: ${tenant} at ${at}`);
  },
};

/**
 * Accounts halted because they were deleted from KIFF's dashboard (kiffdeletion.ts): one item per account, outside the
 * account's own items, so erasing the account doesn't drop it before the erase is done, and no shared item grows with
 * the number of accounts in their window. The first halt's record is never overwritten by a repeated one.
 */
const deletionHaltKey = (tenant: string) => ({ id: { S: `kiff-deletion-halt#${tenant}` } });
const deletionHalts: DeletionHalts = {
  async get(tenant) {
    const out = await dynamo.send(new GetItemCommand({ TableName: TABLE, Key: deletionHaltKey(tenant), ConsistentRead: true }));
    const v = out.Item?.halt?.S;
    if (!v) return undefined;
    try { return JSON.parse(v) as DeletionHalt; } catch { return undefined; }
  },
  async put(h) {
    try {
      await dynamo.send(new PutItemCommand({
        TableName: TABLE, Item: { ...deletionHaltKey(h.tenant), halt: { S: JSON.stringify(h) } }, ConditionExpression: "attribute_not_exists(id)",
      }));
    } catch (err) {
      if (!(err instanceof ConditionalCheckFailedException)) throw err;
    }
  },
  async resumed(tenant) {
    const h = await deletionHalts.get(tenant);
    if (!h?.was_halted) return;
    try {
      // Only over the record as read: one that a restore took away, or a later deletion's, stays as it is.
      await dynamo.send(new PutItemCommand({
        TableName: TABLE, Item: { ...deletionHaltKey(tenant), halt: { S: JSON.stringify({ ...h, was_halted: false }) } },
        ConditionExpression: "halt = :was", ExpressionAttributeValues: { ":was": { S: JSON.stringify(h) } },
      }));
    } catch (err) {
      if (!(err instanceof ConditionalCheckFailedException)) throw err;
    }
  },
  async remove(tenant) {
    await dynamo.send(new DeleteItemCommand({ TableName: TABLE, Key: deletionHaltKey(tenant) }));
  },
};

/** planque and KIFF, for a deletion: each checks the phone's signed intent itself. */
const deletionPeers = {
  planque: httpPeer(planqueURL(), "/v1/account-deletions"),
  kiff: httpPeer(process.env.KIFF_API_URL ?? KIFF_API, "/v1/account-deletions"),
};

function deps(): Deps {
  // aiConsent: always on here; nothing a person writes reaches the model before they allow it (consent.ts).
  // Requests from the watch stay off until kiff/agents holds a session to its `only` (docs/watch-ask.md).
  // offerUnused: on, now that the "used" rule counts a re-point's waiting Card (Deps.offerUnused).
  // The control transport KIFF's gateway sends (ownKeys part `control_transport`): required on POST /v1/mcp and
  // /v1/doors/mcp once the part holds one; read once, again after a failed read.
  const controlTransport = ownKeys.configured("control_transport") ? async () => (await ownKeys.text("control_transport"))?.trim() || undefined : undefined;
  return { ...(controlTransport ? { controlTransport } : {}), ...(frontDoor ? { frontDoor } : {}), ...(access ? { access } : {}), agents: agents(), fetch: planqueBound(planqueURL()), aiConsent: true, offerUnused: true, haltAccounts: haltAccountsFrom(process.env), keys, accounts, tafs, forward, ...(forwardHandTo ? { forwardHand: forwardHandTo } : {}), names, slots, claims, push, apns, androidPush: Boolean(fcm), removals, archived, accountData, deletions, deletionPeers, deletionHalts, coach, ...(sealedClaimSecret ? { sealedClaim: { key: sealedClaimSecret, open: hpkeOpen } } : {}), events, reports, planqueBase: planqueURL(), planquePicturesKeys, planqueProductsKey, ...(doors ? { doors } : {}), voice, chatLines: chatLinesAccess(process.env), dataExport: { invoke: invokeDataExport }, ...(publicURL ? { publicURL } : {}) };
}

/** The deletion sweep, invoked by its schedule: every deletion not finished, and every hand-over a server error left undone, tried again. */
interface SweepEvent {
  /**
   * "tick-1" … "tick-5": one group of the 5-minute sweep (tick.ts GROUPS), each its own target of the rule. "deletions":
   * every sweep in one invocation, as before the groups. "consent": the consent sweep alone, which a deploy runs once
   * (infra/aws.sh).
   */
  sweep: string;
}


function isSweep(event: unknown): event is SweepEvent {
  return typeof event === "object" && event !== null && !("requestContext" in event) && ["deletions", "consent", ...Object.keys(GROUPS)].includes((event as { sweep?: unknown }).sweep as string);
}

/**
 * "Download my data"'s job starting: this same function, once more, by Lambda's own invoke (infra/aws.sh lets its role
 * invoke itself and nothing else).
 */
const invokeDataExport = (payload: DataExportPayload) => invokeSelf({
  fn: need("AWS_LAMBDA_FUNCTION_NAME"), region: process.env.AWS_REGION ?? AGENTS_REGION, credentials: envCredentials,
}, payload);

export async function handler(event: HTTPEvent | SweepEvent | DataExportPayload, context: { getRemainingTimeInMillis(): number }): Promise<{ done: true } | { refused: string } | { failed: string } | HTTPResult | UpgradePass | { swept: unknown[]; handovers?: unknown[]; replies?: unknown[]; deliveries?: unknown[]; failing?: unknown[]; health?: unknown[]; held?: unknown[]; late?: unknown[]; your_steps?: unknown[]; consent?: unknown[]; stale_coach?: unknown[]; mission_log?: number; briefs?: unknown[] }> {
  // Checked first, and only ever from Lambda's own invoke: an event from the function URL has requestContext and is refused.
  if (isDataExportJob(event)) {
    const job = dataExportDeps(deps());
    if (!job) return { refused: "off" };
    return runDataExport(event, job);
  }
  // Once at deploy, before any schedule fires: every taf whose runs have no consent is paused at once (consent.ts).
  if (isSweep(event) && event.sweep === "consent") return { swept: [], consent: await sweepConsent(deps()) };
  if (isSweep(event)) {
    // The same schedule retries Coach's hand-overs a server error left undone, and door replies a provider didn't take,
    // and says once a taf whose scheduled runs keep failing to start.
    const { deletions, ...rest } = await tick(deps(), sweepsFor(event.sweep, SWEEPS));
    return { swept: (deletions ?? []) as unknown[], ...rest };
  }
  // An upgrade (kiff/tafs#69) or its way back, invoked directly by the upgrade workflow's role, and never through the
  // function's URL: a URL request arrives with requestContext, so it can't take either shape.
  const upgrade = upgradeAskedBy(event);
  if (upgrade) return runUpgrade(upgrade.asked, deps, skillStores, () => context.getRemainingTimeInMillis(), upgrade.back);
  return withCommit(await handle(event, deps()));
}


/**
 * The runtime's streaming API (Node.js Lambda response streaming), on the
 * function's global: only inside Lambda, and only for a function URL in
 * RESPONSE_STREAM mode.
 */
interface ResponseStream {
  write(chunk: string): boolean;
  end(): void;
}
declare const awslambda: {
  streamifyResponse(h: (event: HTTPEvent, stream: ResponseStream) => Promise<void>): unknown;
  HttpResponseStream: { from(stream: ResponseStream, meta: { statusCode: number; headers: Record<string, string> }): ResponseStream };
};

async function streamed(event: HTTPEvent, out: ResponseStream): Promise<void> {
  const r = withCommit(await handleStream(event, deps()));
  const body = awslambda.HttpResponseStream.from(out, { statusCode: r.statusCode, headers: r.headers });
  try {
    for await (const chunk of r.body) body.write(chunk);
  } finally {
    body.end();
  }
}

/**
 * tafs-cloud-stream's handler (kiff/tafs#60): the same code as `handler`,
 * deployed to a second function whose URL streams. It serves two routes,
 * POST /v1/tafs/{id}/messages/stream and GET /v1/tafs/{id}/runs/{run}/stream
 * (kiff/tafs#285).
 */
export const stream = typeof awslambda === "undefined" ? streamed : awslambda.streamifyResponse(streamed);

