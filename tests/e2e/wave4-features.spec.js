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

async function waitForEditFrameVisible(page) {
	await page.waitForFunction(
		() => {
			const frames = Array.from(document.querySelectorAll(".tc-tiddler-edit-frame"));
			return frames.some((el) => {
				const st = window.getComputedStyle(el);
				return st.display !== "none" && parseFloat(st.opacity || "1") > 0.5;
			});
		},
		null,
		{ timeout: 10_000 }
	);
	await waitForTwoFrames(page);
}

async function auditVisibleStrokeSvgs(page, stateLabel) {
	const report = await page.evaluate(() => {
		const issues = [];
		let checked = 0;

		function isElementVisible(el) {
			if (!el) return false;
			let cur = el;
			while (cur && cur !== document.documentElement) {
				const st = window.getComputedStyle(cur);
				if (
					st.display === "none" ||
					st.visibility === "hidden" ||
					parseFloat(st.opacity || "1") === 0
				) {
					return false;
				}
				cur = cur.parentElement;
			}
			const rect = el.getBoundingClientRect();
			return rect.width > 0 && rect.height > 0;
		}

		for (const svg of document.querySelectorAll("svg")) {
			if (!isElementVisible(svg)) continue;
			const attrFill = (svg.getAttribute("fill") || "").trim().toLowerCase();
			if (attrFill !== "none") continue;
			checked++;
			const st = window.getComputedStyle(svg);
			const rect = svg.getBoundingClientRect();
			const cls =
				typeof svg.className === "string"
					? svg.className
					: (svg.className && svg.className.baseVal) || "";
			if (rect.width < 8 || rect.height < 8) {
				issues.push({ kind: "collapsed-svg", cls, w: rect.width, h: rect.height });
			}
			if (st.fill !== "none") {
				issues.push({ kind: "stroke-svg-filled", cls, compFill: st.fill });
			}
			if (st.stroke === "none" || st.stroke === "rgba(0, 0, 0, 0)") {
				issues.push({ kind: "stroke-svg-invisible", cls, compStroke: st.stroke });
			}
		}
		return { checked, issues };
	});

	expect(report.checked, `Expected visible stroke SVGs in '${stateLabel}'`).toBeGreaterThan(0);
	expect(report.issues, `Stroke SVG guardrail failures in '${stateLabel}'`).toEqual([]);
}

test.describe("Wave 4 Features E2E - Desktop (1440x900)", () => {
	test.beforeEach(async ({ page }, testInfo) => {
		test.skip(testInfo.project.name !== "desktop-chromium", "Desktop-only Wave 4 suite");
		await page.goto("/");
		await waitForSlipstreamReady(page);
		await openTiddler(page, "Welcome to Slipstream");
	});

	test("C1 Zen Mode: floating Ctrl+K search, Escape keeps Zen active, sticky edit title, dimmed toolbar, 42dvh bottom buffer, and draft stats pill", async ({
		page,
	}) => {
		// Ensure focus is on body/main (not an input) before pressing Alt+Shift+F
		await page.locator("#mn-main-content").focus();
		await waitForTwoFrames(page);

		await page.keyboard.press("Alt+Shift+F");
		await expect(page.locator(".mn-app-shell")).toHaveClass(/mn-zen-mode/);

		// Ctrl+K floats .mn-topbar-center & .mn-search-dropdown visible in Zen Mode
		await page.keyboard.press("Control+k");
		const topbarCenter = page.locator(".mn-topbar-center");
		const dropdown = page.locator(".mn-search-dropdown");
		await expect(topbarCenter).toBeVisible();
		await expect(dropdown).toBeVisible();
		await expect(page.locator(".mn-search-input")).toBeFocused();

		// Escape closes search WITHOUT exiting Zen Mode
		await page.keyboard.press("Escape");
		await waitForTwoFrames(page);
		await expect(dropdown).toBeHidden();
		await expect(page.locator(".mn-app-shell")).toHaveClass(/mn-zen-mode/);

		// Enter Edit Mode while still in Zen Mode via 'e' shortcut
		await page.locator("#mn-main-content").focus();
		await page.keyboard.press("e");
		await waitForEditFrameVisible(page);

		// Verify Zen Edit Mode invariants:
		// 1. Sticky .tc-tiddler-edit-title visible
		// 2. .tc-editor-toolbar dimmed (< 0.5) at rest and 1 on hover/focus
		// 3. .tc-tiddler-edit-frame padding-bottom >= 250px (42dvh at 900px = 378px)
		// 4. .mn-draft-stats-pill visible
		await page.mouse.move(20, 20);
		await page.locator(".tc-tiddler-edit-frame input.tc-titlebar").blur().catch(() => {});
		await waitForTwoFrames(page);

		const editTitle = page.locator(".mn-story-container .tc-tiddler-edit-frame .tc-tiddler-edit-title").first();
		await expect(editTitle).toBeVisible();
		const editTitlePos = await editTitle.evaluate((el) => window.getComputedStyle(el).position);
		expect(editTitlePos).toBe("sticky");

		const toolbar = page.locator(".mn-story-container .tc-tiddler-edit-frame .tc-editor-toolbar").first();
		await expect(toolbar).toBeVisible();
		const restOpacity = await toolbar.evaluate((el) => parseFloat(window.getComputedStyle(el).opacity || "1"));
		expect(restOpacity).toBeLessThan(0.5);

		await toolbar.hover();
		await page.waitForFunction(
			() => {
				const el = document.querySelector(".mn-story-container .tc-tiddler-edit-frame .tc-editor-toolbar");
				return el && parseFloat(window.getComputedStyle(el).opacity || "0") > 0.95;
			},
			null,
			{ timeout: 3_000 }
		);
		const hoverOpacity = await toolbar.evaluate((el) => parseFloat(window.getComputedStyle(el).opacity || "0"));
		expect(hoverOpacity).toBeGreaterThanOrEqual(0.95);

		const padBottom = await page
			.locator(".mn-story-container .tc-tiddler-edit-frame")
			.first()
			.evaluate((el) => parseFloat(window.getComputedStyle(el).paddingBottom || "0"));
		expect(padBottom).toBeGreaterThanOrEqual(250);

		const statsPill = page.locator(".mn-draft-stats-pill");
		await expect(statsPill).toBeVisible();
		await expect(statsPill).toContainText(/\d+\s+words?/);

		// Cancel draft and exit Zen Mode cleanly
		await page.locator('.tc-tiddler-edit-frame button[aria-label="Discard changes to this tiddler"]').first().click();
		await waitForTwoFrames(page);
		await page.locator(".mn-zen-exit-pill").click();
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-app-shell")).not.toHaveClass(/mn-zen-mode/);
	});

	test("C2 Breadcrumbs & History Popover: Document Mode keeps ancestor separators visible while hiding current sep, and History Popover navigates", async ({
		page,
	}) => {
		await page.evaluate(() => {
			window.$tw.wiki.addTiddler({ title: "W4CrumbRoot", text: "Root note" });
			window.$tw.wiki.addTiddler({ title: "W4CrumbParent", parent: "W4CrumbRoot", text: "Parent note" });
			window.$tw.wiki.addTiddler({ title: "W4CrumbChild", parent: "W4CrumbParent", text: "Child note" });
		});

		await openTiddler(page, "Knowledge Base");
		await openTiddler(page, "W4CrumbRoot");
		await openTiddler(page, "W4CrumbChild");

		// Document Mode hides .mn-breadcrumb-sep-current + .mn-breadcrumb-current, while keeping ancestor .mn-breadcrumb-sep visible
		const crumbReport = await page.evaluate(() => {
			const ancestorSeps = Array.from(
				document.querySelectorAll(".mn-topbar .mn-breadcrumb-sep:not(.mn-breadcrumb-sep-current)")
			).map((el) => ({
				display: window.getComputedStyle(el).display,
				width: el.getBoundingClientRect().width,
			}));
			const curSep = document.querySelector(".mn-topbar .mn-breadcrumb-sep-current");
			const curTitle = document.querySelector(".mn-topbar .mn-breadcrumb-current");
			return {
				ancestorSeps,
				curSepDisplay: curSep ? window.getComputedStyle(curSep).display : null,
				curTitleDisplay: curTitle ? window.getComputedStyle(curTitle).display : null,
			};
		});

		expect(crumbReport.ancestorSeps.length).toBeGreaterThanOrEqual(2);
		for (const sep of crumbReport.ancestorSeps) {
			expect(sep.display).not.toBe("none");
			expect(sep.width).toBeGreaterThan(0);
		}
		expect(crumbReport.curSepDisplay).toBe("none");
		expect(crumbReport.curTitleDisplay).toBe("none");

		// History Popover opens and navigates to a recent stop
		const histBtn = page.locator(".mn-history-popover-btn");
		await expect(histBtn).toBeVisible();
		await histBtn.click();
		await waitForTwoFrames(page);

		const popover = page.locator(".mn-history-popover");
		await expect(popover).toBeVisible();
		await expect(popover).toContainText("Recent Stops");
		const stopBtn = popover.locator(".mn-history-popover-item", { hasText: /Knowledge Base|Index/ }).first();
		await expect(stopBtn).toBeVisible();
		await stopBtn.click();
		await waitForTwoFrames(page);

		expect(await getActiveTiddler(page)).toBe("Knowledge Base");
	});

	test("C3 & C4 Connections v2.5: Focus Card stats, Transcluded In, Outgoing/Missing links, and > 6 backlink filter/sort", async ({
		page,
	}) => {
		await page.evaluate(() => {
			const hub = "W4E2EHub";
			window.$tw.wiki.addTiddler({
				title: hub,
				modified: "20260210120000000",
				text:
					Array.from({ length: 240 }, (_, i) => `proseword${i}`).join(" ") +
					"\n\nLinks: [[Welcome to Slipstream]] and [[W4E2EMissingGhost]].",
			});
			window.$tw.wiki.addTiddler({
				title: "W4E2ETranscluder",
				text: `Transcludes hub: {{${hub}}}`,
			});
			const sources = [
				["W4E2EBackAlpha", "20260101000000000", `Alpha links [[${hub}]]`],
				["W4E2EBackBravo", "20260102000000000", `Bravo links [[${hub}]]`],
				["W4E2EBackCharlie", "20260103000000000", `Charlie links [[${hub}]]`],
				["W4E2EBackDelta", "20260104000000000", `Delta links [[${hub}]]`],
				["W4E2EBackEcho", "20260105000000000", `Echo links [[${hub}]]`],
				["W4E2EBackFoxtrot", "20260106000000000", `Foxtrot links [[${hub}]]`],
				["W4E2EBackZulu", "20260225120000000", `Newest specialneedle links [[${hub}]]`],
			];
			for (const [title, modified, text] of sources) {
				window.$tw.wiki.addTiddler({ title, modified, text });
			}
			window.$tw.wiki.addTiddler({ title: "$:/state/slipstream/right-panel", text: "yes" });
			window.$tw.wiki.addTiddler({ title: "$:/state/slipstream/inspector-tab", text: "Backlinks" });
		});

		await openTiddler(page, "W4E2EHub");

		// C3: Focus Card stats line renders words & min read
		const statsLine = page.locator("#mn-panel-right .mn-inspector-stats-line");
		await expect(statsLine).toBeVisible();
		await expect(statsLine).toContainText("words");
		await expect(statsLine).toContainText("min read");

		// C4: Transcluded In section
		const transSection = page.locator("#mn-panel-right .mn-transcluded-in-section");
		await expect(transSection).toBeVisible();
		await expect(transSection).toContainText("Transcluded In (1)");
		await expect(transSection).toContainText("W4E2ETranscluder");

		// C4: Collapsible Outgoing Links + dashed .mn-missing-link-chip
		const outSection = page.locator("#mn-panel-right .mn-outgoing-links-section");
		await expect(outSection).toBeVisible();
		await outSection.locator("summary").click();
		await waitForTwoFrames(page);
		const missingChip = outSection.locator(".mn-missing-link-chip", { hasText: "W4E2EMissingGhost" });
		await expect(missingChip).toBeVisible();
		const chipBorderStyle = await missingChip.evaluate((el) => window.getComputedStyle(el).borderStyle);
		expect(chipBorderStyle).toContain("dashed");

		// C4: > 6 backlinks sort (A-Z -> Recent) & volatile filter
		const sortBtn = page.locator("#mn-panel-right .mn-backlinks-sort-btn");
		await expect(sortBtn).toBeVisible();
		await expect(sortBtn).toHaveText("A-Z");

		const titlesAZ = await page
			.locator("#mn-panel-right .mn-inspector-tabpanel > .mn-backlink-card .mn-backlink-title")
			.allTextContents();
		expect(titlesAZ[0]).toBe("W4E2EBackAlpha");
		expect(titlesAZ[titlesAZ.length - 1]).toBe("W4E2EBackZulu");

		await sortBtn.click();
		await waitForTwoFrames(page);
		await expect(sortBtn).toHaveText("Recent");
		const titlesRecent = await page
			.locator("#mn-panel-right .mn-inspector-tabpanel > .mn-backlink-card .mn-backlink-title")
			.allTextContents();
		expect(titlesRecent[0]).toBe("W4E2EBackZulu");

		// Filter narrows cards live
		const filterInput = page.locator("#mn-panel-right .mn-backlinks-filter-input");
		await filterInput.fill("specialneedle");
		// Wait past TW5 400ms volatile throttle
		await expect(
			page.locator("#mn-panel-right .mn-inspector-tabpanel > .mn-backlink-card")
		).toHaveCount(1, { timeout: 3_000 });
		await expect(
			page.locator("#mn-panel-right .mn-inspector-tabpanel > .mn-backlink-card .mn-backlink-title")
		).toHaveText("W4E2EBackZulu");
	});

	test("C5 1100x800 Side-Peek Drawer: fixed z-index 468, backdrop, Split Back history, Lock to Primary, Live Draft Preview, and Escape dismiss", async ({
		page,
	}) => {
		await page.evaluate(() => {
			window.$tw.wiki.addTiddler({
				title: "W4SplitAlpha",
				text: "Alpha split note linking to [[W4SplitBeta]] and [[W4SplitGamma]].",
			});
			window.$tw.wiki.addTiddler({
				title: "W4SplitBeta",
				text: "Beta split note linking to [[W4SplitGamma]].",
			});
			window.$tw.wiki.addTiddler({
				title: "W4SplitGamma",
				text: "Gamma destination note.",
			});
		});

		await setViewportAndSync(page, 1100, 800);
		await openTiddler(page, "Welcome to Slipstream");

		// Open Split View via PinnedTiddlerBar Split button and choose W4SplitAlpha
		await page.locator(".mn-split-toggle-btn").click();
		await waitForTwoFrames(page);

		await expect(page.locator(".mn-app-shell")).toHaveClass(/mn-split-active/);
		await expect(page.locator(".mn-app-shell")).toHaveClass(/mn-split-peek-mode/);
		await expect(page.locator(".mn-split-peek-backdrop")).toBeVisible();

		const splitPane = page.locator(".mn-split-pane");
		await expect(splitPane).toBeVisible();
		const peekStyle = await splitPane.evaluate((el) => {
			const st = window.getComputedStyle(el);
			return { position: st.position, zIndex: parseInt(st.zIndex, 10) };
		});
		expect(peekStyle.position).toBe("fixed");
		expect(peekStyle.zIndex).toBe(468);

		// Filter & select W4SplitAlpha in Split picker
		await splitPane.locator(".mn-split-picker-search").fill("W4SplitAlpha");
		await splitPane.locator(".mn-split-picker-item", { hasText: "W4SplitAlpha" }).first().click();
		await waitForTwoFrames(page);
		await expect(splitPane.locator(".mn-split-pane-title")).toContainText("W4SplitAlpha");

		// Click link to W4SplitBeta inside SplitPane -> navigates secondary pane & pushes history
		await splitPane.locator("a.tc-tiddlylink", { hasText: "W4SplitBeta" }).first().click();
		await waitForTwoFrames(page);
		await expect(splitPane.locator(".mn-split-pane-title")).toContainText("W4SplitBeta");

		// Split Back button appears and unwinds history back to W4SplitAlpha
		const splitBackBtn = splitPane.locator(".mn-split-back-btn");
		await expect(splitBackBtn).toBeVisible();
		await splitBackBtn.click();
		await waitForTwoFrames(page);
		await expect(splitPane.locator(".mn-split-pane-title")).toContainText("W4SplitAlpha");

		// Toggle Lock -> clicking W4SplitGamma inside SplitPane routes to Primary instead of replacing Split
		const lockBtn = splitPane.locator(".mn-split-lock-btn");
		await expect(lockBtn).toBeVisible();
		await lockBtn.click();
		await waitForTwoFrames(page);
		await expect(lockBtn).toHaveClass(/mn-split-lock-active/);

		await splitPane.locator("a.tc-tiddlylink", { hasText: "W4SplitGamma" }).first().click();
		await waitForTwoFrames(page);
		expect(await getActiveTiddler(page)).toBe("W4SplitGamma");
		await expect(splitPane.locator(".mn-split-pane-title")).toContainText("W4SplitAlpha");

		// Live Draft Preview: edit Primary note (W4SplitGamma) via 'e' shortcut while Side-Peek is open, click Live Preview toggle, verify live update
		await page.locator("#mn-main-content").focus();
		await page.keyboard.press("e");
		await waitForEditFrameVisible(page);

		const previewBtn = splitPane.locator(".mn-split-preview-btn");
		await expect(previewBtn).toBeVisible();
		await previewBtn.click();
		await waitForTwoFrames(page);
		await expect(splitPane.locator(".mn-split-live-preview-body")).toBeVisible();
		await expect(splitPane.locator(".mn-split-live-preview-body")).toContainText("Gamma destination note.");

		// Update draft text and assert Live Preview reflects edits live
		await page.evaluate(() => {
			const draft = window.$tw.wiki.filterTiddlers("[has[draft.of]]")[0];
			if (draft) {
				window.$tw.wiki.setText(draft, "text", undefined, "Live updated preview marker 7744.");
			}
		});
		await waitForTwoFrames(page);
		await expect(splitPane.locator(".mn-split-live-preview-body")).toContainText(
			"Live updated preview marker 7744."
		);

		// Save draft via native Ctrl+Enter inside edit titlebar -> exits draft cleanly & Live Preview auto-clears while Side-Peek stays open
		const titleInput = page.locator(".tc-tiddler-edit-frame input.tc-titlebar").first();
		await titleInput.focus();
		await page.keyboard.press("Control+Enter");
		await waitForTwoFrames(page);
		await expect(splitPane.locator(".mn-split-live-preview-body")).toHaveCount(0);
		await expect(splitPane).toBeVisible();

		// Escape dismisses Side-Peek drawer cleanly
		await page.locator("#mn-main-content").focus();
		await page.keyboard.press("Escape");
		await waitForTwoFrames(page);
		await expect(splitPane).toBeHidden();
		await expect(page.locator(".mn-app-shell")).not.toHaveClass(/mn-split-active/);
	});

	test("C6 Undo Close & DesktopTabBar Polish: pin dot, Reopen button, Alt+Shift+T reopen, and middle-click close", async ({
		page,
	}) => {
		await openTiddler(page, "Welcome to Slipstream");
		await openTiddler(page, "Knowledge Base");
		await openTiddler(page, "Writing & Typography");

		// Collapse LeftNav so DesktopTabBar appears in auto mode
		await page.locator('button[aria-label="Toggle Navigation"]').click();
		await waitForTwoFrames(page);
		const tabbar = page.locator(".mn-desktop-tabbar");
		await expect(tabbar).toBeVisible();

		// Pinned note (Welcome to Slipstream) shows .mn-desktop-tab-pin-dot
		await expect(
			tabbar.locator('.mn-desktop-tab-btn[data-tiddler-title="Welcome to Slipstream"] .mn-desktop-tab-pin-dot')
		).toBeVisible();

		// Close Knowledge Base -> .mn-desktop-tab-reopen-btn appears
		await tabbar.locator('button[aria-label="Close Knowledge Base"]').click();
		await waitForTwoFrames(page);
		await expect(tabbar.locator('.mn-desktop-tab-btn[data-tiddler-title="Knowledge Base"]')).toHaveCount(0);
		await expect(tabbar.locator(".mn-desktop-tab-reopen-btn")).toBeVisible();

		// Alt+Shift+T reopens Knowledge Base
		await page.locator("#mn-main-content").focus();
		await page.keyboard.press("Alt+Shift+T");
		await waitForTwoFrames(page);
		await expect(tabbar.locator('.mn-desktop-tab-btn[data-tiddler-title="Knowledge Base"]')).toBeVisible();
		expect(await getActiveTiddler(page)).toBe("Knowledge Base");

		// Middle-click (button: "middle") closes Writing & Typography tab
		const writingTab = tabbar.locator('.mn-desktop-tab-btn[data-tiddler-title="Writing & Typography"]');
		await expect(writingTab).toBeVisible();
		await writingTab.click({ button: "middle" });
		await waitForTwoFrames(page);
		await expect(tabbar.locator('.mn-desktop-tab-btn[data-tiddler-title="Writing & Typography"]')).toHaveCount(0);
	});

	test("C7 <$ss.embed> R-4 Portability & Lazy Code Copy: hover-only injection, clean clipboard copy, and Vanilla Ctrl+Shift+L teardown/portability", async ({
		page,
	}) => {
		await page.evaluate(() => {
			window.__w4CopiedText = null;
			const clipMock = {
				writeText: (txt) => {
					window.__w4CopiedText = txt;
					return Promise.resolve();
				},
			};
			try {
				Object.defineProperty(navigator, "clipboard", {
					value: clipMock,
					configurable: true,
				});
			} catch (e) {
				navigator.clipboard.writeText = clipMock.writeText;
			}
			window.$tw.wiki.addTiddler({
				title: "W4EmbedCodeNote",
				text: [
					"Embed test:",
					"",
					'<$ss.embed tiddler="Writing & Typography"/>',
					"",
					"```js",
					'const greet = "hello slipstream";',
					"console.log(greet);",
					"```",
				].join("\n"),
			});
		});

		await openTiddler(page, "W4EmbedCodeNote");

		// Embed renders inside Slipstream
		const embed = page.locator('.tc-tiddler-frame[data-tiddler-title="W4EmbedCodeNote"] .mn-embed').first();
		await expect(embed).toBeVisible();
		await expect(embed.locator(".mn-embed-split-btn")).toBeVisible();

		// 0 .mn-code-copy-btn exist BEFORE hovering <pre><code>
		await expect(page.locator(".mn-code-copy-btn")).toHaveCount(0);

		// Hover <pre> -> .mn-code-copy-btn appears with fill === "none" SVG
		const preBlock = page.locator('.tc-tiddler-frame[data-tiddler-title="W4EmbedCodeNote"] .tc-tiddler-body pre').first();
		await expect(preBlock).toBeVisible();
		await preBlock.hover();
		await waitForTwoFrames(page);

		const copyBtn = preBlock.locator(".mn-code-copy-btn");
		await expect(copyBtn).toBeVisible();
		const svgCheck = await copyBtn.locator("svg").evaluate((svg) => {
			const st = window.getComputedStyle(svg);
			return { fill: st.fill, stroke: st.stroke, cls: svg.getAttribute("class") || "" };
		});
		expect(svgCheck.fill).toBe("none");
		expect(svgCheck.stroke).not.toBe("none");
		expect(svgCheck.stroke).not.toBe("rgba(0, 0, 0, 0)");

		// Click copies clean code without button text and sets data-copied="yes"
		await copyBtn.click();
		await waitForTwoFrames(page);
		await expect(copyBtn).toHaveAttribute("data-copied", "yes");
		const copied = await page.evaluate(() => window.__w4CopiedText);
		expect(copied.trim()).toBe('const greet = "hello slipstream";\nconsole.log(greet);');

		// Switch layout via Ctrl+Shift+L to Standard (Vanilla)
		await switchLayoutViaShortcut(page, "Standard", STANDARD_LAYOUT);

		// 1. Injected .mn-code-copy-btn is REMOVED on detach()
		await expect(page.locator(".mn-code-copy-btn")).toHaveCount(0);

		// 2. <$ss.embed> KEEPS visible card border & background in Vanilla per Ruling R-4
		const vanillaEmbedStyle = await page
			.locator(".mn-embed")
			.first()
			.evaluate((el) => {
				const st = window.getComputedStyle(el);
				return {
					borderWidth: parseFloat(st.borderTopWidth || "0"),
					borderStyle: st.borderTopStyle,
					bg: st.backgroundColor,
				};
			});
		expect(vanillaEmbedStyle.borderWidth).toBeGreaterThan(0);
		expect(vanillaEmbedStyle.borderStyle).not.toBe("none");
		expect(vanillaEmbedStyle.bg).not.toBe("rgba(0, 0, 0, 0)");

		// Restore Slipstream layout
		await switchLayoutViaShortcut(page, "Slipstream", SLIPSTREAM_LAYOUT);
	});

	test("O5 Template Picker: absent with 0 templates, chevron appears with template and creates clean draft", async ({
		page,
	}) => {
		// 0 templates -> chevron absent
		await expect(page.locator(".mn-template-picker-btn")).toHaveCount(0);

		// Inject a template tagged $:/tags/Slipstream/Template
		await page.evaluate(() => {
			window.$tw.wiki.addTiddler({
				title: "W4E2EReviewTemplate",
				caption: "Weekly Review",
				tags: ["$:/tags/Slipstream/Template", "Review"],
				status: "Draft",
				text: "! Weekly Review\n\n* Wins\n* Next steps",
			});
		});
		await waitForTwoFrames(page);

		const pickerBtn = page.locator(".mn-template-picker-btn");
		await expect(pickerBtn).toBeVisible();
		await pickerBtn.click();
		await waitForTwoFrames(page);

		const dropdown = page.locator(".mn-template-picker-dropdown");
		await expect(dropdown).toBeVisible();
		await dropdown.locator(".mn-template-picker-item", { hasText: "Weekly Review" }).click();
		await waitForEditFrameVisible(page);

		const draftCheck = await page.evaluate(() => {
			const drafts = window.$tw.wiki.filterTiddlers("[has[draft.of]]");
			if (!drafts.length) return null;
			const tid = window.$tw.wiki.getTiddler(drafts[0]);
			return {
				text: tid.fields.text,
				status: tid.fields.status,
				tags: tid.fields.tags || [],
			};
		});
		expect(draftCheck).not.toBeNull();
		expect(draftCheck.text).toBe("! Weekly Review\n\n* Wins\n* Next steps");
		expect(draftCheck.status).toBe("Draft");
		expect(draftCheck.tags).toContain("Review");
		expect(draftCheck.tags).not.toContain("$:/tags/Slipstream/Template");

		await page.locator('.tc-tiddler-edit-frame button[aria-label="Discard changes to this tiddler"]').first().click();
		await waitForTwoFrames(page);
	});

	test("O1-O4 Opt-In Features & Print/SVG Guardrails: FloatingToc, NoteFooter, Properties Drawer, Typography, @media print, and SVG audit", async ({
		page,
	}) => {
		await page.evaluate(() => {
			window.$tw.wiki.addTiddler({
				title: "W4OptInNote",
				status: "Active",
				"due-date": "2026-08-01",
				text: [
					"! Heading One",
					"",
					"Paragraph one for opt-in feature testing.",
					"",
					"!! Heading Two",
					"",
					"Paragraph two with rich content.",
					"",
					"!!! Heading Three",
					"",
					"Paragraph three to satisfy the three-heading threshold.",
				].join("\n"),
			});
			window.$tw.wiki.addTiddler({
				title: "W4OptInBacklinker",
				text: "Links back to [[W4OptInNote]].",
			});
			window.$tw.wiki.addTiddler({ title: "$:/config/slipstream/floating-toc", text: "always" });
			window.$tw.wiki.addTiddler({ title: "$:/config/slipstream/backlinks-footer", text: "expanded" });
			window.$tw.wiki.addTiddler({ title: "$:/config/slipstream/properties-style", text: "drawer" });
			window.$tw.wiki.addTiddler({ title: "$:/config/slipstream/reading-font", text: "serif" });
			window.$tw.wiki.addTiddler({ title: "$:/config/slipstream/reading-scale", text: "large" });
			window.$tw.wiki.addTiddler({ title: "$:/config/slipstream/reading-progress", text: "on" });
		});

		await openTiddler(page, "W4OptInNote");

		// O1: FloatingToc visible at 1440px, hidden at 1200px (< 1280px)
		const floatingToc = page.locator(".mn-floating-toc");
		await expect(floatingToc).toBeVisible();

		await setViewportAndSync(page, 1200, 900);
		await expect(floatingToc).toBeHidden();

		await setViewportAndSync(page, 1440, 900);
		await expect(floatingToc).toBeVisible();

		// O2: NoteFooter visible in Slipstream
		const noteFooter = page.locator('.tc-tiddler-frame[data-tiddler-title="W4OptInNote"] .mn-note-footer');
		await expect(noteFooter).toBeVisible();
		await expect(noteFooter).toContainText("W4OptInBacklinker");

		// O3: Properties Drawer opens and renders 2-column grid
		const drawer = page.locator('.tc-tiddler-frame[data-tiddler-title="W4OptInNote"] .mn-props-drawer');
		await expect(drawer).toBeVisible();
		await drawer.locator("summary").click();
		await waitForTwoFrames(page);
		const gridCols = await drawer
			.locator(".mn-props-drawer-grid")
			.evaluate((el) => window.getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length);
		expect(gridCols).toBe(2);

		// O4: Typography serif + large scale + progress hairline
		const shell = page.locator(".mn-app-shell");
		await expect(shell).toHaveAttribute("data-reading-font", "serif");
		await expect(shell).toHaveAttribute("data-reading-scale", "large");
		await expect(page.locator(".mn-read-progress-bar")).toHaveCount(1);

		const typoStyles = await page
			.locator('.tc-tiddler-frame[data-tiddler-title="W4OptInNote"] .tc-tiddler-body')
			.evaluate((el) => {
				const st = window.getComputedStyle(el);
				return {
					fontFamily: st.fontFamily.toLowerCase(),
					fontSize: parseFloat(st.fontSize || "0"),
				};
			});
		expect(typoStyles.fontFamily).toMatch(/serif|georgia|newsreader/);
		expect(typoStyles.fontSize).toBeGreaterThanOrEqual(17);

		// SVG guardrail audit across all active Wave 4 features
		await auditVisibleStrokeSvgs(page, "wave4-optin-all-active");

		// @media print hides Wave 4 interactive chrome
		await page.emulateMedia({ media: "print" });
		await waitForTwoFrames(page);
		const printDisplays = await page.evaluate(() => {
			const check = (sel) => {
				const el = document.querySelector(sel);
				return el ? window.getComputedStyle(el).display : "absent";
			};
			return {
				floatingToc: check(".mn-floating-toc"),
				progressBar: check(".mn-read-progress-bar"),
				propsAdd: check(".mn-props-drawer-add"),
			};
		});
		expect(printDisplays.floatingToc).toBe("none");
		expect(printDisplays.progressBar).toBe("none");
		expect(printDisplays.propsAdd).toBe("none");

		await page.emulateMedia({ media: "screen" });
		await waitForTwoFrames(page);

		// O2: NoteFooter is strictly layout-gated (0 output on Vanilla)
		await switchLayoutViaShortcut(page, "Standard", STANDARD_LAYOUT);
		await expect(page.locator(".mn-note-footer")).toHaveCount(0);
		await switchLayoutViaShortcut(page, "Slipstream", SLIPSTREAM_LAYOUT);
	});
});

test.describe("Wave 4 Features E2E - Mobile (390x844)", () => {
	test.beforeEach(async ({ page }, testInfo) => {
		test.skip(testInfo.project.name !== "mobile-chromium", "Mobile-only Wave 4 suite");
		await page.goto("/");
		await waitForSlipstreamReady(page);
	});

	test("C2 Mobile Back Button: hidden initially, appears >= 44x44px after navigating, and navigates back on tap", async ({
		page,
	}) => {
		// Reset history stack to a single initial entry so nav-can-back is "no"
		await page.evaluate(() => {
			const mod = window.$tw.modules.execute("$:/plugins/mblackman/slipstream/startup/sync-history.js");
			mod.resetNavHistory();
			window.$tw.wiki.addTiddler({ title: "$:/StoryList", list: ["Welcome to Slipstream"] });
			window.$tw.wiki.setTiddlerData(
				"$:/HistoryList",
				[{ title: "Welcome to Slipstream" }],
				{ "current-tiddler": "Welcome to Slipstream" }
			);
			mod.recordNavigation("Welcome to Slipstream", window.$tw.wiki);
		});
		await waitForTwoFrames(page);

		const mobileBackBtn = page.locator(".mn-mobile-back-btn");
		await expect(mobileBackBtn).toHaveCount(0);

		// Navigate to Knowledge Base -> .mn-mobile-back-btn appears with >= 44x44px tap target
		await openTiddler(page, "Knowledge Base");
		await expect(mobileBackBtn).toBeVisible();
		const box = await mobileBackBtn.boundingBox();
		expect(box).not.toBeNull();
		expect(box.width).toBeGreaterThanOrEqual(43.5);
		expect(box.height).toBeGreaterThanOrEqual(43.5);

		// Verify stroke SVG inside mobile back button passes fill="none" guardrail
		await auditVisibleStrokeSvgs(page, "mobile-wave4-back-btn");

		// Tap mobile back button -> returns to Welcome to Slipstream
		await mobileBackBtn.click();
		await waitForTwoFrames(page);
		expect(await getActiveTiddler(page)).toBe("Welcome to Slipstream");
	});
});
