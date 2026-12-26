import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { billingMode } from "./members";
export function vaultReady() {
  return (
    Buffer.from(process.env.BILLING_VAULT_KEY || "", "base64").length === 32
  );
}
export function protect(token: string, uid: string) {
  if (billingMode() === "mock") return token;
  const iv = randomBytes(12);
  const cipher = createCipheriv(
    "aes-256-gcm",
    Buffer.from(process.env.BILLING_VAULT_KEY!, "base64"),
    iv,
  );
  cipher.setAAD(Buffer.from(uid));
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}
export function reveal(value: string, uid: string) {
  if (billingMode() === "mock") return value;
  const data = Buffer.from(value, "base64");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(process.env.BILLING_VAULT_KEY!, "base64"),
    data.subarray(0, 12),
  );
  decipher.setAAD(Buffer.from(uid));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([
    decipher.update(data.subarray(28)),
    decipher.final(),
  ]).toString("utf8");
}
