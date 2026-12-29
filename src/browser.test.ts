import { emulateMedia, setViewport } from "@web/test-runner-commands";
import { initMancha, injectCss, Renderer, type RenderParams, scanAndInject } from "./browser.js";
import { testSuite as pluginsTestSuite } from "./plugins.test.js";
import { testSuite as rendererTestSuite } from "./renderer.test.js";
import { REACTIVE_DEBOUNCE_MILLIS } from "./store.js";
import { assert, setInnerHTML, sleepForReactivity } from "./test_utils.js";

describe("Browser", () => {
	// Plugins test suite.
	pluginsTestSuite(Renderer);

	// Apply the test suites to the `Renderer` class.
	rendererTestSuite(Renderer);

	describe("CSS Injection", () => {
		// Track styles added during tests for cleanup.
		let addedStyles: Element[] = [];

		afterEach(() => {
			// Remove styles added during the test.
			addedStyles.forEach((style) => {
				style.remove();
			});
			addedStyles = [];
		});

		it("injectCss adds a style element to head", () => {
			const initialCount = document.head.querySelectorAll("style").length;
			injectCss(["minimal"]);
			const styles = document.head.querySelectorAll("style");
			assert.equal(styles.length, initialCount + 1);
			addedStyles.push(styles[styles.length - 1]);
		});

		it("injectCss adds multiple style elements", () => {
			const initialCount = document.head.querySelectorAll("style").length;
			injectCss(["minimal", "utils"]);
			const styles = document.head.querySelectorAll("style");
			// minimal (1) + utils (basic + utils = 2) + possibly custom sheet
			assert.ok(styles.length >= initialCount + 3, "Should add at least 3 style elements");
			for (let i = initialCount; i < styles.length; i++) {
				addedStyles.push(styles[i]);
			}
		});

		it("injectCss(['minimal']) adds a style element", () => {
			const initialCount = document.head.querySelectorAll("style").length;
			injectCss(["minimal"]);
			const styles = document.head.querySelectorAll("style");
			assert.equal(styles.length, initialCount + 1);
			addedStyles.push(styles[styles.length - 1]);
		});

		it("injectCss(['utils']) adds style elements (basic + utils)", () => {
			const initialCount = document.head.querySelectorAll("style").length;
			injectCss(["utils"]);
			const styles = document.head.querySelectorAll("style");
			// utils now injects basic reset + utility classes = 2 style elements
			assert.ok(styles.length >= initialCount + 2, "Should add at least 2 style elements");
			for (let i = initialCount; i < styles.length; i++) {
				addedStyles.push(styles[i]);
			}
		});

		it("injected style elements contain CSS content", () => {
			injectCss(["minimal"]);
			const styles = document.head.querySelectorAll("style");
			const lastStyle = styles[styles.length - 1];
			addedStyles.push(lastStyle);

			// Verify the style has non-empty content.
			assert.ok(lastStyle.textContent && lastStyle.textContent.length > 0);
		});

		it("keeps the button reset at element specificity", () => {
			const initialCount = document.head.querySelectorAll("style").length;
			const target = document.createElement("div");
			try {
				injectCss(["utils"]);
				const page = document.createElement("style");
				page.textContent =
					"button{background-color:rgb(1, 2, 3)}input{background-color:rgb(7, 8, 9)}";
				document.head.appendChild(page);

				setInnerHTML(
					target,
					`<button id="b-plain"></button>` +
						`<button id="b-button" type="button"></button>` +
						`<button id="b-submit" type="submit"></button>` +
						`<button id="b-util" type="button" class="bg-[#040506]"></button>` +
						`<input id="i-button" type="button" />` +
						`<input id="i-reset" type="reset" />` +
						`<input id="i-submit" type="submit" />`,
				);
				document.body.appendChild(target);
				scanAndInject(target);

				const style = (id: string) => getComputedStyle(target.querySelector(`#${id}`) as Element);
				assert.equal(style("b-plain").backgroundColor, "rgb(1, 2, 3)");
				assert.equal(style("b-button").backgroundColor, "rgb(1, 2, 3)");
				assert.equal(style("b-submit").backgroundColor, "rgb(1, 2, 3)");
				assert.equal(style("b-util").backgroundColor, "rgb(4, 5, 6)");
				for (const id of ["i-button", "i-reset", "i-submit"]) {
					assert.equal(style(id).backgroundColor, "rgb(7, 8, 9)", id);
					assert.equal(style(id).cursor, "pointer", id);
				}
			} finally {
				target.remove();
				const styles = document.head.querySelectorAll("style");
				for (let i = initialCount; i < styles.length; i++) addedStyles.push(styles[i]);
			}
		});

		it("resets links to inherit color and text-decoration", () => {
			const initialCount = document.head.querySelectorAll("style").length;
			const target = document.createElement("div");
			try {
				injectCss(["utils"]);
				target.style.color = "rgb(10, 20, 30)";
				setInnerHTML(
					target,
					`<a id="a-plain" href="#unvisited">plain</a>` +
						`<span style="text-decoration: underline"><a id="a-underlined-parent" href="#unvisited">nested</a></span>` +
						`<a id="a-util" href="#unvisited" class="text-white underline">styled</a>`,
				);
				document.body.appendChild(target);

				const style = (id: string) => getComputedStyle(target.querySelector(`#${id}`) as Element);
				assert.equal(style("a-plain").color, "rgb(10, 20, 30)");
				assert.equal(style("a-plain").textDecorationLine, "none");
				assert.equal(style("a-underlined-parent").textDecorationLine, "underline");
				assert.equal(style("a-util").color, "rgb(255, 255, 255)");
				assert.equal(style("a-util").textDecorationLine, "underline");
			} finally {
				target.remove();
				const styles = document.head.querySelectorAll("style");
				for (let i = initialCount; i < styles.length; i++) addedStyles.push(styles[i]);
			}
		});
	});

	describe("On-demand CSS for rendered content", () => {
		// Track styles added during tests for cleanup.
		let addedStyles: Element[] = [];

		// Find an injected on-demand rule containing the given substring.
		// NOTE: tests use unique CSS values so leftover rules from other tests
		// can never satisfy an assertion by accident.
		function findCustomRule(substr: string): string | null {
			for (const style of document.querySelectorAll('style[data-mancha="custom"]')) {
				const sheet = (style as HTMLStyleElement).sheet;
				for (const rule of Array.from(sheet?.cssRules ?? [])) {
					if (rule.cssText.includes(substr)) return rule.cssText;
				}
			}
			return null;
		}

		beforeEach(() => {
			// On-demand scanning is gated on the utils style element; remove any
			// leftovers so each test controls whether utils CSS is active.
			for (const el of document.querySelectorAll('style[data-mancha="utils"]')) el.remove();
		});

		afterEach(() => {
			for (const style of addedStyles) style.remove();
			addedStyles = [];
		});

		it("injects variant rules for content mounted after injectCss", async () => {
			const initialCount = document.head.querySelectorAll("style").length;
			injectCss(["utils"]);

			// Simulate content rendered by mount() after injectCss (e.g. an <include>).
			const renderer = new Renderer();
			const fragment = renderer.parseHTML(
				`<div id="postmount" class="lg:block"><span class="xl:w-[100px]"></span></div>`,
			);
			const target = fragment.querySelector("#postmount") as Element;
			document.body.appendChild(target);
			await renderer.mount(target);

			const lgRule = findCustomRule("min-width: 1024px");
			assert.ok(lgRule?.includes("display: block"), `Should inject lg:block rule, got: ${lgRule}`);
			const xlRule = findCustomRule("min-width: 1280px");
			assert.ok(
				xlRule?.includes("width: 100px"),
				`Should inject xl:w-[100px] rule, got: ${xlRule}`,
			);

			target.remove();
			const styles = document.head.querySelectorAll("style");
			for (let i = initialCount; i < styles.length; i++) addedStyles.push(styles[i]);
		});

		it("injects variant rules when a :class binding produces them on state change", async () => {
			const initialCount = document.head.querySelectorAll("style").length;
			injectCss(["utils"]);

			// The variant class only appears in the expression result, never in markup.
			const renderer = new Renderer({ expanded: false });
			const fragment = renderer.parseHTML(
				`<div id="dynclass" :class="expanded ? 'md:w-[123px]' : 'hidden'"></div>`,
			);
			const target = fragment.querySelector("#dynclass") as Element;
			document.body.appendChild(target);
			await renderer.mount(target);

			assert.equal(findCustomRule("width: 123px"), null, "Should not inject before toggle");

			await renderer.set("expanded", true);

			const rule = findCustomRule("width: 123px");
			assert.ok(rule?.includes("min-width: 768px"), `Should inject md:w-[123px], got: ${rule}`);

			target.remove();
			const styles = document.head.querySelectorAll("style");
			for (let i = initialCount; i < styles.length; i++) addedStyles.push(styles[i]);
		});

		it("picks up a class from a sheet that arrives right after it missed", async () => {
			const initialCount = document.head.querySelectorAll("style").length;
			injectCss(["utils"]);

			const renderer = new Renderer({ cls: "hover:bg-brandx" });
			const fragment = renderer.parseHTML(`<button id="latesheet" :class="cls"></button>`);
			const target = fragment.querySelector("#latesheet") as Element;
			document.body.appendChild(target);
			const originalWarn = console.warn;
			console.warn = () => {};
			const late = document.createElement("style");
			try {
				await renderer.mount(target);
				late.textContent = ".bg-brandx { background-color: #123456 }";
				document.head.appendChild(late);
				await renderer.set("cls", "hover:bg-brandx p-1");
				await sleepForReactivity();
			} finally {
				console.warn = originalWarn;
			}

			const rule = findCustomRule("bg-brandx");
			assert.ok(rule?.includes(":hover"), `Should inject hover:bg-brandx, got: ${rule}`);

			target.remove();
			late.remove();
			const styles = document.head.querySelectorAll("style");
			for (let i = initialCount; i < styles.length; i++) addedStyles.push(styles[i]);
		});

		it("injects variant rules when an :attr:class binding produces them on state change", async () => {
			const initialCount = document.head.querySelectorAll("style").length;
			injectCss(["utils"]);

			// Same as the :class case, but written through the generic attribute path.
			const renderer = new Renderer({ expanded: false });
			const fragment = renderer.parseHTML(
				`<div id="dynattrclass" :attr:class="expanded ? 'md:w-[124px]' : 'hidden'"></div>`,
			);
			const target = fragment.querySelector("#dynattrclass") as Element;
			document.body.appendChild(target);
			await renderer.mount(target);

			assert.equal(findCustomRule("width: 124px"), null, "Should not inject before toggle");

			await renderer.set("expanded", true);

			// The binding itself always worked; only the rule injection was missing.
			assert.equal(target.getAttribute("class"), "md:w-[124px]");
			const rule = findCustomRule("width: 124px");
			assert.ok(rule?.includes("min-width: 768px"), `Should inject md:w-[124px], got: ${rule}`);

			target.remove();
			const styles = document.head.querySelectorAll("style");
			for (let i = initialCount; i < styles.length; i++) addedStyles.push(styles[i]);
		});

		it("injects rules for a static class revealed by :if after mount", async () => {
			const initialCount = document.head.querySelectorAll("style").length;
			injectCss(["utils"]);

			// The element is swapped for a placeholder during render, so the
			// end-of-mount scan never sees it; only the reveal can inject.
			const renderer = new Renderer({ show: false });
			const fragment = renderer.parseHTML(
				`<div id="ifhidden"><span :if="show" class="md:w-[302px]"></span></div>`,
			);
			const target = fragment.querySelector("#ifhidden") as Element;
			document.body.appendChild(target);
			await renderer.mount(target);

			assert.equal(findCustomRule("width: 302px"), null, "Should not inject while hidden");

			await renderer.set("show", true);

			const rule = findCustomRule("width: 302px");
			assert.ok(rule?.includes("min-width: 768px"), `Should inject md:w-[302px], got: ${rule}`);

			target.remove();
			const styles = document.head.querySelectorAll("style");
			for (let i = initialCount; i < styles.length; i++) addedStyles.push(styles[i]);
		});

		it("injects rules for a static class in :html content rendered after mount", async () => {
			const initialCount = document.head.querySelectorAll("style").length;
			injectCss(["utils"]);

			// :html renders through a subrenderer that never calls mount(), so
			// its content postdates every tree scan.
			const renderer = new Renderer({ content: "" });
			const fragment = renderer.parseHTML(`<div id="dynhtml" :html="content"></div>`);
			const target = fragment.querySelector("#dynhtml") as Element;
			document.body.appendChild(target);
			await renderer.mount(target);

			assert.equal(findCustomRule("width: 305px"), null, "Should not inject before content");

			await renderer.set("content", `<span class="md:w-[305px]"></span>`);

			const rule = findCustomRule("width: 305px");
			assert.ok(rule?.includes("min-width: 768px"), `Should inject md:w-[305px], got: ${rule}`);

			target.remove();
			const styles = document.head.querySelectorAll("style");
			for (let i = initialCount; i < styles.length; i++) addedStyles.push(styles[i]);
		});

		it("injects a plain custom value from :class that no tree scan can see", async () => {
			const initialCount = document.head.querySelectorAll("style").length;
			injectCss(["utils"]);

			// The :if placeholder keeps this element out of the document while the
			// end-of-mount scan runs, so the :class effect is the only thing that
			// can inject the rule. Asserting it at mount time instead would pass
			// even with :class injection removed, since the scan sees the class.
			const renderer = new Renderer({ show: false });
			const fragment = renderer.parseHTML(
				`<div id="clsonly"><span :if="show" :class="'w-[501px]'"></span></div>`,
			);
			const target = fragment.querySelector("#clsonly") as Element;
			document.body.appendChild(target);
			await renderer.mount(target);

			assert.ok(
				findCustomRule("width: 501px"),
				"Should inject w-[501px] from the :class effect alone",
			);

			target.remove();
			const styles = document.head.querySelectorAll("style");
			for (let i = initialCount; i < styles.length; i++) addedStyles.push(styles[i]);
		});

		it("does not inject on-demand rules from mount unless utils CSS was injected", async () => {
			// No injectCss() call: apps using their own CSS should be left alone.
			const renderer = new Renderer();
			const fragment = renderer.parseHTML(
				`<div id="noutils"><span class="lg:w-[321px]"></span></div>`,
			);
			const target = fragment.querySelector("#noutils") as Element;
			document.body.appendChild(target);
			await renderer.mount(target);

			assert.equal(findCustomRule("width: 321px"), null, "Should not inject without utils CSS");
			target.remove();
		});

		it("scanAndInject injects rules for markup the renderer did not produce", () => {
			const initialCount = document.head.querySelectorAll("style").length;
			injectCss(["utils"]);

			// Markup inserted outside the renderer is never scanned automatically.
			const target = document.createElement("div");
			setInnerHTML(target, `<div class="w-[137px]"><span class="sm:w-[219px]"></span></div>`);
			document.body.appendChild(target);

			assert.equal(findCustomRule("width: 137px"), null, "Should not inject before scan");

			scanAndInject(target);

			const child = target.querySelector(".w-\\[137px\\]") as HTMLElement;
			assert.equal(getComputedStyle(child).width, "137px", "Should apply the injected rule");
			const variantRule = findCustomRule("width: 219px");
			assert.ok(
				variantRule?.includes("min-width: 640px"),
				`Should inject sm:w-[219px] rule, got: ${variantRule}`,
			);

			target.remove();
			const styles = document.head.querySelectorAll("style");
			for (let i = initialCount; i < styles.length; i++) addedStyles.push(styles[i]);
		});

		it("applies empty:, aria-* and has-* variant rules", () => {
			const initialCount = document.head.querySelectorAll("style").length;
			injectCss(["utils"]);

			const target = document.createElement("div");
			setInnerHTML(
				target,
				`<ul id="v-empty" class="block empty:hidden"></ul>` +
					`<div id="v-aria" aria-pressed="true" class="aria-pressed:w-[141px]"></div>` +
					`<div id="v-aria-off" aria-pressed="false" class="aria-pressed:w-[141px]"></div>` +
					`<div id="v-aria-arb" aria-current="page" class="aria-[current=page]:w-[142px]"></div>` +
					`<div id="v-has" class="has-checked:w-[143px]"><input type="checkbox" checked /></div>` +
					`<div id="v-has-arb" class="has-[:checked]:w-[144px]"><input type="radio" checked /></div>` +
					`<div aria-pressed="true" class="divide-y aria-pressed:divide-red-500/50"><p id="v-divide"></p><p></p></div>`,
			);
			document.body.appendChild(target);
			scanAndInject(target);

			const style = (id: string) => getComputedStyle(target.querySelector(`#${id}`) as Element);
			assert.equal(style("v-empty").display, "none");
			assert.equal(style("v-aria").width, "141px");
			assert.notEqual(style("v-aria-off").width, "141px");
			assert.equal(style("v-aria-arb").width, "142px");
			assert.equal(style("v-has").width, "143px");
			assert.equal(style("v-has-arb").width, "144px");
			assert.ok(style("v-divide").borderBottomColor.endsWith(", 0.5)"));

			target.remove();
			const styles = document.head.querySelectorAll("style");
			for (let i = initialCount; i < styles.length; i++) addedStyles.push(styles[i]);
		});

		it("applies stacked variant rules", async () => {
			const initialCount = document.head.querySelectorAll("style").length;
			injectCss(["utils"]);

			const target = document.createElement("div");
			setInnerHTML(
				target,
				`<div id="s-on" aria-pressed="true" class="md:aria-pressed:w-[151px]"></div>` +
					`<div id="s-off" aria-pressed="false" class="md:aria-pressed:w-[151px]"></div>` +
					`<div id="s-dark" class="dark:md:w-[152px]"></div>` +
					// The more specific stack wins even though it is injected first.
					`<div id="s-spec" aria-pressed="true" class="aria-pressed:has-checked:w-[153px] aria-pressed:w-[154px]"><input type="checkbox" checked /></div>` +
					// Media conditions add no specificity, so the later-injected rule wins.
					`<div id="s-order" class="dark:md:w-[155px] md:w-[156px]"></div>`,
			);
			document.body.appendChild(target);
			scanAndInject(target);

			const style = (id: string) => getComputedStyle(target.querySelector(`#${id}`) as Element);
			const { innerWidth: width, innerHeight: height } = window;
			try {
				await setViewport({ width: 1024, height: 768 });
				await emulateMedia({ colorScheme: "dark" });
				assert.equal(style("s-on").width, "151px");
				assert.notEqual(style("s-off").width, "151px");
				assert.equal(style("s-dark").width, "152px");
				assert.equal(style("s-spec").width, "153px");
				assert.equal(style("s-order").width, "156px");

				await emulateMedia({ colorScheme: "light" });
				assert.notEqual(style("s-dark").width, "152px");
				await setViewport({ width: 600, height: 768 });
				assert.notEqual(style("s-on").width, "151px");
			} finally {
				await setViewport({ width, height });
				await emulateMedia({ colorScheme: "light" });
				target.remove();
				const styles = document.head.querySelectorAll("style");
				for (let i = initialCount; i < styles.length; i++) addedStyles.push(styles[i]);
			}
		});
	});

	describe("Deprecated CSS names", () => {
		it("injectCss(['basic']) is a silent no-op", () => {
			const initialCount = document.head.querySelectorAll("style").length;
			injectCss(["basic"]);
			const styles = document.head.querySelectorAll("style");
			assert.equal(styles.length, initialCount, "Should not add any style elements");
		});

		it("injectCss(['custom']) is a silent no-op", () => {
			const initialCount = document.head.querySelectorAll("style").length;
			injectCss(["custom"]);
			const styles = document.head.querySelectorAll("style");
			assert.equal(styles.length, initialCount, "Should not add any style elements");
		});
	});

	describe("<include> of a missing file", () => {
		it("fails instead of inserting the error page", async () => {
			const renderer = new Renderer();
			const fragment = renderer.parseHTML(`<include src="/no-such-file.tpl.html"></include>`);
			const err = await renderer.mount(fragment).catch((e: Error) => e);
			assert.ok(/404/.test(String(err?.message)), String(err));
		});
	});

	describe("initMancha", () => {
		it("returns a Renderer instance", async () => {
			const renderer = await initMancha();
			assert.ok(renderer instanceof Renderer);
		});

		it("enables debug mode when debug option is true", async () => {
			const renderer = await initMancha({ debug: true });
			assert.ok(renderer instanceof Renderer);
		});

		it("uncloak should wait for requestAnimationFrame to prevent FOUC", async () => {
			if (typeof globalThis.requestAnimationFrame !== "function") {
				return;
			}
			let rAFCalled = 0;
			const originalRAF = globalThis.requestAnimationFrame;

			// Mock requestAnimationFrame to count calls.
			globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
				rAFCalled++;
				return originalRAF(callback);
			};

			try {
				// Manually add the cloak style as a user would.
				const style = document.createElement("style");
				style.id = "mancha-cloak";
				style.textContent = "body { opacity: 0 !important; }";
				document.head.appendChild(style);

				// Initialize Mancha. This should trigger uncloaking.
				await initMancha({ cloak: true });

				// Verify that requestAnimationFrame was called twice.
				assert.ok(
					rAFCalled === 2,
					`requestAnimationFrame should be called exactly twice to ensure styles are applied (called ${rAFCalled} times)`,
				);
			} finally {
				// Restore original rAF and cleanup.
				globalThis.requestAnimationFrame = originalRAF;
				document.getElementById("mancha-cloak")?.remove();
			}
		});

		it("mounts to target element when target option is provided", async () => {
			// Create a target element using parseHTML to avoid innerHTML security restrictions.
			const renderer = new Renderer();
			const fragment = renderer.parseHTML(
				'<div id="test-target"><span :text="message"></span></div>',
			);
			const target = fragment.querySelector("#test-target") as Element;
			document.body.appendChild(target);

			// Verify the element is in the DOM with the :text attribute preserved.
			const domTarget = document.querySelector("#test-target");
			assert.ok(domTarget);
			const span = domTarget?.querySelector("span");
			assert.ok(span?.hasAttribute(":text") || span?.getAttribute("data-text"));

			// Mount to the target with initial state.
			const initRenderer = await initMancha({
				target: "#test-target",
				state: { message: "Hello" },
			});

			// Verify the initial state was rendered.
			assert.equal(target.querySelector("span")?.textContent, "Hello");

			// Update the value and verify it updates reactively.
			await initRenderer.set("message", "World");
			assert.equal(target.querySelector("span")?.textContent, "World");

			// Clean up.
			target.remove();
		});

		it("seeds the state option in one debounce window, not one per key", async () => {
			// Timers, not wall clock: seeding together leaves N notify() timers pending, serially 1.
			const KEY_COUNT = 25;
			const state = Object.fromEntries(Array.from({ length: KEY_COUNT }, (_, i) => [`key${i}`, i]));

			const originalSetTimeout = globalThis.setTimeout;
			let pending = 0;
			let peakPending = 0;
			try {
				globalThis.setTimeout = ((fn: () => void, delay?: number) => {
					peakPending = Math.max(peakPending, ++pending);
					return originalSetTimeout(() => {
						pending--;
						fn();
					}, delay);
				}) as typeof globalThis.setTimeout;
				await initMancha({ state });
			} finally {
				globalThis.setTimeout = originalSetTimeout;
			}

			assert.ok(
				peakPending >= KEY_COUNT,
				`Seeding ${KEY_COUNT} keys never had more than ${peakPending} timers pending, so it ` +
					`is waiting out a debounce window per key`,
			);
		});
	});

	describe("Cloaking", () => {
		// Helper to create test elements.
		function createTestElement(id: string): Element {
			const renderer = new Renderer();
			const fragment = renderer.parseHTML(`<div id="${id}"><span :text="msg"></span></div>`);
			const target = fragment.querySelector(`#${id}`) as Element;
			document.body.appendChild(target);
			return target;
		}

		afterEach(() => {
			// Clean up any leftover cloak styles and elements.
			document.getElementById("mancha-cloak")?.remove();
			document.querySelectorAll("[data-mancha-cloak]").forEach((el) => {
				el.removeAttribute("data-mancha-cloak");
			});
			document.querySelectorAll('[id^="cloak-test-"]').forEach((el) => {
				el.remove();
			});
		});

		it("cloaks and uncloaks target element with cloak: true", async () => {
			const target = createTestElement("cloak-test-1");

			// Verify element is visible initially.
			assert.ok(!target.hasAttribute("data-mancha-cloak"));

			// The cloaking happens synchronously at the start of initMancha.
			// We can't test the "cloaked" state easily since initMancha awaits until completion.
			// But we can verify the element is uncloaked after initMancha returns.
			await initMancha({
				target: "#cloak-test-1",
				cloak: true,
				state: { msg: "Hello" },
			});

			// After initMancha completes, element should be uncloaked.
			// After initMancha completes, element should be uncloaked.
			// The style tag should be removed (or empty if we only removed content, but we remove the element).
			assert.ok(!document.getElementById("mancha-cloak"), "Cloak style should be removed");

			// Verify rendering still worked.
			assert.equal(target.querySelector("span")?.textContent, "Hello");

			target.remove();
		});

		it("cloaks custom selector when specified", async () => {
			const target1 = createTestElement("cloak-test-2a");
			const target2 = createTestElement("cloak-test-2b");

			// Only target2 should be cloaked via custom selector.
			await initMancha({
				target: "#cloak-test-2a",
				cloak: { selector: "#cloak-test-2b" },
				state: { msg: "Test" },
			});

			// Both should be uncloaked after completion.
			assert.ok(!document.getElementById("mancha-cloak"));

			target1.remove();
			target2.remove();
		});

		it("callback receives renderer instance", async () => {
			const target = createTestElement("cloak-test-3");

			let callbackInvoked = false;
			let receivedRendererIsInstance = false;

			await initMancha({
				cloak: true,
				callback: async (renderer) => {
					callbackInvoked = true;
					receivedRendererIsInstance = renderer instanceof Renderer;

					// Manually mount within the callback.
					const el = document.querySelector("#cloak-test-3") as unknown as DocumentFragment;
					await renderer.set("msg", "Manual Mount");
					await renderer.mount(el);
				},
			});

			assert.ok(callbackInvoked, "callback should be called");
			assert.ok(receivedRendererIsInstance, "Should receive Renderer instance");
			assert.equal(target.querySelector("span")?.textContent, "Manual Mount");

			target.remove();
		});

		it("callback prevents automatic mounting", async () => {
			const target = createTestElement("cloak-test-4");

			await initMancha({
				target: "#cloak-test-4",
				state: { msg: "AutoMount" },
				callback: async () => {
					// Do nothing - don't mount.
				},
			});

			// The :text attribute should still be present since we didn't mount.
			assert.ok(
				target.querySelector("span")?.hasAttribute(":text"),
				"Should not have auto-mounted",
			);

			target.remove();
		});

		it("cloak with duration sets up transition animation", async () => {
			const target = createTestElement("cloak-test-5");

			// We can't easily test the animation timing, but we can verify it completes.
			const startTime = Date.now();
			await initMancha({
				target: "#cloak-test-5",
				cloak: { duration: 50 },
				state: { msg: "Animated" },
			});
			const duration = Date.now() - startTime;

			// Should have taken at least ~50ms due to the animation.
			assert.ok(duration >= 40, `Animation should have delayed (took ${duration}ms)`);
			assert.ok(!document.getElementById("mancha-cloak"));

			target.remove();
		});

		it("cloak: true reveals instantly without animation", async () => {
			// Deterministic rather than timed. A reveal's wall clock is dominated by parse, mount
			// and two animation frames — measured at 112ms here against the 50ms this test used to
			// budget — so a duration compares machines, not reveals. What "instant" has to mean is
			// that nothing waits out a duration: no transition in the cloak rule, and no timer
			// longer than the reactive debounce mancha's own writes schedule.
			const revealOf = async (id: string, cloak: boolean | { duration: number }) => {
				const target = createTestElement(id);
				const originalSetTimeout = globalThis.setTimeout;
				const delays: number[] = [];
				let cloakRule = "";
				try {
					globalThis.setTimeout = ((fn: () => void, delay?: number) => {
						delays.push(delay ?? 0);
						return originalSetTimeout(fn, delay);
					}) as typeof globalThis.setTimeout;
					await initMancha({
						target: `#${id}`,
						cloak,
						state: { msg: "Instant" },
						callback: async () => {
							// The cloak rule is removed once this resolves, so read it here.
							cloakRule = document.getElementById("mancha-cloak")?.textContent ?? "";
						},
					});
				} finally {
					globalThis.setTimeout = originalSetTimeout;
					target.remove();
				}
				assert.ok(!document.getElementById("mancha-cloak"), "Should end up revealed");
				return { cloakRule, longestDelay: Math.max(0, ...delays) };
			};

			const instant = await revealOf("cloak-test-6", true);
			assert.ok(instant.cloakRule.includes("opacity: 0"), "Should have cloaked to begin with");
			assert.ok(
				!instant.cloakRule.includes("transition"),
				`cloak: true should set up no transition, got: ${instant.cloakRule}`,
			);
			assert.ok(
				instant.longestDelay <= REACTIVE_DEBOUNCE_MILLIS,
				`cloak: true waited on a ${instant.longestDelay}ms timer, so it is animating`,
			);

			// The control: the same path with a duration does both of the above.
			const animated = await revealOf("cloak-test-6b", { duration: 400 });
			assert.ok(
				animated.cloakRule.includes("transition: opacity 400ms"),
				`A fade should set up a transition, got: ${animated.cloakRule}`,
			);
			assert.equal(animated.longestDelay, 400, "A fade should wait out its duration");
		});

		it("defaults cloak selector to body when no target specified", async () => {
			// The body should be cloaked when no target is specified.
			// Note: We can't easily test this without affecting the test runner's body.
			// Instead, verify that providing cloak without target doesn't throw.
			const renderer = await initMancha({
				cloak: true,
			});
			assert.ok(renderer instanceof Renderer);
		});

		it("reuse existing cloak style data if present (manual pre-cloaking)", async () => {
			// Manually create the style tag (simulate user avoiding FOUC).
			const style = document.createElement("style");
			style.id = "mancha-cloak";
			style.textContent = "body { opacity: 0 !important; }";
			document.head.appendChild(style);

			const target = createTestElement("cloak-test-7");

			await initMancha({
				target: "#cloak-test-7",
				cloak: true,
				state: { msg: "Pre-Cloaked" },
			});

			// Should have removed the style tag.
			assert.ok(!document.getElementById("mancha-cloak"));
			assert.equal(target.querySelector("span")?.textContent, "Pre-Cloaked");

			target.remove();
		});

		it("removes pre-cloaked style when using callback with duration (repro bug)", async () => {
			// Manually create the style tag (simulate ESM user pre-cloaking for FOUC).
			const style = document.createElement("style");
			style.id = "mancha-cloak";
			style.textContent = "body { opacity: 0 !important; }";
			document.head.appendChild(style);

			const target = createTestElement("cloak-test-8");

			// User's exact scenario: callback + cloak with duration.
			await initMancha({
				css: ["utils"],
				cloak: { duration: 100 },
				callback: async (renderer) => {
					await renderer.mount(
						document.querySelector("#cloak-test-8") as unknown as DocumentFragment,
					);
					await renderer.set("msg", "Hello World!");
				},
			});

			// Should have removed the style tag.
			assert.ok(
				!document.getElementById("mancha-cloak"),
				"Cloak style should be removed after callback with duration",
			);
			assert.equal(target.querySelector("span")?.textContent, "Hello World!");

			target.remove();
		});

		it("removes cloak even when callback throws an exception", async () => {
			// Manually create the style tag.
			const style = document.createElement("style");
			style.id = "mancha-cloak";
			style.textContent = "body { opacity: 0 !important; }";
			document.head.appendChild(style);

			const target = createTestElement("cloak-test-9");

			// User scenario: callback throws an error.
			try {
				await initMancha({
					cloak: { duration: 50 },
					callback: async () => {
						throw new Error("Simulated error in callback");
					},
				});
			} catch (_e) {
				// Expected to throw.
			}

			// Even though callback threw, cloak should still be removed.
			assert.ok(
				!document.getElementById("mancha-cloak"),
				"Cloak style should be removed even when callback throws",
			);

			target.remove();
		});

		it("removes manual cloak style even if cloak option is not provided", async () => {
			const style = document.createElement("style");
			style.id = "mancha-cloak";
			style.textContent = "body { opacity: 0 !important; }";
			document.head.appendChild(style);

			assert.ok(document.getElementById("mancha-cloak"), "Style should exist before init");

			createTestElement("cloak-test-manual-no-opt");

			await initMancha({
				target: "#cloak-test-manual-no-opt",
				// No cloak option provided
			});

			assert.ok(
				!document.getElementById("mancha-cloak"),
				"Cloak style should be removed even without cloak option",
			);
		});

		// Reads the cloak rule while initMancha is mid-render, before it is removed.
		const cloakRuleDuringInit = async (cloak?: boolean) => {
			let rule: string | undefined;
			await initMancha({
				cloak,
				callback: async () => {
					rule = document.getElementById("mancha-cloak")?.textContent ?? undefined;
				},
			});
			return rule;
		};

		it("cloaks the body by default", async () => {
			assert.equal(await cloakRuleDuringInit(), "body { opacity: 0 !important;  }");
			assert.ok(!document.getElementById("mancha-cloak"), "Should end up revealed");
		});

		it("does not cloak with cloak: false", async () => {
			assert.equal(await cloakRuleDuringInit(false), undefined);
		});

		it("keeps a manual cloak rule when no cloak option is given", async () => {
			const style = document.createElement("style");
			style.id = "mancha-cloak";
			style.textContent = "main { opacity: 0; }";
			document.head.appendChild(style);

			assert.equal(await cloakRuleDuringInit(), "main { opacity: 0; }");
			assert.ok(!document.getElementById("mancha-cloak"), "Should end up revealed");
		});
	});
	it("initMancha waits for DOMContentLoaded if document is loading", async () => {
		// Mock document.readyState
		const originalReadyState = document.readyState;
		Object.defineProperty(document, "readyState", {
			value: "loading",
			writable: true,
		});

		let resolved = false;
		const initPromise = initMancha().then(() => {
			resolved = true;
		});

		// Should not resolve yet
		await new Promise((resolve) => setTimeout(resolve, 10));
		assert.equal(resolved, false, "Should wait for DOMContentLoaded");

		// Trigger DOMContentLoaded
		window.dispatchEvent(new Event("DOMContentLoaded"));

		// Should now resolve
		await initPromise;
		assert.equal(resolved, true, "Should resolve after DOMContentLoaded");

		// Restore readyState
		Object.defineProperty(document, "readyState", {
			value: originalReadyState,
			writable: true,
		});
	});

	it("adds and removes mancha-loading class during initialization", async () => {
		// Verify class is not present initially
		assert.ok(!document.documentElement.classList.contains("mancha-loading"));

		let verifiedInsideCallback = false;

		await initMancha({
			callback: async () => {
				// Verify class is present during callback
				assert.ok(
					document.documentElement.classList.contains("mancha-loading"),
					"Class should be present during initialization",
				);
				verifiedInsideCallback = true;
				// Simulate some work
				await new Promise((resolve) => setTimeout(resolve, 10));
			},
		});

		assert.ok(verifiedInsideCallback, "Callback should have been called");
		// Verify class is removed after initialization
		assert.ok(
			!document.documentElement.classList.contains("mancha-loading"),
			"Class should be removed after initialization",
		);
	});
});

describe("Issue #31 Browser Reproduction", () => {
	afterEach(() => {
		// Clean up test elements
		document.querySelectorAll('[id^="issue31-"]').forEach((el) => {
			el.remove();
		});
	});

	it("Bug 2: :for inside :if re-renders after async state update (no await)", async () => {
		// Create test container
		const container = document.createElement("div");
		container.id = "issue31-bug2";
		setInnerHTML(
			container,
			`<div :if="screen === 'loading'">Loading...</div>
			<div :if="screen === 'loaded'" id="issue31-list">
				<div class="item" :for="item in getItems()" :data="{ label: item.name }">
					<span :text="label"></span>
				</div>
			</div>`,
		);
		document.body.appendChild(container);

		const renderer = new Renderer({
			screen: "loading",
			items: [] as Array<{ id: number; name: string }>,
			getItems() {
				return this.items || [];
			},
			async loadData() {
				await new Promise((r) => setTimeout(r, 50));
				this.items = [
					{ id: 1, name: "Item 1" },
					{ id: 2, name: "Item 2" },
					{ id: 3, name: "Item 3" },
				];
				this.screen = "loaded";
			},
		});

		await renderer.mount(container);

		// Key pattern: async call WITHOUT await (as reported in issue)
		renderer.$.loadData();

		// Wait for async operation to complete + reactivity
		await new Promise((r) => setTimeout(r, 200));

		// Check results
		const list = document.getElementById("issue31-list");
		assert.ok(list, "List container should be visible");

		const items = list ? list.querySelectorAll(".item") : [];
		assert.equal(items.length, 3, `Expected 3 items, got ${items.length}`);
	});

	it("Bug 1: :for + :data does not produce duplicates on initial render", async () => {
		// Create test container
		const container = document.createElement("div");
		container.id = "issue31-bug1";
		setInnerHTML(
			container,
			`<table id="issue31-table">
				<tbody>
					<tr :for="move in getMoves()"
						:data="{
							annotation: getAnnotation(move)
						}">
						<td :text="move.num + '.'"></td>
						<td :text="move.name + annotation"></td>
					</tr>
				</tbody>
			</table>`,
		);
		document.body.appendChild(container);

		const renderer = new Renderer({
			moves: [
				{ num: 1, name: "e4" },
				{ num: 2, name: "Nf3" },
				{ num: 3, name: "Bb5" },
			],
			getMoves() {
				return this.moves;
			},
			getAnnotation() {
				return "!";
			},
		});

		await renderer.mount(container);

		// Check for duplicates
		const tbody = document.querySelector("#issue31-table tbody");
		const rows = tbody ? tbody.querySelectorAll("tr") : [];

		// Should have exactly 3 rows, not 6
		assert.equal(rows.length, 3, `Expected 3 rows, got ${rows.length} (duplicates?)`);
	});

	it("Bug 1: rapid state updates do not cause duplicates", async () => {
		const container = document.createElement("div");
		container.id = "issue31-rapid";
		setInnerHTML(
			container,
			`<div :for="item in items" :data="{ label: item.name }" class="rapid-item">
				<span :text="label"></span>
			</div>`,
		);
		document.body.appendChild(container);

		const renderer = new Renderer({ items: [] as Array<{ name: string }> });
		await renderer.mount(container);

		// Rapid updates without waiting
		renderer.$.items = [{ name: "A" }];
		renderer.$.items = [{ name: "B" }, { name: "C" }];
		renderer.$.items = [{ name: "X" }, { name: "Y" }, { name: "Z" }];

		// Wait for all updates to settle
		await new Promise((r) => setTimeout(r, 100));

		const items = container.querySelectorAll(".rapid-item");
		assert.equal(items.length, 3, `Expected 3 items from final state, got ${items.length}`);
	});
});

describe("Issue #65 Browser Reproduction", () => {
	afterEach(() => {
		document.querySelectorAll('[id^="issue65-"]').forEach((el) => {
			el.remove();
		});
		document.getElementById("mancha-runtime-cloak")?.remove();
	});

	for (const [mode, keyAttribute] of [
		["non-keyed", ""],
		["keyed", ' :key="item.id"'],
	]) {
		it(`${mode} :for preserves style-producing directives`, async () => {
			const container = document.createElement("div");
			container.id = `issue65-${mode}`;
			setInnerHTML(
				container,
				`<span class="attr-style" :for="item in items"${keyAttribute}
					:attr:style="'width: ' + item.width + '; color: ' + item.color"></span>
				<span class="prop-style" :for="item in items"${keyAttribute}
					:prop:style="'width: ' + item.width + '; color: ' + item.color"></span>
				<span class="show-style" style="display: inline-block; color: teal"
					:for="item in items"${keyAttribute} :show="item.visible"></span>
				<span class="static-style" style="height: 7px; color: teal"
					:for="item in items"${keyAttribute}></span>`,
			);
			document.body.appendChild(container);

			const renderer = new Renderer({
				items: [
					{ id: 1, width: "75%", color: "red", visible: false },
					{ id: 2, width: "25%", color: "blue", visible: true },
				],
			});
			await renderer.mount(container);

			const elements = (selector: string) =>
				Array.from(container.querySelectorAll(selector)) as HTMLElement[];

			let attrStyles = elements(".attr-style");
			let propStyles = elements(".prop-style");
			let showStyles = elements(".show-style");
			let staticStyles = elements(".static-style");

			assert.equal(attrStyles[0].style.width, "75%");
			assert.equal(attrStyles[0].style.color, "red");
			assert.equal(attrStyles[1].style.width, "25%");
			assert.equal(propStyles[0].style.width, "75%");
			assert.equal(propStyles[0].style.color, "red");
			assert.equal(propStyles[1].style.width, "25%");
			assert.equal(showStyles[0].style.display, "none");
			assert.equal(showStyles[1].style.display, "inline-block");
			assert.equal(showStyles[1].style.color, "teal");
			assert.equal(staticStyles[0].style.height, "7px");
			assert.equal(staticStyles[0].style.color, "teal");

			await renderer.set("items", [
				{ id: 1, width: "60%", color: "green", visible: true },
				{ id: 2, width: "40%", color: "purple", visible: false },
				{ id: 3, width: "10%", color: "orange", visible: false },
			]);
			await sleepForReactivity();

			attrStyles = elements(".attr-style");
			propStyles = elements(".prop-style");
			showStyles = elements(".show-style");
			staticStyles = elements(".static-style");

			assert.deepEqual(
				attrStyles.map((el) => [el.style.width, el.style.color]),
				[
					["60%", "green"],
					["40%", "purple"],
					["10%", "orange"],
				],
			);
			assert.deepEqual(
				propStyles.map((el) => [el.style.width, el.style.color]),
				[
					["60%", "green"],
					["40%", "purple"],
					["10%", "orange"],
				],
			);
			assert.deepEqual(
				showStyles.map((el) => el.style.display),
				["inline-block", "none", "none"],
			);
			assert.equal(staticStyles[2].style.height, "7px");
			assert.equal(
				container.querySelectorAll(
					".attr-style[data-m-cloak], .prop-style[data-m-cloak], .show-style[data-m-cloak], .static-style[data-m-cloak]",
				).length,
				0,
			);
		});
	}

	it("cloaks clones until their mounted styles are ready", async () => {
		let releaseMount = () => {};
		const mountedGate = new Promise<void>((resolve) => {
			releaseMount = resolve;
		});

		class DelayedRenderer extends Renderer {
			override async mount(
				root: Document | DocumentFragment | Node,
				params?: RenderParams,
			): Promise<void> {
				await super.mount(root, params);
				if (this.has("$parent")) await mountedGate;
			}
		}

		const container = document.createElement("div");
		container.id = "issue65-delayed";
		setInnerHTML(
			container,
			`<span class="delayed-item" :for="item in items"
				:attr:style="'display: block'">{{ item }}</span>`,
		);
		document.body.appendChild(container);

		const mounting = new DelayedRenderer({ items: ["ready"] }).mount(container);
		let clone: HTMLElement | null = null;
		for (let attempt = 0; attempt < 20 && !clone; attempt++) {
			await new Promise((resolve) => setTimeout(resolve, 0));
			clone = container.querySelector(".delayed-item");
		}

		const hadMarkerWhileMounting = clone?.hasAttribute("data-m-cloak");
		const inlineDisplayWhileMounting = clone?.style.display;
		const computedDisplayWhileMounting = clone ? getComputedStyle(clone).display : null;
		releaseMount();
		await mounting;

		assert.ok(clone, "Expected the loop clone to be inserted synchronously");
		assert.equal(hadMarkerWhileMounting, true);
		assert.equal(inlineDisplayWhileMounting, "block");
		assert.equal(computedDisplayWhileMounting, "none");
		assert.equal(clone?.hasAttribute("data-m-cloak"), false);
		assert.equal(clone ? getComputedStyle(clone).display : null, "block");
		assert.equal(document.querySelectorAll("#mancha-runtime-cloak").length, 1);
	});

	describe("Transitions (:enter, :leave, :move)", () => {
		let container: HTMLDivElement;
		let styleEl: HTMLStyleElement;
		const waitMs = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
		// Animations start on the next frame, which headless Chromium can delay well past their duration.
		const settle = async () => {
			await Promise.allSettled(document.getAnimations().map((a) => a.finished));
			await waitMs(0);
		};

		beforeEach(() => {
			container = document.createElement("div");
			document.body.appendChild(container);
			styleEl = document.createElement("style");
			styleEl.textContent =
				".tr-op{opacity:1;transition:opacity 80ms linear}" +
				".tr-multi{opacity:1;transform:translateX(0px);transition:opacity 60ms linear,transform 220ms linear}" +
				".tr-delay{opacity:1;transition:opacity 60ms linear 40ms}" +
				".tr-mv{height:24px;transition:transform 80ms cubic-bezier(0.2, 0.8, 0.2, 1),opacity 80ms linear}" +
				".tr-mv-rot{height:24px;transform:rotate(5deg);transition:transform 80ms linear}" +
				".op-0{opacity:0}" +
				".leave-multi{opacity:0;transform:translateX(20px)}" +
				".abs{position:absolute}" +
				".done{text-decoration:line-through}" +
				".noop-cls{outline-offset:1px}" +
				"@keyframes fadeOut{from{opacity:1}to{opacity:0}}" +
				".kf-out{animation:fadeOut 80ms linear forwards}";
			document.head.appendChild(styleEl);
		});

		afterEach(async () => {
			await emulateMedia({ reducedMotion: "no-preference" });
			container.remove();
			styleEl.remove();
		});

		it("starts a CSS transition on :if enter and strips transition attributes", async () => {
			setInnerHTML(
				container,
				`<div id="t-if" class="tr-op" :if="visible" :enter="op-0" :leave="op-0">hi</div>`,
			);
			const renderer = new Renderer({ visible: false });
			await renderer.mount(container);

			await renderer.set("visible", true);
			const el = container.querySelector("#t-if") as HTMLElement;
			assert.ok(el, "element should be inserted");
			assert.equal(el.hasAttribute(":enter"), false);
			assert.equal(el.hasAttribute(":leave"), false);
			assert.equal(el.classList.contains("op-0"), false, "enter class removed synchronously");
			assert.ok(el.getAnimations().length > 0, "enter should start a Web Animation/transition");
		});

		it("waits for all animations on :if leave (Bug 5) and supports keyframe animations", async () => {
			setInnerHTML(
				container,
				`<div id="t-multi" class="tr-multi" :if="visible" :leave="leave-multi">hi</div>`,
			);
			const renderer = new Renderer({ visible: true });
			await renderer.mount(container);
			const el = container.querySelector("#t-multi") as HTMLElement;
			void el.offsetWidth;

			await renderer.set("visible", false);
			assert.ok(el.parentNode, "element should stay in DOM during leave");
			assert.equal(el.getAnimations().length, 2, "both opacity and transform transitions active");

			const [fast] = el
				.getAnimations()
				.sort(
					(x, y) =>
						Number(x.effect?.getComputedTiming().endTime) -
						Number(y.effect?.getComputedTiming().endTime),
				);
			await fast.finished;
			await waitMs(0);
			assert.ok(el.parentNode, "must not cut leave short after faster 60ms opacity transition");

			await settle();
			assert.equal(
				el.isConnected,
				false,
				"element should be removed after slower 220ms transition",
			);
		});

		it("supports keyframe animation on leave", async () => {
			setInnerHTML(container, `<div id="t-kf" :if="visible" :leave="kf-out">hi</div>`);
			const renderer = new Renderer({ visible: true });
			await renderer.mount(container);
			const el = container.querySelector("#t-kf") as HTMLElement;

			await renderer.set("visible", false);
			assert.ok(el.parentNode, "element should stay in DOM during keyframe leave");
			assert.ok(el.getAnimations().length > 0);

			await settle();
			assert.equal(el.isConnected, false, "element should be removed after keyframe animation");
		});

		it("removes :if element immediately when leave classes animate nothing", async () => {
			setInnerHTML(
				container,
				`<div id="t-noop" class="tr-delay" :if="visible" :leave="noop-cls">hi</div>`,
			);
			const renderer = new Renderer({ visible: true });
			await renderer.mount(container);

			await renderer.set("visible", false);
			assert.equal(container.querySelector("#t-noop"), null);
		});

		it("removes :if element immediately when no transition duration is set", async () => {
			setInnerHTML(container, `<div id="t-notr" :if="visible" :leave="op-0">hi</div>`);
			const renderer = new Renderer({ visible: true });
			await renderer.mount(container);

			await renderer.set("visible", false);
			assert.equal(container.querySelector("#t-notr"), null);
		});

		it("cancels leave when :if is re-entered quickly without duplicating", async () => {
			setInnerHTML(
				container,
				`<div class="t-cancel tr-op" :if="visible" :enter="op-0" :leave="op-0">hi</div>`,
			);
			const renderer = new Renderer({ visible: true });
			await renderer.mount(container);

			await renderer.set("visible", false);
			const leaving = container.querySelector(".t-cancel") as HTMLElement;
			assert.ok(leaving.classList.contains("op-0"));

			await renderer.set("visible", true);
			const nodes = container.querySelectorAll(".t-cancel");
			assert.equal(nodes.length, 1, "must not duplicate node");
			assert.equal(nodes[0], leaving);
			assert.equal(leaving.classList.contains("op-0"), false, "leave class should be cleared");

			await settle();
			assert.ok(leaving.parentNode, "cancelled leave must not detach element later");
		});

		it("animates :show enter, leave, and interrupted leave", async () => {
			setInnerHTML(
				container,
				`<div id="t-show" class="tr-op" :show="shown" :enter="op-0" :leave="op-0">hi</div>`,
			);
			const renderer = new Renderer({ shown: false });
			await renderer.mount(container);
			const el = container.querySelector("#t-show") as HTMLElement;
			assert.equal(el.style.display, "none");

			await renderer.set("shown", true);
			assert.equal(el.style.display, "");
			assert.ok(el.getAnimations().length > 0, "show enter should animate from display:none");

			await Promise.allSettled(el.getAnimations().map((a) => a.finished));
			await renderer.set("shown", false);
			assert.notEqual(el.style.display, "none", "should remain visible during leave");
			assert.ok(el.getAnimations().length > 0);

			// Re-show before leave completes.
			await renderer.set("shown", true);
			assert.equal(el.classList.contains("op-0"), false);
			await settle();
			assert.notEqual(el.style.display, "none");

			// Leave cleanly to completion.
			await renderer.set("shown", false);
			await settle();
			assert.equal(el.style.display, "none");
			assert.equal(el.classList.contains("op-0"), false);
		});

		it("does not bake :enter classes into :class on :for rows (Bug 1)", async () => {
			setInnerHTML(
				container,
				`<div class="row tr-op" :for="t in items" :key="t.id" :enter="op-0" :class="t.done ? 'done' : ''">{{ t.id }}</div>`,
			);
			const renderer = new Renderer({ items: [{ id: 1, done: false }] });
			await renderer.mount(container);

			await renderer.set("items", [
				{ id: 1, done: false },
				{ id: 2, done: false },
			]);
			await settle();
			const row2 = container.querySelectorAll(".row")[1] as HTMLElement;
			assert.equal(getComputedStyle(row2).opacity, "1");

			await renderer.set("items", [
				{ id: 1, done: false },
				{ id: 2, done: true },
			]);
			await settle();
			assert.equal(row2.classList.contains("done"), true);
			assert.equal(row2.classList.contains("op-0"), false, "enter class must not reappear");
			assert.equal(getComputedStyle(row2).opacity, "1", "row must not stick at opacity 0");
		});

		it("preserves :leave and :enter transitions when :class or :attr:class updates together (Bug 2)", async () => {
			setInnerHTML(
				container,
				`<div id="c-if" class="tr-op" :if="on" :enter="op-0" :leave="op-0" :class="on ? 'is-on' : 'is-off'">a</div>` +
					`<div id="c-show" class="tr-op" :show="on" :enter="op-0" :leave="op-0" :class="on ? 'is-on' : 'is-off'">b</div>` +
					`<div id="c-attr" :if="on" :leave="op-0" :attr:class="on ? 'tr-op is-on' : 'tr-op is-off'">c</div>`,
			);
			const renderer = new Renderer({ on: true });
			await renderer.mount(container);
			const cIf = container.querySelector("#c-if") as HTMLElement;
			const cShow = container.querySelector("#c-show") as HTMLElement;
			const cAttr = container.querySelector("#c-attr") as HTMLElement;

			await renderer.set("on", false);
			for (const el of [cIf, cShow, cAttr]) {
				assert.ok(el.classList.contains("op-0"), `${el.id} must keep leave class`);
				assert.ok(el.getAnimations().length > 0, `${el.id} must stay animating during leave`);
			}
			await settle();
			assert.equal(container.querySelector("#c-if"), null);
			assert.equal(container.querySelector("#c-attr"), null);
			assert.equal(cShow.style.display, "none");

			await renderer.set("on", true);
			const cIf2 = container.querySelector("#c-if") as HTMLElement;
			assert.ok(cIf2.getAnimations().length > 0, ":if enter must not be wiped by :class");
			assert.ok(cShow.getAnimations().length > 0, ":show enter must not be wiped by :class");
		});

		it("keeps leaving keyed :for row in its DOM position (Bug 3)", async () => {
			setInnerHTML(
				container,
				`<div class="pos-row tr-op" :for="item in items" :key="item" :leave="op-0">{{ item }}</div>`,
			);
			const renderer = new Renderer({ items: ["A", "B", "C"] });
			await renderer.mount(container);

			await renderer.set("items", ["A", "C"]);
			const order = Array.from(container.querySelectorAll(".pos-row")).map((el) =>
				el.textContent?.trim(),
			);
			assert.deepEqual(order, ["A", "B", "C"], "leaving row B must stay between A and C");

			await settle();
			const finalOrder = Array.from(container.querySelectorAll(".pos-row")).map((el) =>
				el.textContent?.trim(),
			);
			assert.deepEqual(finalOrder, ["A", "C"]);
		});

		it("keeps leaving unkeyed :for rows ahead of new rows (Bug 3)", async () => {
			setInnerHTML(
				container,
				`<div class="upos-row tr-op" :for="item in items" :leave="op-0">{{ item }}</div>`,
			);
			const renderer = new Renderer({ items: ["A", "B", "C"] });
			await renderer.mount(container);

			await renderer.set("items", ["A", "C"]);
			const order = Array.from(container.querySelectorAll(".upos-row")).map((el) =>
				el.textContent?.trim(),
			);
			assert.deepEqual(order, ["A", "B", "C", "C"], "leaving rows must not jump past new row");

			await settle();
			const finalOrder = Array.from(container.querySelectorAll(".upos-row")).map((el) =>
				el.textContent?.trim(),
			);
			assert.deepEqual(finalOrder, ["A", "C"]);
		});

		it("animates keyed :for enter/leave and inserts a fresh node on re-add mid-leave", async () => {
			setInnerHTML(
				container,
				`<div class="k-row tr-op" :for="item in items" :key="item.id" :enter="op-0" :leave="op-0">{{ item.name }}</div>`,
			);
			const renderer = new Renderer({ items: [{ id: 1, name: "one" }] });
			await renderer.mount(container);

			const first = container.querySelector(".k-row") as HTMLElement;
			assert.equal(first.getAnimations().length, 0, "initial mount must not enter-animate");

			await renderer.set("items", [
				{ id: 1, name: "one" },
				{ id: 2, name: "two" },
			]);
			const rowsAfterAdd = Array.from(container.querySelectorAll(".k-row")) as HTMLElement[];
			assert.equal(rowsAfterAdd.length, 2);
			assert.ok(rowsAfterAdd[1].getAnimations().length > 0, "new row should enter-animate");
			assert.equal(rowsAfterAdd[1].hasAttribute("data-m-cloak"), false);
			await settle();

			// Remove row 2, then re-add before leave finishes: fresh row alongside leaving row.
			const oldRow2 = rowsAfterAdd[1];
			await renderer.set("items", [{ id: 1, name: "one" }]);
			assert.ok(oldRow2.parentNode, "leaving row should stay in DOM");

			await renderer.set("items", [
				{ id: 1, name: "one" },
				{ id: 2, name: "two" },
			]);
			const rowsAfterReadd = Array.from(container.querySelectorAll(".k-row")) as HTMLElement[];
			assert.equal(rowsAfterReadd.length, 3, "re-added key creates fresh row while old leaves");
			assert.notEqual(rowsAfterReadd[2], oldRow2);

			await settle();
			const settled = Array.from(container.querySelectorAll(".k-row")) as HTMLElement[];
			assert.equal(settled.length, 2);
			assert.equal(oldRow2.isConnected, false);
		});

		it("animates FLIP shifts on reorder, insert, and absolute leave (Bug 4)", async () => {
			container.style.position = "relative";
			setInnerHTML(
				container,
				`<div class="m-row tr-mv" :for="item in items" :key="item" :move :leave="op-0 abs">{{ item }}</div>`,
			);
			const renderer = new Renderer({ items: ["A", "B"] });
			await renderer.mount(container);

			const [a, b] = Array.from(container.querySelectorAll(".m-row")) as HTMLElement[];
			assert.equal(a.hasAttribute(":move"), false);

			// Reorder: cubic-bezier easing preserved, WAAPI animation active.
			await renderer.set("items", ["B", "A"]);
			const animA = a.getAnimations()[0];
			const animB = b.getAnimations()[0];
			assert.ok(animA && animB, "reordered rows should animate via WAAPI");
			assert.equal(animA.effect?.getComputedTiming().easing, "cubic-bezier(0.2, 0.8, 0.2, 1)");
			await settle();

			// Insert at start: [B, A] -> [X, B, A] shifts B and A down.
			await renderer.set("items", ["X", "B", "A"]);
			assert.ok(b.getAnimations().length > 0, "B must FLIP-animate when shifted by inserted X");
			assert.ok(a.getAnimations().length > 0, "A must FLIP-animate when shifted by inserted X");
			await settle();

			// Remove with absolute leave: [X, B, A] -> [X, A] shifts A up immediately.
			await renderer.set("items", ["X", "A"]);
			assert.ok(a.getAnimations().length > 0, "A must FLIP-animate when B leaves out of flow");
			assert.ok(b.parentNode, "B should still be fading out");
			await settle();
			assert.equal(b.isConnected, false);
		});

		it("stacks additive FLIP animations on rapid double reorder and preserves class transform", async () => {
			setInnerHTML(
				container,
				`<div class="rf-row tr-mv-rot" :for="item in items" :key="item" :move>{{ item }}</div>`,
			);
			const renderer = new Renderer({ items: ["a", "b", "c"] });
			await renderer.mount(container);

			const [a] = Array.from(container.querySelectorAll(".rf-row")) as HTMLElement[];
			await renderer.set("items", ["b", "a", "c"]);
			await renderer.set("items", ["b", "c", "a"]);
			const anims = a.getAnimations();
			assert.equal(anims.length, 2, "rapid re-reorders stack additive animations");
			assert.equal(
				(anims[0].effect as KeyframeEffect).composite,
				"add",
				"composite add preserves CSS class transform",
			);
			await settle();
			assert.equal(a.style.transform, "");
		});

		it("skips enter, leave, and FLIP under prefers-reduced-motion: reduce", async () => {
			await emulateMedia({ reducedMotion: "reduce" });
			setInnerHTML(
				container,
				`<div id="rm-if" class="tr-op" :if="vis" :enter="op-0" :leave="op-0">if</div>` +
					`<div class="rm-row tr-mv" :for="item in items" :key="item" :enter="op-0" :leave="op-0">{{ item }}</div>`,
			);
			const renderer = new Renderer({
				vis: false,
				items: ["a", "b"],
			});
			await renderer.mount(container);

			await renderer.set("vis", true);
			const rmIf = container.querySelector("#rm-if") as HTMLElement;
			assert.equal(rmIf.getAnimations().length, 0);

			await renderer.set("vis", false);
			assert.equal(container.querySelector("#rm-if"), null, "reduced motion removes immediately");

			await renderer.set("items", ["b", "a"]);
			const [b, a] = Array.from(container.querySelectorAll(".rm-row")) as HTMLElement[];
			assert.equal(a.getAnimations().length, 0);
			assert.equal(b.getAnimations().length, 0);
		});

		it("skips matchMedia on :for updates without transition attributes (Bug 6)", async () => {
			const orig = window.matchMedia;
			let calls = 0;
			window.matchMedia = (q: string) => {
				calls++;
				return orig.call(window, q);
			};
			try {
				setInnerHTML(container, `<div class="plain" :for="x in items" :key="x">{{ x }}</div>`);
				const renderer = new Renderer({ items: [1, 2] });
				await renderer.mount(container);
				await renderer.set("items", [2, 1, 3]);
				assert.equal(calls, 0, "must not call matchMedia when no transition attributes exist");
			} finally {
				window.matchMedia = orig;
			}
		});
	});
});
