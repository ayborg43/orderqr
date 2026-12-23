import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const pub = (f) => new URL("../public/" + f, import.meta.url);

test("both contact phone numbers are in site.js and footers show them", () => {
  const site = readFileSync(pub("site.js"), "utf8");
  assert.match(site, /phones: \['08060723053', '09116896747'\]/);
  for (const f of ["index", "pricing", "demo", "terms", "privacy"]) {
    assert.match(readFileSync(pub(f + ".html"), "utf8"), /data-phones/, f);
  }
});

test("phone links render as tel: with the country code", () => {
  const src = readFileSync(pub("site.js"), "utf8");
  const el = { dataset: {}, innerHTML: "" };
  const doc = {
    readyState: "complete", getElementById: () => null, addEventListener() {},
    querySelectorAll: (q) => (q === "[data-phones]" ? [el] : []),
  };
  new Function("window", "document", "fetch", src)({}, doc, undefined);
  assert.match(el.innerHTML, /href="tel:\+2348060723053">08060723053</);
  assert.match(el.innerHTML, /href="tel:\+2349116896747">09116896747</);
});
