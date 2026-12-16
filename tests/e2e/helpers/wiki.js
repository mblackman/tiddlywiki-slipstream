"use strict";

const SLIPSTREAM_LAYOUT = "$:/plugins/mblackman/slipstream/ui/Layout";
const STANDARD_LAYOUT = "$:/core/ui/PageTemplate";
const LIGHT_PALETTE = "$:/plugins/mblackman/slipstream/palettes/SlipstreamLight";
const DARK_PALETTE = "$:/plugins/mblackman/slipstream/palettes/SlipstreamDark";

const DEFAULT_CHROME_SELECTORS = [
	".mn-topbar",
	".mn-panel-left",
	".mn-panel-right",
	".mn-mobile-bottombar",
	".mn-pinned-tiddler-bar",
	".mn-mobile-pill-strip",
	".mn-bottom-sheet",
];

async function waitForTwoFrames(page) {
	await page.evaluate(
		() =>
			new Promise((resolve) =>
				requestAnimationFrame(() => requestAnimationFrame(resolve))
			)
	);
}

async function waitForSlipstreamReady(page) {
	await page.waitForFunction(
		() =>
			Boolean(
				window.$tw &&
					window.$tw.wiki &&
					window.$tw.rootWidget &&
					document.querySelector(".mn-app-shell") &&
					document.querySelector(".tc-tiddler-frame")
			),
		null,
		{ timeout: 15_000 }
	);
	await waitForTwoFrames(page);
}

async function setLayout(page, layoutTitle) {
	await page.evaluate((targetLayout) => {
		window.$tw.wiki.addTiddler({
			title: "$:/layout",
			text: targetLayout,
		});
	}, layoutTitle);

	if (layoutTitle === SLIPSTREAM_LAYOUT) {
		await page.locator(".mn-app-shell").waitFor({ state: "visible", timeout: 10_000 });
	} else {
		await page.waitForFunction(
			() => document.querySelectorAll(".mn-app-shell").length === 0,
			null,
			{ timeout: 10_000 }
		);
	}
	await waitForTwoFrames(page);
}

async function switchLayoutViaShortcut(page, targetLayoutLabel, expectedLayoutTitle) {
	// Ensure focus is on the page body (not inside a text input) so Ctrl+Shift+L triggers TW5's layout switcher
	await page.evaluate(() => {
		if (document.activeElement && typeof document.activeElement.blur === "function") {
			document.activeElement.blur();
		}
	});
	await page.keyboard.press("Control+Shift+L");

	const modal = page.locator(".tc-modal").last();
	await modal.waitFor({ state: "visible", timeout: 5_000 });

	const layoutOption = modal.getByRole("option", { name: targetLayoutLabel, exact: false }).first();
	await layoutOption.click();

	// Close the layout switcher modal if it remains open after selection
	const closeBtn = modal.getByRole("button", { name: "close", exact: false }).first();
	if (await closeBtn.isVisible().catch(() => false)) {
		await closeBtn.click();
	}

	if (expectedLayoutTitle === SLIPSTREAM_LAYOUT) {
		await page.locator(".mn-app-shell").waitFor({ state: "visible", timeout: 10_000 });
	} else {
		await page.waitForFunction(
			() => document.querySelectorAll(".mn-app-shell").length === 0,
			null,
			{ timeout: 10_000 }
		);
	}
	await waitForTwoFrames(page);
}

async function setPalette(page, paletteTitle) {
	await page.evaluate((targetPalette) => {
		window.$tw.wiki.addTiddler({
			title: "$:/palette",
			text: targetPalette,
		});
	}, paletteTitle);

	await page.waitForFunction(
		(expected) => window.$tw.wiki.getTiddlerText("$:/palette") === expected,
		paletteTitle,
		{ timeout: 5_000 }
	);
	await waitForTwoFrames(page);
}

async function openTiddler(page, title) {
	await page.evaluate((tiddlerTitle) => {
		const story = new window.$tw.Story({ wiki: window.$tw.wiki });
		story.navigateTiddler(tiddlerTitle);
	}, title);

	await page.waitForFunction(
		(tiddlerTitle) => {
			const frames = Array.from(document.querySelectorAll(".tc-tiddler-frame"));
			const match = frames.find(
				(el) => el.getAttribute("data-tiddler-title") === tiddlerTitle
			);
			if (!match) return false;
			const style = window.getComputedStyle(match);
			return style.display !== "none" && parseFloat(style.opacity || "1") > 0.5;
		},
		title,
		{ timeout: 10_000 }
	);
	await waitForTwoFrames(page);
}

async function closeTiddler(page, title) {
	await page.evaluate((tiddlerTitle) => {
		const storyList = window.$tw.wiki
			.getTiddlerList("$:/StoryList")
			.filter((item) => item !== tiddlerTitle);
		window.$tw.wiki.setText(
			"$:/StoryList",
			"list",
			undefined,
			window.$tw.utils.stringifyList(storyList)
		);
	}, title);
	await waitForTwoFrames(page);
}

async function getActiveTiddler(page) {
	return page.evaluate(() => {
		const history = window.$tw.wiki.getTiddler("$:/HistoryList");
		const current = history && history.fields["current-tiddler"];
		const storyList = window.$tw.wiki.getTiddlerList("$:/StoryList");
		if (current && storyList.includes(current)) {
			return current;
		}
		return storyList[0] || "";
	});
}

async function auditNotdefGlyphs(page, selectors = DEFAULT_CHROME_SELECTORS) {
	return page.evaluate((chromeSelectors) => {
		const SIZE = 48;
		const FONT_SIZE = 24;
		const canvas = document.createElement("canvas");
		canvas.width = SIZE;
		canvas.height = SIZE;
		const ctx = canvas.getContext("2d", { willReadFrequently: true });

		function renderGlyph(char, fontFamily) {
			ctx.clearRect(0, 0, SIZE, SIZE);
			ctx.fillStyle = "#000000";
			ctx.textBaseline = "middle";
			ctx.textAlign = "center";
			ctx.font = `${FONT_SIZE}px ${fontFamily}`;
			ctx.fillText(char, SIZE / 2, SIZE / 2);
			return ctx.getImageData(0, 0, SIZE, SIZE).data;
		}

		function countOpaquePixels(data) {
			let count = 0;
			for (let i = 3; i < data.length; i += 4) {
				if (data[i] > 0) count++;
			}
			return count;
		}

		function pixelsEqual(a, b) {
			if (a.length !== b.length) return false;
			for (let i = 0; i < a.length; i++) {
				if (a[i] !== b[i]) return false;
			}
			return true;
		}

		function isIgnoredCodePoint(cp) {
			// Skip ASCII, non-breaking space, zero-width controls, variation selectors
			if (cp <= 0x7f) return true;
			if (cp === 0x00a0) return true;
			if (cp >= 0x200b && cp <= 0x200f) return true;
			if (cp >= 0xfe00 && cp <= 0xfe0f) return true;
			if (cp >= 0xe0100 && cp <= 0xe01ef) return true;
			return false;
		}

		function isElementVisible(el) {
			if (!el) return false;
			const style = window.getComputedStyle(el);
			if (
				style.display === "none" ||
				style.visibility === "hidden" ||
				parseFloat(style.opacity || "1") === 0
			) {
				return false;
			}
			const rect = el.getBoundingClientRect();
			return rect.width > 0 && rect.height > 0;
		}

		const notdefCache = new Map();
		function getNotdefBitmaps(fontFamily) {
			if (!notdefCache.has(fontFamily)) {
				const refs = ["\uFFFF", "\u{10FFFE}", "\u0378"].map((ch) =>
					renderGlyph(ch, fontFamily)
				);
				notdefCache.set(fontFamily, refs);
			}
			return notdefCache.get(fontFamily);
		}

		const tofuFailures = [];
		const svgFailures = [];
		let checkedNonAsciiCount = 0;
		let checkedSvgCount = 0;

		for (const selector of chromeSelectors) {
			const roots = document.querySelectorAll(selector);
			for (const root of roots) {
				if (!isElementVisible(root)) continue;

				// 1. Audit visible text nodes for non-ASCII .notdef tofu glyphs
				const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
				let node;
				while ((node = walker.nextNode())) {
					const text = node.nodeValue;
					if (!text || !text.trim()) continue;
					const parent = node.parentElement;
					if (!isElementVisible(parent)) continue;

					const fontFamily = window.getComputedStyle(parent).fontFamily;
					const notdefRefs = getNotdefBitmaps(fontFamily);

					for (const char of Array.from(text)) {
						const cp = char.codePointAt(0);
						if (isIgnoredCodePoint(cp)) continue;
						checkedNonAsciiCount++;

						const rendered = renderGlyph(char, fontFamily);
						const paintedPixels = countOpaquePixels(rendered);
						const matchesNotdef = notdefRefs.some(
							(ref) => countOpaquePixels(ref) > 0 && pixelsEqual(rendered, ref)
						);

						if (paintedPixels === 0 || matchesNotdef) {
							tofuFailures.push({
								selector,
								char,
								codePoint: "U+" + cp.toString(16).toUpperCase().padStart(4, "0"),
								fontFamily,
								reason: paintedPixels === 0 ? "blank-glyph" : "matches-notdef",
							});
						}
					}
				}

				// 2. Audit visible SVG icons for non-zero dimensions
				const svgs = root.querySelectorAll("svg");
				for (const svg of svgs) {
					if (!isElementVisible(svg)) continue;
					checkedSvgCount++;
					const rect = svg.getBoundingClientRect();
					if (rect.width < 10 || rect.height < 10) {
						svgFailures.push({
							selector,
							width: rect.width,
							height: rect.height,
							className: svg.getAttribute("class") || "",
						});
					}
				}
			}
		}

		return {
			tofuFailures,
			svgFailures,
			checkedNonAsciiCount,
			checkedSvgCount,
		};
	}, selectors);
}

const DEFAULT_MOBILE_OVERLAY_SELECTORS = [
	".tc-drop-down",
	".tc-block-dropdown",
	".mn-bottom-sheet",
	".mn-mobile-bottombar",
	".mn-mobile-editor-bar",
];

async function collectMobileLayoutReport(page, options = {}) {
	const {
		overlaySelectors = DEFAULT_MOBILE_OVERLAY_SELECTORS,
		hitTestSelectors = [],
		checkTouchTargets = false,
		checkZIndex = false,
		tolerancePx = 1,
	} = options;
	const viewport = page.viewportSize();
	const expectedVw = viewport ? viewport.width : null;

	return page.evaluate(
		({ overlaySels, hitSels, shouldCheckTouch, shouldCheckZIndex, tol, expVw }) => {
			const vw = expVw || window.innerWidth;
			const innerWidth = window.innerWidth;
			const vh = window.innerHeight;
			const scrollWidth = document.documentElement.scrollWidth;

			function isVisible(el) {
				if (!el) return false;
				const st = window.getComputedStyle(el);
				if (
					st.display === "none" ||
					st.visibility === "hidden" ||
					parseFloat(st.opacity || "1") <= 0.05
				) {
					return false;
				}
				const rect = el.getBoundingClientRect();
				return rect.width > 0 && rect.height > 0;
			}

			const boundsViolations = [];
			for (const sel of overlaySels) {
				for (const el of document.querySelectorAll(sel)) {
					if (!isVisible(el)) continue;
					const rect = el.getBoundingClientRect();
					// Skip elements intentionally scrolled completely offscreen vertically
					if (rect.bottom < 0 || rect.top > vh) continue;
					if (rect.left < -tol || rect.right > vw + tol) {
						boundsViolations.push({
							selector: sel,
							className: typeof el.className === "string" ? el.className : "",
							left: Math.round(rect.left),
							right: Math.round(rect.right),
							width: Math.round(rect.width),
							viewportWidth: vw,
						});
					}
				}
			}

			const hitTestFailures = [];
			for (const sel of hitSels) {
				const el = Array.from(document.querySelectorAll(sel)).find(isVisible);
				if (!el) {
					hitTestFailures.push({ selector: sel, reason: "not-visible" });
					continue;
				}
				const rect = el.getBoundingClientRect();
				const cx = Math.min(vw - 2, Math.max(2, Math.round(rect.left + rect.width / 2)));
				const cy = Math.min(vh - 2, Math.max(2, Math.round(rect.top + Math.min(rect.height / 2, 40))));
				const hit = document.elementFromPoint(cx, cy);
				const ok = Boolean(hit && (hit === el || el.contains(hit) || hit.contains(el)));
				if (!ok) {
					hitTestFailures.push({
						selector: sel,
						reason: "occluded",
						point: { x: cx, y: cy },
						hitTag: hit ? hit.tagName : null,
						hitClass: hit && typeof hit.className === "string" ? hit.className : "",
					});
				}
			}

			const touchFailures = [];
			if (shouldCheckTouch) {
				const controls = document.querySelectorAll(
					".mn-mobile-bottombar button, .mn-mobile-editor-bar button, .mn-topbar button"
				);
				for (const btn of controls) {
					if (!isVisible(btn)) continue;
					const rect = btn.getBoundingClientRect();
					if (rect.width < 44 || rect.height < 44) {
						touchFailures.push({
							text: (btn.textContent || btn.getAttribute("aria-label") || "").trim(),
							width: Math.round(rect.width),
							height: Math.round(rect.height),
						});
					}
				}
			}

			const zIndexViolations = [];
			if (shouldCheckZIndex) {
				const zLayers = [
					{ name: "tiddlerFrame", sel: ".mn-story-container .tc-tiddler-frame", max: 50 },
					{ name: "pillStrip", sel: ".mn-mobile-pill-strip", expected: 410 },
					{ name: "topbar", sel: ".mn-topbar", expected: 420 },
					{ name: "leftDrawer", sel: ".mn-panel-left", expected: 470 },
					{ name: "bottombar", sel: ".mn-mobile-bottombar", expected: 480 },
					{ name: "editorBar", sel: ".mn-mobile-editor-bar", expected: 490 },
					{ name: "bottomSheet", sel: ".mn-backdrop", expected: 520 },
				];
				let prevZ = -Infinity;
				let prevName = null;
				for (const layer of zLayers) {
					const el = document.querySelector(layer.sel);
					if (!el || !isVisible(el)) continue;
					const z = parseInt(window.getComputedStyle(el).zIndex, 10);
					if (Number.isNaN(z)) {
						zIndexViolations.push({ layer: layer.name, reason: "non-numeric-z-index" });
						continue;
					}
					if (typeof layer.expected === "number" && z !== layer.expected) {
						zIndexViolations.push({ layer: layer.name, expected: layer.expected, actual: z });
					}
					if (typeof layer.max === "number" && z > layer.max) {
						zIndexViolations.push({ layer: layer.name, max: layer.max, actual: z });
					}
					if (z <= prevZ) {
						zIndexViolations.push({ layer: layer.name, actual: z, previousLayer: prevName, previousZ: prevZ });
					}
					prevZ = z;
					prevName = layer.name;
				}
			}

			return {
				vw,
				innerWidth,
				vh,
				scrollWidth,
				overflowPx: Math.max(scrollWidth, innerWidth) - vw,
				boundsViolations,
				hitTestFailures,
				touchFailures,
				zIndexViolations,
			};
		},
		{
			overlaySels: overlaySelectors,
			hitSels: hitTestSelectors,
			shouldCheckTouch: checkTouchTargets,
			shouldCheckZIndex: checkZIndex,
			tol: tolerancePx,
			expVw: expectedVw,
		}
	);
}

async function assertMobileLayoutInvariants(page, expect, options = {}) {
	const report = await collectMobileLayoutReport(page, options);
	const tol = options.tolerancePx ?? 1;
	expect(
		report.innerWidth,
		`Layout viewport expanded to ${report.innerWidth}px (expected ${report.vw}px; horizontal overflow caused mobile zoom-out)`
	).toBeLessThanOrEqual(report.vw + tol);
	expect(
		report.scrollWidth,
		`Horizontal overflow (${report.overflowPx}px) at viewport ${report.vw}px`
	).toBeLessThanOrEqual(report.vw + tol);
	expect(
		report.boundsViolations,
		`Visible overlays clipped outside [0, ${report.vw}px]`
	).toEqual([]);
	if (options.hitTestSelectors && options.hitTestSelectors.length > 0) {
		expect(
			report.hitTestFailures,
			"Expected visible mobile overlays/bars to be hit-testable"
		).toEqual([]);
	}
	if (options.checkTouchTargets) {
		expect(
			report.touchFailures,
			"Primary mobile controls must meet >= 44x44px touch targets"
		).toEqual([]);
	}
	if (options.checkZIndex) {
		expect(
			report.zIndexViolations,
			"Mobile chrome z-index hierarchy must stay strictly ordered"
		).toEqual([]);
	}
	return report;
}

module.exports = {
	SLIPSTREAM_LAYOUT,
	STANDARD_LAYOUT,
	LIGHT_PALETTE,
	DARK_PALETTE,
	DEFAULT_CHROME_SELECTORS,
	DEFAULT_MOBILE_OVERLAY_SELECTORS,
	waitForTwoFrames,
	waitForSlipstreamReady,
	setLayout,
	switchLayoutViaShortcut,
	setPalette,
	openTiddler,
	closeTiddler,
	getActiveTiddler,
	auditNotdefGlyphs,
	collectMobileLayoutReport,
	assertMobileLayoutInvariants,
};
