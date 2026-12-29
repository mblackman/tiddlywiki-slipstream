"use strict";

const { test, expect } = require("@playwright/test");
const {
	SLIPSTREAM_LAYOUT,
	STANDARD_LAYOUT,
	LIGHT_PALETTE,
	DARK_PALETTE,
	waitForSlipstreamReady,
	waitForTwoFrames,
	setPalette,
	switchLayoutViaShortcut,
	openTiddler,
	assertMobileLayoutInvariants,
} = require("./helpers/wiki");

const PALETTES = [
	["SlipstreamLight", LIGHT_PALETTE],
	["SlipstreamDark", DARK_PALETTE],
];

async function measureContrast(page, selector) {
	return page.evaluate((sel) => {
		const el = document.querySelector(sel);
		if (!el) return null;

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

		const getEffectiveBg = (node) => {
			const layers = [];
			let cur = node;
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

		const relLum = (rgba) => {
			const [r, g, b] = rgba.slice(0, 3).map((c) => {
				const s = c / 255;
				return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
			});
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		};

		const st = window.getComputedStyle(el);
		const bg = getEffectiveBg(el);
		const fg = compositeOver(toRgba(st.color), bg);
		const l1 = relLum(fg);
		const l2 = relLum(bg);
		const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);

		return {
			ratio: Math.round(ratio * 100) / 100,
			color: st.color,
			bg: st.backgroundColor,
			fontFamily: st.fontFamily,
		};
	}, selector);
}

test.describe("Wave 2 Plugin Ecosystem Compatibility - Desktop (1440x900)", () => {
	test.beforeEach(async ({ page }, testInfo) => {
		test.skip(testInfo.project.name !== "desktop-chromium", "Desktop-only plugin compatibility suite");
		await page.goto("/");
		await waitForSlipstreamReady(page);
		await openTiddler(page, "Welcome to Slipstream");
	});

	test("Popup stacking & hit-testing: tag/more dropdowns in River & Document modes and LeftNav dropdown float unclipped above frames & rails", async ({ page }) => {
		// 1. River Mode with 2 stacked frames: open tag dropdown on top frame & verify z-index 250 + elementFromPoint
		await page.evaluate(() => {
			window.$tw.wiki.addTiddler({ title: "$:/config/slipstream/desktop-mode", text: "river" });
			window.$tw.wiki.addTiddler({
				title: "StackingRiverTop",
				tags: ["Guide", "Reference"],
				text: "Top stacked frame for popup z-index verification.",
			});
			window.$tw.wiki.addTiddler({
				title: "StackingRiverBottom",
				text: "Bottom sibling frame directly beneath top frame.",
			});
			window.$tw.wiki.addTiddler({
				title: "$:/StoryList",
				list: ["StackingRiverTop", "StackingRiverBottom"],
			});
			window.$tw.wiki.addTiddler({
				title: "$:/HistoryList",
				"current-tiddler": "StackingRiverTop",
			});
		});
		await waitForTwoFrames(page);

		const topFrame = page.locator('.tc-tiddler-frame[data-tiddler-title="StackingRiverTop"]');
		await expect(topFrame).toBeVisible();

		// Open Tag Pill dropdown inside top frame
		const tagPill = topFrame.locator('.tc-tags-wrapper .tc-tag-label', { hasText: "Guide" }).first();
		await tagPill.click();
		await waitForTwoFrames(page);

		const riverTagAudit = await page.evaluate(() => {
			const top = document.querySelector('.tc-tiddler-frame[data-tiddler-title="StackingRiverTop"]');
			const bottom = document.querySelector('.tc-tiddler-frame[data-tiddler-title="StackingRiverBottom"]');
			const body = top ? top.querySelector(".tc-tiddler-body") : null;
			const story = document.querySelector(".mn-story-container");
			const rightRail = document.querySelector(".mn-panel-right");
			const popup = top ? top.querySelector(".tc-tags-wrapper .tc-drop-down:not([hidden])") : null;
			if (!top || !bottom || !popup) return null;
			const rect = popup.getBoundingClientRect();
			const cx = Math.round(rect.left + rect.width / 2);
			const cy = Math.round(rect.top + Math.min(rect.height / 2, 32));
			const hit = document.elementFromPoint(cx, cy);
			return {
				storyZ: window.getComputedStyle(story).zIndex,
				topZ: parseInt(window.getComputedStyle(top).zIndex, 10),
				bottomZ: parseInt(window.getComputedStyle(bottom).zIndex, 10),
				railZ: parseInt(window.getComputedStyle(rightRail).zIndex, 10),
				bodyOverflow: body ? window.getComputedStyle(body).overflow : "",
				popupVisible: rect.width > 50 && rect.height > 20,
				hitInsidePopup: Boolean(hit && (hit === popup || popup.contains(hit))),
			};
		});

		expect(riverTagAudit).not.toBeNull();
		expect(riverTagAudit.storyZ).toBe("auto");
		expect(riverTagAudit.bodyOverflow).toBe("visible");
		expect(riverTagAudit.topZ).toBe(250);
		expect(riverTagAudit.topZ).toBeGreaterThan(riverTagAudit.bottomZ);
		expect(riverTagAudit.topZ).toBeGreaterThan(riverTagAudit.railZ);
		expect(riverTagAudit.popupVisible).toBe(true);
		expect(riverTagAudit.hitInsidePopup).toBe(true);

		// Open More actions dropdown in River Mode on top frame
		const riverMoreBtn = topFrame.locator('button[aria-label="more"]').first();
		await riverMoreBtn.click();
		await waitForTwoFrames(page);
		const riverMoreHit = await page.evaluate(() => {
			const top = document.querySelector('.tc-tiddler-frame[data-tiddler-title="StackingRiverTop"]');
			const popup = top ? top.querySelector(".tc-tiddler-controls .tc-drop-down:not([hidden])") : null;
			if (!popup) return null;
			const rect = popup.getBoundingClientRect();
			const cx = Math.round(rect.left + rect.width / 2);
			const cy = Math.round(rect.top + Math.min(rect.height / 2, 36));
			const hit = document.elementFromPoint(cx, cy);
			return {
				frameZ: parseInt(window.getComputedStyle(top).zIndex, 10),
				hitInsidePopup: Boolean(hit && (hit === popup || popup.contains(hit))),
			};
		});
		expect(riverMoreHit).not.toBeNull();
		expect(riverMoreHit.frameZ).toBe(250);
		expect(riverMoreHit.hitInsidePopup).toBe(true);

		// 2. Document Mode: open tag dropdown inside frame and LeftNav PageControls dropdown
		await page.evaluate(() => {
			window.$tw.wiki.addTiddler({ title: "$:/config/slipstream/desktop-mode", text: "document" });
		});
		await waitForTwoFrames(page);

		const docTagPill = page.locator('.tc-tiddler-frame[data-tiddler-title="StackingRiverTop"] .tc-tags-wrapper .tc-tag-label', { hasText: "Guide" }).first();
		await docTagPill.click();
		await waitForTwoFrames(page);
		const docTagHit = await page.evaluate(() => {
			const popup = document.querySelector('.tc-tiddler-frame[data-tiddler-title="StackingRiverTop"] .tc-tags-wrapper .tc-drop-down:not([hidden])');
			if (!popup) return false;
			const r = popup.getBoundingClientRect();
			const hit = document.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.top + Math.min(r.height / 2, 30)));
			return Boolean(hit && (hit === popup || popup.contains(hit)));
		});
		expect(docTagHit).toBe(true);

		// Open LeftNav PageControls dropdown -> LeftNav elevates to z-index 418 and dropdown is hit-testable
		await page.evaluate(() => {
			window.$tw.wiki.addTiddler({
				title: "$:/config/PageControlButtons/Visibility/$:/core/ui/Buttons/more-page-actions",
				text: "show",
			});
		});
		await waitForTwoFrames(page);
		const leftMoreBtn = page.locator('.mn-panel-left .tc-page-controls button[aria-label="more"]').first();
		await expect(leftMoreBtn).toBeVisible();
		await leftMoreBtn.click();
		await waitForTwoFrames(page);

		const leftDropAudit = await page.evaluate(() => {
			const panel = document.querySelector(".mn-panel-left");
			const popup = panel ? panel.querySelector(".tc-drop-down:not([hidden])") : null;
			if (!panel || !popup) return null;
			const r = popup.getBoundingClientRect();
			const cx = Math.round(r.left + r.width / 2);
			const cy = Math.round(r.top + Math.min(r.height / 2, 36));
			const hit = document.elementFromPoint(cx, cy);
			return {
				panelZ: parseInt(window.getComputedStyle(panel).zIndex, 10),
				popupPos: window.getComputedStyle(popup).position,
				hitInsidePopup: Boolean(hit && (hit === popup || popup.contains(hit))),
			};
		});
		expect(leftDropAudit).not.toBeNull();
		expect(leftDropAudit.panelZ).toBe(418);
		expect(leftDropAudit.popupPos).not.toBe("relative");
		expect(leftDropAudit.hitInsidePopup).toBe(true);
	});

	for (const [paletteLabel, paletteTitle] of PALETTES) {
		test(`CodeMirror 6 Fixture (${paletteLabel}): vanilla/vanilla-dark/unset contrast >= 4.5:1, unclipped tooltip, one-dark untouched, reduced-motion cursor & editor shortcut shield`, async ({ page }) => {
			await setPalette(page, paletteTitle);

			// Inject a live EditTemplate fixture with 4 CM6 containers + third-party one-dark CSS + blinking cursor
			await page.evaluate(() => {
				const style = document.createElement("style");
				style.id = "test-cm6-fixture-styles";
				style.textContent = `
					@keyframes cm-blink { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0; } }
					.test-cm6-box { position: relative; min-height: 70px; margin: 12px 0; }
					.test-cm6-box .cm-editor { position: relative; }
					.test-cm6-box .cm-scroller { padding: 8px; }
					.test-cm6-box .cm-content { min-height: 44px; outline: none; }
					.test-cm6-box .cm-cursor { display: inline-block; width: 2px; height: 18px; border-left: 2px solid; animation: cm-blink 1200ms steps(1) infinite; }
					.test-cm6-box .cm-tooltip-autocomplete { position: absolute; left: 16px; top: 62px; width: 220px; z-index: 50; }
					.test-cm6-box .cm-tooltip-autocomplete ul { list-style: none; margin: 0; padding: 4px; }
					.test-cm6-box .cm-tooltip-autocomplete li { padding: 4px 8px; }
					/* Third-party CM6 theme: One Dark */
					.tc-editor-codemirror6[data-cm6-theme="one-dark"] {
						background-color: rgb(40, 44, 52);
						color: rgb(171, 178, 191);
					}
					.tc-editor-codemirror6[data-cm6-theme="one-dark"] .cm-editor {
						background-color: rgb(40, 44, 52);
						color: rgb(171, 178, 191);
						font-family: "Fira Code", monospace;
					}
				`;
				document.head.appendChild(style);

				window.$tw.wiki.addTiddler({
					title: "CM6CompatTarget",
					text: "CM6 compatibility test note",
				});
				window.$tw.wiki.addTiddler({
					title: "Draft of 'CM6CompatTarget'",
					"draft.of": "CM6CompatTarget",
					"draft.title": "CM6CompatTarget",
					text: "Editing in CM6",
				});
				window.$tw.wiki.addTiddler({
					title: "$:/StoryList",
					list: ["Draft of 'CM6CompatTarget'"],
				});
				window.$tw.wiki.addTiddler({
					title: "$:/HistoryList",
					"current-tiddler": "Draft of 'CM6CompatTarget'",
				});
			});
			await waitForTwoFrames(page);

			await page.evaluate(() => {
				const editFrame = document.querySelector(".tc-tiddler-edit-frame");
				const host = document.createElement("div");
				host.id = "cm6-fixture-host";
				host.innerHTML = `
					<div class="tc-editor-codemirror6 test-cm6-box" data-cm6-theme="vanilla" id="cm6-vanilla">
						<div class="cm-editor">
							<div class="cm-scroller">
								<div class="cm-content" contenteditable="true" tabindex="0">Vanilla CM6 body text <span class="cm-cursor"></span></div>
							</div>
							<div class="cm-tooltip cm-tooltip-autocomplete" id="cm6-autocomplete-popup">
								<ul>
									<li aria-selected="true"><span class="cm-completionLabel">Welcome to Slipstream</span></li>
									<li><span class="cm-completionLabel">Knowledge Base</span></li>
								</ul>
							</div>
						</div>
					</div>
					<div class="tc-editor-codemirror6 test-cm6-box" data-cm6-theme="vanilla-dark" id="cm6-vanilla-dark">
						<div class="cm-editor"><div class="cm-scroller"><div class="cm-content" contenteditable="true">Vanilla Dark CM6 body text</div></div></div>
					</div>
					<div class="tc-editor-codemirror6 test-cm6-box" id="cm6-no-attr">
						<div class="cm-editor"><div class="cm-scroller"><div class="cm-content" contenteditable="true">Unattributed CM6 body text</div></div></div>
					</div>
					<div class="tc-editor-codemirror6 test-cm6-box" data-cm6-theme="one-dark" id="cm6-one-dark">
						<div class="cm-editor"><div class="cm-scroller"><div class="cm-content" contenteditable="true">One Dark third-party CM6 text</div></div></div>
					</div>
				`;
				editFrame.appendChild(host);
			});
			await waitForTwoFrames(page);

			// 1. Contrast >= 4.5:1 on vanilla, vanilla-dark, and unattributed CM6 .cm-content
			for (const id of ["#cm6-vanilla", "#cm6-vanilla-dark", "#cm6-no-attr"]) {
				const m = await measureContrast(page, `${id} .cm-content`);
				expect(m, `${paletteLabel} ${id}`).not.toBeNull();
				expect(
					m.ratio,
					`${paletteLabel} ${id} .cm-content contrast (${m.color} on ${m.bg})`
				).toBeGreaterThanOrEqual(4.5);
			}

			// 2. .tc-editor-codemirror6 has overflow: visible and overhanging .cm-tooltip-autocomplete is unclipped & hit-testable
			const tooltipAudit = await page.evaluate(() => {
				const wrapper = document.querySelector("#cm6-vanilla");
				const frame = document.querySelector(".tc-tiddler-edit-frame");
				const popup = document.querySelector("#cm6-autocomplete-popup");
				const pr = popup.getBoundingClientRect();
				const cx = Math.round(pr.left + pr.width / 2);
				const cy = Math.round(pr.top + pr.height / 2);
				const hit = document.elementFromPoint(cx, cy);
				return {
					wrapperOverflow: window.getComputedStyle(wrapper).overflow,
					frameZ: parseInt(window.getComputedStyle(frame).zIndex, 10),
					popupHeight: pr.height,
					hitInsidePopup: Boolean(hit && (hit === popup || popup.contains(hit))),
				};
			});
			expect(tooltipAudit.wrapperOverflow).toBe("visible");
			expect(tooltipAudit.frameZ).toBe(250);
			expect(tooltipAudit.popupHeight).toBeGreaterThan(20);
			expect(tooltipAudit.hitInsidePopup).toBe(true);

			// 3. Third-party data-cm6-theme="one-dark" keeps its own colors and font
			const oneDarkStyles = await page.evaluate(() => {
				const editor = document.querySelector("#cm6-one-dark .cm-editor");
				const st = window.getComputedStyle(editor);
				return {
					bg: st.backgroundColor,
					color: st.color,
					fontFamily: st.fontFamily,
				};
			});
			expect(oneDarkStyles.bg).toBe("rgb(40, 44, 52)");
			expect(oneDarkStyles.color).toBe("rgb(171, 178, 191)");
			expect(oneDarkStyles.fontFamily).toContain("Fira Code");

			// 4. Under prefers-reduced-motion: reduce, .cm-cursor keeps real animationDuration (> 0.01ms)
			await page.emulateMedia({ reducedMotion: "reduce" });
			await waitForTwoFrames(page);
			const cursorDurationMs = await page.evaluate(() => {
				const cursor = document.querySelector("#cm6-vanilla .cm-cursor");
				const raw = window.getComputedStyle(cursor).animationDuration;
				if (raw.endsWith("ms")) return parseFloat(raw);
				if (raw.endsWith("s")) return parseFloat(raw) * 1000;
				return 0;
			});
			expect(cursorDurationMs).toBeGreaterThan(100);
			await page.emulateMedia({ reducedMotion: "no-preference" });
			await waitForTwoFrames(page);

			// 5. Pressing ?, Alt+W, and Ctrl+Shift+P inside .cm-editor does NOT hijack editor input
			const cmContent = page.locator("#cm6-vanilla .cm-content");
			await cmContent.click();
			await page.keyboard.press("?");
			await page.keyboard.press("Alt+w");
			await page.keyboard.press("Control+Shift+P");
			await waitForTwoFrames(page);

			await expect(page.locator(".mn-shortcut-modal")).toHaveCount(0);
			const postShortcutState = await page.evaluate(() => ({
				searchOpen: window.$tw.wiki.getTiddlerText("$:/temp/volatile/slipstream/search-open") || "",
				searchQuery: window.$tw.wiki.getTiddlerText("$:/temp/volatile/slipstream/global-search") || "",
				isWide: (window.$tw.wiki.getTiddler("CM6CompatTarget").fields.tags || []).includes("Wide"),
			}));
			expect(postShortcutState.searchOpen).not.toBe("yes");
			expect(postShortcutState.searchQuery).not.toContain(">");
			expect(postShortcutState.isWide).toBe(false);
		});
	}

	test("Relink Fixture: ViewTemplate references, EditTemplate rename banner, full-width config table, sticky edit header & pending tag/field save", async ({ page }) => {
		await page.evaluate(() => {
			window.$tw.wiki.addTiddler({
				title: "$:/test/relink-view-refs",
				tags: "$:/tags/ViewTemplate",
				text: '<div class="relink-view-references"><p>Relink References: [[Welcome to Slipstream]]</p></div>',
			});
			window.$tw.wiki.addTiddler({
				title: "$:/test/relink-edit-banner",
				tags: "$:/tags/EditTemplate",
				"list-after": "$:/core/ui/EditTemplate/title",
				text: '<div class="tc-relink-rename-banner">Relink will update 3 tiddlers referencing this title.</div>',
			});
			const longBody = Array.from({ length: 40 }, (_, i) => `Relink paragraph ${i + 1} for sticky edit header check.`).join("\n\n");
			window.$tw.wiki.addTiddler({
				title: "RelinkFixtureNote",
				text: `${longBody}\n\n<table class="relink-config-table tc-max-width"><thead><tr><th>Field</th><th>Type</th><th>Whitelist</th></tr></thead><tbody><tr><td>list</td><td>list</td><td>enabled</td></tr><tr><td>caption</td><td>wikitext</td><td>enabled</td></tr></tbody></table>`,
			});
		});

		await openTiddler(page, "RelinkFixtureNote");
		await expect(page.locator(".relink-view-references").first()).toBeVisible();

		const viewTableAudit = await page.evaluate(() => {
			const table = document.querySelector("table.relink-config-table");
			const st = table ? window.getComputedStyle(table) : null;
			return {
				display: st ? st.display : null,
				width: table ? table.getBoundingClientRect().width : 0,
				scrollWidth: document.documentElement.scrollWidth,
				innerWidth: window.innerWidth,
			};
		});
		expect(viewTableAudit.display).toBe("table");
		expect(viewTableAudit.width).toBeGreaterThan(400);
		expect(viewTableAudit.scrollWidth).toBeLessThanOrEqual(viewTableAudit.innerWidth);

		// Enter Edit mode -> Relink banner visible, PinnedTiddlerBar hidden, sticky edit header stays visible on scroll
		await page.locator('.mn-pinned-tiddler-bar button[aria-label="Edit this tiddler"]').first().click();
		await page.locator(".tc-tiddler-edit-frame").first().waitFor({ state: "visible", timeout: 5_000 });
		await waitForTwoFrames(page);

		await expect(page.locator(".mn-pinned-tiddler-bar")).toHaveCount(0);
		await expect(page.locator(".tc-relink-rename-banner")).toBeVisible();

		// Type a pending tag & pending field WITHOUT clicking their "+ Add" buttons
		const tagInput = page.locator(".tc-tiddler-edit-frame .tc-add-tag-name input.tc-edit-texteditor").first();
		await tagInput.fill("RelinkPendingTag");
		const fieldNameInput = page.locator(".tc-tiddler-edit-frame .tc-edit-field-add-name-wrapper input.tc-edit-texteditor").first();
		await fieldNameInput.fill("relink-meta");
		const fieldValInput = page.locator(".tc-tiddler-edit-frame .tc-edit-field-add-value input.tc-edit-texteditor").first();
		await fieldValInput.fill("preserved-on-save");
		await waitForTwoFrames(page);

		// Scroll down -> sticky .tc-tiddler-edit-title remains visible below .mn-topbar
		await page.evaluate(() => window.scrollTo(0, 320));
		await waitForTwoFrames(page);
		const stickyCheck = await page.evaluate(() => {
			const topbar = document.querySelector(".mn-topbar").getBoundingClientRect();
			const editTitle = document.querySelector(".tc-tiddler-edit-frame .tc-tiddler-edit-title").getBoundingClientRect();
			return { topbarBottom: topbar.bottom, editTitleTop: editTitle.top, editTitleHeight: editTitle.height };
		});
		expect(stickyCheck.editTitleHeight).toBeGreaterThan(24);
		expect(stickyCheck.editTitleTop).toBeGreaterThanOrEqual(stickyCheck.topbarBottom - 2);
		expect(stickyCheck.editTitleTop).toBeLessThan(stickyCheck.topbarBottom + 30);

		// Click native Save button -> BOTH pending tag AND pending field commit cleanly via <$fieldmangler>
		await page.locator('.tc-tiddler-edit-frame button[aria-label="Confirm changes to this tiddler"]').first().click();
		await waitForTwoFrames(page);

		const savedFields = await page.evaluate(() => {
			const t = window.$tw.wiki.getTiddler("RelinkFixtureNote");
			return t ? { tags: t.fields.tags || [], relinkMeta: t.fields["relink-meta"] || "" } : null;
		});
		expect(savedFields).not.toBeNull();
		expect(savedFields.tags).toContain("RelinkPendingTag");
		expect(savedFields.relinkMeta).toBe("preserved-on-save");
	});

	test("Auto Complete / Edit-CompText Fixture: .ec_ac-completion and .ect-dropdown elevate frame to z-index 250 and pass hit-testing above adjacent frames", async ({ page }) => {
		await page.evaluate(() => {
			window.$tw.wiki.addTiddler({ title: "$:/config/slipstream/desktop-mode", text: "river" });
			window.$tw.wiki.addTiddler({
				title: "Draft of 'AutoCompTop'",
				"draft.of": "AutoCompTop",
				"draft.title": "AutoCompTop",
				text: "Typing [[Wel",
			});
			window.$tw.wiki.addTiddler({
				title: "AutoCompSiblingBelow",
				text: "Sibling frame directly below edit frame that must NOT occlude autocomplete popups.",
			});
			window.$tw.wiki.addTiddler({
				title: "$:/StoryList",
				list: ["Draft of 'AutoCompTop'", "AutoCompSiblingBelow"],
			});
			window.$tw.wiki.addTiddler({
				title: "$:/HistoryList",
				"current-tiddler": "Draft of 'AutoCompTop'",
			});
		});
		await waitForTwoFrames(page);

		for (const popupClass of ["ec_ac-completion", "ect-dropdown"]) {
			const hitResult = await page.evaluate((cls) => {
				const editFrame = document.querySelector(".tc-tiddler-edit-frame");
				const siblingFrame = document.querySelector('.tc-tiddler-frame[data-tiddler-title="AutoCompSiblingBelow"]');
				const existing = document.getElementById("test-ac-popup");
				if (existing) existing.remove();

				const popup = document.createElement("div");
				popup.id = "test-ac-popup";
				popup.className = cls;
				popup.style.cssText =
					"position: absolute; left: 40px; bottom: -110px; width: 240px; height: 140px; background: #fff; border: 1px solid #888; z-index: 90;";
				popup.innerHTML = '<div class="ac-option">Welcome to Slipstream</div>';
				editFrame.appendChild(popup);

				// Scroll popup into viewport so elementFromPoint can hit it
				popup.scrollIntoView({ block: "center" });
				const pr = popup.getBoundingClientRect();
				const sr = siblingFrame.getBoundingClientRect();
				// Hit-test inside the bottom region that overlaps the sibling frame below
				const cx = Math.round(pr.left + pr.width / 2);
				const cy = Math.round(Math.max(pr.top + 10, Math.min(pr.bottom - 10, sr.top + 25)));
				const hit = document.elementFromPoint(cx, cy);
				const res = {
					editFrameZ: parseInt(window.getComputedStyle(editFrame).zIndex, 10),
					siblingFrameZ: parseInt(window.getComputedStyle(siblingFrame).zIndex, 10),
					overlapsSibling: pr.bottom > sr.top,
					hitInsidePopup: Boolean(hit && (hit === popup || popup.contains(hit))),
				};
				popup.remove();
				return res;
			}, popupClass);

			expect(hitResult.editFrameZ, `${popupClass} elevates parent edit frame`).toBe(250);
			expect(hitResult.editFrameZ).toBeGreaterThan(hitResult.siblingFrameZ);
			expect(hitResult.overlapsSibling, `${popupClass} overlaps sibling frame`).toBe(true);
			expect(hitResult.hitInsidePopup, `${popupClass} must be hit-testable above sibling frame`).toBe(true);
		}
	});

	test("Streams, Core Colour/Image Choosers & Tag Colors Fixture: context menu, multi-column choosers, custom tag inline color, and $:/tags/Macro visibility", async ({ page }) => {
		await page.evaluate(() => {
			window.$tw.wiki.addTiddler({
				title: "CustomColorTag",
				color: "#147850",
			});
			window.$tw.wiki.addTiddler({
				title: "StreamsChoosersTagFixture",
				tags: ["CustomColorTag", "$:/tags/Macro", "$:/tags/Pinned", "Wide"],
				text: `
<div class="stream-list">
	<div class="stream-node-block">
		<span>Nested Streams Node</span>
		<div class="tc-drop-down sq-context-menu" style="position:relative; display:inline-flex; flex-direction:row; gap:4px;">
			<button class="sq-ctx-btn" style="display:inline-flex; width:32px; height:32px;">A</button>
			<button class="sq-ctx-btn" style="display:inline-flex; width:32px; height:32px;">B</button>
			<button class="sq-ctx-btn" style="display:inline-flex; width:32px; height:32px;">C</button>
		</div>
	</div>
</div>

<div class="tc-drop-down tc-colour-chooser" id="test-colour-chooser" style="position:relative; width:200px;">
	<button class="test-swatch" style="display:inline-block; width:24px; height:24px; background:#e11d48;"></button>
	<button class="test-swatch" style="display:inline-block; width:24px; height:24px; background:#2563eb;"></button>
	<button class="test-swatch" style="display:inline-block; width:24px; height:24px; background:#16a34a;"></button>
	<button class="test-swatch" style="display:inline-block; width:24px; height:24px; background:#d97706;"></button>
</div>

<div class="tc-drop-down tc-image-chooser" id="test-image-chooser" style="position:relative; width:200px;">
	<button class="test-img-swatch" style="display:inline-block; width:32px; height:32px;">1</button>
	<button class="test-img-swatch" style="display:inline-block; width:32px; height:32px;">2</button>
	<button class="test-img-swatch" style="display:inline-block; width:32px; height:32px;">3</button>
</div>

<span class="tc-tag-label test-inline-tag-color" style="background-color: rgb(20, 120, 80); color: rgb(255, 255, 255);">InlineCustomTag</span>
`,
			});
		});

		await openTiddler(page, "StreamsChoosersTagFixture");

		const audit = await page.evaluate(() => {
			const frame = document.querySelector('.tc-tiddler-frame[data-tiddler-title="StreamsChoosersTagFixture"]');
			const sqBtns = Array.from(frame.querySelectorAll(".sq-context-menu button.sq-ctx-btn")).map((b) => {
				const r = b.getBoundingClientRect();
				return { w: Math.round(r.width), top: Math.round(r.top) };
			});
			const colourSwatches = Array.from(frame.querySelectorAll("#test-colour-chooser .test-swatch")).map((b) => {
				const r = b.getBoundingClientRect();
				return { w: Math.round(r.width), top: Math.round(r.top) };
			});
			const imageSwatches = Array.from(frame.querySelectorAll("#test-image-chooser .test-img-swatch")).map((b) => {
				const r = b.getBoundingClientRect();
				return { w: Math.round(r.width), top: Math.round(r.top) };
			});

			const inlineTag = frame.querySelector(".test-inline-tag-color");
			const inlineTagSt = window.getComputedStyle(inlineTag);

			const twColorTagPill = frame.querySelector('.tc-tags-wrapper [data-tag-title="CustomColorTag"] .tc-tag-label');
			const twColorTagBg = twColorTagPill ? window.getComputedStyle(twColorTagPill).backgroundColor : "";

			const macroTagEl = frame.querySelector('.tc-tags-wrapper [data-tag-title="$:/tags/Macro"]');
			const pinnedTagEl = frame.querySelector('.tc-tags-wrapper [data-tag-title="$:/tags/Pinned"]');
			const wideTagEl = frame.querySelector('.tc-tags-wrapper [data-tag-title="Wide"]');

			return {
				sqBtns,
				colourSwatches,
				imageSwatches,
				inlineBg: inlineTagSt.backgroundColor,
				inlineFg: inlineTagSt.color,
				twColorTagBg,
				macroVisible: Boolean(macroTagEl && window.getComputedStyle(macroTagEl).display !== "none" && macroTagEl.getBoundingClientRect().width > 0),
				pinnedDisplay: pinnedTagEl ? window.getComputedStyle(pinnedTagEl).display : "missing",
				wideDisplay: wideTagEl ? window.getComputedStyle(wideTagEl).display : "missing",
			};
		});

		// Streams .sq-context-menu buttons stay compact horizontal row (NOT 100%-width stacked buttons)
		expect(audit.sqBtns.length).toBe(3);
		for (const b of audit.sqBtns) {
			expect(b.w).toBeLessThan(60);
		}
		expect(Math.abs(audit.sqBtns[0].top - audit.sqBtns[1].top)).toBeLessThanOrEqual(2);

		// Core Colour & Image Choosers preserve multi-column swatch layout (multiple swatches on same row)
		expect(audit.colourSwatches.length).toBe(4);
		for (const s of audit.colourSwatches) {
			expect(s.w).toBeLessThan(50);
		}
		expect(Math.abs(audit.colourSwatches[0].top - audit.colourSwatches[1].top)).toBeLessThanOrEqual(2);

		expect(audit.imageSwatches.length).toBe(3);
		for (const s of audit.imageSwatches) {
			expect(s.w).toBeLessThan(60);
		}
		expect(Math.abs(audit.imageSwatches[0].top - audit.imageSwatches[1].top)).toBeLessThanOrEqual(2);

		// Custom .tc-tag-label inline colors preserved (not clobbered by !important)
		expect(audit.inlineBg).toBe("rgb(20, 120, 80)");
		expect(audit.inlineFg).toBe("rgb(255, 255, 255)");
		expect(audit.twColorTagBg).toBe("rgb(20, 120, 80)");

		// $:/tags/Macro system tag stays visible in Reading View; $:/tags/Pinned and Wide stay hidden
		expect(audit.macroVisible).toBe(true);
		expect(audit.pinnedDisplay).toBe("none");
		expect(audit.wideDisplay).toBe("none");
	});

	test("Shiraz Dynamic Tables Fixture (Desktop 1440px): 12-col table keeps display: table, unclipped inline cell dropdown, and zero page overflow", async ({ page }) => {
		await page.evaluate(() => {
			const cols = Array.from({ length: 12 }, (_, i) => `<th>Column ${i + 1}</th>`).join("");
			const cells = Array.from({ length: 12 }, (_, i) =>
				i === 1
					? `<td style="position:relative;">Cell 2<div class="shiraz-cell-dropdown" style="position:absolute; left:0; top:100%; width:160px; height:90px; background:#fff; border:1px solid #666; z-index:40;">Inline Option A</div></td>`
					: `<td>Value ${i + 1}</td>`
			).join("");
			window.$tw.wiki.addTiddler({
				title: "ShirazTableDesktopFixture",
				text: `<div class="tbl-container" style="overflow-x:auto; max-width:100%; padding-bottom:100px;"><table class="table shiraz-dtable" style="width:100%;"><thead><tr>${cols}</tr></thead><tbody><tr>${cells}</tr></tbody></table></div>`,
			});
		});

		await openTiddler(page, "ShirazTableDesktopFixture");

		const audit = await page.evaluate(() => {
			const table = document.querySelector(".tbl-container table.shiraz-dtable");
			const dropdown = document.querySelector(".shiraz-cell-dropdown");
			const st = window.getComputedStyle(table);
			const dr = dropdown.getBoundingClientRect();
			const hit = document.elementFromPoint(
				Math.round(dr.left + dr.width / 2),
				Math.round(dr.top + dr.height / 2)
			);
			return {
				display: st.display,
				overflowY: st.overflowY,
				scrollWidth: document.documentElement.scrollWidth,
				innerWidth: window.innerWidth,
				dropdownHeight: dr.height,
				hitInsideDropdown: Boolean(hit && (hit === dropdown || dropdown.contains(hit))),
			};
		});

		expect(audit.display).toBe("table");
		expect(audit.overflowY).toBe("visible");
		expect(audit.dropdownHeight).toBeGreaterThanOrEqual(80);
		expect(audit.hitInsideDropdown).toBe(true);
		expect(audit.scrollWidth).toBeLessThanOrEqual(audit.innerWidth);
	});

	test("Two-Zone $ss.* Widget Portability (R-4): switching via Ctrl+Shift+L to Core PageTemplate removes shell overrides yet keeps $ss.* widgets styled", async ({ page }) => {
		await openTiddler(page, "Slipstream UI Primitives");
		await expect(page.locator(".mn-callout").first()).toBeVisible();
		await expect(page.locator(".mn-card").first()).toBeVisible();

		// Switch to Standard Core PageTemplate via Ctrl+Shift+L
		await switchLayoutViaShortcut(page, "Standard", STANDARD_LAYOUT);

		const portability = await page.evaluate(() => {
			const htmlStyle = window.getComputedStyle(document.documentElement);
			const storyRiver = document.querySelector(".tc-story-river");
			const inspect = (sel) => {
				const el = document.querySelector(sel);
				if (!el) return null;
				const st = window.getComputedStyle(el);
				const r = el.getBoundingClientRect();
				return {
					width: Math.round(r.width),
					height: Math.round(r.height),
					display: st.display,
					bg: st.backgroundColor,
					borderTopWidth: parseFloat(st.borderTopWidth || "0"),
					borderLeftWidth: parseFloat(st.borderLeftWidth || "0"),
					borderRadius: parseFloat(st.borderRadius || "0"),
				};
			};

			return {
				appShellCount: document.querySelectorAll(".mn-app-shell").length,
				storyRiverDisplay: storyRiver ? window.getComputedStyle(storyRiver).display : null,
				shellTopbarToken: htmlStyle.getPropertyValue("--mn-topbar-height").trim(),
				fallbackSuiteSurface: htmlStyle.getPropertyValue("--suite-surface-card").trim(),
				callout: inspect(".mn-callout"),
				card: inspect(".mn-card"),
				collapse: inspect(".mn-collapse"),
				stat: inspect(".mn-stat"),
				tabs: inspect(".mn-tabs"),
			};
		});

		// Zone 1: Slipstream shell & layout overrides are completely gone
		expect(portability.appShellCount).toBe(0);
		expect(portability.storyRiverDisplay).not.toBe("flex");
		expect(portability.shellTopbarToken).toBe("");
		expect(portability.fallbackSuiteSurface).not.toBe("");

		// Zone 2: All $ss.* content widgets STILL render with visible borders/backgrounds/layout via fallback tokens
		for (const [name, info] of [
			["callout", portability.callout],
			["card", portability.card],
			["collapse", portability.collapse],
			["stat", portability.stat],
			["tabs", portability.tabs],
		]) {
			expect(info, `Expected ${name} to render in Standard layout`).not.toBeNull();
			expect(info.width, `${name} width`).toBeGreaterThan(40);
			expect(info.height, `${name} height`).toBeGreaterThan(20);
		}
		expect(portability.callout.bg).not.toBe("rgba(0, 0, 0, 0)");
		expect(portability.callout.borderLeftWidth).toBeGreaterThanOrEqual(2);
		expect(portability.card.bg).not.toBe("rgba(0, 0, 0, 0)");
		expect(portability.card.borderTopWidth).toBeGreaterThanOrEqual(1);
		expect(portability.collapse.borderTopWidth).toBeGreaterThanOrEqual(1);
		expect(portability.stat.borderTopWidth).toBeGreaterThanOrEqual(1);
		expect(portability.tabs.borderRadius).toBeGreaterThanOrEqual(0);

		// Restore Slipstream layout cleanly
		await switchLayoutViaShortcut(page, "Slipstream", SLIPSTREAM_LAYOUT);
		await expect(page.locator(".mn-app-shell")).toBeVisible();
	});

	test("TiddlyPWA safe-area rules exist for .mn-zen-exit-pill, mobile .mn-panel-left, and hardware-keyboard .mn-mobile-editor-bar", async ({ page }) => {
		const safeAreaRules = await page.evaluate(() => {
			const cssText = Array.from(document.querySelectorAll("style"))
				.map((s) => s.textContent || "")
				.join("\n");
			return {
				zenExitTopSafe: /\.mn-zen-exit-pill[\s\S]{0,400}env\(safe-area-inset-top/.test(cssText),
				zenExitRightSafe: /\.mn-zen-exit-pill[\s\S]{0,400}env\(safe-area-inset-right/.test(cssText),
				mobilePanelLeftSafe: /@media\s*\(max-width:\s*1023px\)[\s\S]{0,2000}\.mn-panel-left\s*\{[^}]*padding-left:\s*env\(safe-area-inset-left/.test(cssText),
				mobileEditorBarBottomSafe: /\.mn-kb-editing:not\(\.mn-kb-open\)\s+\.mn-mobile-editor-bar[\s\S]{0,300}env\(safe-area-inset-bottom/.test(cssText),
			};
		});

		expect(safeAreaRules.zenExitTopSafe).toBe(true);
		expect(safeAreaRules.zenExitRightSafe).toBe(true);
		expect(safeAreaRules.mobilePanelLeftSafe).toBe(true);
		expect(safeAreaRules.mobileEditorBarBottomSafe).toBe(true);
	});
});

test.describe("Wave 2 Plugin Ecosystem Compatibility - Mobile (390x844)", () => {
	test.beforeEach(async ({ page }, testInfo) => {
		test.skip(testInfo.project.name !== "mobile-chromium", "Mobile-only plugin compatibility suite");
		await page.goto("/");
		await waitForSlipstreamReady(page);
		await openTiddler(page, "Welcome to Slipstream");
	});

	test("Shiraz 12-col table, Relink views, and Streams inline view textarea keep zero page overflow on Mobile 390px", async ({ page }) => {
		await page.evaluate(() => {
			const cols = Array.from({ length: 12 }, (_, i) => `<th>C${i + 1}</th>`).join("");
			const cells = Array.from({ length: 12 }, (_, i) => `<td>Cell ${i + 1}</td>`).join("");
			window.$tw.wiki.addTiddler({
				title: "MobilePluginCompatFixture",
				text: `
<div class="tbl-container" style="overflow-x:auto; max-width:100%;">
	<table class="table shiraz-dtable" style="width:100%;"><thead><tr>${cols}</tr></thead><tbody><tr>${cells}</tr></tbody></table>
</div>
<div class="stream-list">
	<div class="stream-node-block">
		<$edit-text tiddler="$:/temp/mobile-stream-node" tag="textarea" class="tc-edit-texteditor stream-inline-ta" />
	</div>
</div>
`,
			});
		});

		await openTiddler(page, "MobilePluginCompatFixture");

		const tableAudit = await page.evaluate(() => {
			const table = document.querySelector(".tbl-container table.shiraz-dtable");
			const st = window.getComputedStyle(table);
			return {
				display: st.display,
				overflowY: st.overflowY,
				scrollWidth: document.documentElement.scrollWidth,
				innerWidth: window.innerWidth,
			};
		});
		expect(tableAudit.display).toBe("table");
		expect(tableAudit.overflowY).toBe("visible");
		expect(tableAudit.scrollWidth).toBeLessThanOrEqual(tableAudit.innerWidth);

		// Focusing inline view-mode Streams textarea must NOT hide .mn-mobile-bottombar
		await page.locator(".stream-node-block textarea.stream-inline-ta").click();
		await waitForTwoFrames(page);
		await expect(page.locator(".mn-mobile-bottombar")).toBeVisible();
		await assertMobileLayoutInvariants(page, expect, {
			hitTestSelectors: [".mn-mobile-bottombar"],
		});
	});

	test("TiddlyPWA split-screen narrow viewport focus on non-edit input does NOT false-trigger virtual keyboard or hide .mn-mobile-bottombar", async ({ page }) => {
		await page.evaluate(() => {
			window.$tw.wiki.addTiddler({
				title: "PwaSplitScreenInputNote",
				text: '<input type="text" class="pwa-view-input" value="hello" />',
			});
		});
		await openTiddler(page, "PwaSplitScreenInputNote");

		const input = page.locator(".pwa-view-input");
		await input.click();
		await waitForTwoFrames(page);

		const metrics = await page.evaluate(() => {
			const mod = window.$tw.modules.execute("$:/plugins/mblackman/slipstream/startup/mobile-keyboard.js");
			const shell = document.querySelector(".mn-app-shell");
			mod.resetBaseline();
			// Split-screen PWA window: physical screen is 1000px tall, but split window innerHeight & visualViewport are both 520px
			const splitPwaWin = {
				innerWidth: 390,
				innerHeight: 520,
				screen: { height: 1000 },
				visualViewport: { height: 520, offsetTop: 0 },
			};
			const res = mod.updateViewportMetrics(shell, splitPwaWin, document, window.$tw.wiki);
			const bar = document.querySelector(".mn-mobile-bottombar");
			const barStyle = window.getComputedStyle(bar);
			return {
				res,
				hasKbOpen: shell.classList.contains("mn-kb-open"),
				barOpacity: parseFloat(barStyle.opacity || "1"),
				barPointerEvents: barStyle.pointerEvents,
			};
		});

		expect(metrics.res.kbOpen).toBe(false);
		expect(metrics.res.isContentShrink).toBe(false);
		expect(metrics.hasKbOpen).toBe(false);
		expect(metrics.barOpacity).toBeGreaterThan(0.9);
		expect(metrics.barPointerEvents).not.toBe("none");
		await expect(page.locator(".mn-mobile-bottombar")).toBeVisible();
	});
});
