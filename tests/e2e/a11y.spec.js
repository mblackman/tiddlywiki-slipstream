"use strict";

const { test, expect } = require("@playwright/test");
const {
	waitForSlipstreamReady,
	waitForTwoFrames,
	openTiddler,
} = require("./helpers/wiki");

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

async function countTabbableInside(page, containerSelector) {
	return page.evaluate((sel) => {
		const root = document.querySelector(sel);
		if (!root) return { exists: false, inert: false, tabbableCount: 0, samples: [] };
		const focusables = root.querySelectorAll(
			'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'
		);
		const tabbable = [];
		for (const el of focusables) {
			if (el.inert || el.closest("[inert], [hidden]")) continue;
			const st = window.getComputedStyle(el);
			if (st.display === "none" || st.visibility === "hidden") continue;
			const rect = el.getBoundingClientRect();
			if (rect.width <= 0 || rect.height <= 0) continue;
			tabbable.push({
				tag: el.tagName,
				cls: typeof el.className === "string" ? el.className : "",
				label: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 40),
			});
		}
		return {
			exists: true,
			inert: Boolean(root.inert || root.hasAttribute("inert")),
			tabbableCount: tabbable.length,
			samples: tabbable.slice(0, 5),
		};
	}, containerSelector);
}

async function findDuplicateIds(page) {
	return page.evaluate(() => {
		const counts = Object.create(null);
		for (const el of document.querySelectorAll("[id]")) {
			const id = el.getAttribute("id");
			if (!id) continue;
			counts[id] = (counts[id] || 0) + 1;
		}
		return Object.entries(counts)
			.filter(([, count]) => count > 1)
			.map(([id, count]) => ({ id, count }));
	});
}

async function auditTouchTargetsInContainers(page, containerSelectors, minSize = 44) {
	return page.evaluate(
		({ selectors, minPx }) => {
			const failures = [];
			let checked = 0;

			function isVisibleAndActive(el) {
				if (!el) return false;
				if (el.inert || el.closest("[inert], [hidden]")) return false;
				let cur = el;
				while (cur && cur !== document.documentElement) {
					const st = window.getComputedStyle(cur);
					if (
						st.display === "none" ||
						st.visibility === "hidden" ||
						parseFloat(st.opacity || "1") <= 0.05
					) {
						return false;
					}
					cur = cur.parentElement;
				}
				const rect = el.getBoundingClientRect();
				return rect.width > 0 && rect.height > 0;
			}

			const seen = new Set();
			for (const containerSel of selectors) {
				for (const root of document.querySelectorAll(containerSel)) {
					if (!isVisibleAndActive(root)) continue;
					const controls = root.querySelectorAll(
						'button:not([disabled]):not(.mn-backdrop-dismiss):not(.mn-mobile-drawer-backdrop):not(.mn-search-backdrop), a[href], [role="tab"]'
					);
					for (const el of controls) {
						if (seen.has(el) || !isVisibleAndActive(el)) continue;
						seen.add(el);
						checked++;
						const rect = el.getBoundingClientRect();
						if (rect.width < minPx - 0.5 || rect.height < minPx - 0.5) {
							failures.push({
								container: containerSel,
								tag: el.tagName,
								cls: typeof el.className === "string" ? el.className : "",
								label: (el.getAttribute("aria-label") || el.textContent || "")
									.trim()
									.replace(/\s+/g, " ")
									.slice(0, 48),
								width: Math.round(rect.width * 10) / 10,
								height: Math.round(rect.height * 10) / 10,
							});
						}
					}
				}
			}
			return { checked, failures };
		},
		{ selectors: containerSelectors, minPx: minSize }
	);
}

test.describe("Slipstream Accessibility, ARIA APG, Forced Colors, Print, and Touch Targets (Wave 3)", () => {
	test("desktop collapsed panels leak zero tab stops and ShortcutModal marks background landmarks inert", async ({
		page,
	}, testInfo) => {
		test.skip(testInfo.project.name !== "desktop-chromium", "Desktop E-09 inert/tab-stop audit");

		await page.emulateMedia({ reducedMotion: "reduce" });
		await page.goto("/");
		await waitForSlipstreamReady(page);

		// Collapse LeftNav -> 0 tabbable elements and inert=true
		await page.locator(".mn-topbar-menu-btn").click();
		await page.waitForFunction(
			() => {
				const el = document.getElementById("mn-panel-left");
				return Boolean(el && el.inert);
			},
			null,
			{ timeout: 5_000 }
		);
		await waitForTwoFrames(page);
		const leftCollapsed = await countTabbableInside(page, "#mn-panel-left");
		expect(leftCollapsed.exists).toBe(true);
		expect(leftCollapsed.inert).toBe(true);
		expect(leftCollapsed.tabbableCount).toBe(0);

		// Collapse RightInspector -> 0 tabbable elements and inert=true
		await page.locator(".mn-topbar-context-btn").click();
		await page.waitForFunction(
			() => {
				const el = document.getElementById("mn-panel-right");
				return Boolean(el && el.inert);
			},
			null,
			{ timeout: 5_000 }
		);
		await waitForTwoFrames(page);
		const rightCollapsed = await countTabbableInside(page, "#mn-panel-right");
		expect(rightCollapsed.exists).toBe(true);
		expect(rightCollapsed.inert).toBe(true);
		expect(rightCollapsed.tabbableCount).toBe(0);

		// Re-open both panels, then open ShortcutModal via '?'
		await page.locator(".mn-topbar-menu-btn").click();
		await page.locator(".mn-topbar-context-btn").click();
		await waitForTwoFrames(page);

		await page.evaluate(() => {
			if (document.activeElement && typeof document.activeElement.blur === "function") {
				document.activeElement.blur();
			}
		});
		await page.keyboard.press("Shift+Slash");
		await page.locator(".mn-shortcut-modal").waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);

		const modalInertState = await page.evaluate(() => ({
			topbar: Boolean(document.querySelector(".mn-topbar")?.inert),
			main: Boolean(document.getElementById("mn-main-content")?.inert),
			left: Boolean(document.getElementById("mn-panel-left")?.inert),
			right: Boolean(document.getElementById("mn-panel-right")?.inert),
			modal: Boolean(document.querySelector(".mn-shortcut-modal")?.inert),
		}));
		expect(modalInertState).toEqual({
			topbar: true,
			main: true,
			left: true,
			right: true,
			modal: false,
		});

		await page.keyboard.press("Escape");
		await page.locator(".mn-shortcut-modal").waitFor({ state: "hidden", timeout: 5_000 });
		await waitForTwoFrames(page);

		const restoredInertState = await page.evaluate(() => ({
			topbar: Boolean(document.querySelector(".mn-topbar")?.inert),
			main: Boolean(document.getElementById("mn-main-content")?.inert),
			left: Boolean(document.getElementById("mn-panel-left")?.inert),
			right: Boolean(document.getElementById("mn-panel-right")?.inert),
		}));
		expect(restoredInertState).toEqual({
			topbar: false,
			main: false,
			left: false,
			right: false,
		});
	});

	test("mobile closed left drawer leaks zero tab stops and drawer/sheets mark background chrome inert", async ({
		page,
	}, testInfo) => {
		test.skip(testInfo.project.name !== "mobile-chromium", "Mobile E-09 inert/tab-stop audit");

		await page.emulateMedia({ reducedMotion: "reduce" });
		await page.goto("/");
		await waitForSlipstreamReady(page);

		// Closed mobile Left Drawer -> inert=true and 0 tabbable elements
		const closedDrawer = await countTabbableInside(page, "#mn-panel-left");
		expect(closedDrawer.exists).toBe(true);
		expect(closedDrawer.inert).toBe(true);
		expect(closedDrawer.tabbableCount).toBe(0);

		const readBgInert = () =>
			page.evaluate(() => ({
				topbar: Boolean(document.querySelector(".mn-topbar")?.inert),
				bottombar: Boolean(document.querySelector(".mn-mobile-bottombar")?.inert),
				main: Boolean(document.getElementById("mn-main-content")?.inert),
				left: Boolean(document.getElementById("mn-panel-left")?.inert),
			}));

		// Open Mobile Left Drawer
		await page.locator(".mn-topbar-menu-btn").click();
		await page.waitForFunction(
			() => document.getElementById("mn-panel-left")?.getAttribute("role") === "dialog",
			null,
			{ timeout: 5_000 }
		);
		await waitForTwoFrames(page);
		expect(await readBgInert()).toEqual({
			topbar: true,
			bottombar: true,
			main: true,
			left: false,
		});
		await page.keyboard.press("Escape");
		await waitForTwoFrames(page);
		expect(await readBgInert()).toEqual({
			topbar: false,
			bottombar: false,
			main: false,
			left: true,
		});

		// Open & close each Mobile Bottom Sheet and assert background landmarks become inert
		const sheets = [
			[".mn-mobile-context-trigger", "#mn-mobile-context-sheet"],
			[".mn-mobile-action-trigger", "#mn-mobile-action-sheet"],
			[".mn-mobile-search-trigger", "#mn-mobile-search-sheet"],
		];
		for (const [triggerSel, sheetSel] of sheets) {
			await page.locator(triggerSel).click();
			await page.locator(sheetSel).waitFor({ state: "visible", timeout: 5_000 });
			await waitForTwoFrames(page);
			expect(await readBgInert(), `${sheetSel} must mark background landmarks inert`).toEqual({
				topbar: true,
				bottombar: true,
				main: true,
				left: true,
			});
			await page.keyboard.press("Escape");
			await page.locator(sheetSel).waitFor({ state: "hidden", timeout: 5_000 });
			await waitForTwoFrames(page);
			expect(await readBgInert(), `Closing ${sheetSel} must clear inert`).toEqual({
				topbar: false,
				bottombar: false,
				main: false,
				left: true,
			});
		}
	});

	test("desktop ARIA APG contracts (combobox, DesktopTabBar nav/ul/li, RightInspector roving tabs) and zero duplicate IDs", async ({
		page,
	}, testInfo) => {
		test.skip(testInfo.project.name !== "desktop-chromium", "Desktop ARIA APG audit");

		await page.goto("/");
		await waitForSlipstreamReady(page);
		await openTiddler(page, "Welcome to Slipstream");
		await openTiddler(page, "Knowledge Base");

		// 1. Search combobox closed vs open ARIA contract
		const closedCombo = await page.evaluate(() => {
			const input = document.querySelector(".mn-topbar-center .mn-search-input");
			return {
				role: input?.getAttribute("role"),
				autocomplete: input?.getAttribute("aria-autocomplete"),
				expanded: input?.getAttribute("aria-expanded"),
				hasControls: Boolean(input?.hasAttribute("aria-controls")),
				hasActiveDescendant: Boolean(input?.hasAttribute("aria-activedescendant")),
			};
		});
		expect(closedCombo).toEqual({
			role: "combobox",
			autocomplete: "list",
			expanded: "false",
			hasControls: false,
			hasActiveDescendant: false,
		});

		await page.keyboard.press("Control+k");
		await page.locator("#mn-search-results-listbox").waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);

		const openCombo = await page.evaluate(() => {
			const input = document.querySelector(".mn-topbar-center .mn-search-input");
			const controlsId = input?.getAttribute("aria-controls") || "";
			const activeId = input?.getAttribute("aria-activedescendant") || "";
			const listbox = controlsId ? document.getElementById(controlsId) : null;
			const activeOpt = activeId ? document.getElementById(activeId) : null;
			return {
				role: input?.getAttribute("role"),
				expanded: input?.getAttribute("aria-expanded"),
				controlsId,
				listboxRole: listbox?.getAttribute("role") || null,
				activeId,
				activeOptRole: activeOpt?.getAttribute("role") || null,
				activeOptSelected: activeOpt?.getAttribute("aria-selected") || null,
			};
		});
		expect(openCombo).toEqual({
			role: "combobox",
			expanded: "true",
			controlsId: "mn-search-results-listbox",
			listboxRole: "listbox",
			activeId: expect.stringMatching(/^mn-search-opt-\d+$/),
			activeOptRole: "option",
			activeOptSelected: "true",
		});

		// ArrowDown moves aria-activedescendant to the next valid option (search-selected is volatile -> 400ms TW5 refresh)
		await page.keyboard.press("ArrowDown");
		await page.waitForFunction(
			(prevId) => {
				const input = document.querySelector(".mn-topbar-center .mn-search-input");
				const id = input?.getAttribute("aria-activedescendant") || "";
				return Boolean(id && id !== prevId);
			},
			openCombo.activeId,
			{ timeout: 5_000 }
		);
		const nextActiveId = await page.evaluate(() => {
			const input = document.querySelector(".mn-topbar-center .mn-search-input");
			const id = input?.getAttribute("aria-activedescendant") || "";
			const el = id ? document.getElementById(id) : null;
			return {
				id,
				exists: Boolean(el),
				selected: el?.getAttribute("aria-selected") || null,
			};
		});
		expect(nextActiveId.exists).toBe(true);
		expect(nextActiveId.selected).toBe("true");
		expect(nextActiveId.id).not.toBe(openCombo.activeId);

		// Audit duplicate IDs while search dropdown + RightInspector are both mounted
		expect(await findDuplicateIds(page)).toEqual([]);

		await page.keyboard.press("Escape");
		await page.locator(".mn-search-dropdown").waitFor({ state: "hidden", timeout: 5_000 });

		// 2. DesktopTabBar <nav><ul><li> + aria-current="page" (collapse LeftNav so auto tabbar mounts)
		await page.locator(".mn-topbar-menu-btn").click();
		await page.locator("nav.mn-desktop-tabbar").waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);

		const tabbarAudit = await page.evaluate(() => {
			const nav = document.querySelector("nav.mn-desktop-tabbar");
			const list = nav?.querySelector(":scope > ul.mn-desktop-tabbar-list");
			const items = list ? list.querySelectorAll(":scope > li.mn-desktop-tab-item") : [];
			const currentBtns = nav ? nav.querySelectorAll('.mn-desktop-tab-btn[aria-current="page"]') : [];
			return {
				navLabel: nav?.getAttribute("aria-label") || null,
				hasUl: Boolean(list),
				liCount: items.length,
				currentCount: currentBtns.length,
				currentText: (currentBtns[0]?.textContent || "").trim(),
			};
		});
		expect(tabbarAudit.navLabel).toBe("Open notes");
		expect(tabbarAudit.hasUl).toBe(true);
		expect(tabbarAudit.liCount).toBeGreaterThanOrEqual(2);
		expect(tabbarAudit.currentCount).toBe(1);
		expect(tabbarAudit.currentText).toContain("Index");

		// 3. RightInspector roving tabindex + active-only aria-controls
		const tabsAudit = await page.evaluate(() => {
			const tablist = document.querySelector("#mn-panel-right .mn-segmented-tabs");
			const tabs = Array.from(tablist ? tablist.querySelectorAll('[role="tab"]') : []);
			const panel = document.querySelector('#mn-panel-right [role="tabpanel"]');
			const labelledById = panel?.getAttribute("aria-labelledby") || "";
			return {
				tablistRole: tablist?.getAttribute("role") || null,
				panelExists: Boolean(panel),
				labelledByTargetExists: Boolean(labelledById && document.getElementById(labelledById)),
				tabs: tabs.map((t) => ({
					text: (t.textContent || "").trim().replace(/\d+$/, "").trim(),
					selected: t.getAttribute("aria-selected"),
					tabindex: t.getAttribute("tabindex"),
					controls: t.getAttribute("aria-controls"),
					controlsTargetExists: Boolean(
						t.getAttribute("aria-controls") && document.getElementById(t.getAttribute("aria-controls"))
					),
				})),
			};
		});
		expect(tabsAudit.tablistRole).toBe("tablist");
		expect(tabsAudit.panelExists).toBe(true);
		expect(tabsAudit.labelledByTargetExists).toBe(true);

		const activeTabs = tabsAudit.tabs.filter((t) => t.selected === "true");
		const inactiveTabs = tabsAudit.tabs.filter((t) => t.selected === "false");
		expect(activeTabs.length).toBe(1);
		expect(activeTabs[0].tabindex).toBe("0");
		expect(activeTabs[0].controlsTargetExists).toBe(true);
		expect(inactiveTabs.length).toBeGreaterThanOrEqual(2);
		for (const tab of inactiveTabs) {
			expect(tab.tabindex).toBe("-1");
			expect(tab.controls).toBeNull();
		}

		// ArrowRight moves selection and keyboard focus to Outline tab
		const activeTabBtn = page.locator('#mn-panel-right .mn-segmented-tabs [role="tab"][aria-selected="true"]');
		await activeTabBtn.focus();
		await page.keyboard.press("ArrowRight");
		await waitForTwoFrames(page);
		const outlineTab = page.locator('#mn-panel-right .mn-segmented-tabs [role="tab"]', {
			hasText: "Outline",
		});
		await expect(outlineTab).toHaveAttribute("aria-selected", "true");
		await expect(outlineTab).toHaveAttribute("tabindex", "0");
		await expect(outlineTab).toBeFocused();

		// Open SplitPane and audit full DOM for duplicate IDs
		await page.evaluate(() => {
			window.$tw.wiki.setText("$:/state/slipstream/split-open", "text", undefined, "yes");
			window.$tw.wiki.setText("$:/state/slipstream/split-tiddler", "text", undefined, "Welcome to Slipstream");
			window.$tw.wiki.setText("$:/state/slipstream/right-panel", "text", undefined, "yes");
		});
		await waitForTwoFrames(page);
		expect(await findDuplicateIds(page)).toEqual([]);
	});

	test("mobile Search, Context, and Action sheets uphold combobox ARIA and zero duplicate IDs", async ({
		page,
	}, testInfo) => {
		test.skip(testInfo.project.name !== "mobile-chromium", "Mobile ARIA & duplicate ID audit");

		await page.goto("/");
		await waitForSlipstreamReady(page);

		// Open Mobile Search Sheet
		await page.locator(".mn-mobile-search-trigger").click();
		await page.locator("#mn-mobile-search-sheet").waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);

		const mobileCombo = await page.evaluate(() => {
			const input = document.querySelector("#mn-mobile-search-sheet .mn-mobile-search-input");
			const controlsId = input?.getAttribute("aria-controls") || "";
			const activeId = input?.getAttribute("aria-activedescendant") || "";
			return {
				role: input?.getAttribute("role"),
				expanded: input?.getAttribute("aria-expanded"),
				controlsId,
				controlsExists: Boolean(controlsId && document.getElementById(controlsId)),
				activeIdExists: Boolean(activeId && document.getElementById(activeId)),
			};
		});
		expect(mobileCombo).toEqual({
			role: "combobox",
			expanded: "true",
			controlsId: "mn-search-results-listbox",
			controlsExists: true,
			activeIdExists: true,
		});
		expect(await findDuplicateIds(page)).toEqual([]);

		await page.keyboard.press("Escape");
		await page.locator("#mn-mobile-search-sheet").waitFor({ state: "hidden", timeout: 5_000 });

		// Mobile Context Sheet (embeds RightInspector; desktop RightInspector must NOT cause duplicate IDs)
		await page.locator(".mn-mobile-context-trigger").click();
		await page.locator("#mn-mobile-context-sheet").waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);
		expect(await findDuplicateIds(page)).toEqual([]);

		await page.keyboard.press("Escape");
		await page.locator("#mn-mobile-context-sheet").waitFor({ state: "hidden", timeout: 5_000 });

		// Mobile Action Sheet
		await page.locator(".mn-mobile-action-trigger").click();
		await page.locator("#mn-mobile-action-sheet").waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);
		expect(await findDuplicateIds(page)).toEqual([]);
	});

	test("forcedColors active keeps >= 2px focus outlines and reducedMotion prevents smooth scroll in fade.js", async ({
		page,
	}, testInfo) => {
		test.skip(testInfo.project.name !== "desktop-chromium", "Desktop forced-colors & reduced-motion audit");

		await page.emulateMedia({ forcedColors: "active" });
		await page.goto("/");
		await waitForSlipstreamReady(page);

		// Activate keyboard modality via Tab so :focus-visible rules engage authentically
		await page.keyboard.press("Tab");

		async function measureFocusedOutline(selector) {
			await page.locator(selector).first().focus();
			await waitForTwoFrames(page);
			return page.evaluate((sel) => {
				const el = document.querySelector(sel);
				if (!el) return null;
				const st = window.getComputedStyle(el);
				return {
					isFocused: document.activeElement === el,
					outlineStyle: st.outlineStyle,
					outlineWidthPx: parseFloat(st.outlineWidth || "0"),
				};
			}, selector);
		}

		for (const sel of [
			".mn-topbar-center .mn-search-input",
			".mn-topbar-menu-btn",
			".mn-resizer-left",
		]) {
			const res = await measureFocusedOutline(sel);
			expect(res, `Forced-colors focus ring missing on ${sel}`).not.toBeNull();
			expect(res.isFocused).toBe(true);
			expect(res.outlineStyle).not.toBe("none");
			expect(res.outlineWidthPx).toBeGreaterThanOrEqual(2);
		}

		// Reduced motion: fade.js re-tap on active note must NOT use smooth scroll
		await page.emulateMedia({ forcedColors: "none", reducedMotion: "reduce" });
		await openTiddler(page, "Slipstream UI Primitives");
		await page.evaluate(() => {
			window.scrollTo(0, 320);
			window.__mnScrollCalls = [];
			const origScrollTo = window.scrollTo.bind(window);
			window.scrollTo = function (...args) {
				window.__mnScrollCalls.push(args);
				return origScrollTo(...args);
			};
			const story = new window.$tw.Story({ wiki: window.$tw.wiki });
			story.navigateTiddler("Slipstream UI Primitives");
		});
		await waitForTwoFrames(page);

		const scrollCalls = await page.evaluate(() => window.__mnScrollCalls || []);
		expect(scrollCalls.length).toBeGreaterThanOrEqual(1);
		for (const call of scrollCalls) {
			if (call[0] && typeof call[0] === "object") {
				expect(call[0].behavior).not.toBe("smooth");
			}
		}
	});

	test("desktop typography (16px root, pre code) and @media print hides chrome while keeping tiddler visible", async ({
		page,
	}, testInfo) => {
		test.skip(testInfo.project.name !== "desktop-chromium", "Desktop typography & print audit");

		await page.goto("/");
		await waitForSlipstreamReady(page);
		await openTiddler(page, "Slipstream UI Primitives");

		const typo = await page.evaluate(() => {
			const htmlFontSize = window.getComputedStyle(document.documentElement).fontSize;
			const codeEl = document.querySelector(".tc-tiddler-frame pre code");
			const codeWhiteSpace = codeEl ? window.getComputedStyle(codeEl).whiteSpace : null;
			return { htmlFontSize, codeWhiteSpace };
		});
		expect(typo.htmlFontSize).toBe("16px");
		expect(typo.codeWhiteSpace).toBe("pre");

		// Emulate print media and verify all desktop workspace chrome hides while tiddler remains visible
		await page.emulateMedia({ media: "print" });
		await waitForTwoFrames(page);

		const printReport = await page.evaluate(() => {
			const chromeSelectors = [
				".mn-topbar",
				".mn-pinned-tiddler-bar",
				".mn-panel-left",
				".mn-panel-right",
			];
			const chromeDisplays = {};
			for (const sel of chromeSelectors) {
				const el = document.querySelector(sel);
				if (el) {
					chromeDisplays[sel] = window.getComputedStyle(el).display;
				}
			}
			const activeFrame = document.querySelector(
				'.tc-tiddler-frame[data-tiddler-title="Slipstream UI Primitives"]'
			);
			return {
				chromeDisplays,
				frameDisplay: activeFrame ? window.getComputedStyle(activeFrame).display : null,
				frameHeight: activeFrame ? Math.round(activeFrame.getBoundingClientRect().height) : 0,
			};
		});

		expect(printReport.chromeDisplays[".mn-topbar"]).toBe("none");
		expect(printReport.chromeDisplays[".mn-pinned-tiddler-bar"]).toBe("none");
		expect(printReport.chromeDisplays[".mn-panel-left"]).toBe("none");
		expect(printReport.chromeDisplays[".mn-panel-right"]).toBe("none");
		expect(printReport.frameDisplay).not.toBe("none");
		expect(printReport.frameHeight).toBeGreaterThan(100);
	});

	test("mobile typography (>= 16px inputs), @media print chrome hiding, >= 44x44px touch targets, and capped pill chip width", async ({
		page,
	}, testInfo) => {
		test.skip(testInfo.project.name !== "mobile-chromium", "Mobile typography, print & touch audit");

		await page.goto("/");
		await waitForSlipstreamReady(page);

		// 1. Root 16px + mobile Search input >= 16px (prevents iOS Safari zoom)
		expect(
			await page.evaluate(() => window.getComputedStyle(document.documentElement).fontSize)
		).toBe("16px");

		// Open a second note with an 80-character unbreakable title so MobilePillStrip renders
		const longTitle = "LongUnbreakableMobileChipTitle".repeat(3).slice(0, 80);
		await page.evaluate((title) => {
			window.$tw.wiki.addTiddler({
				title,
				text: "! Heading One\n\nBody copy for mobile pill chip audit.\n\n!! Heading Two\n\nMore prose.",
				tags: ["DemoTag"],
				status: "active",
			});
		}, longTitle);
		await openTiddler(page, longTitle);

		// Verify .mn-mobile-tab-chip width cap (<= min(220px, 68vw)) and close button inside chip & viewport
		const chipGeometry = await page.evaluate((title) => {
			const chips = Array.from(document.querySelectorAll(".mn-mobile-tab-chip"));
			const activeChip = chips.find((c) => c.getAttribute("data-story-title") === title);
			if (!activeChip) return null;
			const chipRect = activeChip.getBoundingClientRect();
			const closeBtn = activeChip.querySelector(".mn-mobile-tab-close");
			const closeRect = closeBtn ? closeBtn.getBoundingClientRect() : null;
			return {
				chipWidth: Math.round(chipRect.width * 10) / 10,
				chipHeight: Math.round(chipRect.height * 10) / 10,
				closeWidth: closeRect ? Math.round(closeRect.width * 10) / 10 : 0,
				closeHeight: closeRect ? Math.round(closeRect.height * 10) / 10 : 0,
				closeInsideChip: Boolean(closeRect && closeRect.right <= chipRect.right + 1),
				closeInsideViewport: Boolean(closeRect && closeRect.right <= window.innerWidth + 1),
			};
		}, longTitle);
		expect(chipGeometry).not.toBeNull();
		expect(chipGeometry.chipWidth).toBeLessThanOrEqual(221);
		expect(chipGeometry.chipHeight).toBeGreaterThanOrEqual(43.5);
		expect(chipGeometry.closeWidth).toBeGreaterThanOrEqual(43.5);
		expect(chipGeometry.closeHeight).toBeGreaterThanOrEqual(43.5);
		expect(chipGeometry.closeInsideChip).toBe(true);
		expect(chipGeometry.closeInsideViewport).toBe(true);

		// 2. Touch target audit: TopBar, MobileBar, MobilePillStrip
		const baseTouch = await auditTouchTargetsInContainers(page, [
			".mn-topbar",
			".mn-mobile-bottombar",
			".mn-mobile-pill-strip",
		]);
		expect(baseTouch.checked).toBeGreaterThan(5);
		expect(baseTouch.failures).toEqual([]);

		// 3. Touch target audit: Left Drawer
		await page.locator(".mn-topbar-menu-btn").click();
		await page.waitForFunction(
			() => document.getElementById("mn-panel-left")?.getAttribute("role") === "dialog",
			null,
			{ timeout: 5_000 }
		);
		await waitForTwoFrames(page);
		const drawerTouch = await auditTouchTargetsInContainers(page, ["#mn-panel-left"]);
		expect(drawerTouch.checked).toBeGreaterThan(5);
		expect(drawerTouch.failures).toEqual([]);
		await page.keyboard.press("Escape");
		await waitForTwoFrames(page);

		// 4. Touch target audit: Context Sheet (Backlinks, Outline, Fields)
		await page.locator(".mn-mobile-context-trigger").click();
		await page.locator("#mn-mobile-context-sheet").waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);
		const contextBacklinksTouch = await auditTouchTargetsInContainers(page, [
			"#mn-mobile-context-sheet",
		]);
		expect(contextBacklinksTouch.failures).toEqual([]);

		await page
			.locator("#mn-mobile-context-sheet .mn-segmented-tabs button", { hasText: "Outline" })
			.click();
		await waitForTwoFrames(page);
		const contextOutlineTouch = await auditTouchTargetsInContainers(page, [
			"#mn-mobile-context-sheet",
		]);
		expect(contextOutlineTouch.failures).toEqual([]);

		await page
			.locator("#mn-mobile-context-sheet .mn-segmented-tabs button", { hasText: "Fields" })
			.click();
		await waitForTwoFrames(page);
		const contextFieldsTouch = await auditTouchTargetsInContainers(page, [
			"#mn-mobile-context-sheet",
		]);
		expect(contextFieldsTouch.failures).toEqual([]);
		await page.keyboard.press("Escape");
		await page.locator("#mn-mobile-context-sheet").waitFor({ state: "hidden", timeout: 5_000 });

		// 5. Touch target audit: Action Sheet
		await page.locator(".mn-mobile-action-trigger").click();
		await page.locator("#mn-mobile-action-sheet").waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);
		const actionTouch = await auditTouchTargetsInContainers(page, ["#mn-mobile-action-sheet"]);
		expect(actionTouch.checked).toBeGreaterThan(3);
		expect(actionTouch.failures).toEqual([]);
		await page.keyboard.press("Escape");
		await page.locator("#mn-mobile-action-sheet").waitFor({ state: "hidden", timeout: 5_000 });

		// 6. Touch target + >= 16px input font-size audit: Search Sheet
		await page.locator(".mn-mobile-search-trigger").click();
		await page.locator("#mn-mobile-search-sheet").waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);
		const searchInputFontSize = await page.evaluate(() => {
			const input = document.querySelector("#mn-mobile-search-sheet .mn-mobile-search-input");
			return input ? parseFloat(window.getComputedStyle(input).fontSize || "0") : 0;
		});
		expect(searchInputFontSize).toBeGreaterThanOrEqual(16);
		const searchTouch = await auditTouchTargetsInContainers(page, ["#mn-mobile-search-sheet"]);
		expect(searchTouch.checked).toBeGreaterThan(4);
		expect(searchTouch.failures).toEqual([]);
		await page.keyboard.press("Escape");
		await page.locator("#mn-mobile-search-sheet").waitFor({ state: "hidden", timeout: 5_000 });

		// 7. Touch target + >= 16px input audit: Edit mode & MobileEditorBar
		await page.locator('.mn-mobile-bottombar button:has-text("Edit")').click();
		await page.locator(".tc-tiddler-edit-frame").first().waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);

		const editInputSizes = await page.evaluate(() => {
			const inputs = document.querySelectorAll(
				".tc-tiddler-edit-frame input.tc-titlebar, .tc-tiddler-edit-frame .tc-edit-add-tag input"
			);
			return Array.from(inputs)
				.filter((el) => {
					const r = el.getBoundingClientRect();
					return r.width > 0 && r.height > 0;
				})
				.map((el) => ({
					cls: el.className,
					fontSize: parseFloat(window.getComputedStyle(el).fontSize || "0"),
				}));
		});
		expect(editInputSizes.length).toBeGreaterThanOrEqual(1);
		for (const item of editInputSizes) {
			expect(item.fontSize, `Edit input ${item.cls} must be >= 16px on mobile`).toBeGreaterThanOrEqual(16);
		}

		// Focus body editor (iframe or textarea) to activate .mn-kb-editing and mount MobileEditorBar
		const bodyIframe = page.locator(".tc-tiddler-edit-frame iframe.tc-edit-texteditor").first();
		const bodyTextarea = page.locator(".tc-tiddler-edit-frame textarea.tc-edit-texteditor").first();
		const usingIframe = await bodyIframe.isVisible().catch(() => false);
		const editorLocator = usingIframe
			? page.frameLocator(".tc-tiddler-edit-frame iframe.tc-edit-texteditor").first().locator("textarea")
			: bodyTextarea;
		await editorLocator.click();
		await page.locator(".mn-mobile-editor-bar").waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);

		const editTouch = await auditTouchTargetsInContainers(page, [
			".mn-mobile-editor-bar",
			".mn-mobile-bottombar",
		]);
		expect(editTouch.checked).toBeGreaterThan(8);
		expect(editTouch.failures).toEqual([]);

		// Dismiss keyboard bar, then cancel edit so we can audit @media print cleanly on view mode
		await page.locator('.mn-mobile-editor-bar button[data-mn-ed-action="dismiss"]').click();
		await waitForTwoFrames(page);
		await page.locator('.mn-mobile-bottombar button:has-text("Cancel")').click();
		await page.locator(".tc-tiddler-edit-frame").first().waitFor({ state: "hidden", timeout: 5_000 });
		await waitForTwoFrames(page);

		// 8. Mobile @media print hides mobile chrome and keeps active tiddler visible
		await page.emulateMedia({ media: "print" });
		await waitForTwoFrames(page);

		const mobilePrint = await page.evaluate((title) => {
			const selList = [
				".mn-topbar",
				".mn-mobile-pill-strip",
				".mn-mobile-bottombar",
				".mn-panel-left",
			];
			const displays = {};
			for (const sel of selList) {
				const el = document.querySelector(sel);
				if (el) displays[sel] = window.getComputedStyle(el).display;
			}
			const frame = document.querySelector(`.tc-tiddler-frame[data-tiddler-title="${title}"]`);
			return {
				displays,
				frameDisplay: frame ? window.getComputedStyle(frame).display : null,
			};
		}, longTitle);

		expect(mobilePrint.displays[".mn-topbar"]).toBe("none");
		expect(mobilePrint.displays[".mn-mobile-pill-strip"]).toBe("none");
		expect(mobilePrint.displays[".mn-mobile-bottombar"]).toBe("none");
		expect(mobilePrint.displays[".mn-panel-left"]).toBe("none");
		expect(mobilePrint.frameDisplay).not.toBe("none");
	});

	test("tablet (768x1024) maintains >= 44x44px touch targets across TopBar, MobileBar, PillStrip, Drawer, and Sheets", async ({
		page,
	}, testInfo) => {
		test.skip(testInfo.project.name !== "desktop-chromium", "Tablet 768x1024 touch audit");

		await page.goto("/");
		await waitForSlipstreamReady(page);
		await setViewportAndSync(page, 768, 1024);

		// Open two notes so MobilePillStrip renders at tablet width
		await openTiddler(page, "Welcome to Slipstream");
		await openTiddler(page, "Knowledge Base");

		const baseTouch = await auditTouchTargetsInContainers(page, [
			".mn-topbar",
			".mn-mobile-bottombar",
			".mn-mobile-pill-strip",
		]);
		expect(baseTouch.checked).toBeGreaterThan(5);
		expect(baseTouch.failures).toEqual([]);

		// Drawer
		await page.locator(".mn-topbar-menu-btn").click();
		await page.waitForFunction(
			() => document.getElementById("mn-panel-left")?.getAttribute("role") === "dialog",
			null,
			{ timeout: 5_000 }
		);
		await waitForTwoFrames(page);
		const drawerTouch = await auditTouchTargetsInContainers(page, ["#mn-panel-left"]);
		expect(drawerTouch.failures).toEqual([]);
		await page.keyboard.press("Escape");
		await waitForTwoFrames(page);

		// Context, Action, and Search Sheets
		for (const [triggerSel, sheetSel] of [
			[".mn-mobile-context-trigger", "#mn-mobile-context-sheet"],
			[".mn-mobile-action-trigger", "#mn-mobile-action-sheet"],
			[".mn-mobile-search-trigger", "#mn-mobile-search-sheet"],
		]) {
			await page.locator(triggerSel).click();
			await page.locator(sheetSel).waitFor({ state: "visible", timeout: 5_000 });
			await waitForTwoFrames(page);
			const sheetTouch = await auditTouchTargetsInContainers(page, [sheetSel]);
			expect(sheetTouch.checked).toBeGreaterThan(2);
			expect(sheetTouch.failures, `Tablet touch target failure in ${sheetSel}`).toEqual([]);
			await page.keyboard.press("Escape");
			await page.locator(sheetSel).waitFor({ state: "hidden", timeout: 5_000 });
			await waitForTwoFrames(page);
		}
	});
});
