/**
 * tafs cloud starting itself once more, after a request has answered: one signed call to Lambda's Invoke API with
 * `X-Amz-Invocation-Type: Event`, so the work runs on its own (a person's data download, data-export.ts). Its role may
 * invoke exactly this function and nothing else (infra/aws.sh, `lambda:InvokeFunction` on its own ARN).
 */
import { SignatureV4 } from "@smithy/signature-v4";
import { createHash, createHmac, type Hash, type Hmac } from "node:crypto";
import type { Credentials } from "./agents.js";

type Data = string | ArrayBuffer | ArrayBufferView;
const bytes = (d: Data): string | Uint8Array =>
  typeof d === "string" ? d : d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);

class Sha256 {
  private h: Hash | Hmac;
  constructor(private readonly secret?: Data) {
    this.h = secret === undefined ? createHash("sha256") : createHmac("sha256", bytes(secret));
  }
  update(data: Data): void { this.h.update(bytes(data)); }
  async digest(): Promise<Uint8Array> { return new Uint8Array(this.h.digest()); }
  reset(): void { this.h = this.secret === undefined ? createHash("sha256") : createHmac("sha256", bytes(this.secret)); }
}

export interface SelfInvokeConfig {
  /** This function's name (AWS_LAMBDA_FUNCTION_NAME). */
  fn: string;
  region: string;
  credentials: () => Promise<Credentials>;
  fetch?: typeof fetch;
  now?: () => Date;
}

/** Starts this function once more with `payload`, not waiting for it: Lambda answers 202 when it's queued. */
export async function invokeSelf(cfg: SelfInvokeConfig, payload: unknown): Promise<void> {
  const host = `lambda.${cfg.region}.amazonaws.com`;
  const path = `/2015-03-31/functions/${encodeURIComponent(cfg.fn)}/invocations`;
  const body = JSON.stringify(payload);
  const signer = new SignatureV4({ service: "lambda", region: cfg.region, credentials: cfg.credentials, sha256: Sha256 });
  const signed = await signer.sign(
    { method: "POST", protocol: "https:", hostname: host, path, headers: { host, "content-type": "application/json", "x-amz-invocation-type": "Event" }, body },
    { signingDate: cfg.now?.() ?? new Date() },
  );
  const { host: _host, ...headers } = signed.headers;
  const res = await (cfg.fetch ?? fetch)(`https://${host}${path}`, { method: "POST", headers, body });
  if (res.status !== 202) throw new Error(`self invoke: Lambda answered ${res.status}`);
}
