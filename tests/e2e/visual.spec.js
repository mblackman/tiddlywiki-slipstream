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
const VANILLA_PALETTE = "$:/palettes/Vanilla";
const TWILIGHT_PALETTE = "$:/palettes/Twilight";

const VISUAL_PALETTES = [
	{ slug: "light", label: "SlipstreamLight", title: LIGHT_PALETTE, isDark: false },
	{ slug: "dark", label: "SlipstreamDark", title: DARK_PALETTE, isDark: true },
	{ slug: "vanilla", label: "Vanilla", title: VANILLA_PALETTE, isDark: false },
	{ slug: "twilight", label: "Twilight", title: TWILIGHT_PALETTE, isDark: true },
];

async function setViewportAndSync(page, width, height) {
	await page.setViewportSize({ width, height });
	await page.evaluate((w) => {
		window.dispatchEvent(new Event("resize"));
		if (window.$tw && window.$tw.wiki) {
			window.$tw.wiki.addTiddler({
				title: "$:/info/browser/window/system/main/client/width",
				text: String(w),
			});
		}
	}, width);
	await waitForTwoFrames(page);
}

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

		const compositeOver = (fg, bg) => {
			const a = fg[3] / 255;
			return [
				Math.round(fg[0] * a + bg[0] * (1 - a)),
				Math.round(fg[1] * a + bg[1] * (1 - a)),
				Math.round(fg[2] * a + bg[2] * (1 - a)),
				255,
			];
		};

		const getEffectiveBg = (el) => {
			const layers = [];
			let cur = el;
			while (cur) {
				const bg = window.getComputedStyle(cur).backgroundColor;
				const rgba = toRgba(bg);
				if (rgba[3] > 0) {
					layers.push({ rgba, str: bg });
					if (rgba[3] === 255) break;
				}
				cur = cur.parentElement;
			}
			let acc = [255, 255, 255, 255];
			for (let i = layers.length - 1; i >= 0; i--) {
				acc = compositeOver(layers[i].rgba, acc);
			}
			return { rgba: acc, str: layers.length > 0 ? layers[0].str : "rgb(255, 255, 255)" };
		};

		const relativeLuminance = (rgba) => {
			const [r, g, b] = rgba.slice(0, 3).map((c) => {
				const s = c / 255;
				return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
			});
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		};

		const contrastRatio = (a, b) => {
			const l1 = relativeLuminance(a);
			const l2 = relativeLuminance(b);
			return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
		};

		const shell = document.querySelector(".mn-app-shell");
		const frame = Array.from(document.querySelectorAll(".tc-tiddler-frame")).find(
			(el) => window.getComputedStyle(el).display !== "none"
		);
		const frameStyle = frame ? window.getComputedStyle(frame) : null;

		const shellBg = getEffectiveBg(shell || document.body);
		const frameBg = getEffectiveBg(frame || shell || document.body);
		const frameFgStr = frameStyle ? frameStyle.color : "";
		const frameFg = compositeOver(toRgba(frameFgStr), frameBg.rgba);

		// Resolve token colors inside .mn-app-shell via temporary probe element
		const probe = document.createElement("span");
		probe.style.position = "absolute";
		probe.style.visibility = "hidden";
		(shell || document.body).appendChild(probe);

		probe.style.backgroundColor = "var(--mn-bg-surface)";
		const surfaceStr = window.getComputedStyle(probe).backgroundColor;
		const surfaceRgba = compositeOver(toRgba(surfaceStr), shellBg.rgba);

		probe.style.color = "var(--mn-text-muted)";
		const mutedStr = window.getComputedStyle(probe).color;
		const mutedRgba = compositeOver(toRgba(mutedStr), surfaceRgba);

		probe.style.color = "var(--suite-border-control)";
		const borderCtrlStr = window.getComputedStyle(probe).color;
		const borderCtrlRgba = compositeOver(toRgba(borderCtrlStr), surfaceRgba);

		probe.remove();

		return {
			scrollWidth: document.documentElement.scrollWidth,
			innerWidth: window.innerWidth,
			shellLum: relativeLuminance(shellBg.rgba),
			frameLum: relativeLuminance(frameBg.rgba),
			fgLum: relativeLuminance(frameFg),
			frameBgStr: frameBg.str,
			frameFgStr,
			surfaceStr,
			mutedStr,
			borderCtrlStr,
			mutedContrast: Math.round(contrastRatio(mutedRgba, surfaceRgba) * 100) / 100,
			borderControlContrast: Math.round(contrastRatio(borderCtrlRgba, surfaceRgba) * 100) / 100,
		};
	});
}

async function readInspectorControlContrast(page) {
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

		const compositeOver = (fg, bg) => {
			const a = fg[3] / 255;
			return [
				Math.round(fg[0] * a + bg[0] * (1 - a)),
				Math.round(fg[1] * a + bg[1] * (1 - a)),
				Math.round(fg[2] * a + bg[2] * (1 - a)),
				255,
			];
		};

		const getEffectiveBg = (el) => {
			const layers = [];
			let cur = el;
			while (cur) {
				const bg = window.getComputedStyle(cur).backgroundColor;
				const rgba = toRgba(bg);
				if (rgba[3] > 0) {
					layers.push(rgba);
					if (rgba[3] === 255) break;
				}
				cur = cur.parentElement;
			}
			let acc = [255, 255, 255, 255];
			for (let i = layers.length - 1; i >= 0; i--) {
				acc = compositeOver(layers[i], acc);
			}
			return acc;
		};

		const relativeLuminance = (rgba) => {
			const [r, g, b] = rgba.slice(0, 3).map((c) => {
				const s = c / 255;
				return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
			});
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		};

		const contrastRatio = (a, b) => {
			const l1 = relativeLuminance(a);
			const l2 = relativeLuminance(b);
			return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
		};

		const isVisible = (el) => {
			if (!el) return false;
			const st = window.getComputedStyle(el);
			const r = el.getBoundingClientRect();
			return st.display !== "none" && st.visibility !== "hidden" && r.width > 0 && r.height > 0;
		};

		const pillActive = Array.from(document.querySelectorAll(".mn-pill-active")).find(isVisible);
		let pillReport = null;
		if (pillActive) {
			const st = window.getComputedStyle(pillActive);
			const effBg = getEffectiveBg(pillActive);
			const fg = compositeOver(toRgba(st.color), effBg);
			pillReport = {
				bgStr: st.backgroundColor,
				fgStr: st.color,
				contrast: Math.round(contrastRatio(fg, effBg) * 100) / 100,
			};
		}

		const btnPrimary = Array.from(document.querySelectorAll(".mn-btn-primary")).find(isVisible);
		let btnPrimaryReport = null;
		if (btnPrimary) {
			const st = window.getComputedStyle(btnPrimary);
			const rawBg = toRgba(st.backgroundColor);
			const parentBg = getEffectiveBg(btnPrimary.parentElement);
			const effBg = compositeOver(rawBg, parentBg);
			const fg = compositeOver(toRgba(st.color), effBg);
			btnPrimaryReport = {
				bgStr: st.backgroundColor,
				fgStr: st.color,
				alpha: rawBg[3],
				distinctFromSurfaceContrast: Math.round(contrastRatio(effBg, parentBg) * 100) / 100,
				textContrast: Math.round(contrastRatio(fg, effBg) * 100) / 100,
			};
		}

		return { pillReport, btnPrimaryReport };
	});
}

async function assertVisualBaseline(page, testInfo, snapshotName) {
	// Always verify a non-blank screenshot can be rendered cleanly
	const buffer = await page.screenshot({ animations: "disabled" });
	expect(buffer.byteLength).toBeGreaterThan(10_000);

	const snapshotPath = testInfo.snapshotPath(snapshotName);
	const isUpdatingSnapshots =
		testInfo.config.updateSnapshots === "all" ||
		testInfo.config.updateSnapshots === "changed";

	if (process.env.CI && !isUpdatingSnapshots && !fs.existsSync(snapshotPath)) {
		throw new Error(
			`Missing visual baseline snapshot in CI: ${snapshotPath}. Generate and commit Linux baselines via npm run test:e2e:update.`
		);
	}

	// Enforce pixel snapshot diff when baselines exist or when explicitly updating snapshots
	const shouldCompareSnapshot =
		isUpdatingSnapshots || fs.existsSync(snapshotPath);

	if (shouldCompareSnapshot) {
		await expect(page).toHaveScreenshot(snapshotName, {
			animations: "disabled",
			maxDiffPixelRatio: 0.015,
		});
	}
}

test.describe("Slipstream Visual & WCAG Contrast Matrix (4 Palettes x 3 Viewports, Frozen Clock)", () => {
	test.beforeEach(async ({ page }) => {
		await page.clock.install({ time: FROZEN_TIME });
		await page.goto("/");
		await waitForSlipstreamReady(page);
		await openTiddler(page, "Welcome to Slipstream");
	});

	for (const palette of VISUAL_PALETTES) {
		test(`${palette.label} visual, primary-button, and WCAG contrast check`, async ({ page }, testInfo) => {
			await setPalette(page, palette.title);
			const metrics = await readSurfaceMetrics(page);

			expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
			if (palette.isDark) {
				expect(metrics.frameLum).toBeLessThan(0.15);
				expect(metrics.fgLum).toBeGreaterThan(0.35);
			} else {
				expect(metrics.frameLum).toBeGreaterThan(0.7);
				expect(metrics.fgLum).toBeLessThan(0.25);
			}
			expect(metrics.frameBgStr).not.toBe(metrics.frameFgStr);

			// WCAG AA muted text (>= 4.5:1) & WCAG 1.4.11 control border (>= 3.0:1)
			expect(
				metrics.mutedContrast,
				`${palette.label}: --mn-text-muted (${metrics.mutedStr}) over --mn-bg-surface (${metrics.surfaceStr}) contrast`
			).toBeGreaterThanOrEqual(4.5);
			expect(
				metrics.borderControlContrast,
				`${palette.label}: --suite-border-control (${metrics.borderCtrlStr}) over --mn-bg-surface (${metrics.surfaceStr}) contrast`
			).toBeGreaterThanOrEqual(3.0);

			// Inspect .mn-pill-active (>= 4.5:1) and .mn-btn-primary (+ Add Field in Fields tab)
			await page.evaluate((isMobile) => {
				window.$tw.wiki.addTiddler({ title: "$:/state/slipstream/inspector-tab", text: "Fields" });
				if (isMobile) {
					window.$tw.wiki.addTiddler({ title: "$:/temp/slipstream/mobile-context-sheet", text: "open" });
				}
			}, testInfo.project.name === "mobile-chromium");
			await waitForTwoFrames(page);

			const controls = await readInspectorControlContrast(page);
			expect(controls.pillReport, `${palette.label}: expected visible .mn-pill-active`).not.toBeNull();
			expect(
				controls.pillReport.contrast,
				`${palette.label}: .mn-pill-active (${controls.pillReport.fgStr} on ${controls.pillReport.bgStr}) contrast`
			).toBeGreaterThanOrEqual(4.5);

			expect(controls.btnPrimaryReport, `${palette.label}: expected visible .mn-btn-primary (+ Add Field)`).not.toBeNull();
			expect(
				controls.btnPrimaryReport.alpha,
				`${palette.label}: .mn-btn-primary background (${controls.btnPrimaryReport.bgStr}) must not be transparent`
			).toBeGreaterThan(0);
			expect(
				controls.btnPrimaryReport.distinctFromSurfaceContrast,
				`${palette.label}: .mn-btn-primary background must be visually distinct from surface`
			).toBeGreaterThan(1.2);
			expect(
				controls.btnPrimaryReport.textContrast,
				`${palette.label}: .mn-btn-primary text contrast`
			).toBeGreaterThanOrEqual(4.5);

			// Restore default Backlinks view (and close mobile Context Sheet) before capturing baseline screenshot
			await page.evaluate(() => {
				window.$tw.wiki.addTiddler({ title: "$:/state/slipstream/inspector-tab", text: "Backlinks" });
				window.$tw.wiki.addTiddler({ title: "$:/temp/slipstream/mobile-context-sheet", text: "closed" });
			});
			await waitForTwoFrames(page);

			const name =
				testInfo.project.name === "desktop-chromium"
					? `desktop-1440-${palette.slug}.png`
					: `mobile-390-${palette.slug}.png`;
			await assertVisualBaseline(page, testInfo, name);
		});

		test(`Tablet 768x1024 (${palette.label}) visual and WCAG contrast check`, async ({ page }, testInfo) => {
			test.skip(testInfo.project.name !== "desktop-chromium", "Tablet 768x1024 runs under desktop-chromium");
			await setViewportAndSync(page, 768, 1024);
			await setPalette(page, palette.title);

			const metrics = await readSurfaceMetrics(page);
			expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
			if (palette.isDark) {
				expect(metrics.frameLum).toBeLessThan(0.15);
				expect(metrics.fgLum).toBeGreaterThan(0.35);
			} else {
				expect(metrics.frameLum).toBeGreaterThan(0.7);
				expect(metrics.fgLum).toBeLessThan(0.25);
			}
			expect(
				metrics.mutedContrast,
				`Tablet ${palette.label}: --mn-text-muted contrast`
			).toBeGreaterThanOrEqual(4.5);
			expect(
				metrics.borderControlContrast,
				`Tablet ${palette.label}: --suite-border-control contrast`
			).toBeGreaterThanOrEqual(3.0);

			await assertVisualBaseline(page, testInfo, `tablet-768-${palette.slug}.png`);
		});
	}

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
