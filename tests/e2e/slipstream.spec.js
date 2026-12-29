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
	assertMobileLayoutInvariants,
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
			window.$tw.wiki.addTiddler({ title: "$:/temp/slipstream/zen-mode", text: "yes" });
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

	test("Wave 5 desktop: Split View (1024px Side-Peek & < 1024px collapse), Desktop Tab Bar (auto), and Hover Link Preview", async ({ page }) => {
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

		// 2. Real pointer Hover Link Preview on actual a.tc-tiddlylink-resolves inside reading body (R-7)
		await openTiddler(page, "Welcome to Slipstream");
		const readingLink = page
			.locator('.tc-tiddler-frame[data-tiddler-title="Welcome to Slipstream"] .tc-tiddler-body a.tc-tiddlylink-resolves', {
				hasText: "Writing & Typography",
			})
			.first();
		await expect(readingLink).toBeVisible();
		await readingLink.hover();

		const popover = page.locator(".mn-link-preview-popover");
		await expect(popover).toBeVisible({ timeout: 3_000 });
		await expect(popover).toHaveAttribute("data-preview-tiddler", "Writing & Typography");
		await expect(popover).toContainText("Writing");
		const previewZ = await popover.evaluate((el) => parseInt(window.getComputedStyle(el).zIndex, 10));
		expect(previewZ).toBe(465);

		// Click Split View button in popover to open secondary pane
		await popover.locator('button[aria-label*="Split"], button[title*="Split"]').first().click();
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-app-shell")).toHaveClass(/mn-split-active/);
		await expect(page.locator(".mn-split-pane")).toBeVisible();

		// 3. Split View becomes Side-Peek Drawer at 1100px (1024px-1199px) and collapses cleanly below 1024px (R-5)
		await page.setViewportSize({ width: 1100, height: 900 });
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-split-pane")).toBeVisible();
		const peekPosition = await page.locator(".mn-split-pane").evaluate((el) => window.getComputedStyle(el).position);
		expect(peekPosition).toBe("fixed");

		await page.setViewportSize({ width: 1000, height: 900 });
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-split-pane")).toBeHidden();

		// Restore desktop viewport and close split pane
		await page.setViewportSize({ width: 1440, height: 900 });
		await waitForTwoFrames(page);
		await page.evaluate(() => {
			window.$tw.wiki.deleteTiddler("$:/state/slipstream/split-open");
			window.$tw.wiki.deleteTiddler("$:/state/slipstream/split-tiddler");
			window.$tw.wiki.deleteTiddler("$:/temp/slipstream/split-picker");
			window.$tw.wiki.deleteTiddler("$:/temp/slipstream/active-pane");
			window.$tw.wiki.deleteTiddler("$:/temp/volatile/slipstream/hover-preview");
		});
		await waitForTwoFrames(page);

		// 4. Hovering a link inside .tc-tiddler-edit-frame MUST NOT open .mn-link-preview-popover (R-7)
		await page.locator('.mn-pinned-tiddler-bar button[aria-label="Edit this tiddler"]').first().click();
		await page.locator(".tc-tiddler-edit-frame").first().waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);

		await page.evaluate(() => {
			const editFrame = document.querySelector(".tc-tiddler-edit-frame");
			if (!editFrame) return;
			const probeLink = document.createElement("a");
			probeLink.className = "tc-tiddlylink tc-tiddlylink-resolves test-edit-frame-hover-link";
			probeLink.href = "#Knowledge%20Base";
			probeLink.textContent = "Knowledge Base";
			editFrame.appendChild(probeLink);
		});
		const editLink = page.locator(".tc-tiddler-edit-frame a.test-edit-frame-hover-link");
		await expect(editLink).toBeVisible();
		await editLink.hover();
		await page.waitForTimeout(550);
		await expect(page.locator(".mn-link-preview-popover")).toHaveCount(0);

		// Cancel draft cleanly via native EditTemplate cancel button
		await page.locator('.tc-tiddler-edit-frame button[aria-label="Discard changes to this tiddler"]').first().click();
		await waitForTwoFrames(page);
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

		// Restore 1440px and verify Edit mode exposes native EditTemplate title input (no duplicate .mn-split-title-input)
		await page.setViewportSize({ width: 1440, height: 900 });
		await waitForTwoFrames(page);
		await page.locator('.mn-split-pane button[aria-label="Edit note in split pane"]').click();
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-split-title-input")).toHaveCount(0);
		await expect(page.locator(".mn-split-pane .mn-split-draft-badge")).toBeVisible();
		await expect(page.locator(".mn-split-pane input.tc-titlebar")).toBeVisible();

		// Cancel draft and close split pane -> Right Inspector restores
		await page.locator('.mn-split-pane button[aria-label="Discard changes"]').click();
		await waitForTwoFrames(page);
		await page.locator(".mn-split-close-btn").click();
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-app-shell")).not.toHaveClass(/mn-split-active/);
		await expect(page.locator(".mn-app-shell")).toHaveClass(/mn-right-open/);
	});

	test("desktop text editor resize updates whole edit area and persists across click and typing", async ({ page }) => {
		// Create a fresh short note so the editor starts compact and its resize handle is in-viewport
		await page.locator(".mn-topbar-new-btn").click();
		await waitForTwoFrames(page);

		const iframe = page.locator(".mn-story-container .tc-tiddler-edit-frame iframe.tc-edit-texteditor-body").first();
		await expect(iframe).toBeVisible();
		const innerTextarea = page.frameLocator(".mn-story-container .tc-tiddler-edit-frame iframe.tc-edit-texteditor-body").first().locator("textarea");
		await expect(innerTextarea).toBeVisible();

		// Inner textarea should only allow vertical resizing (never horizontal shrink inside iframe)
		const resizeValue = await innerTextarea.evaluate((el) => getComputedStyle(el).resize);
		expect(resizeValue).toBe("vertical");

		// Measure initial bounding boxes of iframe and inner textarea
		const initialIframeBox = await iframe.boundingBox();
		const initialTextareaBox = await innerTextarea.boundingBox();
		expect(initialIframeBox).not.toBeNull();
		expect(initialTextareaBox).not.toBeNull();

		// Drag the bottom-right resize handle of the textarea downward by +150px
		const handleX = initialTextareaBox.x + initialTextareaBox.width - 6;
		const handleY = initialTextareaBox.y + initialTextareaBox.height - 6;
		await page.mouse.move(handleX, handleY);
		await page.mouse.down();
		await page.mouse.move(handleX, handleY + 150, { steps: 15 });
		await page.mouse.up();
		await waitForTwoFrames(page);

		const tallerIframeBox = await iframe.boundingBox();
		const tallerTextareaBox = await innerTextarea.boundingBox();
		expect(tallerTextareaBox.height).toBeGreaterThan(initialTextareaBox.height + 100);
		expect(Math.abs(tallerIframeBox.height - tallerTextareaBox.height)).toBeLessThanOrEqual(4);
		expect(Math.abs(tallerIframeBox.width - tallerTextareaBox.width)).toBeLessThanOrEqual(4);

		// Clicking and typing in the textarea must preserve the user's resized height
		await innerTextarea.click();
		await page.keyboard.type("Resized editor test line");
		await waitForTwoFrames(page);

		const afterTypeIframeBox = await iframe.boundingBox();
		const afterTypeTextareaBox = await innerTextarea.boundingBox();
		expect(Math.abs(afterTypeIframeBox.height - tallerIframeBox.height)).toBeLessThanOrEqual(4);
		expect(Math.abs(afterTypeTextareaBox.height - afterTypeIframeBox.height)).toBeLessThanOrEqual(4);

		// Drag upward by -100px to shrink the editor -> both iframe and textarea shrink together
		const shrinkX = afterTypeTextareaBox.x + afterTypeTextareaBox.width - 6;
		const shrinkY = afterTypeTextareaBox.y + afterTypeTextareaBox.height - 6;
		await page.mouse.move(shrinkX, shrinkY);
		await page.mouse.down();
		await page.mouse.move(shrinkX, shrinkY - 100, { steps: 15 });
		await page.mouse.up();
		await waitForTwoFrames(page);

		const shorterIframeBox = await iframe.boundingBox();
		const shorterTextareaBox = await innerTextarea.boundingBox();
		expect(shorterIframeBox.height).toBeLessThan(afterTypeIframeBox.height - 60);
		expect(Math.abs(shorterIframeBox.height - shorterTextareaBox.height)).toBeLessThanOrEqual(4);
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

	test("mobile edit mode keeps bottom bar visible across title/tags/body focus, +New, and save/cancel", async ({ page }) => {
		// 1. Edit an existing tiddler -> title input is auto-focused; MobileBar (Cancel/Context/Save/Discard) MUST stay visible & hit-testable
		await openTiddler(page, "Welcome to Slipstream");
		await page.locator(".mn-mobile-bottombar button", { hasText: "Edit" }).click();
		await waitForTwoFrames(page);

		const bottomBar = page.locator(".mn-mobile-bottombar");
		await expect(bottomBar).toBeVisible();
		await expect(bottomBar.locator("button", { hasText: "Save" })).toBeVisible();
		await expect(bottomBar.locator("button", { hasText: "Cancel" })).toBeVisible();
		await assertMobileLayoutInvariants(page, expect, {
			hitTestSelectors: [".mn-mobile-bottombar"],
			checkTouchTargets: true,
			checkZIndex: true,
		});

		// 2. Focus body editor (iframe or textarea) -> MobileEditorBar appears, is hit-testable, and formatting/undo/save work
		const bodyIframe = page.locator(".tc-tiddler-edit-frame iframe.tc-edit-texteditor").first();
		const bodyTextarea = page.locator(".tc-tiddler-edit-frame textarea.tc-edit-texteditor").first();
		const usingIframe = await bodyIframe.isVisible().catch(() => false);
		const editorLocator = usingIframe
			? page.frameLocator(".tc-tiddler-edit-frame iframe.tc-edit-texteditor").first().locator("textarea")
			: bodyTextarea;
		await editorLocator.click();
		await waitForTwoFrames(page);

		const editorBar = page.locator(".mn-mobile-editor-bar");
		await expect(editorBar).toBeVisible();
		await assertMobileLayoutInvariants(page, expect, {
			hitTestSelectors: [".mn-mobile-editor-bar"],
			checkTouchTargets: true,
			checkZIndex: true,
		});

		// Verify Bold + Undo via MobileEditorBar sync to the draft tiddler without losing caret selection
		const beforeText = await editorLocator.evaluate((el) => {
			el.setSelectionRange(0, 5);
			return el.value.slice(0, 12);
		});
		await editorBar.locator('button[data-mn-ed-action="bold"]').click();
		await waitForTwoFrames(page);
		const afterBoldDraft = await page.evaluate(() => {
			const draft = window.$tw.wiki.filterTiddlers("[has[draft.of]]")[0];
			return draft ? window.$tw.wiki.getTiddlerText(draft).slice(0, 16) : "";
		});
		expect(afterBoldDraft.startsWith("''" + beforeText.slice(0, 5) + "''")).toBe(true);

		await editorBar.locator('button[data-mn-ed-action="undo"]').click();
		await waitForTwoFrames(page);
		const afterUndoDraft = await page.evaluate(() => {
			const draft = window.$tw.wiki.filterTiddlers("[has[draft.of]]")[0];
			return draft ? window.$tw.wiki.getTiddlerText(draft).slice(0, 12) : "";
		});
		expect(afterUndoDraft).toBe(beforeText);

		// 3. Dismissing keyboard from MobileEditorBar cleanly restores MobileBar (Cancel/Save)
		await editorBar.locator('button[data-mn-ed-action="dismiss"]').click();
		await waitForTwoFrames(page);
		await expect(bottomBar).toBeVisible();
		await expect(bottomBar.locator("button", { hasText: "Save" })).toBeVisible();
		await assertMobileLayoutInvariants(page, expect, {
			hitTestSelectors: [".mn-mobile-bottombar"],
		});

		// 4. Cancel edit -> transitions cleanly back to reading-mode MobileBar (Edit/New/Search/More)
		await bottomBar.locator("button", { hasText: "Cancel" }).click();
		await waitForTwoFrames(page);
		await expect(bottomBar).toBeVisible();
		await expect(bottomBar.locator("button", { hasText: "Edit" })).toBeVisible();

		// 5. Creating a new note via + New -> MobileBar MUST be visible immediately and save cleanly
		await bottomBar.locator("button", { hasText: "New" }).click();
		await waitForTwoFrames(page);
		await expect(bottomBar).toBeVisible();
		await expect(bottomBar.locator("button", { hasText: "Save" })).toBeVisible();
		await assertMobileLayoutInvariants(page, expect, {
			hitTestSelectors: [".mn-mobile-bottombar"],
			checkTouchTargets: true,
		});

		// Save the new note and verify reading-mode bottom bar returns
		await bottomBar.locator("button", { hasText: "Save" }).click();
		await waitForTwoFrames(page);
		await expect(bottomBar).toBeVisible();
		await expect(bottomBar.locator("button", { hasText: "Edit" })).toBeVisible();

		// 6. Non-draft <textarea class="tc-edit-texteditor"> in View mode MUST NOT hide MobileBar
		await page.evaluate(() => {
			window.$tw.wiki.addTiddler({
				title: "NonDraftTextareaCheck",
				text: '<$edit-text tiddler="$:/temp/non-draft-ta" tag="textarea" class="tc-edit-texteditor" />',
			});
		});
		await openTiddler(page, "NonDraftTextareaCheck");
		await page.locator('.tc-tiddler-frame[data-tiddler-title="NonDraftTextareaCheck"] textarea.tc-edit-texteditor').click();
		await waitForTwoFrames(page);
		await expect(bottomBar).toBeVisible();
		await assertMobileLayoutInvariants(page, expect, {
			hitTestSelectors: [".mn-mobile-bottombar"],
		});

		// 7. Simulated visualViewport shrink (resizes-visual) updates --mn-kb-bar-top / --mn-kb-offset accurately
		await openTiddler(page, "Welcome to Slipstream");
		await bottomBar.locator("button", { hasText: "Edit" }).click();
		await waitForTwoFrames(page);
		const vvMetrics = await page.evaluate(() => {
			const mod = window.$tw.modules.execute("$:/plugins/mblackman/slipstream/startup/mobile-keyboard.js");
			const shell = document.querySelector(".mn-app-shell");
			const winSim = {
				innerWidth: 390,
				innerHeight: 844,
				screen: { height: 844 },
				visualViewport: { height: 520, offsetTop: 24 },
			};
			const titleRes = mod.updateViewportMetrics(shell, winSim, document, window.$tw.wiki);
			const iframe = document.querySelector(".tc-tiddler-edit-frame iframe.tc-edit-texteditor");
			if (iframe) iframe.focus();
			const bodyRes = mod.updateViewportMetrics(shell, winSim, document, window.$tw.wiki);
			return { titleRes, bodyRes };
		});
		// Wave 3 contract: virtual keyboard open on Title/Tags hides .mn-mobile-bottombar (kbOpen: true)
		// without mounting MobileEditorBar (kbEditing: false); focusing body editor activates both
		expect(vvMetrics.titleRes.kbOpen).toBe(true);
		expect(vvMetrics.titleRes.kbEditing).toBe(false);
		expect(vvMetrics.bodyRes.kbOpen).toBe(true);
		expect(vvMetrics.bodyRes.kbEditing).toBe(true);
		expect(vvMetrics.bodyRes.barTop).toBe(544);
		expect(vvMetrics.bodyRes.kbOffset).toBe(300);
		await page.locator('.mn-mobile-editor-bar button[data-mn-ed-action="dismiss"]').click();
		await waitForTwoFrames(page);
		await bottomBar.locator("button", { hasText: "Cancel" }).click();
		await waitForTwoFrames(page);
	});

	test("mobile edit-mode tags dropdown is clamped inside viewport, hit-testable, and selects tags", async ({ page }) => {
		await openTiddler(page, "Welcome to Slipstream");
		await page.locator(".mn-mobile-bottombar button", { hasText: "Edit" }).click();
		await waitForTwoFrames(page);

		const tagDropBtn = page.locator(".tc-edit-tags button.tc-btn-dropdown").first();
		await expect(tagDropBtn).toBeVisible();
		await tagDropBtn.click();
		await waitForTwoFrames(page);

		const tagsDropdown = page.locator(".tc-block-dropdown.tc-block-tags-dropdown");
		await expect(tagsDropdown).toBeVisible();

		// Must be strictly inside [0, 390], zero horizontal overflow, and hit-testable
		await assertMobileLayoutInvariants(page, expect, {
			hitTestSelectors: [".tc-block-dropdown.tc-block-tags-dropdown", ".mn-mobile-bottombar"],
		});

		// Selecting a tag (Reference) adds it to the draft
		const refTagBtn = tagsDropdown.locator("button, a", { hasText: "Reference" }).first();
		await expect(refTagBtn).toBeVisible();
		await refTagBtn.click();
		await waitForTwoFrames(page);
		await expect(page.locator('.tc-edit-tags > .tc-tag-label[data-tag-title="Reference"]')).toBeVisible();

		// Cancel draft to keep state clean
		await page.locator(".mn-mobile-bottombar button", { hasText: "Cancel" }).click();
		await waitForTwoFrames(page);
	});

	test("mobile view-mode tag pill dropdowns, search sheet input width, and narrow 360px edit layout stay in-viewport", async ({ page }) => {
		// 1. Add multiple tags to a tiddler so a tag pill sits near the right edge, then open its dropdown
		await page.evaluate(() => {
			window.$tw.wiki.addTiddler({
				title: "Mobile Tag Test Note",
				tags: ["AlphaTag", "BetaCategory", "GammaWorkspace", "DeltaRightEdgeTag"],
				text: "Testing right-edge tag pill dropdown clamping on mobile.",
			});
		});
		await openTiddler(page, "Mobile Tag Test Note");

		const activeTagFrame = page.locator('.tc-tiddler-frame[data-tiddler-title="Mobile Tag Test Note"]');
		const lastTagPill = activeTagFrame.locator(".tc-tags-wrapper .tc-tag-label").last();
		await expect(lastTagPill).toBeVisible();
		await lastTagPill.click();
		await waitForTwoFrames(page);

		const tagPopup = activeTagFrame.locator(".tc-tags-wrapper .tc-drop-down:not([hidden])").first();
		await expect(tagPopup).toBeVisible();
		await assertMobileLayoutInvariants(page, expect, {
			hitTestSelectors: ['.tc-tiddler-frame[data-tiddler-title="Mobile Tag Test Note"] .tc-tags-wrapper .tc-drop-down:not([hidden])'],
		});

		// Dismiss popup
		await lastTagPill.click();
		await waitForTwoFrames(page);

		// 2. Search sheet input spans full bar width (>= 80% of .mn-mobile-search-input-bar)
		await page.locator(".mn-mobile-bottombar button", { hasText: "Search" }).click();
		await waitForTwoFrames(page);
		const searchWidths = await page.evaluate(() => {
			const bar = document.querySelector(".mn-mobile-search-input-bar");
			const input = document.querySelector(".mn-mobile-search-input");
			return {
				barW: bar ? bar.getBoundingClientRect().width : 0,
				inputW: input ? input.getBoundingClientRect().width : 0,
			};
		});
		expect(searchWidths.inputW).toBeGreaterThan(searchWidths.barW * 0.8);
		await assertMobileLayoutInvariants(page, expect, {
			hitTestSelectors: ["#mn-mobile-search-sheet"],
		});
		await page.locator("#mn-mobile-search-sheet button[aria-label='Close search sheet']").click();
		await waitForTwoFrames(page);

		// 3. Narrow 360x740 viewport: zero overflow in view, edit mode (including type selector), and tags dropdown
		await page.setViewportSize({ width: 360, height: 740 });
		await waitForTwoFrames(page);
		await openTiddler(page, "Welcome to Slipstream");
		await assertMobileLayoutInvariants(page, expect);

		await page.locator(".mn-mobile-bottombar button", { hasText: "Edit" }).click();
		await waitForTwoFrames(page);
		await assertMobileLayoutInvariants(page, expect, {
			hitTestSelectors: [".mn-mobile-bottombar"],
		});

		await page.locator(".tc-edit-tags button.tc-btn-dropdown").first().click();
		await waitForTwoFrames(page);
		await assertMobileLayoutInvariants(page, expect, {
			hitTestSelectors: [".tc-block-dropdown.tc-block-tags-dropdown"],
		});
		await page.locator(".tc-edit-tags button.tc-btn-dropdown").first().click();
		await waitForTwoFrames(page);

		// Type selector & Add Field dropdowns at 360px
		await page.locator(".tc-type-selector button.tc-btn-dropdown").first().click();
		await waitForTwoFrames(page);
		await assertMobileLayoutInvariants(page, expect, {
			hitTestSelectors: [".tc-type-selector-dropdown-wrapper .tc-block-dropdown:not([hidden])"],
		});
		await page.locator(".tc-type-selector button.tc-btn-dropdown").first().click();
		await waitForTwoFrames(page);

		const fieldDropBtn = page.locator(".tc-edit-field-add button.tc-btn-dropdown").first();
		if (await fieldDropBtn.isVisible().catch(() => false)) {
			await fieldDropBtn.click();
			await waitForTwoFrames(page);
			await assertMobileLayoutInvariants(page, expect, {
				hitTestSelectors: [".tc-edit-field-add .tc-block-dropdown:not([hidden])"],
			});
		}

		await page.locator(".mn-mobile-bottombar button", { hasText: "Cancel" }).click();
		await waitForTwoFrames(page);

		// More bottom sheet -> Export dropdown stays in-viewport
		await page.locator(".mn-mobile-bottombar button", { hasText: "More" }).click();
		await waitForTwoFrames(page);
		await page.locator("#mn-mobile-action-sheet button", { hasText: "export tiddler" }).click();
		await waitForTwoFrames(page);
		await assertMobileLayoutInvariants(page, expect, {
			hitTestSelectors: ["#mn-mobile-action-sheet .tc-drop-down:not([hidden])"],
		});
		await page.locator('button[aria-label="Close options sheet"]').first().click();
		await waitForTwoFrames(page);

		// 4. Pill strip switching and closing on mobile
		await page.setViewportSize({ width: 390, height: 844 });
		await waitForTwoFrames(page);
		await openTiddler(page, "Knowledge Base");
		await expect(page.locator(".mn-mobile-pill-strip")).toBeVisible();
		await page.locator(".mn-mobile-pill-strip .mn-mobile-tab-title", { hasText: "Welcome" }).click();
		await waitForTwoFrames(page);
		expect(await getActiveTiddler(page)).toBe("Welcome to Slipstream");
		await page.locator(".mn-mobile-pill-strip .mn-mobile-tab-close").click();
		await waitForTwoFrames(page);
		expect(await getActiveTiddler(page)).not.toBe("Welcome to Slipstream");

		// 5. Landscape 844x390 edit mode + tags dropdown invariants
		await page.setViewportSize({ width: 844, height: 390 });
		await waitForTwoFrames(page);
		await openTiddler(page, "Welcome to Slipstream");
		await page.locator(".mn-mobile-bottombar button", { hasText: "Edit" }).click();
		await waitForTwoFrames(page);
		await page.locator(".tc-edit-tags button.tc-btn-dropdown").first().click();
		await waitForTwoFrames(page);
		await assertMobileLayoutInvariants(page, expect, {
			hitTestSelectors: [".mn-mobile-bottombar"],
		});
		await page.locator(".mn-mobile-bottombar button", { hasText: "Cancel" }).click();
		await waitForTwoFrames(page);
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
				htmlMnTopbarHeight: htmlStyle.getPropertyValue("--mn-topbar-height").trim(),
				htmlMnAccent: htmlStyle.getPropertyValue("--mn-accent").trim(),
				htmlColorScheme: htmlStyle.colorScheme,
				hasCoreContainer: Boolean(document.querySelector(".tc-page-container")),
			};
		});

		expect(standardState.mnElements).toBe(0);
		expect(standardState.hasCoreContainer).toBe(true);
		expect(standardState.storyRiverDisplay).not.toBe("flex");
		// Shell-only tokens (scoped to html:has(.mn-app-shell)) disengage cleanly, while R-4 zero-specificity
		// fallback custom properties remain available on :where(:root, .tc-page-container) for $ss.* widget portability
		expect(standardState.htmlMnTopbarHeight).toBe("");
		expect(standardState.htmlMnAccent).not.toBe("");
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
