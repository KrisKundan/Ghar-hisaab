// Record shapes. Field names match the laptop (SQLite) version exactly, so backups
// move between the two versions. Money = integer paise, quantity = integer thousandths.

import type { CostType } from "@/lib/constants";

export type Id = number;

export type Project = {
  id: Id; name: string; budget_paise: number | null; start_date: string | null; notes: string | null;
  is_sample: number; created_at: string; updated_at: string; deleted_at: string | null;
};
export type Category = {
  id: Id; project_id: Id; parent_id: Id | null; name: string; sort_order: number; budget_paise: number | null;
  cost_type: CostType | null; is_favorite: number; created_at: string; updated_at: string; deleted_at: string | null;
};
export type Supplier = {
  id: Id; project_id: Id; name: string; kind: "supplier" | "contractor" | "labour"; phone: string | null; service: string | null;
  address: string | null; notes: string | null; daily_wage_paise: number | null; is_active: number; created_at: string; updated_at: string; deleted_at: string | null;
};
export type Expense = {
  id: Id; project_id: Id; category_id: Id; title: string; description: string | null; date: string; quantity_milli: number | null;
  unit: string | null; unit_price_paise: number | null; amount_paise: number; supplier_id: Id | null; cost_type: CostType;
  due_date: string | null; remarks: string | null; tags: string[]; created_by: string | null; created_at: string; updated_at: string; deleted_at: string | null;
};
export type Payment = {
  id: Id; project_id: Id; kind: "payment" | "advance"; expense_id: Id | null; supplier_id: Id | null; date: string; amount_paise: number;
  method: string; reference: string | null; remarks: string | null; created_at: string; updated_at: string; deleted_at: string | null;
};
export type Adjustment = {
  id: Id; project_id: Id; advance_id: Id; expense_id: Id; amount_paise: number; date: string; remarks: string | null; created_at: string; deleted_at: string | null;
};
export type Attachment = {
  id: Id; project_id: Id; expense_id: Id | null; original_name: string; stored_name: string; mime: string; size_bytes: number;
  original_size: number | null; sha256: string | null; created_at: string; deleted_at: string | null;
};
export type Attendance = {
  id: Id; project_id: Id; supplier_id: Id; date: string; status: "present" | "half" | "absent"; wage_paise: number; overtime_paise: number;
  notes: string | null; expense_id: Id | null; created_at: string; updated_at: string;
};
export type Activity = {
  id: Id; project_id: Id | null; user: string | null; entity: string; entity_id: Id | null; ref: string | null; action: string; summary: string; created_at: string;
};

export type Collections = {
  categories: Category; suppliers: Supplier; expenses: Expense; payments: Payment; adjustments: Adjustment; attachments: Attachment; attendance: Attendance;
};
export type CollName = keyof Collections;
export const COLLECTIONS: CollName[] = ["categories", "suppliers", "expenses", "payments", "adjustments", "attachments", "attendance"];

export type Op =
  | { coll: "projects"; id: Id; data: Project | null }
  | { [K in CollName]: { coll: K; id: Id; data: Collections[K] | null; project?: Id } }[CollName];

export type User = { id: string; username: string; display_name: string | null; email: string | null };
