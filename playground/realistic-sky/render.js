/*
 * node render.js --test coast:0.5 sea:0.2 [--size 540x960]   quick stills into out/test-*.jpg
 * node render.js [--size 720x1280]                           every frame as a clean plate in out/plates (resumes if interrupted)
 * Needs Node + Playwright. Uses a real GPU if there is one; otherwise software rendering (slow but identical).
 */
const fs = require("fs"), path = require("path"), http = require("http"), { chromium } = require("playwright");
(async () => {
  const A = process.argv, opt = (n, d) => (A.includes(n) ? A[A.indexOf(n) + 1] : d), [w, h] = opt("--size", "720x1280").split("x").map(Number), out = path.join(__dirname, "out"), spec = JSON.parse(fs.readFileSync(path.join(__dirname, "shots.json")));
  fs.mkdirSync(path.join(out, "plates"), { recursive: true });
  const srv = http.createServer((q, r) => { const f = path.join(__dirname, path.normalize(q.url.split("?")[0])); if (!f.startsWith(__dirname) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { "content-type": f.endsWith(".html") ? "text/html" : f.endsWith(".js") ? "text/javascript" : "application/octet-stream" }); fs.createReadStream(f).pipe(r); }).listen(0, "127.0.0.1"); await new Promise((r) => srv.once("listening", r));
  const launch = { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-gpu-watchdog"] }; if (fs.existsSync("/opt/pw-browsers/chromium")) launch.executablePath = "/opt/pw-browsers/chromium";
  const b = await chromium.launch(launch), p = await b.newPage(); p.setDefaultTimeout(0); p.on("pageerror", (e) => console.log("PAGE", e.message)); await p.goto(`http://127.0.0.1:${srv.address().port}/scene.html`);
  await p.evaluate(([w, h]) => film.init(w, h, (f) => fetch("data/" + f).then((r) => r.arrayBuffer())), [w, h]);
  const shoot = (s, k, f, png) => p.evaluate(([s, k, f, png]) => { film.draw(s, k, f, s.secs); return png ? film.png() : film.jpg(0.93); }, [s, k, f, png]);
  if (A.includes("--test")) for (const a of A.slice(A.indexOf("--test") + 1).filter((x) => x.includes(":"))) { const [id, k] = a.split(":"), t = Date.now(), s = spec.shots.find((x) => x.id === id); fs.writeFileSync(path.join(out, `test-${id}-${k}.jpg`), Buffer.from(await shoot(s, +k, 7), "base64")); console.log(a, ((Date.now() - t) / 1000).toFixed(1) + "s"); }
  else { let i = 0; const t0 = Date.now(); let done = 0; for (const s of spec.shots) { const n = Math.round(s.secs * spec.fps); for (let j = 0; j < n; j++, i++) { const f = path.join(out, "plates", String(i).padStart(5, "0") + ".png"); if (fs.existsSync(f)) continue; const d = Buffer.from(await shoot(s, j / n, i, true), "base64"); fs.writeFileSync(f + ".tmp", d); fs.renameSync(f + ".tmp", f); if (++done % 24 === 0) console.log(`${s.id} frame ${i}, ${((Date.now() - t0) / 1000 / done).toFixed(1)} s each`); } } }
  await b.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
