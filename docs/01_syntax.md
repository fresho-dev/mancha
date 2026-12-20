# Syntax

`mancha` renders HTML by traversing every node in the DOM and applying a series of plugins. Each plugin is only applied if specific conditions are met such as the HTML element tag or attributes match a specific criteria.

## Attributes

- `:data` provides scoped variables to all subnodes, evaluated once at mount time. Use `$computed` for derived values that update automatically (see [Reactivity](./03_reactivity.md#computed-values)). Note: `:data` is re-evaluated when used with `:for` and the row's node is reused.
  ```html
  <div :data="{ name: 'Stranger' }"></div>
  <div :data="{ count: 1, doubled: $computed(() => count * 2) }"></div>
  ```
- `:for` clones the node and repeats it. The loop re-renders when the array is mutated (e.g., `push`, `pop`, `splice`, or `items.length = 0` to clear).
  - Use `$index` inside the loop to access the current iteration index (0-based).
  - Other directives on the same element are evaluated independently for each clone. This includes `:show`, `:attr:style`, and `:prop:style`.
  ```html
  <div :for="item in ['a', 'b', 'c']">{{ $index }}: {{ item }}</div>
  <div
    :for="segment in segments"
    :attr:style="'width: ' + segment.width + '; background-color: ' + segment.color"
  ></div>
  ```
- `:key` (used with `:for`) enables keyed reconciliation, which reuses each item's DOM node by its identifier, so element state (focus, input values, scroll) follows the item when the list is reordered. Without `:key`, a row is reused only while its position holds the same item and is rebuilt otherwise, so that state is lost on reorders. The key should be a unique primitive value (string or number). When used with `:data`, the `:data` expression is re-evaluated when a node is reused with updated loop variables.
  ```html
  <div :for="user in users" :key="user.id">{{ user.name }}</div>
  <!-- :data bindings update when the item changes -->
  <div :for="item in items" :key="item.id" :data="{ label: item.name }">{{ label }}</div>
  ```
- `:text` sets the `textContent` value of a node
  ```html
  <div :data="{foo: 'bar'}" :text="foo"></div>
  ```
- `:html` sets the `innerHTML` value of a node
  ```html
  <div :html="<span>Hello World</span>"></div>
  ```
- `:show` toggles `$elem.style.display` to `none`
  ```html
  <div :data="{foo: false}" :show="foo"></div>
  ```
- `:if` conditionally renders the element (removes it from the DOM when false). **Note**: `:else` is not currently supported.
  ```html
  <div :data="{visible: true}" :if="visible">Content</div>
  ```
- `:enter` and `:leave` add transition classes when `:for`, `:if`, or `:show` inserts, removes, or toggles an element. Values are static, space-separated class lists (not expressions). On enter, the element is inserted with the `:enter` classes, reflowed, and those classes are removed on the next animation frame so the element's own `transition-*` utilities animate it in. On leave, the `:leave` classes are added and removal or hiding waits for `transitionend` (with a timeout fallback derived from computed `transition-duration` + `transition-delay`, or immediately when no transition duration is set). Re-entering before a leave finishes cancels the leave without duplicating nodes. All animations are skipped under `prefers-reduced-motion: reduce` and in non-browser/SSR environments.
  - On a keyed `:for`, `:enter`, `:leave`, or the boolean `:move` attribute also opts surviving rows into FLIP move animations when reordered or shifted: rects are recorded before the update, inverse transforms are applied after, and cleared on the next animation frame.
  ```html
  <ul>
  	<li
  		:for="todo in unchecked"
  		:key="todo.id"
  		class="transition-all duration-200"
  		:enter="opacity-0"
  		:leave="opacity-0"
  	>
  		{{ todo.text }}
  	</li>
  </ul>
  <ul>
  	<li
  		:for="todo in checked"
  		:key="todo.id"
  		class="transition-all duration-200"
  		:enter="opacity-0"
  		:leave="opacity-0"
  	>
  		{{ todo.text }}
  	</li>
  </ul>
  ```
  ```html
  <!-- FLIP-only reorder without enter/leave classes -->
  <li :for="item in items" :key="item.id" :move class="transition-transform">{{ item.text }}</li>
  ```
- `:class` appends rendered text to existing class attribute
  ```html
  <span :class="error ? 'red' : 'blue'" class="text-xl">...</span>
  ```
- `:bind` binds (two-way) a variable to the `value` or `checked` property of the element
  ```html
  <div :data="{ name: 'Stranger' }">
  	<input type="text" :bind="name" />
  </div>
  ```
- `:on:{event}` adds an event listener for `event` to the node
  ```html
  <button :on:click="console.log('clicked')"></button>
  ```
- `:on:{event}.prevent` calls `event.preventDefault()` in the event handler
  ```html
  <a href="#" :on:click.prevent="console.log('clicked')"></a>
  ```
- `:attr:{name}` sets the corresponding attribute for `name` in the node; `null` and `undefined` remove it, any other value is stringified, so `false` writes `"false"`. Presence-only attributes such as `disabled` or `hidden` stay active even as `"false"`, so toggle them with `cond ? '' : null`
  ```html
  <a :attr:href="buildUrl()"></a>
  <button :attr:aria-pressed="done"></button>
  <button :attr:disabled="busy ? '' : null"></button>
  ```
- `:prop:{name}` sets the corresponding property for (camel-case converted) `name` in the node
  ```html
  <video :prop:src="buildSrc()"></video>
  ```
- `{{ value }}` replaces `value` in text nodes. Whitespace inside the braces, including newlines, doesn't matter; the expression ends at the first `}}`.
  ```html
  <button :data="{label: 'Click Me'}">{{ label }}</button>
  ```

## Evaluation

To avoid violation of Content Security Policy (CSP) that forbids the use of `eval()`, `mancha` evaluates all expressions using a safe expression parser. This means that only simple expressions are allowed, but it supports many modern JavaScript features, including optional chaining, the spread operator, and arrow functions.

The parser exists to satisfy CSP, not to sandbox the expression: names resolve against the globals, so a template can reach anything a script tag could. See [Security](./10_security.md) for what that means for the templates you render.

**Note**: `mancha` only supports **single-statement** expressions. You cannot use semicolons (`;`) to separate multiple actions. For complex logic, define a function in your script and call it from the template.

For example:

```html
<!-- Valid expression: string concatenation -->
<body :data="{ pos: 1 }">
	<p :text="'you are number ' + pos + ' in the queue'"></p>
</body>

<!-- Valid expression: optional chaining -->
<body :data="{ user: null }">
	<p :text="user?.name ?? 'Anonymous'"></p>
</body>

<!-- Valid expression: spread operator -->
<body :data="{ list: [1, 2], extra: 3 }">
	<div :for="item in [...list, extra]">{{ item }}</div>
</body>

<!-- Valid expression: arrow functions (e.g. in map) -->
<body :data="{ items: [1, 2, 3] }">
	<div :for="n in items.map((x) => x * 2)">{{ n }}</div>
</body>

<!-- Valid expression: boolean logic -->
<body :data="{ pos: 1, finished: false }">
	<p :show="pos >= 1 && !finished">you are number {{ pos }} in the queue</p>
</body>

<!-- Valid expression: ternary operators -->
<body :data="{ pos: 1 }">
	<p :text="pos % 2 == 0 ? 'even' : 'odd'"></p>
</body>

<!-- Valid expression: function calling -->
<body :data="{ pos : 1 }">
	<p :text="buildQueueMessage()"></p>
	<script>
		const { $ } = Mancha;
		$.buildQueueMessage = function () {
			return "you are number " + this.pos + " in the queue";
		};
		// Alternatively, anonymous functions without `this`:
		// $.buildQueueMessage = () => 'you are number ' + $.pos + ' in the queue';
	</script>
</body>

<!-- Valid expression: simple assignment -->
<body :data="{ pos: 1 }">
	<p :text="'you are number ' + pos + ' in the queue'"></p>
	<button :on:click="pos = pos + 1">Click to get there faster</button>
</body>

<!-- Invalid expression: multiple statements -->
<button :on:click="console.log('yes'); answer = 'no'"></button>

<!-- Invalid expression: function definition (top-level) -->
<body :data="{ foo: function() { return 'yes'; } }">
	<p :text="foo()"></p>
</body>
```
