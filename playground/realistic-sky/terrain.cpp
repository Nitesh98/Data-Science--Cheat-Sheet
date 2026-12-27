// Builds the static data the renderer needs (own code, no downloads):
//   data/terrain.bin  N x N x 4 float32: height (km), ambient occlusion, water flow, deposited sediment
//   data/cloud.bin    128^3 x 2 uint8:   Perlin-Worley shape, fine Worley detail (both tile)
// g++ -O3 -march=native -fopenmp terrain.cpp -o /tmp/terrain && /tmp/terrain data
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <random>
#include <string>
#include <vector>
using namespace std;
typedef vector<float> F;
const int N = 2048; const float SIZE = 14.f, CELL = SIZE / N;      // a 14 km square, ~7 m per cell
static uint32_t hsh(int x, int y, int z) { uint32_t h = x * 374761393u + y * 668265263u + z * 2147483647u; h = (h ^ (h >> 13)) * 1274126177u; return h ^ (h >> 16); }
static float mixf(float a, float b, float t) { return a + (b - a) * t; }
static float sst(float a, float b, float x) { x = min(1.f, max(0.f, (x - a) / (b - a))); return x * x * (3 - 2 * x); }
static float grad2(int ix, int iy, float x, float y, int s) { float a = hsh(ix, iy, s) * (6.2831853f / 4294967296.f); return cosf(a) * x + sinf(a) * y; }
static float perlin(float x, float y, int s) {
  int ix = floorf(x), iy = floorf(y); float fx = x - ix, fy = y - iy;
  float u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  return 1.5f * mixf(mixf(grad2(ix, iy, fx, fy, s), grad2(ix + 1, iy, fx - 1, fy, s), u),
                     mixf(grad2(ix, iy + 1, fx, fy - 1, s), grad2(ix + 1, iy + 1, fx - 1, fy - 1, s), u), v); }
static float ridged(float x, float y, int s) {                       // ridges that get rougher only where already high
  float a = .5f, sum = 0, w = 1; for (int o = 0; o < 9; o++) { float n = 1 - fabsf(perlin(x, y, s + o)); n *= n; n *= w; w = min(1.f, n * 1.9f); sum += n * a; a *= .48f;
    float nx = 1.6f * x + 1.2f * y + 3.1f; y = -1.2f * x + 1.6f * y + 7.7f; x = nx; } return sum; }
static float fbm(float x, float y, int s, int oct) { float a = .5f, r = 0; for (int o = 0; o < oct; o++) { r += a * perlin(x, y, s + o); a *= .5f; x *= 2.03f; y *= 2.03f; } return r; }

int main(int c, char** v) {
  string out = c > 1 ? v[1] : "data"; F H(N * N), W(N * N, 0.f), D(N * N, 0.f);
  #pragma omp parallel for
  for (int j = 0; j < N; j++) for (int i = 0; i < N; i++) {
    float x = (i + .5f) * CELL - SIZE / 2, y = (j + .5f) * CELL - SIZE / 2;
    float wx = x + .5f * fbm(x * .5f, y * .5f, 50, 4), wy = y + .5f * fbm(x * .5f + 9, y * .5f, 60, 4);
    float r = sqrtf(wx * wx * .8f + (wy + .6f) * (wy + .6f));
    float isl = sst(6.3f, 1.2f, r + 1.7f * fbm(x * .33f, y * .33f, 70, 5));   // island mask with bays and headlands
    float bayd = sqrtf((x - .4f) * (x - .4f) + (y - 5.f) * (y - 5.f) * .5f); isl *= sst(.6f, 2.8f, bayd);
    float rd = ridged(wx * .42f + 1.3f, wy * .42f + 4.2f, 7);
    H[j * N + i] = -.16f + isl * (.20f + .62f * isl * isl + 1.75f * powf(rd, 1.45f) * (.25f + .75f * isl) + .16f * fbm(x * 1.7f, y * 1.7f, 90, 7));
  }
  // --- hydraulic erosion: rain drops run downhill, cut gullies where fast, drop sediment where slow
  const int DROPS = 1500000; const int R = 3; vector<int> bo; F bw; float bs = 0;
  for (int y = -R; y <= R; y++) for (int x = -R; x <= R; x++) { float q = R - sqrtf(x * x + y * y); if (q > 0) { bo.push_back(y * N + x); bw.push_back(q); bs += q; } }
  for (auto& q : bw) q /= bs;
  const float K = 1.f / CELL;                                        // work in cell units so slopes are true slopes
  for (auto& h : H) h *= K;
  #pragma omp parallel
  { mt19937 g(1234); 
    #pragma omp for schedule(static, 20000)
    for (int d = 0; d < DROPS; d++) {
      g.seed(d * 7919u + 13); uniform_real_distribution<float> U(8, N - 9); float x = U(g), y = U(g), dx = 0, dy = 0, sp = 1, wa = 1, sed = 0;
      for (int s = 0; s < 90; s++) {
        int ix = x, iy = y, k = iy * N + ix; float fx = x - ix, fy = y - iy, a = H[k], b = H[k + 1], e = H[k + N], f = H[k + N + 1];
        float gx = (b - a) * (1 - fy) + (f - e) * fy, gy = (e - a) * (1 - fx) + (f - b) * fx, h0 = a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + e * (1 - fx) * fy + f * fx * fy;
        if (h0 < -1.f) break;
        dx = dx * .06f - gx * .94f; dy = dy * .06f - gy * .94f; float l = sqrtf(dx * dx + dy * dy); if (l < 1e-6f) break; dx /= l; dy /= l;
        x += dx; y += dy; if (x < 8 || y < 8 || x > N - 9 || y > N - 9) break;
        int jx = x, jy = y, m = jy * N + jx; float px = x - jx, py = y - jy, h1 = H[m] * (1 - px) * (1 - py) + H[m + 1] * px * (1 - py) + H[m + N] * (1 - px) * py + H[m + N + 1] * px * py, dh = h1 - h0;
        float cap = max(-dh, .012f) * sp * wa * 1.5f; W[k] += wa;
        if (sed > cap || dh > 0) { float q = dh > 0 ? min(dh, sed) : (sed - cap) * .08f; sed -= q;
          H[k] += q * (1 - fx) * (1 - fy); H[k + 1] += q * fx * (1 - fy); H[k + N] += q * (1 - fx) * fy; H[k + N + 1] += q * fx * fy; D[k] += q; }
        else { float q = min((cap - sed) * .16f, -dh); for (size_t z = 0; z < bo.size(); z++) H[k + bo[z]] -= q * bw[z]; sed += q; }
        sp = sqrtf(max(0.f, sp * sp - dh * 3.f)); sp = min(sp, 8.f); wa *= .982f;
      } } }
  // --- thermal erosion: slopes steeper than rock can hold slump
  for (int it = 0; it < 60; it++) { F G = H;
    #pragma omp parallel for
    for (int j = 1; j < N - 1; j++) for (int i = 1; i < N - 1; i++) { int k = j * N + i; float s = 0; const int o[4] = {1, -1, N, -N};
      for (int q : o) { float df = H[k + q] - H[k], t = .92f + .45f * (hsh(i / 24, j / 24, 5) / 4294967296.f); if (df > t) s += (df - t) * .16f; else if (df < -t) s += (df + t) * .16f; } G[k] = H[k] + s; }
    H.swap(G); }
  // rough up the rock: ledges and boulders on steep ground, smooth soil on flat ground
  { F G = H;
    #pragma omp parallel for
    for (int j = 1; j < N - 1; j++) for (int i = 1; i < N - 1; i++) { int k = j * N + i; float gx = (H[k + 1] - H[k - 1]) / 2, gy = (H[k + N] - H[k - N]) / 2, sl = sst(.35f, 1.f, sqrtf(gx * gx + gy * gy)), x = i * CELL, y = j * CELL;
      G[k] = H[k] + sl * (7.f * (ridged(x * 2.6f + H[k] * .012f, y * 2.6f, 130) - .45f) + 1.5f * fbm(x * 26, y * 26, 150, 3)); }
    H.swap(G); }
  for (auto& h : H) h *= CELL;
  // --- ambient occlusion: how much sky each point sees (16 directions)
  F A(N * N);
  #pragma omp parallel for schedule(dynamic, 16)
  for (int j = 0; j < N; j++) for (int i = 0; i < N; i++) { float s = 0; for (int a = 0; a < 16; a++) { float ca = cosf(a * .3927f), sa = sinf(a * .3927f), mx = 0;
      for (float r = 1.5f; r < 160; r *= 1.45f) { int x = i + ca * r, y = j + sa * r; if (x < 0 || y < 0 || x >= N || y >= N) break; mx = max(mx, (H[y * N + x] - H[j * N + i]) / (r * CELL)); }
      s += 1 - mx / sqrtf(1 + mx * mx); } A[j * N + i] = s / 16; }
  F O(N * N * 4); float mxh = 0; for (int k = 0; k < N * N; k++) { O[k * 4] = H[k]; O[k * 4 + 1] = A[k]; O[k * 4 + 2] = min(1.f, log1pf(W[k]) / 7.f); O[k * 4 + 3] = min(1.f, D[k] * .6f); mxh = max(mxh, H[k]); }
  FILE* f = fopen((out + "/terrain.bin").c_str(), "wb"); fwrite(O.data(), 4, O.size(), f); fclose(f);
  { FILE* q = fopen((out + "/preview.pgm").c_str(), "wb"); fprintf(q, "P5 1024 1024 255\n"); for (int j = 0; j < N; j += 2) for (int i = 0; i < N; i += 2) { int k = j * N + i; float n = i ? (H[k] - H[k - 1]) / CELL : 0; int p = H[k] < 0 ? 25 : min(255.f, max(30.f, 130 + 90 * n)); fputc(p, q); } fclose(q); }
  // --- tiling cloud noise
  const int M = 128; vector<uint8_t> B(M * M * M * 2);
  auto worley = [&](float x, float y, float z, int f, int s) { x *= f; y *= f; z *= f; int ix = x, iy = y, iz = z; float m = 9;
    for (int c = -1; c < 2; c++) for (int b = -1; b < 2; b++) for (int a = -1; a < 2; a++) { int X = ix + a, Y = iy + b, Z = iz + c, q = (((Z % f + f) % f) * f + (Y % f + f) % f) * f + (X % f + f) % f;
      float px = X + hsh(q, 1, s) / 4294967296.f - x, py = Y + hsh(q, 2, s) / 4294967296.f - y, pz = Z + hsh(q, 3, s) / 4294967296.f - z; m = min(m, px * px + py * py + pz * pz); } return 1 - min(1.f, sqrtf(m)); };
  auto perl3 = [&](float x, float y, float z, int f, int s) { x *= f; y *= f; z *= f; int ix = x, iy = y, iz = z; float fx = x - ix, fy = y - iy, fz = z - iz, r = 0; auto w = [](float t) { return t * t * t * (t * (t * 6 - 15) + 10); };
    for (int c = 0; c < 2; c++) for (int b = 0; b < 2; b++) for (int a = 0; a < 2; a++) { int q = (((iz + c) % f) * f + (iy + b) % f) * f + (ix + a) % f; float th = hsh(q, 5, s) * (6.2831853f / 4294967296.f), u = hsh(q, 6, s) / 2147483648.f - 1, k = sqrtf(1 - u * u);
      r += (cosf(th) * k * (fx - a) + sinf(th) * k * (fy - b) + u * (fz - c)) * (a ? w(fx) : 1 - w(fx)) * (b ? w(fy) : 1 - w(fy)) * (c ? w(fz) : 1 - w(fz)); } return r; };
  #pragma omp parallel for
  for (int z = 0; z < M; z++) for (int y = 0; y < M; y++) for (int x = 0; x < M; x++) { float X = (x + .5f) / M, Y = (y + .5f) / M, Z = (z + .5f) / M;
    float p = .5f + .9f * (perl3(X, Y, Z, 4, 1) + .5f * perl3(X, Y, Z, 8, 2) + .25f * perl3(X, Y, Z, 16, 3)), w = .625f * worley(X, Y, Z, 5, 11) + .25f * worley(X, Y, Z, 10, 12) + .125f * worley(X, Y, Z, 20, 13);
    float pw = (p - (w - 1)) / (1 - (w - 1)) ; pw = w + pw * (1 - w); float d = .625f * worley(X, Y, Z, 12, 21) + .25f * worley(X, Y, Z, 24, 22) + .125f * worley(X, Y, Z, 40, 23);
    size_t k = ((size_t)z * M * M + y * M + x) * 2; B[k] = 255 * min(1.f, max(0.f, pw)); B[k + 1] = 255 * min(1.f, max(0.f, d)); }
  f = fopen((out + "/cloud.bin").c_str(), "wb"); fwrite(B.data(), 1, B.size(), f); fclose(f);
  double av = 0; for (size_t i = 0; i < B.size(); i += 2) av += B[i]; printf("max height %.2f km, mean cloud %.1f\n", mxh, av / (B.size() / 2));
}
