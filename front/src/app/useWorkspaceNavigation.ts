import { useEffect, useRef, useState } from "react";

type Drawer = "library" | "sources";

const NARROW = "(max-width: 1049px)";
const MOBILE = "(max-width: 740px)";

function trapTab(event: KeyboardEvent, panel?: HTMLElement | null) {
  const controls = Array.from(
    panel?.querySelectorAll<HTMLButtonElement>("button:enabled") ?? [],
  ).filter((button) => button.getClientRects().length);
  const first = controls[0],
    last = controls.at(-1);
  if (
    first &&
    last &&
    document.activeElement === (event.shiftKey ? first : last)
  ) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

export function useWorkspaceNavigation() {
  const documentsButton = useRef<HTMLButtonElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const drawerTrigger = useRef<HTMLButtonElement>(null);
  const closeWorkspace = useRef<HTMLButtonElement>(null);
  const [drawer, setDrawer] = useState<Drawer>();
  const [menu, setMenu] = useState<"settings" | "documents">();
  const menuRoot = useRef<HTMLDivElement>(null);
  const closeSources = useRef<HTMLButtonElement>(null);
  const sidebar = drawer === "library";
  const showingSources = drawer === "sources";

  useEffect(() => {
    if (sidebar) closeWorkspace.current?.focus();
  }, [sidebar]);

  function dismissDocuments() {
    setMenu(undefined);
    documentsButton.current?.focus();
  }

  function openDrawer(
    panel: Drawer,
    trigger: HTMLButtonElement,
  ) {
    drawerTrigger.current = trigger;
    setDrawer(panel);
  }

  function dismissDrawer() {
    if (!drawer) return;
    setDrawer(undefined);
    requestAnimationFrame(() => drawerTrigger.current?.focus());
  }

  function reset() {
    setDrawer(undefined);
    setMenu(undefined);
  }

  useEffect(() => {
    const narrow = window.matchMedia(NARROW);
    const mobile = window.matchMedia(MOBILE);
    narrow.addEventListener("change", reset);
    mobile.addEventListener("change", reset);
    return () => {
      narrow.removeEventListener("change", reset);
      mobile.removeEventListener("change", reset);
    };
  }, []);

  useEffect(() => {
    function outside(event: Event) {
      if (!menu || menuRoot.current?.contains(event.target as Node)) return;
      if (menu === "documents" && event.type === "pointerdown")
        dismissDocuments();
      else setMenu(undefined);
    }
    function close(event: KeyboardEvent) {
      if (event.key === "Tab" && drawer) {
        const panel = (
          sidebar ? closeWorkspace : closeSources
        ).current?.closest("aside");
        trapTab(event, panel);
      }
      if (event.key !== "Escape") return;
      if (menu === "documents") dismissDocuments();
      else if (menu) {
        settingsButton.current?.focus();
        setMenu(undefined);
      } else dismissDrawer();
    }
    window.addEventListener("keydown", close);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      window.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [menu, drawer]);

  function revealSource(trigger: HTMLButtonElement) {
    if (window.matchMedia(NARROW).matches) openDrawer("sources", trigger);
  }

  return {
    drawer, sidebar, showingSources, openDrawer, dismissDrawer, revealSource,
    closeWorkspace, closeSources, reset,
    showDocuments: () => setMenu("documents"),
    settings: {
      open: menu === "settings",
      menuRoot,
      trigger: settingsButton,
      toggle: () => setMenu(menu === "settings" ? undefined : "settings"),
    },
    documents: {
      open: menu === "documents",
      menuRoot,
      documentsButton,
      toggle: () => setMenu(menu === "documents" ? undefined : "documents"),
      dismissDocuments,
    },
  };
}
