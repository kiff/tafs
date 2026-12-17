import { AssociatePhoneNumberContactFlowCommand, ClaimPhoneNumberCommand, ConnectClient, ReleasePhoneNumberCommand, SearchAvailablePhoneNumbersCommand, type PhoneNumberCountryCode, type PhoneNumberType } from "@aws-sdk/client-connect";
import { AssumeRoleCommand, STSClient } from "@aws-sdk/client-sts";
import { PhoneLineError, type PhoneLines, type PhoneType } from "./phone.js";

/**
 * The phone door's lines on Amazon Connect (doors/phone.ts), as tafs cloud reaches them: through one role made for it
 * alone (the doors secret's `phone_role_arn`), which trusts tafs cloud's own role and nothing else, with four actions on
 * the support desk's instance only (claim, associate, search; release is denied until it's scoped by tag). tafs cloud
 * assumes it for each call, so its own role carries none of Connect. The instance and the door's flow come from the
 * same secret, never from a call or a word.
 */
export interface ConnectLinesConfig {
  roleArn: string;
  /** The Connect instance's ARN, in region. */
  instanceArn: string;
  /** The door's flow, which a claimed number is attached to. */
  flowID: string;
  region: string;
}

/** A Connect ARN, an IAM role's ARN, a flow's id: their shapes, so a secret that names something else turns the door off. */
const ROLE = /^arn:aws:iam::[0-9]{12}:role\/[A-Za-z0-9+=,.@_-]{1,64}$/;
const INSTANCE = /^arn:aws:connect:([a-z0-9-]+):[0-9]{12}:instance\/[0-9a-f-]{36}$/;
const FLOW = /^[0-9a-f-]{36}$/;

/** The secret's phone settings, checked: undefined (the phone door's claim is off) unless every one is there and well-formed. */
export function connectLinesConfig(k: Record<string, unknown>): ConnectLinesConfig | undefined {
  const s = (n: string) => (typeof k[n] === "string" ? (k[n] as string) : "");
  const roleArn = s("phone_role_arn"), instanceArn = s("phone_instance_arn"), flowID = s("phone_flow_id");
  const m = INSTANCE.exec(instanceArn);
  if (!ROLE.test(roleArn) || !m || !FLOW.test(flowID)) return undefined;
  return { roleArn, instanceArn, flowID, region: m[1]! };
}

/**
 * Connect's or STS's answer as one of the three kinds the relay tells apart; never its message, which can name the
 * number. The answer stays as the cause, so errorKind logs its name and HTTP status beside the kind.
 */
function kindOf(err: unknown): PhoneLineError {
  const name = (err as { name?: unknown })?.name;
  if (name === "AccessDeniedException") return new PhoneLineError("denied", "Connect denied tafs cloud's role", err);
  if (name === "InvalidParameterException" || name === "ResourceNotFoundException" || name === "ResourceConflictException"
    || name === "IdempotencyException" || name === "ResourceInUseException") return new PhoneLineError("refused", `Connect refused it (${name})`, err);
  return new PhoneLineError("failed", `Connect failed (${typeof name === "string" ? name : "unknown"})`, err);
}

export function connectLines(cfg: ConnectLinesConfig, sts = new STSClient({ region: cfg.region })): PhoneLines {
  const client = async () => {
    const r = await sts.send(new AssumeRoleCommand({ RoleArn: cfg.roleArn, RoleSessionName: "tafs-phone-door", DurationSeconds: 900 }));
    const c = r.Credentials;
    if (!c?.AccessKeyId || !c.SecretAccessKey || !c.SessionToken) throw new PhoneLineError("denied", "tafs cloud couldn't take the phone role");
    return new ConnectClient({ region: cfg.region, credentials: { accessKeyId: c.AccessKeyId, secretAccessKey: c.SecretAccessKey, sessionToken: c.SessionToken } });
  };
  const run = async <T>(f: (c: ConnectClient) => Promise<T>): Promise<T> => {
    try {
      return await f(await client());
    } catch (err) {
      throw err instanceof PhoneLineError ? err : kindOf(err);
    }
  };
  return {
    search: (country: string, type: PhoneType) => run(async (c) => {
      const r = await c.send(new SearchAvailablePhoneNumbersCommand({ TargetArn: cfg.instanceArn, PhoneNumberCountryCode: country as PhoneNumberCountryCode,
        PhoneNumberType: (type === "toll_free" ? "TOLL_FREE" : "DID") as PhoneNumberType, MaxResults: 10 }));
      return (r.AvailableNumbersList ?? []).map((n) => n.PhoneNumber ?? "").filter(Boolean);
    }),
    claim: (number: string, clientToken: string) => run(async (c) => {
      const r = await c.send(new ClaimPhoneNumberCommand({ TargetArn: cfg.instanceArn, PhoneNumber: number, ClientToken: clientToken.slice(0, 500) }));
      if (!r.PhoneNumberId) throw new PhoneLineError("failed", "Connect answered no number id");
      return r.PhoneNumberId;
    }),
    attach: (lineID: string) => run(async (c) => {
      await c.send(new AssociatePhoneNumberContactFlowCommand({ PhoneNumberId: lineID, InstanceId: cfg.instanceArn.split("/").pop()!, ContactFlowId: cfg.flowID }));
    }),
    release: (lineID: string, clientToken: string) => run(async (c) => {
      await c.send(new ReleasePhoneNumberCommand({ PhoneNumberId: lineID, ClientToken: clientToken.slice(0, 500) }));
    }),
  };
}
