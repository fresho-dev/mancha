# CSS Documentation

Mancha provides a set of CSS utilities and minimal styles to help you build your application.

## Minimal CSS

The minimal CSS rules provide a clean, readable default style for standard HTML elements. You can inject them using `injectCss(["minimal"])` or by adding `css="minimal"` to your script tag.

### Reset & Defaults
- **Max Width**: 70ch (centered)
- **Padding**: 2em 1em
- **Line Height**: 1.75
- **Font Family**: sans-serif
- **H1-H6 Margin**: 1em 0 0.5em
- **P, UL, OL Margin Bottom**: 1em

## CSS Reset

The reset provides a comprehensive set of defaults, widely based on Tailwind CSS Preflight. It ships with the utility classes: adding `css="utils"` to your script tag, or calling `injectCss(["utils"])`, injects both.

### Key Features
- **Typography**: Default sans-serif font stack, consistent line-height
- **Links**: Inherit color and text decoration from their container (`a{color:inherit;text-decoration:inherit}`) instead of default browser blue and underline; style explicitly with color and `underline` utilities
- **Form Elements**: Inherit font styles and color from their container, with margin and padding zeroed; buttons also get a transparent background and `cursor: pointer`
- **Dialog**: Default backdrop styling
- **Resets**: Removes default margins/paddings from most block elements

### Layout Effects

The reset applies to **all of your markup**, not only to elements carrying utility classes, so plain HTML lays out differently once it is injected. The rules with layout, rather than merely typographic, consequences are:

- `img,svg,video,canvas,audio,iframe,embed,object{display:block;vertical-align:middle}` — media is no longer inline. `text-align:center` on a parent stops centering it, the inline baseline gap below images disappears, and images no longer flow alongside adjacent text.
- `img,video{max-width:100%;height:auto}` — media never overflows its container. `height:auto` also overrides the HTML `height` attribute, so `<img width="300" height="100">` renders at the file's own aspect ratio instead of the requested one. Inside a flex row the same clamp lets an image shrink below its intrinsic size.
- `*,::before,::after{box-sizing:border-box;border-width:0;border-style:solid;border-color:#e5e7eb}` — padding and border no longer add to an element's width. Default borders are also stripped, including those set through presentational HTML attributes, so `fieldset`, `iframe`, `img`, and `table` render without one until a border utility is applied. `hr` is the exception: the reset gives it back a 1px top border so horizontal rules stay visible.
- `body{margin:0;…}` and `blockquote,dl,dd,h1,h2,h3,h4,h5,h6,hr,figure,p,pre{margin:0}` — the page loses its default gutter and headings, paragraphs, and other blocks no longer space themselves apart, so plain prose collapses into a single run of text until spacing utilities are applied.
- `ol,ul,menu{list-style:none;margin:0;padding:0}` — bullets, numbers, and list indentation are gone; restore them with the `list-*` and padding utilities.
- `button,input,optgroup,select,textarea{…;margin:0;padding:0}` — form controls lose their native margin and padding on top of inheriting the surrounding font and color, so inputs and text areas render flush against their content and need padding utilities to look clickable.
- `button,input:where([type='button']),input:where([type='reset']),input:where([type='submit']){-webkit-appearance:button;background-color:transparent;background-image:none;cursor:pointer}` — buttons lose their native chrome entirely and must be styled explicitly.
- `:disabled{cursor:default;pointer-events:none;opacity:0.75}` — beyond dimming, `pointer-events:none` is a behavioral change: disabled controls stop receiving hover, tooltip, and click handling. Tailwind Preflight only sets `cursor:default` here; the `pointer-events` and `opacity` declarations are mancha additions.

Opt out per element with utilities, e.g. to stop a flex item from being shrunk by its siblings. The class belongs on the flex item itself — on a nested image it does nothing, because only direct children of the flex container are flex items:

```html
<div class="flex">
  <div class="flex-none">
    <img src="logo.svg" />
  </div>
</div>
```

The wrapper then keeps its content width, so the image is not shrunk. `flex-none` on the image itself is not enough even when the image is the direct flex child, because `max-width:100%` clamps it regardless of how flex sizes it. That clamp applies everywhere, not just in flex rows: an image in a container narrower than itself is scaled down to fit. Undo it with the arbitrary value `max-w-[none]` — there is no `max-w-none` utility.

## Utility CSS

The utility CSS rules are inspired by Tailwind CSS. You can inject them using `injectCss(["utils"])` or by adding `css="utils"` to your script tag.

This automatically includes:
- **CSS Reset**: box-sizing, typography, form and media defaults applied to all of your markup — see [CSS Reset](#css-reset), in particular the layout effects on images, lists, and form controls
- **Base utility classes**: spacing, sizing, colors, layout, typography, and more
- **On-demand scanning**: responsive variants, orientation variants, print styles, state variants, color opacity, custom bracket values, theme names, and dark mode are generated on-the-fly for only the classes actually used in your markup

### Media Breakpoints

| Prefix | Min Width |
| --- | --- |
| `sm:` | `640px` |
| `md:` | `768px` |
| `lg:` | `1024px` |
| `xl:` | `1280px` |

### Orientation

Use the `landscape:` and `portrait:` prefixes to apply styles based on screen orientation (`@media (orientation: …)`) rather than width, so layouts respond to device rotation without picking an arbitrary breakpoint:

```html
<!-- Stack vertically in portrait, side-by-side in landscape. -->
<div class="flex flex-col landscape:flex-row">
  <div class="board">...</div>
  <div class="moves-panel portrait:hidden">...</div>
</div>
```

### Print

Use the `print:` prefix to apply styles only when the page is printed (`@media print`). Stacked with media variants, `print` leads the query, as in `@media print and (min-width: 768px)`. Print rules are injected after every other variant rule, so `print:hidden` beats `md:flex` when printing:

```html
<nav class="hidden md:flex print:hidden">...</nav>
<article class="text-gray-700 print:text-black print:p-0">...</article>
```

### State Variants

The following state variants are supported for all utilities:

| Prefix | Selector |
| --- | --- |
| `hover:` | `.class:hover` |
| `focus:` | `.class:focus` |
| `disabled:` | `.class:disabled` |
| `empty:` | `.class:empty` |
| `aria-busy:` | `.class[aria-busy="true"]` |
| `aria-checked:` | `.class[aria-checked="true"]` |
| `aria-disabled:` | `.class[aria-disabled="true"]` |
| `aria-expanded:` | `.class[aria-expanded="true"]` |
| `aria-hidden:` | `.class[aria-hidden="true"]` |
| `aria-pressed:` | `.class[aria-pressed="true"]` |
| `aria-readonly:` | `.class[aria-readonly="true"]` |
| `aria-required:` | `.class[aria-required="true"]` |
| `aria-selected:` | `.class[aria-selected="true"]` |
| `has-checked:` | `.class:has(*:checked)` |
| `has-focus:` | `.class:has(*:focus)` |
| `has-disabled:` | `.class:has(*:disabled)` |
| `has-hover:` | `.class:has(*:hover)` |
| `aria-[name=value]:` | `.class[aria-name="value"]` |
| `has-[selector]:` | `.class:has(selector)` |

Style an element from its own ARIA attributes, or a parent from the state of its children:

```html
<button :attr:aria-pressed="done" class="bg-gray-200 aria-pressed:bg-green-300">Done</button>
<a aria-current="page" class="aria-[current=page]:font-bold">Home</a>
<label class="has-checked:bg-green-300"><input type="radio" /> Option</label>
<ul class="grid gap-3 empty:hidden"></ul>
```

Arbitrary values in `aria-[...]` take a single `name=value` pair of letters, digits, `_` and `-`. Selectors in `has-[...]` take letters, digits and `_-:.#>+~*(),` only, with balanced parentheses, so no spaces, quotes or attribute selectors. Anything else is rejected as an unresolvable class.

`empty:` is plain `:empty`, which is false if an element contains any text (including whitespace between tags) or element children. A `:for` list always keeps its `<template>` marker inside the container, so `empty:` cannot detect an empty `:for` list; to hide a list with no items, use `:show` on the container:

```html
<ul :show="errors.length">...</ul>
```

### Stacked Variants

Variants stack: every prefix must hold for the class to apply. Media variants (`sm:`, `dark:`, `landscape:`, `print:`, …) are combined into one `@media` query with `and`, and state variants are appended to the selector:

```html
<button class="dark:md:hover:bg-gray-700 md:aria-pressed:w-full">Toggle</button>
```

`dark:md:hover:bg-gray-700` becomes `@media (prefers-color-scheme: dark) and (min-width: 768px) { .dark\:md\:hover\:bg-gray-700:hover { … } }`. All conditions apply to the same element, so the order of the prefixes does not matter. Prefixes are read up to the first one that is not a variant, and the rest is the base class: `md:foo:hidden` applies `md:` to a stylesheet class `.foo\:hidden`.

When two variant rules set the same property, the more specific selector wins: each state variant adds specificity, a `has-[...]` variant that of its selector. Media variants add none, so between rules of equal specificity a `print:` rule wins, and otherwise the one injected later wins, which is the one whose class Mancha encountered later. That also overrides the order of the static utilities, where sides come after shorthands: if `md:pt-0` is encountered before `md:p-4`, the shorthand wins and the top padding is `1rem`.

### Dark Mode

Use the `dark:` prefix to apply styles when the user's system prefers dark mode (`prefers-color-scheme: dark`):

```html
<div class="bg-white text-gray-900 dark:bg-gray-900 dark:text-white">
  This adapts to the user's color scheme preference.
</div>
```

The `dark:` prefix can be used with any utility class, including colors, spacing, and custom bracket values:

```html
<div class="bg-[#fff] dark:bg-[#1a1a1a] p-4 dark:border-gray-700">
```

> **Note:** Responsive variants (`sm:`, `md:`, etc.), orientation variants (`landscape:`, `portrait:`), print (`print:`), state variants (`hover:`, `aria-*:`, `has-*:`, …), color opacity (`/N`), dark mode (`dark:`), custom bracket values and theme names are all generated on-demand. Only the classes actually present in your markup are injected, keeping the CSS bundle small.

### Spacing (Margin & Padding)

Spacing utilities use a 0.25rem (4px) unit by default.

| Prefix | Property | Values |
| --- | --- | --- |
| `m-` | `margin` | `0`, `0.5`, `1.5`, `2.5`, `3.5` (half steps, 0.125rem - 0.875rem), `0.25rem` - `128rem` (and negative versions) |
| `mx-` | `margin-left/right` | Same as above |
| `my-` | `margin-top/bottom` | Same as above |
| `mt-` | `margin-top` | Same as above |
| `mb-` | `margin-bottom` | Same as above |
| `ml-` | `margin-left` | Same as above |
| `mr-` | `margin-right` | Same as above |
| `p-` | `padding` | `0`, `0.5`, `1.5`, `2.5`, `3.5` (half steps, 0.125rem - 0.875rem), `0.25rem` - `128rem` |
| `px-` | `padding-left/right` | Same as above |
| `py-` | `padding-top/bottom` | Same as above |
| `pt-` | `padding-top` | Same as above |
| `pb-` | `padding-bottom` | Same as above |
| `pl-` | `padding-left` | Same as above |
| `pr-` | `padding-right` | Same as above |

### Sizing (Width & Height)

| Prefix | Property | Values |
| --- | --- | --- |
| `w-` | `width` | `0`, `full` (100%), `screen` (100vw/vh), `auto`, `px`, `0.5`, `1.5`, `2.5`, `3.5` (half steps, 0.125rem - 0.875rem), `0.25rem` - `128rem` |
| `w-sm/md/lg/xl` | `width` | Match media breakpoints (e.g. `w-sm`, `max-w-lg`) |
| `w-dvw/dvh/svw/svh/lvw/lvh` | `width` | Viewport-relative units |
| `w-fit/min/max` | `width` | `fit-content`, `min-content`, `max-content` |
| `h-` | `height` | `0`, `full` (100%), `screen` (100vw/vh), `auto`, `px`, `0.5`, `1.5`, `2.5`, `3.5` (half steps, 0.125rem - 0.875rem), `0.25rem` - `128rem` |
| `h-sm/md/lg/xl` | `height` | Match media breakpoints (e.g. `w-sm`, `max-w-lg`) |
| `h-dvw/dvh/svw/svh/lvw/lvh` | `height` | Viewport-relative units |
| `h-fit/min/max` | `height` | `fit-content`, `min-content`, `max-content` |
| `min-w-` | `min-width` | Same as sizing |
| `min-h-` | `min-height` | Same as sizing |
| `max-w-` | `max-width` | Same as sizing |
| `max-h-` | `max-height` | Same as sizing |
| `size-` | `width` & `height` | `auto`, `px`, `full`, `dvw`, `dvh`, `svw`, `svh`, `lvw`, `lvh`, `min`, `max`, `fit` |

### Colors

Supported prefixes: `text-`, `fill-`, `bg-`, `border-`, `divide-`, `ring-`.

`ring-{color}` sets the ring color through the `--ring-color` custom property, so it
needs a ring width utility (`ring`, `ring-2`, ...) alongside it to be visible. The
default is declared on every element, so a ring color does not reach descendants.

| Color | Shades |
| --- | --- |
| `white`, `black`, `transparent` | N/A |
| `red` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `pink` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `purple` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `deep-purple` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `indigo` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `blue` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `light-blue` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `cyan` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `teal` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `green` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `light-green` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `lime` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `yellow` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `amber` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `orange` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `deep-orange` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `brown` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `gray` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |
| `blue-gray` | `50`, `100`, `200`, `300`, `400`, `500`, `600`, `700`, `800`, `900` |

You can also control the opacity of any color utility by appending `/{opacity}` (0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100):
- `bg-black/50`
- `text-red-500/20`
- `border-blue-600/100`

#### Theme Colors

A color name outside the palette reads a `--color-{name}` custom property defined on `:root`, as in Tailwind v4's `@theme`. Define light and dark values once, and the utilities follow without any `dark:` classes:

```css
:root { --color-brand: #1a7f37; --color-surface: #fff; --radius-card: 12px; }
@media (prefers-color-scheme: dark) {
  :root { --color-brand: #3fb950; --color-surface: #161b22; }
}
```

```html
<button class="bg-brand text-surface rounded-card hover:bg-brand/80">Save</button>
```

- Every color prefix works: `bg-brand` is `background-color: var(--color-brand)`, and so on for `text-`, `border-`, `fill-`, `divide-` and `ring-`.
- `rounded-{name}` reads `--radius-{name}` the same way.
- Opacity mixes the variable with transparency: `bg-brand/20` is `color-mix(in oklab, var(--color-brand) 20%, transparent)`.
- Built-in utilities win: `text-sm` stays a font size and `bg-red-500` stays the palette red, whatever variables exist. So does a page rule for exactly the class, such as `.bg-brand { … }`, but not one that only names it, such as `.card .bg-brand`.
- The variable must be defined on `:root` when the class is first seen. A name no variable defines is reported like any other [unresolvable class](#limitations), so `bg-brnad` does not fail silently.

### Borders & Corners

| Utility | Description |
| --- | --- |
| `border` | `border: 1px solid` |
| `border-none` | `border: none` |
| `border-solid` | `border-style: solid` |
| `border-dashed` | `border-style: dashed` |
| `border-dotted` | `border-style: dotted` |
| `border-collapse` | `border-collapse: collapse` |
| `rounded-none` | `border-radius: 0` |
| `rounded` | `border-radius: .25rem` |
| `rounded-sm` | `border-radius: .125rem` |
| `rounded-md` | `border-radius: .375rem` |
| `rounded-lg` | `border-radius: .5rem` |
| `rounded-xl` | `border-radius: .75rem` |
| `rounded-full` | `border-radius: 9999px` |
| `border-{0-15}` | Border width in pixels (e.g., `border-0`, `border-1`, ..., `border-15`) |
| `border-x-{0-15}` | Horizontal border width in pixels |
| `border-y-{0-15}` | Vertical border width in pixels |
| `border-{t,b,l,r}-{0-15}` | Individual side border width in pixels |
| `rounded-{t,r,b,l,tl,tr,br,bl}-{none,sm,md,lg,xl,full}` | Per-side and per-corner radius (bare `rounded-t` is `.25rem`) |

### Shadows & Effects

| Utility | Description |
| --- | --- |
| `shadow-2xs` | `box-shadow: 0 1px rgb(0 0 0 / 0.05)` |
| `shadow-xs` | `box-shadow: 0 1px 2px 0 rgb(0 0 0 / 0.05)` |
| `shadow` | `box-shadow: 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)` |
| `shadow-sm` | `box-shadow: 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)` |
| `shadow-md` | `box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)` |
| `shadow-lg` | `box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)` |
| `shadow-xl` | `box-shadow: 0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)` |
| `shadow-2xl` | `box-shadow: 0 25px 50px -12px rgb(0 0 0 / 0.25)` |
| `shadow-inner` | `box-shadow: inset 0 2px 4px 0 rgb(0 0 0 / 0.05)` |
| `shadow-none` | `box-shadow: 0 0 #0000` |
| `ring` | `box-shadow: var(--ring-inset, ) 0 0 0 3px var(--ring-color, rgb(59 130 246 / 0.5))` |
| `ring-0` | `box-shadow: var(--ring-inset, ) 0 0 0 0px var(--ring-color, rgb(59 130 246 / 0.5))` |
| `ring-1` | `box-shadow: var(--ring-inset, ) 0 0 0 1px var(--ring-color, rgb(59 130 246 / 0.5))` |
| `ring-2` | `box-shadow: var(--ring-inset, ) 0 0 0 2px var(--ring-color, rgb(59 130 246 / 0.5))` |
| `ring-4` | `box-shadow: var(--ring-inset, ) 0 0 0 4px var(--ring-color, rgb(59 130 246 / 0.5))` |
| `ring-8` | `box-shadow: var(--ring-inset, ) 0 0 0 8px var(--ring-color, rgb(59 130 246 / 0.5))` |
| `ring-inset` | `--ring-inset: inset` |
| `ring-{color}` | `--ring-color: {value}` |
| `opacity-0` | Fully transparent |
| `opacity-{5,10,15,20,25,30,35,40,45,50,55,60,65,70,75,80,85,90,95,100}` | Opacity values (multiples of 5) |

### Outline

| Utility | Description |
| --- | --- |
| `outline` | `outline-style: solid` |
| `outline-none` | `outline: 2px solid transparent; outline-offset: 2px` |
| `outline-dashed` | `outline-style: dashed` |
| `outline-dotted` | `outline-style: dotted` |
| `outline-double` | `outline-style: double` |
| `outline-0` | `outline-width: 0px` |
| `outline-1` | `outline-width: 1px` |
| `outline-2` | `outline-width: 2px` |
| `outline-4` | `outline-width: 4px` |
| `outline-8` | `outline-width: 8px` |
| `outline-offset-0` | `outline-offset: 0px` |
| `outline-offset-1` | `outline-offset: 1px` |
| `outline-offset-2` | `outline-offset: 2px` |
| `outline-offset-4` | `outline-offset: 4px` |
| `outline-offset-8` | `outline-offset: 8px` |

### Aspect Ratio

| Utility | Description |
| --- | --- |
| `aspect-auto` | `aspect-ratio: auto` |
| `aspect-square` | `aspect-ratio: 1 / 1` |
| `aspect-video` | `aspect-ratio: 16 / 9` |

### Backdrop Filters

| Utility | Description |
| --- | --- |
| `backdrop-blur-none` | `backdrop-filter: blur(0)` |
| `backdrop-blur-sm` | `backdrop-filter: blur(4px)` |
| `backdrop-blur` | `backdrop-filter: blur(8px)` |
| `backdrop-blur-md` | `backdrop-filter: blur(12px)` |
| `backdrop-blur-lg` | `backdrop-filter: blur(16px)` |
| `backdrop-blur-xl` | `backdrop-filter: blur(24px)` |
| `backdrop-blur-2xl` | `backdrop-filter: blur(40px)` |
| `backdrop-blur-3xl` | `backdrop-filter: blur(64px)` |

### Transitions & Animations

| Utility | Description |
| --- | --- |
| `transition-none` | `transition: none` |
| `transition` | `transition-property: all; transition-timing-function: ease-in-out; transition-duration: var(--transition-duration, 150ms)` |
| `transition-all` | `transition-property: all; transition-timing-function: ease-in-out; transition-duration: var(--transition-duration, 150ms)` |
| `transition-opacity` | `transition-property: opacity; transition-timing-function: ease-in-out; transition-duration: var(--transition-duration, 150ms)` |
| `transition-transform` | `transition-property: transform; transition-timing-function: ease-in-out; transition-duration: var(--transition-duration, 150ms)` |
| `transition-shadow` | `transition-property: box-shadow; transition-timing-function: ease-in-out; transition-duration: var(--transition-duration, 150ms)` |
| `transition-colors` | `transition-property: color, background-color, border-color, text-decoration-color, fill, stroke; transition-timing-function: ease-in-out; transition-duration: var(--transition-duration, 150ms)` |
| `animate-none` | `animation: none` |
| `animate-spin` | `animation: spin 1s linear infinite` |
| `animate-ping` | `animation: ping 1s cubic-bezier(0, 0, 0.2, 1) infinite` |
| `animate-pulse` | `animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite` |
| `duration-{25,50,75,100,150,200,300,500,700,1000}` | Transition duration in milliseconds |

### Interactivity

| Utility | Description |
| --- | --- |
| `cursor-auto` | `cursor: auto` |
| `cursor-default` | `cursor: default` |
| `cursor-pointer` | `cursor: pointer` |
| `cursor-wait` | `cursor: wait` |
| `cursor-text` | `cursor: text` |
| `cursor-move` | `cursor: move` |
| `cursor-help` | `cursor: help` |
| `cursor-not-allowed` | `cursor: not-allowed` |
| `cursor-none` | `cursor: none` |
| `cursor-context-menu` | `cursor: context-menu` |
| `cursor-progress` | `cursor: progress` |
| `cursor-cell` | `cursor: cell` |
| `cursor-crosshair` | `cursor: crosshair` |
| `cursor-vertical-text` | `cursor: vertical-text` |
| `cursor-alias` | `cursor: alias` |
| `cursor-copy` | `cursor: copy` |
| `cursor-no-drop` | `cursor: no-drop` |
| `cursor-grab` | `cursor: grab` |
| `cursor-grabbing` | `cursor: grabbing` |
| `cursor-all-scroll` | `cursor: all-scroll` |
| `cursor-col-resize` | `cursor: col-resize` |
| `cursor-row-resize` | `cursor: row-resize` |
| `cursor-n-resize` | `cursor: n-resize` |
| `cursor-e-resize` | `cursor: e-resize` |
| `cursor-s-resize` | `cursor: s-resize` |
| `cursor-w-resize` | `cursor: w-resize` |
| `cursor-ne-resize` | `cursor: ne-resize` |
| `cursor-nw-resize` | `cursor: nw-resize` |
| `cursor-se-resize` | `cursor: se-resize` |
| `cursor-sw-resize` | `cursor: sw-resize` |
| `cursor-ew-resize` | `cursor: ew-resize` |
| `cursor-ns-resize` | `cursor: ns-resize` |
| `cursor-nesw-resize` | `cursor: nesw-resize` |
| `cursor-nwse-resize` | `cursor: nwse-resize` |
| `cursor-zoom-in` | `cursor: zoom-in` |
| `cursor-zoom-out` | `cursor: zoom-out` |
| `touch-auto` | `touch-action: auto` |
| `touch-none` | `touch-action: none` |
| `touch-manipulation` | `touch-action: manipulation` |
| `touch-pan-x` | `--pan-x: pan-x; touch-action: var(--pan-x, ) var(--pan-y, ) var(--pinch-zoom, )` |
| `touch-pan-left` | `--pan-x: pan-left; touch-action: var(--pan-x, ) var(--pan-y, ) var(--pinch-zoom, )` |
| `touch-pan-right` | `--pan-x: pan-right; touch-action: var(--pan-x, ) var(--pan-y, ) var(--pinch-zoom, )` |
| `touch-pan-y` | `--pan-y: pan-y; touch-action: var(--pan-x, ) var(--pan-y, ) var(--pinch-zoom, )` |
| `touch-pan-up` | `--pan-y: pan-up; touch-action: var(--pan-x, ) var(--pan-y, ) var(--pinch-zoom, )` |
| `touch-pan-down` | `--pan-y: pan-down; touch-action: var(--pan-x, ) var(--pan-y, ) var(--pinch-zoom, )` |
| `touch-pinch-zoom` | `--pinch-zoom: pinch-zoom; touch-action: var(--pan-x, ) var(--pan-y, ) var(--pinch-zoom, )` |
| `select-none` | `user-select: none` |
| `select-all` | `user-select: all` |
| `pointer-events-auto` | `pointer-events: auto` |
| `pointer-events-none` | `pointer-events: none` |
| `resize` | `resize: both` |
| `resize-x` | `resize: horizontal` |
| `resize-y` | `resize: vertical` |
| `resize-none` | `resize: none` |

### Typography

| Utility | Description |
| --- | --- |
| `font-mono` | `font-family: monospace` |
| `font-sans` | `font-family: sans-serif` |
| `font-serif` | `font-family: serif` |
| `font-cursive` | `font-family: cursive` |
| `text-xs` | `font-size: .75rem; line-height: calc(1 / 0.75)` |
| `text-sm` | `font-size: .875rem; line-height: calc(1.25 / 0.875)` |
| `text-base` | `font-size: 1rem; line-height: calc(1.5 / 1)` |
| `text-lg` | `font-size: 1.125rem; line-height: calc(1.75 / 1.125)` |
| `text-xl` | `font-size: 1.25rem; line-height: calc(1.75 / 1.25)` |
| `text-2xl` | `font-size: 1.5rem; line-height: calc(2 / 1.5)` |
| `text-3xl` | `font-size: 1.875rem; line-height: calc(2.25 / 1.875)` |
| `text-4xl` | `font-size: 2.25rem; line-height: calc(2.5 / 2.25)` |
| `text-5xl` | `font-size: 3rem; line-height: 1` |
| `text-6xl` | `font-size: 3.75rem; line-height: 1` |
| `text-7xl` | `font-size: 4.5rem; line-height: 1` |
| `font-thin` | `font-weight: 100` |
| `font-extralight` | `font-weight: 200` |
| `font-light` | `font-weight: 300` |
| `font-normal` | `font-weight: 400` |
| `font-medium` | `font-weight: 500` |
| `font-semibold` | `font-weight: 600` |
| `font-bold` | `font-weight: 700` |
| `font-extrabold` | `font-weight: 800` |
| `font-black` | `font-weight: 900` |
| `tabular-nums` | `font-variant-numeric: tabular-nums` |
| `normal-nums` | `font-variant-numeric: normal` |
| `italic` | `font-style: italic` |
| `not-italic` | `font-style: normal` |
| `tracking-tighter` | `letter-spacing: -0.05em` |
| `tracking-tight` | `letter-spacing: -0.025em` |
| `tracking-normal` | `letter-spacing: 0` |
| `tracking-wide` | `letter-spacing: 0.025em` |
| `tracking-wider` | `letter-spacing: 0.05em` |
| `tracking-widest` | `letter-spacing: 0.1em` |
| `leading-none` | `line-height: 1` |
| `leading-tight` | `line-height: 1.25` |
| `leading-snug` | `line-height: 1.375` |
| `leading-normal` | `line-height: 1.5` |
| `leading-relaxed` | `line-height: 1.625` |
| `leading-loose` | `line-height: 2` |
| `text-left` | `text-align: left` |
| `text-right` | `text-align: right` |
| `text-center` | `text-align: center` |
| `text-justify` | `text-align: justify` |
| `underline` | `text-decoration: underline` |
| `decoration-none` | `text-decoration: none` |
| `line-through` | `text-decoration: line-through` |
| `uppercase` | `text-transform: uppercase` |
| `lowercase` | `text-transform: lowercase` |
| `capitalize` | `text-transform: capitalize` |
| `truncate` | `white-space: nowrap; overflow: hidden; text-overflow: ellipsis` |
| `text-elipsis` | `text-overflow: ellipsis` |
| `text-clip` | `text-overflow: clip` |
| `text-wrap` | `text-wrap: wrap` |
| `text-nowrap` | `text-wrap: nowrap` |
| `text-balance` | `text-wrap: balance` |
| `text-pretty` | `text-wrap: pretty` |
| `whitespace-normal` | `white-space: normal` |
| `whitespace-nowrap` | `white-space: nowrap` |
| `whitespace-pre` | `white-space: pre` |
| `whitespace-pre-line` | `white-space: pre-line` |
| `whitespace-pre-wrap` | `white-space: pre-wrap` |
| `whitespace-break-spaces` | `white-space: break-spaces` |

### Flexbox & Layout

| Utility | Description |
| --- | --- |
| `flex` | `display: flex` |
| `flex-1` | `flex: 1 1 0%` |
| `flex-row` | `flex-direction: row` |
| `flex-col` | `flex-direction: column` |
| `flex-row-reverse` | `flex-direction: row-reverse` |
| `flex-col-reverse` | `flex-direction: column-reverse` |
| `flex-wrap` | `flex-wrap: wrap` |
| `flex-wrap-reverse` | `flex-wrap: wrap-reverse` |
| `flex-nowrap` | `flex-wrap: nowrap` |
| `justify-start` | `justify-content: flex-start` |
| `justify-end` | `justify-content: flex-end` |
| `justify-center` | `justify-content: center` |
| `justify-between` | `justify-content: space-between` |
| `justify-around` | `justify-content: space-around` |
| `justify-evenly` | `justify-content: space-evenly` |
| `justify-stretch` | `justify-content: stretch` |
| `items-start` | `align-items: flex-start` |
| `items-end` | `align-items: flex-end` |
| `items-center` | `align-items: center` |
| `items-stretch` | `align-items: stretch` |
| `flex-grow` | `flex-grow: 1` |
| `flex-shrink` | `flex-shrink: 1` |
| `flex-none` | `flex: none` |
| `flex-auto` | `flex: 1 1 auto` |
| `flex-initial` | `flex: 0 1 auto` |
| `grow` | `flex-grow: 1` |
| `grow-0` | `flex-grow: 0` |
| `shrink` | `flex-shrink: 1` |
| `shrink-0` | `flex-shrink: 0` |
| `self-auto` | `align-self: auto` |
| `self-start` | `align-self: flex-start` |
| `self-end` | `align-self: flex-end` |
| `self-center` | `align-self: center` |
| `self-stretch` | `align-self: stretch` |
| `self-baseline` | `align-self: baseline` |
| `content-normal` | `align-content: normal` |
| `content-start` | `align-content: flex-start` |
| `content-end` | `align-content: flex-end` |
| `content-center` | `align-content: center` |
| `content-between` | `align-content: space-between` |
| `content-around` | `align-content: space-around` |
| `content-evenly` | `align-content: space-evenly` |
| `content-stretch` | `align-content: stretch` |
| `items-baseline` | `align-items: baseline` |
| `gap-0` | No gap |
| `gap-`, `gap-x-`, `gap-y-`, `space-x-`, `space-y-` with `0.5`, `1.5`, `2.5`, `3.5` | Half steps (0.125rem - 0.875rem) |
| `gap-{1-512}` | Gap in rem units (0.25rem increments) |
| `gap-{1-512}px` | Gap in pixels |
| `gap-x-{1-512}` | Horizontal gap in rem units |
| `gap-y-{1-512}` | Vertical gap in rem units |
| `gap-x-{1-512}px` | Horizontal gap in pixels |
| `gap-y-{1-512}px` | Vertical gap in pixels |
| `space-x-{0-512}` | Horizontal spacing between children (rem) |
| `space-y-{0-512}` | Vertical spacing between children (rem) |
| `space-x-{0-512}px` | Horizontal spacing between children (px) |
| `space-y-{0-512}px` | Vertical spacing between children (px) |
| `divide-x` | Add 1px vertical border between horizontal children |
| `divide-y` | Add 1px horizontal border between vertical children |
| `divide-x-{0,2,4,8}` | Vertical border width between horizontal children |
| `divide-y-{0,2,4,8}` | Horizontal border width between vertical children |
| `divide-solid` | Solid border style for dividers |
| `divide-dashed` | Dashed border style for dividers |
| `divide-dotted` | Dotted border style for dividers |
| `divide-none` | Remove divider borders |

### Grid Layout

| Utility | Description |
| --- | --- |
| `grid` | `display: grid` |
| `place-items-start` | `place-items: start` |
| `place-items-end` | `place-items: end` |
| `place-items-center` | `place-items: center` |
| `place-items-baseline` | `place-items: baseline` |
| `place-items-stretch` | `place-items: stretch` |
| `justify-items-start` | `justify-items: start` |
| `justify-items-end` | `justify-items: end` |
| `justify-items-center` | `justify-items: center` |
| `justify-items-stretch` | `justify-items: stretch` |
| `grid-flow-row` | `grid-auto-flow: row` |
| `grid-flow-col` | `grid-auto-flow: column` |
| `grid-flow-dense` | `grid-auto-flow: dense` |
| `grid-flow-row-dense` | `grid-auto-flow: row dense` |
| `grid-flow-col-dense` | `grid-auto-flow: column dense` |
| `auto-cols-auto` | `grid-auto-columns: auto` |
| `auto-cols-min` | `grid-auto-columns: min-content` |
| `auto-cols-max` | `grid-auto-columns: max-content` |
| `auto-cols-fr` | `grid-auto-columns: minmax(0, 1fr)` |
| `auto-rows-auto` | `grid-auto-rows: auto` |
| `auto-rows-min` | `grid-auto-rows: min-content` |
| `auto-rows-max` | `grid-auto-rows: max-content` |
| `auto-rows-fr` | `grid-auto-rows: minmax(0, 1fr)` |
| `grid-cols-{1-12}` | `grid-template-columns: repeat(n, minmax(0, 1fr))` |
| `grid-cols-none` | `grid-template-columns: none` |
| `col-span-{1-12}` | `grid-column: span n / span n` |
| `col-span-full` | `grid-column: 1 / -1` |
| `col-start-{1-13}` | `grid-column-start: n` |
| `col-end-{1-13}` | `grid-column-end: n` |
| `col-start/end-auto` | `grid-column-start/end: auto` |
| `grid-rows-{1-12}` | `grid-template-rows: repeat(n, minmax(0, 1fr))` |
| `grid-rows-none` | `grid-template-rows: none` |
| `row-span-{1-12}` | `grid-row: span n / span n` |
| `row-span-full` | `grid-row: 1 / -1` |
| `row-start-{1-13}` | `grid-row-start: n` |
| `row-end-{1-13}` | `grid-row-end: n` |
| `row-start/end-auto` | `grid-row-start/end: auto` |

### Position & Inset

| Utility | Description |
| --- | --- |
| `relative` | `position: relative` |
| `fixed` | `position: fixed` |
| `absolute` | `position: absolute` |
| `sticky` | `position: sticky` |
| `object-contain` | `object-fit: contain` |
| `object-cover` | `object-fit: cover` |
| `object-fill` | `object-fit: fill` |
| `object-none` | `object-fit: none` |
| `inset-auto` | `inset: auto` |
| `inset-x-auto` | `left: auto; right: auto` |
| `inset-y-auto` | `top: auto; bottom: auto` |
| `inset-{0-512}`, `inset-x-{0-512}`, `inset-y-{0-512}`, `top-{0-512}`, `bottom-{0-512}`, `left-{0-512}`, `right-{0-512}` | Position in rem units (0.25rem increments, plus half steps `0.5`, `1.5`, `2.5`, `3.5`) |
| `inset-{0-512}px`, `inset-x-{0-512}px`, `inset-y-{0-512}px`, `top-{0-512}px`, `bottom-{0-512}px`, `left-{0-512}px`, `right-{0-512}px` | Position in pixels |
| `inset-{1-100}%`, `inset-x-{1-100}%`, `inset-y-{1-100}%`, `top-{1-100}%`, `bottom-{1-100}%`, `left-{1-100}%`, `right-{1-100}%` | Position in percentages |
| `top-auto`, `bottom-auto`, `left-auto`, `right-auto` | Auto positioning |
| `z-{5,10,15,20,25,30,35,40,45,50,55,60,65,70,75,80,85,90,95,100}` | Z-index values |

### Display & Visibility

| Utility | Description |
| --- | --- |
| `block` | `display: block` |
| `contents` | `display: contents` |
| `inline` | `display: inline` |
| `inline-block` | `display: inline-block` |
| `inline-flex` | `display: inline-flex` |
| `inline-grid` | `display: inline-grid` |
| `table` | `display: table` |
| `table-row` | `display: table-row` |
| `table-cell` | `display: table-cell` |
| `visible` | `visibility: visible` |
| `invisible` | `visibility: hidden` |
| `collapse` | `visibility: collapse` |
| `hidden` | `display: none` |

### Overflow & Scrolling

| Utility | Description |
| --- | --- |
| `overflow-auto` | `overflow: auto` |
| `overflow-x-auto` | `overflow-x: auto` |
| `overflow-y-auto` | `overflow-y: auto` |
| `overflow-hidden` | `overflow: hidden` |
| `overflow-x-hidden` | `overflow-x: hidden` |
| `overflow-y-hidden` | `overflow-y: hidden` |
| `overflow-visible` | `overflow: visible` |
| `overscroll-auto` | `overscroll-behavior: auto` |
| `overscroll-contain` | `overscroll-behavior: contain` |
| `overscroll-none` | `overscroll-behavior: none` |
| `overscroll-x-auto` | `overscroll-behavior-x: auto` |
| `overscroll-x-contain` | `overscroll-behavior-x: contain` |
| `overscroll-x-none` | `overscroll-behavior-x: none` |
| `overscroll-y-auto` | `overscroll-behavior-y: auto` |
| `overscroll-y-contain` | `overscroll-behavior-y: contain` |
| `overscroll-y-none` | `overscroll-behavior-y: none` |

### Backgrounds

| Utility | Description |
| --- | --- |
| `bg-auto` | `background-size: auto` |
| `bg-cover` | `background-size: cover` |
| `bg-contain` | `background-size: contain` |
| `bg-center` | `background-position: center` |
| `bg-top` | `background-position: top` |
| `bg-bottom` | `background-position: bottom` |
| `bg-left` | `background-position: left` |
| `bg-right` | `background-position: right` |
| `bg-left-top` | `background-position: left top` |
| `bg-left-bottom` | `background-position: left bottom` |
| `bg-right-top` | `background-position: right top` |
| `bg-right-bottom` | `background-position: right bottom` |
| `bg-no-repeat` | `background-repeat: no-repeat` |
| `bg-fixed` | `background-attachment: fixed` |
| `bg-local` | `background-attachment: local` |
| `bg-scroll` | `background-attachment: scroll` |

### Lists

| Utility | Description |
| --- | --- |
| `list-item` | `display: list-item` |
| `list-none` | `list-style-type: none` |
| `list-disc` | `list-style-type: disc` |
| `list-decimal` | `list-style-type: decimal` |

### Vertical Alignment

| Utility | Description |
| --- | --- |
| `align-baseline` | `vertical-align: baseline` |
| `align-top` | `vertical-align: top` |
| `align-middle` | `vertical-align: middle` |
| `align-bottom` | `vertical-align: bottom` |
| `align-text-top` | `vertical-align: text-top` |
| `align-text-bottom` | `vertical-align: text-bottom` |

### Viewport Sizing

| Utility | Description |
| --- | --- |
| `min-h-screen` | `min-height: 100vh` |
| `max-h-screen` | `max-height: 100vh` |
| `min-w-screen` | `min-width: 100vw` |
| `h-dvh` | `height: 100dvh` |
| `h-svh` | `height: 100svh` |
| `h-lvh` | `height: 100lvh` |
| `w-dvw` | `width: 100dvw` |
| `w-svw` | `width: 100svw` |
| `w-lvw` | `width: 100lvw` |
| `min-h-dvh` | `min-height: 100dvh` |
| `min-h-svh` | `min-height: 100svh` |
| `min-h-lvh` | `min-height: 100lvh` |

### Accessibility

| Utility | Description |
| --- | --- |
| `sr-only` | `position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border-width: 0` |
| `not-sr-only` | `position: static; width: auto; height: auto; padding: 0; margin: 0; overflow: visible; clip: auto; white-space: normal` |

### Other Utilities

| Utility | Description |
| --- | --- |
| `no-underline` | `text-decoration: none` |
| `float-left` | `float: left` |
| `float-right` | `float: right` |
| `float-none` | `float: none` |
| `clear-left` | `clear: left` |
| `clear-right` | `clear: right` |
| `clear-both` | `clear: both` |
| `clear-none` | `clear: none` |
| `break-normal` | `overflow-wrap: normal; word-break: normal` |
| `break-words` | `overflow-wrap: break-word` |
| `break-all` | `word-break: break-all` |
| `break-keep` | `word-break: keep-all` |
| `box-border` | `box-sizing: border-box` |
| `box-content` | `box-sizing: content-box` |
| `appearance-none` | `appearance: none; -webkit-appearance: none; -moz-appearance: none` |
| `text-{0-99}px` | Font size in pixels (e.g., `text-12px`, `text-16px`) |
| `text-{0-24.75}rem` | Font size in rem units (0.25rem increments) |

## Custom Values

When you need a value outside the design scale, use bracket notation as an escape hatch. Custom values are automatically supported when using `css="utils"` — no extra configuration needed.

### Syntax

```html
<div class="w-[133px] mt-[2rem] max-w-[900px]">
<div class="grid grid-cols-[max-content_minmax(0,max-content)_max-content]">
```

An underscore in a bracket value becomes a space.

A custom property can be written in parentheses instead, as in Tailwind v4: `bg-(--brand)` is `bg-[var(--brand)]`, and `-mt-(--gap)` negates it with `calc()`. `text-(…)` and `border-(…)` default to a color; prefix the variable with `length:` for the size meaning, as in `text-(length:--fs-lg)`.

Color values take an opacity modifier in either form: `bg-(--brand)/20` and `bg-[#1a7f37]/20` mix the color with transparency through `color-mix()`.

### Supported Properties

| Prefix | CSS Property |
|--------|--------------|
| `w-` | width |
| `h-` | height |
| `min-w-`, `min-h-` | min-width, min-height |
| `max-w-`, `max-h-` | max-width, max-height |
| `m-`, `mt-`, `mr-`, `mb-`, `ml-` | margin |
| `mx-`, `my-` | margin-inline, margin-block |
| `p-`, `pt-`, `pr-`, `pb-`, `pl-` | padding |
| `px-`, `py-` | padding-inline, padding-block |
| `inset-`, `inset-x-`, `inset-y-` | inset, inset-inline, inset-block |
| `top`, `right`, `bottom`, `left` | positioning |
| `gap-`, `gap-x-`, `gap-y-` | gap |
| `grid-cols-`, `grid-rows-` | grid-template-columns, grid-template-rows |
| `rounded-` | border-radius |
| `leading-` | line-height |
| `text-` | font-size for a length or size keyword, otherwise color |
| `z-` | z-index |
| `bg-` | background-color |
| `border-` | border-width for a length or width keyword, otherwise border-color |

### Variants

Custom values support pseudo-states, responsive breakpoints, and dark mode, stacked or not:

```html
<div class="hover:w-[200px] md:max-w-[900px] dark:bg-[#333] dark:md:hover:bg-[#444] md:p-(--gutter)">
```

### Binding

Rules are injected as Mancha renders the classes, so custom values work in the `class` attribute and in `:class` alike, including values that only appear after a state change.

Markup that Mancha did not render is the exception: it is never scanned, so call `scanAndInject(root)` after inserting it yourself.

### Limitations

**Browser only**: Custom values and theme names require the CSSStyleSheet API and are not available in Worker or SSR environments. Server-rendered markup gets its rules when the browser scans it.

**Unresolvable classes are reported**: a class that reaches on-demand injection and matches no rule logs `No CSS rule for class: ...` once for the life of the page. That covers a typo or a color outside the palette (`hover:bg-brand-500`), and also anything Mancha does not implement — a variant it does not know (`active:`, `group-hover:`), or a bracket value on a property it does not map (`outline-[3px]`). With utils CSS in the document, any plain `text-`, `bg-`, `border-`, `fill-`, `divide-`, `ring-` or `rounded-` class is reported too unless it is a built-in utility, a [theme name](#theme-colors) or named by a rule in one of the page's readable sheets. That covers a typo (`bg-brnad`) and Tailwind utilities Mancha lacks (`bg-clip-text`, `text-ellipsis`); a class used only as a script hook should avoid those prefixes, and one styled only by a cross-origin sheet is reported because its rules cannot be read. Each of those does nothing, which is what the message is for. Sheets that arrive later are picked up, so a late-loading sheet defining the class still works.

**Restricted characters**: a bracket value may only contain letters, digits, `_`, `-`, `#`, `.`, `%`, `+`, `*`, `/`, `,`, `!` and balanced parentheses, and may not contain `/*`. Anything else (`;`, braces, quotes, backslashes, `:`, …) makes the class unresolvable, so a value cannot break out of its declaration.

**Injected after the utilities**: custom-value rules come after the static utilities, so they win over any of them setting the same property: `p-[10px] pt-0` keeps the 10px top padding, and `rounded-[12px] rounded-l-none` keeps every corner rounded. In the injected sheet, rules without a variant come before every variant rule, so `bg-[#0f0] md:bg-[#00f]` and `bg-brand md:bg-red-500` switch at the breakpoint; within each group, rules keep the order Mancha first encounters each class on the page.

### When to Use

**Prefer the design scale** for consistency. Use custom values for:
- Matching external constraints (third-party widgets, embeds)
- One-off pixel-perfect adjustments
- Rapid prototyping (replace with scale values later)

### Dynamic Content

Content rendered by Mancha is scanned automatically. Markup produced by anything else (raw `innerHTML`, a third-party widget) is not, so scan it yourself with `scanAndInject(root)`:

```js
import { scanAndInject } from "mancha/browser";

widget.mount(container); // Third-party code writes into the container.
scanAndInject(container);
```

Re-scanning an already-scanned tree is safe: each rule is injected once, and rules are re-injected if the stylesheet element is removed from the document.

Two limitations:

- **ESM only**: `scanAndInject` is exported from the module build, not from the global bundle loaded via a `<script>` tag.
- **No shadow DOM**: `querySelectorAll` does not pierce a shadow root, so scanning a host element finds nothing inside it. Scanning the shadow root itself does inject rules, but they land in the main document's stylesheet, where shadow-boundary scoping stops them from applying. Style shadow content with its own stylesheet instead.

## Getting the Rules as Text

`injectCss` appends the stylesheets to `document.head`, which is the right thing almost always. When you need the CSS itself rather than a style tag in the head, each stylesheet is also exported as a function returning its text:

```js
import { basicCssRules, minimalCssRules, utilsCssRules } from "mancha/browser";

minimalCssRules(); // Same rules as injectCss(["minimal"]).
basicCssRules(); // The reset half of injectCss(["utils"]).
utilsCssRules(); // The utility-class half of injectCss(["utils"]).
```

They take no arguments, touch no DOM, and return the same text on every call, so they can also run at build time or on the server. The two cases that need them:

- **Shadow DOM**: rules in `document.head` do not cross a shadow boundary, so give the shadow root its own stylesheet built from these.
- **Serving the CSS yourself**: write the text to a file at build time and link it, rather than shipping the rules inside the JavaScript bundle.

Note that these are the full stylesheets. Rules for custom values like `w-[200px]` are injected on demand as Mancha renders them and are not part of this text.

--- 

*Generated automatically from `src/css_gen_utils.ts`*
