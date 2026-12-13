import light from './houseLight.glsl?raw'

// Project the house study back onto the two storeys, returns, plinth and field.
// Each point is a pixel on the reference photograph plus distance along the
// optical axis. Shared edges stay joined throughout the camera move.
type Point = [number, number, number]
function buildSet() {
  const vertices: number[] = []
  function panel(material: number, a: Point, b: Point, c: Point, d: Point) {
    for (const p of [a,b,c,a,c,d]) vertices.push(...p, material)
  }
  panel(0, [0,0,1.8], [1500,0,1.8], [1500,844,1.8], [0,844,1.8])
  const baseL: Point = [30,708,1.07], baseR: Point = [1246,729,.96], end: Point = [1322,657,1.34]
  panel(1, baseL, baseR, [1246,844,.58], [30,844,.58])
  panel(1, baseR, end, [1500,844,.58], [1246,844,.58])
  panel(1, end, [1500,657,1.34], [1500,844,.58], [1500,844,.58])
  // Upper gallery and side. The terrace occludes their lower edge.
  panel(2, [97,248,1.19], [933,220,1.10], [933,432,1.10], [100,443,1.19])
  panel(2, [933,220,1.10], [1022,315,1.44], [1016,436,1.44], [933,432,1.10])
  const corner: Point = [1262,416,1], foot: Point = [1262,690,1]
  panel(2, [97,429,1.11], corner, foot, [103,678,1.11])
  panel(2, corner, [1323,480,1.34], [1322,650,1.34], foot)
  panel(2, [103,678,1.11], foot, [1246,705,.96], [30,690,1.07])
  panel(2, [30,690,1.07], [1246,705,.96], baseR, baseL)
  panel(2, [1246,705,.96], foot, [1322,650,1.34], end)
  panel(2, [1246,705,.96], end, baseR, baseR)
  return new Float32Array(vertices)
}

const lens = `#version 300 es
layout(location=0) in vec4 point;
uniform float time;
out vec3 plate;
flat out int surface;
void main(){
  float d = point.z;
  // Hold the original framing while the still gives way to the first
  // exposure. Then track in past the field as the rooms illuminate.
  float dolly = smoothstep(.04,1.,time);
  vec2 axis = vec2(850.,545.);
  vec3 camera = vec3(88.,-12.,.15)*dolly;
  vec2 xy = (point.xy-axis)*d-camera.xy;
  float w = d-camera.z;
  gl_Position = vec4((xy + axis*w)/vec2(750.,-422.) - vec2(w,-w), 0., w);
  // Compensate for perspective during the projective texture lookup.
  plate = vec3(point.xy,1.)*d;
  surface = int(point.w);
}`

export function houseCamera(canvas: HTMLCanvasElement, image: HTMLImageElement) {
  const gl = canvas.getContext('webgl2', { powerPreference:'low-power', alpha:false, depth:false, antialias:true })
  if (!gl) return null
  const program = gl.createProgram(), buffer = gl.createBuffer(), texture = gl.createTexture()
  const dispose = () => {
    gl.useProgram(null)
    gl.deleteBuffer(buffer)
    gl.deleteTexture(texture)
    gl.deleteProgram(program)
  }
  if (!program || !buffer || !texture) { dispose(); return null }
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER,lens], [gl.FRAGMENT_SHADER,light]] as const) {
      const shader = gl.createShader(type)
      if (!shader) { dispose(); return null }
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      if (import.meta.env.DEV) console.warn('House projection:', gl.getProgramInfoLog(program))
      dispose()
      return null
    }
    gl.useProgram(program)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const mesh = buildSet()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0,4,gl.FLOAT,false,0,0)
    const time = gl.getUniformLocation(program, 'time')
    const resize = () => {
      const width = Math.min(1600, Math.ceil(canvas.clientWidth * Math.min(devicePixelRatio, 1.6)))
      if (width > 0 && width !== canvas.width) {
        canvas.width = width
        canvas.height = Math.round(width * 844 / 1500)
        gl.viewport(0,0,canvas.width,canvas.height)
      }
    }
    resize()
    return {
      resize,
      draw(fraction: number) {
        gl.uniform1f(time, fraction)
        gl.drawArrays(gl.TRIANGLES, 0, mesh.length / 4)
      },
      dispose,
    }
  } catch {
    dispose()
    return null
  }
}
