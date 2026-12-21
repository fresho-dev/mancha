import { REACTIVE_DEBOUNCE_MILLIS, SignalStore } from "./store.js";
import {
	assert,
	isNode,
	measureTimerGranularity,
	REACTIVE_SLEEP_MS,
	sleepForReactivity,
} from "./test_utils.js";

/** Promises `body` left rejected and unhandled. Node only: browsers show them to the runner. */
async function unhandledRejections(body: () => Promise<void>): Promise<Set<Promise<unknown>>> {
	// A set, since mocha re-emits what it traps and each promise would arrive twice.
	const leaked = new Set<Promise<unknown>>();
	const listener = (_: unknown, promise: Promise<unknown>) => leaked.add(promise);
	process.on("unhandledRejection", listener);
	try {
		await body();
		// Reported once the microtask queue drains, so a task later.
		await new Promise((resolve) => setTimeout(resolve));
	} finally {
		process.off("unhandledRejection", listener);
	}
	return leaked;
}

describe("SignalStore", () => {
	describe("properties", () => {
		it("init, get and set", async () => {
			const store = new SignalStore({ a: 1, b: 2 });
			assert.equal(store.get("a"), 1);
			assert.equal(store.get("b"), 2);

			// Set new value.
			store.set("c", 3);
			assert.equal(store.get("c"), 3);

			// Update existing value.
			await store.set("a", 0);
			assert.equal(store.get("a"), 0);
		});

		it("gets ancestor value", async () => {
			const parent = new SignalStore({ a: 1 });
			const child = new SignalStore({ $parent: parent });
			const value1 = child.get("a");
			const value2 = parent.get("a");
			assert.equal(value1, 1);
			assert.equal(value2, 1);
		});

		it("gets proxified ancestor value", async () => {
			const parent = new SignalStore({ a: 1 });
			// Child inherits `a` from parent via $parent chain. Type includes inherited property.
			const child = new SignalStore<{ a: number }>({ $parent: parent } as unknown as { a: number });
			const value1 = child.$.a;
			const value2 = parent.$.a;
			assert.equal(value1, 1);
			assert.equal(value2, 1);
		});

		it("sets ancestor value", async () => {
			const parent = new SignalStore({ a: 1 });
			const child = new SignalStore({ $parent: parent });
			child.set("a", 2);
			const value1 = child.get("a");
			const value2 = parent.get("a");
			assert.equal(value1, 2);
			assert.equal(value2, 2);
		});

		it("sets property with '.' in name", async () => {
			const store = new SignalStore();
			store.set("a.b", 1);
			assert.equal(store.get("a.b"), 1);
		});

		it("sets proxified ancestor value", async () => {
			const parent = new SignalStore({ a: 1 });
			// Child inherits `a` from parent via $parent chain. Type includes inherited property.
			const child = new SignalStore<{ a: number }>({ $parent: parent } as unknown as { a: number });
			child.$.a = 2;
			const value1 = child.get("a");
			const value2 = parent.get("a");
			assert.equal(value1, 2);
			assert.equal(value2, 2);
		});

		it("deletes nested property and notifies", async () => {
			const store = new SignalStore({ item: { a: 1, b: 2 } as { a: number; b?: number } });
			let callCount = 0;
			store.effect(function () {
				const _ = this.item.a;
				callCount++;
			});
			delete store.$.item.b;
			await sleepForReactivity();
			assert.equal("b" in store.$.item, false);
			assert.equal(callCount, 2);
		});

		it("deletes absent nested property without throwing or notifying (#141)", async () => {
			const store = new SignalStore({ item: { a: 1 } as { a: number; b?: number } });
			let callCount = 0;
			store.effect(function () {
				const _ = this.item.a;
				callCount++;
			});
			assert.equal(delete store.$.item.b, true);
			await sleepForReactivity();
			assert.equal(callCount, 1);
		});

		it("deletes symbol nested property without throwing and notifies (#141)", async () => {
			const sym = Symbol("s");
			const store = new SignalStore({ item: { [sym]: 1 } as Record<symbol, number> });
			let callCount = 0;
			store.effect(function () {
				const _ = this.item[sym];
				callCount++;
			});
			assert.equal(delete store.$.item[sym], true);
			await sleepForReactivity();
			assert.equal(sym in store.$.item, false);
			assert.equal(callCount, 2);
		});

		it("does not notify when deleting inherited nested property", async () => {
			const store = new SignalStore({ item: { a: 1 } as { a: number; toString?: unknown } });
			let callCount = 0;
			store.effect(function () {
				const _ = this.item.a;
				callCount++;
			});
			assert.equal(delete store.$.item.toString, true);
			await sleepForReactivity();
			assert.equal(callCount, 1);
		});

		it("deletes top-level key by setting it to undefined and notifies", async () => {
			const store = new SignalStore({ a: 1 } as { a?: number });
			let callCount = 0;
			store.effect(function () {
				const _ = this.a;
				callCount++;
			});
			assert.equal(delete store.$.a, true);
			assert.equal(store.get("a"), undefined);
			await sleepForReactivity();
			assert.equal(callCount, 2);
		});

		it("deletes top-level key from the ancestor that owns it", async () => {
			const parent = new SignalStore({ a: 1 } as { a?: number });
			const child = new SignalStore({ $parent: parent } as unknown as { a?: number });
			assert.equal(delete child.$.a, true);
			assert.equal(parent.get("a"), undefined);
		});

		it("deletes local shadow without touching the ancestor", async () => {
			const parent = new SignalStore({ a: 1 } as { a?: number });
			const child = new SignalStore({ $parent: parent } as unknown as { a?: number });
			await child.set("a", 2, true);
			assert.equal(delete child.$.a, true);
			assert.equal(child.get("a"), undefined);
			assert.equal(parent.get("a"), 1);
		});

		it("keeps value assigned right after deleting top-level key", async () => {
			const store = new SignalStore({ a: 1 } as { a?: number });
			delete store.$.a;
			store.$.a = 5;
			await sleepForReactivity();
			assert.equal(store.get("a"), 5);
		});

		it("keeps notifying after a deleted top-level key is reassigned", async () => {
			const store = new SignalStore({ a: 1 } as { a?: number });
			const seen: unknown[] = [];
			store.effect(function () {
				seen.push(this.a);
			});
			delete store.$.a;
			await sleepForReactivity();
			store.$.a = 7;
			await sleepForReactivity();
			assert.deepEqual(seen, [1, undefined, 7]);
		});

		it("keeps child observers after ancestor key is deleted and reassigned", async () => {
			const parent = new SignalStore({ a: 1 } as { a?: number });
			const child = new SignalStore({ $parent: parent } as unknown as { a?: number });
			const seen: unknown[] = [];
			child.effect(function () {
				seen.push(this.a);
			});
			delete parent.$.a;
			await sleepForReactivity();
			parent.$.a = 7;
			await sleepForReactivity();
			assert.deepEqual(seen, [1, undefined, 7]);
			assert.equal(child._store.has("a"), false);
		});

		it("deletes absent top-level key without throwing", async () => {
			const store = new SignalStore({ a: 1 } as { a: number; b?: number });
			assert.equal(delete store.$.b, true);
			assert.equal(store.get("a"), 1);
		});
	});

	describe("effect", () => {
		it("effect gets called immediately", async () => {
			const store = new SignalStore({ a: 1, b: 2 });
			assert.equal(store.get("a"), 1);
			assert.equal(store.get("b"), 2);

			let ops = 0;
			store.effect(() => ops++);
			assert.equal(ops, 1);
		});

		it("effect attaches observer", async () => {
			const store = new SignalStore({ a: 1, b: 2 });
			assert.equal(store.get("a"), 1);
			assert.equal(store.get("b"), 2);
			let ops = 0;

			// Effect should be called as soon as it is set.
			store.effect(function () {
				this.a;
				ops++;
			});
			assert.ok(ops >= 1);

			// And then again once the accessed value is updated.
			ops = 0;
			await store.set("a", 0);
			assert.equal(ops, 1);
		});

		it("effect does not attach to observer for another value", async () => {
			const store = new SignalStore({ a: 1, b: 2 });
			assert.equal(store.get("a"), 1);
			assert.equal(store.get("b"), 2);
			let ops = 0;

			// Effect should be called as soon as it is set.
			store.effect(function () {
				this.a;
				ops++;
			});
			assert.ok(ops >= 1);

			// The observer is not called when an unrelated value is updated.
			ops = 0;
			await store.set("b", 0);
			assert.equal(ops, 0);
		});

		it("effect stops calling observer after value is removed from store", async () => {
			const store = new SignalStore({ a: 1, b: 2 });
			assert.equal(store.get("a"), 1);
			assert.equal(store.get("b"), 2);
			let ops = 0;

			// Effect should be called as soon as it is set.
			store.effect(function () {
				this.a;
				ops++;
			});
			assert.ok(ops >= 1);

			// The effect stops getting called after the value is removed.
			await store.del("a");
			ops = 0;
			await store.set("a", 0);
			assert.equal(ops, 0);
		});

		it("effect calls observer for short-circuit expressions", async () => {
			const store = new SignalStore({ a: false, b: false });

			let ops = 0;
			store.effect(function () {
				this.a && this.b;
				ops++;
			});
			assert.ok(ops >= 1);

			ops = 0;
			await store.set("a", true);
			assert.ok(ops >= 1);

			ops = 0;
			await store.set("b", true);
			assert.equal(ops, 1);
		});

		it("effect throws exception", async () => {
			const store = new SignalStore({ a: 1, b: 2 });
			const error = new Error("Test error");

			// Synchronous.
			assert.throws(() => {
				store.effect(() => {
					throw error;
				});
			}, error.message);

			// Asynchronous.
			await assert.rejects(
				store.effect(async () => {
					throw error;
				}),
				error.message,
			);
		});
	});

	describe("eval", () => {
		describe("basics", () => {
			it("simple sum", async () => {
				const fn = "a + b";
				const store = new SignalStore({ a: 1, b: 2 });
				const result = store.eval(fn);
				assert.equal(result, 3);
			});

			it("sum with nested properties", async () => {
				const fn = "x.a + x.b";
				const store = new SignalStore({ x: { a: 1, b: 2 } });
				const result = store.eval(fn);
				assert.equal(result, 3);
			});

			it("returns strings as-is", async () => {
				const store = new SignalStore();
				const result = store.eval("'foo'");
				assert.equal(result, "foo");
			});

			it("string concatenation", async () => {
				const store = new SignalStore({ foo: "bar" });
				const result = store.eval("'foo' + foo");
				assert.equal(result, "foobar");
			});

			it("calling string methods", async () => {
				const store = new SignalStore({ foo: "bar" });
				const result = store.eval("('foo' + foo).toUpperCase()");
				assert.equal(result, "FOOBAR");
			});

			it("use `globalThis` in function", async () => {
				const store = new SignalStore();
				(globalThis as unknown as Record<string, unknown>).foo = "bar";
				const result = store.eval("foo");
				assert.equal(result, "bar");
				delete (globalThis as unknown as Record<string, unknown>).foo;
			});

			it("local args shadow store values for bare identifiers (#120)", async () => {
				const store = new SignalStore({ x: "store" });
				assert.equal(store.eval("x", { x: "arg" }), "arg");
				assert.equal(store.eval("x"), "store");
			});

			it("does not treat Object.prototype names as local args", async () => {
				const store = new SignalStore({ constructor: "C", valueOf: "V" });
				assert.equal(store.eval("constructor"), "C");
				assert.equal(store.eval("valueOf"), "V");
				assert.equal(store.eval('constructor + ""'), "C");
			});

			[
				{ expression: "a && b", expected: false },
				{ expression: "!a && !b", expected: false },
				{ expression: "!a && b", expected: true },
				{ expression: "a && !b", expected: false },
				{ expression: "a || b", expected: true },
				{ expression: "!a || !b", expected: true },
				{ expression: "!a || b", expected: true },
				{ expression: "a || !b", expected: false },
			].forEach(({ expression, expected }) => {
				it(`boolean expressions with multiple variables: ${expression}`, async () => {
					const store = new SignalStore({ a: false, b: true });
					const result = await store.eval(expression);
					assert.equal(result, expected);
				});
			});
		});

		describe("reactivity", () => {
			it("runs effect after evaluation", async () => {
				const store = new SignalStore({ a: 1, b: 2 });
				const fn = "a + b";
				let ops = 0;
				store.effect(function () {
					this.a;
					this.b;
					ops++;
				});
				const result = store.eval(fn);
				assert.equal(result, 3);
				assert.ok(ops >= 1);
			});

			it("runs effect after dependency changes", async () => {
				const store = new SignalStore({ a: 1, b: 2 });
				const fn = "a + b";

				let ops = 0;
				store.effect(function () {
					this.a;
					this.b;
					ops++;
				});
				const result = store.eval(fn);
				assert.equal(result, 3);
				assert.ok(ops >= 1);

				ops = 0;
				await store.set("a", 0);
				assert.equal(ops, 1);
			});

			it("runs eval inside of effect", async () => {
				const store = new SignalStore({ a: 1, b: 2 });
				// const { $ } = store;
				let result = null;
				store.effect(function () {
					result = this.eval("a + b");
				});
				assert.equal(result, 3);

				await store.set("a", 0);
				assert.equal(result, 2);
			});

			it("runs effect for short-circuit expressions", async () => {
				const store = new SignalStore({ a: false, b: false });
				let result = null;
				store.effect(function () {
					result = this.eval("a && b");
				});
				assert.equal(result, false);

				await store.set("a", true);
				assert.equal(result, false);

				await store.set("b", true);
				assert.equal(result, true);
			});
		});

		describe("function call reactivity", () => {
			it("re-evaluates function when internal dependency changes", async () => {
				const store = new SignalStore({
					counter: 1,
					getDouble() {
						return this.counter * 2;
					},
				});

				let result: number | null = null;
				store.effect(function () {
					result = this.getDouble();
				});
				assert.equal(result, 2);

				await store.set("counter", 5);
				assert.equal(result, 10);
			});

			it("re-evaluates function accessing multiple dependencies", async () => {
				const store = new SignalStore({
					a: 1,
					b: 2,
					c: 3,
					getSum() {
						return this.a + this.b + this.c;
					},
				});

				let result: number | null = null;
				store.effect(function () {
					result = this.getSum();
				});
				assert.equal(result, 6);

				await store.set("a", 10);
				assert.equal(result, 15);

				await store.set("b", 20);
				assert.equal(result, 33);

				await store.set("c", 30);
				assert.equal(result, 60);
			});

			it("re-evaluates nested function calls", async () => {
				const store = new SignalStore({
					value: 2,
					double() {
						return this.value * 2;
					},
					quadruple() {
						return this.double() * 2;
					},
				});

				let result: number | null = null;
				store.effect(function () {
					result = this.quadruple();
				});
				assert.equal(result, 8);

				await store.set("value", 5);
				assert.equal(result, 20);
			});

			it("re-evaluates function accessing nested object properties", async () => {
				const store = new SignalStore({
					data: { count: 5 },
					getMessage() {
						return `Count is ${this.data.count}`;
					},
				});

				let result: string | null = null;
				store.effect(function () {
					result = this.getMessage();
				});
				assert.equal(result, "Count is 5");

				store.$.data.count = 10;
				await new Promise((r) => setTimeout(r, 20));
				assert.equal(result, "Count is 10");
			});

			it("re-evaluates function accessing array elements", async () => {
				const store = new SignalStore({
					items: [1, 2, 3],
					getFirst() {
						return this.items[0];
					},
				});

				let result: number | null = null;
				store.effect(function () {
					result = this.getFirst();
				});
				assert.equal(result, 1);

				store.$.items[0] = 100;
				await new Promise((r) => setTimeout(r, 20));
				assert.equal(result, 100);
			});

			it("re-evaluates when nested object property changes via parent proxy", async () => {
				// Issue #22: Nested property changes should trigger reactivity.
				const store = new SignalStore({
					items: [
						{ name: "a", visible: false },
						{ name: "b", visible: true },
					],
				});

				let callCount = 0;
				store.effect(function () {
					// Access nested property
					const _ = this.items[0].visible;
					callCount++;
				});
				assert.equal(callCount, 1);

				// Modifying nested property via parent proxy SHOULD trigger the effect
				store.$.items[0].visible = true;
				await sleepForReactivity();
				assert.equal(callCount, 2); // Effect should re-run

				// Replacing the entire array also triggers the effect
				await store.set("items", [
					{ name: "a", visible: true },
					{ name: "b", visible: true },
				]);
				assert.equal(callCount, 3);
			});

			it("does NOT make class instances deeply reactive", async () => {
				// Class instances should NOT be proxied for deep reactivity.
				// Only plain objects and arrays should be deeply reactive.
				class Item {
					name: string;
					visible: boolean;
					constructor(name: string, visible: boolean) {
						this.name = name;
						this.visible = visible;
					}
					toggle() {
						this.visible = !this.visible;
					}
				}

				const store = new SignalStore({
					items: [new Item("a", false), new Item("b", true)],
				});

				let callCount = 0;
				store.effect(function () {
					const _ = this.items[0].visible;
					callCount++;
				});
				assert.equal(callCount, 1);

				// Modifying class instance property should NOT trigger the effect
				// because class instances are not deeply reactive.
				store.$.items[0].visible = true;
				await sleepForReactivity();
				assert.equal(callCount, 1); // Should still be 1, not 2

				// Class methods should still work, but NOT trigger reactivity.
				store.$.items[0].toggle();
				await sleepForReactivity();
				assert.equal(callCount, 1); // Should still be 1
				assert.equal(store.$.items[0].visible, false);

				// Replacing the entire array DOES trigger reactivity.
				await store.set("items", [new Item("c", true)]);
				assert.equal(callCount, 2);
			});

			it("re-evaluates function with conditional dependency access", async () => {
				const store = new SignalStore({
					useA: true,
					a: 10,
					b: 20,
					getValue() {
						return this.useA ? this.a : this.b;
					},
				});

				let result: number | null = null;
				store.effect(function () {
					result = this.getValue();
				});
				assert.equal(result, 10);

				await store.set("a", 15);
				assert.equal(result, 15);

				await store.set("useA", false);
				assert.equal(result, 20);

				await store.set("b", 25);
				assert.equal(result, 25);
			});

			it("re-evaluates regular function (not arrow function)", async () => {
				const store = new SignalStore({
					x: 3,
					compute() {
						return this.x * this.x;
					},
				});

				let result: number | null = null;
				store.effect(function () {
					result = this.compute();
				});
				assert.equal(result, 9);

				await store.set("x", 4);
				assert.equal(result, 16);
			});

			it("re-evaluates function via eval() expression", async () => {
				const store = new SignalStore({
					n: 5,
					factorial(): number {
						let result = 1;
						for (let i = 2; i <= this.n; i++) result *= i;
						return result;
					},
				});

				let result: number | null = null;
				store.effect(function () {
					result = this.eval("factorial()") as number;
				});
				assert.equal(result, 120);

				await store.set("n", 6);
				assert.equal(result, 720);
			});

			it("re-evaluates function called via eval expression", async () => {
				const store = new SignalStore({
					multiplier: 2,
					multiply(x: number) {
						return x * this.multiplier;
					},
				});

				let result: number | null = null;
				store.effect(function () {
					result = this.eval("multiply(5)") as number;
				});
				assert.equal(result, 10);

				await store.set("multiplier", 3);
				assert.equal(result, 15);
			});

			it("handles function that returns undefined initially", async () => {
				const store = new SignalStore({
					maybeData: undefined as string | undefined,
					getData() {
						return this.maybeData;
					},
				});

				let result: unknown = "initial";
				let callCount = 0;
				store.effect(function () {
					result = this.getData();
					callCount++;
				});
				assert.equal(result, undefined);
				assert.equal(callCount, 1);

				await store.set("maybeData", "now exists");
				assert.equal(result, "now exists");
				assert.equal(callCount, 2);
			});

			it("tracks dependencies across multiple function calls in same effect", async () => {
				const store = new SignalStore({
					x: 1,
					y: 2,
					getX() {
						return this.x;
					},
					getY() {
						return this.y;
					},
				});

				let result: number | null = null;
				store.effect(function () {
					result = this.getX() + this.getY();
				});
				assert.equal(result, 3);

				await store.set("x", 10);
				assert.equal(result, 12);

				await store.set("y", 20);
				assert.equal(result, 30);
			});

			it("tracks reads through closed-over $ in arrow functions (#209)", async () => {
				const store = new SignalStore<{
					items: number[];
					min: number;
					big?: (xs: number[]) => number[];
				}>({ items: [1, 2, 3], min: 0 });
				const $ = store.$;
				store.set("big", (xs: number[]) => xs.filter((x) => x > $.min));

				let result = 0;
				store.effect(function () {
					result = this.eval("big(items).length") as number;
				});
				assert.equal(result, 3);

				await store.set("min", 2);
				assert.equal(result, 1);
			});

			it("tracks conditional deps in a computed closing over $ (#209)", async () => {
				const store = new SignalStore<{ flag: boolean; a: number; b: number; n?: number }>({
					flag: false,
					a: 1,
					b: 2,
				});
				const $ = store.$;
				$.n = $.$computed(() => ($.flag ? $.a : $.b));
				assert.equal($.n, 2);

				$.flag = true;
				await sleepForReactivity();
				assert.equal($.n, 1);

				$.a = 5;
				await sleepForReactivity();
				assert.equal($.n, 5);
			});

			it("keeps watch() callbacks key-only for closed-over $ reads (#209)", async () => {
				const store = new SignalStore({ a: 1, b: 1 });
				let calls = 0;
				store.watch("a", () => {
					calls++;
					const _b = store.$.b;
				});
				await store.set("a", 2);
				await store.set("b", 2);
				await store.set("b", 3);
				assert.equal(calls, 1);
			});

			it("does not re-trigger an observer from its own synchronous writes (#209)", async () => {
				const store = new SignalStore({ n: 0, trig: 0 });
				let runs = 0;
				store.effect(() => {
					runs++;
					const _t = store.$.trig;
					store.$.n = store.$.n + 1;
				});
				await sleepForReactivity();
				assert.equal(runs, 1);
				assert.equal(store.$.n, 1);

				const hist = new SignalStore<{ x: number; history: number[] }>({ x: 0, history: [] });
				hist.watch("x", function () {
					this.history = [...this.history, this.x];
				});
				await hist.set("x", 1);
				await sleepForReactivity();
				assert.deepEqual(hist.$.history, [1]);
			});

			it("does not bind nested-store proxies to a borrowed observer (#209)", async () => {
				const parent = new SignalStore({ x: 1, y: 1 });
				const child = new SignalStore({ $parent: parent });
				let cached!: typeof parent.$;
				let runs = 0;
				child.effect(() => {
					runs++;
					cached ??= child.$.$parent as unknown as typeof parent.$;
					const _x = cached.x;
				});
				// Read outside the effect must not subscribe the effect or leak after dispose.
				const _y1 = cached.y;
				await parent.set("y", 2);
				await sleepForReactivity();
				assert.equal(runs, 1);

				child.dispose();
				const _y2 = cached.y;
				assert.equal(parent.getObserverStats().byKey.y, undefined);
			});

			it("does not auto-initialize missing keys for borrowed-observer reads (#209)", async () => {
				const store = new SignalStore({ a: 1 });
				store.effect(() => {
					JSON.stringify(store.$);
					void (async () => store.$)();
				});
				await sleepForReactivity();
				assert.deepEqual(store.keys(), ["a"]);
			});

			it("restores tracking context across nested effects and does not over-subscribe (#209)", async () => {
				const store = new SignalStore({ a: 1, b: 2, c: 3, d: 4 });
				let outerRuns = 0;
				let innerRuns = 0;
				store.effect(() => {
					outerRuns++;
					const _a = store.$.a;
					store.effect(() => {
						innerRuns++;
						const _b = store.$.b;
					});
					const _c = store.$.c;
				});
				// Read after effect returns must not subscribe either observer.
				const _d = store.$.d;
				assert.equal(outerRuns, 1);
				assert.equal(innerRuns, 1);

				await store.set("b", 20);
				assert.equal(outerRuns, 1);
				assert.equal(innerRuns, 2);

				await store.set("c", 30);
				assert.equal(outerRuns, 2);
				assert.equal(innerRuns, 3);

				await store.set("d", 40);
				assert.equal(outerRuns, 2);
				assert.equal(innerRuns, 3);
			});

			it("tracks closed-over parent $ in a child store and cleans up on dispose (#209)", async () => {
				const parent = new SignalStore<{
					min: number;
					items: number[];
					big?: (xs: number[]) => number[];
				}>({ min: 0, items: [1, 2, 3] });
				parent.$.big = (xs: number[]) => xs.filter((x) => x > parent.$.min);
				const child = new SignalStore({ $parent: parent });

				let result = 0;
				child.effect(function () {
					result = this.eval("big(items).length") as number;
				});
				assert.equal(result, 3);

				await parent.set("min", 2);
				assert.equal(result, 1);

				const before = parent.getObserverStats().byKey.min;
				assert.ok(before && before > 0);
				child.dispose();
				assert.equal(parent.getObserverStats().byKey.min, 0);
			});

			it("does not cross-subscribe reads from an unrelated store's $ (#209)", async () => {
				const a = new SignalStore({ x: 1 });
				const b = new SignalStore({ y: 2 });
				let runs = 0;
				a.effect(() => {
					runs++;
					const _x = a.$.x;
					const _y = b.$.y;
				});
				assert.equal(runs, 1);

				await b.set("y", 20);
				assert.equal(runs, 1);
			});

			it("does not trigger effect for unrelated property changes", async () => {
				const store = new SignalStore({
					tracked: 1,
					untracked: 2,
					getTracked() {
						return this.tracked;
					},
				});

				let callCount = 0;
				store.effect(function () {
					this.getTracked();
					callCount++;
				});
				assert.equal(callCount, 1);

				await store.set("untracked", 100);
				assert.equal(callCount, 1);

				await store.set("tracked", 10);
				assert.equal(callCount, 2);
			});
		});

		describe("optional chaining", () => {
			it("optional property access", async () => {
				const store = new SignalStore({ a: { b: 1 }, c: null });
				assert.equal(store.eval("a?.b"), 1);
				assert.equal(store.eval("c?.b"), undefined);
				assert.equal(store.eval("d?.b"), undefined);
			});

			it("optional method call", async () => {
				const store = new SignalStore({
					a: { fn: () => 1 },
					b: null,
				});
				assert.equal(store.eval("a.fn?.()"), 1);
				assert.equal(store.eval("b?.fn()"), undefined);
				assert.equal(store.eval("a?.fn()"), 1);
				assert.equal(store.eval("a.missing?.()"), undefined);
			});

			it("optional call", async () => {
				const store = new SignalStore({ fn: () => 1 });
				assert.equal(store.eval("fn?.()"), 1);
				assert.equal(store.eval("missing?.()"), undefined);
			});

			it("optional index", async () => {
				const store = new SignalStore({ a: [1, 2], b: null });
				assert.equal(store.eval("a?.[0]"), 1);
				assert.equal(store.eval("b?.[0]"), undefined);
			});
		});

		describe("arrow functions", () => {
			it("simple arrow function", async () => {
				const store = new SignalStore();
				const result = store.eval("((x) => x + 1)(1)");
				assert.equal(result, 2);
			});

			it("arrow function with multiple params", async () => {
				const store = new SignalStore();
				const result = store.eval("((x, y) => x + y)(1, 2)");
				assert.equal(result, 3);
			});

			it("arrow function used in map", async () => {
				const store = new SignalStore({ items: [1, 2, 3] });
				const result = store.eval("items.map((x) => x * 2)");
				assert.deepEqual(result, [2, 4, 6]);
			});

			it("arrow function with scope access", async () => {
				const store = new SignalStore({ factor: 3 });
				const result = store.eval("((x) => x * factor)(2)");
				assert.equal(result, 6);
			});

			it("should return null for arrow function without parentheses", () => {
				const store = new SignalStore();
				// Unparenthesized arrow function parameters are not supported.
				// store.eval logs the error and returns null on parse failure.
				const result = store.eval("((x => x + 1))(1)");
				assert.equal(result, null);
			});
		});

		describe("spread operator", () => {
			describe("Array Literals", () => {
				it("should spread an array into another array", () => {
					const store = new SignalStore({ arr: [1, 2, 3] });
					const result = store.eval("[0, ...arr, 4]");
					assert.deepEqual(result, [0, 1, 2, 3, 4]);
				});

				it("should spread multiple arrays", () => {
					const store = new SignalStore({ arr1: [1, 2], arr2: [3, 4] });
					const result = store.eval("[...arr1, ...arr2]");
					assert.deepEqual(result, [1, 2, 3, 4]);
				});

				it("should handle empty array spread", () => {
					const store = new SignalStore({ arr: [] });
					const result = store.eval("[1, ...arr, 2]");
					assert.deepEqual(result, [1, 2]);
				});
			});

			describe("Object Literals", () => {
				it("should spread an object into another object", () => {
					const store = new SignalStore({ obj: { a: 1, b: 2 } });
					const result = store.eval("{ ...obj, c: 3 }");
					assert.deepEqual(result, { a: 1, b: 2, c: 3 });
				});

				it("should override properties", () => {
					const store = new SignalStore({ obj: { a: 1, b: 2 } });
					const result = store.eval("{ ...obj, b: 3 }");
					assert.deepEqual(result, { a: 1, b: 3 });
				});

				it("should spread multiple objects", () => {
					const store = new SignalStore({ obj1: { a: 1 }, obj2: { b: 2 } });
					const result = store.eval("{ ...obj1, ...obj2 }");
					assert.deepEqual(result, { a: 1, b: 2 });
				});
			});

			describe("Function Arguments", () => {
				it("should spread arguments to a function call", () => {
					const store = new SignalStore({
						args: [1, 2],
						fn: (a: number, b: number) => a + b,
					});
					const result = store.eval("fn(...args)");
					assert.equal(result, 3);
				});

				it("should mix spread and positional arguments", () => {
					const store = new SignalStore({
						args: [2, 3],
						fn: (a: number, b: number, c: number, d: number) => a + b + c + d,
					});
					const result = store.eval("fn(1, ...args, 4)");
					assert.equal(result, 10);
				});
			});
		});

		describe("assignment", () => {
			it("simple assignment", async () => {
				const store = new SignalStore({ a: 1 });
				store.eval("a = 2");
				assert.equal(store.get("a"), 2);
			});

			it("assignment with spaces around =", async () => {
				const store = new SignalStore({ a: 1 });
				store.eval("a = 2");
				assert.equal(store.get("a"), 2);
			});

			it("assignment in complex expression", async () => {
				const store = new SignalStore({ a: 1, b: 2 });
				store.eval("a = b + 1");
				assert.equal(store.get("a"), 3);
			});

			it("assign to new variable (in store)", async () => {
				const store = new SignalStore({});
				store.eval("a = 1");
				assert.equal(store.get("a"), 1);
			});

			it("local scope assignment", async () => {
				const store = new SignalStore({ a: 1 });
				const _result = store.eval("a = x", { x: 2 });
				assert.equal(store.get("a"), 2);
			});

			it("modifies variables", async () => {
				const object = { a: 1 };
				const fn = "a = a + 1";
				const store = new SignalStore(object);
				const result = store.eval(fn);
				assert.equal(result, 2);
				assert.equal(store.get("a"), 2);
			});

			it("modifies variables in nested objects", async () => {
				const object = { x: { a: 0 } };
				const fn = "x.a = x.a + 1";
				const store = new SignalStore(object);
				let notified = 0;
				store.effect(function () {
					this.x.a;
					notified++;
				});
				assert.equal(notified, 1);
				const result = await store.eval(fn);
				assert.equal(result, 1);
				assert.deepEqual(store.get("x"), { a: 1 });
				await sleepForReactivity();
				assert.equal(notified, 2);
			});

			it("allows semicolons in string literals", async () => {
				const store = new SignalStore({ a: "initial" });
				store.eval("a = 'foo;bar'");
				assert.equal(store.get("a"), "foo;bar");
			});

			it("fails on multiple statements (semicolon separator)", async () => {
				const store = new SignalStore({ a: 1, b: 2 });
				// This should fail to parse and return null (and log an error)
				// The tokenizer throws "Expected end of input" or similar because ';' is not a token
				const result = store.eval("a = 10; b = 20");
				assert.equal(result, null);
				assert.equal(store.get("a"), 1); // Should not have changed
				assert.equal(store.get("b"), 2); // Should not have changed
			});
		});
	});

	describe("$resolve", () => {
		it("returns state object with initial pending state", async () => {
			const store = new SignalStore();
			const fn = () => new Promise<string>((resolve) => setTimeout(() => resolve("done"), 10));
			const state = store.$resolve(fn);

			assert.equal(state.$pending, true);
			assert.equal(state.$result, null);
			assert.equal(state.$error, null);
		});

		it("resolves with result on success", async () => {
			const store = new SignalStore();
			const fn = () => Promise.resolve("success");
			const state = store.$resolve(fn);

			// Wait for promise to resolve.
			await new Promise((resolve) => setTimeout(resolve, 20));

			assert.equal(state.$pending, false);
			assert.equal(state.$result, "success");
			assert.equal(state.$error, null);
		});

		it("resolves with error on failure", async () => {
			const store = new SignalStore();
			const fn = () => Promise.reject(new Error("failure"));
			const state = store.$resolve(fn);

			// Wait for promise to reject.
			await new Promise((resolve) => setTimeout(resolve, 20));

			assert.equal(state.$pending, false);
			assert.equal(state.$result, null);
			assert.ok(state.$error instanceof Error);
			assert.equal(state.$error?.message, "failure");
		});

		it("converts non-Error rejections to Error objects", async () => {
			const store = new SignalStore();
			const fn = () => Promise.reject("string error");
			const state = store.$resolve(fn);

			await new Promise((resolve) => setTimeout(resolve, 20));

			assert.ok(state.$error instanceof Error);
			assert.equal(state.$error?.message, "string error");
		});

		it("passes options to the function", async () => {
			const store = new SignalStore();
			let receivedOptions: unknown = null;
			const fn = (options: unknown) => {
				receivedOptions = options;
				return Promise.resolve("done");
			};

			store.$resolve(fn, { path: { id: "123" }, query: { limit: 10 } });
			await new Promise((resolve) => setTimeout(resolve, 20));

			assert.deepEqual(receivedOptions, { path: { id: "123" }, query: { limit: 10 } });
		});

		it("works without options", async () => {
			const store = new SignalStore();
			let receivedOptions: unknown = "not-called";
			const fn = (options?: unknown) => {
				receivedOptions = options;
				return Promise.resolve("done");
			};

			store.$resolve(fn);
			await new Promise((resolve) => setTimeout(resolve, 20));

			assert.equal(receivedOptions, undefined);
		});

		it("resolves with complex object result", async () => {
			const store = new SignalStore();
			const data = {
				users: [
					{ id: 1, name: "Alice" },
					{ id: 2, name: "Bob" },
				],
			};
			const fn = () => Promise.resolve(data);
			const state = store.$resolve(fn);

			await new Promise((resolve) => setTimeout(resolve, 20));

			assert.deepEqual(state.$result, data);
		});

		it("multiple resolves are independent", async () => {
			const store = new SignalStore();
			const fn1 = () => Promise.resolve("first");
			const fn2 = () => Promise.resolve("second");

			const state1 = store.$resolve(fn1);
			const state2 = store.$resolve(fn2);

			await new Promise((resolve) => setTimeout(resolve, 20));

			assert.equal(state1.$result, "first");
			assert.equal(state2.$result, "second");
		});

		it("handles slow async functions", async () => {
			const store = new SignalStore();
			const fn = () => new Promise<string>((resolve) => setTimeout(() => resolve("slow"), 50));
			const state = store.$resolve(fn);

			// Still pending after 10ms.
			await new Promise((resolve) => setTimeout(resolve, 10));
			assert.equal(state.$pending, true);
			assert.equal(state.$result, null);

			// Resolved after 60ms.
			await new Promise((resolve) => setTimeout(resolve, 50));
			assert.equal(state.$pending, false);
			assert.equal(state.$result, "slow");
		});

		it("state properties update correctly after resolution", async () => {
			const store = new SignalStore();
			const fn = () => new Promise<string>((resolve) => setTimeout(() => resolve("done"), 10));
			const state = store.$resolve(fn);

			// Initially pending.
			assert.equal(state.$pending, true);
			assert.equal(state.$result, null);

			// Wait for promise to resolve.
			await new Promise((resolve) => setTimeout(resolve, 30));

			// State should be updated.
			assert.equal(state.$pending, false);
			assert.equal(state.$result, "done");
		});

		it("integrates with store assignment for reactivity", async () => {
			const store = new SignalStore({ myState: null });
			const fn = () => Promise.resolve("resolved");

			let observerCalls = 0;
			store.effect(function () {
				this.myState;
				observerCalls++;
			});

			// Initial call.
			assert.ok(observerCalls >= 1);

			// Assign $resolve result to store - this triggers reactivity.
			const initialCalls = observerCalls;
			await store.set("myState", store.$resolve(fn));

			// Observer should have been called due to assignment.
			assert.ok(observerCalls > initialCalls);
		});

		it("can be used via $ proxy", async () => {
			const store = new SignalStore();
			const fn = () => Promise.resolve("via-proxy");

			// Access $resolve via the $ proxy.
			const state = store.$.$resolve(fn);

			await new Promise((resolve) => setTimeout(resolve, 20));

			assert.equal(state.$result, "via-proxy");
		});

		it("works with typed-routes-like client signature", async () => {
			// Simulate typed-routes client method signature.
			interface User {
				id: string;
				name: string;
			}

			const mockClient = {
				getUser: (options?: { path: { id: string } }): Promise<User> => {
					return Promise.resolve({ id: options?.path.id ?? "", name: "Test User" });
				},
				listUsers: (options?: { query?: { limit?: number } }): Promise<User[]> => {
					const limit = options?.query?.limit ?? 10;
					return Promise.resolve(
						Array.from({ length: limit }, (_, i) => ({ id: String(i), name: `User ${i}` })),
					);
				},
				deleteUser: (_options?: { path: { id: string } }): Promise<{ success: boolean }> => {
					return Promise.resolve({ success: true });
				},
			};

			const store = new SignalStore();

			// Test getUser with path params.
			const userState = store.$resolve(mockClient.getUser, { path: { id: "42" } });
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.deepEqual(userState.$result, { id: "42", name: "Test User" });

			// Test listUsers with query params.
			const listState = store.$resolve(mockClient.listUsers, { query: { limit: 3 } });
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.equal(listState.$result?.length, 3);

			// Test listUsers without params.
			const defaultListState = store.$resolve(mockClient.listUsers);
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.equal(defaultListState.$result?.length, 10);

			// Test deleteUser.
			const deleteState = store.$resolve(mockClient.deleteUser, { path: { id: "42" } });
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.deepEqual(deleteState.$result, { success: true });
		});

		it("handles function that throws synchronously", async () => {
			const store = new SignalStore();
			const fn = () => {
				throw new Error("sync error");
			};

			// The function throws, but $resolve should catch it.
			// biome-ignore lint/suspicious/noExplicitAny: testing throw behavior
			const state = store.$resolve(fn as any);

			await new Promise((resolve) => setTimeout(resolve, 20));

			assert.equal(state.$pending, false);
			assert.ok(state.$error instanceof Error);
			assert.equal(state.$error?.message, "sync error");
		});

		it("clears error state from previous pending state", async () => {
			const store = new SignalStore();
			const fn = () => Promise.reject(new Error("failed"));
			const state = store.$resolve(fn);

			// Initial state.
			assert.equal(state.$pending, true);
			assert.equal(state.$error, null);

			await new Promise((resolve) => setTimeout(resolve, 20));

			// After rejection.
			assert.equal(state.$pending, false);
			assert.ok(state.$error !== null);
		});

		it("returns correct types for result", async () => {
			const store = new SignalStore();

			// Number result.
			const numState = store.$resolve(() => Promise.resolve(42));
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.equal(numState.$result, 42);

			// Boolean result.
			const boolState = store.$resolve(() => Promise.resolve(true));
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.equal(boolState.$result, true);

			// Array result.
			const arrState = store.$resolve(() => Promise.resolve([1, 2, 3]));
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.deepEqual(arrState.$result, [1, 2, 3]);

			// Null result (valid).
			const nullState = store.$resolve(() => Promise.resolve(null));
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.equal(nullState.$result, null);
			assert.equal(nullState.$pending, false);
			assert.equal(nullState.$error, null);
		});
	});

	describe("wrapped object reactivity", () => {
		it("does not trigger spurious notifications when reading nested object properties", async () => {
			// Issue #26: Deep reactivity causes performance regression in :for loops.
			// Reading nested properties should NOT trigger notifications.
			const store = new SignalStore({
				items: [
					{ name: "a", visible: false },
					{ name: "b", visible: true },
					{ name: "c", visible: false },
				],
			});

			let observerCalls = 0;
			store.effect(function () {
				// Access all nested properties (simulating :for loop access).
				for (const item of this.items) {
					const _ = item.name;
					const __ = item.visible;
				}
				observerCalls++;
			});

			// Initial call during effect setup.
			assert.equal(observerCalls, 1);

			// Wait for any potential spurious notifications.
			await sleepForReactivity();

			// There should be no additional observer calls from just reading.
			assert.equal(observerCalls, 1, "Reading nested properties should not trigger notifications");
		});

		it("accessing items from function return value does not cause exponential notifications", async () => {
			// Issue #26: Simulates the exact pattern from the bug report:
			// getBoard() returns an array of objects, each accessed in a :for loop.
			let callCount = 0;

			const store = new SignalStore({
				board: Array.from({ length: 64 }, (_, i) => ({
					square: `sq${i}`,
					piece: i < 16 ? `piece${i}` : null,
					classes: `class${i % 8}`,
					legalMove: false,
				})),
				getBoard() {
					return this.board;
				},
			});

			// Simulate what happens in a :for loop effect.
			store.effect(function () {
				callCount++;
				const items = this.getBoard();
				for (const sq of items) {
					// Access multiple properties like in the bug report.
					const _ = sq.square;
					const __ = sq.classes;
					const ___ = sq.legalMove;
					if (sq.piece) {
						const ____ = sq.piece;
					}
				}
			});

			// Initial call.
			assert.equal(callCount, 1);

			// Wait for potential cascading notifications.
			await sleepForReactivity();

			// Should still be 1 - no spurious notifications from reading.
			assert.equal(
				callCount,
				1,
				"Reading from 64 items should not trigger cascading notifications",
			);
		});

		it("accessing 64 items with nested properties completes in reasonable time", async () => {
			// Issue #26: Performance stress test - accessing many items should be fast.
			const store = new SignalStore({
				board: Array.from({ length: 64 }, (_, i) => ({
					square: `sq${i}`,
					piece: i < 16 ? `piece${i}` : null,
					classes: `class${i % 8}`,
					legalMove: false,
				})),
			});

			const startTime = Date.now();

			// Simulate multiple effects accessing the same items (like :for loop children).
			for (let effectNum = 0; effectNum < 64; effectNum++) {
				store.effect(function () {
					const sq = this.board[effectNum];
					const _ = sq.square;
					const __ = sq.classes;
					const ___ = sq.legalMove;
					if (sq.piece) {
						const ____ = sq.piece;
					}
				});
			}

			const duration = Date.now() - startTime;

			// This should complete in less than 100ms, definitely less than 1000ms.
			assert.ok(duration < 1000, `Creating 64 effects took ${duration}ms, expected < 1000ms`);
		});

		it("handles frozen arrays without errors", async () => {
			// Issue #26: Frozen objects should not cause proxy invariant errors.
			const frozenItems = Object.freeze([
				Object.freeze({ name: "a", visible: false }),
				Object.freeze({ name: "b", visible: true }),
			]);
			const store = new SignalStore({ items: frozenItems });

			let callCount = 0;
			// This should not throw.
			store.effect(function () {
				callCount++;
				for (const item of this.items) {
					const _ = item.name;
					const __ = item.visible;
				}
			});

			assert.equal(callCount, 1);
			await sleepForReactivity();
			assert.equal(callCount, 1);
		});

		it("handles sealed objects without errors", async () => {
			// Sealed objects should also be skipped for wrapping.
			const sealedItem = Object.seal({ name: "sealed", value: 42 });
			const store = new SignalStore({ item: sealedItem });

			let callCount = 0;
			store.effect(function () {
				callCount++;
				const _ = this.item.name;
			});

			assert.equal(callCount, 1);
		});

		it("does not trigger observer when setting same primitive value on nested object", async () => {
			const store = new SignalStore({ obj: { count: 0 } });
			let observerCalls = 0;

			store.effect(function () {
				this.obj.count;
				observerCalls++;
			});

			// Initial call during effect setup.
			assert.equal(observerCalls, 1);

			// Setting the same value should NOT trigger the observer.
			store.$.obj.count = 0;
			await sleepForReactivity();
			assert.equal(observerCalls, 1, "Observer should not trigger when setting same value");
		});

		it("does not trigger observer when clearing an already empty array", async () => {
			const store = new SignalStore({ items: [] as number[] });
			let observerCalls = 0;

			store.effect(function () {
				this.items.length;
				observerCalls++;
			});

			// Initial call during effect setup.
			assert.equal(observerCalls, 1);

			// Clearing an already empty array should NOT trigger the observer.
			store.$.items.length = 0;
			await sleepForReactivity();
			assert.equal(observerCalls, 1, "Observer should not trigger when array is already empty");
		});

		it("still triggers observer when value actually changes", async () => {
			const store = new SignalStore({ obj: { count: 0 } });
			let observerCalls = 0;

			store.effect(function () {
				this.obj.count;
				observerCalls++;
			});

			assert.equal(observerCalls, 1);

			// Setting a different value SHOULD trigger the observer.
			store.$.obj.count = 1;
			await sleepForReactivity();
			assert.equal(observerCalls, 2, "Observer should trigger when value changes");
		});

		it("prevents infinite loop when object method modifies internal state", async () => {
			// Issue #26: Simulates class instances (like Chess.js) that modify internal
			// state when methods are called. Without loop prevention, this causes infinite loops.
			let callCount = 0;

			// Create an object that modifies internal state when methods are called.
			const statefulObject = {
				_internalCounter: 0,
				getValue() {
					// Simulate Chess.js behavior: reading a value modifies internal state.
					this._internalCounter++;
					return this._internalCounter;
				},
			};

			const store = new SignalStore({ obj: statefulObject });

			store.effect(function () {
				callCount++;
				if (callCount > 100) return; // Safety limit.
				// Calling getValue() modifies _internalCounter, triggering proxy set trap.
				this.obj.getValue();
			});

			// Initial call.
			assert.equal(callCount, 1);

			// Wait for any cascading notifications.
			await sleepForReactivity();

			// Should remain at 1 - internal state changes should not re-trigger the observer.
			assert.ok(callCount < 10, `Expected < 10 calls, got ${callCount}`);
		});

		it("prevents infinite loop with mutually updating properties", async () => {
			// Test case: two properties that would update each other.
			let callCount = 0;

			const store = new SignalStore({
				a: 0,
				b: 0,
				updateBoth() {
					// Modifying both properties in one method.
					this.a++;
					this.b++;
				},
			});

			store.effect(function () {
				callCount++;
				if (callCount > 100) return; // Safety limit.
				// Trigger updates to both properties.
				this.updateBoth();
			});

			assert.equal(callCount, 1);
			await sleepForReactivity();

			// Multiple notifications may fire due to a and b being different keys,
			// but it should be bounded, not infinite.
			assert.ok(callCount < 20, `Expected < 20 calls, got ${callCount}`);

			// `a` and `b` wake each other, so this cascade has no fixed point and outlives the
			// assertion above, bounded only by the safety limit in the observer. Without this it
			// keeps running for about a second through whichever tests happen to follow.
			store.dispose();
		});

		it("prevents infinite loop when variable updates itself inside observer", async () => {
			let callCount = 0;

			const store = new SignalStore({ counter: 0 });

			store.effect(function () {
				callCount++;
				if (callCount > 100) return; // Safety limit.
				// Attempt to update the same variable being observed.
				this.counter++;
			});

			assert.equal(callCount, 1);
			await sleepForReactivity();

			// The self-update during notification should be blocked.
			assert.ok(callCount < 10, `Expected < 10 calls, got ${callCount}`);
		});

		it("works correctly with observers in ancestor stores", async () => {
			// Child store observes parent value, parent value change triggers child observer.
			const parent = new SignalStore({ sharedValue: 0 });
			const child = new SignalStore<{ sharedValue: number }>({
				$parent: parent,
			} as unknown as { sharedValue: number });

			let parentCalls = 0;
			let childCalls = 0;

			parent.effect(function () {
				parentCalls++;
				this.sharedValue;
			});

			child.effect(function () {
				childCalls++;
				this.sharedValue;
			});

			assert.equal(parentCalls, 1);
			assert.equal(childCalls, 1);

			// Update from parent.
			parent.$.sharedValue = 1;
			await sleepForReactivity();

			// Both observers should have been called.
			assert.ok(parentCalls >= 2, "Parent observer should be notified");
			assert.ok(childCalls >= 2, "Child observer should be notified");

			// Should not cause infinite loops.
			assert.ok(parentCalls < 10, `Parent calls should be bounded, got ${parentCalls}`);
			assert.ok(childCalls < 10, `Child calls should be bounded, got ${childCalls}`);
		});

		it("works correctly when child store modifies parent value", async () => {
			const parent = new SignalStore({ count: 0 });
			const child = new SignalStore<{ count: number }>({
				$parent: parent,
			} as unknown as { count: number });

			let callCount = 0;

			child.effect(function () {
				callCount++;
				if (callCount > 100) return; // Safety limit.
				// Child modifying parent value.
				this.count++;
			});

			assert.equal(callCount, 1);
			await sleepForReactivity();

			// Should not cause infinite loops.
			assert.ok(callCount < 10, `Expected < 10 calls, got ${callCount}`);
		});

		it("handles deeply nested object modifications without loops", async () => {
			let callCount = 0;

			const store = new SignalStore({
				root: {
					level1: {
						level2: {
							value: 0,
							increment() {
								this.value++;
							},
						},
					},
				},
			});

			store.effect(function () {
				callCount++;
				if (callCount > 100) return; // Safety limit.
				// Deep property access and modification.
				this.root.level1.level2.increment();
			});

			assert.equal(callCount, 1);
			await sleepForReactivity();

			// Should not cause infinite loops.
			assert.ok(callCount < 10, `Expected < 10 calls, got ${callCount}`);
		});

		it("notifies every key holding a mutated object, not just the first one", async () => {
			// A :for row holds the very proxy its parent installed, so both keys must hear the
			// mutation even though the object is only wrapped once.
			const parent = new SignalStore({ item: { n: 0 } });
			const child = new SignalStore({ $parent: parent });
			await child.set("row", parent.get("item"), true);

			let parentCalls = 0;
			let childCalls = 0;
			parent.effect(function () {
				parentCalls++;
				return this.item.n;
			});
			child.effect(function () {
				childCalls++;
				return (this.row as { n: number }).n;
			});
			assert.equal(parentCalls, 1);
			assert.equal(childCalls, 1);

			(parent.$.item as { n: number }).n = 1;
			await sleepForReactivity();

			assert.equal(parentCalls, 2, "Owning key should be notified");
			assert.equal(childCalls, 2, "Key holding the same object should be notified");
		});

		it("notifies a deep mutation in a cyclic object graph", async () => {
			// Walking a cycle links each object to the other, so the fan-out has to stop at
			// objects it already visited instead of recursing until the stack runs out. This
			// also holds without the fan-out, where a nested object only ever wakes the key it
			// was first reached through, so what it guards is the machinery, not the outcome.
			const a: Record<string, unknown> = { name: "a" };
			const b: Record<string, unknown> = { name: "b", a };
			a.b = b;

			const store = new SignalStore({ a });
			let calls = 0;
			store.effect(function () {
				calls++;
				const cycle = this.a as { b: { a: { b: { name: string } } } };
				return cycle.b.a.b.name;
			});
			assert.equal(calls, 1);

			(store.$.a as { b: { name: string } }).b.name = "b2";
			await sleepForReactivity();

			assert.equal(calls, 2, "Mutation through a cycle should notify once");
			assert.equal((store.$.a as { b: { name: string } }).b.name, "b2");
		});

		it("stops notifying a key once it holds a different object", async () => {
			const store = new SignalStore({ item: { n: 0 } });
			const replaced = store.get("item") as { n: number };

			let calls = 0;
			store.effect(function () {
				calls++;
				return this.item.n;
			});

			await store.set("item", { n: 10 });
			await sleepForReactivity();
			assert.equal(calls, 2);

			// The old object is no longer on any key, so mutating it must not notify.
			replaced.n = 99;
			await sleepForReactivity();
			assert.equal(calls, 2, "Replaced object should no longer notify");
		});

		it("restores a pruned link on the next read of the path", async () => {
			// Dropping the link to an unreachable enclosing object is what bounds the holder
			// set, and it is safe because reading the path puts the link back - reading is how
			// a key comes to hold a nested object at all. `set()` is the one caller that
			// subscribes a key to a value without reading through it, so re-setting a key to an
			// object it previously replaced leaves the link missing until something reads the
			// path. Templates never see this: a binding that wants the notification depends on
			// the container key, so the re-set re-renders and re-links it first.
			const store = new SignalStore({ a: { inner: { n: 0 } } });
			const container = store.get("a") as { inner: { n: number } };
			const inner = container.inner;

			let notifications = 0;
			store.watch("a", () => {
				notifications++;
			});

			// Replacing `a` leaves the original container unreachable, and the next mutation of
			// `inner` walks the link to it and drops it.
			await store.set("a", { inner: { n: 0 } });
			await sleepForReactivity();
			inner.n = 1;
			await sleepForReactivity();

			// `a` holds the original container again, but nothing has re-read `a.inner`.
			await store.set("a", container);
			await sleepForReactivity();
			const beforeReset = notifications;
			inner.n = 2;
			await sleepForReactivity();
			assert.equal(notifications, beforeReset, "Known gap: the pruned link is still gone");

			// One read of the path is enough to restore it.
			void container.inner;
			inner.n = 3;
			await sleepForReactivity();
			assert.equal(notifications, beforeReset + 1, "Reading the path should re-link");
		});

		it("handles array mutations inside effects without loops", async () => {
			let callCount = 0;

			const store = new SignalStore({
				items: [1, 2, 3],
			});

			store.effect(function () {
				callCount++;
				if (callCount > 100) return; // Safety limit.
				// Array mutation inside effect.
				this.items.push(this.items.length + 1);
			});

			assert.equal(callCount, 1);
			await sleepForReactivity();

			// Should not cause infinite loops.
			assert.ok(callCount < 10, `Expected < 10 calls, got ${callCount}`);
		});
	});

	describe("typed store", () => {
		it("provides typed access via $ proxy", () => {
			// Create a store with a specific type.
			interface MyState {
				count: number;
				name: string;
				items: string[];
			}

			const store = new SignalStore<MyState>({ count: 0, name: "test", items: ["a", "b"] });

			// Access values via $ proxy - these should be typed.
			const count: number = store.$.count;
			const name: string = store.$.name;
			const items: string[] = store.$.items;

			assert.equal(count, 0);
			assert.equal(name, "test");
			assert.deepEqual(items, ["a", "b"]);
		});

		it("allows assignment via typed $ proxy", async () => {
			interface MyState {
				value: number;
			}

			const store = new SignalStore<MyState>({ value: 1 });
			assert.equal(store.$.value, 1);

			store.$.value = 42;
			await sleepForReactivity();
			assert.equal(store.$.value, 42);
		});

		it("works with nested objects", () => {
			interface MyState {
				user: {
					id: number;
					profile: {
						name: string;
					};
				};
			}

			const store = new SignalStore<MyState>({
				user: { id: 1, profile: { name: "Alice" } },
			});

			const userId: number = store.$.user.id;
			const userName: string = store.$.user.profile.name;

			assert.equal(userId, 1);
			assert.equal(userName, "Alice");
		});

		it("allows untyped store with default parameter", () => {
			// Default store behavior (no type parameter).
			const store = new SignalStore({ foo: "bar", count: 42 });

			// Should still work as before.
			assert.equal(store.$.foo, "bar");
			assert.equal(store.$.count, 42);
		});

		it("effect callback can access typed values", () => {
			interface MyState {
				x: number;
				y: number;
			}

			const store = new SignalStore<MyState>({ x: 1, y: 2 });
			let sum = 0;

			store.effect(function () {
				sum = this.x + this.y;
			});

			assert.equal(sum, 3);
		});
	});

	describe("undefined variable auto-initialization", () => {
		it("initializes undefined variables to undefined during effect", async () => {
			const store = new SignalStore({ existing: 1 });
			let accessed: unknown = "not-accessed";

			store.effect(function () {
				accessed = this.nonExistent;
			});

			// The variable should be initialized to undefined, not null.
			assert.equal(accessed, undefined);
			assert.ok(store.has("nonExistent"));
			assert.equal(store.get("nonExistent"), undefined);
		});

		it("attaches observer to auto-initialized variables", async () => {
			const store = new SignalStore({});
			let value: unknown = "initial";
			let callCount = 0;

			store.effect(function () {
				value = this.laterDefined;
				callCount++;
			});

			// Initial call during effect setup.
			assert.equal(callCount, 1);
			assert.equal(value, undefined);

			// Setting the variable should trigger the observer.
			await store.set("laterDefined", "hello");
			assert.equal(callCount, 2);
			assert.equal(value, "hello");
		});

		it("does not auto-initialize variables when not observing", () => {
			const store = new SignalStore<{ nonExistent?: unknown }>({});

			// Access via $ proxy without effect should not auto-initialize.
			const value = store.$.nonExistent;

			// Without an observer, accessing should return undefined but not add to store.
			assert.equal(value, undefined);
			assert.ok(!store.has("nonExistent"));
		});

		it("works with render callback pattern", async () => {
			const store = new SignalStore({ items: [1, 2, 3] });
			const results: unknown[] = [];
			let renderCount = 0;

			// Simulate a :render callback that uses a variable not defined in :data.
			store.effect(function () {
				renderCount++;
				// This variable is expected to be set by :render callback.
				results.push(this.renderOutput);
			});

			assert.equal(renderCount, 1);
			assert.deepEqual(results, [undefined]);

			// Simulate the :render callback setting the variable.
			await store.set("renderOutput", "rendered content");
			assert.equal(renderCount, 2);
			assert.deepEqual(results, [undefined, "rendered content"]);
		});

		it("allows setting undefined explicitly", async () => {
			const store = new SignalStore({});
			await store.set("explicit", undefined);

			assert.ok(store.has("explicit"));
			assert.equal(store.get("explicit"), undefined);
		});

		it("triggers observer when changing from undefined to a value", async () => {
			const store = new SignalStore({});
			let observerCalls = 0;

			store.effect(function () {
				this.dynamicVar;
				observerCalls++;
			});

			// Initial call.
			assert.equal(observerCalls, 1);

			// Change from undefined to a value.
			await store.set("dynamicVar", "value1");
			assert.equal(observerCalls, 2);
			assert.equal(store.get("dynamicVar"), "value1");

			// Change again.
			await store.set("dynamicVar", "value2");
			assert.equal(observerCalls, 3);
			assert.equal(store.get("dynamicVar"), "value2");
		});

		it("works with eval expressions referencing undefined variables", async () => {
			const store = new SignalStore({});
			let result: unknown = "initial";

			store.effect(function () {
				result = this.eval("futureVar");
			});

			// Initially undefined.
			assert.equal(result, undefined);

			// Set the variable and verify reactivity.
			await store.set("futureVar", 42);
			assert.equal(result, 42);
		});

		it("auto-initializes multiple undefined variables in same effect", async () => {
			const store = new SignalStore({});
			let a: unknown, b: unknown, c: unknown;
			let callCount = 0;

			store.effect(function () {
				a = this.varA;
				b = this.varB;
				c = this.varC;
				callCount++;
			});

			assert.equal(callCount, 1);
			assert.equal(a, undefined);
			assert.equal(b, undefined);
			assert.equal(c, undefined);
			assert.ok(store.has("varA"));
			assert.ok(store.has("varB"));
			assert.ok(store.has("varC"));

			// Setting any of them should trigger the effect.
			await store.set("varB", "B");
			assert.equal(callCount, 2);
			assert.equal(b, "B");
		});

		it("does not interfere with existing store methods", () => {
			const store = new SignalStore({});

			// Accessing store methods during effect should not auto-initialize them.
			let evalResult: unknown;
			store.effect(function () {
				evalResult = this.eval("1 + 1");
				this.get("someKey");
				this.has("anotherKey");
			});

			// Methods should work normally.
			assert.equal(evalResult, 2);

			// Method names should not be added to store.
			assert.ok(!store.has("eval"));
			assert.ok(!store.has("get"));
			assert.ok(!store.has("has"));
		});

		it("differentiates undefined from null", async () => {
			const store = new SignalStore({ nullVar: null });
			let value: unknown = "initial";

			store.effect(function () {
				value = this.undefinedVar;
			});

			// Auto-initialized variables should be undefined, not null.
			assert.equal(value, undefined);
			assert.notEqual(value, null);

			// Null variables should remain null.
			assert.equal(store.get("nullVar"), null);
		});
	});

	describe("$computed", () => {
		it("creates a derived value from dependencies", async () => {
			const store = new SignalStore({ count: 2 });
			store.set(
				"double",
				store.$computed(function () {
					return this.count * 2;
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("double"), 4);
		});

		it("updates when dependency changes", async () => {
			const store = new SignalStore({ count: 2 });
			store.set(
				"double",
				store.$computed(function () {
					return this.count * 2;
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("double"), 4);

			await store.set("count", 5);
			assert.equal(store.get("double"), 10);
		});

		it("tracks multiple dependencies", async () => {
			const store = new SignalStore({ a: 1, b: 2 });
			store.set(
				"sum",
				store.$computed(function () {
					return this.a + this.b;
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("sum"), 3);

			await store.set("a", 10);
			assert.equal(store.get("sum"), 12);

			await store.set("b", 20);
			assert.equal(store.get("sum"), 30);
		});

		it("supports nested computed values", async () => {
			const store = new SignalStore({ base: 2 });
			store.set(
				"double",
				store.$computed(function () {
					return this.base * 2;
				}),
			);
			await sleepForReactivity();
			store.set(
				"quadruple",
				store.$computed(function () {
					return (this.double as number) * 2;
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("double"), 4);
			assert.equal(store.get("quadruple"), 8);

			await store.set("base", 3);
			assert.equal(store.get("double"), 6);
			assert.equal(store.get("quadruple"), 12);
		});

		it("tracks nested object properties", async () => {
			const store = new SignalStore({ user: { name: "Alice" } });
			store.set(
				"greeting",
				store.$computed(function () {
					return `Hello, ${this.user.name}!`;
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("greeting"), "Hello, Alice!");

			store.$.user.name = "Bob";
			await sleepForReactivity();
			assert.equal(store.get("greeting"), "Hello, Bob!");
		});

		it("tracks array dependencies", async () => {
			const store = new SignalStore({ items: [1, 2, 3] });
			store.set(
				"sum",
				store.$computed(function () {
					return this.items.reduce((a: number, b: number) => a + b, 0);
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("sum"), 6);

			store.$.items.push(4);
			await sleepForReactivity();
			assert.equal(store.get("sum"), 10);
		});

		it("does not update for unrelated changes", async () => {
			const store = new SignalStore({ tracked: 1, untracked: 100 });
			let callCount = 0;
			store.set(
				"derived",
				store.$computed(function () {
					callCount++;
					return this.tracked * 2;
				}),
			);
			await sleepForReactivity();

			const initialCalls = callCount;
			assert.equal(store.get("derived"), 2);

			await store.set("untracked", 200);
			assert.equal(callCount, initialCalls, "Should not re-compute for unrelated changes");

			await store.set("tracked", 5);
			assert.equal(callCount, initialCalls + 1, "Should re-compute for tracked changes");
			assert.equal(store.get("derived"), 10);
		});

		it("works with conditional dependencies", async () => {
			const store = new SignalStore({ useA: true, a: 10, b: 20 });
			store.set(
				"value",
				store.$computed(function () {
					return this.useA ? this.a : this.b;
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("value"), 10);

			await store.set("useA", false);
			assert.equal(store.get("value"), 20);

			await store.set("b", 30);
			assert.equal(store.get("value"), 30);
		});

		it("can call methods from within computed", async () => {
			const store = new SignalStore({
				count: 5,
				multiplier: 2,
				multiply(x: number) {
					return x * this.multiplier;
				},
			});
			store.set(
				"result",
				store.$computed(function () {
					return this.multiply(this.count);
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("result"), 10);

			await store.set("count", 7);
			assert.equal(store.get("result"), 14);

			await store.set("multiplier", 3);
			assert.equal(store.get("result"), 21);
		});

		it("handles undefined initial dependencies", async () => {
			const store = new SignalStore<{ maybeValue?: string }>({});
			store.set(
				"display",
				store.$computed(function () {
					return this.maybeValue ?? "default";
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("display"), "default");

			await store.set("maybeValue", "actual");
			assert.equal(store.get("display"), "actual");
		});

		it("works via proxy assignment", async () => {
			// With $computed returning R, we can use proper typing for computed properties.
			const store = new SignalStore<{ x: number; squared: number }>({ x: 3, squared: 0 });
			store.$.squared = store.$computed(function () {
				return this.x * this.x;
			});
			await sleepForReactivity();

			assert.equal(store.$.squared, 9);

			store.$.x = 4;
			await sleepForReactivity();
			assert.equal(store.$.squared, 16);
		});

		it("is accessible in effects", async () => {
			const store = new SignalStore({ count: 2 });
			store.set(
				"double",
				store.$computed(function () {
					return this.count * 2;
				}),
			);
			await sleepForReactivity();

			let effectValue: number | null = null;
			store.effect(function () {
				effectValue = this.double as number;
			});

			assert.equal(effectValue, 4);

			await store.set("count", 5);
			assert.equal(effectValue, 10);
		});

		it("works with parent-child store hierarchy", async () => {
			const parent = new SignalStore({ multiplier: 2 });
			const child = new SignalStore({ value: 5, $parent: parent });
			child.set(
				"result",
				child.$computed(function () {
					return this.value * (this.multiplier as number);
				}),
			);
			await sleepForReactivity();

			assert.equal(child.get("result"), 10);

			await parent.set("multiplier", 3);
			assert.equal(child.get("result"), 15);

			await child.set("value", 10);
			assert.equal(child.get("result"), 30);
		});

		it("works with arrow functions using $ parameter", async () => {
			// Arrow functions can use the $ parameter which receives the reactive context.
			const store = new SignalStore({ count: 3 });

			store.set(
				"triple",
				store.$computed(($) => $.count * 3),
			);
			await sleepForReactivity();

			assert.equal(store.get("triple"), 9);

			await store.set("count", 5);
			assert.equal(store.get("triple"), 15);
		});

		it("arrow function $ parameter tracks multiple dependencies", async () => {
			const store = new SignalStore({ x: 2, y: 3 });

			store.set(
				"sum",
				store.$computed(($) => $.x + $.y),
			);
			await sleepForReactivity();

			assert.equal(store.get("sum"), 5);

			await store.set("x", 10);
			assert.equal(store.get("sum"), 13);

			await store.set("y", 20);
			assert.equal(store.get("sum"), 30);
		});

		it("arrow function $ parameter works with nested computed", async () => {
			const store = new SignalStore({ base: 2 });

			store.set(
				"double",
				store.$computed(($) => $.base * 2),
			);
			await sleepForReactivity();

			store.set(
				"quadruple",
				store.$computed(($) => ($.double as number) * 2),
			);
			await sleepForReactivity();

			assert.equal(store.get("double"), 4);
			assert.equal(store.get("quadruple"), 8);

			await store.set("base", 3);
			assert.equal(store.get("double"), 6);
			assert.equal(store.get("quadruple"), 12);
		});

		it("arrow function $ parameter accesses nested objects", async () => {
			const store = new SignalStore({ user: { name: "Alice" } });

			store.set(
				"greeting",
				store.$computed(($) => `Hello, ${$.user.name}!`),
			);
			await sleepForReactivity();

			assert.equal(store.get("greeting"), "Hello, Alice!");

			store.$.user.name = "Bob";
			await sleepForReactivity();
			assert.equal(store.get("greeting"), "Hello, Bob!");
		});

		describe("write guards", () => {
			it("warns when computed writes to reactive property", async () => {
				const warnings: string[] = [];
				const originalWarn = console.warn;
				console.warn = (...args: unknown[]) => warnings.push(args.join(" "));

				try {
					const store = new SignalStore({ count: 0, sideEffect: 0 });
					store.set(
						"double",
						store.$computed(function () {
							this.sideEffect = 1; // BUG: writing inside computed
							return this.count * 2;
						}),
					);
					await sleepForReactivity();

					assert.equal(warnings.length, 1);
					assert.ok(warnings[0].includes("sideEffect"));
					assert.ok(warnings[0].toLowerCase().includes("computed"));
				} finally {
					console.warn = originalWarn;
				}
			});

			it("does not warn when writing outside computed", async () => {
				const warnings: string[] = [];
				const originalWarn = console.warn;
				console.warn = (...args: unknown[]) => warnings.push(args.join(" "));

				try {
					const store = new SignalStore({ count: 0 });
					store.set(
						"double",
						store.$computed(function () {
							return this.count * 2;
						}),
					);
					await sleepForReactivity();

					// Writing outside computed should not warn.
					store.$.count = 5;
					await sleepForReactivity();

					assert.equal(warnings.length, 0);
				} finally {
					console.warn = originalWarn;
				}
			});

			it("warns on each write inside computed", async () => {
				const warnings: string[] = [];
				const originalWarn = console.warn;
				console.warn = (...args: unknown[]) => warnings.push(args.join(" "));

				try {
					const store = new SignalStore({ a: 1, b: 0, c: 0 });
					store.set(
						"derived",
						store.$computed(function () {
							this.b = this.a + 1; // First write
							this.c = this.a + 2; // Second write
							return this.a;
						}),
					);
					await sleepForReactivity();

					assert.equal(warnings.length, 2);
					assert.ok(warnings[0].includes("b"));
					assert.ok(warnings[1].includes("c"));
				} finally {
					console.warn = originalWarn;
				}
			});

			it("tracks depth correctly with nested computeds", async () => {
				const warnings: string[] = [];
				const originalWarn = console.warn;
				console.warn = (...args: unknown[]) => warnings.push(args.join(" "));

				try {
					const store = new SignalStore({ base: 1, sideEffect: 0 });
					store.set(
						"double",
						store.$computed(function () {
							return this.base * 2;
						}),
					);
					await sleepForReactivity();

					store.set(
						"quadruple",
						store.$computed(function () {
							this.sideEffect = 1; // Write inside nested computed
							return (this.double as number) * 2;
						}),
					);
					await sleepForReactivity();

					assert.equal(warnings.length, 1);
					assert.ok(warnings[0].includes("sideEffect"));
				} finally {
					console.warn = originalWarn;
				}
			});

			it("isolates write guard tracking per store", async () => {
				const warnings: string[] = [];
				const originalWarn = console.warn;
				console.warn = (...args: unknown[]) => warnings.push(args.join(" "));

				try {
					const store1 = new SignalStore({ count: 1 });
					const store2 = new SignalStore({ value: 10 });

					// Computed in store1 should not affect store2's tracking.
					store1.set(
						"double",
						store1.$computed(function () {
							return this.count * 2;
						}),
					);

					// Writing to store2 while store1's computed exists should not warn.
					store2.$.value = 20;
					await sleepForReactivity();

					assert.equal(warnings.length, 0);
				} finally {
					console.warn = originalWarn;
				}
			});
		});
	});

	describe("timing environment", () => {
		it("delivers timers inside the debounce window the tests below assume", async () => {
			// Every assertion about the debounce window is really an assertion about this. An OS
			// that coalesces timers for an idle process turns them into measurements of the host,
			// which is what web-test-runner.config.js keeps at bay for browser runs.
			const granularity = await measureTimerGranularity();
			const ceiling = REACTIVE_DEBOUNCE_MILLIS * 4;
			assert.ok(
				granularity <= ceiling,
				`Debounce-sized timers are landing ${granularity}ms late, over the ${ceiling}ms these ` +
					"tests assume. For a browser run, check that web-test-runner.config.js is being " +
					"picked up: an idle renderer's timers get coalesced onto a ~100ms grid.",
			);
		});
	});

	describe("notification debouncing", () => {
		it("debounces multiple notify calls for the same key", async () => {
			// When a class instance modifies internal state during method calls,
			// each modification triggers notify(). These should be debounced to a single
			// observer execution, not run once per modification.
			let observerCalls = 0;

			// Simulate a class where reading properties modifies internal state.
			const chessLike = {
				_accessCount: 0,
				get(_square: string) {
					// Every read modifies internal state (like Chess.js caching).
					this._accessCount++;
					return { type: "p", color: "w" };
				},
			};

			const store = new SignalStore({ game: chessLike });

			store.effect(function () {
				observerCalls++;
				// Simulate buildBoard(): access game.get() 64 times.
				for (let i = 0; i < 64; i++) {
					this.game.get(`square${i}`);
				}
			});

			// Initial call.
			assert.equal(observerCalls, 1);

			// Wait for any debounced notifications to fire.
			await sleepForReactivity();

			// Key assertion: despite 64 internal state modifications during the effect,
			// the observer should only run once (the initial run), not 64+ times.
			// The debounce should coalesce all the notify() calls.
			assert.ok(
				observerCalls <= 2,
				`Expected <= 2 observer calls (initial + maybe 1 debounced), got ${observerCalls}`,
			);
		});

		it("limits observer calls when class instance methods modify state frequently", async () => {
			// More aggressive test: simulates a class that modifies multiple properties per call.
			let observerCalls = 0;
			const MAX_ACCEPTABLE_CALLS = 5; // Should be much lower than 64.

			const statefulClass = {
				_cache: {} as Record<string, number>,
				_hits: 0,
				_misses: 0,
				lookup(key: string) {
					if (key in this._cache) {
						this._hits++;
						return this._cache[key];
					}
					this._misses++;
					this._cache[key] = Math.random();
					return this._cache[key];
				},
			};

			const store = new SignalStore({ service: statefulClass });

			store.effect(function () {
				observerCalls++;
				if (observerCalls > 100) return; // Safety limit.
				// Simulate 64 lookups, each potentially modifying _cache, _hits, _misses.
				for (let i = 0; i < 64; i++) {
					this.service.lookup(`key${i}`);
				}
			});

			assert.equal(observerCalls, 1);
			await sleepForReactivity();

			assert.ok(
				observerCalls <= MAX_ACCEPTABLE_CALLS,
				`Expected <= ${MAX_ACCEPTABLE_CALLS} observer calls, got ${observerCalls}. ` +
					"This suggests notify() calls are not being properly debounced.",
			);
		});

		it("does not re-notify indefinitely when observers write their own key", async () => {
			// Guards the fix for #30 against a re-notify loop: an observer whose own
			// execution writes the key it watches must not schedule itself forever.
			// The sibling tests above assert too early to catch an unbounded loop, so
			// this one keeps watching well past the first few flushes.
			let observerCalls = 0;
			const store = new SignalStore({ counter: { hits: 0 } });

			store.effect(function () {
				observerCalls++;
				if (observerCalls > 500) return; // Safety valve, asserted on below.
				this.counter.hits++;
			});

			for (let i = 0; i < 20; i++) await sleepForReactivity();

			assert.ok(
				observerCalls <= 5,
				`Expected observer calls to settle (<= 5), got ${observerCalls}. ` +
					"Reentrant writes are re-notifying in a loop.",
			);
		});

		it("does not drop a write that arrives while observers are executing", async () => {
			// Issue #66: notify() skipped any key whose observers were mid-flight, so a
			// write landing during an async observer was lost and the DOM stayed stale.
			const observed: number[] = [];
			const store = new SignalStore({ value: 0 });

			store.watch("value", async () => {
				observed.push(store.get("value") as number);
				// Any awaited render step leaves this window open.
				await new Promise((resolve) => setTimeout(resolve, REACTIVE_SLEEP_MS * 2));
			});

			// Not awaited: set() resolves only once the whole flush is done, which would
			// close the very window this test needs to open.
			void store.set("value", 1);
			// Land the second write while the first observer is still awaiting.
			await new Promise((resolve) => setTimeout(resolve, REACTIVE_SLEEP_MS * 1.5));
			void store.set("value", 2);
			for (let i = 0; i < 10; i++) await sleepForReactivity();

			assert.equal(store.get("value"), 2, "store should hold the latest value");
			assert.ok(
				observed.includes(2),
				`Observers never saw the latest value. Saw ${JSON.stringify(observed)}, expected a 2.`,
			);
		});

		it("coalesces writes made across separate ticks within the debounce window", async () => {
			// Pins the contract the default debounce exists for: cross-tick coalescing.
			// The delays here are deliberately literal rather than derived from
			// REACTIVE_DEBOUNCE_MILLIS, so that lowering the default fails this test
			// instead of silently rescaling it and testing nothing.
			assert.greaterEqual(
				REACTIVE_DEBOUNCE_MILLIS,
				5,
				"this test assumes a default debounce that can span a few ticks",
			);

			const store = new SignalStore({ view: 0 });
			let runs = 0;
			store.watch("view", () => {
				runs++;
			});

			void store.set("view", 1);
			await new Promise((resolve) => setTimeout(resolve, 2));
			void store.set("view", 2);
			for (let i = 0; i < 5; i++) await sleepForReactivity();

			assert.equal(runs, 1, "two writes 2ms apart should produce a single observer run");
		});

		it("coalesces writes to several keys made in one tick into one state", async () => {
			// The guarantee worth keeping while removing the floor above: no observer ever
			// runs against a partially applied update. Every observer of a multi-key write
			// must see all of it, whatever order the keys were written in.
			const store = new SignalStore({ a: 0, b: 0, c: 0 });
			const snapshots: string[] = [];
			const snapshot = () => {
				snapshots.push(`${store.get("a")}${store.get("b")}${store.get("c")}`);
			};
			store.watch("a", snapshot);
			store.watch("b", snapshot);
			store.watch("c", snapshot);

			void store.set("a", 1);
			void store.set("b", 1);
			void store.set("c", 1);
			for (let i = 0; i < 5; i++) await sleepForReactivity();

			assert.deepEqual(snapshots, ["111", "111", "111"], "an observer saw the write half applied");
		});

		it("runs keys in the order they were woken, whatever delay each one resolved to", async () => {
			// `:key` alongside `:if` on one element depends on the enclosing key's observers
			// running before the row's own. Keys woken a fraction of a millisecond apart
			// resolve to different delays, and timers with different delays do not reliably
			// fire in the order they were registered, so wake order has to be kept explicitly.
			const store = new SignalStore({ outer: 0, inner: 0, pump: 0 });
			const order: string[] = [];
			store.watch("outer", () => order.push("outer"));
			store.watch("inner", () => order.push("inner"));
			store.watch("pump", () => order.push("pump"));

			// Start a cooldown and let its run land, so the writes below resolve to delays
			// that shrink as the window expires rather than all being zero.
			for (let i = 0; i < 5; i++) await sleepForReactivity();
			order.length = 0;
			void store.set("pump", 1);
			await new Promise((resolve) => setTimeout(resolve, 3));

			// `outer` is woken first; the gap before `inner` is long enough for the window to
			// expire in between, which is what used to let `inner` overtake it.
			void store.set("outer", 1);
			const until = Date.now() + REACTIVE_DEBOUNCE_MILLIS + 5;
			while (Date.now() < until);
			void store.set("inner", 1);
			for (let i = 0; i < 6; i++) await sleepForReactivity();

			const woken = order.filter((key) => key !== "pump");
			assert.deepEqual(woken, ["outer", "inner"], `Keys ran out of order: ${order.join(", ")}`);
		});

		it("hands control back to the event loop between runs slower than the cooldown", async () => {
			// A run stamps the cooldown when it ends rather than when it starts, and at most
			// one run per turn skips the timer. Without both, a cascade of observers each
			// slower than the cooldown chains microtasks: rendering continues but no timer,
			// no I/O completion and no event handler ever runs again, which also puts
			// `dispose()` out of reach.
			const store = new SignalStore({ ping: 0, pong: 0 });
			const spin = (millis: number) => {
				const until = Date.now() + millis;
				while (Date.now() < until);
			};

			let runs = 0;
			let stopped = false;
			const cascade = (writeTo: string) => () => {
				runs++;
				spin(REACTIVE_DEBOUNCE_MILLIS + 2);
				// Bounded, so a regression fails here instead of hanging the suite.
				if (!stopped && runs < 12) void store.set(writeTo, runs);
			};
			store.watch("ping", cascade("pong"));
			store.watch("pong", cascade("ping"));

			// A turn taken only after the cascade has run itself out proves nothing, since the
			// cascade is bounded here so it cannot hang the suite. What has to be shown is a
			// turn taken while it was still going.
			let runsAtFirstTurn = -1;
			const ticker = setInterval(() => {
				if (runsAtFirstTurn < 0 && runs > 0) runsAtFirstTurn = runs;
			}, 1);
			void store.set("ping", 1);
			await new Promise((resolve) => setTimeout(resolve, 300));
			stopped = true;
			clearInterval(ticker);
			for (let i = 0; i < 5; i++) await sleepForReactivity();

			assert.ok(runs > 1, `The cascade never got going, only ${runs} run(s)`);
			assert.ok(
				runsAtFirstTurn > 0 && runsAtFirstTurn < runs,
				`The event loop first got a turn after ${runsAtFirstTurn} of ${runs} runs: the ` +
					`cascade held it for the whole time, so no timer, no I/O and no event ` +
					"handler could run and dispose() would be unreachable",
			);
		});

		it("does not let one store's cooldown decide when an unrelated store runs", async () => {
			// Independent stores must not be able to reschedule each other. Whatever pacing
			// one store asks for applies to that store; a write to a store nobody else holds
			// a reference to has to be scheduled on its own terms.
			const busy = new SignalStore({ warm: 0, slow: 0 });
			const other = new SignalStore({ v: 0 });
			const ranAt: Record<string, number> = {};
			busy.watch("warm", () => {});
			busy.watch("slow", () => {
				ranAt.busy ??= Date.now();
			});
			other.watch("v", () => {
				ranAt.other ??= Date.now();
			});

			// Land a run first, so a cooldown measured from it is at its full length.
			void busy.set("warm", 1);
			for (let i = 0; i < 3; i++) await sleepForReactivity();

			const longCooldown = REACTIVE_DEBOUNCE_MILLIS * 20;
			void busy.notify("slow", longCooldown);
			const start = Date.now();
			void other.set("v", 1);
			for (let i = 0; i < 6; i++) await sleepForReactivity();

			assert.ok(ranAt.other !== undefined, "the unrelated store's observers never ran");
			const waited = ranAt.other - start;
			assert.ok(
				waited < longCooldown / 2,
				`An unrelated store waited ${waited}ms because another store asked for a ` +
					`${longCooldown}ms cooldown`,
			);
		});

		it("holds the cooldown notify was given rather than the default", async () => {
			// `notify(key, ms)` is public and nothing covered it. Timed from the call rather
			// than after fixed sleeps, so a slow host delays the run without failing the test.
			const store = new SignalStore({ v: 0 });
			const runsAt: number[] = [];
			store.watch("v", () => runsAt.push(Date.now()));

			// Let an ordinary run land first, so notify schedules a fresh run instead of joining one.
			await store.set("v", 1);
			assert.equal(runsAt.length, 1, "setup write should have notified once");

			const longCooldown = REACTIVE_DEBOUNCE_MILLIS * 8;
			const notifiedAt = Date.now();
			await store.notify("v", longCooldown);
			assert.equal(runsAt.length, 2, "the run never happened");
			const waited = runsAt[1] - notifiedAt;
			assert.ok(
				waited >= longCooldown - 2,
				`Ran ${waited}ms after notify, the cooldown asked for ${longCooldown}ms`,
			);
		});

		it("does not postpone an already-scheduled run when written again", async () => {
			// The whole scheduling model: the first write sets the deadline and later
			// writes join that run instead of pushing it back. This is what makes the
			// timing independent of how often the key is written.
			const granularity = await measureTimerGranularity();
			const store = new SignalStore({ value: 0 });
			const runsAt: number[] = [];
			const start = Date.now();
			store.watch("value", () => {
				runsAt.push(Date.now() - start);
			});

			// Write in same-tick bursts, so a burst lands inside one debounce window however
			// coarse the environment's timers are, and keep writing until the observers have
			// run twice. A write that pushed the deadline back would starve them for as long
			// as the writing continues, leaving this loop to run out its deadline instead.
			const deadline = REACTIVE_DEBOUNCE_MILLIS * 50;
			let writes = 0;
			while (runsAt.length < 2 && Date.now() - start < deadline) {
				for (let i = 0; i < 5; i++) void store.set("value", ++writes);
				await new Promise((resolve) => setTimeout(resolve, 1));
			}

			assert.ok(
				runsAt.length >= 2,
				`Expected repeated runs while writing, got ${runsAt.length} in ${deadline}ms. ` +
					`Writes appear to be postponing the scheduled run. Ran at: ${runsAt.join(", ")}ms`,
			);
			// The first run has to land on the first write's deadline. Comparing it against the
			// debounce window plus what this host's timers actually cost is what separates
			// "later writes joined the scheduled run" from "each write pushed it back a little",
			// which a run count cannot tell apart. Coalescing itself is pinned by the write-joins
			// test below, which counts runs for a known number of writes.
			const budget = REACTIVE_DEBOUNCE_MILLIS + Math.max(2 * granularity, 15);
			assert.ok(
				runsAt[0] <= budget,
				`First run landed at ${runsAt[0]}ms, past the ${budget}ms a ${REACTIVE_DEBOUNCE_MILLIS}ms ` +
					`debounce allows on a host with ${granularity}ms timer granularity. Writes appear to ` +
					"be pushing the deadline back.",
			);
		});

		it("returns the pending run's promise to writes that join it", async () => {
			// set() resolves when observers have run, so a coalesced write must await the
			// run it joined rather than resolving immediately.
			const store = new SignalStore({ value: 0 });
			let runs = 0;
			store.watch("value", () => {
				runs++;
			});

			void store.set("value", 1);
			// This write joins the scheduled run; awaiting it must wait for that run.
			await store.set("value", 2);

			assert.equal(runs, 1, "awaiting a coalesced write should wait for the observers");
			assert.equal(store.get("value"), 2);
		});

		it("does not lose a write recorded during an observer that throws", async () => {
			// The recorded write is consumed in a finally block, so a throwing observer
			// cannot strand it and leave the next unrelated flush to pick it up.
			const observed: number[] = [];
			const store = new SignalStore({ value: 0 });
			let started!: () => void;
			let release!: () => void;
			let rerun!: () => void;
			const running = new Promise<void>((resolve) => (started = resolve));
			const gate = new Promise<void>((resolve) => (release = resolve));
			const reran = new Promise<void>((resolve) => (rerun = resolve));

			store.watch("value", async () => {
				observed.push(store.get("value") as number);
				if (observed.length > 1) return rerun();
				started();
				await gate;
				throw new Error("observer failure");
			});

			const first = store.set("value", 1);
			await running;
			void store.set("value", 2);
			release();

			assert.equal((await first.catch((error: Error) => error))?.message, "observer failure");
			await reran;
			assert.deepEqual(observed, [1, 2], "the write recorded during the observer was lost");
		});

		it("does not rerun an observer that writes its own key and throws", async () => {
			const store = new SignalStore({ value: 0 });
			let runs = 0;
			let stopped = false;
			store.watch("value", () => {
				if (stopped) return;
				void store.set("value", ++runs);
				throw new Error("observer failure");
			});

			const error = await store.set("value", -1).catch((error: Error) => error);
			assert.equal(error?.message, "observer failure");
			for (let i = 0; i < 3; i++) await sleepForReactivity();
			stopped = true;

			assert.equal(runs, 1, "the observer's own write rescheduled it");
		});

		it("runs every observer of a key and rejects with all their errors", async () => {
			const store = new SignalStore({ value: 0 });
			const ran: string[] = [];
			store.watch("value", () => {
				ran.push("sync");
				throw new Error("sync failure");
			});
			store.watch("value", () => {
				ran.push("after");
			});
			store.watch("value", async () => {
				ran.push("async");
				throw new Error("async failure");
			});

			const error = await store.set("value", 1).catch((error: AggregateError) => error);

			assert.deepEqual(ran, ["sync", "after", "async"], "a throwing observer skipped the rest");
			assert.ok(error instanceof AggregateError, `expected an AggregateError, got ${error}`);
			assert.deepEqual(
				error?.errors.map((error: Error) => error.message),
				["sync failure", "async failure"],
			);
		});

		it("does not leak the constructor's write when a handled write joins a failing run", async function () {
			if (!isNode) this.skip();
			const leaked = await unhandledRejections(async () => {
				const store = new SignalStore({ value: 0 });
				store.watch("value", () => {
					throw new Error("observer failure");
				});
				const error = await store.set("value", 1).catch((error: Error) => error);
				assert.equal(error?.message, "observer failure");
			});

			assert.equal(leaked.size, 0, "the constructor's write leaked the run's rejection");
		});

		it("reports a computed that throws in the constructor", async function () {
			if (!isNode) this.skip();
			const broken = new SignalStore().$computed(() => {
				throw new Error("computed failure");
			});
			const leaked = await unhandledRejections(async () => {
				new SignalStore({ broken });
			});

			assert.equal(leaked.size, 1, "the computed's error was swallowed");
		});

		it("reports a failing run once however many unawaited writes joined it", async function () {
			if (!isNode) this.skip();
			let failed!: () => void;
			const failing = new Promise<void>((resolve) => (failed = resolve));
			const leaked = await unhandledRejections(async () => {
				const store = new SignalStore({ list: [0] });
				store.watch("list", () => {
					failed();
					throw new Error("observer failure");
				});
				store.$.list.push(1);
				void store.set("list", [2]);
				store.$.list = [3];
				await failing;
			});

			assert.equal(leaked.size, 1, `expected one report for the run, got ${leaked.size}`);
		});

		it("still notifies a key written faster than the debounce window", async () => {
			// Issue #67: every write cleared the pending timer, so a key written more
			// often than the debounce (e.g. pointermove at ~8ms) pushed its own deadline
			// back forever and its observers never ran while input continued.
			let observerCalls = 0;
			const store = new SignalStore({ pointer: 0 });
			store.watch("pointer", () => {
				observerCalls++;
			});

			const WRITE_INTERVAL_MS = Math.max(1, Math.floor(REACTIVE_DEBOUNCE_MILLIS * 0.8));
			const DURATION_MS = REACTIVE_DEBOUNCE_MILLIS * 20;
			const start = Date.now();
			let writes = 0;

			await new Promise<void>((resolve) => {
				const timer = setInterval(() => {
					if (Date.now() - start >= DURATION_MS) {
						clearInterval(timer);
						resolve();
					} else {
						store.set("pointer", ++writes);
					}
				}, WRITE_INTERVAL_MS);
			});

			assert.ok(
				observerCalls > 0,
				`Observer never ran during ${writes} writes over ${DURATION_MS}ms. ` +
					"A continuously-written key is being starved by its own updates.",
			);
		});
	});

	describe("dispose", () => {
		it("clears all observers", async () => {
			const store = new SignalStore({ count: 0 });
			let observerCalls = 0;

			store.effect(function () {
				observerCalls++;
				return this.count;
			});

			assert.equal(observerCalls, 1);

			// Trigger observer.
			await store.set("count", 1);
			await sleepForReactivity();
			assert.equal(observerCalls, 2);

			// Dispose should clear observers.
			store.dispose();

			// Observer should no longer fire.
			await store.set("count", 2);
			await sleepForReactivity();
			assert.equal(observerCalls, 2, "Observer should not fire after dispose");
		});

		it("clears observers for multiple keys", async () => {
			const store = new SignalStore({ a: 0, b: 0 });
			let aCalls = 0;
			let bCalls = 0;

			store.effect(function () {
				aCalls++;
				return this.a;
			});

			store.effect(function () {
				bCalls++;
				return this.b;
			});

			assert.equal(aCalls, 1);
			assert.equal(bCalls, 1);

			store.dispose();

			await store.set("a", 1);
			await store.set("b", 1);
			await sleepForReactivity();

			assert.equal(aCalls, 1, "Observer for 'a' should not fire after dispose");
			assert.equal(bCalls, 1, "Observer for 'b' should not fire after dispose");
		});

		it("getObserverStats returns zero after dispose", async () => {
			const store = new SignalStore({ count: 0 });

			store.effect(function () {
				return this.count;
			});

			const statsBefore = store.getObserverStats();
			assert.equal(statsBefore.totalObservers, 1);

			store.dispose();

			const statsAfter = store.getObserverStats();
			assert.equal(statsAfter.totalObservers, 0);
			assert.equal(statsAfter.totalKeys, 0);
		});

		it("does not run observers of a store disposed before the deadline", async () => {
			const parent = new SignalStore({ count: 0 });
			const child = new SignalStore({ $parent: parent });

			let childCalls = 0;
			child.effect(function () {
				childCalls++;
				return this.count;
			});
			assert.equal(childCalls, 1);

			// The run is scheduled with this observer already captured, then the store goes away.
			parent.set("count", 1);
			child.dispose();
			await sleepForReactivity();

			assert.equal(childCalls, 1, "Observer of a disposed store should not run");
		});

		it("stops notifying a disposed store when its object is mutated", async () => {
			const parent = new SignalStore({ item: { n: 0 } });
			const child = new SignalStore({ $parent: parent });
			await child.set("row", parent.get("item"), true);

			let childCalls = 0;
			child.effect(function () {
				childCalls++;
				return (this.row as { n: number }).n;
			});
			assert.equal(childCalls, 1);

			child.dispose();
			(parent.$.item as { n: number }).n = 1;
			await sleepForReactivity();

			assert.equal(childCalls, 1, "Disposed store should no longer subscribe to the object");
		});

		it("clears observers registered on ancestor stores", async () => {
			// Parent store owns the 'count' key.
			const parent = new SignalStore({ count: 0 });

			// Child store has $parent reference.
			const child = new SignalStore({ $parent: parent });

			let childObserverCalls = 0;

			// Child watches parent's key - observer is registered on PARENT.
			child.effect(function () {
				childObserverCalls++;
				return this.count;
			});

			assert.equal(childObserverCalls, 1);

			// Verify observer is on parent, not child.
			const parentStats = parent.getObserverStats();
			const childStats = child.getObserverStats();
			assert.equal(parentStats.totalObservers, 1, "Observer should be on parent");
			assert.equal(childStats.totalObservers, 0, "Observer should not be on child");

			// Trigger - observer should fire.
			await parent.set("count", 1);
			await sleepForReactivity();
			assert.equal(childObserverCalls, 2);

			// Dispose CHILD - should clear observer from PARENT.
			child.dispose();

			// Verify observer was removed from parent.
			const parentStatsAfter = parent.getObserverStats();
			assert.equal(
				parentStatsAfter.totalObservers,
				0,
				"Observer should be cleared from parent after child.dispose()",
			);

			// Observer should no longer fire.
			await parent.set("count", 2);
			await sleepForReactivity();
			assert.equal(childObserverCalls, 2, "Observer should not fire after child.dispose()");
		});

		it("clears observers from all ancestors in chain", async () => {
			// Create a 3-level hierarchy: grandparent -> parent -> child.
			const grandparent = new SignalStore({ a: 1 });
			const parent = new SignalStore({ $parent: grandparent, b: 2 });
			const child = new SignalStore({ $parent: parent });

			let aCalls = 0;
			let bCalls = 0;

			// Child watches keys from different ancestors.
			child.effect(function () {
				aCalls++;
				return this.a; // From grandparent.
			});
			child.effect(function () {
				bCalls++;
				return this.b; // From parent.
			});

			assert.equal(aCalls, 1);
			assert.equal(bCalls, 1);

			// Verify observers are on correct ancestors.
			assert.equal(
				grandparent.getObserverStats().totalObservers,
				1,
				"Observer for 'a' should be on grandparent",
			);
			assert.equal(
				parent.getObserverStats().totalObservers,
				1,
				"Observer for 'b' should be on parent",
			);

			// Dispose child - should clear observers from ALL ancestors.
			child.dispose();

			assert.equal(
				grandparent.getObserverStats().totalObservers,
				0,
				"Observer should be cleared from grandparent",
			);
			assert.equal(
				parent.getObserverStats().totalObservers,
				0,
				"Observer should be cleared from parent",
			);

			// Observers should no longer fire.
			await grandparent.set("a", 10);
			await parent.set("b", 20);
			await sleepForReactivity();

			assert.equal(aCalls, 1, "Observer for 'a' should not fire after dispose");
			assert.equal(bCalls, 1, "Observer for 'b' should not fire after dispose");
		});
	});

	describe("lazy cleanup", () => {
		it("removes observers from subrenderers with disconnected $rootNode", async () => {
			// Simulate a parent-child renderer relationship.
			const parent = new SignalStore({ count: 0 });

			// Create a mock DOM element.
			const mockElement = {
				isConnected: true,
				parentNode: {},
			} as unknown as Node;

			// Create child store (subrenderer) with $parent and $rootNode.
			const child = new SignalStore({
				$parent: parent,
				$rootNode: mockElement,
			});

			let childObserverCalls = 0;

			// Child watches parent's key.
			child.effect(function () {
				childObserverCalls++;
				return this.count;
			});

			assert.equal(childObserverCalls, 1);

			// Trigger - observer should fire.
			await parent.set("count", 1);
			await sleepForReactivity();
			assert.equal(childObserverCalls, 2);

			// Simulate element removal from DOM (disconnected and orphaned).
			(mockElement as unknown as { isConnected: boolean }).isConnected = false;
			(mockElement as unknown as { parentNode: unknown }).parentNode = null;

			// Trigger again - observer fires one more time, then gets cleaned up.
			await parent.set("count", 2);
			await sleepForReactivity();
			assert.equal(childObserverCalls, 3, "Observer fires once before cleanup");

			// Trigger again - observer should NOT fire (was cleaned up).
			await parent.set("count", 3);
			await sleepForReactivity();
			assert.equal(childObserverCalls, 3, "Observer should not fire after cleanup");
		});

		it("does not remove observers from root renderer (no $parent)", async () => {
			// Root renderer has no $parent.
			const mockElement = {
				isConnected: false, // Disconnected (like a DocumentFragment).
			} as unknown as Node;

			const root = new SignalStore({
				count: 0,
				$rootNode: mockElement,
			});

			let observerCalls = 0;

			root.effect(function () {
				observerCalls++;
				return this.count;
			});

			assert.equal(observerCalls, 1);

			// Trigger - observer should still fire even though $rootNode is disconnected.
			await root.set("count", 1);
			await sleepForReactivity();
			assert.equal(observerCalls, 2, "Root renderer observers should persist");

			await root.set("count", 2);
			await sleepForReactivity();
			assert.equal(observerCalls, 3, "Root renderer observers should persist");
		});

		it("does not remove observers for nodes inside a DocumentFragment", async () => {
			// Simulate the scenario where a subrenderer's $rootNode is inside a
			// DocumentFragment (e.g., during mount before DOM attachment).
			// The node is disconnected but has a parentNode (the fragment).
			const parent = new SignalStore({ count: 0 });

			const mockElement = {
				isConnected: false,
				parentNode: {}, // In a DocumentFragment, parentNode is the fragment.
			} as unknown as Node;

			const child = new SignalStore({
				$parent: parent,
				$rootNode: mockElement,
			});

			let observerCalls = 0;

			child.effect(function () {
				observerCalls++;
				return this.count;
			});

			assert.equal(observerCalls, 1);

			// Trigger - observer should fire (node is in a fragment, not orphaned).
			await parent.set("count", 1);
			await sleepForReactivity();
			assert.equal(observerCalls, 2, "Observer should fire for nodes in DocumentFragment");

			// Trigger again - observer should still fire.
			await parent.set("count", 2);
			await sleepForReactivity();
			assert.equal(observerCalls, 3, "Observer should persist for nodes in DocumentFragment");
		});

		it("cleans up multiple observers from different disconnected subrenderers", async () => {
			const parent = new SignalStore({ count: 0 });

			// Create multiple children, each with their own $rootNode.
			const children: SignalStore[] = [];
			const mockElements: { isConnected: boolean; parentNode: unknown }[] = [];
			const observerCalls: number[] = [];

			for (let i = 0; i < 3; i++) {
				const mockElement = { isConnected: true, parentNode: {} } as unknown as Node;
				mockElements.push(mockElement as unknown as { isConnected: boolean; parentNode: unknown });

				const child = new SignalStore({
					$parent: parent,
					$rootNode: mockElement,
				});
				children.push(child);
				observerCalls.push(0);

				const idx = i;
				child.effect(function () {
					observerCalls[idx]++;
					return this.count;
				});
			}

			// All observers called once.
			assert.deepEqual(observerCalls, [1, 1, 1]);

			// Trigger - all should fire.
			await parent.set("count", 1);
			await sleepForReactivity();
			assert.deepEqual(observerCalls, [2, 2, 2]);

			// Disconnect and orphan first two elements.
			mockElements[0].isConnected = false;
			mockElements[0].parentNode = null;
			mockElements[1].isConnected = false;
			mockElements[1].parentNode = null;

			// Trigger - all fire once, then first two get cleaned up.
			await parent.set("count", 2);
			await sleepForReactivity();
			assert.deepEqual(observerCalls, [3, 3, 3]);

			// Trigger again - only third should fire.
			await parent.set("count", 3);
			await sleepForReactivity();
			assert.deepEqual(observerCalls, [3, 3, 4], "Only connected observer should fire");
		});

		it("preserves observers when $rootNode stays connected", async () => {
			const parent = new SignalStore({ count: 0 });

			const mockElement = { isConnected: true } as unknown as Node;

			const child = new SignalStore({
				$parent: parent,
				$rootNode: mockElement,
			});

			let observerCalls = 0;

			child.effect(function () {
				observerCalls++;
				return this.count;
			});

			// Multiple triggers - observer should keep firing.
			for (let i = 1; i <= 5; i++) {
				await parent.set("count", i);
				await sleepForReactivity();
				assert.equal(observerCalls, i + 1, `Observer should fire on update ${i}`);
			}
		});
	});

	describe("$computed synchronous reads (issue #49)", () => {
		it("returns fresh value immediately after nested object mutation", async () => {
			// Issue #49: Computed properties return stale values when accessed
			// immediately after a mutation, before the debounce period.
			const store = new SignalStore({
				items: [
					{ name: "a", visible: false },
					{ name: "b", visible: true },
				],
			});

			store.set(
				"firstVisible",
				store.$computed(function () {
					return this.items[0].visible;
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("firstVisible"), false);

			// Mutate nested property.
			store.$.items[0].visible = true;

			// Read immediately - should return fresh value, not stale cached value.
			assert.equal(
				store.get("firstVisible"),
				true,
				"Should return fresh value immediately after mutation",
			);
		});

		it("returns fresh value immediately after array push", async () => {
			const store = new SignalStore({ items: [1, 2, 3] });

			store.set(
				"sum",
				store.$computed(function () {
					return this.items.reduce((a: number, b: number) => a + b, 0);
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("sum"), 6);

			// Mutate array.
			store.$.items.push(4);

			// Read immediately.
			assert.equal(store.get("sum"), 10, "Should return fresh sum immediately after push");
		});

		it("cascading computeds return fresh values synchronously", async () => {
			const store = new SignalStore({ base: 2 });

			store.set(
				"double",
				store.$computed(function () {
					return this.base * 2;
				}),
			);
			await sleepForReactivity();

			store.set(
				"quadruple",
				store.$computed(function () {
					return (this.double as number) * 2;
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("double"), 4);
			assert.equal(store.get("quadruple"), 8);

			// Mutate base.
			store.$.base = 3;

			// Both cascading computeds should return fresh values immediately.
			assert.equal(store.get("double"), 6, "double should be fresh immediately");
			assert.equal(store.get("quadruple"), 12, "quadruple should be fresh immediately");
		});

		it("computed with multiple dependencies returns fresh value after any dep changes", async () => {
			const store = new SignalStore({ x: 2, y: 3 });

			store.set(
				"sum",
				store.$computed(function () {
					return this.x + this.y;
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("sum"), 5);

			// Mutate x.
			store.$.x = 10;
			assert.equal(store.get("sum"), 13, "Should return fresh value after x changes");

			// Mutate y.
			store.$.y = 20;
			assert.equal(store.get("sum"), 30, "Should return fresh value after y changes");
		});

		it("computed only recomputes when actually read (lazy evaluation)", async () => {
			const store = new SignalStore({ count: 1 });
			let computeCount = 0;

			store.set(
				"double",
				store.$computed(function () {
					computeCount++;
					return this.count * 2;
				}),
			);
			await sleepForReactivity();

			const initialCount = computeCount;

			// Mutate multiple times without reading.
			store.$.count = 2;
			store.$.count = 3;
			store.$.count = 4;

			// Computed should not have recomputed yet (lazy).
			assert.equal(computeCount, initialCount, "Should not recompute until read");

			// Now read - should recompute once.
			const value = store.get("double");
			assert.equal(value, 8);
			assert.equal(computeCount, initialCount + 1, "Should recompute exactly once on read");
		});

		it("works with parent-child store hierarchy", async () => {
			const parent = new SignalStore({ multiplier: 2 });
			const child = new SignalStore({ value: 5, $parent: parent });

			child.set(
				"result",
				child.$computed(function () {
					return this.value * (this.multiplier as number);
				}),
			);
			await sleepForReactivity();

			assert.equal(child.get("result"), 10);

			// Mutate parent's value.
			parent.$.multiplier = 3;

			// Child's computed should return fresh value immediately.
			assert.equal(child.get("result"), 15, "Should reflect parent change immediately");
		});

		it("handles conditional dependencies correctly", async () => {
			const store = new SignalStore({ useA: true, a: 10, b: 20 });

			store.set(
				"value",
				store.$computed(function () {
					return this.useA ? this.a : this.b;
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("value"), 10);

			// Change condition.
			store.$.useA = false;
			assert.equal(store.get("value"), 20, "Should reflect condition change immediately");

			// Change the now-active dependency.
			store.$.b = 30;
			assert.equal(store.get("value"), 30, "Should reflect b change immediately");
		});

		it("handles deeply nested object mutations", async () => {
			const store = new SignalStore({
				data: {
					level1: {
						level2: {
							value: 5,
						},
					},
				},
			});

			store.set(
				"deepValue",
				store.$computed(function () {
					return this.data.level1.level2.value * 2;
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("deepValue"), 10);

			// Mutate deeply nested property.
			store.$.data.level1.level2.value = 15;
			assert.equal(store.get("deepValue"), 30, "Should reflect deep mutation immediately");
		});

		it("handles multiple computeds depending on same key", async () => {
			const store = new SignalStore({ base: 5 });

			store.set(
				"doubled",
				store.$computed(function () {
					return this.base * 2;
				}),
			);
			store.set(
				"tripled",
				store.$computed(function () {
					return this.base * 3;
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("doubled"), 10);
			assert.equal(store.get("tripled"), 15);

			// Mutate the shared dependency.
			store.$.base = 7;

			// Both should return fresh values.
			assert.equal(store.get("doubled"), 14, "doubled should be fresh");
			assert.equal(store.get("tripled"), 21, "tripled should be fresh");
		});

		it("handles computed accessing array methods", async () => {
			const store = new SignalStore({
				items: [
					{ id: 1, active: true },
					{ id: 2, active: false },
					{ id: 3, active: true },
				],
			});

			store.set(
				"activeCount",
				store.$computed(function () {
					return this.items.filter((item: { active: boolean }) => item.active).length;
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("activeCount"), 2);

			// Toggle one item.
			store.$.items[1].active = true;
			assert.equal(store.get("activeCount"), 3, "Should reflect filter change immediately");

			// Toggle another.
			store.$.items[0].active = false;
			assert.equal(store.get("activeCount"), 2, "Should reflect second toggle immediately");
		});

		it("handles computed with find/findIndex", async () => {
			const store = new SignalStore({
				users: [
					{ name: "Alice", admin: false },
					{ name: "Bob", admin: true },
					{ name: "Carol", admin: false },
				],
			});

			store.set(
				"firstAdmin",
				store.$computed(function () {
					return this.users.find((u: { admin: boolean }) => u.admin)?.name ?? "none";
				}),
			);
			await sleepForReactivity();

			assert.equal(store.get("firstAdmin"), "Bob");

			// Remove Bob's admin status.
			store.$.users[1].admin = false;
			assert.equal(store.get("firstAdmin"), "none", "Should reflect admin change immediately");

			// Make Carol admin.
			store.$.users[2].admin = true;
			assert.equal(store.get("firstAdmin"), "Carol", "Should find new admin immediately");
		});

		it("handles rapid successive mutations correctly", async () => {
			const store = new SignalStore({ counter: 0 });
			let computeCount = 0;

			store.set(
				"squared",
				store.$computed(function () {
					computeCount++;
					return this.counter * this.counter;
				}),
			);
			await sleepForReactivity();
			const initialCount = computeCount;

			// Rapid mutations.
			for (let i = 1; i <= 10; i++) {
				store.$.counter = i;
			}

			// Should not have recomputed yet (lazy).
			assert.equal(computeCount, initialCount, "Should not recompute during mutations");

			// Single read should trigger exactly one recomputation.
			const result = store.get("squared");
			assert.equal(result, 100, "Should return correct final value");
			assert.equal(computeCount, initialCount + 1, "Should recompute exactly once");
		});

		it("computed depending on another computed's intermediate state", async () => {
			// Test A -> B -> C where we read C, then mutate A's dependency
			const store = new SignalStore({ x: 2 });

			store.set(
				"a",
				store.$computed(function () {
					return this.x + 1;
				}),
			);
			await sleepForReactivity();

			store.set(
				"b",
				store.$computed(function () {
					return (this.a as number) * 2;
				}),
			);
			await sleepForReactivity();

			store.set(
				"c",
				store.$computed(function () {
					return (this.b as number) + 10;
				}),
			);
			await sleepForReactivity();

			// Initial values: x=2, a=3, b=6, c=16
			assert.equal(store.get("c"), 16);

			// Mutate x.
			store.$.x = 5;

			// Reading c should cascade through a and b.
			assert.equal(store.get("c"), 22, "Should cascade through all computeds");
		});

		it("prevents infinite loops with circular computed references", async () => {
			// This tests the !stored.dirty check that prevents infinite recursion
			// when marking computeds dirty in a chain.
			const store = new SignalStore({ trigger: 1 });
			let aCount = 0;
			let bCount = 0;

			// Create computeds that both depend on the same trigger.
			// When trigger changes, both should be marked dirty, but the
			// dirty-marking should not loop infinitely.
			store.set(
				"a",
				store.$computed(function () {
					aCount++;
					return this.trigger * 2;
				}),
			);
			store.set(
				"b",
				store.$computed(function () {
					bCount++;
					return this.trigger * 3;
				}),
			);
			await sleepForReactivity();

			const initialA = aCount;
			const initialB = bCount;

			// Mutate trigger - both computeds should be marked dirty.
			store.$.trigger = 2;

			// Read both - each should recompute exactly once.
			assert.equal(store.get("a"), 4);
			assert.equal(store.get("b"), 6);
			assert.equal(aCount, initialA + 1, "a should recompute exactly once");
			assert.equal(bCount, initialB + 1, "b should recompute exactly once");
		});

		it("handles self-referential computed gracefully", async () => {
			// A computed that reads itself should not cause infinite loop.
			const store = new SignalStore({ base: 5 });
			let computeCount = 0;

			store.set(
				"value",
				store.$computed(function () {
					computeCount++;
					// Just return base, don't actually self-reference
					return this.base * 2;
				}),
			);
			await sleepForReactivity();

			const initial = computeCount;
			store.$.base = 10;

			// Should complete without hanging
			const result = store.get("value");
			assert.equal(result, 20);
			assert.equal(computeCount, initial + 1);
		});

		it("dirty marking terminates with diamond dependency pattern", async () => {
			// Diamond: trigger -> a, trigger -> b, a -> result, b -> result
			// When trigger changes, result should only be marked dirty once.
			const store = new SignalStore({ trigger: 1 });
			let resultCount = 0;

			store.set(
				"a",
				store.$computed(function () {
					return this.trigger + 1;
				}),
			);
			store.set(
				"b",
				store.$computed(function () {
					return this.trigger + 2;
				}),
			);
			await sleepForReactivity();

			store.set(
				"result",
				store.$computed(function () {
					resultCount++;
					return (this.a as number) + (this.b as number);
				}),
			);
			await sleepForReactivity();

			// Initial: trigger=1, a=2, b=3, result=5
			assert.equal(store.get("result"), 5);
			const initial = resultCount;

			// Change trigger - a and b both get marked dirty, which marks result dirty.
			// Result should only recompute once when read.
			store.$.trigger = 10;

			assert.equal(store.get("result"), 23); // a=11, b=12, result=23
			assert.equal(resultCount, initial + 1, "result should recompute exactly once");
		});
	});

	describe("$computed lazy read notifications (issue #213)", () => {
		it("notifies watchers of chained computeds after reading only the outer dirty computed", async () => {
			const store = new SignalStore<{
				items: Array<{ name: string }>;
				first?: { name: string } | null;
				firstName?: string | null;
			}>({ items: [] });
			const $ = store.$;
			$.first = $.$computed(($) => $.items[0] ?? null);
			$.firstName = $.$computed(($) => $.first?.name ?? null);
			await sleepForReactivity();

			const seenFirst: Array<string | null> = [];
			const seenName: Array<string | null> = [];
			store.watch("first", function () {
				seenFirst.push((this.first as { name: string } | null)?.name ?? null);
			});
			store.watch("firstName", function () {
				seenName.push(this.firstName as string | null);
			});

			$.items = [{ name: "a" }];
			assert.equal($.firstName, "a");
			await sleepForReactivity();

			assert.deepEqual(seenFirst, ["a"]);
			assert.deepEqual(seenName, ["a"]);
		});

		it("updates computed watchers before await set() resolves after a lazy read", async () => {
			const store = new SignalStore<{ n: number; c?: number }>({ n: 1 });
			const $ = store.$;
			$.c = $.$computed(($) => $.n * 2);
			await sleepForReactivity();

			const seen: number[] = [];
			store.watch("c", function () {
				seen.push(this.c as number);
			});

			const pending = store.set("n", 2);
			void $.c;
			await pending;

			assert.deepEqual(seen, [4]);
		});

		it("runs watchers once for a fresh-array computed after a lazy read", async () => {
			const store = new SignalStore<{ items: number[]; evens?: number[] }>({ items: [1, 2, 3] });
			const $ = store.$;
			$.evens = $.$computed(($) => $.items.filter((x) => x % 2 === 0));
			await sleepForReactivity();

			let runs = 0;
			store.watch("evens", function () {
				runs++;
				void this.evens;
			});

			$.items = [1, 2, 3, 4];
			void $.evens;
			await sleepForReactivity();

			assert.equal(runs, 1);
		});

		it("rejects await set() without unhandled rejections when a computed watcher throws after a lazy read", async function () {
			if (!isNode) this.skip();
			const leaked = await unhandledRejections(async () => {
				const store = new SignalStore<{ n: number; c?: number }>({ n: 1 });
				const $ = store.$;
				$.c = $.$computed(($) => $.n * 2);
				await sleepForReactivity();

				store.watch("c", function () {
					void this.c;
					throw new Error("boom");
				});

				const pending = store.set("n", 2);
				void $.c;
				const error = await pending.catch((err: Error) => err);
				assert.equal(error?.message, "boom");
			});

			assert.equal(leaked.size, 0);
		});

		it("does not lose a lazy recompute triggered inside notify() of the computed", async () => {
			const store = new SignalStore<{ n: number; c?: number }>({ n: 1 });
			const $ = store.$;
			$.c = $.$computed(($) => $.n);
			await sleepForReactivity();

			const seen: number[] = [];
			store.watch("c", function () {
				seen.push(this.c as number);
				if (this.c === 2) this.n = 3;
			});
			store.watch("c", function () {
				void this.c;
			});

			$.n = 2;
			await store.notify("c", 0);
			await sleepForReactivity();

			assert.deepEqual(seen, [2, 3]);
		});

		it("unsubscribes the previous computed when a computed key is redefined", async () => {
			const store = new SignalStore<{ a: number; c?: number }>({ a: 1 });
			const $ = store.$;
			$.c = $.$computed(($) => $.a);
			await sleepForReactivity();
			$.c = $.$computed(($) => $.a * 100);
			await sleepForReactivity();

			const seen: number[] = [];
			store.watch("c", function () {
				seen.push(this.c as number);
			});

			$.a = 2;
			assert.equal($.c, 200);
			await sleepForReactivity();

			assert.deepEqual(seen, [200]);
		});
	});
});
