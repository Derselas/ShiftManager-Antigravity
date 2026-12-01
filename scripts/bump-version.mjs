import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const level = process.argv[2] ?? "patch";
const root = process.cwd();
const pkgPath = resolve(root, "package.json");
const versionFilePath = resolve(root, "lib/version.ts");

const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
const current = pkg.version ?? "1.0.0";
const parts = current.split(".").map(Number);

if (parts.length !== 3 || parts.some((n) => !Number.isInteger(n))) {
  throw new Error(`Versiune invalidă în package.json: ${current}`);
}

let [major, minor, patch] = parts;
if (level === "major") {
  major += 1;
  minor = 0;
  patch = 0;
} else if (level === "minor") {
  minor += 1;
  patch = 0;
} else {
  patch += 1;
}

const nextVersion = `${major}.${minor}.${patch}`;
pkg.version = nextVersion;
writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");

// Păstrează package-lock.json la aceeași versiune (câmpurile din rădăcină).
const lockPath = resolve(root, "package-lock.json");
if (existsSync(lockPath)) {
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  lock.version = nextVersion;
  if (lock.packages?.[""]) lock.packages[""].version = nextVersion;
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`, "utf8");
}

const versionTs = `export const APP_VERSION = "${nextVersion}";\nexport const APP_AUTHOR = "Negrea Danut";\n`;
writeFileSync(versionFilePath, versionTs, "utf8");

console.log(`ShiftPulse: versiune actualizată ${current} -> ${nextVersion}`);
