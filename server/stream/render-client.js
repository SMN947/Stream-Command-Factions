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

function stripTrailingSlash(value) {
  return String(value || "").replace(/\/+$/, "");
}

const displayId = env("DISPLAY_ID", ":99");
const videoSize = env("VIDEO_SIZE", "1280x720");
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
      "--ignore-gpu-blocklist",
      "--enable-webgl",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
      "--disable-background-timer-throttling",
      "--autoplay-policy=no-user-gesture-required",
      "--kiosk",
      "--start-fullscreen"
    ]
  });

  const page = await browser.newPage();
  await page.goto(appUrl, { waitUntil: "networkidle2", timeout: 60000 });

  await page.waitForSelector("canvas", { timeout: 30000 }).catch(() => {
    console.warn("[poc] aviso: no se detecto <canvas> en 30s. Revisa que RENDER_URL/RENDER_PATH apunte a la vista 3D.");
  });

  const glStatus = await page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    if (!canvas) {
      return { hasCanvas: false, hasWebgl: false, message: "canvas no encontrado" };
    }
    const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl") || canvas.getContext("webgl2");
    return {
      hasCanvas: true,
      hasWebgl: Boolean(gl),
      message: gl ? "WebGL OK" : "WebGL no disponible"
    };
  });

  console.log(`[poc] canvas: ${glStatus.hasCanvas ? "ok" : "no"}, webgl: ${glStatus.hasWebgl ? "ok" : "no"} (${glStatus.message})`);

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
