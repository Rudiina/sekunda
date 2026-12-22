// Sekunda sensor node: ESP32 + MPU6050 (or any accelerometer) + optional relay for a siren or gas valve.
// STATUS: the detection core is tested on a computer; this board file has NOT been run on hardware yet.
// Core 1 only measures, 50 times a second. Core 0 only talks to the network. A slow internet connection can never make it miss shaking.
#include <WiFi.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <Wire.h>
#include "sk_core.h"
#include "config.h"   // copy config.example.h
enum { MSG_PICK, MSG_GROW };
struct Msg { uint8_t kind; float peak; uint32_t at; };                                   // at: millis() when the shaking began
static sk_state st; static QueueHandle_t box; static Preferences mem; static String id, token;
static volatile uint32_t samples = 0, bad = 0, trips = 0; static volatile float noise = 0;
static int post(const char *path, const String &b, String *reply = nullptr) { HTTPClient h; h.begin(String(SK_SERVER) + path); h.addHeader("Content-Type", "application/json"); h.setTimeout(3000); int c = h.POST(b); if (reply && c == 200) *reply = h.getString(); h.end(); return c; }
static String field(const String &j, const char *k) { int a = j.indexOf(String("\"") + k + "\":\""); if (a < 0) return ""; a += strlen(k) + 4; return j.substring(a, j.indexOf('"', a)); }
static String who() { return String("{\"id\":\"") + id + "\",\"token\":\"" + token + "\""; }
static void enroll() { String r; if (post("/v1/register", String("{\"kind\":\"node\",\"name\":\"") + SK_NAME + "\",\"lat\":" + String(SK_LAT, 4) + ",\"lon\":" + String(SK_LON, 4) + "}", &r) != 200) return; id = field(r, "id"); token = field(r, "token"); mem.putString("id", id); mem.putString("token", token); }
static void network(void *) {
  WiFi.begin(SK_WIFI, SK_PASS); WiFi.setAutoReconnect(true); uint32_t beat = 0; bool first = true;
  for (;;) {
    Msg m; bool have = xQueueReceive(box, &m, pdMS_TO_TICKS(500)) == pdTRUE;
    if (WiFi.status() != WL_CONNECTED) { if (have && millis() - m.at < 12000) { xQueueSendToFront(box, &m, 0); vTaskDelay(pdMS_TO_TICKS(100)); } continue; }   // keep the report and try again
    if (!id.length()) { enroll(); if (!id.length()) { vTaskDelay(pdMS_TO_TICKS(3000)); continue; } }
    if (have) { float ago = (millis() - m.at) / 1000.0f;                                  // "seconds ago": the board needs no exact clock
      if (m.kind == MSG_PICK && ago < 14) post("/v1/pick", who() + ",\"ago\":" + String(ago, 2) + ",\"peak\":" + String(m.peak, 5) + "}"); else if (m.kind == MSG_GROW) post("/v1/grow", who() + ",\"max\":" + String(m.peak, 5) + "}"); }
    if (first || millis() - beat > 60000) { first = false; beat = millis(); int c = post("/v1/beat", who() + ",\"noise\":" + String(noise, 5) + ",\"bad\":" + String((double)bad, 0) + ",\"up\":" + String(millis() / 1000.0, 0) + ",\"rssi\":" + String((double)WiFi.RSSI(), 0) + ",\"trips\":" + String((double)trips, 0) + "}"); if (c == 401) { id = ""; token = ""; } }
  }
}
static bool readG(float g[3]) { Wire.beginTransmission(0x68); Wire.write(0x3B); if (Wire.endTransmission(false)) return false; if (Wire.requestFrom(0x68, 6) != 6) return false;
  for (int i = 0; i < 3; i++) { int16_t v = Wire.read() << 8; v |= Wire.read(); g[i] = v / 16384.0f; } return true; }
static uint32_t next;
void setup() {
  Serial.begin(115200); digitalWrite(SK_RELAY_PIN, !SK_RELAY_ON); pinMode(SK_RELAY_PIN, OUTPUT); digitalWrite(SK_RELAY_PIN, !SK_RELAY_ON); Wire.begin(); Wire.setClock(400000);
  Wire.beginTransmission(0x68); Wire.write(0x6B); Wire.write(0); Wire.endTransmission();
  Wire.beginTransmission(0x68); Wire.write(0x1A); Wire.write(4); Wire.endTransmission();   // 21 Hz low-pass, matches training
  mem.begin("sekunda"); id = mem.getString("id", ""); token = mem.getString("token", "");
  box = xQueueCreate(8, sizeof(Msg)); sk_init(&st); xTaskCreatePinnedToCore(network, "net", 12288, nullptr, 1, nullptr, 0); next = micros();
}
// The relay stays on until the board is restarted: after a strong shake a person should check before gas comes back.
void loop() {                                                                             // runs on core 1
  if ((int32_t)(micros() - next) < 0) return; next += 20000;
  float g[3]; sk_pick p; if (!readG(g)) { bad = bad + 1; return; }
  samples = samples + 1; int got = sk_push(&st, g[0], g[1], g[2], &p); noise = sqrtf(st.lta);
  if (got && p.quake) {
    if (p.peak > SK_LOCAL_TRIP_G) { digitalWrite(SK_RELAY_PIN, SK_RELAY_ON); trips = trips + 1; }   // strong local shaking: act even with no internet
    Msg m = { MSG_PICK, p.peak, (uint32_t)(millis() - (st.n - p.onset) * 20) }; xQueueSend(box, &m, 0);
  }
  float up = sk_grow(&st); if (up > 0) { Msg m = { MSG_GROW, up, millis() }; xQueueSend(box, &m, 0); if (up > SK_LOCAL_TRIP_G) { digitalWrite(SK_RELAY_PIN, SK_RELAY_ON); trips = trips + 1; } }
}
