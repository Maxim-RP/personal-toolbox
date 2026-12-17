# Design

## Visual language

Use English throughout the interface and system fonts on every platform. Aim for an Apple-inspired visual language through clear hierarchy, restrained color, and generous spacing. Create original layouts and controls. Start with a single-column mobile layout and add space or columns where they improve desktop workflows. Account for narrow screens, zoom, touch input, and iPhone safe areas where they affect controls.

Keep color, typography, spacing, borders, radii, focus indicators, and feedback colors in shared CSS custom properties. Use semantic tokens such as surface, text, and error so light and dark themes can share component styles. Follow the system color scheme automatically and check readability, focus, and feedback in both themes.

## Shared UI and component contracts

Prefer labeled native controls and semantic HTML. Reuse shared patterns for recurring interactions such as file selection, actions, and status messages. When a Web Component is justified, document its public attributes, properties, events, slots, and styling hooks as applicable. Preserve those contracts where practical and follow the approval rule for changes in [AGENTS.md](AGENTS.md).

Keep common styles and behavior in Shared UI so improvements reach every utility that uses them. Scope utility styles to each utility's own layout and content. Customize shared components through their documented tokens or styling hooks. Shared component internals are private to the component.

## Interaction and accessibility

- Give inputs visible labels, use consistent action names, and place validation messages near the relevant controls. Give icon-only actions accessible names.
- Support keyboard operation, logical focus order, and visible focus. When navigation replaces the main view, place focus where keyboard and screen-reader users can resume.
- Communicate progress, success, and errors with text as well as color. Announce meaningful dynamic status changes to assistive technology and give users a clear way to recover when an action fails.
- Use WCAG 2.2 AA as the accessibility target. Honor reduced-motion preferences and check contrast, zoom, text resizing, and touch target spacing. Verify common interactions at mobile and desktop widths in both themes.

## Component showcase

The standalone [component showcase](ui/showcase.html) uses the shared styles and interaction modules. See the [Design System guide](ui/README.md) for local serving instructions, component contracts, and guidance on adding shared patterns.

Workspace utilities can use a wide, two-panel layout with independently scrollable work areas. Use equal initial widths, a labeled, keyboard-operable divider, and a single-column fallback. Keep common navigation and theme controls in the shell. The standalone showcase has a working divider example.
