import type { PaymentStatus } from "./money";

export type ExpenseRowClient = {
  id: number;
  category_id: number;
  title: string;
  description: string | null;
  date: string;
  quantity_milli: number | null;
  unit: string | null;
  unit_price_paise: number | null;
  amount_paise: number;
  supplier_id: number | null;
  supplier_name: string | null;
  supplier_kind: string | null;
  cost_type: string;
  due_date: string | null;
  remarks: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  paid: number;
  remaining: number;
  status: PaymentStatus;
  attachment_count: number;
  tags: string[];
  category_path: string;
  section_id: number;
  section_name: string;
};

export type Totals = { count: number; amount: number; paid: number; remaining: number };

export type PaymentRow = { id: number; kind: string; date: string; amount_paise: number; method: string; reference: string | null; remarks: string | null; created_at?: string };

export type SupplierSummary = {
  id: number; name: string; kind: string; phone: string | null; service: string | null; address: string | null; notes: string | null; daily_wage_paise: number | null;
  is_active: number; bill_count: number; billed: number; paid_on_bills: number; outstanding: number; advances: number; advance_unadjusted: number; cash_paid: number; net_due: number; last_date: string | null;
};
