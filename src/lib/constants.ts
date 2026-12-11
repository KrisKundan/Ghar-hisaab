export const PAYMENT_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "cheque", label: "Cheque" },
  { value: "card", label: "Card" },
  { value: "other", label: "Other" },
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]["value"];
export const PAYMENT_METHOD_VALUES = PAYMENT_METHODS.map((m) => m.value) as [PaymentMethod, ...PaymentMethod[]];
export function methodLabel(v: string | null | undefined) {
  return PAYMENT_METHODS.find((m) => m.value === v)?.label ?? (v || "—");
}

export const COST_TYPES = [
  { value: "material", label: "Material" },
  { value: "labour", label: "Labour" },
  { value: "service", label: "Service / Contract" },
  { value: "other", label: "Other" },
] as const;
export type CostType = (typeof COST_TYPES)[number]["value"];
export const COST_TYPE_VALUES = COST_TYPES.map((m) => m.value) as [CostType, ...CostType[]];
export function costTypeLabel(v: string | null | undefined) {
  return COST_TYPES.find((m) => m.value === v)?.label ?? "—";
}

export const SUPPLIER_KINDS = [
  { value: "supplier", label: "Supplier" },
  { value: "contractor", label: "Contractor" },
  { value: "labour", label: "Labourer" },
] as const;
export type SupplierKind = (typeof SUPPLIER_KINDS)[number]["value"];
export const SUPPLIER_KIND_VALUES = SUPPLIER_KINDS.map((m) => m.value) as [SupplierKind, ...SupplierKind[]];
export function supplierKindLabel(v: string | null | undefined) {
  return SUPPLIER_KINDS.find((m) => m.value === v)?.label ?? "—";
}

export const COMMON_UNITS = [
  "bag", "kg", "tonne", "quintal", "cft", "cum", "sqft", "sqm", "rft", "m", "brass", "trolley",
  "truck", "piece", "nos", "litre", "box", "bundle", "day", "hour", "lump sum",
];

export const ATTENDANCE_STATUSES = [
  { value: "present", label: "Present", short: "P" },
  { value: "half", label: "Half day", short: "H" },
  { value: "absent", label: "Absent", short: "A" },
] as const;

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export const ALLOWED_UPLOAD_TYPES = [
  "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/gif", "application/pdf",
];

/** Suggested starter structure — offered as a one-click template, never forced. */
export const SUGGESTED_CATEGORIES: { name: string; cost_type?: CostType; children?: { name: string; cost_type?: CostType }[] }[] = [
  {
    name: "Foundation",
    children: [
      { name: "Excavation", cost_type: "service" },
      { name: "Cement", cost_type: "material" },
      { name: "Steel", cost_type: "material" },
      { name: "Sand", cost_type: "material" },
      { name: "Aggregate", cost_type: "material" },
      { name: "Labour", cost_type: "labour" },
    ],
  },
  {
    name: "Ground Floor",
    children: [
      { name: "Brickwork", cost_type: "material" },
      { name: "Columns", cost_type: "material" },
      { name: "Roof Casting", cost_type: "material" },
      { name: "Labour", cost_type: "labour" },
    ],
  },
  { name: "First Floor", children: [{ name: "Brickwork", cost_type: "material" }, { name: "Roof Casting", cost_type: "material" }, { name: "Labour", cost_type: "labour" }] },
  { name: "Electrical", cost_type: "material" },
  { name: "Plumbing", cost_type: "material" },
  { name: "Doors and Windows", cost_type: "material" },
  { name: "Flooring", cost_type: "material" },
  { name: "Painting", cost_type: "material" },
  { name: "Furniture", cost_type: "material" },
  { name: "Approvals and Fees", cost_type: "service" },
  { name: "Miscellaneous", cost_type: "other" },
];
