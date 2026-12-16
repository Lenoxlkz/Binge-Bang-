#!/usr/bin/env node
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync, chmodSync } from "node:fs";
import { dirname, resolve } from "node:path";

const VAULT_DIR = resolve(process.cwd(), ".vault");
const KEY_FILE = resolve(VAULT_DIR, "vault.key");
const ENC_FILE = resolve(VAULT_DIR, "BingeBang_af3de61c.md.enc");
const DEFAULT_SOURCE = resolve(process.cwd(), "public/assets/aistudio/BingeBang_af3de61c.md");

function ensureKey() {
  mkdirSync(VAULT_DIR, { recursive: true });
  if (existsSync(KEY_FILE)) {
    return Buffer.from(readFileSync(KEY_FILE, "utf8").trim(), "hex");
  }
  const key = randomBytes(32);
  writeFileSync(KEY_FILE, key.toString("hex") + "\n", { mode: 0o600 });
  try {
    chmodSync(KEY_FILE, 0o600);
  } catch {}
  return key;
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function encryptFile(srcPath, removeSource = false) {
  if (!existsSync(srcPath)) {
    console.error("Source file not found:", srcPath);
    process.exit(1);
  }
  const key = ensureKey();
  const plaintext = readFileSync(srcPath);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  const payload = {
    v: 1,
    alg: "aes-256-gcm",
    sha256: sha256(plaintext),
    bytes: plaintext.length,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    data: ciphertext.toString("base64"),
  };
  writeFileSync(ENC_FILE, JSON.stringify(payload, null, 2) + "\n", { mode: 0o600 });

  // Verify lossless decryption immediately
  const verified = decryptBuffer();
  if (sha256(verified) !== payload.sha256) {
    console.error("Verification failed after encryption!");
    process.exit(1);
  }
  if (removeSource) {
    unlinkSync(srcPath);
  }
  console.log(`Encrypted & verified (${payload.bytes} bytes, sha256=${payload.sha256.slice(0, 12)}...)`);
}

function decryptBuffer() {
  if (!existsSync(ENC_FILE) || !existsSync(KEY_FILE)) {
    console.error("Vault files missing.");
    process.exit(1);
  }
  const key = Buffer.from(readFileSync(KEY_FILE, "utf8").trim(), "hex");
  const payload = JSON.parse(readFileSync(ENC_FILE, "utf8"));
  const iv = Buffer.from(payload.iv, "base64");
  const tag = Buffer.from(payload.tag, "base64");
  const data = Buffer.from(payload.data, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

const cmd = process.argv[2] || "status";
if (cmd === "encrypt") {
  const remove = process.argv.includes("--remove-source");
  encryptFile(DEFAULT_SOURCE, remove);
} else if (cmd === "decrypt") {
  const out = process.argv[3] ? resolve(process.cwd(), process.argv[3]) : DEFAULT_SOURCE;
  mkdirSync(dirname(out), { recursive: true });
  const buf = decryptBuffer();
  writeFileSync(out, buf);
  console.log(`Decrypted ${buf.length} bytes to ${out}`);
} else {
  console.log("Vault encrypted file exists:", existsSync(ENC_FILE));
  console.log("Exposed public file exists:", existsSync(DEFAULT_SOURCE));
}
