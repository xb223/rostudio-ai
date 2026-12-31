/**
 * RoStudio-AI API key storage.
 *
 * Keys are never written in plaintext, never logged, and never sent anywhere
 * except the chosen provider. Two backends:
 *   1. OS keychain via keytar (preferred) - service "rostudio-ai",
 *      account "${providerId}:${label}".
 *   2. AES-256-GCM encrypted JSON file (~/.rostudio-ai/keys.enc) with a
 *      randomly generated master key (~/.rostudio-ai/master.key, mode 0600).
 *
 * Multiple labeled keys per provider are supported; one can be marked default.
 */

import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

let keytar: any = null;
try {
  keytar = require("keytar");
} catch {
  keytar = null;
}

const SERVICE = "rostudio-ai";
const DIR = path.join(os.homedir(), ".rostudio-ai");
const KEYS_FILE = path.join(DIR, "keys.enc");
const MASTER_FILE = path.join(DIR, "master.key");

export interface SavedKey {
  providerId: string;
  label: string;
  /** Last time the key was tested successfully. */
  testedAt?: string;
  testOk?: boolean;
  /** Whether this is the default key for the provider. */
  isDefault?: boolean;
}

interface EncryptedFile {
  iv: string;
  authTag: string;
  ciphertext: string;
}

/** Ensure the config directory exists with restricted permissions. */
function ensureDir(): void {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
}

/** Load or generate the master key for the encrypted-file backend. */
function loadMasterKey(): Buffer {
  ensureDir();
  if (fs.existsSync(MASTER_FILE)) {
    return Buffer.from(fs.readFileSync(MASTER_FILE, "utf-8"), "base64");
  }
  const mk = crypto.randomBytes(32);
  fs.writeFileSync(MASTER_FILE, mk.toString("base64"), { mode: 0o600 });
  return mk;
}

function encryptPlaintext(plaintext: string): EncryptedFile {
  const masterKey = loadMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", masterKey, iv);
  cipher.setAAD(Buffer.from("rostudio-ai-keys-v1"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

function decryptEncryptedFile(enc: EncryptedFile): string {
  const masterKey = loadMasterKey();
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    masterKey,
    Buffer.from(enc.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(enc.authTag, "base64"));
  decipher.setAAD(Buffer.from("rostudio-ai-keys-v1"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(enc.ciphertext, "base64")),
    decipher.final(),
  ]);
  return plaintext.toString("utf8");
}

function readKeysFile(): SavedKey[] {
  try {
    if (!fs.existsSync(KEYS_FILE)) return [];
    const raw = fs.readFileSync(KEYS_FILE, "utf-8");
    const enc: EncryptedFile = JSON.parse(raw);
    const plaintext = decryptEncryptedFile(enc);
    return JSON.parse(plaintext) as SavedKey[];
  } catch {
    return [];
  }
}

function writeKeysFile(keys: SavedKey[]): void {
  ensureDir();
  const enc = encryptPlaintext(JSON.stringify(keys, null, 2));
  fs.writeFileSync(KEYS_FILE, JSON.stringify(enc, null, 2), { mode: 0o600 });
}

/** Keychain account name for a provider+label. */
function accountFor(providerId: string, label: string): string {
  return `${providerId}:${label}`;
}

/** All accounts matching a provider, via keychain. */
async function keychainListProviderKeys(providerId: string): Promise<string[]> {
  if (!keytar) return [];
  try {
    const found = await keytar.findCredentials(SERVICE);
    return found
      .filter((a: { account: string }) => a.account.startsWith(`${providerId}:`))
      .map((a: { account: string }) => a.account.slice(providerId.length + 1));
  } catch {
    return [];
  }
}

export class KeyStorage {
  private useKeytar: boolean;

  constructor() {
    this.useKeytar = !!keytar;
  }

  async set(providerId: string, label: string, apiKey: string): Promise<void> {
    if (this.useKeytar) {
      await keytar.setPassword(SERVICE, accountFor(providerId, label), apiKey);
      // Sync a lightweight metadata record (labels/default) into the encrypted file.
      await this.mergeMetadata(providerId, label, { isDefault: false });
    } else {
      const keys = readKeysFile();
      const idx = keys.findIndex(
        (k) => k.providerId === providerId && k.label === label,
      );
      if (idx >= 0) keys[idx] = { ...keys[idx], providerId, label };
      else keys.push({ providerId, label });
      writeKeysFile(keys);
      // Store the actual key in the encrypted file too (file backend).
      await this.setFileKey(providerId, label, apiKey);
    }
  }

  async get(providerId: string, label: string): Promise<string | null> {
    if (this.useKeytar) {
      try {
        return (await keytar.getPassword(SERVICE, accountFor(providerId, label))) ?? null;
      } catch {
        return null;
      }
    }
    return this.getFileKey(providerId, label);
  }

  async list(providerId: string): Promise<SavedKey[]> {
    if (this.useKeytar) {
      const labels = await keychainListProviderKeys(providerId);
      const meta = await this.readMetadata();
      return labels.map((label) => ({
        providerId,
        label,
        ...meta[`${providerId}:${label}`],
      }));
    }
    return readKeysFile().filter((k) => k.providerId === providerId);
  }

  async remove(providerId: string, label: string): Promise<void> {
    if (this.useKeytar) {
      try {
        await keytar.deletePassword(SERVICE, accountFor(providerId, label));
      } catch {}
      await this.mergeMetadata(providerId, label, { __remove: true });
    } else {
      const keys = readKeysFile().filter(
        (k) => !(k.providerId === providerId && k.label === label),
      );
      writeKeysFile(keys);
      await this.removeFileKey(providerId, label);
    }
  }

  async getDefault(providerId: string): Promise<string | null> {
    const keys = await this.list(providerId);
    const def = keys.find((k) => k.isDefault);
    if (def) return this.get(providerId, def.label);
    if (keys.length > 0) return this.get(providerId, keys[0].label);
    return null;
  }

  async setDefault(providerId: string, label: string): Promise<void> {
    const keys = await this.list(providerId);
    for (const k of keys) {
      k.isDefault = k.label === label;
    }
    if (this.useKeytar) {
      for (const k of keys) {
        await this.mergeMetadata(providerId, k.label, { isDefault: k.isDefault });
      }
    } else {
      writeKeysFile(keys);
    }
  }

  /** Test a key against the provider (implemented by caller passing a tester). */
  async testKey(
    providerId: string,
    label: string,
    tester: (apiKey: string) => Promise<{ ok: boolean; modelCount?: number; error?: string }>,
  ): Promise<{ ok: boolean; modelCount?: number; error?: string; label: string }> {
    const apiKey = await this.get(providerId, label);
    if (!apiKey) {
      return { ok: false, error: "Key not found", label };
    }
    const result = await tester(apiKey);
    const keys = await this.list(providerId);
    for (const k of keys) {
      if (k.label === label) {
        k.testedAt = new Date().toISOString();
        k.testOk = result.ok;
      }
    }
    if (this.useKeytar) {
      for (const k of keys) {
        await this.mergeMetadata(providerId, k.label, {
          testedAt: k.testedAt,
          testOk: k.testOk,
        });
      }
    } else {
      writeKeysFile(keys);
    }
    return { ...result, label };
  }

  // ---------------- encrypted-file backend helpers ----------------

  private async setFileKey(providerId: string, label: string, apiKey: string): Promise<void> {
    const keys = readKeysFile();
    const idx = keys.findIndex((k) => k.providerId === providerId && k.label === label);
    const entry = { providerId, label, _key: apiKey } as SavedKey;
    if (idx >= 0) keys[idx] = entry; else keys.push(entry);
    writeKeysFile(keys);
  }

  private async getFileKey(providerId: string, label: string): Promise<string | null> {
    const keys = readKeysFile();
    const entry = keys.find((k) => k.providerId === providerId && k.label === label);
    const key = (entry as any)?._key;
    return typeof key === "string" ? key : null;
  }

  private async removeFileKey(providerId: string, label: string): Promise<void> {
    const keys = readKeysFile().filter(
      (k) => !(k.providerId === providerId && k.label === label),
    );
    writeKeysFile(keys);
  }

  private async readMetadata(): Promise<Record<string, Partial<SavedKey>>> {
    try {
      const raw = fs.readFileSync(path.join(DIR, "metadata.json"), "utf-8");
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }

  private async mergeMetadata(
    providerId: string,
    label: string,
    patch: Partial<SavedKey> & { __remove?: boolean },
  ): Promise<void> {
    ensureDir();
    const metaPath = path.join(DIR, "metadata.json");
    let meta: Record<string, Partial<SavedKey>> = {};
    try {
      meta = JSON.parse(fs.readFileSync(metaPath, "utf-8"));
    } catch {}
    const acct = `${providerId}:${label}`;
    if (patch.__remove) {
      delete meta[acct];
    } else {
      meta[acct] = { ...(meta[acct] ?? {}), ...patch };
    }
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), { mode: 0o600 });
  }
}

export const keyStorage = new KeyStorage();
