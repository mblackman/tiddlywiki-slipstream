"use strict";

const { test, expect } = require("@playwright/test");
const {
	SLIPSTREAM_LAYOUT,
	STANDARD_LAYOUT,
	waitForSlipstreamReady,
	waitForTwoFrames,
	switchLayoutViaShortcut,
	openTiddler,
	closeTiddler,
	getActiveTiddler,
	auditNotdefGlyphs,
} = require("./helpers/wiki");

test.describe("Slipstream Desktop 1440px Workspace", () => {
	test.beforeEach(async ({ page }, testInfo) => {
		test.skip(testInfo.project.name !== "desktop-chromium", "Desktop-only suite");
		await page.goto("/");
		await waitForSlipstreamReady(page);
	});

	test("3-column layout invariants, centered column width stability, and z-index layering", async ({ page }) => {
		const shell = page.locator(".mn-app-shell");
		await expect(shell).toHaveClass(/mn-is-desktop/);
		await expect(page.locator(".mn-panel-left")).toBeVisible();
		await expect(page.locator(".mn-story-container")).toBeVisible();
		await expect(page.locator(".mn-panel-right")).toBeVisible();

		// Zero horizontal overflow
		const overflow = await page.evaluate(() => ({
			scrollWidth: document.documentElement.scrollWidth,
			innerWidth: window.innerWidth,
		}));
		expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);

		// Standard reading width on Welcome to Slipstream
		await openTiddler(page, "Welcome to Slipstream");
		const visibleFrame = page.locator('.tc-tiddler-frame[data-tiddler-title="Welcome to Slipstream"]');
		await expect(visibleFrame).toBeVisible();
		const initialBox = await visibleFrame.boundingBox();
		expect(initialBox).not.toBeNull();
		expect(initialBox.width).toBeLessThanOrEqual(840 + 2);
		expect(initialBox.width).toBeGreaterThan(500);

		// Toggle LeftNav and RightInspector closed -> reading column width stays stable (Invariant 4)
		await page.locator('button[aria-label="Toggle Navigation"]').click();
		await waitForTwoFrames(page);
		await expect(shell).toHaveClass(/mn-left-collapsed/);

		const afterLeftCollapseBox = await visibleFrame.boundingBox();
		expect(afterLeftCollapseBox.width).toBeLessThanOrEqual(840 + 2);
		expect(Math.abs(afterLeftCollapseBox.width - initialBox.width)).toBeLessThanOrEqual(8);

		await page.locator('button[aria-label="Toggle Context Inspector"]').click();
		await waitForTwoFrames(page);
		await expect(shell).toHaveClass(/mn-right-collapsed/);

		const afterBothCollapseBox = await visibleFrame.boundingBox();
		expect(afterBothCollapseBox.width).toBeLessThanOrEqual(840 + 2);
		expect(Math.abs(afterBothCollapseBox.width - afterLeftCollapseBox.width)).toBeLessThanOrEqual(2);

		// Verify centered alignment when both sidebars are collapsed
		const viewportCenter = 1440 / 2;
		const frameCenter = afterBothCollapseBox.x + afterBothCollapseBox.width / 2;
		expect(Math.abs(frameCenter - viewportCenter)).toBeLessThanOrEqual(24);

		// Wide note (Knowledge Base) expands beyond standard reading width up to 1120px when horizontal room is available
		await openTiddler(page, "Knowledge Base");
		const wideFrame = page.locator('.tc-tiddler-frame[data-tiddler-title="Knowledge Base"]');
		await expect(wideFrame).toBeVisible();
		const wideBox = await wideFrame.boundingBox();
		expect(wideBox).not.toBeNull();
		expect(wideBox.width).toBeLessThanOrEqual(1120 + 2);
		expect(wideBox.width).toBeGreaterThan(afterBothCollapseBox.width);

		// Restore panels
		await page.locator('button[aria-label="Toggle Navigation"]').click();
		await page.locator('button[aria-label="Toggle Context Inspector"]').click();
		await waitForTwoFrames(page);

		// Desktop z-index layering: tiddler frame (1) < topbar (420) < search backdrop (440) < search dropdown (460)
		await page.keyboard.press("Control+k");
		await page.locator(".mn-search-dropdown").waitFor({ state: "visible", timeout: 5_000 });
		const layers = await page.evaluate(() => {
			const z = (sel) => {
				const el = document.querySelector(sel);
				if (!el) return NaN;
				return parseInt(window.getComputedStyle(el).zIndex, 10);
			};
			return {
				tiddlerFrame: z(".mn-story-container .tc-tiddler-frame"),
				topbar: z(".mn-topbar"),
				searchBackdrop: z(".mn-search-backdrop"),
				searchDropdown: z(".mn-search-dropdown"),
			};
		});
		expect(layers.tiddlerFrame).toBe(1);
		expect(layers.topbar).toBe(420);
		expect(layers.searchBackdrop).toBe(440);
		expect(layers.searchDropdown).toBe(460);
		expect(layers.tiddlerFrame).toBeLessThan(layers.topbar);
		expect(layers.topbar).toBeLessThan(layers.searchBackdrop);
		expect(layers.searchBackdrop).toBeLessThan(layers.searchDropdown);
	});

	test("Quick Switcher keyboard navigation opens and navigates to note", async ({ page }) => {
		await page.keyboard.press("Control+k");
		const searchInput = page.locator(".mn-search-input");
		await expect(searchInput).toBeFocused();
		await expect(page.locator(".mn-search-dropdown")).toBeVisible();

		await searchInput.fill("Writing");
		await waitForTwoFrames(page);
		await page.keyboard.press("Enter");

		await page.waitForFunction(
			() => {
				const history = window.$tw.wiki.getTiddler("$:/HistoryList");
				return (
					history &&
					history.fields["current-tiddler"] === "Writing & Typography"
				);
			},
			null,
			{ timeout: 5_000 }
		);
		expect(await getActiveTiddler(page)).toBe("Writing & Typography");
	});

	test("Wave 3: Command Palette (> / >[filter]), UI Primitives v2, History Back/Forward, Zen Mode & Shortcut Modal", async ({ page }) => {
		// 1. UI Primitives v2 showcase renders callout, collapse, stat-row, and tabs cleanly
		await openTiddler(page, "Slipstream UI Primitives");
		await expect(page.locator(".mn-callout").first()).toBeVisible();
		await expect(page.locator(".mn-collapse").first()).toBeVisible();
		await expect(page.locator(".mn-stat-row").first()).toBeVisible();
		await expect(page.locator(".mn-tabs").first()).toBeVisible();

		// 2. Back / Forward navigation history controls
		await openTiddler(page, "Knowledge Base");
		const backBtn = page.locator('button[aria-label="Navigate back"]');
		await expect(backBtn).toBeEnabled();
		await backBtn.click();
		await waitForTwoFrames(page);
		expect(await getActiveTiddler(page)).toBe("Slipstream UI Primitives");

		const forwardBtn = page.locator('button[aria-label="Navigate forward"]');
		await expect(forwardBtn).toBeEnabled();
		await forwardBtn.click();
		await waitForTwoFrames(page);
		expect(await getActiveTiddler(page)).toBe("Knowledge Base");

		// 3. Command Palette (`> `) vs preserved Filter Mode (`>[tag[Wide]]`)
		await page.keyboard.press("Control+k");
		const searchInput = page.locator(".mn-search-input");
		await expect(searchInput).toBeFocused();
		await searchInput.fill("> zen");
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-command-row").first()).toBeVisible();

		await searchInput.fill(">[tag[Wide]]");
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-command-row")).toHaveCount(0);
		await expect(page.locator(".mn-search-result-item", { hasText: /Knowledge Base|Index/ }).first()).toBeVisible();
		await page.keyboard.press("Escape");
		await waitForTwoFrames(page);

		// 4. Zen Mode (`Alt+Shift+F` -> `.mn-zen-mode` + `.mn-zen-exit-pill` at z-index 430 -> `Escape` exits)
		await page.evaluate(() => {
			window.$tw.wiki.addTiddler({ title: "$:/state/slipstream/zen-mode", text: "yes" });
		});
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-app-shell")).toHaveClass(/mn-zen-mode/);
		await expect(page.locator(".mn-topbar")).toBeHidden();
		await expect(page.locator(".mn-panel-left")).toBeHidden();
		await expect(page.locator(".mn-panel-right")).toBeHidden();
		const zenStoryBox = await page.locator(".mn-story-container").boundingBox();
		const zenFrameBox = await page.locator('.tc-tiddler-frame[data-tiddler-title="Knowledge Base"]').boundingBox();
		expect(zenStoryBox).not.toBeNull();
		expect(zenFrameBox).not.toBeNull();
		expect(zenStoryBox.width).toBeGreaterThanOrEqual(1000);
		expect(zenFrameBox.width).toBeGreaterThanOrEqual(600);
		expect(Math.abs((zenFrameBox.x + zenFrameBox.width / 2) - (zenStoryBox.x + zenStoryBox.width / 2))).toBeLessThanOrEqual(2);
		const exitPill = page.locator(".mn-zen-exit-pill");
		await expect(exitPill).toBeVisible();
		const zenZ = await exitPill.evaluate((el) => parseInt(window.getComputedStyle(el).zIndex, 10));
		expect(zenZ).toBe(430);
		await exitPill.click();
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-app-shell")).not.toHaveClass(/mn-zen-mode/);

		// 5. Keyboard Shortcut Modal (`?` opens dialog at z-index 520, Escape closes)
		await page.keyboard.press("?");
		const modal = page.locator(".mn-shortcut-modal");
		await expect(modal).toBeVisible();
		const modalZ = await modal.evaluate((el) => parseInt(window.getComputedStyle(el).zIndex, 10));
		expect(modalZ).toBe(520);
		await page.keyboard.press("Escape");
		await expect(modal).toBeHidden();
	});

	test("Wave 5 desktop: Split View (< 1200px collapse), Desktop Tab Bar (auto), and Hover Link Preview", async ({ page }) => {
		await openTiddler(page, "Welcome to Slipstream");
		await openTiddler(page, "Knowledge Base");

		// 1. Desktop Tab Bar auto-appears when LeftNav is collapsed and does not overlap TopBar
		await expect(page.locator(".mn-desktop-tabbar")).toHaveCount(0);
		await page.locator('button[aria-label="Toggle Navigation"]').click();
		await waitForTwoFrames(page);
		const tabbar = page.locator(".mn-desktop-tabbar");
		await expect(tabbar).toBeVisible();
		const topbarBox = await page.locator(".mn-topbar").boundingBox();
		const tabbarBox = await tabbar.boundingBox();
		expect(tabbarBox.y).toBeGreaterThanOrEqual(topbarBox.y + topbarBox.height - 2);

		// 2. Hover Link Preview Popover renders at z-index 465 with Split View button
		await page.evaluate(() => {
			window.$tw.wiki.addTiddler({ title: "$:/temp/volatile/slipstream/hover-preview", text: "Writing & Typography" });
		});
		await waitForTwoFrames(page);
		const popover = page.locator(".mn-link-preview-popover");
		await expect(popover).toBeVisible();
		const previewZ = await popover.evaluate((el) => parseInt(window.getComputedStyle(el).zIndex, 10));
		expect(previewZ).toBe(465);

		// Click Split View button in popover to open secondary pane
		await popover.locator('button[aria-label*="Split"], button[title*="Split"]').first().click();
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-app-shell")).toHaveClass(/mn-split-active/);
		await expect(page.locator(".mn-split-pane")).toBeVisible();

		// 3. Split View collapses cleanly below 1200px viewport width
		await page.setViewportSize({ width: 1100, height: 900 });
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-split-pane")).toBeHidden();

		// Restore desktop viewport and close split pane
		await page.setViewportSize({ width: 1440, height: 900 });
		await waitForTwoFrames(page);
		await page.evaluate(() => {
			window.$tw.wiki.deleteTiddler("$:/state/slipstream/split-open");
			window.$tw.wiki.deleteTiddler("$:/state/slipstream/split-tiddler");
			window.$tw.wiki.deleteTiddler("$:/state/slipstream/split-picker");
			window.$tw.wiki.deleteTiddler("$:/temp/volatile/slipstream/hover-preview");
		});
	});

	test("Split View UX overhaul: Note Picker, flush header alignment, zero overflow at 1200px, and title editing", async ({ page }) => {
		await openTiddler(page, "Welcome to Slipstream");
		await openTiddler(page, "Knowledge Base");

		// 1. Clicking Split toggle opens built-in Note Picker (not duplicate note) and auto-collapses Right Inspector at 1440px
		await page.locator(".mn-split-toggle-btn").click();
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-app-shell")).toHaveClass(/mn-split-active/);
		await expect(page.locator(".mn-app-shell")).toHaveClass(/mn-right-collapsed/);
		await expect(page.locator(".mn-split-picker")).toBeVisible();

		// 2. Pick a note from the inline picker
		await page.locator(".mn-split-picker-item").first().click();
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-split-title-switcher")).toBeVisible();

		// 3. Verify primary pinned bar does NOT overlap split resizer/pane, headers align flush vertically, and split body is stacked below header
		const pinnedBox = await page.locator(".mn-pinned-tiddler-bar").boundingBox();
		const resizerBox = await page.locator(".mn-split-resizer").boundingBox();
		const splitHeaderBox = await page.locator(".mn-split-pane-header").boundingBox();
		const splitBodyBox = await page.locator(".mn-split-pane-body").boundingBox();
		expect(pinnedBox.x + pinnedBox.width).toBeLessThanOrEqual(resizerBox.x + 1);
		expect(Math.abs(pinnedBox.y - splitHeaderBox.y)).toBeLessThanOrEqual(2);
		expect(splitBodyBox.y).toBeGreaterThanOrEqual(splitHeaderBox.y + splitHeaderBox.height - 1);
		expect(Math.abs(splitBodyBox.x - splitHeaderBox.x)).toBeLessThanOrEqual(2);
		await expect(page.locator('.mn-split-pane-body .tc-tiddler-frame[data-tiddler-title="$:/core/ui/ViewTemplate"]')).toHaveCount(0);

		// 4. Zero horizontal overflow at 1200px
		await page.setViewportSize({ width: 1200, height: 900 });
		await waitForTwoFrames(page);
		const overflow1200 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		expect(overflow1200).toBeLessThanOrEqual(1);

		// Restore 1440px and verify Edit mode exposes draft.title input
		await page.setViewportSize({ width: 1440, height: 900 });
		await waitForTwoFrames(page);
		await page.locator('.mn-split-pane button[aria-label="Edit note in split pane"]').click();
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-split-title-input")).toBeVisible();

		// Cancel draft and close split pane -> Right Inspector restores
		await page.locator('.mn-split-pane button[aria-label="Discard changes"]').click();
		await waitForTwoFrames(page);
		await page.locator(".mn-split-close-btn").click();
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-app-shell")).not.toHaveClass(/mn-split-active/);
		await expect(page.locator(".mn-app-shell")).toHaveClass(/mn-right-open/);
	});
});

test.describe("Slipstream Mobile 390px Workspace", () => {
	test.beforeEach(async ({ page }, testInfo) => {
		test.skip(testInfo.project.name !== "mobile-chromium", "Mobile-only suite");
		await page.goto("/");
		await waitForSlipstreamReady(page);
	});

	test("single-tiddler mode, >= 44px touch targets, zero overflow, and z-index layering", async ({ page }) => {
		const shell = page.locator(".mn-app-shell");
		await expect(shell).toHaveClass(/mn-is-mobile/);
		await expect(page.locator(".mn-mobile-bottombar")).toBeVisible();
		await expect(page.locator(".mn-panel-right")).toBeHidden();

		// Single-tiddler mode: only 1 visible .tc-tiddler-frame
		const visibleFrameCount = await page.evaluate(() => {
			return Array.from(document.querySelectorAll(".tc-tiddler-frame")).filter(
				(el) => window.getComputedStyle(el).display !== "none"
			).length;
		});
		expect(visibleFrameCount).toBe(1);

		// Touch targets >= 44px on mobile bottombar and topbar controls
		const touchAudit = await page.evaluate(() => {
			const failures = [];
			const bottomButtons = Array.from(
				document.querySelectorAll(".mn-mobile-bottombar button")
			);
			for (const btn of bottomButtons) {
				const style = window.getComputedStyle(btn);
				if (style.display === "none" || style.visibility === "hidden") continue;
				const rect = btn.getBoundingClientRect();
				if (rect.width < 44 || rect.height < 44) {
					failures.push({
						zone: "bottombar",
						text: (btn.textContent || btn.getAttribute("aria-label") || "").trim(),
						width: Math.round(rect.width),
						height: Math.round(rect.height),
					});
				}
			}

			const topButtons = Array.from(document.querySelectorAll(".mn-topbar button"));
			for (const btn of topButtons) {
				const style = window.getComputedStyle(btn);
				if (style.display === "none" || style.visibility === "hidden") continue;
				const rect = btn.getBoundingClientRect();
				if (rect.width === 0 && rect.height === 0) continue;
				if (rect.width < 44 || rect.height < 44) {
					failures.push({
						zone: "topbar",
						text: (btn.textContent || btn.getAttribute("aria-label") || "").trim(),
						width: Math.round(rect.width),
						height: Math.round(rect.height),
					});
				}
			}

			return { bottomCount: bottomButtons.length, failures };
		});
		expect(touchAudit.bottomCount).toBeGreaterThanOrEqual(3);
		expect(touchAudit.failures).toEqual([]);

		// Zero horizontal overflow across key demo tiddlers
		for (const title of [
			"Welcome to Slipstream",
			"Knowledge Base",
			"Slipstream UI Primitives",
		]) {
			await openTiddler(page, title);
			const overflow = await page.evaluate(() => ({
				scrollWidth: document.documentElement.scrollWidth,
				innerWidth: window.innerWidth,
			}));
			expect(overflow.scrollWidth, `Overflow on ${title}`).toBeLessThanOrEqual(
				overflow.innerWidth
			);
		}

		// Ensure pill strip is mounted (multiple tiddlers are now open)
		await expect(page.locator(".mn-mobile-pill-strip")).toBeVisible();

		// Open left drawer to inspect its z-index (470), then close it
		await page.locator('button[aria-label="Toggle Navigation"]').click();
		await waitForTwoFrames(page);
		const drawerZ = await page.evaluate(() => {
			const el = document.querySelector(".mn-panel-left");
			return el ? parseInt(window.getComputedStyle(el).zIndex, 10) : NaN;
		});
		await page.locator(".mn-mobile-drawer-backdrop").click({ force: true });
		await waitForTwoFrames(page);

		// Open More bottom sheet (z-index: 520) and verify stacking + elementFromPoint
		await page.locator(".mn-mobile-bottombar button", { hasText: "More" }).click();
		await page.locator(".mn-bottom-sheet").waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);

		const layers = await page.evaluate((leftDrawerZ) => {
			const z = (sel) => {
				const el = document.querySelector(sel);
				if (!el) return NaN;
				return parseInt(window.getComputedStyle(el).zIndex, 10);
			};
			const sheetBox = document.querySelector(".mn-bottom-sheet").getBoundingClientRect();
			const hitEl = document.elementFromPoint(
				Math.round(sheetBox.left + sheetBox.width / 2),
				Math.round(sheetBox.top + Math.min(80, sheetBox.height / 2))
			);
			return {
				tiddlerFrame: z(".mn-story-container .tc-tiddler-frame"),
				pillStrip: z(".mn-mobile-pill-strip"),
				topbar: z(".mn-topbar"),
				leftDrawer: leftDrawerZ,
				bottombar: z(".mn-mobile-bottombar"),
				bottomSheet: z(".mn-backdrop"),
				hitInsideSheet: Boolean(hitEl && hitEl.closest(".mn-bottom-sheet")),
			};
		}, drawerZ);

		expect(layers.tiddlerFrame).toBe(1);
		expect(layers.pillStrip).toBe(410);
		expect(layers.topbar).toBe(420);
		expect(layers.leftDrawer).toBe(470);
		expect(layers.bottombar).toBe(480);
		expect(layers.bottomSheet).toBe(520);
		expect(layers.tiddlerFrame).toBeLessThan(layers.pillStrip);
		expect(layers.pillStrip).toBeLessThan(layers.topbar);
		expect(layers.topbar).toBeLessThan(layers.leftDrawer);
		expect(layers.leftDrawer).toBeLessThan(layers.bottombar);
		expect(layers.bottombar).toBeLessThan(layers.bottomSheet);
		expect(layers.hitInsideSheet).toBe(true);

		// Dismiss More sheet and open Context sheet
		await page.locator('button[aria-label="Close options sheet"]').first().click();
		await page.locator(".mn-bottom-sheet").waitFor({ state: "hidden", timeout: 5_000 });

		await page.locator(".mn-mobile-bottombar button", { hasText: "Context" }).click();
		await page.locator(".mn-sheet-context").waitFor({ state: "visible", timeout: 5_000 });
		await expect(page.locator('.mn-sheet-context [role="tablist"]')).toBeVisible();
	});

	test("Wave 4 mobile UX: exclusive sheets, thumb-zone search sheet, pill-strip active close, and editor bar z-index 490", async ({ page }) => {
		// 1. Thumb-zone Mobile Search Sheet opens with single #mn-search-results-listbox
		await page.locator(".mn-mobile-bottombar button", { hasText: "Search" }).click();
		const searchSheet = page.locator("#mn-mobile-search-sheet");
		await expect(searchSheet).toBeVisible();
		await expect(page.locator(".mn-topbar-mobile-search")).toHaveCount(0);
		await expect(page.locator("#mn-mobile-search-sheet .mn-mobile-search-input")).toBeVisible();

		// 2. Exclusive sheet coordinator: opening More closes Search sheet
		await page.locator("#mn-mobile-search-sheet button[aria-label='Close search sheet']").click();
		await expect(searchSheet).toBeHidden();

		await page.locator(".mn-mobile-bottombar button", { hasText: "More" }).click();
		await expect(page.locator(".mn-bottom-sheet")).toBeVisible();
		await page.locator('button[aria-label="Close options sheet"]').first().click();
		await expect(page.locator(".mn-bottom-sheet")).toBeHidden();

		// 3. MobilePillStrip auto-hides with 1 tiddler, appears with 2+ tiddlers with active-only close button
		await page.evaluate(() => {
			window.$tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Welcome to Slipstream"] });
			window.$tw.wiki.addTiddler({ title: "$:/HistoryList", "current-tiddler": "Welcome to Slipstream" });
		});
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-mobile-pill-strip")).toHaveCount(0);

		await openTiddler(page, "Knowledge Base");
		await expect(page.locator(".mn-mobile-pill-strip")).toBeVisible();
		await expect(page.locator(".mn-mobile-pill-strip .mn-mobile-tab-close")).toHaveCount(1);

		// 4. Draft mode renders MobileEditorBar at z-index 490
		await page.locator(".mn-mobile-bottombar button", { hasText: "Edit" }).click();
		await waitForTwoFrames(page);
		const editorBar = page.locator(".mn-mobile-editor-bar");
		await expect(editorBar).toHaveCount(1);
		const editorZ = await editorBar.evaluate((el) => parseInt(window.getComputedStyle(el).zIndex, 10));
		expect(editorZ).toBe(490);
	});
});

test.describe("Cross-Viewport Audits (Zero-Bleed, Glyphs, Reduced Motion)", () => {
	test.beforeEach(async ({ page }) => {
		await page.goto("/");
		await waitForSlipstreamReady(page);
	});

	test("live Ctrl+Shift+L layout switching to Standard and back leaves zero CSS bleed", async ({ page }) => {
		// Switch to Standard TW5 layout via Ctrl+Shift+L
		await switchLayoutViaShortcut(page, "Standard", STANDARD_LAYOUT);

		const standardState = await page.evaluate(() => {
			const htmlStyle = window.getComputedStyle(document.documentElement);
			const storyRiver = document.querySelector(".tc-story-river");
			const storyRiverDisplay = storyRiver
				? window.getComputedStyle(storyRiver).display
				: null;
			const mnElements = document.querySelectorAll(".mn-app-shell, .mn-topbar, .mn-mobile-bottombar").length;
			return {
				mnElements,
				storyRiverDisplay,
				htmlMnAccent: htmlStyle.getPropertyValue("--mn-accent").trim(),
				htmlColorScheme: htmlStyle.colorScheme,
				hasCoreContainer: Boolean(document.querySelector(".tc-page-container")),
			};
		});

		expect(standardState.mnElements).toBe(0);
		expect(standardState.hasCoreContainer).toBe(true);
		expect(standardState.storyRiverDisplay).not.toBe("flex");
		expect(standardState.htmlMnAccent).toBe("");
		expect(standardState.htmlColorScheme).not.toBe("light dark");

		// Switch back to Slipstream via Ctrl+Shift+L
		await switchLayoutViaShortcut(page, "Slipstream", SLIPSTREAM_LAYOUT);
		await expect(page.locator(".mn-app-shell")).toBeVisible();
		await expect(page.locator(".mn-topbar")).toBeVisible();
	});

	test("offscreen canvas .notdef tofu glyph audit reports 0 missing glyphs in UI chrome", async ({ page }) => {
		const report = await auditNotdefGlyphs(page);
		expect(report.checkedSvgCount).toBeGreaterThan(0);
		expect(report.tofuFailures).toEqual([]);
		expect(report.svgFailures).toEqual([]);
	});

	test("prefers-reduced-motion: reduce closing a tiddler does not blank the story river (J1)", async ({ page }) => {
		await page.emulateMedia({ reducedMotion: "reduce" });
		await openTiddler(page, "Welcome to Slipstream");
		await openTiddler(page, "Knowledge Base");

		// Close the currently active tiddler
		await closeTiddler(page, "Knowledge Base");

		// Wait briefly for fade.js synchronous removal and verify story river is not blank
		await page.waitForFunction(
			() => {
				const frames = Array.from(document.querySelectorAll(".tc-tiddler-frame"));
				const kbExists = frames.some(
					(el) => el.getAttribute("data-tiddler-title") === "Knowledge Base"
				);
				if (kbExists) return false;
				return frames.some((el) => {
					const style = window.getComputedStyle(el);
					return (
						style.display !== "none" &&
						parseFloat(style.opacity || "1") > 0.5 &&
						(el.textContent || "").trim().length > 0
					);
				});
			},
			null,
			{ timeout: 5_000 }
		);

		const visibleFrames = await page.evaluate(() => {
			return Array.from(document.querySelectorAll(".tc-tiddler-frame"))
				.filter((el) => {
					const style = window.getComputedStyle(el);
					return style.display !== "none" && parseFloat(style.opacity || "1") > 0.5;
				})
				.map((el) => el.getAttribute("data-tiddler-title"));
		});
		expect(visibleFrames.length).toBeGreaterThanOrEqual(1);
		expect(visibleFrames).not.toContain("Knowledge Base");
	});
});
