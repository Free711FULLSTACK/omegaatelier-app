/**
 * GLSL der Saugroboter-Karte (Claude, Runde 10). Alles unbeleuchtet und
 * selbst schattiert: Erkundung (uSeen), gereinigte Fläche (uCover),
 * Abstandsfeld als Kontaktschatten (uClear), Schmutzkarte (uDirt).
 * Werte über 1 sind gewollt: der Bloom-Pass macht daraus Licht.
 */

const GRID = /* glsl */ `
float gridLine(vec2 p, float scale) {
  vec2 q = p * scale;
  vec2 g = abs(fract(q - 0.5) - 0.5) / max(fwidth(q), vec2(1e-4));
  return 1.0 - min(min(g.x, g.y), 1.0);
}`

/* ── Boden der Räume ── */
export const floorVert = /* glsl */ `
attribute vec3 aColor;
attribute float aSkip;
varying vec3 vColor;
varying float vSkip;
varying vec2 vXZ;
void main() {
  vColor = aColor; vSkip = aSkip;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vXZ = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`

export const floorFrag = /* glsl */ `
uniform sampler2D uSeen, uClear, uDirt, uCover, uWet;
uniform vec4 uBounds;
uniform vec2 uCoverTexel, uRobot;
uniform float uMapT, uTime, uHeat, uGap, uWetOn, uLiveBase;
varying vec3 vColor;
varying float vSkip;
varying vec2 vXZ;
${GRID}
vec3 heatRamp(float t) {
  vec3 a = vec3(0.05, 0.10, 0.45), b = vec3(0.0, 0.78, 1.0), c = vec3(1.0, 0.86, 0.22), d = vec3(1.0, 0.25, 0.30);
  return t < 0.33 ? mix(a, b, t / 0.33) : t < 0.66 ? mix(b, c, (t - 0.33) / 0.33) : mix(c, d, (t - 0.66) / 0.34);
}
void main() {
  vec2 uv = (vXZ - uBounds.xy) / uBounds.zw;
  float seen = texture2D(uSeen, uv).r;
  float age = uMapT - seen;
  float e = clamp(age / 0.012, 0.0, 1.0);
  if (e <= 0.0) discard;
  vec3 rc = pow(vColor, vec3(1.0 / 2.2));
  vec4 cv = texture2D(uCover, uv);
  vec2 tx = uCoverTexel * 2.2;
  float gx = texture2D(uCover, uv + vec2(tx.x, 0.0)).r - texture2D(uCover, uv - vec2(tx.x, 0.0)).r;
  float gz = texture2D(uCover, uv + vec2(0.0, tx.y)).r - texture2D(uCover, uv - vec2(0.0, tx.y)).r;
  float rim = clamp(length(vec2(gx, gz)) * 1.25, 0.0, 1.0);
  float c = cv.r;
  float ao = smoothstep(0.0, 0.34, texture2D(uClear, uv).r);
  vec3 bg = vec3(0.012, 0.02, 0.04);
  vec3 col = mix(bg, rc * 0.20 + vec3(0.016, 0.024, 0.045), e);
  float stripe = mix(0.92, 1.06, cv.g) * mix(1.0, 1.03, cv.b);
  vec3 rcs = mix(rc, vec3(dot(rc, vec3(0.3, 0.59, 0.11))), 0.2);
  col = mix(col, rcs * 0.56 * stripe + vec3(0.02, 0.025, 0.035), c);
  // Echte Karte: Räume auch ohne Fahrt deutlich in Raumfarbe (Holo-Grund), Gereinigtes bleibt heller
  col = mix(col, max(col, rcs * 0.34 + vec3(0.012, 0.018, 0.032)), uLiveBase * e * (1.0 - c));
  col *= mix(0.45, 1.0, ao);
  col += vec3(0.30, 0.50, 0.85) * gridLine(vXZ, 2.0) * 0.07 * e * (1.0 - c * 0.7);
  // Neonkante an Wänden und Möbeln in Raumfarbe, langsame Lichtbahn quer über die Karte
  float clr = texture2D(uClear, uv).r;
  col += rcs * (1.0 - smoothstep(0.0, 0.09, clr)) * 0.42 * uLiveBase * e;
  float sweepPos = fract(uTime * 0.07) * 1.6 - 0.3;
  float sd = (uv.x * 0.62 + uv.y * 0.38) - sweepPos;
  col += rcs * exp(-sd * sd * 1400.0) * 0.28 * uLiveBase * e;
  float dirt = texture2D(uDirt, uv).r;
  vec3 hc = heatRamp(dirt) * (0.25 + 0.75 * dirt);
  // Live (uGap = 1): nur, was die Fahrt nicht erreicht hat, glüht – Gereinigtes bleibt ruhig
  float hk = mix(1.0 - c * 0.6, pow(1.0 - c, 3.0), uGap);
  col = mix(col, hc * hk + col * mix(0.15, 1.0 - hk, uGap), uHeat * e * smoothstep(0.015, 0.12, dirt));
  if (vSkip > 0.5) {
    float h = step(0.55, fract((vXZ.x + vXZ.y) * 7.0));
    col = mix(vec3(0.04, 0.045, 0.06), vec3(0.15, 0.16, 0.2), h) * e;
  }
  // Nässe: frisch gewischt dunkler und kühler, trocknet langsam ab
  vec2 wt = uCoverTexel * 2.0;
  float wet = texture2D(uWet, uv).r * uWetOn * e * (1.0 - vSkip);
  float wgx = texture2D(uWet, uv + vec2(wt.x, 0.0)).r - texture2D(uWet, uv - vec2(wt.x, 0.0)).r;
  float wgz = texture2D(uWet, uv + vec2(0.0, wt.y)).r - texture2D(uWet, uv - vec2(0.0, wt.y)).r;
  col = mix(col, col * vec3(0.48, 0.62, 0.86) + vec3(0.0, 0.012, 0.034), clamp(wet * 1.5, 0.0, 1.0));
  col = pow(max(col, 0.0), vec3(2.2));
  float ripple = 0.5 + 0.5 * sin(vXZ.x * 29.0 + uTime * 0.6 + sin(vXZ.y * 7.0)) * sin(vXZ.y * 25.0 - uTime * 0.45 + sin(vXZ.x * 6.0));
  col += vec3(0.22, 0.6, 1.0) * (pow(ripple, 7.0) * 0.32 + 0.045) * wet;
  col += vec3(0.30, 0.78, 1.0) * clamp(length(vec2(wgx, wgz)) * 2.2, 0.0, 1.0) * 0.35 * uWetOn;
  // Leuchten (linear, HDR): Kante der gereinigten Fläche, Erkundungsfront, Lichtkegel des Roboters
  col += vColor * rim * 1.15 * e * (1.0 - vSkip);
  float front = exp(-max(age, 0.0) / 0.0042);
  col += vec3(0.10, 0.65, 1.0) * front * 0.5;
  float d = distance(vXZ, uRobot);
  col += (vColor * 0.10 + vec3(0.01, 0.04, 0.07)) * exp(-d * d / 0.20) * e;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`

/* ── Blaupausen-Grund unter allem ── */
export const groundVert = /* glsl */ `
varying vec2 vXZ;
void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vXZ = wp.xz; gl_Position = projectionMatrix * viewMatrix * wp; }`

export const groundFrag = /* glsl */ `
uniform vec2 uCenter, uRobot;
uniform float uSpan, uTime, uMapping;
varying vec2 vXZ;
${GRID}
void main() {
  float r = distance(vXZ, uCenter) / uSpan;
  float fade = 1.0 - smoothstep(0.3, 1.05, r);
  vec3 col = vec3(0.006, 0.010, 0.020) + vec3(0.020, 0.045, 0.085) * (1.0 - smoothstep(0.0, 0.85, r));
  col += vec3(0.20, 0.42, 0.75) * (gridLine(vXZ, 4.0) * 0.028 + gridLine(vXZ, 1.0) * 0.075) * fade;
  float d = distance(vXZ, uRobot);
  for (int i = 0; i < 2; i++) {
    float ph = fract(uTime * 0.38 + float(i) * 0.5);
    float bq = (d - ph * 8.5) / 0.05;
    float band = exp(-bq * bq) * (1.0 - ph) * (1.0 - ph);
    col += vec3(0.22, 0.78, 1.0) * band * 0.16 * uMapping;
  }
  gl_FragColor = vec4(pow(max(col, 0.0), vec3(2.2)), 1.0);
  #include <colorspace_fragment>
}`

/* ── Wände: steigen auf, sobald der LiDAR sie trifft; Deckfläche leuchtet ── */
export const wallVert = /* glsl */ `
attribute float aV;
attribute float aKind;
uniform sampler2D uSeen;
uniform vec4 uBounds;
uniform float uMapT;
varying float vV, vKind, vReveal, vFlash;
varying vec3 vN;
varying vec2 vXZ;
float seenAt(vec2 xz) { return texture2D(uSeen, (xz - uBounds.xy) / uBounds.zw).r; }
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec2 o = vec2(0.1, 0.0);
  float s = min(min(seenAt(wp.xz + o.xy), seenAt(wp.xz - o.xy)), min(seenAt(wp.xz + o.yx), seenAt(wp.xz - o.yx)));
  float age = uMapT - s;
  float r = clamp(age / 0.03, 0.0, 1.0);
  r = r * r * (3.0 - 2.0 * r);
  vReveal = r;
  vFlash = exp(-max(age, 0.0) / 0.012) * step(0.0, age);
  wp.y *= mix(0.03, 1.0, r);
  vV = aV; vKind = aKind;
  vN = normalize(mat3(modelMatrix) * normal);
  vXZ = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`

export const wallFrag = /* glsl */ `
uniform vec2 uRobot;
uniform float uTime, uNeon;
varying float vV, vKind, vReveal, vFlash;
varying vec3 vN;
varying vec2 vXZ;
void main() {
  if (vReveal < 0.02) discard;
  vec3 n = normalize(vN);
  float top = smoothstep(0.55, 0.9, n.y);
  vec3 col = mix(vec3(0.035, 0.045, 0.075), vec3(0.17, 0.22, 0.32), pow(vV, 1.3));
  col *= 0.62 + 0.38 * max(0.0, dot(n, normalize(vec3(-0.35, 0.75, -0.55))));
  if (vKind > 0.5) col = mix(col, vec3(0.08, 0.30, 0.40) * (0.5 + 0.6 * vV), 0.7);
  col = pow(max(col, 0.0), vec3(2.2));
  col += vec3(0.25, 0.75, 1.3) * smoothstep(0.90, 1.0, vV) * 0.55 * (1.0 - top);
  vec3 topCol = vKind > 0.5 ? vec3(0.03, 0.20, 0.36) : vec3(0.16, 0.24, 0.42);
  col = mix(col, topCol, top);
  col += vec3(0.4, 0.95, 1.2) * vFlash * 2.2;
  float d = distance(vXZ, uRobot);
  col += vec3(0.02, 0.08, 0.12) * exp(-d * d / 0.16) * (1.0 - vV);
  // Neon-Modell (echte Karte): Lichtleiste auf der Wandkrone, darin laufende Lichtimpulse, weiches Innenleuchten
  float crown = top * smoothstep(0.82, 1.0, vV);
  float pulse = 0.55 + 0.45 * sin((vXZ.x * 0.83 + vXZ.y * 0.56) * 5.5 - uTime * 2.2);
  vec3 neon = vKind > 0.5 ? vec3(0.35, 0.95, 1.6) : vec3(0.28, 0.72, 1.5);
  col += neon * crown * (0.55 + 0.9 * pulse) * uNeon;
  col += neon * 0.05 * smoothstep(0.2, 1.0, vV) * (1.0 - top) * uNeon;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`

/* ── Möbel als Glaskörper, aufgedeckt wie die Wände ── */
export const furnVert = /* glsl */ `
attribute float aV;
attribute float aReveal;
uniform float uMapT;
varying float vV, vR;
varying vec3 vN, vW;
void main() {
  float r = clamp((uMapT - aReveal) / 0.03, 0.0, 1.0);
  r = r * r * (3.0 - 2.0 * r);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  wp.y *= mix(0.03, 1.0, r);
  vV = aV; vR = r;
  vN = normalize(mat3(modelMatrix) * normal);
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`

export const furnFrag = /* glsl */ `
uniform float uOpacity;
varying float vV, vR;
varying vec3 vN, vW;
void main() {
  if (vR < 0.02) discard;
  vec3 n = normalize(vN);
  vec3 v = normalize(cameraPosition - vW);
  float fr = pow(1.0 - abs(dot(n, v)), 2.0);
  float top = smoothstep(0.55, 0.9, n.y);
  vec3 col = vec3(0.42, 0.50, 0.72) * (0.35 + 0.45 * vV) + vec3(0.55, 0.68, 1.0) * fr * 0.6;
  col = mix(col, vec3(0.55, 0.62, 0.86), top * 0.5);
  col = pow(max(col, 0.0), vec3(2.2));
  float a = (0.05 + 0.20 * fr + 0.09 * top) * vR * uOpacity;
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`

export const edgeVert = /* glsl */ `
attribute float aReveal;
uniform float uMapT;
varying float vR;
void main() {
  float r = clamp((uMapT - aReveal) / 0.03, 0.0, 1.0);
  vR = r * r * (3.0 - 2.0 * r);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  wp.y *= mix(0.03, 1.0, vR);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`

export const edgeFrag = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vR;
void main() {
  if (vR < 0.02) discard;
  gl_FragColor = vec4(uColor, 0.5 * vR * uOpacity);
  #include <colorspace_fragment>
}`

/* ── Teppiche ── */
export const carpetVert = /* glsl */ `
attribute vec2 aUV;
attribute vec2 aSize;
varying vec2 vUV, vSize, vXZ;
void main() { vUV = aUV; vSize = aSize; vec4 wp = modelMatrix * vec4(position, 1.0); vXZ = wp.xz; gl_Position = projectionMatrix * viewMatrix * wp; }`

export const carpetFrag = /* glsl */ `
uniform sampler2D uSeen, uCover;
uniform vec4 uBounds;
uniform float uMapT;
varying vec2 vUV, vSize, vXZ;
void main() {
  vec2 uv = (vXZ - uBounds.xy) / uBounds.zw;
  float e = clamp((uMapT - texture2D(uSeen, uv).r) / 0.012, 0.0, 1.0);
  if (e <= 0.0) discard;
  float c = texture2D(uCover, uv).r;
  vec2 q = abs(vUV), pm = vSize * 0.5;
  float db = min((1.0 - q.x) * pm.x, (1.0 - q.y) * pm.y);
  float border = 1.0 - smoothstep(0.0, 0.008, abs(db - 0.045));
  float edge = 1.0 - smoothstep(0.0, 0.01, db);
  float pile = 0.5 + 0.5 * sin((vXZ.x * 0.7 + vXZ.y) * 260.0);
  vec3 tint = vec3(0.52, 0.40, 1.0);
  vec3 col = tint * (0.07 + 0.045 * pile) * (1.0 + c * 1.6) + tint * (border * 0.45 + edge * 0.9) * (0.55 + 0.45 * c);
  gl_FragColor = vec4(col, (0.5 + 0.25 * c) * e);
  #include <colorspace_fragment>
}`

/* ── Sperrzone ── */
export const nogoVert = /* glsl */ `
varying vec2 vUV, vXZ;
void main() { vUV = uv * 2.0 - 1.0; vec4 wp = modelMatrix * vec4(position, 1.0); vXZ = wp.xz; gl_Position = projectionMatrix * viewMatrix * wp; }`

export const nogoFrag = /* glsl */ `
uniform float uTime, uRev;
uniform vec2 uSize;
uniform vec3 uColor;
varying vec2 vUV, vXZ;
void main() {
  if (uRev < 0.01) discard;
  vec2 q = abs(vUV), pm = uSize * 0.5;
  float db = min((1.0 - q.x) * pm.x, (1.0 - q.y) * pm.y);
  float st = step(0.5, fract((vXZ.x - vXZ.y) * 8.0 - uTime * 0.4));
  float edge = 1.0 - smoothstep(0.0, 0.014, db);
  float run = q.x > q.y ? vUV.y * pm.y : vUV.x * pm.x;
  float dash = step(0.45, fract(run * 7.0 - uTime * 0.8));
  vec3 red = uColor;
  vec3 col = red * (0.06 + 0.09 * st) + red * edge * (0.8 + 1.6 * dash);
  gl_FragColor = vec4(col, (0.28 + 0.22 * st + edge * 0.6) * uRev);
  #include <colorspace_fragment>
}`

/* ── Fahrweg als Band: gefahren hell, geplant gestrichelt ── */
export const pathVert = /* glsl */ `
attribute vec2 aSide;
attribute float aSgn, aS, aKind;
uniform float uW, uPxWorld;
varying float vS, vKind, vSgn;
void main() {
  vec3 p = position;
  float w = max(uW, distance(cameraPosition, p) * uPxWorld * 1.7);
  p.xz += aSide * aSgn * w * 0.5;
  vS = aS; vKind = aKind; vSgn = aSgn;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`

export const pathFrag = /* glsl */ `
uniform float uS, uTime, uOpacity;
varying float vS, vKind, vSgn;
void main() {
  float ahead = vS - uS;
  vec3 col; float a;
  if (ahead > 0.0) {
    if (vKind < 1.5 || vKind > 3.5 || ahead > 7.0) discard;
    float dash = step(0.55, fract(vS * 11.0 - uTime * 1.5));
    a = dash * 0.42 * (1.0 - ahead / 7.0);
    col = vec3(0.70, 0.93, 1.0);
  } else {
    float past = -ahead;
    float fresh = exp(-past / 2.2);
    if (vKind < 0.5) { col = vec3(0.30, 0.85, 1.0); a = 0.42 * step(0.42, fract(vS * 5.0)); }
    else if (vKind < 1.5) { col = vec3(0.62, 0.72, 1.0); a = 0.22 * step(0.5, fract(vS * 8.0)); }
    else if (vKind < 3.5) { col = mix(vec3(0.70, 0.88, 1.0), vec3(1.0), fresh); a = 0.30 + 0.70 * fresh; }
    else { col = vec3(1.0, 0.70, 0.28); a = 0.62 * step(0.4, fract(vS * 5.0)); }
    col *= 1.0 + fresh * 3.2;
  }
  float edge = 1.0 - smoothstep(0.55, 1.0, abs(vSgn));
  a *= edge * uOpacity;
  gl_FragColor = vec4(col * a, a);
}`

/* ── Abdeckungs-Puffer: dasselbe Band, breit wie die Bürste, direkt in Kartenkoordinaten ── */
export const coverVert = /* glsl */ `
attribute vec2 aSide;
attribute float aSgn, aS, aKind, aPar;
uniform vec4 uBounds;
uniform float uW;
varying float vS, vKind, vPar;
void main() {
  vec2 p = position.xz + aSide * aSgn * uW * 0.5;
  vec2 uv = (p - uBounds.xy) / uBounds.zw;
  vS = aS; vKind = aKind; vPar = aPar;
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`

export const coverFrag = /* glsl */ `
uniform float uS;
varying float vS, vKind, vPar;
void main() {
  if (vS > uS || vKind < 1.5 || vKind > 3.5) discard;
  gl_FragColor = vec4(1.0, vPar, vKind < 2.5 ? 1.0 : 0.0, 1.0);
}`

/* ── Staub: liegt, bis die Bürste kommt, dann zieht es ihn in den Roboter ── */
export const dustVert = /* glsl */ `
attribute float aSize, aCollect, aTone;
uniform float uS, uPx, uTime, uMapT;
uniform vec2 uRobot;
varying float vA;
varying vec3 vC;
void main() {
  vec3 p = position;
  float d = uS - aCollect;
  float a = 1.0;
  if (d > 0.0) {
    float k = clamp(d / 0.42, 0.0, 1.0);
    p.xz = mix(p.xz, uRobot, smoothstep(0.0, 0.85, k));
    p.y += sin(k * 3.14159) * 0.035;
    a = 1.0 - k;
  }
  a *= smoothstep(0.85, 1.0, uMapT);
  if (a <= 0.002) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; vC = vec3(0.0); return; }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = aSize * uPx * (13.0 / max(0.5, -mv.z)) * (1.0 + (1.0 - a) * 0.8);
  float tw = 0.75 + 0.25 * sin(uTime * 1.7 + aTone * 60.0);
  vC = mix(vec3(0.75, 0.60, 0.42), vec3(1.0, 0.88, 0.68), aTone) * tw * (1.0 + (1.0 - a) * 2.5);
  vA = a;
  gl_Position = projectionMatrix * mv;
}`

export const dustFrag = /* glsl */ `
varying float vA;
varying vec3 vC;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = dot(c, c);
  if (d > 0.25) discard;
  float a = smoothstep(0.25, 0.0, d) * vA * 0.85;
  gl_FragColor = vec4(vC * a, a);
}`

/* ── LiDAR-Punktwolke ── */
export const cloudVert = /* glsl */ `
attribute float aBorn, aKind, aRand;
uniform float uTime, uPx, uOpacity, uSize;
varying vec3 vC;
varying float vA;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float age = max(0.0, uTime - aBorn);
  float flash = exp(-age * 4.0);
  gl_PointSize = uSize * uPx * (1.0 + 1.8 * flash) * (9.0 / max(0.4, -mv.z));
  vec3 base = aKind < 0.5 ? vec3(0.40, 0.92, 1.0) : aKind < 1.5 ? vec3(0.70, 0.58, 1.0) : aKind < 2.5 ? vec3(1.0, 0.68, 0.22) : vec3(0.35, 1.0, 0.70);
  vC = mix(base, vec3(1.0), flash * 0.85) * (0.6 + 0.4 * aRand) * (1.0 + flash * 2.2);
  vA = uOpacity * (0.45 + 0.55 * flash);
  gl_Position = projectionMatrix * mv;
}`

export const cloudFrag = /* glsl */ `
varying vec3 vC;
varying float vA;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = dot(c, c);
  if (d > 0.25) discard;
  float a = smoothstep(0.25, 0.02, d) * vA;
  gl_FragColor = vec4(vC * a, a);
}`

/* ── Laserfächer (Radar-Wischer) ── */
export const fanVert = /* glsl */ `
attribute float aA, aR;
varying float vA, vR;
void main() { vA = aA; vR = aR; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`

export const fanFrag = /* glsl */ `
uniform vec3 uColor;
varying float vA, vR;
void main() {
  float a = vA * mix(0.85, 0.18, vR);
  gl_FragColor = vec4(uColor * a, a);
}`

/* ── weicher Lichtfleck (Bodenglühen, Ladering) ── */
export const glowVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`

export const glowFrag = /* glsl */ `
uniform vec3 uColor;
uniform float uI, uRing, uTime;
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = pow(max(0.0, 1.0 - d), 2.4) * uI;
  if (uRing > 0.0) {
    float ph = fract(uTime * 0.55);
    float aq = (d - ph) / 0.05;
    a += exp(-aq * aq) * (1.0 - ph) * uRing;
  }
  gl_FragColor = vec4(uColor * a, a);
}`

export const shadowFrag = /* glsl */ `
uniform float uI;
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = pow(max(0.0, 1.0 - d), 1.6) * uI;
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}`

/* ── Absaugen: Staubstrom vom Roboter in die Station ── */
export const streamVert = /* glsl */ `
attribute float aOff;
uniform float uTime, uOn, uPx;
varying float vA;
void main() {
  float t = fract(uTime * 0.9 + aOff);
  vec3 a = vec3(0.40, 0.05, 0.0), c = vec3(0.12, 0.26, 0.0), b = vec3(0.0, 0.40, 0.0);
  vec3 p = mix(mix(a, c, t), mix(c, b, t), t);
  p.z += sin(aOff * 40.0 + t * 6.0) * 0.03 * (1.0 - t);
  vA = uOn * sin(t * 3.14159);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = uPx * (7.0 / max(0.3, -mv.z)) * (0.6 + aOff);
  gl_Position = projectionMatrix * mv;
}`

export const streamFrag = /* glsl */ `
varying float vA;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = dot(c, c);
  if (d > 0.25) discard;
  float a = smoothstep(0.25, 0.0, d) * vA;
  gl_FragColor = vec4(vec3(1.0, 0.85, 0.55) * 2.0 * a, a);
}`

/* ── Nässe: gewischte Spur in den Nässe-Puffer, Maximum über alle Durchgänge, trocknet mit der Zeit ── */
export const wetVert = /* glsl */ `
attribute vec2 aSide;
attribute float aSgn, aT, aM;
uniform vec4 uBounds;
uniform float uW;
varying float vT, vM;
void main() {
  vec2 p = position.xz + aSide * aSgn * uW * 0.5;
  vec2 uv = (p - uBounds.xy) / uBounds.zw;
  vT = aT; vM = aM;
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`

export const wetFrag = /* glsl */ `
uniform float uT;
varying float vT, vM;
void main() {
  if (vT > uT || vM < 0.5) discard;
  float amt = clamp(vM / 3.0, 0.0, 1.0);
  float tau = 210.0 + 540.0 * amt;
  gl_FragColor = vec4(amt * exp(-(uT - vT) / tau), amt, 0.0, 1.0);
}`

/* ── virtuelle Wand: leuchtende, laufende Strichlinie ── */
export const vwallVert = /* glsl */ `
varying vec2 vUV;
void main() { vUV = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`

export const vwallFrag = /* glsl */ `
uniform float uTime, uLen;
uniform vec3 uColor;
varying vec2 vUV;
void main() {
  float dash = step(0.42, fract(vUV.x * uLen * 9.0 - uTime * 0.9));
  float fade = 1.0 - vUV.y;
  vec3 col = uColor * (0.35 + 1.6 * dash) * (0.4 + 0.6 * fade);
  gl_FragColor = vec4(col, (0.25 + 0.6 * dash) * fade);
  #include <colorspace_fragment>
}`
