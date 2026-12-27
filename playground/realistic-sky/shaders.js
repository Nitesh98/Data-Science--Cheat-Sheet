/* The renderer's GLSL. Units: km, y up. The numbered comments mark the six realism upgrades. */
const COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D;
const float PI = 3.14159265, RG = 6360., RT = 6460.;
const vec3 BR = vec3(5.802, 13.558, 33.1) * 1e-3, BO = vec3(.650, 1.881, .085) * 1e-3;   // air (Rayleigh), ozone
const float BMS = 3.996e-3 * 1.6, BME = 4.44e-3 * 1.6;                                    // haze (Mie)
float sat(float x) { return clamp(x, 0., 1.); }
vec3 dens(float h) { return vec3(exp(-h / 8.), exp(-h / 1.2), max(0., 1. - abs(h - 25.) / 15.)); }
vec3 ext(vec3 d) { return BR * d.x + BME * d.y + BO * d.z; }
float phR(float c) { return 3. / (16. * PI) * (1. + c * c); }
float hg(float c, float g) { float k = 1. + g * g - 2. * g * c; return (1. - g * g) / (4. * PI * k * sqrt(k)); }
float phM(float c) { return hg(c, .78); }
float topD(float r, float mu) { return -r * mu + sqrt(max(0., r * r * (mu * mu - 1.) + RT * RT)); }
float gndD(float r, float mu) { float d = r * r * (mu * mu - 1.) + RG * RG; return (mu < 0. && d > 0.) ? -r * mu - sqrt(d) : -1.; }
`;
const VS = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0, 1); }`;

// (4) atmospheric scattering, step 1: how much sunlight survives to each height, for each sun angle
const TRANS = COMMON + `out vec4 o; void main() { vec2 u = gl_FragCoord.xy / vec2(256, 64); float mu = u.x * 1.3 - .3, h = u.y * u.y * 100., r = RG + h; vec3 s = vec3(0);
  float L = topD(r, mu); for (int i = 0; i < 48; i++) { float t = (float(i) + .5) / 48. * L; s += ext(dens(max(0., sqrt(r * r + t * t + 2. * r * t * mu) - RG))) * L / 48.; }
  float hz = -sqrt(1. - pow(RG / r, 2.)); o = vec4(exp(-s) * smoothstep(-.006, .006, mu - hz), 1); }`;
const SUNT = `uniform sampler2D uT; vec3 sunT(float h, float mu) { return textureLod(uT, vec2((mu + .3) / 1.3, sqrt(clamp(h, 0., 100.) / 100.)), 0.).rgb; }
`;
// step 2: light that bounced more than once inside the air
const MULTI = COMMON + SUNT + `out vec4 o; void main() { vec2 u = gl_FragCoord.xy / 32.; float mus = u.x * 1.3 - .3, r = RG + max(.01, u.y * u.y * 100.); vec3 L2 = vec3(0), F = vec3(0); vec3 sd = vec3(sqrt(1. - mus * mus), mus, 0);
  for (int k = 0; k < 64; k++) { float a = float(k) * 2.39996, y = 1. - (float(k) + .5) / 32.; vec3 d = vec3(cos(a) * sqrt(1. - y * y), y, sin(a) * sqrt(1. - y * y)); float g = gndD(r, y), D = g > 0. ? g : topD(r, y); vec3 T = vec3(1);
    for (int i = 0; i < 20; i++) { float dt = D / 20., t = (float(i) + .5) * dt; vec3 p = vec3(0, r, 0) + d * t; float R = length(p); vec3 q = dens(R - RG), S = BR * q.x + BMS * q.y, E = ext(q), st = exp(-E * dt), I = (1. - st) / max(E, 1e-7);
      L2 += T * I * S * sunT(R - RG, dot(p, sd) / R) / (4. * PI); F += T * I * S; T *= st; }
    if (g > 0.) { vec3 p = normalize(vec3(0, r, 0) + d * g); float m = dot(p, sd); L2 += T * .1 / PI * max(0., m) * sunT(0., m); } }
  L2 /= 64.; F /= 64.; o = vec4(L2 / (1. - F), 1); }`;
const MS = SUNT + `uniform sampler2D uM; vec3 multi(float h, float mu) { return textureLod(uM, vec2((mu + .3) / 1.3, sqrt(clamp(h, 0., 100.) / 100.)), 0.).rgb; }
`;
// step 3: the whole sky dome for this frame's sun
const SKY = COMMON + MS + `uniform vec3 uSun; uniform float uH; out vec4 o; void main() { vec2 u = gl_FragCoord.xy / vec2(256, 160); float az = u.x * PI, v = u.y * 2. - 1., el = sign(v) * v * v * PI * .5; vec3 d = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az)), sd = vec3(sqrt(1. - uSun.y * uSun.y), uSun.y, 0);
  float r = RG + uH, g = gndD(r, d.y), D = g > 0. ? g : topD(r, d.y), c = dot(d, sd); vec3 T = vec3(1), L = vec3(0); float t0 = 0.;
  for (int i = 0; i < 40; i++) { float t1 = D * pow((float(i) + 1.) / 40., 2.), dt = t1 - t0, t = mix(t0, t1, .5); t0 = t1; vec3 p = vec3(0, r, 0) + d * t; float R = length(p), m = dot(p, sd) / R; vec3 q = dens(R - RG), E = ext(q), st = exp(-E * dt), I = (1. - st) / max(E, 1e-7);
    L += T * I * ((BR * q.x * phR(c) + BMS * q.y * phM(c)) * sunT(R - RG, m) + (BR * q.x + BMS * q.y) * multi(R - RG, m)); T *= st; }
  o = vec4(L, 1); }`;
const WORLD = COMMON + MS + `
uniform sampler2D uS, uH0; uniform sampler3D uC; uniform vec3 uSun, uCam, uFwd, uRight, uUp; uniform vec2 uRes; uniform float uFov, uTime, uFrame, uCover, uSnow, uCloudT, uWave; uniform vec2 uCloudO, uJit;
const float SUNI = 20.;
vec3 sky(vec3 d) { float el = asin(clamp(d.y, -1., 1.)), v = sign(el) * sqrt(abs(el) / (PI * .5)); vec2 a = normalize(d.xz + 1e-6), b = normalize(uSun.xz + 1e-6); return textureLod(uS, vec2(acos(clamp(dot(a, b), -1., 1.)) / PI, v * .5 + .5), 0.).rgb * SUNI; }
vec3 ray(vec2 f) { vec2 p = (f - .5 * uRes) / uRes.y * 2. * tan(uFov * .5); return normalize(uFwd + uRight * p.x + uUp * p.y); }
float ign(vec2 p) { p += 5.588238 * mod(uFrame, 64.); return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.), f.x), f.y); }
float fbm(vec2 p) { float a = .5, r = 0.; for (int i = 0; i < 5; i++) { r += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= .5; } return r; }
vec4 land(vec2 p) { return textureLod(uH0, p / 14. + .5, 0.); }
float H(vec2 p) { return land(p).r; }
const float CB = 1.75, CT = 3.6;
// (5) volumetric clouds: how much water is in the air at a point
float cloud(vec3 p, bool fine) { float h = (p.y - CB) / (CT - CB); if (h < 0. || h > 1.) return 0.; vec3 q = p + vec3(uCloudO.x, 0, uCloudO.y);
  float cov = fbm(q.xz * .16 + 3.7); cov = smoothstep(1. - uCover - .16, 1. - uCover + .22, cov); if (cov < .01) return 0.;
  float prof = smoothstep(0., .10, h) * smoothstep(1., .25, h / (.35 + .65 * cov)), b = textureLod(uC, q * vec3(.21, .30, .21) + vec3(0, uCloudT * .05, 0), 0.).r; b = (b - .60) / .40;
  float d = b * prof - (1. - cov * .92); if (d <= 0. || !fine) return max(d, 0.) * 2.6;
  float e = textureLod(uC, q * .93 + vec3(0, uCloudT * .1, 0), 0.).g, e2 = textureLod(uC, q * 3.1, 0.).g; d -= (1. - (e * .65 + e2 * .35)) * .46 * (1. - .35 * h); return max(d, 0.) * 9.; }
float cshadow(vec3 p) { if (uCover < .02 || uSun.y < .03) return 1.; float s = 0.; for (int i = 0; i < 3; i++) { float y = CB + .25 + .4 * float(i); s += cloud(p + uSun * (y - p.y) / uSun.y, false); } return mix(.12, 1., exp(-s * 3.)); }
// air between the camera and a surface: fades it out and adds scattered light
vec3 aerial(vec3 c, vec3 d, float D) { if (D < .02) return c; float m = dot(d, uSun); vec3 T = vec3(1), L = vec3(0); for (int i = 0; i < 6; i++) { float dt = D / 6., h = max(0., uCam.y + d.y * (float(i) + .5) * dt); vec3 q = dens(h); vec3 E = ext(q), st = exp(-E * dt), I = (1. - st) / max(E, 1e-7);
    L += T * I * ((BR * q.x * phR(m) + BMS * q.y * phM(m)) * sunT(h, uSun.y) + (BR * q.x + BMS * q.y) * multi(h, uSun.y)); T *= st; } return c * T + L * SUNI; }
`;
const MAIN = WORLD + `out vec4 o;
float trace(vec3 ro, vec3 rd, float t, float tm, int n) { float tp = t, hp = 0.; for (int i = 0; i < n; i++) { vec3 p = ro + rd * t; if (p.y > 2.7 && rd.y > 0. || t > tm) break; float h = p.y - H(p.xz); if (h < .00012 * t) { for (int k = 0; k < 6; k++) { float m = .5 * (tp + t); vec3 q = ro + rd * m; if (q.y < H(q.xz)) t = m; else tp = m; } return t; }
    tp = t; t += max(h * .36, .0005 * t + .0005); } return -1.; }
float shadow(vec3 p, vec3 l) { float r = 1., t = .012; for (int i = 0; i < 46; i++) { vec3 q = p + l * t; if (q.y > 2.7) break; float h = q.y - H(q.xz); if (h < 0.) return 0.; r = min(r, 34. * h / t); t += clamp(h * .55, .010, .4); } return smoothstep(0., 1., r); }
vec3 ambient(vec3 n) { vec3 a = normalize(vec3(uSun.z, .9, -uSun.x)), up = sky(vec3(.02, 1, .02)) * .5 + (sky(a) + sky(normalize(vec3(-a.x, .5, -a.z)))) * .25; vec3 gr = (sunT(.1, uSun.y) * SUNI * max(0., uSun.y) * .10 + up * .10); return mix(gr, up * PI * .9, n.y * .5 + .5); }
// (2) physically based material: GGX highlight, Smith shadowing, Fresnel edge, diffuse for the rest
vec3 pbr(vec3 n, vec3 v, vec3 l, vec3 al, float ro, float f0) { vec3 h = normalize(v + l); float nl = max(dot(n, l), 0.), nv = max(dot(n, v), .02), nh = max(dot(n, h), 0.), vh = max(dot(v, h), 0.), a = ro * ro, a2 = a * a, d = nh * nh * (a2 - 1.) + 1.;
  float D = a2 / (PI * d * d), k = a * .5, G = 1. / ((nl * (1. - k) + k) * (nv * (1. - k) + k) * 4.), F = f0 + (1. - f0) * pow(1. - vh, 5.); return (al / PI * (1. - F) + min(D * G, 40.) * F) * nl; }
vec3 shadeLand(vec3 p, vec3 rd, float t, bool cheap) {
  float e = max(.0100, t * .0007); vec4 L = land(p.xz); vec3 n = normalize(vec3(H(p.xz - vec2(e, 0)) - H(p.xz + vec2(e, 0)), 2. * e, H(p.xz - vec2(0, e)) - H(p.xz + vec2(0, e)))); vec3 n0 = n;
  float ev = p.y, big = fbm(p.xz * 2.1), det = 0.; vec3 g = vec3(0);
  if (!cheap) { float s = 38., a = 1.; for (int i = 0; i < 6; i++) { float w = exp(-t * s * .0009); if (w > .02) { vec3 q = p * vec3(1, .55, 1) * s * .055 + s; const float o = .008; float c = textureLod(uC, q, 0.).g; g += a * w * (i < 2 ? .9 : 1.9) * (vec3(textureLod(uC, q + vec3(o, 0, 0), 0.).g, textureLod(uC, q + vec3(0, o, 0), 0.).g, textureLod(uC, q + vec3(0, 0, o), 0.).g) - c) / .10; det += a * w * (i < 2 ? .5 : 1.) * (c - .60) * 2.4; } s *= 2.5; a *= .80; } }
  float slope = n.y; n = normalize(n + (g - n * dot(g, n)) * mix(.95, .35, smoothstep(.6, .9, slope)));
  float str = vn(vec2(ev * 30. + 16. * big, 3.)) * .6 + vn(vec2(ev * 110. + 40. * big, 8.)) * .4;                 // rock strata
  vec3 rock = mix(vec3(.135, .120, .106), vec3(.235, .208, .182), str) * (.8 + .5 * big) * clamp(1. + .34 * det, .35, 1.7); rock = mix(rock, vec3(.20, .12, .075), .35 * smoothstep(.45, .7, fbm(p.xz * 5.)));
  vec3 scree = vec3(.21, .19, .165) * (.85 + .3 * big), grass = mix(vec3(.040, .060, .017), vec3(.095, .092, .032), smoothstep(.35, .65, big)) * clamp(1. + .4 * det, .3, 1.8), wood = vec3(.016, .030, .010) * clamp(1. + .9 * det, .15, 2.4);
  float gr = smoothstep(.60, .80, slope + .10 * (big - .5) + .04 * det) * smoothstep(1.35, .75, ev + .5 * (big - .5)); float fo = gr * smoothstep(.42, .60, fbm(p.xz * 3.3 + 4.) + .10 * L.b) * smoothstep(.95, .45, ev);
  vec3 al = mix(rock, scree, smoothstep(.62, .85, slope) * .7 + .3 * L.a * smoothstep(.55, .75, slope)); al = mix(al, grass, gr); al = mix(al, wood, fo); float ro = mix(.72, .92, gr), f0 = .04;
  float sand = smoothstep(.020, .006, ev + .012 * (big - .5)) * smoothstep(.7, .9, slope); al = mix(al, vec3(.40, .34, .24), sand); float wet = smoothstep(.0045, .001, ev); al *= mix(1., .38, wet); ro = mix(ro, .28, wet);
  float sn = smoothstep(uSnow - .12, uSnow + .22, ev + .28 * (big - .5) + .10 * n0.z * -1.) * smoothstep(.50, .70, slope + .06 * det + .05 * L.b); al = mix(al, vec3(.86, .89, .93), sn); ro = mix(ro, .48, sn); n = normalize(mix(n, n0, sn * .72));
  float ao = L.g * mix(1., sat(.75 + .4 * det), .6), sh = dot(n0, uSun) > -.05 ? shadow(p + n0 * .002, uSun) * cshadow(p) : 0.; vec3 sunl = sunT(ev, uSun.y) * SUNI;
  vec3 c = pbr(n, -rd, uSun, al, ro, f0) * sunl * sh + al / PI * ambient(n) * ao; c += al * al * sunl * max(0., uSun.y) * .10 * (1. - L.g);
  c += sn * vec3(.02, .05, .09) * sunl * sh * .15; return c; }
// (3) sea surface: a sum of 20+ wind waves with sharp crests
vec3 waves(vec2 p, int n, float lod) { float f = 95., a = 1., s = 0., w = 0., it = 0., T = uTime; vec2 dv = vec2(0); p += .02 * vec2(vn(p * 9.), vn(p * 9. + 5.)); for (int i = 0; i < n; i++) { vec2 d = vec2(sin(it), cos(it)); d = normalize(d + vec2(.9, .7)); float x = dot(d, p) * f + T * (1.1 + .16 * float(i)) , v = exp(sin(x) - 1.), k = v * cos(x), q = exp(-lod * f * f * .10); p -= d * k * a * .16 / f * 2.2; s += v * a; dv += d * k * a * f * q; w += a; a *= .80; f *= 1.19; it += 1232.399963; } return vec3(s / w, dv / w); }
vec3 sea(vec3 ro, vec3 rd, float t, out float tt) {
  float amp = .0021 * uWave; float t1 = (ro.y - 0.) / -rd.y, t0 = max(0., (ro.y - amp) / -rd.y), T = t0; if (t < 1.2) { for (int i = 0; i < 26; i++) { vec3 p = ro + rd * T; float d = p.y - (waves(p.xz, 11, 0.).x) * amp; if (d < .00002) break; T += clamp(d * .9 / max(-rd.y, .12), .00004 , .2); if (T > t1) { T = t1; break; } } } else T = mix(t0, t1, .6);
  tt = T; vec3 p = ro + rd * T; float px = T * .0011 / max(-rd.y, .02); vec3 w = waves(p.xz, 34, px * px); vec3 n = normalize(vec3(-w.y * amp, 1., -w.z * amp)); float lost = sat(px * 60.); n = normalize(mix(n, vec3(0, 1, 0), lost * .55));
  vec3 v = -rd; if (dot(n, v) < .02) n = normalize(n + v * (.03 - dot(n, v))); vec3 r = reflect(rd, n); r.y = abs(r.y) + .004; r = normalize(r); float F = .02 + .98 * pow(1. - max(dot(n, v), 0.), 5.); F *= mix(1., .72, lost);
  vec3 R = sky(r); float th = trace(vec3(p.x, .001, p.z), normalize(vec3(r.x, max(r.y, .012), r.z)), .05, 9., 44); if (th > 0.) { vec3 q = vec3(p.x, .001, p.z) + normalize(vec3(r.x, max(r.y, .012), r.z)) * th; R = shadeLand(q, r, th + 3., true); }
  float sh = shadow(vec3(p.x, .002, p.z), uSun) * cshadow(p); vec3 sl = sunT(0., uSun.y) * SUNI; float ro2 = mix(.085, .26, lost); vec3 spec = pbr(n, v, uSun, vec3(0), ro2, .02) * sl * sh;
  float dep = max(0., -H(p.xz)); vec3 deep = vec3(.0025, .014, .022), shal = vec3(.018, .115, .105); vec3 body = mix(deep, shal, exp(-dep * 38.)); vec3 up = ambient(vec3(0, 1, 0));
  vec3 scat = body * (up * .55 + sl * sh * max(uSun.y, 0.) * .9) / PI * 3.; scat += vec3(.010, .075, .062) * sl * sh * pow(sat(w.x), 3.) * pow(sat(dot(rd, uSun) * .5 + .5), 3.) * .10;
  float fn = fbm(p.xz * 240. + uTime * .15), foam = smoothstep(.013, .001, dep + .008 * sin(uTime * .9 + fn * 5.) * .6) * smoothstep(.36, .62, fn) + smoothstep(.80, .97, w.x + .16 * (fn - .5)) * .42 * uWave * exp(-T * 1.2) * smoothstep(.40, .60, fn);
  vec3 c = mix(scat, R, F) + spec; return mix(c, vec3(.75) / PI * (sl * sh * max(uSun.y, .02) + up), sat(foam)); }
void main() { vec3 rd = ray(gl_FragCoord.xy + uJit), ro = uCam; float ts = rd.y < 0. ? -ro.y / rd.y : 1e5, t = trace(ro, rd, .01, min(ts, 24.), 260); vec3 c; float D = 400.;
  if (t > 0. && t < ts) { D = t; c = aerial(shadeLand(ro + rd * t, rd, t, false), rd, t); }
  else if (rd.y < 0. && ts < 90.) { c = sea(ro, rd, ts, D); c = aerial(c, rd, D); c = mix(c, sky(normalize(vec3(rd.x, .003, rd.z))), smoothstep(14., 80., D)); }
  else { rd.y = max(rd.y, .0008); rd = normalize(rd); c = sky(rd); float m = dot(rd, uSun), sr = .0062; float x = acos(clamp(m, -1., 1.)) / sr; if (x < 1.) c += sunT(uCam.y, rd.y) * SUNI * 240. * (1. - .6 * (1. - sqrt(1. - x * x))); }
  o = vec4(min(c, 6000.), D); }`;
const CLOUD = WORLD + `uniform sampler2D uG; uniform vec2 uFull; out vec4 o;
void main() { vec3 rd = ray(gl_FragCoord.xy); float D = textureLod(uG, gl_FragCoord.xy / uRes, 0.).a; o = vec4(0, 0, 0, 1); if (uCover < .02) return; float a = (CB - uCam.y) / rd.y, b = (CT - uCam.y) / rd.y, t0 = max(0., min(a, b)), t1 = max(a, b); if (uCam.y > CB && uCam.y < CT) t0 = 0.; t1 = min(min(t1, D), 46.); if (t1 <= t0) return;
  t1 = min(t1, t0 + 16.); const int N = 150; float len = t1 - t0, jt = h21(gl_FragCoord.xy + 37.7 * mod(uFrame, 61.)), t = t0, dt = 0., m = dot(rd, uSun); vec3 L = vec3(0), amb = sky(vec3(0, 1, 0)) * .9 + sky(normalize(vec3(-uSun.x, .25, -uSun.z))) * .35; float T = 1., td = 0., tw = 0.; float ph = mix(hg(m, .72), hg(m, -.18), .45) + .05;
  for (int i = 0; i < N; i++) { float a0 = pow(float(i) / float(N), 1.7), a1 = pow(float(i + 1) / float(N), 1.7); dt = (a1 - a0) * len; t = t0 + mix(a0, a1, jt) * len; vec3 p = uCam + rd * t; float d = cloud(p, true); if (d > .003) { float s = 0., ls = .05; vec3 q = p; for (int k = 0; k < 5; k++) { q += uSun * ls; s += cloud(q, k < 2) * ls; ls *= 1.75; }
      float od = s * 15., E = d * 15., beer = exp(-od) + .42 * exp(-od * .28) + .16 * exp(-od * .07), h = (p.y - CB) / (CT - CB); vec3 S = sunT(p.y, uSun.y) * SUNI * beer * ph * (1. - .55 * exp(-E * .35)) * 1.7 + amb * mix(.12, .30, sat(h * 1.6)); float st = exp(-E * dt); L += T * (1. - st) * S; td += t * T * (1. - st); tw += T * (1. - st); T *= st; if (T < .01) break; }
  }
  if (tw > .001) { float md = td / tw; vec3 col = aerial(L / tw, rd, md) ; col = mix(col, sky(rd), smoothstep(12., 44., md)); L = col * tw; } o = vec4(L, max(0., (T - .015) / .985)); }`;
const COMP = COMMON + `uniform sampler2D uG, uK; uniform vec2 uRes, uKR; out vec4 o; void main() { vec2 u = gl_FragCoord.xy / uRes; vec4 g = textureLod(uG, u, 0.), k = vec4(0); float w = 0.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 q = u + vec2(x, y) / uKR; float dd = textureLod(uG, q, 0.).a, v = exp(-float(x * x + y * y) * .55) * (abs(log(max(dd, .001) / max(g.a, .001))) > .35 && min(dd, g.a) < 40. ? .002 : 1.); k += textureLod(uK, q, 0.) * v; w += v; } k /= w; o = vec4(g.rgb * k.a + k.rgb, g.a); }`;
// bright areas bleed a little, like in a real lens
const DOWN = COMMON + `uniform sampler2D uG; uniform vec2 uRes; uniform float uFirst; out vec4 o; void main() { vec2 u = gl_FragCoord.xy / uRes; vec3 s = vec3(0); for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec3 c = textureLod(uG, u + vec2(x, y) * .6 / uRes, 0.).rgb; if (uFirst > .5) c = min(c, 60.); s += c; } o = vec4(s / 25., 1); }`;
const POST = COMMON + `uniform sampler2D uG, uB1, uB2, uB3; uniform vec2 uRes; uniform vec3 uCam, uFwd, uRight, uUp, pCam, pFwd, pRight, pUp; uniform float uFov, uExp, uFrame, uWarm, uShut; out vec4 o;
float h(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 aces(vec3 c) { c = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777) * c; c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .4329510) + .238081); return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * c, 0., 1.); }
void main() { vec2 f = gl_FragCoord.xy, u = f / uRes; float k = 2. * tan(uFov * .5); vec2 p = (f - .5 * uRes) / uRes.y * k; vec3 rd = normalize(uFwd + uRight * p.x + uUp * p.y); float D = textureLod(uG, u, 0.).a; vec3 w = uCam + rd * D - pCam, q = vec3(dot(w, pRight), dot(w, pUp), dot(w, pFwd));
  // (6) motion blur: smear each pixel along the path it really travelled while the shutter was open
  vec2 pu = (q.xy / max(q.z, 1e-3)) / k * uRes.y / uRes + .5, vel = (u - pu) * uShut; float lm = length(vel * uRes); vel *= min(1., 60. / max(lm, 1e-3)); vec3 c = vec3(0); float j = h(f + uFrame * 1.7) - .5; for (int i = 0; i < 12; i++) c += min(textureLod(uG, u + vel * ((float(i) + .5 + j) / 12. - .5), 0.).rgb, 400.); c /= 12.;
  c = mix(c, textureLod(uB1, u, 0.).rgb * .45 + textureLod(uB2, u, 0.).rgb * .33 + textureLod(uB3, u, 0.).rgb * .22, .065);
  c *= uExp; vec2 v = (u - .5) * vec2(.8, 1.); c *= 1. - .55 * dot(v, v); c = aces(c * 1.35);
  // (6) colour grade: cool shadows, warm highlights, gentle contrast, a little film grain
  float l = dot(c, vec3(.2126, .7152, .0722)); c = mix(vec3(l), c, 1.06); c += mix(vec3(-.006, .002, .014), vec3(.016, .004, -.014) * uWarm, smoothstep(.1, .8, l)) ; c = mix(c, c * c * (3. - 2. * c), .22); c = pow(clamp(c, 0., 1.), vec3(1. / 2.2));
  c += (h(f + uFrame * 13.1) + h(f * 1.3 + uFrame * 7.7) - 1.) * .018; o = vec4(c, 1); }`;
