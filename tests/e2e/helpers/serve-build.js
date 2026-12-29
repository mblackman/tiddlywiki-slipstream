"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const { findStaleReason } = require("../../../scripts/ensure-fresh-build");

const HOST = process.env.E2E_HOST || "127.0.0.1";
const PORT = Number(process.env.E2E_PORT || 4173);
const ROOT_DIR = path.resolve(__dirname, "../../..");
const BUILD_DIR = path.join(ROOT_DIR, "build");

const MIME_TYPES = {
	".html": "text/html; charset=utf-8",
	".js": "application/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".ico": "image/x-icon",
	".tid": "text/plain; charset=utf-8",
	".txt": "text/plain; charset=utf-8",
};

function assertFreshBuild(options = {}) {
	const rootDir = options.rootDir || ROOT_DIR;
	const buildDir = options.buildDir || path.join(rootDir, "build");
	return findStaleReason({
		rootDir,
		buildIndexPath: options.buildIndexPath || path.join(buildDir, "index.html"),
		fingerprintPath: options.fingerprintPath || path.join(buildDir, ".build-fingerprint.json"),
		trustArtifactHash: options.trustArtifactHash,
	});
}

function createServer(buildDir = BUILD_DIR) {
	return http.createServer((req, res) => {
		const rawUrl = (req.url || "/").split("?")[0];
		const decodedPath = decodeURIComponent(rawUrl);
		const relativePath = decodedPath === "/" ? "index.html" : decodedPath.replace(/^\/+/, "");
		const filePath = path.resolve(buildDir, relativePath);

		if (!filePath.startsWith(buildDir + path.sep) && filePath !== buildDir) {
			res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
			res.end("Forbidden");
			return;
		}

		fs.stat(filePath, (statErr, stats) => {
			if (statErr || !stats.isFile()) {
				res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
				res.end("Not Found");
				return;
			}
			const ext = path.extname(filePath).toLowerCase();
			const contentType = MIME_TYPES[ext] || "application/octet-stream";
			res.writeHead(200, {
				"Content-Type": contentType,
				"Cache-Control": "no-store",
			});
			const stream = fs.createReadStream(filePath);
			stream.on("error", () => {
				if (!res.headersSent) {
					res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
				}
				res.end("Internal Server Error");
			});
			stream.pipe(res);
		});
	});
}

function startServer() {
	const stale = assertFreshBuild();
	if (stale) {
		console.error(`[serve-build] ${stale.message}`);
		process.exit(1);
	}

	const server = createServer(BUILD_DIR);
	server.listen(PORT, HOST, () => {
		console.log(`Serving ${BUILD_DIR} at http://${HOST}:${PORT}`);
	});

	function shutdown() {
		server.close(() => process.exit(0));
	}

	process.on("SIGINT", shutdown);
	process.on("SIGTERM", shutdown);
	return server;
}

module.exports = {
	HOST,
	PORT,
	BUILD_DIR,
	assertFreshBuild,
	createServer,
	startServer,
};

if (require.main === module) {
	startServer();
}
