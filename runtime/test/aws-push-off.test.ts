import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// infra/aws.sh's TAFS_PUSH=off, for the test stack (kiff-test): no phone pushes. Unset is production's behaviour, and off
// is refused wherever it could take push from production.
const script = readFileSync(new URL("../../infra/aws.sh", import.meta.url), "utf8");

describe("infra/aws.sh TAFS_PUSH", () => {
  it("is on unless set, and only on or off", () => {
    expect(script).toContain('PUSH=${TAFS_PUSH:-on}');
    expect(script).toMatch(/case "\$PUSH" in on\|off\) ;; \*\) echo "TAFS_PUSH is on or off/);
  });

  it("keeps production's APNs requirement with push on", () => {
    expect(script).toMatch(/if \[ "\$PUSH" = on \]; then\n  APNS_KEY_ID=\$\{APNS_KEY_ID:\?set APNS_KEY_ID/);
    expect(script).toContain('[ "$PUSH" = on ] && PUSH_ENV=",APNS_KEY_ID=$APNS_KEY_ID,APNS_TEAM_ID=$APNS_TEAM_ID,APNS_TOPIC=$APNS_TOPIC"');
    expect(script).toContain("NAMES_TABLE=$TABLE$APNS_ENV$PUSH_ENV$STACK_ENV,");
  });

  it("refuses off unless TAFS_EXPECT_ACCOUNT is the account it runs in, and where tafs cloud already pushes", () => {
    const at = script.indexOf("ACCOUNT=$(aws sts get-caller-identity");
    const guard = script.slice(at, at + 1400);
    expect(guard).toContain('[ "$TAFS_EXPECT_ACCOUNT" = "$ACCOUNT" ]');
    expect(guard).toContain("Environment.Variables.APNS_KEY_ID");
    expect(guard).toMatch(/already pushes .*exit 1/);
    // The guard runs before anything is created: no create- call comes before it.
    expect(script.slice(0, at)).not.toMatch(/\baws [a-z0-9-]+ create-/);
  });

  it("names no APNs secret and no Firebase with push off", () => {
    expect(script).toContain('if [ -z "$TAFS_SECRET_ID" ] && [ "$PUSH" = on ]; then');
    expect(script).toMatch(/for v in FCM_PROJECT_ID FCM_SECRET_ID; do\n  # No Firebase at all with push off[^\n]*\n  \[ "\$PUSH" = off \] && \{ printf -v "\$v" '%s' ""; continue; \}/);
  });
});
