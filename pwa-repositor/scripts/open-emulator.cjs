const { chromium } = require("playwright");
const os = require("node:os");
const path = require("node:path");
(async () => {
  const context = await chromium.launchPersistentContext(
    path.join(os.tmpdir(), "youmart-stock-flow-emulator"),
    {
      channel: "msedge",
      headless: false,
      viewport: { width: 412, height: 915 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 1,
      args: ["--window-size=470,1020", "--window-position=80,20"],
    },
  );
  const page = context.pages()[0] || (await context.newPage());
  const url = process.env.CD_EMULATOR_URL || "http://127.0.0.1:5190";
  await page.goto(url);
  console.log("Emulador conectado ao backend real: " + url);
  await new Promise((resolve) => context.on("close", resolve));
})().catch(console.error);
