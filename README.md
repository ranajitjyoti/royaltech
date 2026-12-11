# royaltech

## Move current stock to Missing Items

Run `src/htmlDesign/supabase-cakes-missing-items.sql` in the Supabase SQL Editor
after `supabase-cakes-current-stock.sql`. In Current Stock, open a product's
lot and choose **Move to Missing Items**, then confirm the quantity. The move
atomically reduces that lot and records the missing items; it is not counted as
a sale. Missing Items records the date of the move.

## Import food stock from a delivery PDF

Run `src/htmlDesign/supabase-cakes-challan-import.sql` in the Supabase SQL Editor
after `supabase-cakes-current-stock.sql`. Sign in as a stock admin on Order Cakes
and use **Import food stock** to select a PDF. Review the detected quantities and
adjust them if needed; stock is updated only after selecting **Add stock**.
The importer reads item names and quantities, plus the delivery date and order
number where present for stock history and duplicate checks. It does not import
challan prices; stock uses the catalog price.

The importer supports the supplied scanned Sales Order layout and the supplied
text-based Delivery Challan layout. Other layouts may not be recognized. PDF
text extraction and OCR run on the device; the PDF itself is not uploaded. The browser needs internet
access to download the PDF/OCR libraries and language data and to save stock.
Only matched food lines are added. Choose a catalog food product or skip each
unmatched line during review. Check names, units and quantities against the PDF;
if a quantity cannot be read reliably, enter it or skip that line. Skip any
unclear unit unless the PDF lists pieces. Items in the catalog's
Non-Food Items and Packaging section (including ketchup and spoons) are skipped.
Check the original PDF for any rows OCR may have missed.

Re-run the SQL file after upgrading to support challans without order numbers.
Imports are atomic and duplicate-checked by PDF hash and, when present, order
number. Without an order number, a modified or regenerated PDF is not detected
as a duplicate. The same file cannot be imported again even if lines were skipped. Stock lots
use the delivery date at 6:00 AM India time (or the import time if earlier on
the same day); movement analytics record the actual import date. Re-imports and
failed database writes do not add stock. On-device OCR can still make mistakes,
so keep the original challan for reference.