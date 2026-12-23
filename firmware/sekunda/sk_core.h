// Sekunda device core in portable C99. Same maths as engine/detector.js. About 7 KB of RAM, no allocation.
#pragma once
#include <math.h>
#include <string.h>
#include "sk_model.h"
typedef struct { float z[3][2], buf[3][128], first[3], sta, lta; int n, on, quiet, has, tf, ta; float tm, ts; } sk_state;   // tf..ts: tracking after a quake report
typedef struct { int onset; float peak, logit; int quake; } sk_pick;
static void sk_init(sk_state *s) { memset(s, 0, sizeof *s); s->lta = 1e-6f; s->on = -1; }
static int sk_conv(const float *in, int ci, int L, const float *w, const float *b, int co, int K, int pad, float *out) {
  int n = (L + 2 * pad - K) / 2 + 1;
  for (int o = 0; o < co; o++) for (int i = 0; i < n; i++) { float a = b[o]; int at = i * 2 - pad;
    for (int c = 0; c < ci; c++) for (int k = 0; k < K; k++) { int j = at + k; if (j >= 0 && j < L) a += w[(o * ci + c) * K + k] * in[c * L + j]; }
    out[o * n + i] = a > 0 ? a : 0; }
  return n;
}
static float sk_infer(const float *x) {              // x: 3*128, peak-normalised
  static float a[1024], b[1024];
  int n = sk_conv(x, 3, 128, SK_W0, SK_B0, 16, 7, 3, a); n = sk_conv(a, 16, n, SK_W1, SK_B1, 24, 5, 2, b);
  n = sk_conv(b, 24, n, SK_W2, SK_B2, 32, 5, 2, a); n = sk_conv(a, 32, n, SK_W3, SK_B3, 32, 3, 1, b);
  float z = SK_OB; for (int c = 0; c < 32; c++) { float s = 0, m = -1e30f; for (int i = 0; i < n; i++) { float v = b[c * n + i]; s += v; if (v > m) m = v; } z += SK_OW[c] * s / n + SK_OW[32 + c] * m; }
  return z;
}
static int sk_push(sk_state *s, float ax, float ay, float az, sk_pick *out) {   // one 50 Hz sample in g; returns 1 when a pick is ready
  static const float b0 = 0.956543226f, b1 = -1.913086451f, a1 = -1.911197067f, a2 = 0.914975835f;
  float a[3] = {ax, ay, az}, e = 0; if (!s->has) { memcpy(s->first, a, sizeof a); s->has = 1; }
  for (int c = 0; c < 3; c++) { float x = a[c] - s->first[c], y = b0 * x + s->z[c][0]; s->z[c][0] = b1 * x - a1 * y + s->z[c][1]; s->z[c][1] = b0 * x - a2 * y;
    memmove(s->buf[c], s->buf[c] + 1, 127 * sizeof(float)); s->buf[c][127] = y; e += y * y; }
  s->n++; s->sta += (e - s->sta) / 10; if (s->on < 0) s->lta += (e - s->lta) / (s->n < 500 ? (float)s->n : 500.f);
  if (s->tf) { float m = sqrtf(e); if (m > s->tm) s->tm = m; if (s->n - s->tf > 2000) s->tf = 0; }
  if (s->n < 150) return 0;
  if (s->on < 0) { if (s->quiet > 0) { s->quiet--; return 0; } if (s->sta > 2.5f * s->lta && sqrtf(s->sta) > .004f) s->on = s->n; return 0; }
  if (s->n - s->on < 50) return 0;
  static float w[384]; float pk = 1e-9f; for (int c = 0; c < 3; c++) for (int i = 0; i < 128; i++) { float v = fabsf(s->buf[c][i]); if (v > pk) pk = v; }
  for (int c = 0; c < 3; c++) for (int i = 0; i < 128; i++) w[c * 128 + i] = s->buf[c][i] / pk;
  out->onset = s->on; out->peak = pk; out->logit = sk_infer(w); out->quake = out->logit > SK_THRESHOLD;
  s->on = -1; s->quiet = 100; if (s->sta / 4 > s->lta) s->lta = s->sta / 4;
  if (out->quake && !s->tf) { s->tf = s->ta = s->n; s->tm = s->ts = pk; }
  return 1;
}
static float sk_grow(sk_state *s) {                  // strongest shaking so far after a quake report, or 0 if it has not clearly grown
  if (!s->tf || s->tm < s->ts * 1.4f || s->n - s->ta < 25) return 0;
  s->ts = s->tm; s->ta = s->n; return s->tm;
}
