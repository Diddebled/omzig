import { execFileSync } from "node:child_process";
import { X509Certificate, createPrivateKey } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join, resolve } from "node:path";

// No npm dependencies: Node and the OpenSSL executable are required.
const dir = resolve(import.meta.dirname, "../certs/local");
const ca = join(dir, "root-ca.crt");
const caKey = join(dir, "root-ca.key");
const cert = join(dir, "server.pem");
const key = join(dir, "server-key.pem");
const ips = [...new Set(["127.0.0.1", "::1", ...Object.values(networkInterfaces()).flatMap((entries) =>
  (entries ?? []).filter((entry) => entry.family === "IPv4" && !entry.internal).map((entry) => entry.address))])];
const run = (...args) => execFileSync("openssl", args, { stdio: ["ignore", "ignore", "pipe"] });
const readCert = (path) => new X509Certificate(readFileSync(path));
const remaining = (x) => Date.parse(x.validTo) - Date.now();
const day = 86_400_000;

function matchesKey(x, path) {
  return x.checkPrivateKey(createPrivateKey(readFileSync(path)));
}

function setup() {
  run("version");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const stage = mkdtempSync(join(dir, ".new-"));
  try {
    const tmp = (name) => join(stage, name);
    if (existsSync(ca) !== existsSync(caKey)) throw new Error("Incomplete local CA. Restore its missing file from backup; do not silently replace a trusted CA.");
    if (!existsSync(ca)) {
      run("req", "-x509", "-newkey", "rsa:3072", "-nodes", "-sha256", "-days", "3650",
        "-subj", "/CN=Omzig Local Development CA", "-addext", "basicConstraints=critical,CA:TRUE,pathlen:0",
        "-addext", "keyUsage=critical,keyCertSign,cRLSign", "-keyout", tmp("ca.key"), "-out", tmp("ca.crt"));
      chmodSync(tmp("ca.key"), 0o600);
      renameSync(tmp("ca.key"), caKey);
      renameSync(tmp("ca.crt"), ca);
    }
    const root = readCert(ca);
    if (!root.ca || !root.verify(root.publicKey) || !matchesKey(root, caKey) || remaining(root) < 91 * day) {
      throw new Error("Local CA is invalid or nearing expiry. Back up the CA, remove it deliberately, and re-enroll trusted devices.");
    }
    chmodSync(caKey, 0o600);
    let valid = false;
    try {
      const leaf = readCert(cert);
      valid = !leaf.ca && leaf.verify(root.publicKey) && matchesKey(leaf, key) &&
        remaining(leaf) > 14 * day && Date.parse(leaf.validFrom) <= Date.now() &&
        !!leaf.checkHost("localhost", { subject: "never" }) && ips.every((ip) => !!leaf.checkIP(ip));
    } catch { /* Missing or invalid leaf files can be regenerated using the existing CA. */ }
    if (!valid) {
      writeFileSync(tmp("leaf.cnf"), `[leaf]\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost,${ips.map((ip) => `IP:${ip}`).join(",")}\n`, { mode: 0o600 });
      run("req", "-new", "-newkey", "rsa:2048", "-nodes", "-sha256", "-subj", "/CN=localhost",
        "-keyout", tmp("leaf.key"), "-out", tmp("leaf.csr"));
      run("x509", "-req", "-in", tmp("leaf.csr"), "-CA", ca, "-CAkey", caKey,
        "-days", "90", "-sha256", "-extfile", tmp("leaf.cnf"), "-extensions", "leaf", "-out", tmp("leaf.pem"));
      chmodSync(tmp("leaf.key"), 0o600);
      renameSync(tmp("leaf.key"), key);
      renameSync(tmp("leaf.pem"), cert);
    }
    chmodSync(key, 0o600);
    console.log(valid ? "Existing HTTPS certificate is valid; reused." : "Local HTTPS certificate created/renewed.");
    console.log(`Trust only this public CA certificate on your own devices: ${ca}`);
    console.log("SHA-256 fingerprint: " + root.fingerprint256);
    console.log("Never share either private key. Restart Omzig to use HTTPS.");
    console.log("Covered addresses: localhost, " + ips.join(", "));
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

try { setup(); } catch (error) {
  console.error("HTTPS setup failed. Install OpenSSL if missing; otherwise check the certificate files.");
  console.error(error.message);
  process.exitCode = 1;
}
