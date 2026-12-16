# royaltech

## Accounts

Run `src/htmlDesign/supabase-cakes-expenses.sql`, then
`src/htmlDesign/supabase-cakes-accounts.sql` in the Supabase SQL Editor.
Authorized admins can open **Accounts** from Profile, enter the money held now
as the opening balance, then record expenses and credits. The balance is the
opening amount plus credits minus expenses recorded after the opening was set;
negative balances are allowed. Earlier expenses remain in history but are not
deducted again, and later edits or deletion of those earlier records do not change
the balance. Correcting the opening amount does not reset its starting time.
New Accounts entries use the server's India date; the Expenses page allows a
payment date to be chosen. Existing Expenses entries recorded
after setup, including later edits and deletions, affect the same balance.

PhonePe, Bank Deposit and Self Funding are credits: record only money newly
entering this balance, not transfers of money already counted. Sales and other
cash flows are not added automatically. Admins can add or disable expense and
credit categories under **Shop Management → Accounts categories**; historic
entries are preserved. Other one-off categories can be entered during an update.

## Shop operations materials

Open **Packaging & disposables** from Order Cakes or Shop Management. This view
uses the existing Order Cakes non-food catalog and stock, including its cart and
stock actions. In Shop Management, choose **Shop operations materials** under
**Product → Show on page** to add an item and optional photo. Edit existing
items under **Catalog → Order cakes page → Non-Food Items and Packaging**.
Check the confirmation or error beside Add Product before retrying. New
materials appear as out of stock until stock is added.
Items in this category remain in the Order Cakes catalog as well, subject to
its visibility settings.
The materials view shows the category even if it is hidden on Order Cakes;
individual item visibility settings still apply.

## Materials stock page

Run `src/htmlDesign/supabase-materials-stock.sql` in the Supabase SQL Editor
after `supabase-catalog.sql` and `supabase-cakes-current-stock.sql`. The new
function makes materials stock keys and quantities public, without granting
public access to the stock table. Open **Shop Operations Materials** from the
profile menu to search and filter the catalog by stock status. Items without a
stock record appear under Out of stock and are marked "No stock recorded yet".
Quantities include all current stock, including older lots. The legacy keys in
the SQL file must be kept in sync if the static non-food cards change.

Re-run the materials stock SQL after upgrading to enable stock edits and the
food-only Current Stock view and clear action. Add materials with the card
buttons, adjust their quantities, and open the floating cart to send them to
WhatsApp; review and send the draft
there. Authorized admins can also use **More** on a card to confirm a count, or
choose **Add new stock** or **Update current count** in the cart. Updates use the existing stock
lot and FIFO logic and reject stock keys belonging to a food category. Changes
appear on this page after saving; food items are not listed here. The legacy
Ketchup card is excluded from materials stock even though it remains in the
Order Cakes non-food catalog.

Current Stock shows food only, including ketchup. Its totals, lot details and
clear action exclude materials. Existing materials remain in the shared stock
database and are managed on the materials page.

## Move current stock to Missing Items

Run `src/htmlDesign/supabase-cakes-missing-items.sql` in the Supabase SQL Editor
after `supabase-cakes-current-stock.sql` and `supabase-materials-stock.sql`.
In Current Stock, open a product's
lot and choose **Move to Missing Items**, then confirm the quantity. The move
atomically reduces that lot and records the missing items; it is not counted as
a sale. Missing Items records the date of the move.

Admins can also hold a stock card for about two seconds (or choose **Select
items**) to select multiple products. The floating actions remove or move the
entire quantity of every selected product, including selections hidden by a
filter. The operation is atomic and refuses stale quantities; refresh and
select again if stock changed.

## Import food stock from a delivery PDF

Run `src/htmlDesign/supabase-cakes-challan-import.sql` in the Supabase SQL Editor
after `supabase-cakes-current-stock.sql`. Sign in as a stock admin on Order Cakes
and use **Import food stock** to select a PDF. Review the detected quantities and
adjust them if needed; stock is updated only after selecting **Add stock**.
The importer reads item names and quantities, plus the delivery date and order
number where present for stock history and duplicate checks. It does not import
challan prices; stock uses the catalog price.
For a scanned PDF with an unreadable or missing delivery date or order number,
enter the actual delivery date and verify the order number during review. The
order date is not automatically treated as the delivery date.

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