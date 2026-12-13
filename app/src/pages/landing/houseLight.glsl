#version 300 es
precision highp float;
uniform sampler2D photograph;
uniform float time;
in vec3 plate;
flat in int surface;
out vec4 colour;

float grain(vec2 p) {
  vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  q += dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.-2.*f);
  return mix(mix(grain(i),grain(i+vec2(1,0)),f.x),
             mix(grain(i+vec2(0,1)),grain(i+vec2(1)),f.x),f.y);
}
float pool(vec2 p, vec2 centre, vec2 size) {
  vec2 d = (p-centre)/size;
  return exp(-dot(d,d));
}
vec3 shot(vec2 p) {
  return texture(photograph,p/vec2(1500.,844.)).rgb;
}
const vec3 amber = vec3(1.,.61,.26);
const vec3 tungsten = vec3(1.,.75,.44);

// A small group crossing behind the roof. Alternate downstrokes with a
// banked glide, at slightly different intervals for each silhouette.
float swift(vec2 q, float phase, float span) {
  q /= span;
  float beat = time*129.+phase;
  float glide = smoothstep(-.4,.4,sin(time*22.+phase));
  float wing = mix(.16,.18+.48*sin(beat),glide);
  float outer = abs(q.x);
  float bend = wing*sin(outer*2.35)+q.x*.22*sin(time*13.+phase);
  float d = abs(q.y+bend-.2*outer*outer);
  return (1.-smoothstep(.0,.13,d))*(1.-smoothstep(.38,1.,outer));
}
float flock(vec2 p) {
  vec2 q = p-vec2(1510.-1480.*time,164.+29.*sin(time*10.));
  if (q.x < -14. || q.x > 165. || abs(q.y)>58.) return 0.;
  float birds = swift(q,0.,10.)+swift(q-vec2(39.,-25.),3.8,8.);
  birds += swift(q-vec2(61.,17.),1.8,11.)+swift(q-vec2(92.,-40.),5.1,7.);
  return birds+swift(q-vec2(141.,32.),.7,9.);
}

// Clouds travel independently of the lens. Highlights become thin bands at
// the horizon as the sun drops behind the wooden return.
vec3 sky(vec2 p, vec2 sun, float dusk, float sunset) {
  float h = clamp(p.y/585.,0.,1.);
  vec3 zenith = mix(vec3(.24,.38,.50),vec3(.021,.076,.165),dusk);
  vec3 horizon = mix(vec3(1.,.80,.55),vec3(.90,.48,.37),dusk);
  vec3 air = mix(zenith, horizon, pow(h,1.3+1.6*dusk));
  air += sunset*vec3(.28,.042,-.067)*smoothstep(.0,.6,h);
  vec2 uv = vec2(p.x-time*235.,p.y*4.+p.x*.22)/280.;
  float cirrus = noise(uv)*.56 + noise(uv*2.7)*.29 + noise(uv*6.)*.15;
  air += smoothstep(.41,.89,cirrus) * mix(vec3(.29,.215,.18),vec3(.16,.075,.08),dusk);
  air -= smoothstep(.54,.87,cirrus) * (1.-dusk)*vec3(.13,.14,.12)*h;
  float stars = smoothstep(.9987,1.,grain(floor(p*.57)))*smoothstep(.72,1.,time)*(1.-h);
  vec2 ray = p-sun;
  float r = length(ray);
  float disc = 1.-smoothstep(15.,17.,r);
  air += (disc*2.7+exp(-r*.029)*.38+exp(-r*.006)*.50)*vec3(1.,.67,.33)*(1.-dusk);
  return mix(air,vec3(.09,.105,.135),flock(p)*.84)+stars*.6;
}

vec3 landscape(vec2 p, vec2 sun, float dusk, float sunset) {
  // The composition allows for a narrow sliver of newly visible field to the
  // right of the gallery. Project it from the unobstructed strip beside it.
  vec2 sampleAt = p;
  if (p.y > 538. && p.x < 1326.) sampleAt.x = 1330.+abs(mod(p.x,148.)-74.);
  vec3 raw = shot(sampleAt);
  vec3 ground = raw*mix(vec3(1.,.95,.87),vec3(.19,.28,.46),dusk);
  if (p.y > 584.) return ground;
  // Retain every branch and leaf against the new sky.
  float foliage = 1.-smoothstep(.6,.81,raw.g);
  if (p.y < 540.) foliage *= smoothstep(1200.,1240.,p.x)*max(1.-smoothstep(395.,410.,p.y),smoothstep(1325.,1335.,p.x));
  ground *= 1.-.44*dusk*(1.-smoothstep(490.,580.,p.y));
  float solid = max(smoothstep(535.,559.,p.y),foliage);
  return mix(sky(p,sun,dusk,sunset),ground,solid);
}

vec3 interior(vec2 p, vec3 raw, float dusk) {
  float desk = smoothstep(.42,.53,time);
  float stairs = smoothstep(.48,.62,time);
  float living = smoothstep(.55,.67,time);
  float dining = smoothstep(.64,.74,time);
  float on = p.y < 428. ? desk : p.x < 568. ? dining : p.x < 759. ? stairs : living;
  float lamp = pool(p,vec2(469.,357.),vec2(6.,2.))*desk
             + pool(p,vec2(958.,578.),vec2(7.,2.5))*living;
  float bounce = pool(p,vec2(447.,386.),vec2(126.,47.))*desk
               + pool(p,vec2(932.,636.),vec2(159.,68.))*living
               + pool(p,vec2(670.,627.),vec2(63.,115.))*stairs
               + pool(p,vec2(460.,602.),vec2(132.,78.))*dining;
  // Dark mullions, outdoor reflections and deep shadows keep their contrast.
  float lit = smoothstep(.13,.44,raw.r);
  // A rear window beyond the stairwell looks out to the same darkening field.
  float garden = step(764.,p.x)*step(p.x,835.)*step(479.,p.y)*step(p.y,626.);
  garden += step(621.,p.x)*step(p.x,637.)*step(482.,p.y)*step(p.y,623.);
  garden *= dusk*.82;
  lit *= 1.-.91*garden;
  vec3 room = raw*mix(vec3(1.09,1.,.93),vec3(.22,.31,.52),dusk);
  room += on*lit*raw*vec3(.99,.74,.50) + amber*lit*bounce*.32;
  room += tungsten*(lamp*2. + .19*sqrt(bounce)*(1.-garden));
  room += on*amber*.085*lit;
  room += garden*vec3(.10,.09,.07)*pool(p,vec2(832.,593.),vec2(50.,145.));
  return room;
}

vec3 building(vec2 p, float dusk, float sunset) {
  vec3 raw = shot(p);
  bool upper = p.y < 429.-p.x*.011;
  float lintel = upper ? 268.-p.x*.031 : 445.-p.x*.010;
  float sill = upper ? 423.-p.x*.009 : 671.+p.x*.009;
  bool glass = p.y > lintel && p.y < sill && (upper ?
    p.x>164. && p.x<713. : p.x>277. && p.x<1034.);
  if (glass) return interior(p,raw,dusk);

  vec3 shade = mix(vec3(.98,.95,.93),vec3(.27,.35,.50),dusk);
  vec3 wall = raw*shade;
  float x = upper ? 931. : 1262.;
  float side = smoothstep(x-2.,x+2.,p.x);
  wall += raw*vec3(.36,.14,.035)*sunset*(.14+side);
  // Recessed lights under the soffit graze the slats. The terrace picks up
  // spill from the full-height windows, including along its front edge.
  float wash = upper ? pool(p,vec2(823.,243.),vec2(81.,135.)) :
    pool(p,vec2(1096.,446.),vec2(53.,174.))+pool(p,vec2(1200.,446.),vec2(53.,174.));
  float slats = step(upper ? 713. : 1034.,p.x)*(1.-side)*step(lintel-6.,p.y)*step(p.y,upper ? 419. : 689.);
  wall += smoothstep(.71,.85,time)*raw*amber*wash*slats*1.39;
  wall += pool(p,vec2(729.,683.),vec2(335.,26.))*smoothstep(.54,.77,time)*raw*amber*.72;
  return wall;
}

void main() {
  vec2 p = plate.xy/plate.z;
  float dusk = smoothstep(.29,.94,time);
  float sunset = exp(-pow(abs(time-.36)*4.,2.));
  vec2 sun = vec2(1085.+218.*time,244.+358.*time);
  vec3 c;
  if (surface==0) c = landscape(p,sun,dusk,sunset);
  else if (surface==1) {
    vec2 blade = vec2(sin(p.x*.054+time*19.+p.y*.09)*smoothstep(737.,847.,p.y)*1.8,0.);
    c = shot(p+blade)*mix(vec3(1.,.95,.87),vec3(.19,.28,.46),dusk);
    c += pool(p,vec2(806.,712.),vec2(272.,85.))*amber*dusk*.21;
  } else c = building(p,dusk,sunset);
  // Lens scatter continues just past the roof as the sun is occulted.
  float flare = (1.-smoothstep(.42,.55,time));
  c += vec3(1.,.60,.23)*flare*(.15*pool(p,sun,vec2(184.)) + .13*pool(p,sun,vec2(410.,6.)));
  c += vec3(.005,.014,.028);
  // Soft shoulder avoids hard clipping of the sun and practical lights.
  vec3 shoulder = max(c-.8,0.);
  c = min(c,vec3(.8))+.2*(1.-exp(-5.*shoulder));
  colour = vec4(c+(grain(gl_FragCoord.xy)-.5)*.015,1.);
}
