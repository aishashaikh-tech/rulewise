import test from "node:test";
import assert from "node:assert/strict";
import { parseDocument } from "./parser.mjs";

test("Batch 1: nested layout table preserves surrounding headings, prose, and inner financial tables", () => {
  const html = `
    <html><body>
      <main>
        <table class="page-layout">
          <tr>
            <td>
              <h2>Item 7. Management Discussion</h2>
              <p>Retail revenue grew 4.2% year-over-year across domestic stores.</p>
              <p><b>CONSOLIDATED STATEMENTS OF EARNINGS</b></p>
              <table id="earnings">
                <tr><th>Metric</th><th>FY2025</th><th>FY2024</th></tr>
                <tr><td>Revenue</td><td>41,528</td><td>43,452</td></tr>
                <tr><td>Operating income</td><td>1,745</td><td>1,812</td></tr>
              </table>
              <p>Post-table footnote: Comparable store sales stabilized in Q4.</p>
            </td>
          </tr>
        </table>
      </main>
    </body></html>
  `;
  const doc = parseDocument({
    url: "https://example.org/filing.htm",
    body: html,
    contentType: "text/html",
  });

  const tables = doc.slices.filter((s) => s.kind === "table");
  assert.equal(tables.length, 1);
  assert.ok(tables[0].title.includes("CONSOLIDATED STATEMENTS OF EARNINGS"));
  assert.ok(tables[0].content.includes("41,528") && tables[0].content.includes("1,745"));

  const allProse = doc.slices
    .filter((s) => s.kind === "section")
    .map((s) => s.content)
    .join("\n");
  assert.ok(allProse.includes("Retail revenue grew 4.2%"), "prose before inner table must be preserved");
  assert.ok(allProse.includes("Comparable store sales stabilized"), "prose after inner table must be preserved");
});

test("Batch 1: multiple adjacent tables each retain their own heading, units, and rows", () => {
  const html = `
    <html><body>
      <main>
        <h2>Consolidated Balance Sheets</h2>
        <p>(in millions)</p>
        <table id="assets">
          <tr><th>Assets</th><th>FY2025</th></tr>
          <tr><td>Merchandise inventories</td><td>5,174</td></tr>
          <tr><td>Total assets</td><td>15,820</td></tr>
        </table>
        <p><b>LIABILITIES AND EQUITY</b></p>
        <p>(in millions)</p>
        <table id="liabilities">
          <tr><th>Liabilities</th><th>FY2025</th></tr>
          <tr><td>Long-term debt</td><td>1,148</td></tr>
          <tr><td>Total liabilities</td><td>12,690</td></tr>
        </table>
      </main>
    </body></html>
  `;
  const doc = parseDocument({
    url: "https://example.org/adjacent.htm",
    body: html,
    contentType: "text/html",
  });
  const tables = doc.slices.filter((s) => s.kind === "table");
  assert.equal(tables.length, 2);
  assert.ok(tables[0].title.includes("Consolidated Balance Sheets"));
  assert.ok(tables[0].content.includes("(in millions)") && tables[0].content.includes("5,174"));
  assert.ok(tables[1].title.includes("LIABILITIES AND EQUITY"));
  assert.ok(tables[1].content.includes("(in millions)") && tables[1].content.includes("1,148"));
});
