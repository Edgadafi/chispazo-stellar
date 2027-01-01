const ORBIT_PATH = "M 632.1 267.4 L 632.9 273.3 L 632.0 279.8 L 629.3 286.7 L 624.8 294.0 L 618.7 301.7 L 610.8 309.7 L 601.3 318.0 L 590.3 326.4 L 577.8 335.1 L 563.8 343.8 L 548.5 352.6 L 531.9 361.4 L 514.2 370.1 L 495.5 378.7 L 475.8 387.2 L 455.4 395.5 L 434.3 403.4 L 412.6 411.1 L 390.6 418.4 L 368.2 425.3 L 345.7 431.8 L 323.3 437.8 L 300.9 443.2 L 278.9 448.1 L 257.3 452.4 L 236.2 456.0 L 215.8 459.1 L 196.2 461.5 L 177.5 463.2 L 159.9 464.2 L 143.4 464.5 L 128.2 464.2 L 114.3 463.1 L 101.9 461.4 L 91.0 459.0 L 81.6 456.0 L 73.9 452.3 L 67.8 448.0 L 63.5 443.1 L 60.9 437.6 L 60.1 431.7 L 61.0 425.2 L 63.7 418.3 L 68.2 411.0 L 74.3 403.3 L 82.2 395.3 L 91.7 387.0 L 102.7 378.6 L 115.2 369.9 L 129.2 361.2 L 144.5 352.4 L 161.1 343.6 L 178.8 334.9 L 197.5 326.3 L 217.2 317.8 L 237.6 309.5 L 258.7 301.6 L 280.4 293.9 L 302.4 286.6 L 324.8 279.7 L 347.3 273.2 L 369.7 267.2 L 392.1 261.8 L 414.1 256.9 L 435.7 252.6 L 456.8 249.0 L 477.2 245.9 L 496.8 243.5 L 515.5 241.8 L 533.1 240.8 L 549.6 240.5 L 564.8 240.8 L 578.7 241.9 L 591.1 243.6 L 602.0 246.0 L 611.4 249.0 L 619.1 252.7 L 625.2 257.0 L 629.5 261.9 L 632.1 267.4 Z";

function logoMarkup(id) {
  return `
    <div class="brand-lockup-stage">
      <svg class="brand-orbit-motion brand-orbit-back" viewBox="0 0 704 717" aria-hidden="true">
        <ellipse class="orbit-cycle" cx="346.5" cy="352.5" rx="298" ry="76" transform="rotate(-16.6 346.5 352.5)" />
        <circle class="orbit-token" r="26">
          <animateMotion dur="8s" repeatCount="indefinite" rotate="0" path="${ORBIT_PATH}" />
        </circle>
      </svg>
      <img class="brand-lockup" src="../assets/logo-chrome-lockup.png" width="420" height="428" alt="CHI$PAZ0" />
      <span class="brand-shine" aria-hidden="true"></span>
      <svg class="brand-orbit-motion brand-orbit-front" viewBox="0 0 704 717" aria-hidden="true">
        <defs>
          <clipPath id="${id}-front-half" clipPathUnits="userSpaceOnUse">
            <polygon points="0,447.45 704,237.58 704,717 0,717" />
          </clipPath>
          <clipPath id="${id}-coin-front" clipPathUnits="userSpaceOnUse">
            <circle cx="338" cy="312" r="220" />
          </clipPath>
        </defs>
        <g clip-path="url(#${id}-front-half)">
          <g clip-path="url(#${id}-coin-front)">
            <ellipse class="orbit-cycle" cx="346.5" cy="352.5" rx="298" ry="76" transform="rotate(-16.6 346.5 352.5)" />
            <circle class="orbit-token" r="26">
              <animateMotion dur="8s" repeatCount="indefinite" rotate="0" path="${ORBIT_PATH}" />
            </circle>
          </g>
        </g>
      </svg>
    </div>`;
}

document.getElementById("logo1").innerHTML = logoMarkup("open");
document.getElementById("logo5").innerHTML = logoMarkup("close");

const CAPTIONS = {
  1: "On the street, sales happen fast, and proof often gets lost.\nCHI$PAZ0 is QR payment collection for street vendors.",
  2: "The customer orders in a simple chat and gets a QR code.\nNo wallet to install, and no gas to pay.",
  3: "The bank payment in this demo is simulated.\nThe on-chain record is on Stellar Testnet.",
  "3b": "Our contract settles the sale, separates treasury from an estimated tax reserve,\nand stores a receipt hash that can be checked.",
  4: "The merchant reviews sales and reports. ChIspA, our agent, suggests restocking\nand pays a test supplier under an allowance that expires.",
  "4b": "Large payments need the merchant's approval.",
  5: "Code, tests and testnet transactions are in our repository.\nCHI$PAZ0: every street sale, with proof.",
};

const SHOTS = {
  menu: "../captures/02-menu.png",
  add: "../captures/02-add.png",
  qr: "../captures/02-charge-qr.png",
  pay: "../captures/03-pay.png",
  receipt: "../captures/03-receipt.png",
  verify: "../captures/03-verify.png",
  expert: "../captures/03-expert.png",
  merchant: "../captures/04-merchant-report.png",
  restock: "../captures/04-restock-propose.png",
};

const scenes = {
  1: document.getElementById("s1"),
  2: document.getElementById("s2"),
  3: document.getElementById("s3"),
  4: document.getElementById("s4"),
  5: document.getElementById("s5"),
};

const FADE = 0.45;
const CUTS = [12, 40, 65, 90];

function easeOut(x) {
  const t = Math.min(1, Math.max(0, x));
  return 1 - (1 - t) ** 3;
}

function setCaption(text) {
  document.querySelector("#caption span").textContent = text;
}

function showScene(n) {
  for (const [key, el] of Object.entries(scenes)) {
    el.classList.toggle("on", Number(key) === n);
  }
  setCaption(CAPTIONS[n]);
}

function clearRings() {
  for (const ring of document.querySelectorAll(".ring")) {
    ring.classList.remove("on");
    ring.style.opacity = "0";
  }
}

function setRing(el, box, t, since) {
  clearRings();
  el.style.left = box.left;
  el.style.top = box.top;
  el.style.width = box.width;
  el.style.height = box.height;
  el.classList.add("on");
  const local = Math.max(0, t - since);
  el.style.opacity = String(local >= FADE ? 1 : easeOut(local / FADE));
}

function fadeShot(img, t, since) {
  const local = Math.max(0, t - since);
  img.style.opacity = String(local >= 0.4 ? 1 : easeOut(local / 0.4));
}

function applyMotion(t) {
  let outgoing = 0;
  let incoming = 1;
  let progress = 1;
  for (const cut of CUTS) {
    if (t > cut && t < cut + FADE) {
      outgoing = cut === 12 ? 1 : cut === 40 ? 2 : cut === 65 ? 3 : 4;
      incoming = outgoing + 1;
      progress = easeOut((t - cut) / FADE);
    }
  }
  for (const [key, el] of Object.entries(scenes)) {
    const n = Number(key);
    let opacity = 0;
    let y = 0;
    if (outgoing && n === outgoing) {
      opacity = 1 - progress;
      y = -18 * progress;
    } else if (outgoing && n === incoming) {
      opacity = progress;
      y = 28 * (1 - progress);
    } else if (!outgoing) {
      const active = t <= 12 ? 1 : t < 40 ? 2 : t < 65 ? 3 : t < 90 ? 4 : 5;
      opacity = n === active ? 1 : 0;
    }
    el.style.opacity = String(opacity);
    el.style.transform = `translateY(${y}px)`;
    el.classList.toggle("on", opacity > 0.02);
  }

  const caption = document.getElementById("caption");
  let captionOpacity = 1;
  let captionY = 0;
  for (const cut of [12, 40, 52, 65, 78, 90]) {
    if (t > cut && t < cut + FADE) {
      const p = easeOut((t - cut) / FADE);
      captionOpacity = p;
      captionY = 16 * (1 - p);
    }
  }
  caption.style.opacity = String(captionOpacity);
  caption.style.transform = `translateY(${captionY}px)`;
}

function restartZoom(img) {
  img.style.animation = "none";
  void img.offsetWidth;
  img.style.animation = "";
}

function applyTime(t) {
  const s2shot = document.getElementById("s2shot");
  const s2ring = document.getElementById("s2ring");
  const s3shot = document.getElementById("s3shot");
  const s3ring = document.getElementById("s3ring");
  const s3desk = document.getElementById("s3desk");
  const s3kicker = document.getElementById("s3kicker");

  // Hold the opening card through 0:12 inclusive. Scene 2 starts on the next frame.
  if (t <= 12) {
    showScene(1);
    applyMotion(t);
    return;
  }
  if (t < 40) {
    showScene(2);
    let src = SHOTS.menu;
    let ring = { left: "7%", top: "42%", width: "86%", height: "30%" };
    let since = 12;
    if (t >= 19 && t < 26) {
      src = SHOTS.add;
      ring = { left: "7%", top: "62%", width: "80%", height: "16%" };
      since = 19;
    } else if (t >= 26 && t < 33) {
      src = SHOTS.qr;
      ring = { left: "8%", top: "22%", width: "84%", height: "18%" };
      since = 26;
    } else if (t >= 33) {
      src = SHOTS.qr;
      ring = { left: "12%", top: "34%", width: "76%", height: "40%" };
      since = 33;
    }
    if (s2shot.getAttribute("src") !== src) {
      s2shot.src = src;
      restartZoom(s2shot);
    }
    s2shot.style.objectPosition = t >= 26 ? "center bottom" : "top center";
    fadeShot(s2shot, t, since);
    setRing(s2ring, ring, t, since);
    applyMotion(t);
    return;
  }
  if (t < 65) {
    showScene(3);
    setCaption(t < 52 ? CAPTIONS[3] : CAPTIONS["3b"]);
    const phone = document.getElementById("s3phone");
    const expertShot = document.getElementById("s3expert");
    let src = SHOTS.pay;
    let kicker = "Simulated bank payment";
    let ring = { left: "8%", top: "78%", width: "48%", height: "9%" };
    let expert = false;
    let since = 40;
    if (t >= 46 && t < 52) {
      src = SHOTS.receipt;
      kicker = "Receipt";
      ring = { left: "8%", top: "10%", width: "70%", height: "10%" };
      since = 46;
    } else if (t >= 52 && t < 58.5) {
      src = SHOTS.verify;
      kicker = "Verify page";
      ring = { left: "8%", top: "18%", width: "84%", height: "14%" };
      since = 52;
    } else if (t >= 58.5) {
      src = SHOTS.expert;
      kicker = "Stellar Expert · Testnet";
      expert = true;
      since = 58.5;
    }
    s3kicker.textContent = kicker;
    phone.hidden = expert;
    s3desk.hidden = !expert;
    if (expert) {
      if (expertShot.getAttribute("src") !== src) {
        expertShot.src = src;
        restartZoom(expertShot);
      }
      fadeShot(expertShot, t, since);
      setRing(
        document.getElementById("s3expertring"),
        reel
          ? { left: "4%", top: "8%", width: "92%", height: "10%" }
          : { left: "3%", top: "16%", width: "42%", height: "12%" },
        t,
        since,
      );
    } else {
      if (s3shot.getAttribute("src") !== src) {
        s3shot.src = src;
        restartZoom(s3shot);
      }
      s3shot.style.objectPosition = src === SHOTS.verify || src === SHOTS.receipt ? "center bottom" : "top center";
      if (src === SHOTS.verify) ring = { left: "8%", top: "70%", width: "84%", height: "14%" };
      if (src === SHOTS.receipt) ring = { left: "8%", top: "8%", width: "70%", height: "12%" };
      if (src === SHOTS.pay) ring = { left: "8%", top: "78%", width: "52%", height: "10%" };
      fadeShot(s3shot, t, since);
      setRing(s3ring, ring, t, since);
    }
    applyMotion(t);
    return;
  }
  if (t < 90) {
    showScene(4);
    setCaption(t < 78 ? CAPTIONS[4] : CAPTIONS["4b"]);
    const phone = document.getElementById("s4phone");
    const desk = document.getElementById("s4desk");
    const shot = document.getElementById("s4shot");
    const restockShot = document.getElementById("s4restock");
    const ring = document.getElementById("s4ring");
    const kicker = document.getElementById("s4kicker");
    const restock = t >= 78;
    phone.hidden = restock;
    desk.hidden = !restock;
    kicker.textContent = restock ? "Restock proposal" : "Merchant report";
    if (!restock) {
      if (shot.getAttribute("src") !== SHOTS.merchant) shot.src = SHOTS.merchant;
      shot.style.objectPosition = "top center";
      fadeShot(shot, t, 65);
      setRing(ring, { left: "8%", top: "18%", width: "84%", height: "42%" }, t, 65);
    } else {
      if (restockShot.getAttribute("src") !== SHOTS.restock) restockShot.src = SHOTS.restock;
      restockShot.style.objectFit = reel ? "contain" : "cover";
      restockShot.style.objectPosition = reel ? "center top" : "center 68%";
      restockShot.style.background = "#0b1220";
      fadeShot(restockShot, t, 78);
      setRing(
        document.getElementById("s4restockring"),
        reel
          ? { left: "8%", top: "52%", width: "84%", height: "12%" }
          : { left: "12%", top: "46%", width: "76%", height: "16%" },
        t,
        78,
      );
    }
    applyMotion(t);
    return;
  }
  showScene(5);
  applyMotion(t);
}

const params = new URLSearchParams(location.search);
const still = params.get("still");
const startAt = Number(params.get("t") || "0");
const hold = params.get("hold") === "1";
const reel = params.get("reel") === "1";
const seek = params.get("seek") === "1";

function shotStart(t) {
  if (t <= 12) return 0;
  if (t < 19) return 12;
  if (t < 26) return 19;
  if (t < 40) return 26;
  if (t < 46) return 40;
  if (t < 52) return 46;
  if (t < 58.5) return 52;
  if (t < 65) return 58.5;
  if (t < 78) return 65;
  if (t < 90) return 78;
  return 90;
}

window.seekDemo = async function seekDemo(t) {
  applyTime(t);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const localMs = Math.max(0, (t - shotStart(t)) * 1000);
  for (const anim of document.getAnimations()) {
    anim.pause();
    const target = anim.effect && anim.effect.target;
    const isShot = target && target.classList && target.classList.contains("shot");
    anim.currentTime = isShot ? localMs : t * 1000;
  }
  const orbitOn = t <= 12 + FADE || t >= 90;
  for (const svg of document.querySelectorAll("svg")) {
    try {
      svg.pauseAnimations();
      svg.setCurrentTime(orbitOn ? (t >= 90 ? t - 90 : t) : 0);
    } catch {
      /* SVG timeline is unavailable until the logo mounts. */
    }
  }
  for (const orbit of document.querySelectorAll(".brand-orbit-motion")) {
    orbit.style.opacity = orbitOn ? "1" : "0";
  }
};

function logoReady() {
  const img = document.querySelector("#logo1 img.brand-lockup");
  return Boolean(img && img.complete && img.naturalWidth > 0);
}

async function waitForLogo() {
  const img = document.querySelector("#logo1 img.brand-lockup");
  if (!img) return;
  if (!logoReady()) {
    await new Promise((resolve) => {
      img.addEventListener("load", resolve, { once: true });
      img.addEventListener("error", resolve, { once: true });
    });
  }
  if (img.decode) {
    try { await img.decode(); } catch { /* already decoded or unsupported */ }
  }
}

function startClock() {
  const t0 = performance.now() - startAt * 1000;
  function tick(now) {
    const t = (now - t0) / 1000;
    applyTime(t);
    if (t < 105) requestAnimationFrame(tick);
    else window.DEMO_DONE = true;
  }
  requestAnimationFrame(tick);
}

window.startDemo = function startDemo() {
  if (window.DEMO_CLOCK_STARTED) return;
  window.DEMO_CLOCK_STARTED = true;
  startClock();
};

applyTime(still ? Number(still) : 0);

waitForLogo().then(() => {
  window.DEMO_ASSETS_READY = true;
  window.DEMO_READY = true;
  if (still || seek) return;
  if (!hold) window.startDemo();
});
