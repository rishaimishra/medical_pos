import { NextRequest, NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/auth";

function futureDateStr(monthsAhead: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() + monthsAhead);
  return d.toISOString().split("T")[0];
}

export async function GET(req: NextRequest) {
  const auth = await verifyAdminRequest(req, { requiredPermission: "manage_medicines" });
  if (!auth.authorized || !auth.session) {
    return NextResponse.json({ success: false, message: auth.message }, { status: auth.status });
  }

  const headers =
    "name,generic,company,category,hsn,gst,rack,schedule_type,pack_unit,loose_unit,units_per_pack,stock_packs,loose_units,pack_mrp,pack_cost,batch_no,expiry_date,description";

  const rows = [
    [
      "Paracetamol 500mg",
      "Acetaminophen",
      "Sun Pharma",
      "Tablet",
      "30049099",
      "12",
      "Rack: A-1 • Shelf: 2 • Box: B-4",
      "normal",
      "Strip",
      "Tablet",
      "10",
      "10",
      "5",
      "50",
      "38",
      "PCM-2601",
      futureDateStr(18),
      "10 Strips + 5 Tablets = 105 total Tablets in stock.",
    ],
    [
      "Amoxicillin 500mg",
      "Amoxicillin Trihydrate",
      "Cipla Ltd",
      "Capsule",
      "30041099",
      "12",
      "Rack: B-2 • Shelf: 1",
      "schedule_h",
      "Strip",
      "Capsule",
      "10",
      "8",
      "4",
      "90",
      "68",
      "AMX-2602",
      futureDateStr(20),
      "Broad-spectrum antibiotic. 8 Strips + 4 Capsules = 84 Capsules.",
    ],
    [
      "Azithromycin 500mg",
      "Azithromycin",
      "Mankind Pharma",
      "Tablet",
      "30042099",
      "12",
      "Rack: B-3 • Shelf: 3",
      "schedule_h1",
      "Strip",
      "Tablet",
      "3",
      "20",
      "1",
      "120",
      "92",
      "AZM-2603",
      futureDateStr(22),
      "Macrolide antibiotic. 20 Strips + 1 Tablet = 61 Tablets.",
    ],
    [
      "Benadryl Cough Syrup 100ml",
      "Diphenhydramine HCl",
      "Johnson & Johnson",
      "Syrup",
      "30049080",
      "12",
      "Rack: S-1 • Shelf: 4",
      "normal",
      "Bottle",
      "ml",
      "100",
      "12",
      "0",
      "145",
      "110",
      "BDR-2604",
      futureDateStr(15),
      "Cough relief syrup sold by full 100ml bottle (12 Bottles = 1200ml).",
    ],
    [
      "Pantoprazole 40mg",
      "Pantoprazole Sodium",
      "Alkem Labs",
      "Tablet",
      "30049099",
      "12",
      "Rack: P-1 • Shelf: 1",
      "normal",
      "Strip",
      "Tablet",
      "15",
      "5",
      "8",
      "150",
      "112",
      "PAN-2605",
      futureDateStr(24),
      "Proton pump inhibitor. 5 Strips + 8 Tablets = 83 Tablets.",
    ],
  ];

  const csvContent =
    "\uFEFF" +
    headers +
    "\n" +
    rows.map((r) => r.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\n");

  return new NextResponse(csvContent, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="medicines_sample_template.csv"',
    },
  });
}
