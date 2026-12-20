import { safeAnchorEl, safeAreaEl } from "safevalues/dom";
import { processRenderedClasses, scanRenderedTree } from "./css_custom.js";
import {
	appendChild,
	attributeNameToCamelCase,
	ellipsize,
	firstElementChild,
	forwardAttribute,
	getAttribute,
	getAttributeOrDataset,
	hasAttributeOrDataset,
	hasFunction,
	hasProperty,
	insertBefore,
	isRelativePath,
	nodeToString,
	removeAttribute,
	removeAttributeOrDataset,
	removeChild,
	replaceChildren,
	replaceWith,
	safeSetAttribute,
	setAttribute,
	setAttributeOrDataset,
	setProperty,
	traverse,
} from "./dome.js";
import type { ParserParams, RendererPlugin, RenderParams } from "./interfaces.js";
import { Iterator } from "./iterator.js";
import type { IRenderer } from "./renderer.js";
import { getAncestorKeyStore, untrack } from "./store.js";

// Re-applies an element's :show state after :attr:style overwrites its style.
const showAppliers = new WeakMap<object, () => void>();

// In-flight transition state so rapid toggles cancel stale frames/timers without clobbering styles.
const pendingEnters = new WeakMap<Element, [number, string[]]>();
const pendingLeaves = new WeakMap<Element, () => void>();
const pendingFlips = new WeakMap<HTMLElement, [number, string, string]>();

function takeTransitions(elem: Element): [string[], string[]] {
	const read = (name: string) => {
		const raw = getAttributeOrDataset(elem, name, ":");
		removeAttributeOrDataset(elem, name, ":");
		const classes = raw ? raw.trim().split(/\s+/).filter(Boolean) : [];
		if (classes.length) processRenderedClasses(classes.join(" "));
		return classes;
	};
	return [read("enter"), read("leave")];
}

function canAnimate(): boolean {
	return (
		typeof getComputedStyle === "function" &&
		typeof requestAnimationFrame === "function" &&
		!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches
	);
}

const parseMs = (list: string): number[] =>
	list.split(",").map((s) => (Number.parseFloat(s) || 0) * (/ms$/i.test(s.trim()) ? 1 : 1000));

function transitionTimeout(el: Element): number {
	const style = getComputedStyle(el);
	const durs = parseMs(style.transitionDuration || "0s");
	const delays = parseMs(style.transitionDelay || "0s");
	return durs.reduce((max, d, i) => Math.max(max, d + (delays[i % delays.length] ?? 0)), 0);
}

function cancelEnter(el: Element): void {
	const active = pendingEnters.get(el);
	if (!active) return;
	cancelAnimationFrame(active[0]);
	el.classList?.remove(...active[1]);
	pendingEnters.delete(el);
}

function cancelLeave(el: Element): boolean {
	const cancel = pendingLeaves.get(el);
	if (!cancel) return false;
	cancel();
	return true;
}

function startEnter(el: Element, classes: string[]): void {
	if (!classes.length || !el.classList) return;
	cancelEnter(el);
	el.classList.add(...classes);
	// Force reflow so the browser commits the enter state before removing the classes.
	void (el as HTMLElement).offsetWidth;
	const id = requestAnimationFrame(() => {
		pendingEnters.delete(el);
		el.classList.remove(...classes);
	});
	pendingEnters.set(el, [id, classes]);
}

function startLeave(el: Element, classes: string[], onDone: () => void): void {
	if (pendingLeaves.has(el)) return;
	if (!classes.length || !canAnimate() || !el.classList) {
		onDone();
		return;
	}
	cancelEnter(el);
	el.classList.add(...classes);
	const timeout = transitionTimeout(el);
	if (timeout <= 0) {
		el.classList.remove(...classes);
		onDone();
		return;
	}
	const done = (run: boolean) => {
		if (!pendingLeaves.delete(el)) return;
		el.classList.remove(...classes);
		el.removeEventListener("transitionend", onEnd);
		clearTimeout(timer);
		if (run) onDone();
	};
	const onEnd = (e: Event) => {
		if (e.target === el) done(true);
	};
	const timer = setTimeout(() => done(true), timeout + 50);
	el.addEventListener("transitionend", onEnd);
	pendingLeaves.set(el, () => done(false));
}

function applyFlip(oldRects: Map<Node, DOMRect>): void {
	const saved: Array<[HTMLElement, string, string]> = [];
	for (const node of oldRects.keys()) {
		const el = node as HTMLElement;
		const { style } = el;
		if (!el.parentNode || !style) continue;
		const active = pendingFlips.get(el);
		const tr = active ? active[1] : style.transition;
		const tf = active ? active[2] : style.transform;
		if (active) cancelAnimationFrame(active[0]);
		style.transition = "none";
		style.transform = tf;
		saved.push([el, tr, tf]);
	}
	const moved: Array<[HTMLElement, number, number, string, string]> = [];
	for (const [el, tr, tf] of saved) {
		const old = oldRects.get(el);
		if (!old) continue;
		const rect = el.getBoundingClientRect();
		const dx = old.left - rect.left;
		const dy = old.top - rect.top;
		if (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5) moved.push([el, dx, dy, tr, tf]);
		else {
			pendingFlips.delete(el);
			el.style.transition = tr;
		}
	}
	if (!moved.length) return;
	for (const [el, dx, dy, , tf] of moved) {
		el.style.transform = `translate(${dx}px,${dy}px)${tf ? ` ${tf}` : ""}`;
	}
	// Force one reflow so inverse transforms commit before clearing on the next frame.
	void moved[0][0].offsetWidth;
	const raf = requestAnimationFrame(() => {
		for (const [el, , , tr, tf] of moved) {
			pendingFlips.delete(el);
			el.style.transition = tr;
			el.style.transform = tf;
		}
	});
	for (const [el, , , tr, tf] of moved) pendingFlips.set(el, [raf, tr, tf]);
}

// Splits a :for value on its first whitespace-delimited `in` into the loop variable and items.
export function parseForAttribute(value: string): [string, string] | undefined {
	const match = value.trim().match(/^(\S+)\s+in\s+([\s\S]+)$/);
	return match ? [match[1], match[2]] : undefined;
}

/** @internal */
export namespace RendererPlugins {
	export const resolveIncludes: RendererPlugin = async function (node, params) {
		const elem = node as Element;

		// Early exit: node must be an <include> element.
		const tagName = elem.tagName?.toLowerCase();
		if (!["include", "link"].includes(tagName)) return;
		if (tagName === "link" && getAttribute(elem, "rel") !== "subresource") return;
		this.log("include directive found in:\n", nodeToString(node, 128));
		this.log("include params:", params);

		// Early exit: <include> tags must have a src attribute.
		const attrName = elem.tagName.toLocaleLowerCase() === "link" ? "href" : "src";
		const src = getAttribute(elem, attrName);
		if (!src) throw new Error(`"${attrName}" attribute missing from ${nodeToString(node, 128)}.`);

		// All attributes are cloned to the first child of the include tag, except for these.
		const skipAttrs: string[] = [];
		if (tagName === "include") skipAttrs.push("src");
		if (tagName === "link") skipAttrs.push("rel", "href");

		// The included file will replace this tag, and all elements will be fully preprocessed.
		const handler = (fragment: Document | DocumentFragment) => {
			// Add whatever attributes the include tag had to the first child.
			const child = firstElementChild(fragment as unknown as Element);
			for (const attr of Array.from(elem.attributes)) {
				if (child && !skipAttrs.includes(attr.name)) forwardAttribute(elem, child, attr.name);
			}
			// Replace the include tag with the contents of the included file.
			replaceWith(node, ...fragment.childNodes);
		};

		// Compute the subparameters being passed down to the included file.
		const maxdepth = (params?.maxdepth ?? 100) - 1;
		if (maxdepth <= 0) throw new Error("Maximum recursion depth reached.");
		const subparameters: RenderParams & ParserParams = { ...params, rootDocument: false, maxdepth };

		// Case 1: Absolute remote path.
		if (src.includes("://") || src.startsWith("//")) {
			this.log("Including remote file from absolute path:", src);
			await this.preprocessRemote(src, subparameters).then(handler);

			// Case 2: Relative remote path.
		} else if (params?.dirpath?.includes("://") || params?.dirpath?.startsWith("//")) {
			const relpath = src.startsWith("/") ? src : `${params.dirpath}/${src}`;
			this.log("Including remote file from relative path:", relpath);
			await this.preprocessRemote(relpath, subparameters).then(handler);

			// Case 3: Local absolute path.
		} else if (src.charAt(0) === "/") {
			this.log("Including local file from absolute path:", src);
			await this.preprocessLocal(src, subparameters).then(handler);

			// Case 4: Local relative path.
		} else {
			const relpath =
				params?.dirpath && params?.dirpath !== "." ? `${params?.dirpath}/${src}` : src;
			this.log("Including local file from relative path:", relpath);
			await this.preprocessLocal(relpath, subparameters).then(handler);
		}
	};

	export const rebaseRelativePaths: RendererPlugin = function (node, params) {
		const elem = node as Element;
		const tagName = elem.tagName?.toLowerCase();

		// Early exit: if there is no dirpath, we cannot rebase relative paths.
		if (!params?.dirpath) return;

		// We have to retrieve the attribute, because the node property is always an absolute path.
		const src = getAttribute(elem, "src");
		const href = getAttribute(elem, "href");
		const render = getAttributeOrDataset(elem, "render", ":");

		// Early exit: if there is no element attribute to rebase, we can skip this step.
		const pathref = src || href || render;
		if (!pathref || !isRelativePath(pathref)) return;

		const relpath = `${params.dirpath}/${pathref}`;
		this.log("Rebasing relative path as:", relpath);

		if (render) {
			setAttributeOrDataset(elem, "render", relpath, ":");
		} else if (hasProperty(elem, "attribs")) {
			safeSetAttribute(elem, src ? "src" : "href", relpath);
		} else if (tagName === "include" || tagName === "link") {
			setAttribute(elem, src ? "src" : "href", relpath);
		} else if (tagName === "img") {
			(elem as HTMLImageElement).src = relpath;
		} else if (tagName === "a") {
			safeAnchorEl.setHref(elem as HTMLAnchorElement, relpath);
		} else if (tagName === "source") {
			(elem as HTMLSourceElement).src = relpath;
		} else if (tagName === "audio") {
			(elem as HTMLAudioElement).src = relpath;
		} else if (tagName === "video") {
			(elem as HTMLVideoElement).src = relpath;
		} else if (tagName === "track") {
			(elem as HTMLTrackElement).src = relpath;
		} else if (tagName === "input") {
			(elem as HTMLInputElement).src = relpath;
		} else if (tagName === "area") {
			safeAreaEl.setHref(elem as HTMLAreaElement, relpath);
		} else {
			this.log("Unable to rebase relative path for element:", tagName);
		}
	};

	/** Returns the custom element name if the node is a component template. */
	export function templateName(node: Node): string | undefined {
		const elem = node as Element;
		const tagName = elem.tagName?.toLowerCase();
		if (tagName === "div" && getAttribute(elem, "role") !== "template") return undefined;
		if (tagName !== "template" && tagName !== "div") return undefined;
		return (getAttribute(elem, "is") || getAttribute(elem, "alt"))?.toLowerCase() || undefined;
	}

	export const registerCustomElements: RendererPlugin = function (node, params) {
		const elem = node as Element;
		const customTagName = templateName(node);
		if (customTagName) {
			if (!this._customElements.has(customTagName)) {
				this.log(`Registering custom element: ${customTagName}\n`, nodeToString(elem, 128));

				// Preprocess template content so paths are rebased BEFORE registration.
				// This must happen synchronously to avoid a race condition where resolveCustomElements
				// clones the template before paths are rebased.
				const content = (elem as HTMLTemplateElement).content || elem;
				const contentNodes = Array.from(traverse(content));
				// Skip the first node (the content/template root itself).
				for (let i = 1; i < contentNodes.length; i++) {
					RendererPlugins.rebaseRelativePaths.call(this, contentNodes[i], params);
				}

				// Now register the template with rebased paths.
				this._customElements.set(customTagName, elem);

				// Remove the original node from the DOM.
				if (elem?.parentNode) {
					removeChild(elem.parentNode, elem);
				}
			}
		}
	};

	export const resolveCustomElements: RendererPlugin = async function (node, params) {
		const elem = node as Element;
		const tagName = elem.tagName?.toLowerCase();

		let cusName = tagName;
		if (cusName === "div") cusName = getAttribute(elem, "role")?.toLowerCase() || cusName;
		if (cusName && this._customElements.has(cusName)) {
			this.log(`Processing custom element: ${cusName}\n`, nodeToString(elem, 128));
			const template = this._customElements.get(cusName) as HTMLTemplateElement;
			const clone = (template.content || template).cloneNode(true) as Element;

			// Add whatever attributes the custom element tag had to the first child.
			const child = firstElementChild(clone);
			if (child) {
				for (const attr of Array.from(elem.attributes)) {
					if (tagName !== "div" || attr.name !== "role") forwardAttribute(elem, child, attr.name);
				}
			}

			// Expand nested custom elements; paths were already rebased when the template was registered.
			const maxdepth = params?.maxdepth ?? 10;
			if (maxdepth <= 0) throw new Error(`Maximum recursion depth reached in <${cusName}>.`);
			await this.preprocessNode(clone, { ...params, dirpath: undefined, maxdepth: maxdepth - 1 });

			// If there's a <slot> element, replace it with the contents of the custom element.
			const iter = new Iterator(traverse(clone));
			const slot = iter.find((x) => (x as Element).tagName?.toLowerCase() === "slot");
			if (slot) replaceWith(slot, ...elem.childNodes);

			// Replace the custom element tag with the contents of the template.
			replaceWith(node, ...clone.childNodes);
		}
	};

	export const resolveTextNodeExpressions: RendererPlugin = function (node, _params) {
		const content = node.nodeValue || "";
		if (node.nodeType !== 3 || !content?.trim()) return;
		this.log(`Processing node content value:\n`, ellipsize(content, 128));

		// Identify all the expressions found in the content.
		const matcher = /{{([\s\S]*?)}}/g;
		// Unclosed {{ past the last }} can't match; slicing them off avoids a quadratic scan.
		const end = content.lastIndexOf("}}") + 2;
		const [head, tail] = [content.slice(0, end), content.slice(end)];
		const expressions = Array.from(head.matchAll(matcher), (match) => match[1].trim()).filter(
			Boolean,
		);

		// To update the node, we re-evaluate all of the expressions since that's much simpler than
		// caching results.
		return this.effect(
			function (this: IRenderer) {
				node.nodeValue =
					head.replace(matcher, (match, raw: string) => {
						const expr = raw.trim();
						if (!expr) return match;
						const result = this.eval(expr, { $elem: node });
						return result == null ? "" : String(result);
					}) + tail;
			},
			{
				directive: "text",
				element: node.parentElement ?? undefined,
				expression: expressions.join(", "),
			},
		);
	};

	export const resolveDataAttribute: RendererPlugin = async function (node, params) {
		if (this._skipNodes.has(node)) return;
		const elem = node as Element;
		const dataAttr = getAttributeOrDataset(elem, "data", ":");
		if (dataAttr) {
			this.log(":data attribute found in:\n", nodeToString(node, 128));

			// Remove the attribute from the node.
			removeAttributeOrDataset(elem, "data", ":");

			let subrenderer: IRenderer;

			// Check if the element already has a renderer attached.
			if (hasProperty(node, "renderer")) {
				subrenderer = (node as unknown as { renderer: IRenderer }).renderer;
				this.log("Reusing existing subrenderer for node:", nodeToString(node, 64));
			} else {
				subrenderer = this.subrenderer();
				// Attach the subrenderer to the node as a property, using setProperty.
				setProperty(node as Element, "renderer", subrenderer);
				this.log("Created and attached new subrenderer for node:", nodeToString(node, 64));
			}

			// Evaluate the expression.
			const result = subrenderer.eval(dataAttr, { $elem: node }) as object;

			// Await any promises in the result object.
			await Promise.all(
				Object.entries(result).map(([k, v]) => {
					// Special handling for query parameters: they must be set via the public set() method
					// to trigger the key handlers that update the URL. We set them on the root renderer
					// to ensure the handler is found and to respect the global nature of URL state.
					if (k.startsWith("$$")) {
						const root = subrenderer._store.get("$rootRenderer") as IRenderer;
						return (root || subrenderer).set(k, v);
					}
					// Use local=true to create local scope variables that shadow ancestors,
					// while still handling computed markers properly.
					return subrenderer.set(k, v, true);
				}),
			);

			// Optimization: if we are reusing the current renderer, we don't need to re-mount
			// or skip children. The current traversal will handle them.
			if (subrenderer === this) return;

			// Skip all the children of the current node, if it's a subrenderer.
			for (const child of traverse(node, this._skipNodes)) {
				this._skipNodes.add(child);
			}

			// Mount the current node with the subrenderer.
			await subrenderer.mount(node, params);
		}
	};

	export const resolveClassAttribute: RendererPlugin = function (node, _params) {
		if (this._skipNodes.has(node)) return;
		const elem = node as HTMLElement;
		const classAttr = getAttributeOrDataset(elem, "class", ":");
		if (classAttr) {
			this.log(":class attribute found in:\n", nodeToString(node, 128));

			// Remove the attribute from the node.
			removeAttributeOrDataset(elem, "class", ":");

			// Store the original class attribute, if any.
			const originalClass = getAttribute(elem, "class") || "";

			// Compute the function's result.
			return this.effect(
				function (this: IRenderer) {
					const result = this.eval(classAttr, { $elem: node });
					const newClass = (result ? `${originalClass} ${result}` : originalClass).trim();
					safeSetAttribute(elem, "class", newClass);
					// Expression results may contain variant classes (e.g. lg:flex)
					// that no DOM scan can see; inject their on-demand rules here.
					processRenderedClasses(newClass);
				},
				{ directive: "class", element: elem, expression: classAttr },
			);
		}
	};

	export const resolveTextAttributes: RendererPlugin = function (node, _params) {
		if (this._skipNodes.has(node)) return;
		const elem = node as Element;
		const textAttr = getAttributeOrDataset(elem, "text", ":");
		if (textAttr) {
			this.log(":text attribute found in:\n", nodeToString(node, 128));

			// Remove the attribute from the node.
			removeAttributeOrDataset(elem, "text", ":");

			// Compute the function's result and track dependencies.
			const setTextContent = (content: string) => this.textContent(node, content);
			const effectResult = this.effect(
				function (this: IRenderer) {
					const result = this.eval(textAttr, { $elem: node });
					setTextContent(result == null ? "" : String(result));
				},
				{ directive: ":text", element: elem, expression: textAttr },
			);

			// What :text wrote is data, so keep the traversal from evaluating {{ }} inside it.
			for (const child of Array.from(elem.childNodes || [])) this._skipNodes.add(child);

			return effectResult;
		}
	};

	export const resolveHtmlAttribute: RendererPlugin = async function (node, params) {
		if (this._skipNodes.has(node)) return;
		const elem = node as Element;
		const htmlAttr = getAttributeOrDataset(elem, "html", ":");
		if (htmlAttr) {
			this.log(":html attribute found in:\n", nodeToString(node, 128));

			// Remove the attribute from the node.
			removeAttributeOrDataset(elem, "html", ":");

			// Track the current subrenderer to dispose on content change.
			let currentSubrenderer: IRenderer | null = null;

			// Remembered because a nested :for can swap these out, leaving the marks unreachable.
			let skipped: Node[] = [];

			// Compute the function's result and track dependencies.
			return this.effect(
				function (this: IRenderer) {
					const result = this.eval(htmlAttr, { $elem: node }) as string;
					return new Promise((resolve) => {
						(async () => {
							// Dispose previous subrenderer to clean up its observers.
							if (currentSubrenderer) {
								currentSubrenderer.dispose();
								currentSubrenderer = null;
							}

							// Create a subrenderer for the new content.
							const subrenderer = this.subrenderer();
							currentSubrenderer = subrenderer;

							const fragment = await subrenderer.preprocessString(result, params);
							await subrenderer.renderNode(fragment);

							for (const child of skipped) this._skipNodes.delete(child);

							replaceChildren(elem, fragment);

							// The subrenderer already rendered this; traverse() stops at a skipped node,
							// so marking the immediate children prunes the whole inserted subtree.
							skipped = Array.from(elem.childNodes || []);
							for (const child of skipped) this._skipNodes.add(child);

							// renderNode() alone never triggers the end-of-mount scan, so
							// classes in this content would otherwise go unseen.
							scanRenderedTree(elem);

							// Mount the subrenderer on the container element so $rootNode is set.
							// This enables lazy cleanup if the container itself is later removed.
							subrenderer._store.set("$rootNode", elem);

							resolve();
						})();
					});
				},
				{ directive: ":html", element: elem, expression: htmlAttr },
			);
		}
	};

	export const resolveEventAttributes: RendererPlugin = function (node, _params) {
		if (this._skipNodes.has(node)) return;
		const elem = node as Element;
		for (const attr of Array.from(elem.attributes || [])) {
			if (attr.name.startsWith(":on:") || attr.name.startsWith("data-on-")) {
				let eventName: string = "";
				let modifiers: string[] = [];

				if (attr.name.startsWith(":on:")) {
					[eventName, ...modifiers] = attr.name.substring(":on:".length).split(".");
				} else if (attr.name.startsWith("data-on-")) {
					[eventName, ...modifiers] = attr.name.substring("data-on-".length).split(".");
				}

				if (!eventName) throw new Error(`Invalid event attribute: ${attr.name}`);
				this.log(attr.name, "attribute found in:\n", nodeToString(node, 128));

				// Remove the processed attributes from node.
				removeAttributeOrDataset(elem, attr.name);

				// Special case: disable the annoying, default page reload behavior for form elements.
				const preventDefault = eventName === "submit" && elem.tagName.toUpperCase() === "FORM";

				node.addEventListener?.(eventName, (event) => {
					if (modifiers.includes("prevent") || preventDefault) {
						event.preventDefault();
					}
					return this.eval(attr.value, { $elem: node, $event: event });
				});
			}
		}
	};

	export const resolveForAttribute: RendererPlugin = async function (node, params) {
		if (this._skipNodes.has(node)) return;
		const elem = node as Element;
		const forAttr = getAttributeOrDataset(elem, "for", ":")?.trim();
		if (forAttr) {
			this.log(":for attribute found in:\n", nodeToString(node, 128));

			// Remove the processed attributes from node.
			removeAttributeOrDataset(elem, "for", ":");

			// Parse optional :key attribute for keyed reconciliation.
			const keyExpr = getAttributeOrDataset(elem, "key", ":");
			if (keyExpr) removeAttributeOrDataset(elem, "key", ":");
			const [enter, leave] = takeTransitions(elem);
			const hasMove = hasAttributeOrDataset(elem, "move", ":");
			removeAttributeOrDataset(elem, "move", ":");
			const flipEnabled = enter.length > 0 || leave.length > 0 || hasMove;

			// Ensure the node and its children are not processed by subsequent steps.
			for (const child of traverse(node, this._skipNodes)) {
				this._skipNodes.add(child);
			}

			// Place the template node into a template element.
			const parent = node.parentNode;
			if (!parent) return; // Should already be skipped but for safety
			this.cloakElement(elem);
			const template = this.createElement("template", node.ownerDocument);
			insertBefore(parent, template as Node, node);
			removeChild(parent, node);
			if ("content" in template) {
				appendChild((template as HTMLTemplateElement).content, node);
			} else {
				appendChild(template as Node, node);
			}
			this.log(":for template:\n", nodeToString(template, 128));

			const tokens = parseForAttribute(forAttr);
			if (!tokens) {
				throw new Error(`Invalid :for format: \`${forAttr}\`. Expected "{key} in {expression}".`);
			}

			// When :for reuses a node, :data must be re-evaluated with the updated loop variable.
			const dataExpr = getAttributeOrDataset(elem, "data", ":");

			// Rows by key; without :key, by position while it holds the same item.
			type RowEntry = { node: Node; subrenderer: IRenderer; item: unknown };
			const keyMap = new Map<unknown, RowEntry>();
			// Keyed rows still animating out so a re-add cancels leave instead of duplicating.
			const leavingMap = new Map<unknown, RowEntry>();
			let initialized = false;

			// Compute the container expression and track dependencies.
			const [loopKey, itemsExpr] = tokens;
			await this.effect(
				function (this: IRenderer) {
					const items = this.eval(itemsExpr, { $elem: node });
					this.log(":for list items:", items);

					// Validate that the expression returns a list of items.
					if (!Array.isArray(items)) {
						console.error(`Expression did not yield a list: \`${itemsExpr}\` => \`${items}\``);
						return;
					}

					// Rows go wherever the template is now: :html can move the whole subtree elsewhere.
					const listParent = template.parentNode;
					if (!listParent) return;

					const animate = initialized && canAnimate();
					const oldRects = keyExpr && flipEnabled && animate ? new Map<Node, DOMRect>() : null;
					if (oldRects) {
						for (const { node: existing } of keyMap.values()) {
							if (existing.parentNode && hasFunction(existing, "getBoundingClientRect")) {
								oldRects.set(existing, (existing as Element).getBoundingClientRect());
							}
						}
					}

					const removeRows = (stale: (key: unknown, item: unknown) => boolean) => {
						for (const [key, entry] of keyMap) {
							if (!stale(key, entry.item)) continue;
							const { node: oldNode, subrenderer: sub } = entry;
							keyMap.delete(key);
							oldRects?.delete(oldNode);
							const finish = () => {
								if (leavingMap.get(key) === entry) leavingMap.delete(key);
								sub.dispose();
								if (oldNode.parentNode) removeChild(oldNode.parentNode, oldNode);
								this._skipNodes.delete(oldNode);
							};
							if (animate && leave.length) {
								if (keyExpr) leavingMap.set(key, entry);
								startLeave(oldNode as Element, leave, finish);
							} else {
								finish();
							}
						}
					};

					// Without :key, a row whose position now holds a different item is rebuilt.
					if (!keyExpr) removeRows((idx, item) => item !== items[idx as number]);

					const seenKeys = new Set<unknown>();
					const newKeyMap = new Map<unknown, RowEntry>();
					const awaiters: Promise<void>[] = [];
					let cursor = template.nextSibling as ChildNode | null;

					for (let idx = 0; idx < items.length; idx++) {
						const item = items[idx];
						const key = keyExpr ? this.eval(keyExpr, { [loopKey]: item, $index: idx }) : idx;

						if (seenKeys.has(key)) {
							console.warn(`:for duplicate key detected: ${key}. Using last item.`);
						}
						seenKeys.add(key);

						let nodeForThisItem: Node;
						let subrenderer: IRenderer;

						const existingEntry = keyMap.get(key) ?? (keyExpr ? leavingMap.get(key) : undefined);
						if (existingEntry) {
							if (leavingMap.get(key) === existingEntry) {
								leavingMap.delete(key);
								cancelLeave(existingEntry.node as Element);
							}
							// REUSE existing node and subrenderer.
							nodeForThisItem = existingEntry.node;
							subrenderer = existingEntry.subrenderer;

							// Update the loop variable if the item object changed.
							// Await set() to ensure observers are notified before continuing.
							awaiters.push(subrenderer.set(loopKey, item, true));
							awaiters.push(subrenderer.set("$index", idx, true));

							// Re-evaluate :data expression if present on the template.
							// The :data subrenderer is attached to the node during initial mount.
							if (dataExpr && hasProperty(nodeForThisItem, "renderer")) {
								const dataSubrenderer = (nodeForThisItem as unknown as { renderer: IRenderer })
									.renderer;
								const result = untrack(
									() => dataSubrenderer.eval(dataExpr, { $elem: nodeForThisItem }) as object,
								);
								awaiters.push(
									...Object.entries(result).map(([k, v]) => dataSubrenderer.set(k, v, true)),
								);
							}

							// Move node to correct position if needed.
							// Node is already in position if it equals cursor or its nextSibling is cursor.
							const alreadyInPosition =
								nodeForThisItem === cursor || nodeForThisItem.nextSibling === cursor;
							if (!alreadyInPosition) {
								insertBefore(listParent, nodeForThisItem, cursor);
							}
						} else {
							// CREATE new node and subrenderer.
							subrenderer = this.subrenderer();
							subrenderer.set(loopKey, item, true);
							subrenderer.set("$index", idx, true);

							const copy = node.cloneNode(true);
							const enterNow = animate && enter.length > 0;
							if (enterNow) (copy as Element).classList?.add(...enter);
							this.cloakElement(copy as Element);
							insertBefore(listParent, copy, cursor);
							this._skipNodes.add(copy);

							awaiters.push(
								subrenderer.mount(copy, params).then(() => {
									this.uncloakElement(copy as Element);
									if (enterNow) startEnter(copy as Element, enter);
								}),
							);
							nodeForThisItem = copy;
							this.log("Rendered list child:\n", nodeToString(copy, 128));
						}

						newKeyMap.set(key, { node: nodeForThisItem, subrenderer, item });
						cursor = nodeForThisItem.nextSibling as ChildNode | null;
					}

					// Remove nodes for keys that no longer exist.
					removeRows((key) => !seenKeys.has(key));

					if (oldRects?.size) applyFlip(oldRects);

					keyMap.clear();
					for (const [k, v] of newKeyMap) keyMap.set(k, v);
					initialized = true;

					return Promise.all(awaiters).then(() => {});
				},
				{ directive: ":for", element: elem, expression: forAttr },
			);
		}
	};

	export const resolveBindAttribute: RendererPlugin = function (node, _params) {
		if (this._skipNodes.has(node)) return;
		const elem = node as HTMLInputElement;
		const bindExpr = getAttributeOrDataset(elem, "bind", ":");
		if (bindExpr) {
			this.log(":bind attribute found in:\n", nodeToString(node, 128));

			// The change events we listen for can be overriden by user.
			const defaultEvents = ["change", "input"];
			const updateEvents =
				getAttribute(elem, ":bind:on")?.split(",") ||
				elem.dataset?.bindOn?.split(",") ||
				defaultEvents;

			// Remove the processed attributes from node.
			removeAttributeOrDataset(elem, "bind", ":");
			removeAttribute(elem, ":bind:on");
			removeAttribute(elem, "data-bind-on");

			// If the element is of type checkbox, we bind to the "checked" property.
			const prop = getAttribute(elem, "type") === "checkbox" ? "checked" : "value";

			// If the bound expression is a simple variable and does not exist, create it.
			if (!bindExpr.includes(".") && !getAncestorKeyStore(this, bindExpr)) {
				// NOTE: Setting the value to an empty string instead of undefined or null.
				this.set(bindExpr, "");
			}

			// Watch for updates in the store and bind our property ==> node value.
			// NOTE: We capture `renderer` here because `this` inside the effect refers
			// to the proxified store, not the renderer instance directly.
			const renderer = this;
			this.effect(
				function (this: IRenderer) {
					const result = this.eval(bindExpr, { $elem: node });
					if (prop === "checked") {
						elem.checked = !!result;
					} else {
						// Nullish renders empty; `.value = undefined` would show "undefined".
						elem.value = (result ?? "") as string;
						// Some elements (notably <select>) silently fail when setting .value
						// if required children don't exist yet. Queue a retry for later.
						// See IRenderer._pendingValueRetries for detailed explanation.
						if (elem.value !== result && result != null) {
							renderer._pendingValueRetries.push(() => {
								elem.value = result as string;
							});
						}
					}
				},
				{ directive: ":bind", element: elem, expression: bindExpr },
			);

			// Bind node value ==> our property.
			const nodeExpr = `${bindExpr} = $elem.${prop}`;

			// Watch for updates in the node's value.
			for (const event of updateEvents) {
				node.addEventListener?.(event, () => this.eval(nodeExpr, { $elem: node }));
			}
		}
	};

	export const resolveIfAttribute: RendererPlugin = function (node, _params) {
		if (this._skipNodes.has(node)) return;
		const elem = node as HTMLElement;
		const ifExpr = getAttributeOrDataset(elem, "if", ":");
		if (ifExpr) {
			this.log(":if attribute found in:\n", nodeToString(node, 128));

			// Remove the processed attributes from node.
			removeAttributeOrDataset(elem, "if", ":");
			const [enter, leave] = takeTransitions(elem);

			// Create a placeholder to replace the element when hidden.
			const placeholder = this.createComment(" :if placeholder ", node.ownerDocument);
			let initialized = false;

			// Compute the function's result and track dependencies.
			this.effect(
				function (this: IRenderer) {
					const result = this.eval(ifExpr, { $elem: node });
					if (result) {
						cancelLeave(elem);
						// Toggle ON: element should be visible.
						if (!elem.parentNode && placeholder.parentNode) {
							const animate = initialized && enter.length > 0 && canAnimate();
							if (animate) elem.classList?.add(...enter);
							replaceWith(placeholder as ChildNode, elem);
							// The element sat detached while the tree was scanned, so its
							// own classes have never been seen; scan it on the way in.
							scanRenderedTree(elem);
							if (animate) startEnter(elem, enter);
						}
					} else {
						// Toggle OFF: element should be hidden.
						if (elem.parentNode) {
							const hide = () => {
								if (elem.parentNode) replaceWith(elem, placeholder);
							};
							if (initialized && leave.length > 0) startLeave(elem, leave, hide);
							else hide();
						}
					}
					initialized = true;
				},
				{ directive: ":if", element: elem, expression: ifExpr },
			);
		}
	};

	export const resolveShowAttribute: RendererPlugin = function (node, _params) {
		if (this._skipNodes.has(node)) return;
		const elem = node as HTMLElement;
		const showExpr = getAttributeOrDataset(elem, "show", ":");
		if (showExpr) {
			this.log(":show attribute found in:\n", nodeToString(node, 128));

			// Remove the processed attributes from node.
			removeAttributeOrDataset(elem, "show", ":");
			const [enter, leave] = takeTransitions(elem);

			// TODO: Instead of using element display, insert a dummy <template> to track position of
			// child, then replace it with the original child when needed.

			// Store the original display value to reset it later if needed.
			// Elements without a style object (htmlparser2) edit the attribute's declarations instead.
			// Pieces are kept untrimmed so a `;` inside a string or url() survives the round trip.
			const styleDecls = () =>
				(getAttribute(elem, "style") ?? "").split(";").filter((decl) => decl.trim());
			const isDisplay = (decl: string) => decl.split(":")[0].trim().toLowerCase() === "display";
			const readDisplay = () => {
				const current = elem.style
					? elem.style.display
					: styleDecls().filter(isDisplay).at(-1)?.split(":")[1]?.trim();
				return current === "none" ? "" : current;
			};
			let display = readDisplay();
			let shown = true;
			let prevShown: boolean | undefined;
			const apply = () => {
				// If the result is false, set the node's display to none.
				const value = shown ? display : "none";
				if (elem.style) elem.style.display = value ?? "";
				else {
					const decls = styleDecls().filter((decl) => !isDisplay(decl));
					if (value) decls.push(`${decls.length ? " " : ""}display: ${value}`);
					if (decls.length) safeSetAttribute(elem, "style", `${decls.join(";")};`);
					else removeAttribute(elem, "style");
				}
			};
			showAppliers.set(elem, () => {
				display = readDisplay();
				if (!pendingLeaves.has(elem)) apply();
			});

			// Compute the function's result and track dependencies.
			this.effect(
				function (this: IRenderer) {
					const next = Boolean(this.eval(showExpr, { $elem: node }));
					if (prevShown === undefined || next === prevShown) {
						prevShown = next;
						shown = next;
						if (!pendingLeaves.has(elem)) apply();
						return;
					}
					prevShown = next;
					shown = next;
					if (next) {
						const cancelled = cancelLeave(elem);
						const animate = !cancelled && enter.length > 0 && canAnimate();
						if (animate) elem.classList?.add(...enter);
						apply();
						if (animate) startEnter(elem, enter);
					} else if (leave.length > 0) {
						startLeave(elem, leave, () => {
							if (!shown) apply();
						});
					} else {
						apply();
					}
				},
				{ directive: ":show", element: elem, expression: showExpr },
			);
		}
	};

	export const resolveCustomAttribute: RendererPlugin = function (node, _params) {
		if (this._skipNodes.has(node)) return;
		const elem = node as Element;
		for (const attr of Array.from(elem.attributes || [])) {
			const prefix1 = ":attr:";
			const prefix2 = "data-attr-";
			if (attr.name.startsWith(prefix1) || attr.name.startsWith(prefix2)) {
				this.log(attr.name, "attribute found in:\n", nodeToString(node, 128));

				// Remove the processed attributes from node.
				removeAttribute(elem, attr.name);

				const attrName = (attr.name.split(prefix1, 2).at(-1) || "").split(prefix2, 2).at(-1) ?? "";
				this.effect(
					function (this: IRenderer) {
						const attrValue = this.eval(attr.value, { $elem: node });
						const remove = attrValue == null;
						if (remove) removeAttribute(elem, attrName);
						else setAttribute(elem, attrName, String(attrValue));
						if (attrName === "style") showAppliers.get(elem)?.();
						// A class written here is invisible to any DOM scan, exactly like a
						// :class result, so it needs the same on-demand rule injection.
						if (!remove && attrName === "class") processRenderedClasses(String(attrValue));
					},
					{ directive: `:attr:${attrName}`, element: elem, expression: attr.value },
				);
			}
		}
	};

	export const resolveCustomProperty: RendererPlugin = function (node, _params) {
		if (this._skipNodes.has(node)) return;
		const elem = node as Element;
		for (const attr of Array.from(elem.attributes || [])) {
			const prefix1 = ":prop:";
			const prefix2 = "data-prop-";
			if (attr.name.startsWith(prefix1) || attr.name.startsWith(prefix2)) {
				this.log(attr.name, "property found in:\n", nodeToString(node, 128));

				// Remove the processed attributes from node.
				removeAttribute(elem, attr.name);

				const attrName = (attr.name.split(prefix1, 2).at(-1) || "").split(prefix2, 2).at(-1) ?? "";
				const propName = attributeNameToCamelCase(attrName);
				this.effect(
					function (this: IRenderer) {
						const propValue = this.eval(attr.value, { $elem: node });
						setProperty(elem, propName, propValue);
						if (propName === "style") showAppliers.get(elem)?.();
					},
					{ directive: `:prop:${propName}`, element: elem, expression: attr.value },
				);
			}
		}
	};

	export const stripTypes: RendererPlugin = (node, _params) => {
		const elem = node as Element;

		// Remove :types and data-types attributes
		if (getAttribute(elem, ":types")) {
			removeAttribute(elem, ":types");
		}
		if (getAttribute(elem, "data-types")) {
			removeAttribute(elem, "data-types");
		}
	};

	/**
	 * Rendering plugin: creates a subrenderer, mounts it, then imports module from
	 * :render/data-render and calls the default export.
	 * Path resolution is handled by rebaseRelativePaths during preprocessing.
	 */
	export const resolveRenderAttribute: RendererPlugin = async function (node, params) {
		if (this._skipNodes.has(node)) return;
		const elem = node as Element;
		const src = getAttributeOrDataset(elem, "render", ":");
		if (!src) return;

		this.log(`:render attribute found: ${src}`);

		// Remove attribute before mounting to prevent re-processing.
		removeAttributeOrDataset(elem, "render", ":");

		let subrenderer: IRenderer;

		// Check if the element already has a renderer attached.
		if (hasProperty(node, "renderer")) {
			subrenderer = (node as unknown as { renderer: IRenderer }).renderer;
			this.log("Reusing existing subrenderer for :render:", nodeToString(node, 64));
		} else {
			// Create a subrenderer to process this node and its descendants.
			subrenderer = this.subrenderer();
			setProperty(elem, "renderer", subrenderer);
		}

		// Mount subrenderer - this processes all descendants.
		await subrenderer.mount(node, params);

		// Skip this node and descendants in parent renderer.
		// We do this AFTER mount to allow recursive mounting (subrenderer === this) to process children first.
		for (const child of traverse(node, this._skipNodes)) {
			this._skipNodes.add(child);
		}

		// Subrenderer is done, descendants are ready - execute init.
		try {
			const module = await import(/* webpackIgnore: true */ src);
			if (typeof module.default === "function") {
				await module.default(elem, subrenderer);
			} else if (module.default !== undefined) {
				console.warn(`Module ${src} default export is not a function`);
			}
		} catch (err) {
			console.error(`Failed to execute render init from ${src}:`, err);
		}
	};
}
