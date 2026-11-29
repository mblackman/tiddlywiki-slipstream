const { defineConfig, devices } = require("@playwright/test");

module.exports = defineConfig({
	testDir: "./tests/e2e",
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
	use: {
		baseURL: "http://127.0.0.1:4173",
		trace: "on-first-retry",
		screenshot: "only-on-failure",
	},
	projects: [
		{
			name: "desktop-chromium",
			use: {
				...devices["Desktop Chrome"],
				viewport: { width: 1440, height: 900 },
			},
		},
		{
			name: "mobile-chromium",
			use: {
				...devices["Pixel 7"],
				viewport: { width: 390, height: 844 },
				hasTouch: true,
			},
		},
	],
	webServer: {
		command: "node tests/e2e/helpers/serve-build.js",
		url: "http://127.0.0.1:4173/index.html",
		reuseExistingServer: !process.env.CI,
		timeout: 15_000,
	},
});
