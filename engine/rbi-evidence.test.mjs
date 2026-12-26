import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { extractDateFromText, extractNewestDateFromText, parseDocument } from "./parser.mjs";
import { handleInspect, handleOpen } from "./handlers.mjs";

const RBI_LIKE_HTML = `
  <!doctype html>
  <html>
    <head>
      <title>Index To RBI Circulars | Official Website of Reserve Bank of India</title>
    </head>
    <body>
      <div>
        <a href="#mainsection">Skip to main content</a>
        <button aria-pressed="false">Not Pressed</button>
        <nav>
          <ul>
            <li><a href="/scripts/NotificationUserWithdrawnCircular.aspx">Circulars Withdrawn</a></li>
            <li><a href="/scripts/BS_PressReleaseDisplay.aspx">Press Releases</a></li>
          </ul>
        </nav>
        <div role="main" class="container_12">
          <a id="mainsection" name="mainsection"></a>
          <div class="accordion">
            <h3 id="btn2026">2026</h3>
            <ul>
              <li>All Months</li>
              <li>January</li><li>February</li><li>March</li><li>April</li>
              <li>May</li><li>June</li><li>July</li><li>August</li>
              <li>September</li><li>October</li><li>November</li><li>December</li>
            </ul>
          </div>
          <h2>RBI Circulars December - 2026</h2>
          <table>
            <tr>
              <th>Circular Number</th>
              <th>Date Of Issue</th>
              <th>Department</th>
              <th>Subject</th>
              <th>Meant For</th>
            </tr>
            <tr>
              <td><a href="/Scripts/NotificationUser.aspx?Id=13795&Mode=0">RBI/DOR/2026-2027/349</a></td>
              <td>22.12.2026</td>
              <td>Department of Regulation</td>
              <td>Reserve Bank of India (MSME Credit) Amendment Directions, 2026</td>
              <td>All Scheduled Commercial Banks&nbsp</td>
            </tr>
            <tr>
              <td><a href="/Scripts/NotificationUser.aspx?Id=13794&Mode=0">RBI/DOR/2026-2027/348</a></td>
              <td>18.12.2026</td>
              <td>Department of Regulation</td>
              <td>Credit Information Companies Directions, 2026</td>
              <td>All Credit Institutions</td>
            </tr>
          </table>
        </div>
        <footer>
          <h3>Follow RBI</h3>
          <p>Copyright Reserve Bank of India</p>
        </footer>
      </div>
    </body>
  </html>
`;

test("RBI date formats (DD.MM.YYYY, DD-MM-YYYY, Month DD YYYY) parse accurately into YYYY-MM-DD", () => {
  assert.equal(extractDateFromText("22.12.2026"), "2026-12-22");
  assert.equal(extractDateFromText("22-12-2026"), "2026-12-22");
  assert.equal(extractNewestDateFromText("18.12.2026 and 22.12.2026"), "2026-12-22");
  assert.equal(extractNewestDateFromText("Dec 22, 2026 and Dec 24, 2026"), "2026-12-24");
  assert.equal(extractNewestDateFromText("February 09, 2026 (Updated July 23, 2025)"), "2026-02-09");
});

test("handleOpen evaluates OUTDATED per-slice so fresh tables do not inherit unrelated parent outdated warnings", async () => {
  const html = `
    <html><body>
      <main>
        <h2>2020 Legacy Archive</h2>
        <p>This older circular has been withdrawn and superseded by 2026 directions.</p>
        <h2>December 2026 Notifications</h2>
        <table id="dec-2026">
          <tr><th>Date</th><th>Subject</th></tr>
          <tr><td>Dec 24, 2026</td><td>Payment Systems Directions, 2026</td></tr>
        </table>
      </main>
    </body></html>
  `;
  const prevAllow = process.env.ENGINE_ALLOW_LOOPBACK;
  process.env.ENGINE_ALLOW_LOOPBACK = "1";
  const srv = http.createServer((_, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(html);
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${srv.address().port}/rbi-mixed`;

  try {
    const ins = await handleInspect({ contract: "agent-search/1", url, query: "December 2026 Notifications" });
    const decSlice = ins.outline.find((s) => s.kind === "table");
    const legacySlice = ins.outline.find((s) => s.title.includes("Legacy Archive"));
    assert.ok(decSlice && legacySlice);

    const openDec = await handleOpen({ contract: "agent-search/1", url, slice_id: decSlice.slice_id });
    assert.equal(openDec.date, "2026-12-24");
    assert.equal(openDec.warnings.some((w) => w.code === "outdated"), false);

    const openLegacy = await handleOpen({ contract: "agent-search/1", url, slice_id: legacySlice.slice_id });
    assert.equal(openLegacy.warnings.some((w) => w.code === "outdated"), true);
  } finally {
    srv.close();
    if (prevAllow === undefined) delete process.env.ENGINE_ALLOW_LOOPBACK;
    else process.env.ENGINE_ALLOW_LOOPBACK = prevAllow;
  }
});

test("RBI-like HTML strips nav/footer/skip/filter boilerplate, preserves circular links & dates, and avoids false OUTDATED", async () => {
  const prevAllow = process.env.ENGINE_ALLOW_LOOPBACK;
  process.env.ENGINE_ALLOW_LOOPBACK = "1";
  const srv = http.createServer((_, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(RBI_LIKE_HTML);
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${srv.address().port}/Scripts/BS_CircularIndexDisplay.aspx`;

  try {
    const ins = await handleInspect({
      contract: "agent-search/1",
      url,
      query: "Reserve Bank of India circular MSME 2026",
    });

    const titles = ins.outline.map((s) => s.title);
    assert.equal(titles.some((t) => /follow rbi/i.test(t)), false, "footer 'Follow RBI' must be excluded");
    assert.equal(titles.some((t) => /^2026$/.test(t)), false, "year filter menu '2026' must be excluded");
    assert.equal(
      ins.warnings.some((w) => w.code === "outdated"),
      false,
      "nav link 'Circulars Withdrawn' must not trigger false OUTDATED warning",
    );

    assert.equal(ins.outline[0].kind, "table", "circular table must rank first");
    const op = await handleOpen({
      contract: "agent-search/1",
      url,
      slice_id: ins.outline[0].slice_id,
    });
    assert.equal(op.date, "2026-12-22");
    assert.equal(op.warnings.length, 0);
    assert.ok(op.content.includes("MSME Credit"), "expected circular subject");
    assert.ok(
      op.content.includes(`/Scripts/NotificationUser.aspx?Id=13795&Mode=0`),
      "expected circular link preserved in table",
    );
    assert.equal(op.content.includes("Skip to main content"), false);
    assert.equal(op.content.includes("Not Pressed"), false);
  } finally {
    srv.close();
    if (prevAllow === undefined) delete process.env.ENGINE_ALLOW_LOOPBACK;
    else process.env.ENGINE_ALLOW_LOOPBACK = prevAllow;
  }
});

test("Genuine superseded/withdrawn document prose still triggers OUTDATED warning", () => {
  const html = `
    <html><body>
      <main>
        <h1>Master Circular on Priority Sector Lending</h1>
        <p>This circular has been withdrawn and superseded by Master Direction RBI/FIDD/2026-27/120.</p>
      </main>
    </body></html>
  `;
  const doc = parseDocument({
    url: "https://rbi.org.in/Scripts/NotificationUser.aspx?Id=100",
    body: html,
    contentType: "text/html",
  });
  assert.equal(doc.warnings.some((w) => w.code === "outdated"), true);
});
