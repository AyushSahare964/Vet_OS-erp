import { useEffect } from "react";
import { useSearch } from "@tanstack/react-router";

/**
 * Opened with ?item=<itemCode> (e.g. from the Inventory Valuation popup): scrolls to the row/card
 * marked data-item-code and flashes it. `ready` = the list has loaded.
 */
export function useFocusItem(ready: boolean) {
  const { item } = useSearch({ strict: false }) as { item?: string };
  useEffect(() => {
    if (!item || !ready) return;
    const t = setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-item-code="${CSS.escape(item)}"]`);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      const flash = ["ring-2", "ring-primary", "bg-primary/15"];
      el.classList.add(...flash);
      setTimeout(() => el.classList.remove(...flash), 3500);
    }, 350);
    return () => clearTimeout(t);
  }, [item, ready]);
}
