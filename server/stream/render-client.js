const dotenv = require("dotenv");
const puppeteer = require("puppeteer");

dotenv.config();

function env(name, fallback) {
  return process.env[name] || fallback;
}

function parseVideoSize(value) {
  const [w, h] = String(value).split("x");
  const width = Number(w) || 1920;
  const height = Number(h) || 1080;
  return { width, height };
}

const displayId = env("DISPLAY_ID", ":99");
const videoSize = env("VIDEO_SIZE", "1920x1080");
const appUrl = env("RENDER_URL", env("APP_URL", "http://127.0.0.1:3000"));
const headless = String(env("RENDER_HEADLESS", "false")).toLowerCase() === "true";
const { width, height } = parseVideoSize(videoSize);

if (!process.env.DISPLAY) {
  process.env.DISPLAY = displayId;
}

async function main() {
  console.log(`[poc] renderer display: ${process.env.DISPLAY}`);
  console.log(`[poc] renderer url: ${appUrl}`);

  const browser = await puppeteer.launch({
    headless,
    defaultViewport: {
      width,
      height
    },
    args: [
      `--window-size=${width},${height}`,
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--autoplay-policy=no-user-gesture-required",
      "--kiosk",
      "--start-fullscreen"
    ]
  });

  const page = await browser.newPage();
  await page.goto(appUrl, { waitUntil: "networkidle2", timeout: 60000 });

  console.log("[poc] renderer listo. Manteniendo ventana activa en Xvfb...");

  const timer = setInterval(async () => {
    try {
      await page.title();
    } catch (_error) {
      // keep loop simple; process-level handlers below will close if needed
    }
  }, 5000);

  const shutdown = async () => {
    clearInterval(timer);
    try {
      await browser.close();
    } catch (_error) {
      // noop
    }
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((error) => {
  console.error("[poc] renderer fallo:", error.message);
  console.error("[poc] asegure que npm start esta corriendo y APP_URL/RENDER_URL sea accesible.");
  process.exit(1);
});
