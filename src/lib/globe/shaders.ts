/** GLSL for the story globe. Colours are worked out in display space, so nothing here converts them. */

export const MAX_REGIONS = 10;

const NOISE = /* glsl */ `
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.17, 0.13));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }
  float fbm(vec3 p) {
    return 0.55 * noise(p) + 0.29 * noise(p * 2.13 + 7.1) + 0.16 * noise(p * 4.41 + 3.7);
  }
`;

export const GLOBE_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vPos;
  varying vec3 vView;
  void main() {
    vUv = uv;
    vPos = position;
    vNormal = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

export const GLOBE_FRAG = /* glsl */ `
  precision highp sampler2DArray;
  uniform sampler2D uLand;
  uniform sampler2D uHeight;
  uniform sampler2D uShore;
  uniform sampler2DArray uIce;
  uniform vec4 uIceState;      // tile a, tile b, mix, retreat in km
  uniform float uGreenland;
  uniform float uPresentIce;
  uniform float uDrop;         // how far below today the sea stands, m
  uniform float uCold;
  uniform float uTime;
  uniform float uHasRegions;
  uniform sampler2DArray uRegion;
  uniform int uCount;
  uniform vec4 uInfo[${MAX_REGIONS}];   // layer, moment on the layer's own axis, strength, emphasis
  uniform vec3 uTint[${MAX_REGIONS}];
  uniform float uSpan[${MAX_REGIONS}];  // how much of the site's time axis the layer's own axis covers
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vPos;
  varying vec3 vView;
  ${NOISE}

  // Distance to the ice margin in km, positive on the ice.
  float iceAt(vec2 uv, float lat) {
    float a = texture(uIce, vec3(uv, uIceState.x)).r;
    float b = texture(uIce, vec3(uv, uIceState.y)).r;
    float sd = (mix(a, b, uIceState.z) * 255.0 - 60.0) * 10.0 - uIceState.w;
    float now = (texture(uIce, vec3(uv, uPresentIce)).r * 255.0 - 60.0) * 10.0;
    if (lat > 0.0) now -= (1.0 - uGreenland) * 900.0;
    return max(sd, now);
  }

  void main() {
    vec3 P = normalize(vPos);
    float lat = degrees(asin(clamp(P.y, -1.0, 1.0)));
    float lon = vUv.x * 360.0 - 180.0;
    float nBig = fbm(P * 9.0);
    float nMid = fbm(P * 34.0);
    float nFine = noise(P * 150.0);

    // ---- sea and land
    float shore = texture2D(uShore, vUv).r * 255.0;
    float level = 203.0 - uDrop / 140.0 * 199.0;
    float w = clamp(fwidth(shore) * 0.7, 1.2, 40.0);
    float land = smoothstep(level - w, level + w, shore);
    float landNow = smoothstep(203.0 - w, 203.0 + w, shore);
    float h = texture2D(uHeight, vUv).r * 255.0;
    float elev = h > 100.0 ? pow((h - 100.0) / 155.0, 2.0) * 6500.0 : 0.0;
    float depth = h < 100.0 ? pow(1.0 - h / 100.0, 2.0) * 6500.0 : 0.0;

    float dk = clamp(sqrt(depth / 5600.0), 0.0, 1.0);
    vec3 sea = mix(vec3(0.125, 0.40, 0.37), vec3(0.050, 0.235, 0.235), smoothstep(0.08, 0.45, dk));
    sea = mix(sea, vec3(0.022, 0.125, 0.128), smoothstep(0.45, 1.0, dk));
    sea *= 0.94 + 0.12 * nMid;
    // Shallow water glows against the coast.
    sea += vec3(0.05, 0.13, 0.11) * smoothstep(level - 70.0, level, shore) * (1.0 - land);
    // Lakes sit on land in the height map: darker, and without the coastal glow.
    float lake = smoothstep(101.0, 104.0, h) * (1.0 - smoothstep(4.0, 60.0, shore));
    sea = mix(sea, vec3(0.05, 0.22, 0.23), lake);

    vec3 ground = texture2D(uLand, vUv).rgb;
    float grey = dot(ground, vec3(0.3, 0.59, 0.11));
    ground = mix(vec3(grey), ground, 0.86);
    // Shelf laid dry by low seas: open grassland, with today's coast as a thin line.
    float shelf = land * (1.0 - landNow);
    vec3 plain = mix(ground, vec3(0.50, 0.50, 0.33), 0.55) * (0.90 + 0.22 * nMid);
    ground = mix(ground, plain, shelf);
    // Colder, drier ice-age air pushes forest back toward steppe and tundra.
    float chill = uCold * smoothstep(24.0, 56.0, abs(lat));
    ground = mix(ground, vec3(0.47, 0.46, 0.36) * (0.62 + 0.85 * grey) + 0.03 * nBig, chill * 0.62);
    vec3 base = mix(sea, ground, land);
    float coast = 1.0 - smoothstep(0.0, w * 1.7, abs(shore - level));
    base = mix(base, vec3(0.80, 0.93, 0.84), coast * 0.24);
    float oldCoast = (1.0 - smoothstep(0.0, w * 1.4, abs(shore - 203.0))) * smoothstep(8.0, 25.0, uDrop);
    base = mix(base, vec3(0.16, 0.24, 0.17), oldCoast * land * 0.42);

    // ---- snow: above a snowline that depends on latitude and drops in cold periods
    float al = abs(lat);
    float line = al < 26.0 ? mix(4900.0, 5700.0, al / 26.0) : mix(5700.0, 900.0, pow(clamp((al - 26.0) / 48.0, 0.0, 1.0), 0.72));
    float plateau = smoothstep(25.0, 31.0, lat) * smoothstep(43.0, 36.0, lat) * smoothstep(68.0, 80.0, lon) * smoothstep(108.0, 99.0, lon);
    line += plateau * 1350.0;
    // Cold lowers it by up to a kilometre, less near the poles, where the lowlands stayed dry and bare.
    line -= uCold * mix(min(950.0, line * 0.32), 520.0, plateau);
    float snow = smoothstep(-260.0, 420.0, elev - line + (nMid - 0.5) * 900.0 + (nFine - 0.5) * 300.0) * land;
    // A dusting on the far north, thicker when the world is cold.
    float frost = smoothstep(75.0 - 7.0 * uCold, 86.0 - 7.0 * uCold, al + (nMid - 0.5) * 9.0) * land;
    vec3 snowCol = vec3(0.90, 0.945, 0.95);
    base = mix(base, snowCol * (0.80 + 0.32 * grey + 0.10 * nFine), max(snow * 0.92, frost * 0.34));

    // ---- sea ice
    float pack = lat > 0.0 ? mix(80.0, 68.0, uCold) : mix(69.0, 61.0, uCold);
    if (lat > 0.0) pack += (1.0 - uGreenland) * 9.0 - 5.0 * uCold * smoothstep(20.0, -30.0, abs(lon + 45.0) - 20.0);
    float floe = smoothstep(pack - 1.5, pack + 4.0, al + (nBig - 0.5) * 7.0 + (nMid - 0.5) * 4.0) * (1.0 - land);
    // Drifting pack: broken near its edge, closing up poleward.
    float close = clamp((al + (nBig - 0.5) * 7.0 - pack) / 14.0, 0.0, 1.0);
    float pan = smoothstep(0.62 - 0.55 * close, 0.80 - 0.45 * close, fbm(P * 62.0) + 0.22 * close);
    base = mix(base, vec3(0.70, 0.83, 0.86) * (0.88 + 0.14 * nFine), floe * (0.16 + 0.60 * pan));

    // ---- ice sheets: a domed surface with a lobed, melting edge
    float sd = iceAt(vUv, lat);
    float ice = 0.0;
    if (sd > -140.0) {
      float rough = (nBig - 0.5) * 120.0 + (nMid - 0.5) * 85.0 + (nFine - 0.5) * 22.0;
      float e = sd + rough * smoothstep(1500.0, 0.0, abs(sd));
      float aa = max(fwidth(e), 4.0);
      ice = smoothstep(-aa, aa, e);
      // Meltwater and bare ground just outside the margin.
      base = mix(base, base * 0.62, smoothstep(-85.0, 0.0, e) * (1.0 - ice) * 0.75);
      // Slope of the dome from its square-root profile, lit from the north-west.
      vec2 px = vec2(1.0 / 720.0, 1.0 / 360.0) * 1.5;
      float cl = max(cos(radians(lat)), 0.15);
      float ex = iceAt(vUv + vec2(px.x / cl, 0.0), lat) - iceAt(vUv - vec2(px.x / cl, 0.0), lat);
      float ey = iceAt(vUv + vec2(0.0, px.y), lat) - iceAt(vUv - vec2(0.0, px.y), lat);
      float steep = 1.0 / sqrt(max(e, 0.0) / 70.0 + 0.35);
      float lit = dot(vec2(ex, ey) / 330.0, vec2(0.62, -0.78)) * steep;
      float dome = smoothstep(0.0, 620.0, e);
      vec3 iceCol = mix(vec3(0.60, 0.77, 0.83), vec3(0.93, 0.965, 0.97), smoothstep(0.0, 260.0, e + (nMid - 0.5) * 160.0));
      iceCol *= 0.93 + 0.07 * dome - 0.17 * lit + 0.07 * (nMid - 0.5) + 0.05 * (nFine - 0.5);
      // Ice streams drawing down toward the edge.
      float stream = smoothstep(0.42, 0.72, noise(P * 26.0 + 4.0)) * (1.0 - dome);
      iceCol = mix(iceCol, vec3(0.52, 0.72, 0.80), stream * 0.28);
      base = mix(base, iceCol, ice);
      base += vec3(0.10, 0.13, 0.14) * (1.0 - smoothstep(0.0, aa * 2.2 + 10.0, abs(e))) * 0.9;
    }

    // ---- species regions
    vec3 glow = vec3(0.0);
    if (uHasRegions > 0.5 && uCount > 0) {
      float fill[${MAX_REGIONS}];
      float rim[${MAX_REGIONS}];
      float total = 0.0;
      float dry = land * (1.0 - ice);
      // Bend the lookup a little, so edges wander the way real ones would.
      vec2 bend = vec2(noise(P * 13.0 + 2.0) - 0.5, noise(P * 13.0 + 9.0) - 0.5) + 0.5 * vec2(noise(P * 31.0 + 5.0) - 0.5, noise(P * 31.0 + 1.0) - 0.5);
      vec2 ruv = vUv + bend * vec2(0.0062 / max(cos(radians(lat)), 0.25), 0.0124);
      float lumB = min(dot(base, vec3(0.3, 0.59, 0.11)), 0.62);
      for (int i = 0; i < ${MAX_REGIONS}; i++) {
        fill[i] = 0.0;
        rim[i] = 0.0;
        if (i >= uCount || dry < 0.02) continue;
        vec4 r = texture(uRegion, vec3(ruv, uInfo[i].x));
        float reach = (r.r * 255.0 - 32.0) / 223.0 + (nBig - 0.5) * 0.12 * (1.0 - r.a);
        // How long ago the region got here, as a share of the whole timeline.
        float t = (uInfo[i].y - r.g) * uSpan[i] + (nBig - 0.5) * 0.003;
        float grown = smoothstep(0.0, 0.006, t);
        float field = reach - 0.05;
        float fw = max(fwidth(field), 0.004);
        float inside = smoothstep(-fw, fw, field) * grown;
        float current = mix(1.0, 0.42, smoothstep(0.0, 0.02, (uInfo[i].y - r.b) * uSpan[i] - 0.002));
        float s = uInfo[i].z * current;
        // Fullest around a dated find, thinner where only a route suggests it.
        float body = mix(0.30, 0.66, smoothstep(0.0, 0.5, r.a)) + 0.16 * smoothstep(0.16, 0.0, field);
        fill[i] = inside * s * min(1.0, body * abs(uInfo[i].w));
        rim[i] = (1.0 - smoothstep(fw * 0.5, fw * 1.8, abs(field - fw))) * grown * s * mix(0.45, 1.0, smoothstep(0.0, 0.05, r.a));
        // The leading edge is lit while the region is spreading.
        glow += uTint[i] * smoothstep(0.009, 0.0, t) * smoothstep(0.0, 0.0015, t) * inside * s * 0.30 * dry;
        if (uInfo[i].w < 0.0) {
          // The apes are a backdrop: they lie under the other regions.
          base = mix(base, uTint[i] * (0.30 + 0.85 * lumB), fill[i] * dry * 0.8);
          fill[i] = 0.0;
        }
        total += fill[i] > 0.03 ? 1.0 : 0.0;
      }
      if (total > 0.0) {
        // Where species overlap, they take turns in stripes.
        float band = (vUv.x * 360.0 * max(cos(radians(lat)), 0.3) + lat) / 1.25;
        float turn = mod(floor(band), total);
        float seen = 0.0;
        vec3 tint = vec3(0.0);
        float amount = 0.0;
        for (int i = 0; i < ${MAX_REGIONS}; i++) {
          if (i >= uCount) break;
          if (fill[i] > 0.03) {
            if (abs(seen - turn) < 0.5) {
              tint = uTint[i];
              amount = fill[i];
            }
            seen += 1.0;
          }
        }
        // Keep the relief readable under the colour.
        vec3 dyed = tint * (0.34 + 1.0 * lumB);
        base = mix(base, dyed, amount * dry);
      }
      for (int i = 0; i < ${MAX_REGIONS}; i++) {
        if (i >= uCount) break;
        base = mix(base, mix(uTint[i], vec3(1.0), 0.25), rim[i] * 0.55 * dry);
      }
    }

    // ---- light
    float key = max(dot(vNormal, normalize(vec3(-0.42, 0.52, 0.74))), 0.0);
    float shade = mix(0.44, 1.13, pow(key, 0.8));
    vec3 col = base * shade + glow;
    vec3 halfway = normalize(normalize(vec3(-0.42, 0.52, 0.74)) + vView);
    float glint = pow(max(dot(vNormal, halfway), 0.0), 42.0);
    col += vec3(0.55, 0.85, 0.78) * glint * 0.16 * (1.0 - land) * (1.0 - floe);
    float rimLight = pow(1.0 - max(dot(vNormal, vView), 0.0), 3.2);
    col = mix(col, vec3(0.46, 0.93, 0.78), rimLight * 0.42 * (0.35 + 0.65 * key));
    gl_FragColor = vec4(col, 1.0);
  }
`;

export const ATMO_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
export const ATMO_FRAG = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    // Seen from inside the shell: densest where the line of sight grazes the globe.
    float d = clamp(-dot(vNormal, vView), 0.0, 1.0);
    float i = pow(smoothstep(0.0, 0.60, d), 3.2);
    float lit = 0.45 + 0.55 * smoothstep(-0.7, 0.8, dot(-vNormal, normalize(vec3(0.5, -0.6, 0.2))) );
    // Premultiplied, with little alpha, so it adds light to the page behind the canvas.
    float g = i * lit;
    gl_FragColor = vec4(vec3(0.27, 0.80, 0.62) * g * 0.62, g * 0.16);
  }
`;

/** A route: a flat ribbon of constant width on screen, draped on the globe. */
export const ROUTE_VERT = /* glsl */ `
  attribute vec3 aPrev;
  attribute vec3 aNext;
  attribute float aSide;
  attribute float aKm;
  attribute float aSea;
  uniform vec2 uRes;
  uniform float uHalf;
  varying float vSide;
  varying float vKm;
  varying float vSea;
  varying float vFace;
  void main() {
    mat4 m = projectionMatrix * modelViewMatrix;
    vec4 c = m * vec4(position, 1.0);
    vec4 a = m * vec4(aPrev, 1.0);
    vec4 b = m * vec4(aNext, 1.0);
    vec2 d = (b.xy / b.w - a.xy / a.w) * uRes;
    d = length(d) > 0.0001 ? normalize(d) : vec2(1.0, 0.0);
    c.xy += vec2(-d.y, d.x) * aSide * uHalf / uRes * 2.0 * c.w;
    vSide = aSide;
    vKm = aKm;
    vSea = aSea;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vFace = dot(normalize(normalMatrix * normalize(position)), normalize(-mv.xyz));
    gl_Position = c;
  }
`;
export const ROUTE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uHead;     // km reached so far
  uniform float uLen;
  uniform float uOpacity;
  uniform float uTime;
  uniform float uHalf;     // half the ribbon in px, glow included
  uniform float uCore;     // half the solid line in px
  uniform float uArrow;    // length of the arrowhead in px
  uniform float uKmPx;     // km to the pixel at the middle of the globe
  uniform float uLive;     // 1 while the front is moving
  uniform float uHalo;     // wider and stronger for routes that are argued over
  varying float vSide;
  varying float vKm;
  varying float vSea;
  varying float vFace;
  void main() {
    if (vKm > uHead) discard;
    float behind = uHead - vKm;
    float px = abs(vSide) * uHalf;
    // Swell toward the front while moving, like a comet.
    float lead = uLive * smoothstep(1500.0, 0.0, behind);
    float start = smoothstep(0.0, 260.0, vKm);
    float core = uCore * (0.72 + 0.55 * lead) * (0.35 + 0.65 * start);
    // The line ends in an arrowhead.
    float tip = uArrow * uKmPx;
    if (behind < tip) core = mix(0.0, uArrow * 0.52, behind / tip);
    float line = 1.0 - smoothstep(core - 0.6, core + 0.6, px);
    float casing = 1.0 - smoothstep(core + 0.4, core + 2.6, px);
    float gap = 1.0;
    if (vSea > 0.5 && behind > tip) {
      float f = fract(vKm / 190.0);
      gap = smoothstep(0.0, 0.07, f) * smoothstep(0.60, 0.53, f);
    }
    // Chevrons of light run toward the front.
    float run = fract((vKm + px * 14.0) / 760.0 - uTime * 0.42);
    float pulse = smoothstep(0.80, 0.97, run) * smoothstep(1.0, 0.985, run) * (0.35 + 0.65 * uLive);
    vec3 col = mix(uColor, vec3(1.0), clamp(pulse * 0.75 + lead * 0.45, 0.0, 1.0));
    float halo = pow(1.0 - clamp(px / uHalf, 0.0, 1.0), 2.0) * uHalo * (0.55 + 0.9 * lead);
    float solid = line * gap;
    float shadow = casing * gap * (1.0 - line) * 0.42;
    float a = max(solid, max(shadow, halo * gap));
    vec3 c = mix(mix(uColor, vec3(0.01, 0.08, 0.06), step(halo, shadow)), col, solid);
    a *= uOpacity * smoothstep(0.02, 0.22, vFace);
    if (a < 0.004) discard;
    gl_FragColor = vec4(c, a);
  }
`;

/** Travellers on the active routes. */
export const WALKER_VERT = /* glsl */ `
  attribute vec3 color;
  attribute float aSize;
  attribute float aAlpha;
  uniform float uDpr;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = color;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float face = dot(normalize(normalMatrix * normalize(position)), normalize(-mv.xyz));
    vAlpha = aAlpha * smoothstep(0.02, 0.25, face);
    gl_PointSize = aSize * uDpr;
    gl_Position = projectionMatrix * mv;
  }
`;
export const WALKER_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float a = (1.0 - smoothstep(0.35, 0.62, r)) + 0.35 * (1.0 - smoothstep(0.3, 1.0, r));
    if (a * vAlpha < 0.01) discard;
    gl_FragColor = vec4(mix(vColor, vec3(1.0), 0.55 * (1.0 - smoothstep(0.0, 0.5, r))), min(1.0, a) * vAlpha);
  }
`;

/** Fossil sites and finds. One draw call; the ring is part of the point. */
export const SITE_VERT = /* glsl */ `
  attribute vec3 color;
  attribute float aSize;   // core radius in px
  attribute float aAlpha;
  attribute float aRing;   // ring strength
  attribute float aPhase;
  uniform float uDpr;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vRing;
  varying float vPhase;
  varying float vCore;
  void main() {
    vColor = color;
    vRing = aRing;
    vPhase = aPhase;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float face = dot(normalize(normalMatrix * normalize(position)), normalize(-mv.xyz));
    vAlpha = aAlpha * smoothstep(0.02, 0.25, face);
    float box = aSize * (aRing > 0.01 ? 4.6 : 1.9) * 2.0;
    vCore = aSize / (box * 0.5);
    gl_PointSize = box * uDpr;
    gl_Position = projectionMatrix * mv;
  }
`;
export const SITE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uDpr;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vRing;
  varying float vPhase;
  varying float vCore;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float aa = fwidth(r) * 1.2;
    float dot_ = 1.0 - smoothstep(vCore - aa, vCore + aa, r);
    float inner = 1.0 - smoothstep(vCore * 0.42 - aa, vCore * 0.42 + aa, r);
    float edge = 1.0 - smoothstep(vCore * 1.5 - aa, vCore * 1.5 + aa, r);
    float k = fract(uTime * 0.38 + vPhase);
    float rr = mix(vCore, 0.94, k);
    float ring = (1.0 - smoothstep(aa * 0.7, aa * 2.0, abs(r - rr))) * pow(1.0 - k, 1.5) * vRing;
    vec3 c = mix(vec3(0.01, 0.08, 0.06), vColor, max(dot_, ring));
    c = mix(c, vec3(1.0), inner * 0.85);
    float a = max(max(dot_, edge * 0.62), ring);
    a *= vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(c, a);
  }
`;
