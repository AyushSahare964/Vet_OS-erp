import React, { useState, useEffect, useMemo, useRef } from "react";
import { Search, Loader2, Plus, Check, AlertCircle, Package } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { getItemsFn } from "@/lib/mongodb/serverFns/inventory";
import { moveFocusFrom } from "@/lib/useKeyboardFormNav";
import { useInventory } from "@/components/erp/inventory/useInventoryStore";

export type CatalogueType = "medicine" | "injection" | "food" | "accessory" | "consumable";

export interface CatalogueSearchProps {
  /** Start with this text typed and the list open (re-searching from a picked item's name). */
  initialQuery?: string;
  type: CatalogueType;
  placeholder?: string;
  onSelect: (item: any) => void;
  excludeCodes?: string[];
  catalogItems?: any[];
  className?: string;
  autoClearOnSelect?: boolean;
  /** When false, the "+ Add custom" fallback button is hidden. Use false for stock-bound sections (Immediate, Injectable). Default true. */
  allowCustomAdd?: boolean;
}

/**
 * Filter items strictly by catalogue category to ensure strict catalogue separation.
 * Guardrail: Medicine search NEVER returns Food/Accessories, and vice-versa.
 */
export function filterByCatalogueType(items: any[], type: CatalogueType): any[] {
  if (!items || !Array.isArray(items)) return [];

  return items.filter((item) => {
    const pType = String(item.productType || "").toUpperCase();
    const cat = String(item.category || "").toLowerCase();

    if (type === "medicine") {
      // Must NOT be food or accessory
      if (pType === "FOOD" || pType === "ACCESSORY") return false;
      if (cat.includes("food") || cat.includes("accessory") || cat.includes("accessories")) return false;
      // Must be medicine / vaccine / pharmacy
      return (
        pType === "MEDICINE" ||
        cat === "medicine" ||
        cat === "vaccine" ||
        item.lineType === "Pharmacy" ||
        item.lineType === "Vaccine" ||
        (!pType && !cat)
      );
    }

    if (type === "injection") {
      // Must NOT be food or accessory
      if (pType === "FOOD" || pType === "ACCESSORY") return false;
      if (cat.includes("food") || cat.includes("accessory") || cat.includes("accessories")) return false;
      // Must be a dedicated Injection-type item, OR a legacy Medicine item whose dosage
      // form / name marks it as injectable (keeps pre-existing injectable stock reachable).
      const dosageForm = String(item.medicineDetails?.dosageForm || "").toLowerCase();
      const name = String(item.name || "").toLowerCase();
      return (
        pType === "INJECTION" ||
        cat === "injection" ||
        item.lineType === "Injection" ||
        item.lineType === "Vaccine" ||
        /inject|vaccine|vial/.test(dosageForm) ||
        /inject|vaccine/.test(name)
      );
    }

    if (type === "food") {
      // Must NOT be medicine or accessory
      if (pType === "MEDICINE" || pType === "ACCESSORY") return false;
      if (cat.includes("medicine") || cat.includes("vaccine") || cat.includes("accessory") || cat.includes("accessories")) return false;
      // Must be food
      return (
        pType === "FOOD" ||
        cat === "food" ||
        cat === "animal food" ||
        item.lineType === "Food"
      );
    }

    if (type === "accessory") {
      // Must NOT be medicine or food
      if (pType === "MEDICINE" || pType === "FOOD") return false;
      if (cat.includes("medicine") || cat.includes("vaccine") || cat.includes("food")) return false;
      // Must be accessory
      return (
        pType === "ACCESSORY" ||
        cat === "accessory" ||
        cat === "animal accessories" ||
        item.lineType === "Accessory"
      );
    }

    if (type === "consumable") {
      return pType === "CONSUMABLE" || cat === "consumable" || cat === "consumables";
    }

    return false;
  });
}

const squash = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Every typed word must appear (any order; spaces and punctuation ignored). Names that start with it come first. */
export function smartSearch(items: any[], query: string): any[] {
  const words = query.split(/\s+/).map(squash).filter(Boolean);
  if (!words.length) return items;
  const q = squash(query);
  const rank = (it: any) => {
    const name = squash(it.name);
    if (name.startsWith(q)) return 0;
    if (String(it.name ?? "").toLowerCase().split(/[^a-z0-9]+/).some((w) => w.startsWith(words[0]!))) return 1;
    return name.includes(q) ? 2 : 3;
  };
  return items
    .filter((it) => {
      const hay = [it.name, it.genericName, it.brand, it.itemCode || it.id, it.sku].map(squash).join(" ");
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => rank(a) - rank(b));
}

export function CatalogueSearch({
  type,
  placeholder,
  onSelect,
  excludeCodes = [],
  catalogItems,
  className,
  autoClearOnSelect = true,
  allowCustomAdd = true,
  initialQuery = "",
}: CatalogueSearchProps) {
  const [query, setQuery] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);
  const [isOpen, setIsOpen] = useState(Boolean(initialQuery));
  const [loading, setLoading] = useState(false);
  const [serverItems, setServerItems] = useState<any[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  const inventoryStore = useInventory();

  // Debounce input 250ms
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  // Fetch items from server for this specific catalogue type
  useEffect(() => {
    let active = true;
    const loadItems = async () => {
      setLoading(true);
      try {
        // Injection search also needs to surface legacy Medicine items with an injectable
        // dosage form, so it fetches unscoped and lets filterByCatalogueType do the matching.
        const result =
          type === "injection"
            ? await getItemsFn({ data: { status: "Active" } })
            : await getItemsFn({
                data: {
                  type: type === "medicine" ? "MEDICINE" : type === "food" ? "FOOD" : type === "consumable" ? "CONSUMABLE" : "ACCESSORY",
                  status: "Active",
                },
              });
        if (active && result && result.length > 0) {
          setServerItems(result);
        }
      } catch (err) {
        // Fallback to local store or seed items
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadItems();
    return () => {
      active = false;
    };
  }, [type]);

  // Combined pool of catalogue items for this type
  const availableItems = useMemo(() => {
    // 1. If server items returned, start with them
    let pool: any[] = serverItems.length > 0 ? [...serverItems] : [];

    // 2. If store has items, combine them
    if (pool.length === 0) {
      if (type === "medicine" && inventoryStore.medicinesList.length > 0) {
        pool = [...inventoryStore.medicinesList];
      } else if (type === "injection") {
        pool = [...inventoryStore.injectionList, ...inventoryStore.medicinesList];
      } else if (type === "food" && inventoryStore.foodList.length > 0) {
        pool = [...inventoryStore.foodList];
      } else if (type === "accessory" && inventoryStore.accessoriesList.length > 0) {
        pool = [...inventoryStore.accessoriesList];
      }
    }

    // 3. Fallback to passed catalogItems if provided (no seed fallback)
    if (pool.length === 0 && catalogItems && catalogItems.length > 0) {
      pool = [...catalogItems];
    }

    // Strictly enforce catalogue type filter
    return filterByCatalogueType(pool, type);
  }, [serverItems, inventoryStore, catalogItems, type]);

  // Filter by search query & exclude already selected items
  const filteredResults = useMemo(() => {
    const q = debouncedQuery.toLowerCase();
    const excludeSet = new Set(excludeCodes.map((c) => String(c).toLowerCase()));

    const pool = availableItems.filter((item) => {
      const code = String(item.itemCode || item.id || "").toLowerCase();
      return !(code && excludeSet.has(code));
    });
    return smartSearch(pool, q);
  }, [availableItems, debouncedQuery, excludeCodes]);

  // Keyboard: highlighted row in the dropdown (ArrowUp/Down move it, Enter picks it)
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => setActive(0), [debouncedQuery, type]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active, isOpen]);
  const shown = Math.min(filteredResults.length, 20);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleSelectItem = (item: any) => {
    onSelect(item);
    if (autoClearOnSelect) {
      setQuery("");
      setDebouncedQuery("");
    }
    setIsOpen(false);
  };

  const handleAddCustom = () => {
    const trimmed = (debouncedQuery || query).trim();
    if (!trimmed) return;
    handleSelectItem({
      name: trimmed,
      unitPrice: 0, // typed-in item: staff enter the real price (an invented one would be billed)
      unit: type === "food" ? "Kg" : type === "accessory" || type === "consumable" ? "Piece" : "Tablet",
    });
  };

  const defaultPlaceholder =
    type === "medicine"
      ? "Search medicine by name, generic, or brand..."
      : type === "food"
      ? "Search food item by brand, formula, or pack..."
      : type === "consumable"
      ? "Search consumable by name or category..."
      : "Search accessory by name or category...";

  return (
    <div ref={containerRef} className={cn("relative w-full", className)}>
      <div className="relative flex items-center">
        <Search className="absolute left-3 size-4 text-muted-foreground pointer-events-none" />
        <Input
          type="text"
          autoFocus={Boolean(initialQuery)}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={(e) => {
            // List closed (e.g. right after picking an item): arrows/Enter fall through to the form-wide
            // keyboard navigation so the user can move on to the line's fields.
            if ((e.key === "ArrowDown" || e.key === "ArrowUp") && shown > 0 && !isOpen && query.trim()) {
              e.preventDefault();
              setIsOpen(true);
            } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && shown > 0 && isOpen) {
              e.preventDefault();
              const down = e.key === "ArrowDown";
              if ((down && active >= shown - 1) || (!down && active <= 0)) {
                // Past either end of the list: close it and carry on to the next / previous field.
                setIsOpen(false);
                moveFocusFrom(e.currentTarget, !down, false);
              } else {
                setActive((a) => a + (down ? 1 : -1));
              }
            } else if (e.key === "Escape" && isOpen) {
              setIsOpen(false);
            } else if (e.key === "Enter" && (isOpen || query.trim())) {
              e.preventDefault();
              if (filteredResults.length > 0) {
                handleSelectItem(filteredResults[Math.min(active, shown - 1)] ?? filteredResults[0]);
              } else if (query.trim()) {
                handleAddCustom();
              }
            }
          }}
          onClick={() => setIsOpen(true)}
          role="combobox"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          placeholder={placeholder || defaultPlaceholder}
          className="pl-9 pr-9 h-10 bg-background text-sm rounded-lg border-border focus-visible:ring-2 focus-visible:ring-primary/20"
        />
        {loading && (
          <Loader2 className="absolute right-3 size-4 text-muted-foreground animate-spin pointer-events-none" />
        )}
      </div>

      {/* Results Dropdown */}
      {isOpen && (
        <div className="absolute z-50 mt-1 w-full max-h-72 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg animate-in fade-in-0 zoom-in-95">
          {filteredResults.length === 0 ? (
            <div className="py-5 px-3 text-center text-xs text-muted-foreground space-y-2">
              {debouncedQuery ? (
                <>
                  <p>No {type} items found matching &ldquo;{debouncedQuery}&rdquo; in inventory.</p>
                  {allowCustomAdd && (
                    <button
                      type="button"
                      onClick={handleAddCustom}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors shadow-xs"
                    >
                      <Plus className="size-3.5" />
                      Add &ldquo;{debouncedQuery}&rdquo; to prescription
                    </button>
                  )}
                </>
              ) : (
                <p>
                  {allowCustomAdd
                    ? `No ${type} items in inventory. Type a name to add custom ${type}.`
                    : `No ${type} items in inventory. Stock must be added before it can be selected here.`}
                </p>
              )}
            </div>
          ) : (
            <div ref={listRef} className="divide-y divide-border/30">
              {filteredResults.slice(0, 20).map((item, idx) => {
                const itemCode = item.itemCode || item.id;
                const price = item.defaultSalePrice ?? item.mrp ?? 0;
                const stock = item.currentStock ?? 0;

                return (
                  <button
                    key={itemCode || item.name}
                    type="button"
                    onClick={() => handleSelectItem(item)}
                    data-active={idx === active}
                    tabIndex={-1}
                    className={cn(
                      "w-full flex items-center justify-between p-2.5 hover:bg-muted/60 transition-colors text-left text-xs rounded-md group",
                      idx === active && "bg-muted/80 ring-1 ring-primary/30"
                    )}
                  >
                    <div className="flex items-start gap-2.5 min-w-0 pr-3">
                      <div className="size-7 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0 mt-0.5 group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                        <Plus className="size-3.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-foreground truncate">{item.name}</span>
                          {itemCode && (
                            <span className="font-mono text-[10px] text-muted-foreground bg-muted px-1.5 py-0.2 rounded">
                              {itemCode}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5">
                          {item.brand && <span>Brand: {item.brand}</span>}
                          {item.genericName && <span>· {item.genericName}</span>}
                          {item.unit && <span>· Unit: {item.unit}</span>}
                          {item.medicineDetails?.strength && (
                            <span>· {item.medicineDetails.strength}</span>
                          )}
                          {item.foodDetails?.packSize && (
                            <span>· {item.foodDetails.packSize}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="font-bold text-foreground font-mono block">
                        ₹{Number(price).toFixed(2)}
                      </span>
                      <span
                        className={cn(
                          "text-[10px] font-mono",
                          stock > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"
                        )}
                      >
                        {stock > 0 ? `${stock} in stock` : "Available"}
                      </span>
                    </div>
                  </button>
                );
              })}
              {allowCustomAdd && debouncedQuery && !filteredResults.some((it) => (it.name || "").toLowerCase() === debouncedQuery.toLowerCase()) && (
                <button
                  type="button"
                  onClick={handleAddCustom}
                  className="w-full flex items-center gap-2 p-2.5 hover:bg-muted/60 transition-colors text-left text-xs rounded-md text-primary font-medium border-t border-border/40"
                >
                  <Plus className="size-3.5" />
                  <span>Add &ldquo;{debouncedQuery}&rdquo; as custom {type}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
