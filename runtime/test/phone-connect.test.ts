import { describe, expect, it } from "vitest";
import { connectLines, connectLinesConfig } from "../src/cloud/doors/connect.js";
import { PhoneLineError } from "../src/cloud/doors/phone.js";
import { errorKind } from "../src/cloud/logsafe.js";

// The phone door's Connect settings come from the doors secret alone, each in its own shape: anything else turns the
// claim off. Connect's own refusals reach the relay as three kinds, never with Connect's words, which can name a number.

const ROLE = "arn:aws:iam::123456789012:role/tafs-phone-door";
const INSTANCE = "arn:aws:connect:us-east-1:123456789012:instance/11111111-2222-3333-4444-555555555555";
const FLOW = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

describe("the phone door's Connect settings", () => {
  it("are on only with the phone role, the desk's instance and the door's flow, each well-formed, and take the instance's region", () => {
    expect(connectLinesConfig({ phone_role_arn: ROLE, phone_instance_arn: INSTANCE, phone_flow_id: FLOW })).toEqual({ roleArn: ROLE, instanceArn: INSTANCE, flowID: FLOW, region: "us-east-1" });
    expect(connectLinesConfig({})).toBeUndefined();
    expect(connectLinesConfig({ phone_role_arn: ROLE, phone_instance_arn: INSTANCE })).toBeUndefined();
    expect(connectLinesConfig({ phone_role_arn: "arn:aws:iam::123456789012:role/*", phone_instance_arn: INSTANCE, phone_flow_id: FLOW })).toBeUndefined();
    expect(connectLinesConfig({ phone_role_arn: ROLE, phone_instance_arn: "arn:aws:connect:us-east-1:123456789012:instance/*", phone_flow_id: FLOW })).toBeUndefined();
    expect(connectLinesConfig({ phone_role_arn: ROLE, phone_instance_arn: INSTANCE, phone_flow_id: "the flow" })).toBeUndefined();
  });
});

describe("the phone door's Connect calls", () => {
  const cfg = connectLinesConfig({ phone_role_arn: ROLE, phone_instance_arn: INSTANCE, phone_flow_id: FLOW })!;
  const sts = (answer: () => unknown) => ({ send: async () => answer() }) as never;

  it("make no Connect call when the phone role can't be taken, and say it was denied", async () => {
    const lines = connectLines(cfg, sts(() => ({ Credentials: undefined })));
    await expect(lines.claim("+5716011234", "op_1")).rejects.toMatchObject({ kind: "denied" });
  });

  it("tell a denial apart from a failure, without Connect's words", async () => {
    const denied = connectLines(cfg, sts(() => { throw Object.assign(new Error("User: arn:... is not authorized for +5716011234"), { name: "AccessDeniedException" }); }));
    const err = await denied.release("line_1", "op_2").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PhoneLineError);
    expect(err).toMatchObject({ kind: "denied" });
    expect((err as Error).message).not.toContain("+5716011234");
    const failed = connectLines(cfg, sts(() => { throw Object.assign(new Error("socket hang up"), { name: "TimeoutError" }); }));
    await expect(failed.search("CO", "local")).rejects.toMatchObject({ kind: "failed" });
  });

  it("log as their kind with the answer's name and status under it, never its words", async () => {
    // The desk claim: "phone line proposal: PhoneLineError" said neither the kind nor whether STS or Connect answered.
    const sts403 = connectLines(cfg, sts(() => { throw Object.assign(new Error("User: arn:... is not authorized for +5716011234"), { name: "AccessDenied", $metadata: { httpStatusCode: 403 } }); }));
    const kind = errorKind(await sts403.search("CO", "local").catch((e: unknown) => e));
    expect(kind).toBe("PhoneLineError code=failed AccessDenied http=403");
    const denied = connectLines(cfg, sts(() => { throw Object.assign(new Error("not authorized for +5716011234"), { name: "AccessDeniedException" }); }));
    expect(errorKind(await denied.search("CO", "local").catch((e: unknown) => e))).toBe("PhoneLineError code=denied AccessDeniedException");
    expect(errorKind(await connectLines(cfg, sts(() => ({ Credentials: undefined }))).search("CO", "local").catch((e: unknown) => e))).toBe("PhoneLineError code=denied");
  });
});
