# Panel Page Overrides

> **PROJECT:** CHI$PAZ0
> **Generated:** 2026-12-30
> **Page Type:** Unified demo panel

> Rules in this file override `design-system/MASTER.md` only where noted.

---

## Page-Specific Rules

- One panel at `/` with three views: Cliente, Comercio, and ChIspA.
- First screen states the charge, no-wallet promise, then the real sale path: order, pay, receipt, restock.
- Tabs keep a visible subtitle on mobile. Do not hide the hint under 480px.
- Customer and pay views show the steps Pide, Paga, Recibo and update them from the real chat and charge status.
- Keep the write token available. The customer view still works without it.
- Keep the existing dark ChIspA panel as the default, IBM Plex Sans, gold primary actions, and 44px controls.
- A visible Oscuro/Claro theme toggle sits with the language toggle. Light theme uses the same gold actions, IBM Plex Sans, and 44px controls. Body text, muted text, links, and status colors stay at 4.5:1 or higher. Gold `#F59E0B` stays on filled buttons with dark text; links and outline controls on the light background use `#92400E`.
- Tabs use `role="tablist"` and stay usable with the keyboard. No emoji icons.
- Visible focus, `cursor: pointer` on tabs, buttons, and links, and `prefers-reduced-motion` follow the master file.
- Layout must work at 375px, 768px, 1024px, and 1440px without horizontal scroll.
- Dedicated routes `/cliente`, `/comercio`, and `/chispa` stay available.
- Language toggle sits at the top of each page. Spanish is the default. English is optional.
- Toggle buttons keep 44px height, gold outline, visible focus, and `aria-pressed`.
- The MVP name is exactly `CHI$PAZ0`. Show it once in the header, inside the chrome lockup. Do not translate the name. Do not repeat it as a second heading.
- Use the transparent chrome lockup `/logo-chrome-lockup.png` as the header brand on the dark theme. Keep the full coin, orbit, sparks, and wordmark. Do not box it in a square tile and do not shrink it to a cropped badge.
- On the light theme, use the transparent light lockup `/logo-chrome-lockup-light.png`. Show CHI$PAZ0 once in the visible lockup.
- Show the line `Para el comercio de calle en LATAM` under the lockup on every user-facing page. Do not translate that line.
- Keep `/logo-chrome.png` and `/logo-chrome-light.png` as the original source lockups.
- Header lockup stays unboxed. Scale it up slightly and keep the LATAM line close under the wordmark, with more space before the demo copy.
- When motion is allowed, the chrome coin catches a slow traveling highlight and a green token travels the orbit and returns. That cycle stands for money turning over. Do not strobe the sparks.
- When `prefers-reduced-motion: reduce`, hide the highlight and orbit motion and show the static lockup only.
