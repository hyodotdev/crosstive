# Payments Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Payments.

- **The module never sees a card number.** It passes Apple's or Google's encrypted token on, and
  logs nothing of it.
- **Apple's sheet stays open after `pay`** until `finish`, so the user sees whether the charge
  worked. It gives up by itself after about half a minute.
- **Google's client takes and answers JSON.** `GooglePayJson` is the only place that knows its
  names.
- **Google's launcher takes a finished task**, whose failure holds the sheet to open.
- **No in-app purchases here.** They are openiap's.
- **Verify:** an iOS simulator has test cards and pays with any merchant ID in the entitlements.
  Google Pay needs a signed-in account on the device, and `test`.
