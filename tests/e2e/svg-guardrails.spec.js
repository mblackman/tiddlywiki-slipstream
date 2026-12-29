"use strict";

const { test, expect } = require("@playwright/test");
const {
	LIGHT_PALETTE,
	DARK_PALETTE,
	waitForSlipstreamReady,
	waitForTwoFrames,
	setPalette,
	openTiddler,
} = require("./helpers/wiki");

const PALETTES = [
	["SlipstreamLight", LIGHT_PALETTE],
	["SlipstreamDark", DARK_PALETTE],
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

async function auditVisibleSvgs(page, stateLabel) {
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
			checked++;
			const st = window.getComputedStyle(svg);
			const rect = svg.getBoundingClientRect();
			const cls =
				typeof svg.className === "string"
					? svg.className
					: (svg.className && svg.className.baseVal) || "";

			if (rect.width < 8 || rect.height < 8) {
				issues.push({
					kind: "collapsed-svg",
					cls,
					width: Math.round(rect.width * 10) / 10,
					height: Math.round(rect.height * 10) / 10,
				});
				continue;
			}

			const attrFill = (svg.getAttribute("fill") || "").trim().toLowerCase();
			const attrStroke = (svg.getAttribute("stroke") || "").trim().toLowerCase();

			if (attrFill === "none") {
				if (st.fill !== "none") {
					issues.push({
						kind: "stroke-svg-filled",
						cls,
						parent: svg.parentElement ? svg.parentElement.className : "",
						compFill: st.fill,
						compStroke: st.stroke,
					});
				}
				if (st.stroke === "none" || st.stroke === "rgba(0, 0, 0, 0)") {
					issues.push({
						kind: "stroke-svg-invisible",
						cls,
						compStroke: st.stroke,
					});
				}

				for (const shape of svg.querySelectorAll(
					"path, rect, circle, ellipse, polygon, polyline"
				)) {
					const shAttrFill = (shape.getAttribute("fill") || "").trim().toLowerCase();
					const shFill = window.getComputedStyle(shape).fill;
					if (!shAttrFill || shAttrFill === "none") {
						if (shFill !== "none") {
							issues.push({
								kind: "child-stroke-filled",
								cls,
								tag: shape.tagName,
								compFill: shFill,
							});
						}
					} else if (shFill === "none" || shFill === "rgba(0, 0, 0, 0)") {
						issues.push({
							kind: "mixed-child-fill-lost",
							cls,
							tag: shape.tagName,
							attrFill: shAttrFill,
							compFill: shFill,
						});
					}
				}
			} else {
				for (const shape of svg.querySelectorAll(
					"path, rect, circle, ellipse, polygon, polyline"
				)) {
					if ((shape.getAttribute("fill") || "").trim().toLowerCase() === "none") {
						const shFill = window.getComputedStyle(shape).fill;
						if (shFill !== "none") {
							issues.push({
								kind: "child-fill-none-clobbered",
								cls,
								tag: shape.tagName,
								compFill: shFill,
							});
						}
					}
				}
				if (!attrStroke && (st.fill === "none" || st.fill === "rgba(0, 0, 0, 0)")) {
					issues.push({
						kind: "filled-svg-invisible",
						cls,
						compFill: st.fill,
					});
				}
			}
		}

		return { checked, issues };
	});

	expect(report.checked, `Expected visible SVGs in state '${stateLabel}'`).toBeGreaterThan(0);
	expect(report.issues, `SVG integrity failures in state '${stateLabel}'`).toEqual([]);
}

async function injectLucideSlotProbes(page) {
	await page.evaluate(() => {
		const makeSvg = (slot) =>
			`<svg class="test-lucide-probe" data-probe-slot="${slot}" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/></svg>`;

		const wiki = window.$tw.wiki;

		// 1. $:/tags/ViewToolbar
		wiki.addTiddler({
			title: "$:/test/lucide-viewtoolbar",
			tags: "$:/tags/ViewToolbar",
			caption: "Lucide View Probe",
			text: `<$button class="tc-btn-invisible" tooltip="Lucide View Probe" aria-label="Lucide View Probe">${makeSvg("view-toolbar")}<$list filter="[<tv-config-toolbar-text>match[yes]]"><span class="tc-btn-text">LucideView</span></$list></$button>`,
		});

		// 2. $:/tags/PageControls
		wiki.addTiddler({
			title: "$:/test/lucide-pagecontrols",
			tags: "$:/tags/PageControls",
			caption: "Lucide PageControl Probe",
			text: `<$button class="tc-btn-invisible" tooltip="Lucide PageControl Probe" aria-label="Lucide PageControl Probe">${makeSvg("page-controls")}</$button>`,
		});

		// 3. $:/tags/EditorToolbar
		wiki.addTiddler({
			title: "$:/test/lucide-editor-icon",
			text: makeSvg("editor-toolbar"),
		});
		wiki.addTiddler({
			title: "$:/test/lucide-editortoolbar",
			tags: "$:/tags/EditorToolbar",
			icon: "$:/test/lucide-editor-icon",
			caption: "Lucide Editor Probe",
			description: "Lucide Editor Probe",
			condition: "[<targetTiddler>!has[type]] [<targetTiddler>get[type]prefix[text/vnd.tiddlywiki]]",
			text: "",
		});

		// 4. $:/tags/Slipstream/Command
		wiki.addTiddler({
			title: "$:/test/lucide-command-icon",
			text: makeSvg("command"),
		});
		wiki.addTiddler({
			title: "$:/test/lucide-command",
			tags: "$:/tags/Slipstream/Command",
			caption: "Lucide Probe Command",
			description: "Test stroke icon in Command Palette",
			category: "Probe",
			icon: "$:/test/lucide-command-icon",
			text: "",
		});

		// 5. $:/tags/Slipstream/TopBar
		wiki.addTiddler({
			title: "$:/test/lucide-topbar",
			tags: "$:/tags/Slipstream/TopBar",
			"ss-slot": "right",
			text: `<$button class="mn-pill-btn tc-btn-invisible" aria-label="Lucide TopBar Probe">${makeSvg("topbar")}</$button>`,
		});

		// 6. $:/tags/Slipstream/BottomBar
		wiki.addTiddler({
			title: "$:/test/lucide-bottombar",
			tags: "$:/tags/Slipstream/BottomBar",
			"ss-placement": "bar",
			text: `<$button class="mn-mobile-nav-btn" aria-label="Lucide BottomBar Probe"><span class="mn-mobile-nav-icon-wrap">${makeSvg("bottombar")}</span><span class="mn-nav-label">Probe</span></$button>`,
		});

		// 7. .tc-drop-down (via hidden ViewToolbar item surfaced inside More Actions dropdown)
		wiki.addTiddler({
			title: "$:/test/lucide-dropdown-item",
			tags: "$:/tags/ViewToolbar",
			caption: "Lucide Dropdown Probe",
			text: `<$button class="tc-btn-invisible" aria-label="Lucide Dropdown Probe">${makeSvg("dropdown")}<span class="tc-btn-text">LucideDropdown</span></$button>`,
		});
		wiki.addTiddler({
			title: "$:/config/ViewToolbarButtons/Visibility/$:/test/lucide-dropdown-item",
			text: "hide",
		});
	});
	await waitForTwoFrames(page);
}

async function assertLucideProbeSlot(page, slotName, contextLabel) {
	const result = await page.evaluate((slot) => {
		const svgs = Array.from(
			document.querySelectorAll(`svg.test-lucide-probe[data-probe-slot="${slot}"]`)
		).filter((el) => {
			let cur = el;
			while (cur && cur !== document.documentElement) {
				const st = window.getComputedStyle(cur);
				if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity || "1") === 0) {
					return false;
				}
				cur = cur.parentElement;
			}
			const r = el.getBoundingClientRect();
			return r.width > 0 && r.height > 0;
		});

		return svgs.map((svg) => {
			const svgStyle = window.getComputedStyle(svg);
			const circle = svg.querySelector("circle");
			const circleStyle = circle ? window.getComputedStyle(circle) : null;
			const rect = svg.getBoundingClientRect();
			return {
				width: rect.width,
				height: rect.height,
				svgFill: svgStyle.fill,
				svgStroke: svgStyle.stroke,
				circleFill: circleStyle ? circleStyle.fill : null,
				circleStroke: circleStyle ? circleStyle.stroke : null,
			};
		});
	}, slotName);

	expect(
		result.length,
		`Expected visible Lucide probe in slot '${slotName}' (${contextLabel})`
	).toBeGreaterThan(0);

	for (const probe of result) {
		expect(probe.width, `${slotName} (${contextLabel}) width`).toBeGreaterThanOrEqual(8);
		expect(probe.height, `${slotName} (${contextLabel}) height`).toBeGreaterThanOrEqual(8);
		expect(probe.svgFill, `${slotName} (${contextLabel}) <svg> fill must stay 'none'`).toBe("none");
		expect(probe.svgStroke, `${slotName} (${contextLabel}) <svg> stroke must be visible`).not.toBe("none");
		expect(probe.svgStroke, `${slotName} (${contextLabel}) <svg> stroke must be opaque`).not.toBe("rgba(0, 0, 0, 0)");
		expect(probe.circleFill, `${slotName} (${contextLabel}) <circle> fill must stay 'none'`).toBe("none");
		expect(probe.circleStroke, `${slotName} (${contextLabel}) <circle> stroke must be visible`).not.toBe("none");
		expect(probe.circleStroke, `${slotName} (${contextLabel}) <circle> stroke must be opaque`).not.toBe("rgba(0, 0, 0, 0)");
	}
}

test.describe("Wave 1 SVG & Layout Guardrails - Desktop (1440x900) & Tablet (768x1024)", () => {
	test.beforeEach(async ({ page }, testInfo) => {
		test.skip(testInfo.project.name !== "desktop-chromium", "Desktop/Tablet guardrail suite");
		await page.goto("/");
		await waitForSlipstreamReady(page);
		await openTiddler(page, "Welcome to Slipstream");
	});

	for (const [paletteLabel, paletteTitle] of PALETTES) {
		test(`Desktop (${paletteLabel}): stock chrome disabled Back/Forward SVGs and body .mn-svg-icon border-radius`, async ({ page }) => {
			await setPalette(page, paletteTitle);

			// 1. Disabled TopBar Back/Forward chevrons must keep fill === "none" and visible stroke
			const disabledHistoryReport = await page.evaluate(() => {
				const buttons = Array.from(document.querySelectorAll(".mn-history-btn[disabled]"));
				return buttons.map((btn) => {
					const svg = btn.querySelector("svg");
					const poly = svg ? svg.querySelector("polyline") : null;
					const svgStyle = svg ? window.getComputedStyle(svg) : null;
					const polyStyle = poly ? window.getComputedStyle(poly) : null;
					const rect = svg ? svg.getBoundingClientRect() : { width: 0, height: 0 };
					return {
						ariaLabel: btn.getAttribute("aria-label"),
						width: rect.width,
						height: rect.height,
						svgFill: svgStyle ? svgStyle.fill : null,
						svgStroke: svgStyle ? svgStyle.stroke : null,
						polyFill: polyStyle ? polyStyle.fill : null,
						polyStroke: polyStyle ? polyStyle.stroke : null,
					};
				});
			});

			expect(disabledHistoryReport.length).toBeGreaterThanOrEqual(1);
			for (const btn of disabledHistoryReport) {
				expect(btn.width, `${btn.ariaLabel} svg width`).toBeGreaterThanOrEqual(8);
				expect(btn.height, `${btn.ariaLabel} svg height`).toBeGreaterThanOrEqual(8);
				expect(btn.svgFill, `${btn.ariaLabel} <svg> fill must stay 'none'`).toBe("none");
				expect(btn.svgStroke, `${btn.ariaLabel} <svg> stroke must be visible`).not.toBe("none");
				expect(btn.polyFill, `${btn.ariaLabel} <polyline> fill must stay 'none'`).toBe("none");
			}

			// 2. Body .mn-svg-icon icons in Slipstream UI Primitives must keep borderRadius === "0px"
			await openTiddler(page, "Slipstream UI Primitives");
			const bodyIconsReport = await page.evaluate(() => {
				const svgs = Array.from(document.querySelectorAll(".tc-tiddler-body svg.mn-svg-icon"));
				return svgs.map((svg) => {
					const st = window.getComputedStyle(svg);
					const rect = svg.getBoundingClientRect();
					return {
						cls: svg.getAttribute("class") || "",
						width: rect.width,
						height: rect.height,
						borderRadius: st.borderRadius,
						fill: st.fill,
						stroke: st.stroke,
					};
				});
			});

			expect(bodyIconsReport.length).toBeGreaterThan(0);
			for (const icon of bodyIconsReport) {
				expect(icon.width).toBeGreaterThanOrEqual(8);
				expect(icon.height).toBeGreaterThanOrEqual(8);
				expect(icon.borderRadius, `Body icon ${icon.cls} must not be clipped by border-radius`).toBe("0px");
				expect(icon.fill, `Body icon ${icon.cls} fill must stay 'none'`).toBe("none");
			}

			await auditVisibleSvgs(page, `desktop-${paletteLabel}-stock`);
		});

		test(`Desktop (${paletteLabel}): Lucide stroke SVG probes stay fill='none' across all desktop extension slots`, async ({ page }) => {
			await setPalette(page, paletteTitle);
			await injectLucideSlotProbes(page);
			await openTiddler(page, "Welcome to Slipstream");

			await assertLucideProbeSlot(page, "view-toolbar", `desktop-${paletteLabel}`);
			await assertLucideProbeSlot(page, "page-controls", `desktop-${paletteLabel}`);
			await assertLucideProbeSlot(page, "topbar", `desktop-${paletteLabel}`);

			// Open ViewToolbar More Actions dropdown (.tc-drop-down)
			const moreBtn = page.locator('.mn-pinned-tiddler-bar button[aria-label="more"]').first();
			await moreBtn.click();
			await waitForTwoFrames(page);
			await assertLucideProbeSlot(page, "dropdown", `desktop-${paletteLabel}`);
			await moreBtn.click();
			await waitForTwoFrames(page);

			// Open Command Palette (> Lucide Probe)
			await page.keyboard.press("Control+k");
			const searchInput = page.locator(".mn-search-input");
			await expect(searchInput).toBeVisible();
			await searchInput.fill("> Lucide Probe");
			await page.locator(".mn-command-row").first().waitFor({ state: "visible", timeout: 5_000 });
			await waitForTwoFrames(page);
			await assertLucideProbeSlot(page, "command", `desktop-${paletteLabel}`);
			await page.keyboard.press("Escape");
			await waitForTwoFrames(page);

			// Enter Edit Mode for $:/tags/EditorToolbar
			await page.locator('.mn-pinned-tiddler-bar button[aria-label="Edit this tiddler"]').first().click();
			await waitForEditFrameVisible(page);
			await assertLucideProbeSlot(page, "editor-toolbar", `desktop-${paletteLabel}`);

			// Ruling R-2: PinnedTiddlerBar unmounts on drafts; cancel via native sticky EditTemplate header
			await expect(page.locator(".mn-pinned-tiddler-bar")).toHaveCount(0);
			await page.locator('.tc-tiddler-edit-frame button[aria-label="Discard changes to this tiddler"]').first().click();
			await waitForTwoFrames(page);
		});

		test(`Tablet 768x1024 (${paletteLabel}): stock SVG audit and Left Drawer hides .mn-nav-split-btn`, async ({ page }) => {
			await setPalette(page, paletteTitle);
			await setViewportAndSync(page, 768, 1024);

			await openTiddler(page, "Slipstream UI Primitives");
			const bodyRadii = await page.evaluate(() =>
				Array.from(document.querySelectorAll(".tc-tiddler-body svg.mn-svg-icon")).map(
					(svg) => window.getComputedStyle(svg).borderRadius
				)
			);
			expect(bodyRadii.length).toBeGreaterThan(0);
			for (const r of bodyRadii) {
				expect(r).toBe("0px");
			}

			// Open tablet left drawer and verify .mn-nav-split-btn is NOT visible
			await page.locator('button[aria-label="Toggle Navigation"]').click();
			await waitForTwoFrames(page);

			const visibleSplitBtns = await page.evaluate(() => {
				return Array.from(document.querySelectorAll(".mn-panel-left .mn-nav-split-btn")).filter((el) => {
					const st = window.getComputedStyle(el);
					const rect = el.getBoundingClientRect();
					return (
						st.display !== "none" &&
						st.visibility !== "hidden" &&
						parseFloat(st.opacity || "1") > 0 &&
						rect.width > 0 &&
						rect.height > 0
					);
				}).length;
			});
			expect(visibleSplitBtns, `Tablet 768x1024 (${paletteLabel}) must not display .mn-nav-split-btn`).toBe(0);

			await auditVisibleSvgs(page, `tablet-${paletteLabel}-drawer`);
		});
	}

	test("Desktop 1440px: .mn-nav-split-btn stays hidden at rest (opacity: 0)", async ({ page }) => {
		// Ensure cursor is parked away from LeftNav rows
		await page.mouse.move(720, 450);
		await waitForTwoFrames(page);

		const splitBtnOpacities = await page.evaluate(() => {
			return Array.from(document.querySelectorAll(".mn-panel-left .mn-nav-split-btn")).map((el) => ({
				ariaLabel: el.getAttribute("aria-label") || "",
				opacity: parseFloat(window.getComputedStyle(el).opacity || "1"),
			}));
		});

		expect(splitBtnOpacities.length).toBeGreaterThan(0);
		for (const item of splitBtnOpacities) {
			expect(
				item.opacity,
				`Desktop .mn-nav-split-btn '${item.ariaLabel}' must rest at opacity 0`
			).toBe(0);
		}
	});

	test("Desktop 1440px Edit Mode (R-2): PinnedTiddlerBar is absent, native sticky .tc-tiddler-edit-title sits below .mn-desktop-tabbar, and sticky .tc-editor-toolbar sits cleanly below both", async ({ page }) => {
		// Create a long note so scrolling engages sticky toolbars
		await page.evaluate(() => {
			const longBody = Array.from({ length: 60 }, (_, i) => `Line ${i + 1}: Sticky editor toolbar verification content.`).join("\n\n");
			window.$tw.wiki.addTiddler({
				title: "StickyEditorToolbarCheck",
				text: longBody,
			});
		});
		await openTiddler(page, "Welcome to Slipstream");
		await openTiddler(page, "StickyEditorToolbarCheck");

		// Collapse LeftNav so DesktopTabBar appears in default 'auto' mode
		await page.locator('button[aria-label="Toggle Navigation"]').click();
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-desktop-tabbar")).toBeVisible();

		// Enter Edit Mode
		await page.locator('.mn-pinned-tiddler-bar button[aria-label="Edit this tiddler"]').first().click();
		await waitForEditFrameVisible(page);

		// Ruling R-2: PinnedTiddlerBar is unmounted during editing
		await expect(page.locator(".mn-pinned-tiddler-bar")).toHaveCount(0);

		// Scroll down so sticky edit header and .tc-editor-toolbar pin against the top chrome stack
		await page.evaluate(() => window.scrollTo(0, 260));
		await waitForTwoFrames(page);

		const geometry = await page.evaluate(() => {
			const tabbar = document.querySelector(".mn-desktop-tabbar");
			const pinnedBar = document.querySelector(".mn-pinned-tiddler-bar");
			const editTitle = document.querySelector(".mn-story-container .tc-tiddler-edit-frame .tc-tiddler-edit-title");
			const editControls = editTitle ? editTitle.querySelector(".tc-tiddler-controls") : null;
			const edToolbar = document.querySelector(".mn-story-container .tc-tiddler-edit-frame .tc-editor-toolbar");
			return {
				pinnedCount: pinnedBar ? 1 : 0,
				tabbarRect: tabbar ? tabbar.getBoundingClientRect().toJSON() : null,
				editTitlePos: editTitle ? window.getComputedStyle(editTitle).position : null,
				editTitleRect: editTitle ? editTitle.getBoundingClientRect().toJSON() : null,
				editControlsRect: editControls ? editControls.getBoundingClientRect().toJSON() : null,
				edRect: edToolbar ? edToolbar.getBoundingClientRect().toJSON() : null,
			};
		});

		expect(geometry.pinnedCount).toBe(0);
		expect(geometry.tabbarRect).not.toBeNull();
		expect(geometry.editTitleRect).not.toBeNull();
		expect(geometry.editControlsRect).not.toBeNull();
		expect(geometry.editTitlePos).toBe("sticky");
		expect(geometry.edRect).not.toBeNull();

		// Edit toolbar buttons in sticky header must align flush right (not pushed center by .tc-clearfix::after)
		expect(
			Math.abs(geometry.editTitleRect.right - geometry.editControlsRect.right),
			`Edit header controls right (${geometry.editControlsRect.right}px) must align with header right (${geometry.editTitleRect.right}px)`
		).toBeLessThanOrEqual(2);

		// Native sticky edit header sits cleanly below DesktopTabBar (zero overlap)
		expect(
			geometry.editTitleRect.top,
			`Sticky .tc-tiddler-edit-title top (${geometry.editTitleRect.top}px) overlaps .mn-desktop-tabbar bottom (${geometry.tabbarRect.bottom}px)`
		).toBeGreaterThanOrEqual(geometry.tabbarRect.bottom - 1);

		// Sticky .tc-editor-toolbar sits cleanly below both .tc-tiddler-edit-title and .mn-desktop-tabbar
		expect(
			geometry.edRect.top,
			`Sticky .tc-editor-toolbar top (${geometry.edRect.top}px) overlaps sticky .tc-tiddler-edit-title bottom (${geometry.editTitleRect.bottom}px)`
		).toBeGreaterThanOrEqual(geometry.editTitleRect.bottom - 1);
		expect(
			geometry.edRect.top,
			`Sticky .tc-editor-toolbar top (${geometry.edRect.top}px) overlaps .mn-desktop-tabbar bottom (${geometry.tabbarRect.bottom}px)`
		).toBeGreaterThanOrEqual(geometry.tabbarRect.bottom - 1);

		// Cancel draft cleanly via native edit header
		await page.locator('.tc-tiddler-edit-frame button[aria-label="Discard changes to this tiddler"]').first().click();
		await waitForTwoFrames(page);
	});
});

test.describe("Wave 1 SVG & Mobile Ergonomic Guardrails - Mobile (390x844)", () => {
	test.beforeEach(async ({ page }, testInfo) => {
		test.skip(testInfo.project.name !== "mobile-chromium", "Mobile-only guardrail suite");
		await page.goto("/");
		await waitForSlipstreamReady(page);
		await openTiddler(page, "Welcome to Slipstream");
	});

	for (const [paletteLabel, paletteTitle] of PALETTES) {
		test(`Mobile 390px (${paletteLabel}): stock body .mn-svg-icon border-radius and mixed stroke+filled dot icons`, async ({ page }) => {
			await setPalette(page, paletteTitle);

			// 1. Body .mn-svg-icon icons in Slipstream UI Primitives must have borderRadius === "0px"
			await openTiddler(page, "Slipstream UI Primitives");
			const bodyRadii = await page.evaluate(() =>
				Array.from(document.querySelectorAll(".tc-tiddler-body svg.mn-svg-icon")).map(
					(svg) => window.getComputedStyle(svg).borderRadius
				)
			);
			expect(bodyRadii.length).toBeGreaterThan(0);
			for (const r of bodyRadii) {
				expect(r).toBe("0px");
			}

			// 2. Mixed stroke + filled-dot icon: MobileBar More dots
			const moreDots = await page.evaluate(() => {
				const svg = document.querySelector(".mn-mobile-action-trigger svg");
				if (!svg) return null;
				const svgStyle = window.getComputedStyle(svg);
				const circles = Array.from(svg.querySelectorAll("circle")).map((c) => window.getComputedStyle(c).fill);
				return { svgFill: svgStyle.fill, circles };
			});
			expect(moreDots).not.toBeNull();
			expect(moreDots.svgFill).toBe("none");
			expect(moreDots.circles.length).toBe(3);
			for (const fill of moreDots.circles) {
				expect(fill).not.toBe("none");
				expect(fill).not.toBe("rgba(0, 0, 0, 0)");
			}

			await auditVisibleSvgs(page, `mobile-${paletteLabel}-reading`);

			// 3. Mixed stroke + filled-dot icon: MobileEditorBar bullet list
			await openTiddler(page, "Welcome to Slipstream");
			await page.locator(".mn-mobile-bottombar button", { hasText: "Edit" }).click();
			await waitForEditFrameVisible(page);

			const bodyIframe = page.locator(".tc-tiddler-edit-frame iframe.tc-edit-texteditor").first();
			const usingIframe = await bodyIframe.isVisible().catch(() => false);
			if (usingIframe) {
				await page.frameLocator(".tc-tiddler-edit-frame iframe.tc-edit-texteditor").first().locator("textarea").click();
			} else {
				await page.locator(".tc-tiddler-edit-frame textarea.tc-edit-texteditor").first().click();
			}
			await waitForTwoFrames(page);

			const bulletIcon = await page.evaluate(() => {
				const svg = document.querySelector('.mn-mobile-editor-bar button[data-mn-ed-action="bullet"] svg');
				if (!svg) return null;
				const svgStyle = window.getComputedStyle(svg);
				const circles = Array.from(svg.querySelectorAll("circle")).map((c) => window.getComputedStyle(c).fill);
				const lines = Array.from(svg.querySelectorAll("line")).map((l) => window.getComputedStyle(l).stroke);
				return { svgFill: svgStyle.fill, circles, lines };
			});
			expect(bulletIcon).not.toBeNull();
			expect(bulletIcon.svgFill).toBe("none");
			expect(bulletIcon.circles.length).toBeGreaterThanOrEqual(3);
			for (const fill of bulletIcon.circles) {
				expect(fill).not.toBe("none");
				expect(fill).not.toBe("rgba(0, 0, 0, 0)");
			}
			for (const stroke of bulletIcon.lines) {
				expect(stroke).not.toBe("none");
				expect(stroke).not.toBe("rgba(0, 0, 0, 0)");
			}

			await page.locator('.mn-mobile-editor-bar button[data-mn-ed-action="dismiss"]').click();
			await waitForTwoFrames(page);
			await page.locator(".mn-mobile-bottombar button", { hasText: "Cancel" }).click();
			await waitForTwoFrames(page);
		});

		test(`Mobile 390px (${paletteLabel}): Lucide stroke SVG probes stay fill='none' across mobile extension slots`, async ({ page }) => {
			await setPalette(page, paletteTitle);
			await injectLucideSlotProbes(page);
			await openTiddler(page, "Welcome to Slipstream");

			// TopBar & BottomBar slots
			await assertLucideProbeSlot(page, "topbar", `mobile-${paletteLabel}`);
			await assertLucideProbeSlot(page, "bottombar", `mobile-${paletteLabel}`);

			// PageControls inside Left Drawer
			await page.locator('button[aria-label="Toggle Navigation"]').click();
			await waitForTwoFrames(page);
			await assertLucideProbeSlot(page, "page-controls", `mobile-${paletteLabel}`);
			await page.locator('button[aria-label="Close navigation"]').click();
			await waitForTwoFrames(page);

			// ViewToolbar inside Mobile Action Sheet
			await page.locator(".mn-mobile-bottombar button", { hasText: "More" }).click();
			await waitForTwoFrames(page);
			await assertLucideProbeSlot(page, "view-toolbar", `mobile-${paletteLabel}-sheet`);
			await page.locator('button[aria-label="Close options sheet"]').first().click();
			await waitForTwoFrames(page);

			// Command Palette inside Mobile Search Sheet
			await page.locator(".mn-mobile-bottombar button", { hasText: "Search" }).click();
			await waitForTwoFrames(page);
			await page.locator("#mn-mobile-search-sheet .mn-mobile-search-input").fill("> Lucide Probe");
			await page.locator("#mn-mobile-search-sheet .mn-command-row").first().waitFor({ state: "visible", timeout: 5_000 });
			await waitForTwoFrames(page);
			await assertLucideProbeSlot(page, "command", `mobile-${paletteLabel}-search`);
			await page.locator("#mn-mobile-search-sheet button[aria-label='Close search sheet']").click();
			await waitForTwoFrames(page);

			// Edit Mode: EditorToolbar Lucide probe
			await page.locator(".mn-mobile-bottombar button", { hasText: "Edit" }).click();
			await waitForEditFrameVisible(page);
			await assertLucideProbeSlot(page, "editor-toolbar", `mobile-${paletteLabel}-edit`);
			await page.locator(".mn-mobile-bottombar button", { hasText: "Cancel" }).click();
			await waitForTwoFrames(page);
		});
	}

	test("Mobile 390px: Left Drawer does NOT display .mn-nav-split-btn", async ({ page }) => {
		await page.locator('button[aria-label="Toggle Navigation"]').click();
		await waitForTwoFrames(page);

		const visibleSplitBtns = await page.evaluate(() => {
			return Array.from(document.querySelectorAll(".mn-panel-left .mn-nav-split-btn")).filter((el) => {
				const st = window.getComputedStyle(el);
				const rect = el.getBoundingClientRect();
				return (
					st.display !== "none" &&
					st.visibility !== "hidden" &&
					parseFloat(st.opacity || "1") > 0 &&
					rect.width > 0 &&
					rect.height > 0
				);
			}).length;
		});

		expect(visibleSplitBtns, "Mobile 390px Left Drawer must hide .mn-nav-split-btn").toBe(0);
	});

	test("Mobile 390px: Search Sheet retains >= 200px scrollable results height when iOS keyboard metrics are active", async ({ page }) => {
		await page.locator(".mn-mobile-bottombar button", { hasText: "Search" }).click();
		await expect(page.locator("#mn-mobile-search-sheet")).toBeVisible();
		await waitForTwoFrames(page);

		await page.evaluate(() => {
			const shell = document.querySelector(".mn-app-shell");
			shell.classList.add("mn-kb-open");
			shell.style.setProperty("--mn-vvh", "544px");
			shell.style.setProperty("--mn-kb-offset", "300px");
		});
		await waitForTwoFrames(page);

		const metrics = await page.evaluate(() => {
			const sheet = document.querySelector("#mn-mobile-search-sheet");
			const results = document.querySelector("#mn-mobile-search-sheet .mn-mobile-search-results");
			const inputBar = document.querySelector("#mn-mobile-search-sheet .mn-mobile-search-input-bar");
			const sheetRect = sheet ? sheet.getBoundingClientRect() : null;
			const resultsRect = results ? results.getBoundingClientRect() : null;
			const inputRect = inputBar ? inputBar.getBoundingClientRect() : null;
			return {
				sheetHeight: sheetRect ? Math.round(sheetRect.height) : 0,
				resultsHeight: resultsRect ? Math.round(resultsRect.height) : 0,
				inputBottom: inputRect ? Math.round(inputRect.bottom) : 0,
			};
		});

		expect(
			metrics.resultsHeight,
			`Mobile Search Sheet results collapsed to ${metrics.resultsHeight}px under iOS keyboard (vvh=544, kb-offset=300)`
		).toBeGreaterThanOrEqual(200);
	});

	test("Mobile 390px: Action Sheet and Context Sheet keep Done button fully inside 390px viewport on 80-char unbreakable title", async ({ page }) => {
		const longTitle = "LongUnbreakableTitleForMobileSheetHeaderOverflowGuardrailVerificationCheck123456";
		expect(longTitle.length).toBe(80);

		await page.evaluate((title) => {
			window.$tw.wiki.addTiddler({
				title,
				text: "Testing sheet header close button geometry on an 80-character unbreakable title.",
			});
		}, longTitle);
		await openTiddler(page, longTitle);

		// 1. Mobile Action Sheet (More)
		await page.locator(".mn-mobile-bottombar button", { hasText: "More" }).click();
		await expect(page.locator("#mn-mobile-action-sheet")).toBeVisible();
		await waitForTwoFrames(page);

		const actionDoneRect = await page.evaluate(() => {
			const btn = document.querySelector("#mn-mobile-action-sheet .mn-sheet-close-btn");
			return btn ? btn.getBoundingClientRect().toJSON() : null;
		});
		expect(actionDoneRect).not.toBeNull();
		expect(actionDoneRect.width).toBeGreaterThanOrEqual(36);
		expect(
			actionDoneRect.right,
			`Action Sheet Done button clipped off-screen (right=${actionDoneRect.right}px > 390px)`
		).toBeLessThanOrEqual(390);

		// Close Action Sheet via wiki state so Context Sheet can be tested even if Action Done was clipped
		await page.evaluate(() => {
			window.$tw.wiki.addTiddler({ title: "$:/temp/slipstream/mobile-action-sheet", text: "closed" });
		});
		await waitForTwoFrames(page);

		// 2. Mobile Context Sheet (Context)
		await page.locator(".mn-mobile-bottombar button", { hasText: "Context" }).click();
		await expect(page.locator("#mn-mobile-context-sheet")).toBeVisible();
		await waitForTwoFrames(page);

		const contextDoneRect = await page.evaluate(() => {
			const btn = document.querySelector("#mn-mobile-context-sheet .mn-sheet-close-btn");
			return btn ? btn.getBoundingClientRect().toJSON() : null;
		});
		expect(contextDoneRect).not.toBeNull();
		expect(contextDoneRect.width).toBeGreaterThanOrEqual(36);
		expect(
			contextDoneRect.right,
			`Context Sheet Done button clipped off-screen (right=${contextDoneRect.right}px > 390px)`
		).toBeLessThanOrEqual(390);
	});
});
