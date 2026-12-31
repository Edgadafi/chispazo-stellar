const tabs = [...document.querySelectorAll('[role="tab"]')];
const views = [...document.querySelectorAll('[role="tabpanel"]')];

function show(name) {
  for (const tab of tabs) {
    const selected = tab.dataset.view === name;
    tab.setAttribute("aria-selected", selected ? "true" : "false");
    tab.tabIndex = selected ? 0 : -1;
  }
  for (const view of views) {
    view.hidden = view.dataset.view !== name;
  }
  if (location.hash !== `#${name}`) history.replaceState(null, "", `#${name}`);
}

function currentView() {
  const hash = location.hash.replace("#", "");
  return tabs.some((tab) => tab.dataset.view === hash) ? hash : "cliente";
}

for (const tab of tabs) {
  tab.addEventListener("click", () => show(tab.dataset.view || "cliente"));
  tab.addEventListener("keydown", (event) => {
    const index = tabs.indexOf(tab);
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next = event.key === "ArrowRight"
      ? tabs[(index + 1) % tabs.length]
      : tabs[(index - 1 + tabs.length) % tabs.length];
    next?.focus();
    show(next?.dataset.view || "cliente");
  });
}

window.addEventListener("hashchange", () => show(currentView()));
show(currentView());

document.getElementById("try-sale")?.addEventListener("click", () => {
  show("cliente");
  const input = document.getElementById("cliente-text");
  input?.focus();
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  input?.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
});
