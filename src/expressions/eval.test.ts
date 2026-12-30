import { assert } from "../test_utils.js";
import { EvalAstFactory, type Expression } from "./eval.js";
import { parse } from "./parser.js";

describe("Evaluator", () => {
	const factory = new EvalAstFactory();
	const evalNode = (node: Expression, scope: Record<string, unknown> = {}) => node.evaluate(scope);

	it("should evaluate literals", () => {
		assert.equal(evalNode(factory.literal(123)), 123);
		assert.equal(evalNode(factory.literal("hello")), "hello");
		assert.equal(evalNode(factory.literal(true)), true);
		assert.equal(evalNode(factory.literal(null)), null);
		assert.equal(evalNode(factory.literal(undefined)), undefined);
	});

	it("should evaluate identifiers", () => {
		assert.equal(evalNode(factory.id("x"), { x: 42 }), 42);
		assert.equal(evalNode(factory.id("y"), { x: 42 }), undefined);
	});

	it("should evaluate unary expressions", () => {
		assert.equal(evalNode(factory.unary("-", factory.literal(5))), -5);
		assert.equal(evalNode(factory.unary("!", factory.literal(true))), false);
	});

	it("should evaluate binary expressions", () => {
		assert.equal(evalNode(factory.binary(factory.literal(1), "+", factory.literal(2))), 3);
		assert.equal(evalNode(factory.binary(factory.literal(5), "*", factory.literal(2))), 10);
		assert.equal(
			evalNode(factory.binary(factory.literal(true), "&&", factory.literal(false))),
			false,
		);
	});

	it("should evaluate property access", () => {
		const scope = { obj: { prop: "val" } };
		assert.equal(evalNode(factory.getter(factory.id("obj"), "prop"), scope), "val");
	});

	it("should evaluate optional property access", () => {
		const scope = { obj: null };
		assert.equal(evalNode(factory.getter(factory.id("obj"), "prop", true), scope), undefined);
	});

	it("should evaluate method invocation", () => {
		const scope = {
			obj: {
				method: (a: number) => a * 2,
			},
		};
		assert.equal(
			evalNode(factory.invoke(factory.id("obj"), "method", [factory.literal(21)]), scope),
			42,
		);
	});

	it("should evaluate optional method invocation", () => {
		const scope = { obj: null };
		assert.equal(evalNode(factory.invoke(factory.id("obj"), "method", [], true), scope), undefined);
	});

	it("should evaluate function invocation", () => {
		const scope = { func: (a: number) => a + 1 };
		assert.equal(
			evalNode(factory.invoke(factory.id("func"), undefined, [factory.literal(1)]), scope),
			2,
		);
	});

	it("should evaluate index access", () => {
		const scope = { arr: [1, 2, 3] };
		assert.equal(evalNode(factory.index(factory.id("arr"), factory.literal(1)), scope), 2);
	});

	it("should evaluate optional index access", () => {
		const scope = { arr: null };
		assert.equal(
			evalNode(factory.index(factory.id("arr"), factory.literal(0), true), scope),
			undefined,
		);
	});

	it("should evaluate optional chaining on the right operand of binary operators (#145)", () => {
		const evalExpr = (expr: string, scope: Record<string, unknown>) =>
			evalNode(parse(expr, factory) as Expression, scope);
		const scope = { hasAccess: true, subscription: { status: "active" }, obj: { x: 1 }, k: "x" };
		assert.equal(evalExpr("!hasAccess && subscription?.status !== 'none'", scope), false);
		assert.equal(evalExpr("false && obj?.x", scope), false);
		assert.equal(evalExpr("true || obj?.missing === 1", scope), true);
		assert.equal(evalExpr("null ?? obj?.[k]", scope), 1);
		assert.equal(evalExpr("0 < obj?.x", scope), true);
		assert.equal(evalExpr("1 === obj?.[k]", scope), true);
		assert.equal(evalExpr("false && missing?.(1)", scope), false);
	});

	it("should evaluate bitwise & and ^ (#195)", () => {
		const evalExpr = (expr: string) => (parse(expr, factory) as Expression).evaluate({});
		assert.equal(evalExpr("6 & 3"), 2);
		assert.equal(evalExpr("6 ^ 3"), 5);
		assert.equal(evalExpr("4 ^ 6 & 3"), 6);
	});

	it("should short-circuit &&, || and ?? (#193)", () => {
		let calls = 0;
		const scope = { f: () => ++calls };
		const evalExpr = (expr: string) => evalNode(parse(expr, factory) as Expression, scope);
		assert.equal(evalExpr("false && f()"), false);
		assert.equal(evalExpr("true || f()"), true);
		assert.equal(evalExpr("0 ?? f()"), 0);
		assert.equal(calls, 0);
		assert.equal(evalExpr("true && f()"), 1);
		assert.equal(evalExpr("false || f()"), 2);
		assert.equal(evalExpr("null ?? f()"), 3);
		assert.equal(calls, 3);
	});

	it("should require parentheses to mix ?? with || or && (#196)", () => {
		const evalExpr = (expr: string) => evalNode(parse(expr, factory) as Expression);
		assert.throws(() => evalExpr("0 ?? 1 || 2"));
		assert.throws(() => evalExpr("null || 0 ?? 1"));
		assert.equal(evalExpr("(0 ?? 1) || 2"), 2);
		assert.equal(evalExpr("0 ?? (1 || 2)"), 0);
		assert.equal(evalExpr("(null || 0) ?? 1"), 0);
		assert.equal(evalExpr("(null && 0) ?? 1"), 1);
		assert.equal(evalExpr("null ?? 0 === 0"), true);
	});

	it("should evaluate ?. before a digit as a ternary", () => {
		assert.equal(evalNode(parse("true?.5:1", factory) as Expression), 0.5);
		assert.equal(evalNode(parse("false ?.5 : 1", factory) as Expression), 1);
	});

	it("should evaluate ternary", () => {
		assert.equal(
			evalNode(factory.ternary(factory.literal(true), factory.literal(1), factory.literal(0))),
			1,
		);
		assert.equal(
			evalNode(factory.ternary(factory.literal(false), factory.literal(1), factory.literal(0))),
			0,
		);
	});

	it("should evaluate list", () => {
		assert.deepEqual(evalNode(factory.list([factory.literal(1), factory.literal(2)])), [1, 2]);
	});

	it("should evaluate list with spread", () => {
		const scope = { arr: [2, 3] };
		const node = factory.list([
			factory.literal(1),
			factory.spreadElement(factory.id("arr")),
			factory.literal(4),
		]);
		assert.deepEqual(evalNode(node, scope), [1, 2, 3, 4]);
	});

	it("should evaluate map", () => {
		const node = factory.map([
			factory.property("a", factory.literal(1)),
			factory.property("b", factory.literal(2)),
		]);
		assert.deepEqual(evalNode(node), { a: 1, b: 2 });
	});

	it("should evaluate map with spread", () => {
		const scope = { obj: { b: 2, c: 3 } };
		const node = factory.map([
			factory.property("a", factory.literal(1)),
			factory.spreadProperty(factory.id("obj")),
			factory.property("d", factory.literal(4)),
		]);
		assert.deepEqual(evalNode(node, scope), { a: 1, b: 2, c: 3, d: 4 });
	});

	it("should evaluate arrow function", () => {
		const node = factory.arrowFunction(
			["x"],
			factory.binary(factory.id("x"), "+", factory.literal(1)),
		);
		const fn = evalNode(node) as (...args: unknown[]) => unknown;
		assert.equal(fn(1), 2);
	});

	it("assigns and returns falsy values in an arrow function", () => {
		const scope = { on: true };
		const node = parse("(value) => on = value", factory) as Expression;
		const choose = evalNode(node, scope) as (value: unknown) => unknown;
		for (const value of [false, 0, "", null, undefined]) {
			assert.equal(choose(value), value);
			assert.equal(scope.on, value);
		}
	});

	it("should evaluate invocation with spread arguments", () => {
		const scope = {
			func: (...args: number[]) => args.reduce((a, b) => a + b, 0),
			arr: [1, 2, 3],
		};
		const node = factory.invoke(factory.id("func"), undefined, [
			factory.spreadElement(factory.id("arr")),
			factory.literal(4),
		]);
		assert.equal(evalNode(node, scope), 10);
	});

	describe("'in' operator", () => {
		it("should return true when property exists in object", () => {
			const node = factory.binary(factory.literal("name"), "in", factory.id("obj"));
			assert.equal(evalNode(node, { obj: { name: "test" } }), true);
		});

		it("should return false when property does not exist in object", () => {
			const node = factory.binary(factory.literal("missing"), "in", factory.id("obj"));
			assert.equal(evalNode(node, { obj: { name: "test" } }), false);
		});

		it("should work with inherited properties", () => {
			const parent = { inherited: true };
			const child = Object.create(parent);
			child.own = true;
			const node = factory.binary(factory.literal("inherited"), "in", factory.id("obj"));
			assert.equal(evalNode(node, { obj: child }), true);
		});

		it("should work with array indices", () => {
			const nodeTrue = factory.binary(factory.literal(0), "in", factory.id("arr"));
			const nodeFalse = factory.binary(factory.literal(10), "in", factory.id("arr"));
			assert.equal(evalNode(nodeTrue, { arr: [1, 2, 3] }), true);
			assert.equal(evalNode(nodeFalse, { arr: [1, 2, 3] }), false);
		});

		it("should work with string indices", () => {
			const node = factory.binary(factory.literal("0"), "in", factory.id("arr"));
			assert.equal(evalNode(node, { arr: ["a", "b"] }), true);
		});

		it("should work with computed property names", () => {
			const node = factory.binary(factory.id("key"), "in", factory.id("obj"));
			assert.equal(evalNode(node, { key: "name", obj: { name: "test" } }), true);
			assert.equal(evalNode(node, { key: "missing", obj: { name: "test" } }), false);
		});

		it("should return false for null and undefined objects", () => {
			const node = factory.binary(factory.literal("key"), "in", factory.id("obj"));
			assert.throws(() => evalNode(node, { obj: null }));
			assert.throws(() => evalNode(node, { obj: undefined }));
		});
	});

	describe("Nullish Coalescing (??)", () => {
		it("should return the left-hand side if it is not null or undefined", () => {
			assert.equal(evalNode(factory.binary(factory.literal(1), "??", factory.literal(2))), 1);
			assert.equal(evalNode(factory.binary(factory.literal("a"), "??", factory.literal("b"))), "a");
			assert.equal(
				evalNode(factory.binary(factory.literal(true), "??", factory.literal(false))),
				true,
			);
			assert.equal(
				evalNode(factory.binary(factory.literal(false), "??", factory.literal(true))),
				false,
			);
			assert.equal(evalNode(factory.binary(factory.literal(0), "??", factory.literal(1))), 0);
			assert.equal(
				evalNode(factory.binary(factory.literal(""), "??", factory.literal("default"))),
				"",
			);
		});

		it("should return the right-hand side if the left-hand side is null", () => {
			assert.equal(evalNode(factory.binary(factory.literal(null), "??", factory.literal(1))), 1);
			assert.equal(
				evalNode(factory.binary(factory.id("variable"), "??", factory.literal("default")), {
					variable: null,
				}),
				"default",
			);
		});

		it("should return the right-hand side if the left-hand side is undefined", () => {
			assert.equal(
				evalNode(factory.binary(factory.literal(undefined), "??", factory.literal(1))),
				1,
			);
			assert.equal(
				evalNode(factory.binary(factory.id("variable"), "??", factory.literal("default")), {
					variable: undefined,
				}),
				"default",
			);
			assert.equal(
				evalNode(factory.binary(factory.id("missing"), "??", factory.literal("default")), {}),
				"default",
			);
		});
	});

	describe("Arrow Function this Binding", () => {
		it("should use captured scope when called normally", () => {
			const scope = { x: 10 };
			const node = factory.arrowFunction([], factory.id("x"));
			const fn = evalNode(node, scope) as () => unknown;
			// Called without .call(), uses captured scope
			assert.equal(fn(), 10);
		});

		it("should use bound this when called with .call()", () => {
			const capturedScope = { x: 10 };
			const boundScope = { x: 99 };
			const node = factory.arrowFunction([], factory.id("x"));
			const fn = evalNode(node, capturedScope) as () => unknown;
			// Called with .call(), uses bound scope
			assert.equal(fn.call(boundScope), 99);
		});

		it("should fall back to captured scope when this is undefined", () => {
			const scope = { x: 42 };
			const node = factory.arrowFunction([], factory.id("x"));
			const fn = evalNode(node, scope) as () => unknown;
			// Called with .call(undefined), falls back to captured scope
			assert.equal(fn.call(undefined), 42);
		});

		it("should prioritize function parameters over scope", () => {
			const boundScope = { x: 100 };
			const node = factory.arrowFunction(["x"], factory.id("x"));
			const fn = evalNode(node, {}) as (x: number) => unknown;
			// Parameter x should take precedence over bound scope
			assert.equal(fn.call(boundScope, 5), 5);
		});

		it("should work with expressions accessing bound scope", () => {
			const boundScope = { a: 3, b: 4 };
			const node = factory.arrowFunction([], factory.binary(factory.id("a"), "+", factory.id("b")));
			const fn = evalNode(node, {}) as () => unknown;
			assert.equal(fn.call(boundScope), 7);
		});

		it("should work in map-like scenarios with captured scope", () => {
			const scope = {
				multiplier: 2,
				items: [1, 2, 3],
			};
			// Simulates: items.map((x) => x * multiplier)
			const arrowNode = factory.arrowFunction(
				["x"],
				factory.binary(factory.id("x"), "*", factory.id("multiplier")),
			);
			const fn = evalNode(arrowNode, scope) as (x: number) => number;
			const result = scope.items.map(fn);
			assert.deepEqual(result, [2, 4, 6]);
		});
	});
});
