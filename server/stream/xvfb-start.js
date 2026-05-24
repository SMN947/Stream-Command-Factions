const { spawn, spawnSync } = require("child_process");
const dotenv = require("dotenv");

dotenv.config();

function env(name, fallback) {
  return process.env[name] || fallback;
}

function isDisplayUp(displayId) {
  const check = spawnSync("xdpyinfo", ["-display", displayId], { stdio: "ignore" });
  return !check.error && check.status === 0;
}

async function waitForDisplay(displayId, timeoutMs = 4000, stepMs = 200) {
  const start = Date.now();

  while (Date.now() - start < timeoutMs) {
    if (isDisplayUp(displayId)) {
      return true;
    }

    await new Promise((resolve) => setTimeout(resolve, stepMs));
  }

  return isDisplayUp(displayId);
}

function ensureBinary(name, aptPackage) {
  const check = spawnSync("bash", ["-lc", `command -v ${name}`], { stdio: "ignore" });
  if (check.error || check.status !== 0) {
    console.error(`[poc] no se encontro '${name}' en PATH.`);
    console.error(`[poc] instala con: sudo apt update && sudo apt install -y ${aptPackage}`);
    process.exit(1);
  }
}

const displayId = env("DISPLAY_ID", ":99");
const videoSize = env("VIDEO_SIZE", "1280x720");
const displayDepth = env("DISPLAY_DEPTH", "24");
const checkOnly = process.argv.includes("--check");

async function main() {
  ensureBinary("xdpyinfo", "x11-utils");

  if (isDisplayUp(displayId)) {
    console.log(`[poc] display ${displayId} ya esta activa.`);
    process.exit(0);
  }

  if (checkOnly) {
    console.error(`[poc] display ${displayId} no esta activa.`);
    process.exit(1);
  }

  ensureBinary("Xvfb", "xvfb");

  const xvfb = spawn(
    "Xvfb",
    [
      displayId,
      "-screen",
      "0",
      `${videoSize}x${displayDepth}`,
      "-ac",
      "+extension",
      "GLX",
      "+render",
      "+extension",
      "RANDR",
      "-nolisten",
      "tcp"
    ],
    {
      detached: true,
      stdio: "ignore"
    }
  );

  xvfb.unref();

  const ready = await waitForDisplay(displayId);
  if (ready) {
    console.log(`[poc] Xvfb iniciado en ${displayId}.`);
    console.log(`[poc] resolucion: ${videoSize}, profundidad: ${displayDepth}`);
    process.exit(0);
  }

  console.error(`[poc] no se pudo iniciar Xvfb en ${displayId}.`);
  console.error(`[poc] intenta ejecutar manualmente: Xvfb ${displayId} -screen 0 ${videoSize}x${displayDepth} -nolisten tcp`);
  process.exit(1);
}

main().catch((error) => {
  console.error("[poc] fallo iniciando Xvfb:", error.message);
  process.exit(1);
});
