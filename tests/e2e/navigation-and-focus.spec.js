"use strict";

const { test, expect } = require("@playwright/test");
const {
	SLIPSTREAM_LAYOUT,
	STANDARD_LAYOUT,
	waitForSlipstreamReady,
	waitForTwoFrames,
	switchLayoutViaShortcut,
	openTiddler,
	getActiveTiddler,
} = require("./helpers/wiki");

async function blurActiveElement(page) {
	await page.evaluate(() => {
		if (document.activeElement && typeof document.activeElement.blur === "function") {
			document.activeElement.blur();
		}
	});
	await waitForTwoFrames(page);
}

test.describe("Slipstream Navigation, Keyboard, and Focus Flows (Wave 3)", () => {
	test("mobile sheets and left drawer preserve strict DOM identity (no $genesis teardown)", async ({
		page,
	}, testInfo) => {
		test.skip(testInfo.project.name !== "mobile-chromium", "Mobile-only DOM identity test");

		await page.goto("/");
		await waitForSlipstreamReady(page);

		// Capture direct object references to main story container and left drawer
		const captured = await page.evaluate(() => {
			window.__mnRefMain = document.getElementById("mn-main-content");
			window.__mnRefLeft = document.getElementById("mn-panel-left");
			return {
				hasMain: Boolean(window.__mnRefMain),
				hasLeft: Boolean(window.__mnRefLeft),
			};
		});
		expect(captured.hasMain).toBe(true);
		expect(captured.hasLeft).toBe(true);

		async function assertDomIdentity(stepLabel) {
			const same = await page.evaluate(() => ({
				mainSame: document.getElementById("mn-main-content") === window.__mnRefMain,
				leftSame: document.getElementById("mn-panel-left") === window.__mnRefLeft,
				mainConnected: Boolean(window.__mnRefMain && window.__mnRefMain.isConnected),
				leftConnected: Boolean(window.__mnRefLeft && window.__mnRefLeft.isConnected),
			}));
			expect(same, `DOM nodes must not remount during: ${stepLabel}`).toEqual({
				mainSame: true,
				leftSame: true,
				mainConnected: true,
				leftConnected: true,
			});
		}

		// 1. Mobile Search Sheet open -> close
		await page.locator(".mn-mobile-search-trigger").click();
		await page.locator("#mn-mobile-search-sheet").waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);
		await assertDomIdentity("mobile search open");

		await page.keyboard.press("Escape");
		await page.locator("#mn-mobile-search-sheet").waitFor({ state: "hidden", timeout: 5_000 });
		await waitForTwoFrames(page);
		await assertDomIdentity("mobile search close");

		// 2. Mobile Context Sheet open -> close
		await page.locator(".mn-mobile-context-trigger").click();
		await page.locator("#mn-mobile-context-sheet").waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);
		await assertDomIdentity("mobile context open");

		await page.keyboard.press("Escape");
		await page.locator("#mn-mobile-context-sheet").waitFor({ state: "hidden", timeout: 5_000 });
		await waitForTwoFrames(page);
		await assertDomIdentity("mobile context close");

		// 3. Mobile Action Sheet open -> close
		await page.locator(".mn-mobile-action-trigger").click();
		await page.locator("#mn-mobile-action-sheet").waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);
		await assertDomIdentity("mobile action open");

		await page.keyboard.press("Escape");
		await page.locator("#mn-mobile-action-sheet").waitFor({ state: "hidden", timeout: 5_000 });
		await waitForTwoFrames(page);
		await assertDomIdentity("mobile action close");

		// 4. Mobile Left Drawer open -> close
		await page.locator(".mn-topbar-menu-btn").click();
		await page.waitForFunction(
			() => {
				const left = document.getElementById("mn-panel-left");
				return Boolean(left && left.getAttribute("role") === "dialog");
			},
			null,
			{ timeout: 5_000 }
		);
		await waitForTwoFrames(page);
		await assertDomIdentity("mobile left drawer open");

		await page.keyboard.press("Escape");
		await page.waitForFunction(
			() => {
				const left = document.getElementById("mn-panel-left");
				return Boolean(left && left.getAttribute("role") === null);
			},
			null,
			{ timeout: 5_000 }
		);
		await waitForTwoFrames(page);
		await assertDomIdentity("mobile left drawer close");
	});

	test("Ctrl+K -> Escape returns focus and ? -> ShortcutModal traps Tab and restores focus", async ({
		page,
	}, testInfo) => {
		test.skip(testInfo.project.name !== "desktop-chromium", "Desktop keyboard shortcut test");

		await page.goto("/");
		await waitForSlipstreamReady(page);

		// 1. Ctrl+K from a known trigger button -> Escape restores focus to that trigger
		const menuBtn = page.locator(".mn-topbar-menu-btn");
		await menuBtn.focus();
		await expect(menuBtn).toBeFocused();

		await page.keyboard.press("Control+k");
		await page.locator(".mn-search-dropdown").waitFor({ state: "visible", timeout: 5_000 });
		await expect(page.locator(".mn-topbar-center .mn-search-input")).toBeFocused();

		await page.keyboard.press("Escape");
		await page.locator(".mn-search-dropdown").waitFor({ state: "hidden", timeout: 5_000 });
		await waitForTwoFrames(page);
		await expect(menuBtn).toBeFocused();

		// 2. '?' opens ShortcutModal, focuses inside, traps Tab / Shift+Tab, Escape restores focus
		const contextBtn = page.locator(".mn-topbar-context-btn");
		await contextBtn.focus();
		await expect(contextBtn).toBeFocused();

		await page.keyboard.press("Shift+Slash");
		const modal = page.locator(".mn-shortcut-modal");
		await modal.waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);

		const focusInsideOnOpen = await page.evaluate(() => {
			const dlg = document.querySelector(".mn-shortcut-modal");
			return Boolean(dlg && document.activeElement && dlg.contains(document.activeElement));
		});
		expect(focusInsideOnOpen).toBe(true);

		// Verify Tab and Shift+Tab wrap strictly inside .mn-shortcut-modal
		const focusableCount = await page.evaluate(() => {
			const dlg = document.querySelector(".mn-shortcut-modal");
			if (!dlg) return 0;
			return dlg.querySelectorAll(
				'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
			).length;
		});
		expect(focusableCount).toBeGreaterThanOrEqual(2);

		// Cycle forward more times than focusableCount and ensure focus never escapes modal
		for (let i = 0; i < focusableCount + 2; i++) {
			await page.keyboard.press("Tab");
			const inside = await page.evaluate(() => {
				const dlg = document.querySelector(".mn-shortcut-modal");
				return Boolean(dlg && document.activeElement && dlg.contains(document.activeElement));
			});
			expect(inside, `Tab step ${i + 1} must stay inside ShortcutModal`).toBe(true);
		}

		// Cycle backward with Shift+Tab and verify wrap stays inside modal
		for (let i = 0; i < focusableCount + 2; i++) {
			await page.keyboard.press("Shift+Tab");
			const inside = await page.evaluate(() => {
				const dlg = document.querySelector(".mn-shortcut-modal");
				return Boolean(dlg && document.activeElement && dlg.contains(document.activeElement));
			});
			expect(inside, `Shift+Tab step ${i + 1} must stay inside ShortcutModal`).toBe(true);
		}

		await page.keyboard.press("Escape");
		await modal.waitFor({ state: "hidden", timeout: 5_000 });
		await waitForTwoFrames(page);
		await expect(contextBtn).toBeFocused();
	});

	test("E enters edit mode and Escape cancels edit while recovering focus to #mn-main-content", async ({
		page,
	}, testInfo) => {
		test.skip(testInfo.project.name !== "desktop-chromium", "Desktop keyboard shortcut test");

		await page.goto("/");
		await waitForSlipstreamReady(page);
		await openTiddler(page, "Welcome to Slipstream");
		await blurActiveElement(page);

		await page.keyboard.press("e");
		const editFrame = page.locator(".tc-tiddler-edit-frame").first();
		await editFrame.waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);

		// Focus the draft title input inside the edit frame so TW5's cancel-edit Escape handler runs
		const titleInput = editFrame.locator("input.tc-titlebar").first();
		await titleInput.focus();
		await expect(titleInput).toBeFocused();

		await page.keyboard.press("Escape");
		await editFrame.waitFor({ state: "hidden", timeout: 5_000 });
		await page.waitForFunction(
			() => {
				const active = document.activeElement;
				return Boolean(active && active.id === "mn-main-content");
			},
			null,
			{ timeout: 5_000 }
		);

		const activeFocus = await page.evaluate(() => ({
			tagName: document.activeElement ? document.activeElement.tagName : null,
			id: document.activeElement ? document.activeElement.id : null,
		}));
		expect(activeFocus.id).toBe("mn-main-content");
		expect(activeFocus.tagName).not.toBe("BODY");
	});

	test("Alt+Shift+F toggles Zen Mode with announcer, Alt+W toggles Wide layout, and Alt+[/] cycles open notes", async ({
		page,
	}, testInfo) => {
		test.skip(testInfo.project.name !== "desktop-chromium", "Desktop keyboard shortcut test");

		await page.goto("/");
		await waitForSlipstreamReady(page);
		await openTiddler(page, "Welcome to Slipstream");
		await blurActiveElement(page);

		// 1. Alt+Shift+F -> Zen enter -> Escape -> Zen exit + announcer text
		await page.keyboard.press("Alt+Shift+F");
		await page.locator(".mn-app-shell.mn-zen-mode").waitFor({ state: "visible", timeout: 5_000 });
		await expect(page.locator("#mn-a11y-announcer")).toContainText("Focus mode enabled");

		await blurActiveElement(page);
		await page.keyboard.press("Escape");
		await page.waitForFunction(
			() => !document.querySelector(".mn-app-shell.mn-zen-mode"),
			null,
			{ timeout: 5_000 }
		);
		await expect(page.locator("#mn-a11y-announcer")).toContainText("Focus mode disabled");

		// 2. Alt+W -> toggles Wide tag and frame width
		// Collapse LeftNav so center column has > 1100px at 1440px viewport (272px right panel leaves ~1104px)
		await page.locator(".mn-topbar-menu-btn").click();
		await waitForTwoFrames(page);
		const frame = page.locator('.tc-tiddler-frame[data-tiddler-title="Welcome to Slipstream"]');
		const initialBox = await frame.boundingBox();
		expect(initialBox.width).toBeLessThanOrEqual(845);

		await blurActiveElement(page);
		await page.keyboard.press("Alt+w");
		await page.waitForFunction(
			() => {
				const t = window.$tw.wiki.getTiddler("Welcome to Slipstream");
				return Boolean(t && Array.isArray(t.fields.tags) && t.fields.tags.includes("Wide"));
			},
			null,
			{ timeout: 5_000 }
		);
		await waitForTwoFrames(page);
		const wideBox = await frame.boundingBox();
		expect(wideBox.width).toBeGreaterThan(900);
		expect(wideBox.width).toBeLessThanOrEqual(1125);
		await expect(page.locator("#mn-a11y-announcer")).toContainText("Wide layout enabled");

		await page.keyboard.press("Alt+w");
		await page.waitForFunction(
			() => {
				const t = window.$tw.wiki.getTiddler("Welcome to Slipstream");
				return Boolean(t && (!t.fields.tags || !t.fields.tags.includes("Wide")));
			},
			null,
			{ timeout: 5_000 }
		);
		await waitForTwoFrames(page);
		const restoredBox = await frame.boundingBox();
		expect(restoredBox.width).toBeLessThanOrEqual(845);
		// Restore LeftNav
		await page.locator(".mn-topbar-menu-btn").click();
		await waitForTwoFrames(page);

		// 3. Alt+] and Alt+[ cycle across open story notes
		await openTiddler(page, "Knowledge Base");
		await openTiddler(page, "Writing & Typography");
		const storyOrder = await page.evaluate(() => window.$tw.wiki.getTiddlerList("$:/StoryList"));
		expect(storyOrder.length).toBeGreaterThanOrEqual(3);

		const startActive = await getActiveTiddler(page);
		const startIdx = storyOrder.indexOf(startActive);
		expect(startIdx).toBeGreaterThanOrEqual(0);

		await blurActiveElement(page);
		await page.keyboard.press("Alt+BracketRight");
		await waitForTwoFrames(page);
		const nextExpected = storyOrder[(startIdx + 1) % storyOrder.length];
		expect(await getActiveTiddler(page)).toBe(nextExpected);

		await page.keyboard.press("Alt+BracketLeft");
		await waitForTwoFrames(page);
		expect(await getActiveTiddler(page)).toBe(startActive);
	});

	test("Alt+\\ opens Split View, Alt+Shift+\\ switches active pane, and Outline click scrolls .mn-split-pane", async ({
		page,
	}, testInfo) => {
		test.skip(testInfo.project.name !== "desktop-chromium", "Desktop Split View keyboard test");

		await page.goto("/");
		await waitForSlipstreamReady(page);
		await openTiddler(page, "Welcome to Slipstream");
		await blurActiveElement(page);

		// Open Split View via Alt+\
		await page.keyboard.press("Alt+Backslash");
		const splitPane = page.locator(".mn-split-pane");
		await splitPane.waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);

		// Select a long note with headings in Split Picker ("Slipstream UI Primitives", caption "Components")
		const pickerSearch = splitPane.locator(".mn-split-picker-search");
		await pickerSearch.fill("Slipstream UI Primitives");
		const pickerRow = splitPane
			.locator(".mn-split-picker-item")
			.filter({ hasText: "Components" })
			.first();
		await pickerRow.waitFor({ state: "visible", timeout: 5_000 });
		await pickerRow.click();
		await splitPane
			.locator('.tc-tiddler-frame[data-tiddler-title="Slipstream UI Primitives"]')
			.waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);

		// Verify secondary pane starts focused, then Alt+Shift+\ switches primary <-> secondary
		await expect(splitPane).toHaveClass(/mn-pane-focused/);

		await blurActiveElement(page);
		await page.keyboard.press("Alt+Shift+Backslash");
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-split-primary")).toHaveClass(/mn-pane-focused/);
		await expect(splitPane).not.toHaveClass(/mn-pane-focused/);

		await page.keyboard.press("Alt+Shift+Backslash");
		await waitForTwoFrames(page);
		await expect(splitPane).toHaveClass(/mn-pane-focused/);
		await expect(page.locator(".mn-split-primary")).not.toHaveClass(/mn-pane-focused/);

		// Ensure Right Inspector is open (at 1440px it auto-collapses when split opens)
		const isRightCollapsed = await page.evaluate(
			() => window.$tw.wiki.getTiddlerText("$:/state/slipstream/right-panel") === "no"
		);
		if (isRightCollapsed) {
			await page.locator(".mn-topbar-context-btn").click();
			await page.locator("#mn-panel-right .mn-segmented-tabs").waitFor({ state: "visible", timeout: 5_000 });
		}

		// Confirm Right Inspector targets the focused split note (rendered via caption "Components") and switch to Outline tab
		await expect(page.locator("#mn-panel-right .mn-inspector-focus-card")).toContainText(
			"Components"
		);
		await page.locator("#mn-panel-right .mn-segmented-tabs button", { hasText: "Outline" }).click();
		const outlineItems = page.locator("#mn-panel-right .mn-outline-item");
		await outlineItems.first().waitFor({ state: "visible", timeout: 5_000 });
		const headingCount = await outlineItems.count();
		expect(headingCount).toBeGreaterThanOrEqual(4);

		// Confirm split pane is scrollable and starts at top
		await page.evaluate(() => {
			const pane = document.querySelector(".mn-split-pane");
			if (pane) pane.scrollTop = 0;
		});
		const preScroll = await page.evaluate(() => {
			const pane = document.querySelector(".mn-split-pane");
			return {
				scrollTop: pane ? pane.scrollTop : -1,
				scrollHeight: pane ? pane.scrollHeight : 0,
				clientHeight: pane ? pane.clientHeight : 0,
			};
		});
		expect(preScroll.scrollTop).toBe(0);
		expect(preScroll.scrollHeight).toBeGreaterThan(preScroll.clientHeight);

		// Click the last Outline heading and assert .mn-split-pane scrolls down
		await outlineItems.last().click();
		await page.waitForFunction(
			() => {
				const pane = document.querySelector(".mn-split-pane");
				return Boolean(pane && pane.scrollTop > 50);
			},
			null,
			{ timeout: 5_000 }
		);
		const postScrollTop = await page.evaluate(() => {
			const pane = document.querySelector(".mn-split-pane");
			return pane ? pane.scrollTop : 0;
		});
		expect(postScrollTop).toBeGreaterThan(50);
	});

	test("Ctrl+Shift+L layout switch performs zero-pollution teardown and clean restore", async ({
		page,
	}, testInfo) => {
		test.skip(testInfo.project.name !== "desktop-chromium", "Desktop layout teardown test");

		await page.goto("/");
		await waitForSlipstreamReady(page);

		// FadeStoryView should have set scrollRestoration to manual while Slipstream is active
		const initialScrollRestoration = await page.evaluate(() => window.history.scrollRestoration);
		expect(initialScrollRestoration).toBe("manual");

		// Switch to Standard TiddlyWiki layout via Ctrl+Shift+L
		await switchLayoutViaShortcut(page, "Standard", STANDARD_LAYOUT);

		const teardownAudit = await page.evaluate(() => {
			const leakedNodes = document.querySelectorAll(
				".mn-app-shell, .mn-topbar, .mn-mobile-bottombar, .mn-link-preview-popover, .mn-pull-search-indicator"
			).length;
			const htmlStyle = document.documentElement.getAttribute("style") || "";
			const bodyStyle = document.body.getAttribute("style") || "";
			const bodyClasses = Array.from(document.body.classList).filter((c) => c.startsWith("mn-"));
			return {
				scrollRestoration: window.history.scrollRestoration,
				leakedNodes,
				hasMnHtmlInlineVar: htmlStyle.includes("--mn-"),
				hasMnBodyInlineVar: bodyStyle.includes("--mn-"),
				bodyMnClasses: bodyClasses,
			};
		});
		expect(teardownAudit).toEqual({
			scrollRestoration: "auto",
			leakedNodes: 0,
			hasMnHtmlInlineVar: false,
			hasMnBodyInlineVar: false,
			bodyMnClasses: [],
		});

		// Snapshot all Slipstream temp/state tiddlers in Standard layout
		const snapshotSlipstreamState = () =>
			page.evaluate(() => {
				const snap = {};
				const prefixes = [
					"$:/temp/slipstream/",
					"$:/temp/volatile/slipstream/",
					"$:/state/slipstream/",
				];
				window.$tw.wiki.each((tiddler, title) => {
					if (prefixes.some((p) => title.startsWith(p))) {
						snap[title] = tiddler.fields.text || "";
					}
				});
				return snap;
			});

		const beforeKeys = await snapshotSlipstreamState();

		// Press Slipstream shortcuts in Standard layout: must be complete no-ops
		await blurActiveElement(page);
		await page.keyboard.press("Shift+Slash");
		await page.keyboard.press("Alt+Shift+F");
		await page.keyboard.press("Control+k");
		await page.keyboard.press("e");
		await waitForTwoFrames(page);

		const afterKeys = await snapshotSlipstreamState();
		expect(afterKeys).toEqual(beforeKeys);

		// Switch back to Slipstream via Ctrl+Shift+L and confirm full restoration
		await switchLayoutViaShortcut(page, "Slipstream", SLIPSTREAM_LAYOUT);
		await expect(page.locator(".mn-app-shell")).toBeVisible();
		await expect(page.locator(".mn-topbar")).toBeVisible();
		expect(await page.evaluate(() => window.history.scrollRestoration)).toBe("manual");

		// Shortcuts re-attach cleanly on return to Slipstream
		await blurActiveElement(page);
		await page.keyboard.press("Shift+Slash");
		await page.locator(".mn-shortcut-modal").waitFor({ state: "visible", timeout: 5_000 });
		await page.keyboard.press("Escape");
		await page.locator(".mn-shortcut-modal").waitFor({ state: "hidden", timeout: 5_000 });
	});
});
