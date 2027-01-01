/**
 * Capture real English + light-theme screens from production.
 * Stops on the first live-site failure. Never writes payment tokens to disk logs.
 */
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(ROOT, "captures");
const BASE = "https://chispazo-stellar.vercel.app";
const FAIL = path.join(ROOT, "captures", "FAILURE.txt");

fs.mkdirSync(OUT, { recursive: true });

function redact(text) {
  return String(text || "").replace(/\?t=[^&\s"'<>]+/gi, "?t=REDACTED");
}

async function fail(page, step, detail) {
  const shot = path.join(OUT, `FAIL-${step}.png`);
  try {
    if (page) await page.screenshot({ path: shot, fullPage: true });
  } catch {
    /* ignore */
  }
  const body = [
    `step: ${step}`,
    `detail: ${redact(detail)}`,
    `url: ${page ? redact(page.url()) : ""}`,
    `time: ${new Date().toISOString()}`,
  ].join("\n");
  fs.writeFileSync(FAIL, body);
  console.error(body);
  process.exit(1);
}

async function applyPrefs(target) {
  await target.addInitScript(() => {
    localStorage.setItem("chispa_lang", "en");
    localStorage.setItem("chispa_theme", "light");
  });
}

async function forceEnglishLight(page) {
  const en = page.locator('[data-lang="en"]');
  if (await en.count()) await en.first().click();
  const light = page.locator('[data-theme-choice="light"]');
  if (await light.count()) await light.first().click();
  await page.waitForFunction(() => document.documentElement.lang === "en");
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
}

async function blurPaymentTokens(page) {
  await page.evaluate(() => {
    const redactText = (value) => String(value || "").replace(/\?t=[^&\s"'<>]+/gi, "?t=••••");
    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        if (/\?t=/.test(node.nodeValue || "")) node.nodeValue = redactText(node.nodeValue);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node;
      if (el.tagName === "A" && el.href && /\?t=/.test(el.href)) {
        el.setAttribute("data-token-blur", "1");
        el.style.filter = "blur(7px)";
        el.style.userSelect = "none";
      }
      if (el.tagName === "IMG" && el.src && /\?t=/.test(el.src)) {
        // Keep the QR pixels; the token lives in the request URL, not the image.
      }
      for (const child of [...el.childNodes]) walk(child);
    };
    walk(document.body);
    document.querySelectorAll(".token-card, #write-token").forEach((el) => {
      el.style.visibility = "hidden";
    });
  });
}

async function waitForBotText(page, pattern, timeout = 25000) {
  await page.waitForFunction(
    (src) => {
      const thread = document.querySelector("#view-cliente [data-field='thread'], main[data-view='cliente'] #thread, #thread");
      return thread && new RegExp(src, "i").test(thread.innerText || "");
    },
    pattern,
    { timeout },
  );
}

async function pageLooksBroken(page) {
  const text = await page.locator("body").innerText();
  if (/Ocurrió un error interno|An internal error occurred|internal_error/i.test(text)) {
    return text.slice(0, 500);
  }
  return null;
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  locale: "en-US",
  colorScheme: "light",
});
await applyPrefs(context);
const page = await context.newPage();
page.setDefaultTimeout(30000);

try {
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await forceEnglishLight(page);
  const brokenHome = await pageLooksBroken(page);
  if (brokenHome) await fail(page, "home", brokenHome);

  await page.locator("[data-send='quick.menu']").click();
  try {
    await waitForBotText(page, "Pot coffee");
  } catch (err) {
    const broken = await pageLooksBroken(page);
    await fail(page, "menu", broken || (await page.locator("#view-cliente [data-field='thread']").innerText()) || String(err));
  }
  const afterMenu = await pageLooksBroken(page);
  if (afterMenu) await fail(page, "menu", afterMenu);
  await page.locator("#view-cliente [data-field='thread']").evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await blurPaymentTokens(page);
  await page.screenshot({ path: path.join(OUT, "02-menu.png") });

  await page.locator("[data-send='quick.add']").click();
  try {
    await waitForBotText(page, "Your order|Total");
  } catch (err) {
    const broken = await pageLooksBroken(page);
    await fail(page, "add", broken || (await page.locator("#view-cliente [data-field='thread']").innerText()) || String(err));
  }
  await page.locator("#view-cliente [data-field='thread']").evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await blurPaymentTokens(page);
  await page.screenshot({ path: path.join(OUT, "02-add.png") });

  await page.locator("[data-send='quick.pay']").click();
  try {
    await waitForBotText(page, "Charge|QR|/pagar/");
    await page.waitForSelector("#view-cliente [data-field='thread'] img", { timeout: 25000 });
  } catch (err) {
    const broken = await pageLooksBroken(page);
    await fail(page, "charge", broken || (await page.locator("#view-cliente [data-field='thread']").innerText()) || String(err));
  }
  const afterPay = await pageLooksBroken(page);
  if (afterPay) await fail(page, "charge", afterPay);
  await page.locator("#view-cliente [data-field='thread']").evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await page.locator("#view-cliente [data-field='thread'] img").scrollIntoViewIfNeeded();
  await blurPaymentTokens(page);
  await page.screenshot({ path: path.join(OUT, "02-charge-qr.png") });

  const payHref = await page.locator("#view-cliente [data-field='thread'] a[href*='/pagar/']").first().getAttribute("href");
  if (!payHref) await fail(page, "charge", "Payment link missing after charge.");

  const payPage = await context.newPage();
  await applyPrefs(payPage);
  await payPage.goto(payHref, { waitUntil: "networkidle" });
  await forceEnglishLight(payPage);
  const payBroken = await pageLooksBroken(payPage);
  if (payBroken) await fail(payPage, "pay-page", payBroken);
  const payStatus = await payPage.locator("#status").innerText();
  if (/could not|missing|not found|failed/i.test(payStatus)) {
    await fail(payPage, "pay-page", payStatus);
  }
  await payPage.locator("#pay").scrollIntoViewIfNeeded();
  await blurPaymentTokens(payPage);
  await payPage.screenshot({ path: path.join(OUT, "03-pay.png") });

  await payPage.locator("#pay").click();
  try {
    await payPage.waitForFunction(() => {
      const status = document.getElementById("status")?.textContent || "";
      return /paid|confirmed|Payment/i.test(status) && !/confirming/i.test(status);
    }, { timeout: 60000 });
  } catch (err) {
    await fail(payPage, "simulate", (await payPage.locator("#status").innerText()) || String(err));
  }
  const paidStatus = await payPage.locator("#status").innerText();
  if (/fail|could not|expired|missing/i.test(paidStatus)) {
    await fail(payPage, "simulate", paidStatus);
  }
  await payPage.waitForSelector("#receipt:not([hidden])", { timeout: 20000 }).catch(() => {});
  const verifyBtn = payPage.locator("#verify");
  if (await verifyBtn.count()) await verifyBtn.scrollIntoViewIfNeeded();
  await blurPaymentTokens(payPage);
  await payPage.screenshot({ path: path.join(OUT, "03-receipt.png") });

  const verifyHref = await payPage.locator("#verify a").getAttribute("href");
  if (!verifyHref) await fail(payPage, "receipt", "Verify link missing after simulated payment.");

  const verifyPage = await context.newPage();
  await applyPrefs(verifyPage);
  await verifyPage.goto(new URL(verifyHref, BASE).toString(), { waitUntil: "networkidle" });
  await forceEnglishLight(verifyPage);
  try {
    await verifyPage.waitForFunction(() => {
      const status = document.getElementById("status")?.textContent || "";
      return status && !/loading|checking/i.test(status);
    }, { timeout: 45000 });
  } catch (err) {
    await fail(verifyPage, "verify", String(err));
  }
  // Chain confirmation can lag; poll the live page briefly.
  for (let i = 0; i < 12; i++) {
    const status = await verifyPage.locator("#status").innerText();
    const hashes = await verifyPage.locator("#hashes").innerText().catch(() => "");
    if (/verified|matches|ok/i.test(status) && hashes) break;
    await verifyPage.reload({ waitUntil: "networkidle" });
    await forceEnglishLight(verifyPage);
    await verifyPage.waitForTimeout(2500);
  }
  const verifyStatus = await verifyPage.locator("#status").innerText();
  const verifyBody = await verifyPage.locator("body").innerText();
  if (/not found|could not|fail|mismatch|internal error/i.test(verifyStatus + "\n" + verifyBody) && !/verified/i.test(verifyStatus)) {
    await fail(verifyPage, "verify", verifyStatus + "\n" + verifyBody.slice(0, 600));
  }
  await verifyPage.locator("#status").scrollIntoViewIfNeeded();
  await blurPaymentTokens(verifyPage);
  await verifyPage.screenshot({ path: path.join(OUT, "03-verify.png") });

  const expertHref = await verifyPage.locator("#expert a").getAttribute("href");
  if (!expertHref) await fail(verifyPage, "verify", "Stellar Expert link missing on verify page.\n" + verifyBody.slice(0, 600));

  const expert = await context.newPage();
  await expert.setViewportSize({ width: 1280, height: 800 });
  await expert.goto(expertHref, { waitUntil: "domcontentloaded", timeout: 60000 });
  await expert.waitForTimeout(4000);
  const expertText = await expert.locator("body").innerText();
  if (/not found|error 404|failed to load/i.test(expertText) && !/testnet|transaction/i.test(expertText)) {
    await fail(expert, "stellar-expert", expertText.slice(0, 500));
  }
  await expert.screenshot({ path: path.join(OUT, "03-expert.png") });

  const meta = {
    capturedAt: new Date().toISOString(),
    theme: "light",
    lang: "en",
    base: BASE,
    verifyStatus,
    expertHost: new URL(expertHref).host,
    receiptId: (verifyHref.match(/rx_[a-z0-9]+/i) || [])[0] || null,
    tx: (expertHref.match(/\/tx\/([a-f0-9]+)/i) || [])[1] || null,
  };
  fs.writeFileSync(path.join(OUT, "meta.json"), JSON.stringify(meta, null, 2));
  if (fs.existsSync(FAIL)) fs.unlinkSync(FAIL);
  console.log(JSON.stringify(meta, null, 2));
} catch (err) {
  await fail(page, "unexpected", err?.stack || String(err));
} finally {
  await browser.close();
}
