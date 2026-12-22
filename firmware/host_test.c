// Runs the device core on a normal computer: with one argument tests the network, with two streams raw samples.
#include <stdio.h>
#include "sekunda/sk_core.h"
int main(int c, char **v) {
  FILE *f = c > 1 ? fopen(v[1], "rb") : NULL;
  float x[384];
  if (!f) return 1;
  if (c > 2) {
    static sk_state s; sk_pick p; sk_init(&s);
    while (fread(x, 4, 3, f) == 3) { if (sk_push(&s, x[0], x[1], x[2], &p)) printf("%d %.4f %.3f\n", p.onset, p.peak, p.logit); float g = sk_grow(&s); if (g > 0) printf("grow %d %.4f\n", s.n, g); }
  } else {
    while (fread(x, 4, 384, f) == 384) printf("%.5f\n", sk_infer(x));
  }
  fclose(f);
  return 0;
}
