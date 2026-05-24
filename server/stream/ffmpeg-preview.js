const { spawn, spawnSync } = require("child_process");
const dotenv = require("dotenv");

dotenv.config();

function env(name, fallback) {
  return process.env[name] || fallback;
}

const displayId = env("DISPLAY_ID", ":99");
const videoSize = env("VIDEO_SIZE", "1280x720");
const fps = env("FPS", "30");
const inputQueueSize = env("INPUT_THREAD_QUEUE_SIZE", "1024");
const videoBitrate = env("VIDEO_BITRATE", "2500k");
const videoMaxrate = env("VIDEO_MAXRATE", videoBitrate);
const videoBufsize = env("VIDEO_BUFSIZE", "5000k");
const audioBitrate = env("AUDIO_BITRATE", "64k");
const preset = env("H264_PRESET", "faster");
const tune = env("H264_TUNE", "zerolatency");
const audioMode = env("AUDIO_MODE", "silence");
const audioSource = env("AUDIO_SOURCE", "default");
const rtmpUrl = env("RTMP_URL", "rtmp://live.twitch.tv/app");
const streamKey = env("STREAM_KEY", "replace_me");
const fpsNumber = Number.parseInt(String(fps), 10) || 60;
const gopSize = env("GOP_SIZE", String(fpsNumber * 2));

const args = [
  "-thread_queue_size",
  inputQueueSize,
  "-f",
  "x11grab",
  "-draw_mouse",
  "0",
  "-video_size",
  videoSize,
  "-framerate",
  fps,
  "-i",
  `${displayId}.0`
];

if (audioMode === "pulse") {
  args.push("-thread_queue_size", inputQueueSize, "-f", "pulse", "-i", audioSource);
} else {
  args.push("-thread_queue_size", inputQueueSize, "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100");
}

args.push(
  "-r",
  String(fpsNumber),
  "-c:v",
  "libx264",
  "-pix_fmt",
  "yuv420p",
  "-profile:v",
  "high",
  "-preset",
  preset,
  "-tune",
  tune,
  "-g",
  gopSize,
  "-keyint_min",
  gopSize,
  "-b:v",
  videoBitrate,
  "-maxrate",
  videoMaxrate,
  "-bufsize",
  videoBufsize,
  "-x264-params",
  `scenecut=0:nal-hrd=cbr:force-cfr=1`,
  "-c:a",
  "aac",
  "-b:a",
  audioBitrate,
  "-ar",
  "44100",
  "-f",
  "flv",
  `${rtmpUrl}/${streamKey}`
);

const shouldRun = process.argv.includes("--run");

function ensureFfmpegAvailable() {
  const check = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" });

  if (check.error || check.status !== 0) {
    console.error("[poc] ffmpeg no esta instalado o no se encuentra en PATH.");
    console.error("[poc] instala ffmpeg y vuelve a intentar.");
    console.error("[poc] Ubuntu/Debian: sudo apt update && sudo apt install -y ffmpeg");
    console.error("[poc] Verifica con: ffmpeg -version");
    process.exit(1);
  }
}

function ensureDisplayAvailable() {
  const check = spawnSync("xdpyinfo", ["-display", displayId], { stdio: "ignore" });

  if (!check.error && check.status === 0) {
    return;
  }

  console.error(`[poc] no se puede abrir la display ${displayId}.`);
  console.error("[poc] necesitas iniciar Xvfb antes de transmitir.");
  console.error("[poc] Ubuntu/Debian: sudo apt install -y xvfb x11-utils");
  console.error(`[poc] Iniciar display virtual: Xvfb ${displayId} -screen 0 ${videoSize}x24 -nolisten tcp &`);
  console.error(`[poc] Verificar display: xdpyinfo -display ${displayId}`);
  process.exit(1);
}

function ensureStreamKeyConfigured() {
  const defaultKey = "replace_me";
  if (streamKey !== defaultKey) {
    return;
  }

  console.error("[poc] STREAM_KEY sigue en valor placeholder ('replace_me').");
  console.error("[poc] crea .env desde .env.template y define tu clave real de Twitch.");
  process.exit(1);
}

console.log("[poc] ffmpeg command:\n");
console.log(`ffmpeg ${args.join(" ")}`);
console.log("");

if (!shouldRun) {
  console.log("[poc] dry-run mode. Use: npm run stream:run");
  process.exit(0);
}

ensureFfmpegAvailable();
ensureDisplayAvailable();
ensureStreamKeyConfigured();

const child = spawn("ffmpeg", args, { stdio: "inherit" });

child.on("error", (error) => {
  if (error && error.code === "ENOENT") {
    console.error("[poc] no se pudo iniciar ffmpeg (ENOENT). Revisa PATH/instalacion.");
    process.exit(1);
  }

  console.error("[poc] error iniciando ffmpeg:", error.message);
  process.exit(1);
});

child.on("exit", (code) => {
  console.log(`[poc] ffmpeg finished with code ${code}`);
  process.exit(code ?? 0);
});
