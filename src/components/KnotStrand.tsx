import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { buildTrefoil } from '../lib/trefoil';

/**
 * The Knot trefoil as rim-lit dust, tied through whatever it wraps.
 *
 * Two canvases share one particle cloud: the back one draws the half of the
 * strand behind the knot's centre, the front one the half in front, and the
 * children (the wordmark) sit between them. So the strand passes over some
 * letters and under others, the way a real knot is tied.
 *
 * A light runs along the strand, the same motion as the boot loader's dot.
 * `syncRef` names an element whose `--strand-a` is set from the same clock
 * every frame, so a button's running rim stays locked to the strand rather
 * than merely set to a similar speed.
 *
 * Plain WebGL, everything per particle in the vertex shader. Where WebGL is
 * missing the canvases stay empty and the children stand alone. Reduced
 * motion and Motion: None draw one settled frame and no loop; a hidden tab
 * stops the loop.
 */

/** Radians per second the strand's light moves; the button's rim turns once per pulse. */
export const STRAND_SPEED = 2.4;
const PULSES = 3;

const VERT = `
attribute vec3 aPos; attribute vec3 aNor; attribute vec3 aStart; attribute vec3 aSeed; attribute float aAlong;
uniform vec2 uAspect; uniform float uTime, uBorn, uKick, uDpr, uSide;
uniform vec2 uLook; uniform vec3 uPointer;
varying float vA;
vec3 turn(vec3 v, vec2 b) {
  float cy = cos(b.x), sy = sin(b.x), cp = cos(b.y), sp = sin(b.y);
  vec3 a = vec3(cy*v.x + sy*v.z, v.y, -sy*v.x + cy*v.z);
  return vec3(a.x, cp*a.y - sp*a.z, sp*a.y + cp*a.z);
}
void main() {
  // Arrival: each grain flies in from loose dust on its own schedule.
  float k = clamp((uBorn - aSeed.x*0.9) / 1.6, 0.0, 1.0); k = 1.0 - pow(1.0 - k, 3.0);
  // A click knocks every grain out along its normal; it springs back.
  float kick = uKick < 0.0 ? 0.0 : sin(uKick*9.0) * exp(-uKick*3.5) * (0.15 + 0.25*aSeed.y);
  vec3 drift = 0.006 * vec3(sin(uTime*(.5+aSeed.x) + aSeed.y*6.3), cos(uTime*(.4+aSeed.y) + aSeed.z*6.3), sin(uTime*(.45+aSeed.z)));
  vec3 p = mix(aStart, aPos + aNor*kick + drift, k);
  vec3 n = aNor;
  vec2 pose = vec2(uLook.x*0.5 + sin(uTime*.3)*.1, uLook.y*0.3 + sin(uTime*.23)*.05);
  p = turn(p, pose); n = turn(n, pose);
  float mine = step(0.0, p.z * uSide);
  float persp = 4.0 / (4.0 - p.z);
  vec2 s = p.xy * persp;
  // Grains part round the cursor and light up near it.
  vec2 away = s - uPointer.xy; float near = exp(-dot(away, away)*14.0) * uPointer.z;
  s += normalize(away + 0.0001) * near * 0.06;
  gl_Position = vec4(s / uAspect, 0.0, 1.0);
  // A dark glossy tube: nearly unlit where it faces you, bright on the rim.
  vec3 toCam = normalize(vec3(-p.xy, 4.0 - p.z));
  float facing = dot(n, toCam);
  float rim = pow(1.0 - clamp(abs(facing), 0.0, 1.0), 2.4);
  float key = max(dot(n, normalize(vec3(-.5, .8, .55))), 0.0);
  float light = 0.06 + 0.5*key*key + 1.15*rim;
  float run = pow(0.5 + 0.5*sin(aAlong*6.2832*${PULSES.toFixed(1)} - uTime*${STRAND_SPEED.toFixed(2)}), 12.0);
  light += run*1.3; light *= 1.0 - 0.35*(1.0 - run);
  light += near*0.6;
  light *= mix(0.12, 1.0, smoothstep(-0.2, 0.15, facing));
  light *= (0.85 + 0.15*sin(uTime*1.3 + aSeed.x*40.0)) * mix(0.25, 1.0, k);
  gl_PointSize = mine * max(1.0, 1.35*uDpr*persp*(0.8 + 0.6*light)*(0.75 + 0.5*aSeed.y));
  vA = clamp(light, 0.0, 1.0) * mine;
}`;

const FRAG = `precision mediump float; varying float vA; uniform vec3 uInk;
void main() { float d = length(gl_PointCoord - 0.5); float a = smoothstep(.5, .2, d)*vA; gl_FragColor = vec4(uInk*a, a); }`;

interface Layer {
  gl: WebGLRenderingContext;
  canvas: HTMLCanvasElement;
  u: (name: string) => WebGLUniformLocation | null;
}

function makeLayer(canvas: HTMLCanvasElement, side: number, knot: ReturnType<typeof buildTrefoil>): Layer | null {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false });
  if (!gl) return null;
  const shader = (type: number, src: string) => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  };
  const vs = shader(gl.VERTEX_SHADER, VERT);
  const fs = shader(gl.FRAGMENT_SHADER, FRAG);
  const program = gl.createProgram();
  if (!vs || !fs || !program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const attr = (name: string, data: Float32Array, size: number) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const at = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
  };
  attr('aPos', knot.pos, 3);
  attr('aNor', knot.nor, 3);
  attr('aStart', knot.start, 3);
  attr('aSeed', knot.seed, 3);
  attr('aAlong', knot.along, 1);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);
  const u = (name: string) => gl.getUniformLocation(program, name);
  gl.uniform1f(u('uSide'), side);
  return { gl, canvas, u };
}

/** The strand's colour is the theme's --text-hi, read through the browser so no colour is written here. */
function readInk(probe: HTMLElement): [number, number, number] {
  const channels = getComputedStyle(probe).color.match(/[\d.]+/g)?.map(Number) ?? [255, 255, 255];
  return [channels[0] / 255, channels[1] / 255, channels[2] / 255];
}

export function KnotStrand({ children, syncRef }: { children: ReactNode; syncRef?: RefObject<HTMLElement | null> }) {
  const stage = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const box = stage.current;
    if (!box || !back.current || !front.current) return;
    const count = window.innerWidth < 640 ? 30000 : 70000;
    const knot = buildTrefoil(count);
    const layers = [makeLayer(back.current, -1, knot), makeLayer(front.current, 1, knot)].filter(
      (l): l is Layer => l !== null,
    );
    if (layers.length < 2) return;
    // A lost context paints its canvas white over the page. Fall back to the
    // wordmark alone rather than cover it.
    const onLost = () => {
      for (const l of layers) l.canvas.style.display = 'none';
    };
    for (const l of layers) l.canvas.addEventListener('webglcontextlost', onLost);
    if (layers.some((l) => l.gl.isContextLost())) onLost();

    const still =
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      document.documentElement.dataset.motion === 'none';
    let ink = readInk(box);
    const themeWatch = new MutationObserver(() => {
      ink = readInk(box);
      if (still) draw();
    });
    themeWatch.observe(document.documentElement, { attributes: true });

    let w = 0;
    let h = 0;
    let dpr = 1;
    let scale = 1;
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = box.clientWidth;
      h = box.clientHeight;
      scale = Math.min(w * 0.52, h * 0.78);
      for (const l of layers) {
        l.canvas.width = Math.max(1, Math.round(w * dpr));
        l.canvas.height = Math.max(1, Math.round(h * dpr));
        l.gl.viewport(0, 0, l.canvas.width, l.canvas.height);
      }
      if (still) draw();
    };
    const sizeWatch = new ResizeObserver(resize);
    sizeWatch.observe(box);

    const mouse = { x: 0, y: 0, on: false };
    const look = [0, 0];
    const ptr = [0, 0, 0];
    let kickAt = -1;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const r = box.getBoundingClientRect();
      mouse.x = e.clientX - r.left;
      mouse.y = e.clientY - r.top;
      mouse.on = true;
    };
    const onLeave = () => {
      mouse.on = false;
    };
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element).closest('button, input, a, form')) kickAt = 0;
    };
    window.addEventListener('pointermove', onMove);
    document.documentElement.addEventListener('pointerleave', onLeave);
    window.addEventListener('pointerdown', onDown);

    let time = 0;
    let born = still ? 99 : 0;
    function draw() {
      for (const { gl, u } of layers) {
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(u('uAspect'), w / (2 * scale), h / (2 * scale));
        gl.uniform1f(u('uTime'), time);
        gl.uniform1f(u('uBorn'), born);
        gl.uniform1f(u('uKick'), kickAt);
        gl.uniform1f(u('uDpr'), dpr);
        gl.uniform2f(u('uLook'), look[0], look[1]);
        gl.uniform3f(u('uPointer'), ptr[0], ptr[1], ptr[2]);
        gl.uniform3f(u('uInk'), ink[0], ink[1], ink[2]);
        gl.drawArrays(gl.POINTS, 0, count);
      }
      // One turn of the rim per pulse passing a point on the strand, from the same clock.
      syncRef?.current?.style.setProperty('--strand-a', `${((time * STRAND_SPEED * 180) / Math.PI) % 360}deg`);
    }

    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      time += dt;
      born += dt;
      if (kickAt >= 0) kickAt += dt;
      const ux = (mouse.x - w / 2) / scale;
      const uy = -(mouse.y - h / 2) / scale;
      const lazy = Math.min(1, dt * 3);
      look[0] += ((mouse.on ? Math.max(-1, Math.min(1, ux / 1.5)) : 0) - look[0]) * lazy;
      look[1] += ((mouse.on ? Math.max(-1, Math.min(1, -uy / 1.5)) : 0) - look[1]) * lazy;
      const quick = Math.min(1, dt * 12);
      ptr[0] += (ux - ptr[0]) * quick;
      ptr[1] += (uy - ptr[1]) * quick;
      ptr[2] += ((mouse.on ? 1 : 0) - ptr[2]) * Math.min(1, dt * 5);
      draw();
      raf = requestAnimationFrame(tick);
    };
    const start = () => {
      if (still || raf || document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    // Seventy thousand points are not drawn for a page scrolled past them.
    let onScreen = true;
    const onVisibility = () => (document.hidden || !onScreen ? stop() : start());
    document.addEventListener('visibilitychange', onVisibility);
    const seen = new IntersectionObserver(([e]) => {
      onScreen = e.isIntersecting;
      onVisibility();
    });
    seen.observe(box);
    resize();
    start();

    return () => {
      stop();
      themeWatch.disconnect();
      sizeWatch.disconnect();
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('pointerdown', onDown);
      document.removeEventListener('visibilitychange', onVisibility);
      seen.disconnect();
      for (const l of layers) l.canvas.removeEventListener('webglcontextlost', onLost);
    };
  }, [syncRef]);

  return (
    <div ref={stage} className="knot-stage">
      <canvas ref={back} className="knot-layer" aria-hidden />
      <div className="knot-wrapped">{children}</div>
      <canvas ref={front} className="knot-layer" aria-hidden />
    </div>
  );
}
