#!/usr/bin/env node
// @ts-check

/**
 * Keep package.json, src-tauri/Cargo.toml and src-tauri/tauri.conf.json on the
 * same semver version.
 *
 * Usage:
 * npm version patch|minor|major   # lifecycle hook calls this automatically
 * npm run version:sync            # sync from the current package.json version
 * npm run version:sync -- 1.2.3   # set all three files to an explicit version
 * node scripts/sync-version.mjs --check # verify versions without writing
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const paths = {
    package: path.join(root, "package.json"),
    packageLock: path.join(root, "package-lock.json"),
    cargo: path.join(root, "src-tauri", "Cargo.toml"),
    cargoLock: path.join(root, "src-tauri", "Cargo.lock"),
    tauri: path.join(root, "src-tauri", "tauri.conf.json"),
};

/** @type {RegExp} */
const semver = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

const explicit = process.argv[2];

const packageSource = readFileSync(paths.package, "utf8");

/** @type {{ version?: string }} */
const pkg = JSON.parse(packageSource);

const cargoSource = readFileSync(paths.cargo, "utf8");
const cargoMatch = cargoSource.match(
    /^\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m,
);

if (!cargoMatch) {
    console.error("Could not find [package] version in src-tauri/Cargo.toml");
    process.exit(1);
}

const tauriSource = readFileSync(paths.tauri, "utf8");

/** @type {{ version?: string }} */
const tauriConf = JSON.parse(tauriSource);

if (explicit === "--check") {
    const versions = {
        "package.json": pkg.version,
        "src-tauri/tauri.conf.json": tauriConf.version ?? cargoMatch[1],
        "src-tauri/Cargo.toml": cargoMatch[1],
    };

    if (new Set(Object.values(versions)).size !== 1) {
        console.error("Version mismatch across manifests:", versions);
        process.exit(1);
    }

    console.log(`Versions in sync: ${pkg.version}`);
    process.exit(0);
}

// CI tags may arrive raw (e.g. `v0.3.5`) when the runner shell cannot strip
// the prefix itself; normalize an optional leading `v` before validating.
const version = (explicit ?? pkg.version ?? "").trim().replace(/^v/i, "");

if (!version || !semver.test(version)) {
    console.error(`Invalid semver version: ${version ?? "(missing)"}`);
    console.error("Usage: node scripts/sync-version.mjs <semver> | --check");
    process.exit(1);
}

if (explicit && pkg.version !== version) {
    const updatedPackage = packageSource.replace(
        /^(\s*"version":\s*)"[^"]+"/m,
        `$1"${version}"`,
    );
    writeFileSync(paths.package, updatedPackage, "utf8");
}

const updatedCargo = cargoSource.replace(
    /^(\[package\][\s\S]*?^version\s*=\s*)"[^"]+"/m,
    `$1"${version}"`,
);
writeFileSync(paths.cargo, updatedCargo, "utf8");

const versionLine = /^(\s*"version":\s*)"[^"]+"/m;

if (versionLine.test(tauriSource)) {
    writeFileSync(paths.tauri, tauriSource.replace(versionLine, `$1"${version}"`), "utf8");
} else if (tauriConf.version !== undefined) {
    console.error("Could not find version in src-tauri/tauri.conf.json");
    process.exit(1);
}

if (existsSync(paths.packageLock)) {
    const lockSource = readFileSync(paths.packageLock, "utf8");
    const updatedLock = lockSource
        .replace(/^(\s*"version":\s*)"[^"]+"/m, `$1"${version}"`)
        .replace(/("":\s*\{\s*\r?\n\s*"name":\s*"parikaram",\s*\r?\n\s*"version":\s*)"[^"]+"/m, `$1"${version}"`);
    if (updatedLock !== lockSource) {
        writeFileSync(paths.packageLock, updatedLock, "utf8");
    }
}

if (existsSync(paths.cargoLock)) {
    const cargoLockSource = readFileSync(paths.cargoLock, "utf8");
    const cargoLockPkg = /(\[\[package\]\]\r?\nname = "parikaram"\r?\nversion = )"[^"]+"/;
    if (cargoLockPkg.test(cargoLockSource)) {
        const updatedCargoLock = cargoLockSource.replace(cargoLockPkg, `$1"${version}"`);
        if (updatedCargoLock !== cargoLockSource) {
            writeFileSync(paths.cargoLock, updatedCargoLock, "utf8");
        }
    }
}

console.log(
    `Synced version ${version} across package.json, Cargo.toml, tauri.conf.json and lockfiles`,
);