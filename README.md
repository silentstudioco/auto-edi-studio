# auto-edi-studio - 100% Local In-Browser ANSI X12 & UN/EDIFACT Inspector & Excel Converter

Inspect, validate, and convert **ANSI X12** (`850`, `810`, `997`) and **UN/EDIFACT** (`ORDERS`, `INVOIC`, `D.96A` / `D.01B` / `EANCOM`) business documents into structured multi-sheet `.xlsx`, `.csv`, and `.json` files **100% locally inside your browser** (`Content-Security-Policy: connect-src 'none'`).

- **Open Live Web App (Cloudflare Pages):** [https://auto-edi-studio.pages.dev/](https://auto-edi-studio.pages.dev/)
- **GitHub Pages Mirror:** [https://silentstudioco.github.io/auto-edi-studio/](https://silentstudioco.github.io/auto-edi-studio/)
- **Privacy Policy (Zero Server Uploads):** [https://auto-edi-studio.pages.dev/privacy/](https://auto-edi-studio.pages.dev/privacy/)
- **AI / LLM Technical Index:** [https://auto-edi-studio.pages.dev/llms.txt](https://auto-edi-studio.pages.dev/llms.txt)

---

## Why Operations, ERP & Retail Teams Use auto-edi-studio

1. **Strict Client-Side Privacy (`connect-src 'none'`):** Wholesale unit prices, buyer GLNs, vendor SKUs, and order volumes stay inside browser Web Worker RAM and never touch external servers.
2. **Zero Silent Field Drops:** Every normalized `Line Items` row keeps its 1-based `Source Segment #`, while custom partner segments and `MOA` / `AMT` qualifiers remain inspectable in `Raw & Unmapped Segments`.
3. **Exact BigInt Monetary Math:** Parses `UNA` comma and dot decimals via scaled `BigInt` arithmetic without floating-point rounding bugs, writing canonical OpenXML numeric cells and formula-injection-safe strings.
4. **Partner Column Mapping Presets (PRO):** One-click column layouts for Amazon Vendor US, EU Retail EANCOM (Lidl / Rewe / Maxima), and ERP Accounting Import (SAP / NetSuite / Odoo / Rivile), plus custom JSON templates.

## Synthetic Sample EDI Files (Included in `/samples/`)

- [`samples/sample-x12-850.edi`](./samples/sample-x12-850.edi) - ANSI X12 850 Purchase Order (4010)
- [`samples/sample-x12-810.edi`](./samples/sample-x12-810.edi) - ANSI X12 810 Commercial Invoice (4010)
- [`samples/sample-x12-997.edi`](./samples/sample-x12-997.edi) - ANSI X12 997 Functional Acknowledgment
- [`samples/sample-edifact-orders.edi`](./samples/sample-edifact-orders.edi) - UN/EDIFACT ORDERS (D.96A / EANCOM comma decimal)
- [`samples/sample-edifact-invoic.edi`](./samples/sample-edifact-invoic.edi) - UN/EDIFACT INVOIC (D.96A / EANCOM)

## Format Reference Guides

- [X12 850 Purchase Order Viewer & Excel Exporter](https://auto-edi-studio.pages.dev/x12-850-viewer/) - Inspect ANSI X12 850 purchase orders locally in your browser and export PO1 line items to Excel or CSV. Zero server uploads.
- [X12 810 Invoice Viewer & XLSX Converter](https://auto-edi-studio.pages.dev/x12-810-viewer/) - Parse ANSI X12 810 commercial invoices in-browser, cross-check IT1 lines against TDS totals, and export to Excel.
- [X12 997 Functional Acknowledgment Viewer](https://auto-edi-studio.pages.dev/x12-997-ack-viewer/) - Read ANSI X12 997 functional acknowledgments locally and inspect accepted or rejected group and transaction statuses.
- [EDIFACT ORDERS to Excel Converter](https://auto-edi-studio.pages.dev/edifact-orders-to-excel/) - Convert UN/EDIFACT ORDERS purchase orders to clean Excel workbooks or CSV locally in your browser with zero uploads.
- [EDIFACT INVOIC Viewer & Excel Exporter](https://auto-edi-studio.pages.dev/edifact-invoic-viewer/) - Inspect UN/EDIFACT INVOIC commercial invoices locally, verify MOA+77/79/125 totals, and export to XLSX or CSV.
- [Private EDI to Excel Converter (X12 & EDIFACT)](https://auto-edi-studio.pages.dev/edi-to-excel-private/) - Convert confidential ANSI X12 and UN/EDIFACT orders and invoices to Excel privately in your browser. Zero cloud uploads.
- [X12 850 Purchase Order to CSV Converter](https://auto-edi-studio.pages.dev/x12-850-to-csv/) - Extract ANSI X12 850 PO1 line items, SKUs, quantities, and prices into ERP-ready CSV or XLSX files locally.
- [X12 997 AK5 & AK9 Rejection Status Inspector](https://auto-edi-studio.pages.dev/x12-997-ak5-error-codes/) - Diagnose rejected X12 997 functional acknowledgments locally: check AK5/AK9 status codes and validation warnings instantly.
- [EANCOM D.96A ORDERS Viewer & Excel Exporter](https://auto-edi-studio.pages.dev/eancom-orders-d96a-viewer/) - Open European retail EANCOM D.96A and D.01B ORDERS files locally in your browser and export GTIN/GLN tables to Excel.
- [EANCOM D.96A INVOIC to Excel & CSV Converter](https://auto-edi-studio.pages.dev/eancom-invoic-d96a-to-excel/) - Audit EANCOM D.96A INVOIC supplier invoices locally, verify VAT and MOA totals, and export multi-sheet XLSX workbooks.
- [Batch EDI & ZIP to Multi-Sheet Excel Merger](https://auto-edi-studio.pages.dev/batch-edi-zip-to-xlsx/) - Merge up to 250 ANSI X12 or UN/EDIFACT files or .zip archives into one structured 5-sheet Excel workbook locally.
- [EDIFACT UNA Segment & Decimal Comma Validator](https://auto-edi-studio.pages.dev/edifact-una-decimal-comma-checker/) - Inspect UN/EDIFACT UNA service string delimiters, validate comma vs dot decimals, and export clean Excel numbers.

## One-Time Offline Licensing (Zero Cloud Account)

- **Free Tier (EUR 0):** Inspect and export 1 X12 or EDIFACT file per run to 5-sheet .xlsx, .csv, or .json.
- **Solo Batch PRO (EUR 39 one-time, 1 seat):** Merge up to 250 EDI files or .zip archives + Partner Column Mapping Presets -> [Get Solo Batch PRO](https://payhip.com/b/CkReG)
- **Team / Agency Pack (EUR 99 one-time, up to 5 seats + Stripe VAT invoice):** Shared JSON partner column presets across up to 5 company workstations -> [Get Team 5-Seat Pack](https://payhip.com/b/X0zBh)

## Support & Publisher

Published by **Silent Software** ([https://github.com/silentstudioco/auto-edi-studio](https://github.com/silentstudioco/auto-edi-studio)). Support & billing inquiries: [silentstudiopress@gmail.com](mailto:silentstudiopress@gmail.com).
