// WebKit's liquid glass, drawn by the GPU (CONTRACTS §63, ADR-122). WebKit runs no SVG filter inside backdrop-filter,
// and an SVG filter on an element runs on the CPU there (measured: about 120 ms a frame for a page of cards, so it
// could not follow a scroll). So each bending surface holds a canvas, and one shared WebGL program draws into it the
// page's own backdrop (a picture of it, lib/backdropRaster.ts) bent by the very same lens as Chromium's
// (lib/liquidGlass.ts lensPixel, worked out per pixel here): the rim bends inwards, most at the very edge; the middle
// magnifies (the zoom, measured by the half-diagonal so a wide row is never sheared) and stays sharp; the whole shift
// is held softly under maxShift px; the colours split by a fixed 1 to 2 px along the rim's normal, only in the outer
// 10 px of the rim, never in the middle and never with how far the picture moves (the prism fringe: no rainbow
// smears); the specular light lies on the rim from the top left. Then the surface's own saturation and dimming (its CSS tail),
// so every veil and contrast worked out over the backdrop holds over the copy.
//
// One WebGL context for the whole page (WebKit allows only a few): it draws a surface at a time into a shared canvas,
// and the surface's own canvas takes the picture without a copy (ImageBitmapRenderingContext). A surface is drawn again only when it moved,
// changed size or the backdrop changed.

import { SHIFT_MAX } from "./liquidGlass.ts";

const VS = `attribute vec2 a;varying vec2 uv;void main(){uv=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0.,1.);}`;
const FS = `precision highp float;
varying vec2 uv;
uniform sampler2D tex;
uniform vec2 view;
uniform vec4 rect;
// (area: the part of the window this canvas covers, which is the pane plus an overscan margin; rect is the pane)
uniform vec4 area;
// (fringe: the colours' total split at the very rim, px; maxShift: the most the lens moves the picture, px)
uniform float radius,band,depth,mag,zoom,barrel,fringe,maxShift,spec,sat,bright;
void main(){
  vec2 size=rect.zw;vec2 p=area.xy-rect.xy+uv*area.zw;vec2 c=p-size*.5;
  float b=max(1.,band);
  // The rim bends along a corner at least as round as the band is wide: a sharper corner would turn the light's way
  // in by 90 degrees at the corner's diagonal, a visible wedge (a seam) in the bent picture.
  float r=min(max(radius,b),min(size.x,size.y)*.5);
  vec2 q=abs(c)-(size*.5-r);
  vec2 n;float inside;
  vec2 sg=vec2(c.x<0.?-1.:1.,c.y<0.?-1.:1.);
  if(q.x>0.&&q.y>0.){float l=max(length(q),1e-4);n=q/l*sg;inside=r-length(q);}
  else if(q.x>q.y){n=vec2(sg.x,0.);inside=r-q.x;}
  else{n=vec2(0.,sg.y);inside=r-q.y;}
  // (outside the pane, in the canvas's overscan margin, which the pane's clip hides, the backdrop is only magnified:
  // no rim there, so a frame the compositor scrolls ahead of the page shows the picture, never a second rim)
  float ov=inside<-1.?1.:0.;
  float t=inside>=b||ov>0.?0.:1.-clamp(inside,0.,b)/b;
  // (edge slope at most 2 x 0.36: the rim compresses the picture, never folds it; LENS_FOLD in lib/liquidGlass.ts)
  float bend=t*t*min(depth,b*0.36);
  // The magnifier (a detective's glass): the whole pane reads from nearer its middle by 1/zoom, easing towards the rim
  // (barrel), so the backdrop is zoomed in the middle and its lines bow outwards at the edges and corners. The bend is
  // the same under the words as around them (the pane's one even smoke keeps the words readable, lib/glassSmoke.ts).
  // (rho from the half-diagonal: the same in every direction; the ease at most zoom-1, so it never reads outwards)
  float R=max(length(size*.5),1.);
  float rho2=min(dot(c,c)/(R*R),1.);
  float bz=clamp(barrel,0.,max(zoom-1.,0.));
  vec2 z=zoom>1.?c*((1.+bz*rho2)/zoom-1.):vec2(0.);
  vec2 u=c/(size*.5);
  vec2 d=-n*bend-u*mag+z;
  // The whole shift held softly under maxShift (S*tanh(|d|/S): smooth, no kink ring; GLSL ES 1.0 has no tanh).
  float S=max(maxShift,1.);
  float L=length(d);
  if(L>1e-3){float e2=exp(2.*min(L/S,10.));d*=S*((e2-1.)/(e2+1.))/L;}
  vec2 o=rect.xy+p;
  // The fringe: only in the outer min(band,10) px, 1 at the edge easing to 0 inwards; a fixed split along the normal.
  float fb=min(b,10.);
  float rw=inside>=fb||ov>0.?0.:1.-clamp(inside,0.,fb)/fb;
  rw*=rw;
  vec2 fo=n*(fringe*.5)*rw;
  vec3 col=vec3(texture2D(tex,(o+d-fo)/view).r,texture2D(tex,(o+d)/view).g,texture2D(tex,(o+d+fo)/view).b);
  float f=dot(n,vec2(-.62,-.78));
  float s=t*t*t*(f>0.?f:-f*.35);
  col=mix(col,vec3(1.),clamp(s*spec,0.,1.));
  float y=dot(col,vec3(.2126,.7152,.0722));
  col=clamp(mix(vec3(y),col,sat)*bright,0.,1.);
  gl_FragColor=vec4(col,1.);
}`;

export interface LensDraw {
  /** the surface's box in window px */
  x: number;
  y: number;
  w: number;
  h: number;
  /** the part of the window its canvas covers (the box and an overscan margin round it); default the box */
  area?: { x: number; y: number; w: number; h: number };
  radius: number;
  band: number;
  depth: number;
  mag: number;
  /** the magnifier: zoom at the middle (1: none) and its ease towards the rim (barrel) */
  zoom?: number;
  barrel?: number;
  /** the colours' total split at the very rim, px (0..2), fading to 0 within its outer 10 px */
  fringe: number;
  /** the most the lens moves the picture anywhere, px (a soft cap; default SHIFT_MAX, 48) */
  maxShift?: number;
  spec: number;
  /** the surface's CSS tail: saturate() and brightness() */
  sat: number;
  bright: number;
}

/** saturate() and brightness() of a CSS filter list (the rest is left out: the tails use only these two). */
export function tailOf(css: string): { sat: number; bright: number } {
  let sat = 1;
  let bright = 1;
  for (const m of css.matchAll(/(saturate|brightness)\(\s*([\d.]+)(%?)\s*\)/g)) {
    const v = Number(m[2]) / (m[3] ? 100 : 1);
    if (m[1] === "saturate") sat *= v;
    else bright *= v;
  }
  return { sat, bright };
}

/** WebGL drawn by the CPU, not a GPU (the renderer's own name says so where the browser tells it). */
export function software(gl: WebGLRenderingContext): boolean {
  try {
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
  } catch {
    return false;
  }
}

/** Past this (ms) for three 1024 px draws, the "GPU" is the CPU: the lens stays off (lib/mirrorGlass.ts). */
export const SLOW_GPU_MS = 12;

export class LensGL {
  private gl: WebGLRenderingContext;
  private off: OffscreenCanvas | HTMLCanvasElement;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private tex: WebGLTexture | null;
  private view = { w: 1, h: 1 };
  ready = false;

  private constructor(off: OffscreenCanvas | HTMLCanvasElement, gl: WebGLRenderingContext) {
    this.off = off;
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("link");
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const n of ["tex", "view", "rect", "area", "radius", "band", "depth", "mag", "zoom", "barrel", "fringe", "maxShift", "spec", "sat", "bright"]) this.u[n] = gl.getUniformLocation(prog, n);
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ] as const)
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.uniform1i(this.u.tex!, 0);
  }

  /** The shared renderer, or null where WebGL is missing (the surfaces then keep their CSS glass). */
  static make(doc: Document = document): LensGL | null {
    const attrs: WebGLContextAttributes = { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: "low-power" };
    // An offscreen canvas hands each surface its picture without a copy; Safari 16.4 to 16.7 has one without WebGL,
    // so a plain canvas is the second try (its picture is copied once by the GPU).
    for (const make of [() => (typeof OffscreenCanvas === "function" ? new OffscreenCanvas(16, 16) : null), () => doc.createElement("canvas")]) {
      try {
        const off = make();
        const gl = off?.getContext("webgl", attrs) as WebGLRenderingContext | null | undefined;
        if (off && gl && software(gl)) {
          // WebGL drawn by the CPU (SwiftShader, llvmpipe: a machine without a GPU, a test runner, a VM) would cost more
          // than the lens shows: no lens, the glass keeps its own (Chromium's backdrop-filter lens, or its tint).
          gl.getExtension("WEBGL_lose_context")?.loseContext();
          return null;
        }
        if (off && gl) {
          const lens = new LensGL(off, gl);
          // A browser that hides its renderer's name (WebKit says "Apple GPU" everywhere) is timed instead: a GPU
          // draws a large pane in well under a millisecond, the CPU takes many.
          if (lens.bench() > SLOW_GPU_MS) {
            lens.dispose();
            return null;
          }
          return lens;
        }
      } catch {
        /* the next way, or none */
      }
    }
    return null;
  }

  /** How long (ms) drawing a large pane three times takes here, to the last pixel. */
  bench(): number {
    const gl = this.gl;
    const pic = typeof document !== "undefined" ? document.createElement("canvas") : null;
    if (!pic) return 0;
    pic.width = pic.height = 4;
    this.setBackdrop(pic, { w: 1024, h: 1024 });
    this.off.width = this.off.height = 1024;
    gl.viewport(0, 0, 1024, 1024);
    gl.uniform4f(this.u.rect!, 0, 0, 1024, 1024);
    gl.uniform4f(this.u.area!, 0, 0, 1024, 1024);
    for (const n of ["radius", "band", "depth", "mag", "fringe", "maxShift", "spec", "sat", "bright"]) gl.uniform1f(this.u[n]!, 20);
    const px = new Uint8Array(4);
    // (one draw first, waited for: the shader is built on its first use, which says nothing about drawing)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const t0 = performance.now();
    for (let i = 0; i < 3; i++) gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const ms = performance.now() - t0;
    this.ready = false;
    this.off.width = this.off.height = 16;
    return ms;
  }

  /** The surface's canvas takes the picture without a copy (an offscreen canvas that can hand it over). */
  get transfers(): boolean {
    return typeof (this.off as OffscreenCanvas).transferToImageBitmap === "function";
  }

  /** Gives the GPU context back at once (WebKit keeps only a few; one left to the collector could push out another). */
  dispose(): void {
    const gl = this.gl;
    this.ready = false;
    try {
      gl.deleteTexture(this.tex);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      /* already gone */
    }
    this.off.width = 1;
    this.off.height = 1;
  }

  /** The backdrop to bend: a picture of the window (`view`, in window px). */
  setBackdrop(picture: TexImageSource, view: { w: number; h: number }): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    this.view = view;
    gl.uniform2f(this.u.view!, view.w, view.h);
    this.ready = true;
  }

  /** Draws one surface into its canvas (whose size, in canvas px, is already set): the shared canvas takes the
   * surface's size, and the surface's canvas takes the picture without a copy (ImageBitmapRenderingContext), or with
   * one GPU copy where that is missing. */
  draw(target: HTMLCanvasElement, s: LensDraw, sink: ImageBitmapRenderingContext | CanvasRenderingContext2D): void {
    if (!this.ready) return;
    const gl = this.gl;
    const w = target.width;
    const h = target.height;
    if (this.off.width !== w || this.off.height !== h) {
      this.off.width = w;
      this.off.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.uniform4f(this.u.rect!, s.x, s.y, s.w, s.h);
    const a = s.area ?? s;
    gl.uniform4f(this.u.area!, a.x, a.y, a.w, a.h);
    gl.uniform1f(this.u.radius!, s.radius);
    gl.uniform1f(this.u.band!, s.band);
    gl.uniform1f(this.u.depth!, s.depth);
    gl.uniform1f(this.u.mag!, s.mag);
    gl.uniform1f(this.u.zoom!, s.zoom ?? 1);
    gl.uniform1f(this.u.barrel!, s.barrel ?? 0);
    gl.uniform1f(this.u.fringe!, Math.max(0, Math.min(2, s.fringe)));
    gl.uniform1f(this.u.maxShift!, s.maxShift ?? SHIFT_MAX);
    gl.uniform1f(this.u.spec!, s.spec);
    gl.uniform1f(this.u.sat!, s.sat);
    gl.uniform1f(this.u.bright!, s.bright);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if ("transferFromImageBitmap" in sink && this.transfers) sink.transferFromImageBitmap((this.off as OffscreenCanvas).transferToImageBitmap());
    else (sink as CanvasRenderingContext2D).drawImage(this.off as CanvasImageSource, 0, 0);
  }

  lost(): boolean {
    return this.gl.isContextLost();
  }
}
