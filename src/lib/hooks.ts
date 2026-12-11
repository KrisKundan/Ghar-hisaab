"use client";
import useSWR from "swr";
import { useMemo } from "react";
import type { ComboOption } from "@/components/ui/combobox";

export type Project = { id: number; name: string; budget_paise: number | null; start_date: string | null; notes: string | null; is_sample: number };
export type Me = { user: { id: string; username: string; display_name: string | null; email: string | null }; project: Project; projects: Project[] };

export function useMe() {
  return useSWR<Me>("/api/me");
}

export type CatNode = {
  id: number; parent_id: number | null; name: string; sort_order: number; budget_paise: number | null; cost_type: string | null; is_favorite: number;
  depth: number; path: string; children: CatNode[]; own_spent: number; spent: number; paid: number; pending: number; count: number; child_budget_total: number;
};
export type CatFlat = Omit<CatNode, "children"> & { has_children: boolean };

export function useCategories() {
  return useSWR<{ tree: CatNode[]; flat: CatFlat[]; recent: number[] }>("/api/categories");
}

export type Meta = {
  recentCategories: number[]; frequentCategories: number[];
  recentSuppliers: { id: number; name: string; kind: string }[];
  suppliers: { id: number; name: string; kind: string; service: string | null; phone: string | null }[];
  units: string[]; tags: { name: string; n: number }[];
  titles: { title: string; category_id: number; unit: string | null; unit_price_paise: number | null; supplier_id: number | null }[];
};
export function useMeta() {
  return useSWR<Meta>("/api/meta");
}

/** Options for a section picker: every node, indented, searchable by full path. Favourites first. */
export function useCategoryOptions(opts: { withFavourites?: boolean } = {}) {
  const { data } = useCategories();
  return useMemo<ComboOption[]>(() => {
    if (!data) return [];
    const all: ComboOption[] = data.flat.map((c) => ({ value: String(c.id), label: c.depth ? c.path : c.name, indent: 0, keywords: [c.path], group: "All sections" }));
    if (!opts.withFavourites) return all.map(({ group, ...o }) => (void group, o));
    const fav = data.flat.filter((c) => c.is_favorite).map((c) => ({ value: String(c.id), label: c.path, group: "★ Favourites", keywords: [c.path] }));
    return [...fav, ...all];
  }, [data, opts.withFavourites]);
}

export function useSupplierOptions(kind?: string) {
  const { data } = useMeta();
  return useMemo<ComboOption[]>(
    () => (data?.suppliers ?? []).filter((s) => !kind || s.kind === kind).map((s) => ({ value: String(s.id), label: s.name, hint: s.kind === "supplier" ? s.service ?? "" : s.kind === "labour" ? "Labour" : "Contractor", keywords: [s.service ?? ""] })),
    [data, kind],
  );
}
