import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const html = readFileSync(new URL("../public/guest.html", import.meta.url), "utf8");

// M4: the confirmation sheet stays open while the kitchen cancels. It must follow the order.
test("guest confirmation sheet switches to 'cancelled, nothing to pay' when the order is cancelled", () => {
  assert.match(html, /function renderDoneState\(/);
  assert.match(html, /'Order cancelled'/);
  assert.match(html, /Nothing to pay for this order/);
  // the polling loop refreshes the whole sheet, not only the progress bar
  assert.match(html, /if \(shown\) renderDoneState\(shown\)/);
  assert.doesNotMatch(html, /if \(shown\) \$\('#doneTrack'\)/);
});
