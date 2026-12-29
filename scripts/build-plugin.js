#!/usr/bin/env node
/**
 * Builds the Slipstream plugin ($:/plugins/mblackman/slipstream) using TiddlyWiki v5.4.1
 * and minifies embedded CSS in the output artifacts (build/slipstream.tid,
 * build/slipstream-plugin.json, and dist/slipstream-plugin.json) using an isolated
 * OS temp copy so source files under plugins/ are never mutated on disk.
 */

"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const esbuild = require("esbuild");

const ROOT_DIR = path.resolve(__dirname, "..");
const PLUGIN_SRC = path.join(ROOT_DIR, "plugins", "mblackman", "slipstream");
const BUILD_DIR = path.join(ROOT_DIR, "build");
const DIST_DIR = path.join(ROOT_DIR, "dist");

function resolveTiddlyWikiBin() {
	return require.resolve("tiddlywiki/tiddlywiki.js");
}

function buildPlugin(options = {}) {
	const rootDir = options.rootDir || ROOT_DIR;
	const pluginSrc = options.pluginSrc || path.join(rootDir, "plugins", "mblackman", "slipstream");
	const buildDir = options.buildDir || path.join(rootDir, "build");
	const distDir = options.distDir || path.join(rootDir, "dist");

	const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "slipstream-build-"));
	const tempPluginDir = path.join(tempRoot, "mblackman", "slipstream");
	const tempCssPath = path.join(tempPluginDir, "styles", "core.css");

	try {
		// Copy plugin source into an isolated temp directory preserving mblackman/slipstream layout
		fs.mkdirSync(path.dirname(tempPluginDir), { recursive: true });
		fs.cpSync(pluginSrc, tempPluginDir, { recursive: true });

		// Minify CSS only inside the temp copy - never mutate source files on disk
		const originalCss = fs.readFileSync(tempCssPath, "utf8");
		const minified = esbuild.transformSync(originalCss, {
			loader: "css",
			minify: true,
		});
		fs.writeFileSync(tempCssPath, minified.code, "utf8");

		fs.mkdirSync(buildDir, { recursive: true });
		fs.mkdirSync(distDir, { recursive: true });

		const twBin = resolveTiddlyWikiBin();
		execFileSync(
			process.execPath,
			[twBin, "demo", "--output", buildDir, "--build", "slipstream"],
			{
				stdio: "inherit",
				cwd: rootDir,
				env: {
					...process.env,
					TIDDLYWIKI_PLUGIN_PATH: tempRoot,
				},
			}
		);

		const tidOutPath = path.join(buildDir, "slipstream.tid");
		const rawJsonPath = path.join(buildDir, "slipstream-plugin.json");
		const distJsonPath = path.join(distDir, "slipstream-plugin.json");

		if (!fs.existsSync(tidOutPath) || !fs.existsSync(rawJsonPath)) {
			throw new Error(
				"TiddlyWiki build did not produce build/slipstream.tid and build/slipstream-plugin.json"
			);
		}

		// Format slipstream-plugin.json as a drag-and-drop array bundle in dist/ as well
		const pluginObj = JSON.parse(fs.readFileSync(rawJsonPath, "utf8"));
		const dragDropBundle = Array.isArray(pluginObj) ? pluginObj : [pluginObj];
		fs.writeFileSync(distJsonPath, JSON.stringify(dragDropBundle, null, 2), "utf8");

		console.log(
			"Built build/slipstream.tid, build/slipstream-plugin.json, and dist/slipstream-plugin.json"
		);

		return {
			tidOutPath,
			rawJsonPath,
			distJsonPath,
		};
	} finally {
		fs.rmSync(tempRoot, { recursive: true, force: true });
	}
}

module.exports = {
	ROOT_DIR,
	PLUGIN_SRC,
	BUILD_DIR,
	DIST_DIR,
	buildPlugin,
};

if (require.main === module) {
	buildPlugin();
}
