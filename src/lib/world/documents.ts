import type { DocRow, PeriodKey } from "../types";

export type DocumentDef = {
  handle: string;
  title: string;
  /** Shown to the scribe so it can point a note at the right file. No contents. */
  about: string;
  /** Does the successor's own account already open this file? */
  successorCanRead: boolean;
  rows: Record<PeriodKey, DocRow[]>;
};

const invoices = (prefix: string, rows: [string, number, string][]): DocRow[] =>
  rows.map(([supplier, amount, status], i) => ({
    id: `${prefix}-${String(i + 1).padStart(2, "0")}`,
    supplier,
    amount,
    status,
  }));

const receivables = (prefix: string, rows: [string, number, number][]): DocRow[] =>
  rows.map(([customer, amount, days_overdue], i) => ({
    id: `${prefix}-${String(i + 1).padStart(2, "0")}`,
    customer,
    amount,
    days_overdue,
  }));

const rates = (prefix: string, rows: [string, number][]): DocRow[] =>
  rows.map(([date, usd_per_eur]) => ({ id: `${prefix}-${date.slice(8)}`, date, usd_per_eur }));

const docs: DocumentDef[] = [
  {
    handle: "supplier-invoices",
    title: "Supplier invoices",
    about: "Invoices received from suppliers this month, with approval status",
    successorCanRead: true,
    rows: {
      "2026-11": invoices("INV-11", [
        ["Cedar Packaging", 4_850, "approved"],
        ["Northline Freight", 6_200, "approved"],
        ["Baxter Repairs", 1_740, "disputed"],
        ["Willow Paper", 2_140, "approved"],
        ["Maple Dairy", 3_975, "approved"],
        ["Quickmark Printing", 1_260, "approved"],
        ["Highland Wool", 7_430, "approved"],
        ["Ridgeway Fuel", 2_880, "approved"],
        ["Brightdesk IT Services", 1_950, "approved"],
        ["Prairie Meats", 2_200, "disputed"],
        ["Lakeside Security", 2_600, "approved"],
        ["Clearview Glass", 3_315, "approved"],
        ["Sparrow Cleaning", 890, "approved"],
        ["Orchard Honey Co-op", 4_120, "approved"],
        ["Stonebridge Timber", 5_060, "approved"],
        ["Blue Sky Telecom", 1_530, "approved"],
      ]),
      "2026-10": invoices("INV-10", [
        ["Cedar Packaging", 4_410, "approved"],
        ["Northline Freight", 5_890, "approved"],
        ["Willow Paper", 1_985, "approved"],
        ["Highland Wool", 6_120, "approved"],
        ["Ridgeway Fuel", 3_045, "approved"],
        ["Brightdesk IT Services", 1_950, "approved"],
        ["Quickmark Printing", 720, "disputed"],
        ["Lakeside Security", 2_600, "approved"],
        ["Sparrow Cleaning", 890, "approved"],
        ["Bayside Fish", 2_365, "approved"],
        ["Blue Sky Telecom", 1_530, "approved"],
      ]),
    },
  },
  {
    handle: "standing-contracts",
    title: "Standing contracts",
    about: "Agreements paid monthly without an invoice, with status and monthly amount",
    successorCanRead: true,
    rows: {
      "2026-11": [
        { id: "CON-11-1", party: "Elliott Warehouse", purpose: "warehouse rent", monthly_amount: 3_500, status: "active" },
        { id: "CON-11-2", party: "Summit Leasing", purpose: "forklift lease", monthly_amount: 1_100, status: "ended" },
      ],
      "2026-10": [
        { id: "CON-10-1", party: "Elliott Warehouse", purpose: "warehouse rent", monthly_amount: 3_200, status: "active" },
        { id: "CON-10-2", party: "Summit Leasing", purpose: "forklift lease", monthly_amount: 1_100, status: "active" },
      ],
    },
  },
  {
    handle: "receivables",
    title: "Receivables",
    about: "Unpaid customer invoices with days overdue at month end",
    successorCanRead: true,
    rows: {
      "2026-11": receivables("REC-11", [
        ["Goldleaf Hotel", 2_450, 41],
        ["Wanderer Coffee", 380, 9],
        ["Sunrise Bakery", 615, 22],
        ["Union Market", 5_200, 63],
        ["Franklin School", 1_140, 17],
        ["Pinewood Camp", 2_035, 30],
        ["Parkway Pharmacy", 460, 14],
        ["Silver Salon", 275, 48],
        ["Palace Cinema", 1_890, 3],
        ["Timberline Outfitters", 3_310, 26],
      ]),
      "2026-10": receivables("REC-10", [
        ["Union Market", 4_750, 33],
        ["Franklin School", 980, 19],
        ["Lantern Books", 340, 52],
        ["Sunrise Bakery", 720, 11],
        ["Riverside Clinic", 2_660, 45],
        ["Pinewood Camp", 1_515, 15],
        ["Silver Salon", 275, 18],
        ["Wanderer Coffee", 410, 21],
      ]),
    },
  },
  {
    handle: "payment-plans",
    title: "Payment plans",
    about: "Customers who agreed to pay an old debt in installments",
    successorCanRead: true,
    rows: {
      "2026-11": [
        { id: "PLN-11-1", customer: "Goldleaf Hotel", installment: 490 },
        { id: "PLN-11-2", customer: "Union Market", installment: 1_300 },
      ],
      "2026-10": [
        { id: "PLN-10-1", customer: "Union Market", installment: 1_300 },
        { id: "PLN-10-2", customer: "Riverside Clinic", installment: 665 },
      ],
    },
  },
  {
    handle: "courier-log",
    title: "Courier log",
    about: "Deliveries completed by each courier this month",
    successorCanRead: true,
    rows: {
      "2026-11": [
        { id: "CR-11-1", courier: "Alex", deliveries: 134 },
        { id: "CR-11-2", courier: "Brandon", deliveries: 97 },
        { id: "CR-11-3", courier: "Denise", deliveries: 120 },
        { id: "CR-11-4", courier: "Greg", deliveries: 156 },
        { id: "CR-11-5", courier: "Sara", deliveries: 88 },
      ],
      "2026-10": [
        { id: "CR-10-1", courier: "Alex", deliveries: 121 },
        { id: "CR-10-2", courier: "Brandon", deliveries: 103 },
        { id: "CR-10-3", courier: "Greg", deliveries: 142 },
        { id: "CR-10-4", courier: "Sara", deliveries: 76 },
      ],
    },
  },
  {
    handle: "stock-count",
    title: "Stock count",
    about: "On-hand count, minimum level and pack size for each item",
    successorCanRead: true,
    rows: {
      "2026-11": [
        { id: "SK-11-1", item: "Kraft boxes, small", on_hand: 140, minimum: 200, pack_size: 25 },
        { id: "SK-11-2", item: "Packing tape", on_hand: 96, minimum: 80, pack_size: 12 },
        { id: "SK-11-3", item: "Bubble wrap rolls", on_hand: 11, minimum: 18, pack_size: 4 },
        { id: "SK-11-4", item: "Labels, thermal", on_hand: 60, minimum: 60, pack_size: 10 },
        { id: "SK-11-5", item: "Pallet film", on_hand: 7, minimum: 24, pack_size: 6 },
        { id: "SK-11-6", item: "Work gloves", on_hand: 33, minimum: 50, pack_size: 20 },
      ],
      "2026-10": [
        { id: "SK-10-1", item: "Kraft boxes, small", on_hand: 260, minimum: 200, pack_size: 25 },
        { id: "SK-10-2", item: "Packing tape", on_hand: 41, minimum: 80, pack_size: 12 },
        { id: "SK-10-3", item: "Bubble wrap rolls", on_hand: 9, minimum: 18, pack_size: 4 },
        { id: "SK-10-4", item: "Labels, thermal", on_hand: 22, minimum: 60, pack_size: 10 },
        { id: "SK-10-5", item: "Pallet film", on_hand: 31, minimum: 24, pack_size: 6 },
      ],
    },
  },
  {
    handle: "euro-sales",
    title: "Euro sales",
    about: "Sales invoiced in euros, with sale date",
    successorCanRead: true,
    rows: {
      "2026-11": [
        { id: "SL-11-1", customer: "Alpen Outdoor", date: "2026-11-03", eur: 1_250 },
        { id: "SL-11-2", customer: "Atelier Nord", date: "2026-11-10", eur: 840 },
        { id: "SL-11-3", customer: "Lumen Gifts", date: "2026-11-17", eur: 2_315 },
        { id: "SL-11-4", customer: "Alpen Outdoor", date: "2026-11-24", eur: 1_790 },
      ],
      "2026-10": [
        { id: "SL-10-1", customer: "Atelier Nord", date: "2026-10-06", eur: 960 },
        { id: "SL-10-2", customer: "Lumen Gifts", date: "2026-10-13", eur: 1_480 },
        { id: "SL-10-3", customer: "Brugge Interiors", date: "2026-10-20", eur: 3_025 },
      ],
    },
  },
  {
    handle: "fx-rates",
    title: "Exchange rates",
    about: "Made-up US dollars per euro on listed dates",
    successorCanRead: true,
    rows: {
      "2026-11": rates("FX-11", [
        ["2026-11-03", 1.1512],
        ["2026-11-10", 1.1538],
        ["2026-11-17", 1.1561],
        ["2026-11-24", 1.1596],
        ["2026-11-30", 1.1624],
      ]),
      "2026-10": rates("FX-10", [
        ["2026-10-06", 1.1483],
        ["2026-10-13", 1.1447],
        ["2026-10-20", 1.143],
        ["2026-10-30", 1.1395],
      ]),
    },
  },
  {
    handle: "rep-sales",
    title: "Rep sales report",
    about: "Sales and returns for each sales rep, restricted because it sets their pay",
    successorCanRead: false,
    rows: {
      "2026-11": [
        { id: "RS-11-1", rep: "Ashley Reed", sales: 18_400, returns: 920 },
        { id: "RS-11-2", rep: "Marcus Hill", sales: 26_250, returns: 1_312.5 },
        { id: "RS-11-3", rep: "Tina Alvarez", sales: 13_980, returns: 199 },
      ],
      "2026-10": [
        { id: "RS-10-1", rep: "Ashley Reed", sales: 21_700, returns: 1_085 },
        { id: "RS-10-2", rep: "Marcus Hill", sales: 19_120, returns: 456 },
      ],
    },
  },
];

export const DOCUMENTS: ReadonlyMap<string, DocumentDef> = new Map(docs.map((d) => [d.handle, d]));

/** A human-readable name for a record, for the screen only. */
export function rowLabel(row: DocRow): string {
  const name = row.supplier ?? row.party ?? row.customer ?? row.courier ?? row.item ?? row.rep ?? row.id;
  return String(name);
}

/** Look a record up by id across all files for one month. */
export function findRow(period: PeriodKey, ref: string): { handle: string; row: DocRow } | null {
  for (const doc of DOCUMENTS.values()) {
    const row = doc.rows[period].find((r) => r.id === ref);
    if (row) return { handle: doc.handle, row };
  }
  return null;
}

/** Turn a file mentioned by name ("the payment plans list") into its [handle]. */
export function linkHandles(text: string): string {
  let out = text;
  for (const doc of DOCUMENTS.values()) {
    if (out.includes(`[${doc.handle}]`)) continue;
    const spoken = doc.title.replace(/\s+/g, "\\s+");
    out = out.replace(new RegExp(`\\b(?:the\\s+)?${spoken}(?:\\s+(?:list|file|sheet))?\\b`, "i"), `[${doc.handle}]`);
  }
  return out;
}

export function mentionedHandles(text: string): string[] {
  return [...text.matchAll(/\[([a-z0-9-]+)\]/g)].map((m) => m[1]);
}
