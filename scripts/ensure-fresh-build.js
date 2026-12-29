#!/usr/bin/env node
/**
 * Ensures build/index.html is fresh relative to plugin and demo source files.
 * Exports shared freshness helpers (findStaleReason, getMaxSourceMtime, etc.)
 * reused by tests/e2e/helpers/serve-build.js.
 */

"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT_DIR = path.resolve(__dirname, "..");

function isIgnoredRuntimeFile(fileName) {
	if (fileName === ".DS_Store") return true;
	if (fileName === "$__StoryList.tid") return true;
	if (/^\$__StoryList_.*\.tid$/.test(fileName)) return true;
	if (fileName === "$__HistoryList.tid") return true;
	if (fileName.startsWith("$__temp_")) return true;
	if (fileName.startsWith("$__state_")) return true;
	if (fileName.startsWith("$__info_")) return true;
	if (fileName.startsWith("$__UpgradeLibrary")) return true;
	return false;
}

function walkDirectory(dirPath, rootDir, outFiles) {
	if (!fs.existsSync(dirPath)) return;
	const entries = fs.readdirSync(dirPath, { withFileTypes: true });
	for (const entry of entries) {
		if (isIgnoredRuntimeFile(entry.name)) continue;
		const absPath = path.join(dirPath, entry.name);
		if (entry.isDirectory()) {
			walkDirectory(absPath, rootDir, outFiles);
		} else if (entry.isFile()) {
			const stat = fs.statSync(absPath);
			const relPath = path.relative(rootDir, absPath).split(path.sep).join("/");
			outFiles.push({
				absPath,
				relPath,
				mtimeMs: stat.mtimeMs,
			});
		}
	}
}

function collectSourceFiles(rootDir = ROOT_DIR) {
	const files = [];
	walkDirectory(path.join(rootDir, "plugins", "mblackman", "slipstream"), rootDir, files);
	walkDirectory(path.join(rootDir, "demo", "tiddlers"), rootDir, files);

	const demoInfoPath = path.join(rootDir, "demo", "tiddlywiki.info");
	if (fs.existsSync(demoInfoPath)) {
		const stat = fs.statSync(demoInfoPath);
		if (stat.isFile()) {
			files.push({
				absPath: demoInfoPath,
				relPath: "demo/tiddlywiki.info",
				mtimeMs: stat.mtimeMs,
			});
		}
	}

	files.sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0));
	return files;
}

function getMaxSourceMtime(rootDir = ROOT_DIR) {
	const files = collectSourceFiles(rootDir);
	let maxMtimeMs = 0;
	let newestFile = null;
	for (const item of files) {
		if (item.mtimeMs > maxMtimeMs) {
			maxMtimeMs = item.mtimeMs;
			newestFile = item.relPath;
		}
	}
	return {
		mtimeMs: maxMtimeMs,
		file: newestFile,
		fileCount: files.length,
	};
}

function computeSourceFingerprint(rootDir = ROOT_DIR) {
	const files = collectSourceFiles(rootDir);
	const hasher = crypto.createHash("sha256");
	let maxSourceMtimeMs = 0;
	let newestFile = null;

	for (const item of files) {
		if (item.mtimeMs > maxSourceMtimeMs) {
			maxSourceMtimeMs = item.mtimeMs;
			newestFile = item.relPath;
		}
		hasher.update(item.relPath);
		hasher.update("\0");
		hasher.update(fs.readFileSync(item.absPath));
		hasher.update("\0");
	}

	return {
		hash: hasher.digest("hex"),
		fileCount: files.length,
		newestFile,
		maxSourceMtimeMs,
	};
}

function readBuildFingerprint(fingerprintPath) {
	if (!fs.existsSync(fingerprintPath)) return null;
	try {
		const raw = fs.readFileSync(fingerprintPath, "utf8");
		const parsed = JSON.parse(raw);
		if (parsed && typeof parsed.hash === "string" && parsed.hash.length > 0) {
			return parsed;
		}
	} catch (_) {
		return null;
	}
	return null;
}

function writeBuildFingerprint(options = {}) {
	const rootDir = options.rootDir || ROOT_DIR;
	const fingerprintPath =
		options.fingerprintPath || path.join(rootDir, "build", ".build-fingerprint.json");
	const fp = computeSourceFingerprint(rootDir);
	const payload = {
		hash: fp.hash,
		fileCount: fp.fileCount,
		newestFile: fp.newestFile,
		maxSourceMtimeMs: fp.maxSourceMtimeMs,
		generatedAt: new Date().toISOString(),
	};
	fs.mkdirSync(path.dirname(fingerprintPath), { recursive: true });
	fs.writeFileSync(fingerprintPath, JSON.stringify(payload, null, 2) + "\n", "utf8");
	return payload;
}

function findStaleReason(options = {}) {
	const rootDir = options.rootDir || ROOT_DIR;
	const buildIndexPath =
		options.buildIndexPath || path.join(rootDir, "build", "index.html");
	const fingerprintPath =
		options.fingerprintPath || path.join(rootDir, "build", ".build-fingerprint.json");
	const trustArtifactHash =
		options.trustArtifactHash !== undefined
			? Boolean(options.trustArtifactHash)
			: process.env.SLIPSTREAM_TRUST_ARTIFACT_HASH === "1";

	let buildStat;
	try {
		buildStat = fs.statSync(buildIndexPath);
	} catch (_) {
		return {
			stale: true,
			reason: "missing",
			file: null,
			message:
				"build/index.html is missing - run npm run build-demo or node scripts/ensure-fresh-build.js",
		};
	}

	if (!buildStat.isFile()) {
		return {
			stale: true,
			reason: "missing",
			file: null,
			message:
				"build/index.html is missing - run npm run build-demo or node scripts/ensure-fresh-build.js",
		};
	}

	const maxSource = getMaxSourceMtime(rootDir);
	const savedFingerprint = readBuildFingerprint(fingerprintPath);

	if (savedFingerprint) {
		const currentFingerprint = computeSourceFingerprint(rootDir);
		if (savedFingerprint.hash !== currentFingerprint.hash) {
			const refFile = maxSource.file || "source files";
			const mtimeStale = Boolean(maxSource.file && buildStat.mtimeMs < maxSource.mtimeMs);
			return {
				stale: true,
				reason: mtimeStale ? "mtime-and-hash" : "hash-mismatch",
				file: maxSource.file,
				buildMtimeMs: buildStat.mtimeMs,
				sourceMtimeMs: maxSource.mtimeMs,
				message: mtimeStale
					? `build/index.html is stale relative to ${refFile} - run npm run build-demo or node scripts/ensure-fresh-build.js`
					: `build/index.html is stale relative to ${refFile} (source fingerprint changed) - run npm run build-demo or node scripts/ensure-fresh-build.js`,
			};
		}
		if (trustArtifactHash) {
			return null;
		}
	}

	if (maxSource.file && buildStat.mtimeMs < maxSource.mtimeMs) {
		return {
			stale: true,
			reason: "mtime",
			file: maxSource.file,
			buildMtimeMs: buildStat.mtimeMs,
			sourceMtimeMs: maxSource.mtimeMs,
			message: `build/index.html is stale relative to ${maxSource.file} - run npm run build-demo or node scripts/ensure-fresh-build.js`,
		};
	}

	return null;
}

function runBuildDemo(options = {}) {
	const rootDir = options.rootDir || ROOT_DIR;
	const buildDir = options.buildDir || path.join(rootDir, "build");
	const fingerprintPath =
		options.fingerprintPath || path.join(buildDir, ".build-fingerprint.json");

	fs.mkdirSync(buildDir, { recursive: true });
	const twBin = require.resolve("tiddlywiki/tiddlywiki.js");
	execFileSync(
		process.execPath,
		[twBin, "demo", "--output", buildDir, "--build", "index"],
		{
			stdio: "inherit",
			cwd: rootDir,
			env: {
				...process.env,
				TIDDLYWIKI_PLUGIN_PATH: path.join(rootDir, "plugins"),
			},
		}
	);
	return writeBuildFingerprint({ rootDir, fingerprintPath });
}

function ensureFreshBuild(options = {}) {
	const rootDir = options.rootDir || ROOT_DIR;
	const stale = findStaleReason(options);
	if (!stale) {
		console.log("build/index.html is fresh; skipping demo rebuild.");
		return { rebuilt: false, reason: null };
	}

	console.log(`Rebuilding demo wiki (${stale.message})...`);
	runBuildDemo({
		rootDir,
		buildDir: options.buildDir,
		fingerprintPath: options.fingerprintPath,
	});
	console.log("Rebuilt build/index.html and updated build/.build-fingerprint.json.");
	return { rebuilt: true, reason: stale };
}

module.exports = {
	ROOT_DIR,
	isIgnoredRuntimeFile,
	collectSourceFiles,
	getMaxSourceMtime,
	computeSourceFingerprint,
	readBuildFingerprint,
	writeBuildFingerprint,
	findStaleReason,
	runBuildDemo,
	ensureFreshBuild,
};

if (require.main === module) {
	const args = new Set(process.argv.slice(2));
	if (args.has("--write-fingerprint")) {
		const fp = writeBuildFingerprint();
		console.log(`Wrote build/.build-fingerprint.json (${fp.fileCount} source files).`);
	} else if (args.has("--check")) {
		const stale = findStaleReason();
		if (stale) {
			console.error(stale.message);
			process.exit(1);
		}
		console.log("build/index.html is fresh.");
	} else {
		ensureFreshBuild();
	}
}
