"""
End-to-end API test for Ghar Hisab. Run against a FRESH data directory:

    DATA_DIR=/tmp/gh-test npm run dev   (in one terminal, port 3000)
    python3 tests/api_test.py http://localhost:3000

Checks financial accuracy (no double counting), partial payments, advances,
category roll-ups, soft delete / undo, exports, attachments, backup/restore,
import and labour wage bills.
"""
import io, sys, json, zipfile, struct, zlib
import requests

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000"
s = requests.Session()
passed = 0


def ok(cond, msg):
    global passed
    if not cond:
        raise AssertionError("FAIL: " + msg)
    passed += 1
    print("  ✓", msg)


def j(method, path, body=None, expect=200, **kw):
    r = s.request(method, BASE + path, json=body, **kw)
    if r.status_code != expect:
        raise AssertionError(f"{method} {path} → {r.status_code} (expected {expect}): {r.text[:400]}")
    return r.json() if "json" in r.headers.get("content-type", "") else r


def png_bytes():
    raw = b"\x00\xff\x00\x00"
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


print("Auth")
st = j("GET", "/api/auth/setup")
if st["needsSetup"]:
    j("POST", "/api/auth/setup", {"username": "tester", "password": "secret123", "display_name": "Tester"})
else:
    j("POST", "/api/auth/login", {"username": "tester", "password": "secret123"})
r = requests.get(BASE + "/api/expenses")
ok(r.status_code == 401, "API refuses requests without a session")
j("POST", "/api/auth/login", {"username": "tester", "password": "wrong"}, expect=401)
ok(True, "wrong password rejected")
me = j("GET", "/api/me")
ok(me["user"]["username"] == "tester", "signed in")

# Use a fresh project for the test
pid = j("POST", "/api/projects", {"name": "API Test House", "budget_paise": 10_00_000_00})["id"]
j("POST", "/api/projects/select", {"id": pid})
ok(j("GET", "/api/me")["project"]["id"] == pid, "switched to test project")

print("Sections")
found = j("POST", "/api/categories", {"name": "Foundation", "budget_paise": 2_00_000_00})["id"]
cement = j("POST", "/api/categories", {"name": "Cement", "parent_id": found, "cost_type": "material"})["id"]
steel = j("POST", "/api/categories", {"name": "Steel", "parent_id": found})["id"]
deep = j("POST", "/api/categories", {"name": "Fe550 12mm", "parent_id": steel})["id"]
elec = j("POST", "/api/categories", {"name": "Electrical"})["id"]
labour = j("POST", "/api/categories", {"name": "Labour", "cost_type": "labour"})["id"]
j("POST", "/api/categories", {"name": "Cement", "parent_id": found}, expect=400)
ok(True, "duplicate name at same level rejected")
j("PATCH", f"/api/categories/{elec}", {"name": "Electrical Work"})
j("POST", "/api/categories/reorder", {"parent_id": found, "ids": [steel, cement]})
tree = j("GET", "/api/categories")["tree"]
f_node = next(n for n in tree if n["id"] == found)
ok([c["name"] for c in f_node["children"]] == ["Steel", "Cement"], "reorder works")
ok(any(n["name"] == "Electrical Work" for n in tree), "rename works")
j("PATCH", f"/api/categories/{found}", {"parent_id": deep}, expect=400)
ok(True, "can't move a section inside itself")

print("Expenses and calculations")
e1 = j("POST", "/api/expenses", {"title": "OPC Cement", "category_id": cement, "date": "2026-01-05",
                                  "quantity_milli": 50_000, "unit": "bag", "unit_price_paise": 410_50,
                                  "initial_payment": {"amount_paise": 15_000_00, "method": "upi"}})["id"]
d = j("GET", f"/api/expenses/{e1}")["expense"]
ok(d["amount_paise"] == 50 * 410_50, "total = quantity × unit price (₹20,525.00)")
ok(d["paid"] == 15_000_00 and d["remaining"] == 20_525_00 - 15_000_00, "remaining = total − paid")
ok(d["status"] == "partial", "status auto = partial")
ok(d["cost_type"] == "material", "cost type inherited from section")

e_frac = j("POST", "/api/expenses", {"title": "Steel 12mm", "category_id": deep, "date": "2026-01-06",
                                      "quantity_milli": 1_850, "unit": "tonne", "unit_price_paise": 62_333_33})["id"]
d = j("GET", f"/api/expenses/{e_frac}")["expense"]
ok(d["amount_paise"] == 1_15_316_66, "decimal qty × price rounded to nearest paisa (1.85 × 62,333.33 = 1,15,316.66)")
ok(d["status"] == "unpaid", "status auto = unpaid")

e3 = j("POST", "/api/expenses", {"title": "Wiring", "category_id": elec, "date": "2026-02-01", "amount_paise": 30_000_00,
                                  "supplier_name": "Bright Electricals", "tags": ["first-fix", "wiring"],
                                  "initial_payment": {"amount_paise": 30_000_00, "method": "cash"}})["id"]
d = j("GET", f"/api/expenses/{e3}")["expense"]
ok(d["status"] == "paid" and d["supplier_name"] == "Bright Electricals", "direct amount, fully paid, supplier auto-created")
ok(sorted(d["tags"]) == ["first-fix", "wiring"], "tags saved")

r = j("POST", "/api/expenses", {"title": "Wiring", "category_id": elec, "date": "2026-02-01", "amount_paise": 30_000_00}, expect=409)
ok("duplicate" in r["error"].lower(), "duplicate detected")
dup_forced = j("POST", "/api/expenses", {"title": "Wiring", "category_id": elec, "date": "2026-02-01", "amount_paise": 30_000_00, "force": True})["id"]
j("DELETE", f"/api/expenses/{dup_forced}")

j("POST", "/api/expenses", {"title": "X", "category_id": elec, "date": "2026-02-31", "amount_paise": 100}, expect=400)
j("POST", "/api/expenses", {"title": "", "category_id": elec, "date": "2026-02-01", "amount_paise": 100}, expect=400)
j("POST", "/api/expenses", {"title": "X", "category_id": elec, "date": "2026-02-01"}, expect=400)
j("POST", "/api/expenses", {"title": "X", "category_id": elec, "date": "2026-02-01", "amount_paise": -5}, expect=400)
ok(True, "validation rejects bad date, empty name, missing amount, negative amount")
j("POST", "/api/expenses", {"title": "Over", "category_id": elec, "date": "2026-02-02", "amount_paise": 100_00,
                            "initial_payment": {"amount_paise": 200_00}}, expect=400)
ok(j("GET", "/api/expenses?q=Over")["totals"]["count"] == 0, "overpaid expense rejected and nothing saved (transaction rolled back)")

print("Payments")
j("POST", "/api/payments", {"kind": "payment", "expense_id": e1, "date": "2026-01-20", "amount_paise": 6_000_00, "method": "cash"}, expect=400)
ok(True, "payment larger than pending amount rejected")
p2 = j("POST", "/api/payments", {"kind": "payment", "expense_id": e1, "date": "2026-01-20", "amount_paise": 5_525_00, "method": "cheque", "reference": "CHQ 001234"})["id"]
d = j("GET", f"/api/expenses/{e1}")
ok(d["expense"]["status"] == "paid" and d["expense"]["remaining"] == 0, "second payment completes the bill")
ok(len(d["payments"]) == 2, "payment history has both payments")
j("PATCH", f"/api/expenses/{e1}", {"amount_paise": 10_000_00, "quantity_milli": None, "unit_price_paise": None}, expect=400)
ok(True, "can't reduce bill total below amount already paid")
j("DELETE", f"/api/payments/{p2}")
ok(j("GET", f"/api/expenses/{e1}")["expense"]["status"] == "partial", "deleting a payment re-opens the balance")
ok(j("GET", "/api/expenses?q=CHQ")["totals"]["count"] == 0, "deleted payment reference no longer searchable")

print("Contractor advances")
mistri = j("POST", "/api/suppliers", {"name": "Mohan Mistri", "kind": "contractor", "phone": "9999999999"})["id"]
adv = j("POST", "/api/payments", {"kind": "advance", "supplier_id": mistri, "date": "2026-01-10", "amount_paise": 50_000_00, "method": "cash"})["id"]
bill = j("POST", "/api/expenses", {"title": "Masonry running bill 1", "category_id": labour, "date": "2026-02-10", "amount_paise": 80_000_00, "supplier_id": mistri})["id"]
ok(j("GET", f"/api/expenses/{bill}")["expense"]["cost_type"] == "labour", "labour cost type from section")
sup = j("GET", f"/api/suppliers/{mistri}")["supplier"]
ok(sup["billed"] == 80_000_00 and sup["advances"] == 50_000_00 and sup["outstanding"] == 80_000_00 and sup["net_due"] == 30_000_00,
   "before adjustment: billed 80k, advance 50k, net due 30k")
j("POST", "/api/adjustments", {"advance_id": adv, "expense_id": bill, "amount_paise": 60_000_00, "date": "2026-02-10"}, expect=400)
ok(True, "can't adjust more than the advance")
r = j("POST", f"/api/expenses/{bill}/adjust-advances", {"date": "2026-02-10"})
ok(r["applied"] == 50_000_00, "auto-adjust applies the full advance")
d = j("GET", f"/api/expenses/{bill}")["expense"]
ok(d["paid"] == 50_000_00 and d["remaining"] == 30_000_00 and d["status"] == "partial", "bill shows 50k paid via advance, 30k pending")
sup = j("GET", f"/api/suppliers/{mistri}")["supplier"]
ok(sup["advance_unadjusted"] == 0 and sup["outstanding"] == 30_000_00 and sup["cash_paid"] == 50_000_00 and sup["net_due"] == 30_000_00,
   "after adjustment: cash paid counted once (50k), outstanding 30k")
j("POST", "/api/payments", {"kind": "payment", "expense_id": bill, "date": "2026-02-15", "amount_paise": 30_000_00, "method": "upi"})
sup = j("GET", f"/api/suppliers/{mistri}")["supplier"]
ok(sup["cash_paid"] == 80_000_00 and sup["net_due"] == 0, "after balance payment: total cash 80k = bill, nothing due")
led = j("GET", f"/api/suppliers/{mistri}")["ledger"]
ok(led[0]["balance"] == 0, "supplier ledger running balance ends at zero")
j("DELETE", f"/api/payments/{adv}", expect=400)
ok(True, "can't delete an advance that is adjusted against a bill")

print("Roll-ups and dashboard (no double counting)")
tree = j("GET", "/api/categories")["tree"]
f_node = next(n for n in tree if n["id"] == found)
expected_found = 20_525_00 + 1_15_316_66
ok(f_node["spent"] == expected_found, "Foundation total = Cement + Steel›Fe550 (sum of its subtree)")
steel_node = next(c for c in f_node["children"] if c["id"] == steel)
ok(steel_node["spent"] == 1_15_316_66 and steel_node["own_spent"] == 0, "Steel rolls up its nested subsection")
grand = sum(n["spent"] for n in tree)
dash = j("GET", "/api/dashboard")
ok(dash["totals"]["spent"] == grand, "dashboard total = sum of top-level sections")
exp_total = 20_525_00 + 1_15_316_66 + 30_000_00 + 80_000_00
ok(dash["totals"]["spent"] == exp_total, f"dashboard total matches every expense exactly ({exp_total})")
ok(dash["totals"]["paid"] == 15_000_00 + 30_000_00 + 80_000_00, "dashboard paid counts advance once (via adjustment)")
ok(dash["totals"]["pending"] == exp_total - dash["totals"]["paid"], "pending = total − paid")
ok(dash["totals"]["remainingBudget"] == 10_00_000_00 - exp_total, "remaining budget")
mvl = {c["cost_type"]: c["spent"] for c in dash["costTypes"]}
ok(mvl.get("labour") == 80_000_00, "material vs labour split")
fd = j("GET", f"/api/dashboard?category={found}")
ok(fd["totals"]["spent"] == expected_found and fd["totals"]["budget"] == 2_00_000_00, "dashboard filtered by section")
fd = j("GET", "/api/dashboard?from=2026-02-01&to=2026-02-28")
ok(fd["totals"]["spent"] == 30_000_00 + 80_000_00, "dashboard filtered by date range")

print("Listing, filters, search, sort")
L = j("GET", "/api/expenses?status=pending")
ok(L["totals"]["count"] == 2 and L["totals"]["remaining"] == 5_525_00 + 1_15_316_66, "pending filter + totals")
ok(j("GET", f"/api/expenses?category={found}")["totals"]["count"] == 2, "section filter includes subsections")
ok(j("GET", "/api/expenses?q=bright")["totals"]["count"] == 1, "search by supplier name")
ok(j("GET", "/api/expenses?q=Fe550")["totals"]["count"] == 1, "search by section name")
ok(j("GET", "/api/expenses?q=20525")["totals"]["count"] == 1, "search by amount")
ok(j("GET", "/api/expenses?tag=wiring")["totals"]["count"] == 1, "tag filter")
rows = j("GET", "/api/expenses?sort=amount&dir=desc")["rows"]
ok(rows[0]["amount_paise"] >= rows[-1]["amount_paise"], "sort by amount")
ok(j("GET", f"/api/expenses?supplier={mistri}")["totals"]["count"] == 1, "supplier filter")
ok(j("GET", "/api/expenses?from=2026-01-01&to=2026-01-31")["totals"]["count"] == 2, "date range filter")

print("Move, edit, duplicate, delete, undo")
j("POST", "/api/expenses/bulk", {"action": "move", "ids": [e3], "category_id": labour})
ok(j("GET", f"/api/expenses/{e3}")["expense"]["category_id"] == labour, "bulk move to another section")
j("PATCH", f"/api/expenses/{e3}", {"category_id": elec, "remarks": "moved back"})
h = j("GET", f"/api/expenses/{e3}")["history"]
ok(any("section" in x["summary"] for x in h), "edit recorded in modification history")
nid = j("POST", f"/api/expenses/{e3}/duplicate", {"date": "2026-02-05"})["id"]
dd = j("GET", f"/api/expenses/{nid}")["expense"]
ok(dd["amount_paise"] == 30_000_00 and dd["paid"] == 0 and dd["date"] == "2026-02-05", "duplicate copies the expense but not its payments")
before = j("GET", "/api/dashboard")["totals"]["spent"]
j("DELETE", f"/api/expenses/{nid}")
ok(j("GET", "/api/dashboard")["totals"]["spent"] == before - 30_000_00, "deleted expense leaves totals immediately")
trash = j("GET", "/api/trash")
ok(any(e["id"] == nid for e in trash["expenses"]), "deleted expense is in recycle bin")
j("POST", "/api/trash", {"action": "restore", "entity": "expense", "id": nid})
ok(j("GET", "/api/dashboard")["totals"]["spent"] == before, "undo / restore brings it back")
j("DELETE", f"/api/expenses/{nid}")
j("POST", "/api/trash", {"action": "purge", "entity": "expense", "id": nid})
ok(not any(e["id"] == nid for e in j("GET", "/api/trash")["expenses"]), "permanent delete from recycle bin")

print("Deleting a section never destroys expenses")
before = j("GET", "/api/dashboard")["totals"]["spent"]
r = j("DELETE", f"/api/categories/{found}", expect=409)
ok(r["data"]["needsMove"] and r["data"]["count"] == 2, "section with expenses can't be deleted without choosing a destination")
misc = j("POST", "/api/categories", {"name": "Miscellaneous"})["id"]
r = j("DELETE", f"/api/categories/{found}?moveTo={misc}")
ok(r["moved"] == 2, "expenses moved before section deleted")
ok(j("GET", "/api/dashboard")["totals"]["spent"] == before, "grand total unchanged after deleting a section")
j("POST", "/api/trash", {"action": "restore", "entity": "category", "id": found})
tree = j("GET", "/api/categories")["tree"]
f_node = next(n for n in tree if n["id"] == found)
ok(len(f_node["children"]) == 2 and any(c["children"] for c in f_node["children"]), "restoring a section restores its whole subtree")
j("POST", "/api/expenses/bulk", {"action": "move", "ids": [e1], "category_id": cement})
j("POST", "/api/expenses/bulk", {"action": "move", "ids": [e_frac], "category_id": deep})

print("Attachments")
files = [("files", ("bill.png", png_bytes(), "image/png")), ("files", ("invoice.pdf", b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF", "application/pdf"))]
r = s.post(BASE + "/api/attachments", data={"expense_id": str(e1)}, files=files)
ok(r.status_code == 200 and len(r.json()["saved"]) == 2, "upload image + PDF to one expense")
r = s.post(BASE + "/api/attachments", data={"expense_id": str(e1)}, files=[("files", ("evil.png", b"<script>alert(1)</script>xxxxxxxx", "image/png"))])
ok(r.status_code == 400, "non-image/PDF content rejected even with image extension")
atts = j("GET", f"/api/expenses/{e1}")["attachments"]
ok(len(atts) == 2, "expense lists its receipts")
r = s.get(BASE + f"/api/attachments/{atts[0]['id']}?download=1")
ok(r.status_code == 200 and r.content == png_bytes() and "attachment" in r.headers["content-disposition"], "original receipt downloads byte-for-byte")
ok(j("GET", "/api/expenses?receipts=with")["totals"]["count"] == 1, "filter: expenses with receipts")
ok(j("GET", "/api/expenses?receipts=without")["totals"]["count"] >= 3, "filter: expenses without receipts")

print("Labour attendance and wage bill")
raju = j("POST", "/api/suppliers", {"name": "Raju", "kind": "labour", "daily_wage_paise": 700_00})["id"]
j("PUT", "/api/labour/attendance", {"entries": [
    {"supplier_id": raju, "date": "2026-03-02", "status": "present"},
    {"supplier_id": raju, "date": "2026-03-03", "status": "half"},
    {"supplier_id": raju, "date": "2026-03-04", "status": "absent"},
    {"supplier_id": raju, "date": "2026-03-05", "status": "present", "overtime_paise": 100_00},
]})
att = j("GET", "/api/labour/attendance?from=2026-03-01&to=2026-03-07")
ok(next(u for u in att["unbilled"] if u["supplier_id"] == raju)["amount"] == 700_00 + 350_00 + 700_00 + 100_00, "unbilled wages = full + half + overtime")
wb = j("POST", "/api/labour/wage-bill", {"supplier_id": raju, "from": "2026-03-01", "to": "2026-03-07", "category_id": labour, "date": "2026-03-07"})
ok(wb["total"] == 1850_00 and wb["days"] == 3, "wage bill created for 3 working days")
j("PUT", "/api/labour/attendance", {"entries": [{"supplier_id": raju, "date": "2026-03-02", "status": "absent"}]}, expect=400)
ok(True, "billed attendance is locked")
j("POST", "/api/labour/wage-bill", {"supplier_id": raju, "from": "2026-03-01", "to": "2026-03-07", "category_id": labour, "date": "2026-03-07"}, expect=400)
ok(True, "same days can't be billed twice")
j("DELETE", f"/api/expenses/{wb['id']}")
att = j("GET", "/api/labour/attendance?from=2026-03-01&to=2026-03-07")
ok(any(u["supplier_id"] == raju for u in att["unbilled"]), "deleting the wage bill frees the days again")
wb = j("POST", "/api/labour/wage-bill", {"supplier_id": raju, "from": "2026-03-01", "to": "2026-03-07", "category_id": labour, "date": "2026-03-07"})

print("Reports and exports")
total_now = j("GET", "/api/dashboard")["totals"]["spent"]
for t in ["complete", "daily", "weekly", "monthly", "yearly", "section", "subsection", "material", "supplier", "labour", "pending", "payments", "budget"]:
    rep = j("GET", f"/api/reports?type={t}")["report"]
    if t in ("complete", "daily", "weekly", "monthly", "yearly", "section", "subsection", "supplier"):
        assert rep["grandTotal"]["amount"] == total_now, (t, rep["grandTotal"], total_now)
        assert sum(g["subtotal"]["amount"] for g in rep["groups"]) == total_now, t
    if t == "budget":
        assert rep["grandTotal"]["actual"] == total_now, rep["grandTotal"]
ok(True, "all 13 report types build; grand totals = sum of subtotals = dashboard total")
rep = j("GET", "/api/reports?type=labour")["report"]
ok(rep["grandTotal"]["amount"] == 80_000_00 + 1850_00, "labour report = only labour costs")
rep = j("GET", "/api/reports?type=pending")["report"]
ok(rep["grandTotal"]["pending"] == j("GET", "/api/expenses?status=pending")["totals"]["remaining"], "pending report matches pending list")
r = s.get(BASE + "/api/reports?type=complete&format=csv")
ok(r.status_code == 200 and "GRAND TOTAL" in r.text and "Masonry running bill 1" in r.text, "CSV export")
r = s.get(BASE + "/api/reports?type=complete&format=xlsx")
import openpyxl
wbk = openpyxl.load_workbook(io.BytesIO(r.content))
ws = wbk.worksheets[0]
vals = [c.value for row in ws.iter_rows() for c in row]
ok("GRAND TOTAL" in vals and r.headers["content-type"].startswith("application/vnd.openxml"), "Excel export opens and has grand total")
r = s.get(BASE + "/api/reports?type=section&format=pdf")
import pypdf
pdf = pypdf.PdfReader(io.BytesIO(r.content))
text = "".join(p.extract_text() for p in pdf.pages)
ok(r.content[:5] == b"%PDF-" and "GRAND TOTAL" in text and "₹" in text, "PDF export renders with ₹ symbol")

print("Import")
csv_data = ("Date,Expense,Section,Subsection,Amount,Quantity,Unit,Price per unit,Amount paid,Supplier,Payment method\n"
            "07/03/2026,River sand,Foundation,Sand,,3,trolley,\"6,500\",\"19,500\",Sharma Traders,UPI\n"
            "08/03/2026,Plumbing pipes,Plumbing,,\"12,400.50\",,,,5000,,Cash\n"
            "31/02/2026,Bad date,Plumbing,,100,,,,,,\n"
            "05/01/2026,OPC Cement,Foundation,Cement,20525,,,,,,\n")
r = s.post(BASE + "/api/import", data={"dryRun": "1"}, files={"file": ("x.csv", csv_data.encode(), "text/csv")})
pv = r.json()
ok(pv["counts"] == {"total": 4, "ok": 2, "duplicates": 1, "errors": 1}, "import preview: 2 ok, 1 duplicate, 1 error")
r = s.post(BASE + "/api/import", data={"dryRun": "0"}, files={"file": ("x.csv", csv_data.encode(), "text/csv")})
ok(r.json()["created"] == 2, "import creates only valid, non-duplicate rows")
sand = j("GET", "/api/expenses?q=River sand")["rows"][0]
ok(sand["amount_paise"] == 19_500_00 and sand["status"] == "paid" and "Sand" in sand["category_path"], "imported row: qty×rate, payment, new subsection")
xr = s.get(BASE + "/api/import/template")
ok(xr.status_code == 200 and xr.content[:2] == b"PK", "import template downloads")

print("Backup and restore")
before_tot = j("GET", "/api/dashboard")["totals"]
before_count = j("GET", "/api/expenses?all=1")["totals"]["count"]
r = s.get(BASE + "/api/backup")
z = zipfile.ZipFile(io.BytesIO(r.content))
names = z.namelist()
ok("data.json" in names and "manifest.json" in names and sum(n.startswith("uploads/") for n in names) == 2, "backup zip has records + both receipt files")
backup = r.content
# change data after backup
j("POST", "/api/expenses", {"title": "After backup", "category_id": misc, "date": "2026-03-10", "amount_paise": 999_00})
j("PATCH", f"/api/projects/{pid}", {"name": "Renamed after backup"})
r = s.post(BASE + "/api/backup/restore", files={"file": ("b.zip", backup, "application/zip")})
ok(r.status_code == 200 and r.json()["stillSignedIn"], "restore succeeds and keeps you signed in")
after_tot = j("GET", "/api/dashboard")["totals"]
ok(after_tot["spent"] == before_tot["spent"] and after_tot["paid"] == before_tot["paid"], "restored totals match the backup exactly")
ok(j("GET", "/api/expenses?all=1")["totals"]["count"] == before_count, "records added after the backup are gone")
ok(j("GET", "/api/me")["project"]["name"] == "API Test House", "project name restored")
atts = j("GET", f"/api/expenses/{e1}")["attachments"]
r = s.get(BASE + f"/api/attachments/{atts[0]['id']}")
ok(r.status_code == 200 and len(r.content) > 0, "receipts accessible after restore")
r = s.post(BASE + "/api/backup/restore", files={"file": ("b.zip", b"not a zip", "application/zip")})
ok(r.status_code == 400, "invalid backup file rejected safely")
ok(j("GET", "/api/dashboard")["totals"]["spent"] == before_tot["spent"], "failed restore changed nothing")

print("Activity log")
act = j("GET", "/api/activity?limit=500")["rows"]
ok(len(act) > 10 and any(a["action"] == "payment" for a in act), "activity log records changes")

print(f"\nALL {passed} CHECKS PASSED")
