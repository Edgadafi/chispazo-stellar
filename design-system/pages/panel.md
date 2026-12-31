# Panel Page Overrides

> **PROJECT:** ChIspA
> **Generated:** 2026-12-30
> **Page Type:** Unified demo panel

> Rules in this file override `design-system/MASTER.md` only where noted.

---

## Page-Specific Rules

- One panel at `/` with three views: Cliente, Comercio, and ChIspA.
- Keep the existing dark ChIspA panel, IBM Plex Sans, gold primary actions, and 44px controls.
- Tabs use `role="tablist"` and stay usable with the keyboard. No emoji icons.
- Visible focus, `cursor: pointer` on tabs, buttons, and links, and `prefers-reduced-motion` follow the master file.
- Layout must work at 375px, 768px, 1024px, and 1440px without horizontal scroll.
- Dedicated routes `/cliente`, `/comercio`, and `/chispa` stay available.
- Language toggle sits at the top of each page. Spanish is the default. English is optional.
- Toggle buttons keep 44px height, gold outline, visible focus, and `aria-pressed`.
