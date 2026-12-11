# royaltech

## Import food stock from a delivery PDF

Run `src/htmlDesign/supabase-cakes-challan-import.sql` in the Supabase SQL Editor
after `supabase-cakes-current-stock.sql`. Sign in as a stock admin on Order Cakes
and use **Import food stock** to select a PDF. Review the detected quantities and
adjust them if needed; stock is updated only after confirming the review.

The importer currently supports the supplied Sales Order layout with a
`SAL-ORD-...` number, delivery date and numbered item table. PDF rendering and OCR
run on the device; the PDF itself is not uploaded. The browser needs internet
access to download the PDF/OCR libraries and language data and to save stock.
Only confidently matched food lines are added. Items in the catalog's Non-Food
Items and Packaging section (including ketchup and spoons), unclear lines and
unmatched lines are skipped and listed; add any skipped food manually. The
entire order cannot be imported again, even if some lines were skipped.

Imports are atomic and duplicate-checked by PDF hash and order number. Stock lots
use the delivery date at 6:00 AM India time (or the import time if earlier on
the same day); movement analytics record the actual import date. Re-imports and
failed database writes do not add stock. On-device OCR can still make mistakes,
so keep the original challan for reference.