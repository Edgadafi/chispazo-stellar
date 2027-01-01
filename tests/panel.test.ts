import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.ETHERFUSE_MODE = "testnet_sim";
process.env.STELLAR_CONTRACT_ID = "";
process.env.STELLAR_RELAYER_SECRET = "";
process.env.CHISPAZO_WRITE_TOKEN = "test-write-token-32chars-ok";
process.env.CHISPAZO_DB_PATH = join(mkdtempSync(join(tmpdir(), "chispazo-panel-")), "panel.sqlite");

const { configureWriteAuth } = await import("../server/auth.js");
const { openDb, closeDb } = await import("../server/db.js");
const { handle } = await import("../server/index.js");

openDb(process.env.CHISPAZO_DB_PATH);
const auth = configureWriteAuth("127.0.0.1");

const server = createServer((req, res) => {
  handle(req, res).catch(() => {
    res.writeHead(500);
    res.end();
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
if (!address || typeof address === "string") throw new Error("listen_failed");
const base = `http://127.0.0.1:${address.port}`;

const page = await fetch(`${base}/`);
assert.equal(page.status, 200);
const html = await page.text();
assert.match(html, /CHI\$PAZ0/);
assert.match(html, /Para el comercio de calle en LATAM/);
assert.match(html, /\/logo-chrome-lockup\.png/);
assert.match(html, /\/logo-chrome-lockup-light\.png/);
assert.match(html, /chispa_theme/);
assert.match(html, /data-view="cliente"/);
assert.match(html, /data-view="comercio"/);
assert.match(html, /data-view="chispa"/);
assert.match(html, /id="write-token"/);
assert.match(html, /role="tablist"/);
assert.doesNotMatch(html, new RegExp(auth.token));
assert.doesNotMatch(html, /chispazo-write-token/);

const panelJs = await fetch(`${base}/panel.js`);
assert.equal(panelJs.status, 200);

const i18nJs = await fetch(`${base}/i18n.js`);
assert.equal(i18nJs.status, 200);
const i18nText = await i18nJs.text();
assert.match(i18nText, /CHI\$PAZ0/);
assert.match(i18nText, /Español/);
assert.match(i18nText, /chispa_theme/);
assert.match(i18nText, /theme.light/);
assert.match(i18nText, /Claro/);
assert.match(html, /CHI\$PAZ0/);
assert.match(html, /Para el comercio de calle en LATAM/);
assert.match(html, /\/logo-chrome-lockup\.png/);
assert.match(html, /\/logo-chrome-lockup-light\.png/);
assert.doesNotMatch(html, /<h1[^>]*>CHI\$PAZ0<\/h1>/);

const styles = await fetch(`${base}/styles.css`);
assert.equal(styles.status, 200);
const css = await styles.text();
assert.match(css, /html\[data-theme="light"\]/);
assert.match(css, /--color-background: #f4f6f8/);
assert.match(css, /--color-link: #92400e/);
assert.match(css, /prefers-reduced-motion: reduce/);
assert.match(css, /coin-catch-light/);
assert.match(css, /orbit-return/);
assert.match(html, /brand-lockup-stage/);
assert.match(html, /brand-orbit-motion/);
assert.doesNotMatch(html, /<h1[^>]*>CHI\$PAZ0<\/h1>/);

const logo = await fetch(`${base}/logo-chrome.png`);
assert.equal(logo.status, 200);
assert.equal(logo.headers.get("content-type"), "image/png");

const logoLight = await fetch(`${base}/logo-chrome-light.png`);
assert.equal(logoLight.status, 200);
assert.equal(logoLight.headers.get("content-type"), "image/png");

const lockup = await fetch(`${base}/logo-chrome-lockup.png`);
assert.equal(lockup.status, 200);
assert.equal(lockup.headers.get("content-type"), "image/png");

const lockupLight = await fetch(`${base}/logo-chrome-lockup-light.png`);
assert.equal(lockupLight.status, 200);
assert.equal(lockupLight.headers.get("content-type"), "image/png");

const cliente = await fetch(`${base}/cliente`);
assert.equal(cliente.status, 200);
assert.match(await cliente.text(), /Pedido por chat/);

const comercio = await fetch(`${base}/comercio`);
assert.equal(comercio.status, 200);
assert.match(await comercio.text(), /Asistente del comercio/);

const copyJs = await fetch(`${base}/chispa-copy.js`);
assert.equal(copyJs.status, 200);
assert.match(copyJs.headers.get("content-type") || "", /javascript/);

const chispa = await fetch(`${base}/chispa`);
assert.equal(chispa.status, 200);
const chispaHtml = await chispa.text();
assert.match(chispaHtml, /Agente de reabasto/);
assert.match(chispaHtml, /class="chispa-copy"/);
assert.doesNotMatch(chispaHtml, /<pre id="detail"/);
assert.doesNotMatch(chispaHtml, /<pre id="report"/);
assert.match(html, /data-field="detail" class="chispa-copy"/);
assert.match(html, /data-field="report" class="chispa-copy/);
assert.doesNotMatch(html, /<pre data-field="detail"/);
assert.doesNotMatch(html, /<pre data-field="report" class="chispa-copy/);

server.close();
closeDb();
console.log("OK panel");
