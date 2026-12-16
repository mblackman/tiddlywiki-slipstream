"use strict";

const fs = require("fs");
const { test, expect } = require("@playwright/test");
const {
	LIGHT_PALETTE,
	DARK_PALETTE,
	waitForSlipstreamReady,
	waitForTwoFrames,
	setPalette,
	openTiddler,
	assertMobileLayoutInvariants,
} = require("./helpers/wiki");

const FROZEN_TIME = new Date("2026-10-20T12:00:00Z");

async function readSurfaceMetrics(page) {
	return page.evaluate(() => {
		const canvas = document.createElement("canvas");
		canvas.width = 1;
		canvas.height = 1;
		const ctx = canvas.getContext("2d", { willReadFrequently: true });

		const toRgba = (colorStr) => {
			if (!colorStr || colorStr === "transparent") return [0, 0, 0, 0];
			ctx.clearRect(0, 0, 1, 1);
			ctx.fillStyle = colorStr;
			ctx.fillRect(0, 0, 1, 1);
			return Array.from(ctx.getImageData(0, 0, 1, 1).data);
		};

		const getEffectiveBg = (el) => {
			let cur = el;
			while (cur) {
				const bg = window.getComputedStyle(cur).backgroundColor;
				const rgba = toRgba(bg);
				if (rgba[3] > 0) return { rgba, str: bg };
				cur = cur.parentElement;
			}
			return { rgba: [255, 255, 255, 255], str: "rgb(255, 255, 255)" };
		};

		const relativeLuminance = (rgba) => {
			const [r, g, b] = rgba.slice(0, 3).map((c) => {
				const s = c / 255;
				return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
			});
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		};

		const shell = document.querySelector(".mn-app-shell");
		const frame = Array.from(document.querySelectorAll(".tc-tiddler-frame")).find(
			(el) => window.getComputedStyle(el).display !== "none"
		);
		const frameStyle = frame ? window.getComputedStyle(frame) : null;

		const shellBg = getEffectiveBg(shell || document.body);
		const frameBg = getEffectiveBg(frame || shell || document.body);
		const frameFgStr = frameStyle ? frameStyle.color : "";
		const frameFg = toRgba(frameFgStr);

		return {
			scrollWidth: document.documentElement.scrollWidth,
			innerWidth: window.innerWidth,
			shellLum: relativeLuminance(shellBg.rgba),
			frameLum: relativeLuminance(frameBg.rgba),
			fgLum: relativeLuminance(frameFg),
			frameBgStr: frameBg.str,
			frameFgStr,
		};
	});
}

async function assertVisualBaseline(page, testInfo, snapshotName) {
	// Always verify a non-blank screenshot can be rendered cleanly
	const buffer = await page.screenshot({ animations: "disabled" });
	expect(buffer.byteLength).toBeGreaterThan(10_000);

	// Enforce pixel snapshot diff when baselines exist or when explicitly updating snapshots
	const snapshotPath = testInfo.snapshotPath(snapshotName);
	const shouldCompareSnapshot =
		testInfo.config.updateSnapshots === "all" || fs.existsSync(snapshotPath);

	if (shouldCompareSnapshot) {
		await expect(page).toHaveScreenshot(snapshotName, {
			animations: "disabled",
			maxDiffPixelRatio: 0.015,
		});
	}
}

test.describe("Slipstream Visual Matrix (Light & Dark, Frozen Clock)", () => {
	test.beforeEach(async ({ page }) => {
		await page.clock.install({ time: FROZEN_TIME });
		await page.goto("/");
		await waitForSlipstreamReady(page);
		await openTiddler(page, "Welcome to Slipstream");
	});

	test("Light palette visual check", async ({ page }, testInfo) => {
		await setPalette(page, LIGHT_PALETTE);
		const metrics = await readSurfaceMetrics(page);

		expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
		expect(metrics.frameLum).toBeGreaterThan(0.7);
		expect(metrics.fgLum).toBeLessThan(0.25);
		expect(metrics.frameBgStr).not.toBe(metrics.frameFgStr);

		const name =
			testInfo.project.name === "desktop-chromium"
				? "desktop-1440-light.png"
				: "mobile-390-light.png";
		await assertVisualBaseline(page, testInfo, name);
	});

	test("Dark palette visual check", async ({ page }, testInfo) => {
		await setPalette(page, DARK_PALETTE);
		const metrics = await readSurfaceMetrics(page);

		expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
		expect(metrics.frameLum).toBeLessThan(0.15);
		expect(metrics.fgLum).toBeGreaterThan(0.5);
		expect(metrics.frameBgStr).not.toBe(metrics.frameFgStr);

		const name =
			testInfo.project.name === "desktop-chromium"
				? "desktop-1440-dark.png"
				: "mobile-390-dark.png";
		await assertVisualBaseline(page, testInfo, name);
	});

	test("Desktop 1440px wide dashboard (Knowledge Base) Light visual check", async ({ page }, testInfo) => {
		test.skip(testInfo.project.name !== "desktop-chromium", "Desktop-only wide check");
		await setPalette(page, LIGHT_PALETTE);
		await openTiddler(page, "Knowledge Base");

		const metrics = await readSurfaceMetrics(page);
		expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
		expect(metrics.frameLum).toBeGreaterThan(0.7);

		await assertVisualBaseline(page, testInfo, "desktop-1440-wide-light.png");
	});

	for (const [paletteLabel, paletteTitle, isDark] of [
		["light", LIGHT_PALETTE, false],
		["dark", DARK_PALETTE, true],
	]) {
		test(`Mobile 390px interactive states (${paletteLabel}): edit mode bottom bar, open tags dropdown, and search sheet`, async ({ page }, testInfo) => {
			test.skip(testInfo.project.name !== "mobile-chromium", "Mobile-only visual matrix");
			await setPalette(page, paletteTitle);

			// 1. Edit mode with bottom bar visible
			await page.locator(".mn-mobile-bottombar button", { hasText: "Edit" }).click();
			await waitForTwoFrames(page);
			await assertMobileLayoutInvariants(page, expect, {
				hitTestSelectors: [".mn-mobile-bottombar"],
			});
			const editMetrics = await readSurfaceMetrics(page);
			if (isDark) {
				expect(editMetrics.frameLum).toBeLessThan(0.15);
			} else {
				expect(editMetrics.frameLum).toBeGreaterThan(0.7);
			}
			await assertVisualBaseline(page, testInfo, `mobile-390-edit-${paletteLabel}.png`);

			// 2. Open tags dropdown in Edit mode
			await page.locator(".tc-edit-tags button.tc-btn-dropdown").first().click();
			await waitForTwoFrames(page);
			await assertMobileLayoutInvariants(page, expect, {
				hitTestSelectors: [".tc-block-dropdown.tc-block-tags-dropdown", ".mn-mobile-bottombar"],
			});
			await assertVisualBaseline(page, testInfo, `mobile-390-tags-dropdown-${paletteLabel}.png`);

			// Cancel draft cleanly
			await page.locator(".mn-mobile-bottombar button", { hasText: "Cancel" }).click();
			await waitForTwoFrames(page);

			// 3. Open Search bottom sheet
			await page.locator(".mn-mobile-bottombar button", { hasText: "Search" }).click();
			await waitForTwoFrames(page);
			await assertMobileLayoutInvariants(page, expect, {
				hitTestSelectors: ["#mn-mobile-search-sheet"],
			});
			await assertVisualBaseline(page, testInfo, `mobile-390-search-sheet-${paletteLabel}.png`);
		});
	}
});
