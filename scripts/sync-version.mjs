#!/usr/bin/env node
/**
 * Keep package.json, src-tauri/Cargo.toml and src-tauri/tauri.conf.json on the
 * same semver version.
 *
 * Usage:
 *   npm version patch|minor|major   # lifecycle hook calls this automatically
 *   npm run version:sync            # sync from the current package.json version
 *   npm run version:sync -- 1.2.3   # set all three files to an explicit version
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const paths = {
  package: path.join(root, "package.json"),
  cargo: path.join(root, "src-tauri", "Cargo.toml"),
  tauri: path.join(root, "src-tauri", "tauri.conf.json"),
};

const read = (file) => readFileSync(file, "utf8");
const write = (file, content) => writeFileSync(file, content, "utf8");
const semver = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

const explicit = process.argv[2];
let version = explicit ?? JSON.parse(read(paths.package)).version;
if (!semver.test(version)) {
  console.error(`Invalid semver version: ${version}`);
  process.exit(1);
}

let packageSource = read(paths.package);
if (explicit && JSON.parse(packageSource).version !== version) {
  packageSource = packageSource.replace(
    /^(\s*"version":\s*)"[^"]+"/m,
    `$1"${version}"`,
  );
  write(paths.package, packageSource);
}

const cargoSource = read(paths.cargo);
if (!/^version = "[^"]+"/m.test(cargoSource)) {
  console.error("Could not find [package] version in src-tauri/Cargo.toml");
  process.exit(1);
}
write(
  paths.cargo,
  cargoSource.replace(/^version = "[^"]+"/m, `version = "${version}"`),
);

const tauriSource = read(paths.tauri);
const versionLine = /^(\s*"version":\s*)"[^"]+"/m;
if (!versionLine.test(tauriSource)) {
  console.error("Could not find version in src-tauri/tauri.conf.json");
  process.exit(1);
}
write(paths.tauri, tauriSource.replace(versionLine, `$1"${version}"`));

console.log(`Synced version ${version} across package.json, Cargo.toml and tauri.conf.json`);
