# Look editors: what the current ones do, and what this prototype takes

A survey for Round 15 (DECISIONS-PROVISIONAL.md), made before the look editor in `public/style/` was rebuilt. Each
entry says what the editor does that matters here and what is taken. Where a claim comes from a page read this round,
the page is linked; the rest is from knowing the product, and says so. Nothing's UI is copied.

## Design tools

**Figma** (from knowing it; help centre: https://help.figma.com).

- Its property panel is grouped by what a designer thinks about (layout, fill, stroke, effects), not by CSS property.
- Numeric labels scrub when dragged.
- Auto layout has a 3×3 alignment box, a direction toggle, and gap and padding fields. Padding and spacing can also be
  dragged on the canvas.
- Corner radius is dragged from handles inside the frame's corners.
- Effects (shadows) are a list of layers, each with x, y, blur, spread and colour.
- The colour picker has a saturation and brightness area, a hue strip and an alpha strip. It also has hex, RGB, HSL and
  HSB entry, an eyedropper, and document colours and styles as swatches.

Taken:

- groups named by intent
- scrubbable labels
- the 3×3 alignment box
- padding handles on the canvas
- corner handles
- shadows as a layer list
- the picker's anatomy: area, hue, alpha, entry, eyedropper, swatches

**Webflow** (from knowing it; https://university.webflow.com).

- Its style panel styles a class, not an element. Changing a class changes every element that has it, and the selector
  field says which class is being changed.
- A state menu (hover, pressed, focused, and others) switches what is being edited. The canvas shows that state while
  it's being edited.
- The spacing box is a box-model diagram. Its values are dragged, and modifier keys drag opposite sides together or all
  four sides at once.
- When a value comes from elsewhere (inherited or from another class), the panel shows that with a colour.

Taken:

- scope as an explicit choice: this element, all like it, or the token
- states edited by forcing them in the preview
- a box diagram whose values drag, with Alt for both sides and Shift for all four
- set values shown apart from inherited ones

**Framer** (from knowing it).

- Hover and pressed states are variants of a component, edited visually.
- Its stack layout gives direction, distribution and gap as icon toggles.
- Inputs are sliders and scrubbers more often than typed fields.

Taken:

- direction and distribution as icon choices, not property names
- sliders where a value has a sensible range

**Penpot** (from knowing it; https://penpot.app).

- An open-source design tool whose flex and grid layouts map one to one onto CSS.
- It exports and inspects CSS, and it supports design tokens.

Taken: layout controls that write the CSS they show (flex and grid), with tokens as values a control can take.

## Editors over real code

**Utopia** (https://github.com/concrete-utopia/utopia, from knowing it).

- Design and code are one thing: canvas edits are code edits, and code edits show on the canvas.

Taken, as in Round 6:

- the stylesheet text is the one truth
- every control is an edit to the text, so the source view and the controls can't disagree

**Onlook** (https://github.com/onlook-dev/onlook, from knowing it).

- Visual editing of a running app: pick an element on the live page and change its style, which writes code (Tailwind
  classes).
- A layers tree and a style panel.

Taken: picking on the live page rather than on a copy, with the result as source.

**VisBug** (https://github.com/GoogleChromeLabs/ProjectVisBug, from knowing it).

- Direct manipulation on any page:
  - hover labels say what you'd select
  - margin and padding are shown as tinted areas over the element
  - arrow keys nudge them
- Picking blocks the page while a tool is on.

Taken:

- the hover label
- margin and padding drawn as tinted areas on the canvas, with handles
- arrow-key nudging

Not taken: blocking the page with no way through. Here a toggle and a held key let clicks reach the page.

**Browser devtools.** The Chrome colour picker docs were read this round:
https://developer.chrome.com/docs/devtools/css/color. Edge and WebAIM were read too:
https://learn.microsoft.com/en-us/microsoft-edge/devtools/accessibility/color-picker,
https://webaim.org/articles/contrast/devtools.

The colour picker:

- shows a contrast ratio against the element's background, and the docs say it suggests APCA-compliant values by default
- draws a line on the colour area that separates passing colours from failing ones
- has an eyedropper (C)
- handles HD colour spaces with a gamut boundary

The Styles pane:

- forces element states (`:hov`: hover, focus, active)
- has an editable box-model diagram
- has a flexbox editor of icon buttons

WebAIM notes the contrast picker isn't keyboard accessible.

Taken:

- contrast readout against the element's real background, both WCAG 2 and APCA
- a gamut indicator
- forced states
- the box diagram

Not taken: the picker you can't reach by keyboard. Every part here works from the keyboard.

## Theme editors

**Discord custom themes** (Nitro, desktop, since September 2025):

- dark or light
- up to five colours set with a colour field, a hue slider or a hex code
- a gradient direction slider
- a colour intensity slider
- sharing

Sources: https://discord.com/blog/bring-your-vibe-to-discord-with-new-themes-in-nitro,
https://alternativeto.net/news/2025/9/discord-introduces-custom-theme-support. Community requests on Discord's support
forum ask for per-element overrides, which it doesn't have.

Taken:

- the theme level is a handful of meaningful controls with the whole app previewed live
- light or dark is one switch
- the background can be a gradient

What the requests ask for, per-element overrides, is the element level here.

**Material Theme Builder**.

- From a source (key) colour it derives the whole scheme as tonal palettes.
- Each colour has an "on" counterpart chosen for contrast.
- It checks contrast for the core scheme colours.
- It exports tokens, `--md-sys-color-*` on the web.

Sources: https://m3.material.io/blog/material-theme-builder, https://material-web.dev/theming/color,
https://github.com/material-foundation/material-theme-builder.

Taken:

- a few inputs (accent, base, light or dark) from which every surface, line and text token is derived
- the text on the accent is chosen by contrast, not set by hand

Here the derivation is CSS itself (`oklch(from …)`, `light-dark()`, `color-mix()`) in the base styles, so a theme stays
a few declarations, and anything derived can still be set directly.

## Also used

- APCA: the SAPC-APCA 0.0.98G-4g constants (https://github.com/Myndex/SAPC-APCA) for the Lc readout.
- WCAG 2 contrast ratio: https://www.w3.org/TR/WCAG21/#contrast-minimum.
- OKLab and OKLCH: Björn Ottosson, https://bottosson.github.io/posts/oklab/.
- Font pairings are system font stacks only, after Modern Font Stacks (https://modernfontstacks.com). The policy allows
  no `@font-face`.
- EyeDropper API: https://developer.mozilla.org/en-US/docs/Web/API/EyeDropper_API (Chromium only). Elsewhere a colour
  is picked from the page's computed styles.
