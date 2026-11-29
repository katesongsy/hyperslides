import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import {
  assertProjectIdentity,
  isSupportedImagePath,
  type ResolvedProjectSnapshot,
  type ResolvedSlideElement,
} from "@hyperslides/core";
import { resolveExistingInside } from "@hyperslides/core/node";
import {
  loadAnimationRuntimeAssets,
  type AnimationRuntimeAssets,
} from "./runtime-assets.js";

const CSS_PIXELS_PER_INCH = 96;
const CSS_PIXELS_PER_POINT = CSS_PIXELS_PER_INCH / 72;
type ResolvedSlide = ResolvedProjectSnapshot["slides"][number];
type ResolvedAnimation = ResolvedSlide["animations"][number];

export interface HtmlVerification {
  byteLength: number;
  selfContained: true;
  embeddedImageCount: number;
  animationRuntime: "hyperframes" | "none";
}

export interface ExportResult {
  outputFile: string;
  slideCount: number;
  elementCount: number;
  verification: HtmlVerification;
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character]!,
  );
}

function cssString(value: string): string {
  return `'${value
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/[\n\r\f]/g, " ")
    .replace(/</g, "\\3c ")}'`;
}

function scriptData(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function inlineScript(value: string): string {
  return value.replace(/<\/script/gi, "<\\/script");
}

function styleAttribute(value: string): string {
  return escapeHtml(value);
}

function px(value: number): string {
  return `${Number((value * CSS_PIXELS_PER_INCH).toFixed(4))}px`;
}

function pt(value: number): string {
  return `${Number((value * CSS_PIXELS_PER_POINT).toFixed(4))}px`;
}

function transform(rotation: number): string {
  return rotation ? `transform:rotate(${rotation}deg);` : "";
}

function elementFrame(element: ResolvedSlideElement): string {
  return `left:${px(element.x)};top:${px(element.y)};width:${px(element.w)};height:${px(element.h)};opacity:${element.opacity};${transform(element.rotation)}`;
}

function renderElement(
  element: ResolvedSlideElement,
  imageData: ReadonlyMap<string, string>,
): string {
  const identity = `data-element-id="${escapeHtml(element.id)}"`;
  const frame = elementFrame(element);
  if (element.type === "text") {
    const style = element.style;
    const vertical =
      style.verticalAlign === "bottom"
        ? "flex-end"
        : style.verticalAlign === "middle"
          ? "center"
          : "flex-start";
    const inlineStyle = `${frame}font-family:${cssString(style.fontFamily)};font-size:${pt(style.fontSize)};color:#${style.color};font-weight:${style.bold ? 700 : 400};font-style:${style.italic ? "italic" : "normal"};text-align:${style.align};justify-content:${vertical};padding:${pt(style.margin)};`;
    return `<div class="element text-element" ${identity}${element.decorative ? ' aria-hidden="true"' : ""} style="${styleAttribute(inlineStyle)}">${escapeHtml(element.text)}</div>`;
  }
  if (element.type === "image") {
    const src = imageData.get(element.src);
    if (!src) throw new Error(`Export asset was not resolved: ${element.src}`);
    const fit = element.fit === "stretch" ? "fill" : element.fit;
    return `<img class="element image-element" ${identity} src="${src}" alt="${escapeHtml(element.decorative ? "" : (element.alt ?? ""))}"${element.decorative ? ' aria-hidden="true"' : ""} style="${styleAttribute(`${frame}object-fit:${fit};`)}">`;
  }
  if (element.shape === "line") {
    return `<svg class="element line-element" ${identity} aria-hidden="true" focusable="false" viewBox="0 0 100 100" preserveAspectRatio="none" style="${styleAttribute(frame)}"><line x1="0" y1="0" x2="100" y2="100" stroke="#${element.line.color}" stroke-width="${Number((element.line.width * CSS_PIXELS_PER_POINT).toFixed(4))}" vector-effect="non-scaling-stroke"></line></svg>`;
  }
  const radius =
    element.shape === "ellipse"
      ? "50%"
      : element.shape === "rounded-rectangle"
        ? "12px"
        : "0";
  const fill = element.fill ? `#${element.fill}` : "transparent";
  return `<div class="element shape-element" ${identity} aria-hidden="true" style="${styleAttribute(`${frame}background:${fill};border:${pt(element.line.width)} solid #${element.line.color};border-radius:${radius};`)}"></div>`;
}

function assertSafeSvg(svg: string, source: string): void {
  const activeMarkup =
    /<(?:script|foreignObject|iframe|object|embed|audio|video)\b/i;
  const eventHandler = /\son[a-z]+\s*=/i;
  const externalReference =
    /(?:href|xlink:href)\s*=\s*["']\s*(?!#|data:)[^"']+/i;
  const externalCss = /(?:@import|url\(\s*["']?(?!#|data:))/i;
  const entity = /<!DOCTYPE|<!ENTITY/i;
  if (
    activeMarkup.test(svg) ||
    eventHandler.test(svg) ||
    externalReference.test(svg) ||
    externalCss.test(svg) ||
    entity.test(svg)
  )
    throw new Error(
      `Unsafe SVG asset: ${source}. SVG exports cannot contain active content or external references.`,
    );
}

function imageMime(path: string): string {
  switch (extname(path).toLowerCase()) {
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".svg":
      return "image/svg+xml";
    default:
      throw new Error(
        `Unsupported image format: ${path}. Supported formats are PNG, JPEG, and SVG.`,
      );
  }
}

async function resolveImageData(
  project: ResolvedProjectSnapshot,
): Promise<Map<string, string>> {
  const images = new Map<string, string>();
  for (const slide of project.slides) {
    for (const element of slide.elements) {
      if (element.type !== "image" || images.has(element.src)) continue;
      if (!isSupportedImagePath(element.src)) imageMime(element.src);
      const file = await resolveExistingInside(project.root, element.src);
      const info = await stat(file);
      if (!info.isFile())
        throw new Error(`Export asset is not a regular file: ${element.src}`);
      const bytes = await readFile(file);
      const mime = imageMime(element.src);
      if (mime === "image/svg+xml")
        assertSafeSvg(bytes.toString("utf8"), element.src);
      images.set(
        element.src,
        `data:${mime};base64,${bytes.toString("base64")}`,
      );
    }
  }
  return images;
}

function sharedSlideCss(widthPx: number, heightPx: number): string {
  return `
.slide{position:relative;width:${widthPx}px;height:${heightPx}px;overflow:hidden}
.element{position:absolute;margin:0;transform-origin:center;box-sizing:border-box}
.text-element{display:flex;flex-direction:column;white-space:pre-wrap;overflow:hidden;line-height:1.2;overflow-wrap:anywhere}
.image-element{display:block}.shape-element{display:block}.line-element{overflow:visible}`;
}

function renderStaticSlides(
  project: ResolvedProjectSnapshot,
  imageData: ReadonlyMap<string, string>,
): string {
  return project.slides
    .map(
      (slide, index) =>
        `<section class="slide" role="region" aria-roledescription="slide" aria-label="Slide ${index + 1} of ${project.slides.length}: ${escapeHtml(slide.name)}" aria-hidden="${index === 0 ? "false" : "true"}"${index === 0 ? ' aria-current="true"' : " hidden"} style="background:#${slide.background.color};">${slide.elements.map((element) => renderElement(element, imageData)).join("")}</section>`,
    )
    .join("");
}

function cueGroups(slide: ResolvedSlide): ResolvedAnimation[][] {
  const groups = new Map<number, ResolvedAnimation[]>();
  for (const animation of slide.animations) {
    const group = groups.get(animation.cue) ?? [];
    group.push(animation);
    groups.set(animation.cue, group);
  }
  return [...groups.entries()]
    .sort(([left], [right]) => left - right)
    .map(([, animations]) => animations);
}

function animationVars(
  animation: ResolvedAnimation,
  opacity: number,
): { from: Record<string, number>; to: Record<string, number | string> } {
  const to: Record<string, number | string> = {
    opacity,
    x: 0,
    y: 0,
    scale: 1,
    duration: animation.duration,
    ease: animation.ease === "none" ? "none" : animation.ease,
  };
  switch (animation.effect) {
    case "fade-in":
      return { from: { opacity: 0 }, to };
    case "fade-up":
      return { from: { opacity: 0, y: 32 }, to };
    case "fade-down":
      return { from: { opacity: 0, y: -32 }, to };
    case "slide-left":
      return { from: { opacity: 0, x: 64 }, to };
    case "slide-right":
      return { from: { opacity: 0, x: -64 }, to };
    case "scale-in":
      return { from: { opacity: 0, scale: 0.88 }, to };
  }
}

function animationProgram(slide: ResolvedSlide): {
  code: string;
  cues: number[];
} {
  let cursor = 0;
  const lines = [
    `const root=document.querySelector(${scriptData(`[data-composition-id="${slide.id}"]`)});`,
    `const nodes=new Map(Array.from(root.querySelectorAll("[data-element-id]")).map(node=>[node.getAttribute("data-element-id"),node]));`,
    `const tl=gsap.timeline({paused:true});`,
  ];
  const elements = new Map(
    slide.elements.map((element) => [element.id, element]),
  );
  const cues: number[] = [];
  for (const group of cueGroups(slide)) {
    for (const animation of group) {
      const element = elements.get(animation.target);
      if (!element) continue;
      cursor += animation.delay;
      const vars = animationVars(animation, element.opacity);
      lines.push(
        `tl.fromTo(nodes.get(${scriptData(animation.target)}),${scriptData(vars.from)},${scriptData(vars.to)},${cursor});`,
      );
      cursor += animation.duration;
    }
    cues.push(Number(cursor.toFixed(6)));
    lines.push(`tl.addPause(${cursor});`);
  }
  if (cursor === 0) {
    cursor = 0.001;
    lines.push(`tl.to({}, {duration:${cursor}});`);
  }
  lines.push(
    `window.__timelines=Object.freeze({[${scriptData(slide.id)}]:tl});`,
  );
  return { code: lines.join("\n"), cues };
}

function renderComposition(
  slide: ResolvedSlide,
  widthPx: number,
  heightPx: number,
  imageData: ReadonlyMap<string, string>,
  core: string,
  gsap: string,
): { html: string; cues: number[] } {
  const program = animationProgram(slide);
  const content = slide.elements
    .map((element) => renderElement(element, imageData))
    .join("");
  return {
    cues: program.cues,
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none';"><script>${inlineScript(core)}</script><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#${slide.background.color}}${sharedSlideCss(widthPx, heightPx)}</style></head><body><section class="slide" data-composition-id="${escapeHtml(slide.id)}" data-width="${widthPx}" data-height="${heightPx}" aria-label="${escapeHtml(slide.name)}" style="background:#${slide.background.color};">${content}</section><script>${inlineScript(gsap)}</script><script>${inlineScript(program.code)}</script></body></html>`,
  };
}

function renderStaticDocument(
  project: ResolvedProjectSnapshot,
  imageData: ReadonlyMap<string, string>,
): string {
  const width = project.manifest.layout.width;
  const height = project.manifest.layout.height;
  const widthPx = width * CSS_PIXELS_PER_INCH;
  const heightPx = height * CSS_PIXELS_PER_INCH;
  const slides = renderStaticSlides(project, imageData);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline';"><title>${escapeHtml(project.manifest.title)}</title><style>
:root{color-scheme:dark;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#111;--accent:#${project.manifest.theme.colors.accent}}*{box-sizing:border-box}html,body{width:100%;height:100%;margin:0;overflow:hidden}body{display:grid;grid-template-rows:minmax(0,1fr) auto;background:#111;color:#fff}.stage{min-width:0;min-height:0;display:grid;place-items:center;padding:1rem;overflow:hidden;touch-action:pan-y}.deck-frame{position:relative;overflow:hidden;box-shadow:0 16px 48px #0009;background:#000}.deck{position:absolute;left:0;top:0;width:${widthPx}px;height:${heightPx}px;transform-origin:top left;background:#000}${sharedSlideCss(widthPx, heightPx)}.slide{position:absolute;inset:0}.slide[hidden]{display:none}.controls{display:flex;align-items:center;justify-content:center;gap:.65rem;min-height:4.25rem;padding:.65rem max(.75rem,env(safe-area-inset-right)) max(.65rem,env(safe-area-inset-bottom)) max(.75rem,env(safe-area-inset-left));background:#191919;border-top:1px solid #ffffff22}button{min-width:3rem;min-height:2.75rem;padding:.6rem .9rem;border:1px solid #ffffff38;border-radius:.65rem;background:#2b2b2b;color:#fff;font:600 1rem/1 system-ui;cursor:pointer;touch-action:manipulation}button:hover{background:#383838}button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}button:disabled{opacity:.4;cursor:not-allowed}.counter{min-width:6rem;text-align:center;font-variant-numeric:tabular-nums}@media(max-width:480px){.controls{gap:.4rem}.button-label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}button{padding:.6rem;min-width:3.25rem}}@media print{@page{size:${width}in ${height}in;margin:0}html,body{height:auto;overflow:visible;background:#fff}body{display:block}.stage{display:block;padding:0;overflow:visible}.controls{display:none!important}.deck-frame{width:auto!important;height:auto!important;overflow:visible;box-shadow:none}.deck{position:static;transform:none!important;width:${width}in;height:auto}.slide,.slide[hidden]{display:block!important;position:relative;width:${width}in;height:${height}in;break-after:page;page-break-after:always}}
</style></head><body><main class="stage" aria-label="${escapeHtml(project.manifest.title)} slideshow"><div class="deck-frame"><div class="deck">${slides}</div></div></main>${controls(project.slides.length, false)}<script>${staticController(widthPx, heightPx)}</script></body></html>`;
}

function controls(count: number, animated: boolean): string {
  return `<nav class="controls" aria-label="Slideshow controls"><button type="button" data-action="previous" aria-label="Previous cue or slide">← <span class="button-label">Previous</span></button><span class="counter" aria-live="polite" aria-atomic="true">1 / ${count}</span>${animated ? '<button type="button" data-action="toggle" aria-label="Play animation">▶ <span class="button-label">Play</span></button>' : ""}<button type="button" data-action="next" aria-label="Next cue or slide"><span class="button-label">Next</span> →</button><button type="button" data-action="fullscreen" aria-label="Enter fullscreen">⛶ <span class="button-label">Fullscreen</span></button></nav>`;
}

function staticController(widthPx: number, heightPx: number): string {
  return inlineScript(
    `(()=>{"use strict";const slides=Array.from(document.querySelectorAll(".slide"));const frame=document.querySelector(".deck-frame");const deck=document.querySelector(".deck");const stage=document.querySelector(".stage");const previous=document.querySelector('[data-action="previous"]');const next=document.querySelector('[data-action="next"]');const fullscreen=document.querySelector('[data-action="fullscreen"]');const counter=document.querySelector(".counter");const width=${widthPx};const height=${heightPx};let current=0;let touchStart=null;function fit(){const style=getComputedStyle(stage);const availableWidth=Math.max(0,stage.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight));const availableHeight=Math.max(0,stage.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom));const scale=Math.max(0,Math.min(availableWidth/width,availableHeight/height));frame.style.width=(width*scale)+"px";frame.style.height=(height*scale)+"px";deck.style.transform="scale("+scale+")";}function show(index){current=Math.max(0,Math.min(slides.length-1,index));slides.forEach((slide,i)=>{const active=i===current;slide.hidden=!active;slide.setAttribute("aria-hidden",String(!active));if(active)slide.setAttribute("aria-current","true");else slide.removeAttribute("aria-current");});counter.textContent=(current+1)+" / "+slides.length;previous.disabled=current===0;next.disabled=current===slides.length-1;}function onKey(event){if(event.altKey||event.ctrlKey||event.metaKey)return;if(event.target instanceof Element&&event.target.closest("button,a,input,select,textarea,[contenteditable]"))return;let target=null;if(["ArrowLeft","ArrowUp","PageUp"].includes(event.key))target=current-1;else if(["ArrowRight","ArrowDown","PageDown"].includes(event.key))target=current+1;else if(event.key==="Home")target=0;else if(event.key==="End")target=slides.length-1;if(target!==null){event.preventDefault();show(target);}}previous.addEventListener("click",()=>show(current-1));next.addEventListener("click",()=>show(current+1));fullscreen.addEventListener("click",async()=>{try{if(!document.fullscreenElement)await document.documentElement.requestFullscreen();else await document.exitFullscreen();}catch{fullscreen.title="Fullscreen is unavailable in this browser";}});document.addEventListener("fullscreenchange",()=>{const active=!!document.fullscreenElement;fullscreen.setAttribute("aria-label",active?"Exit fullscreen":"Enter fullscreen");});stage.addEventListener("pointerdown",event=>{if(event.pointerType==="touch")touchStart={x:event.clientX,y:event.clientY};});stage.addEventListener("pointerup",event=>{if(!touchStart||event.pointerType!=="touch")return;const dx=event.clientX-touchStart.x;const dy=event.clientY-touchStart.y;touchStart=null;if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy))show(current+(dx<0?1:-1));});window.addEventListener("keydown",onKey);window.addEventListener("resize",fit);if("ResizeObserver" in window)new ResizeObserver(fit).observe(stage);show(0);fit();})();`,
  );
}

function animatedController(
  compositions: readonly { html: string; cues: readonly number[] }[],
): string {
  return inlineScript(
    `(()=>{"use strict";const compositions=${scriptData(compositions)};const player=document.querySelector("hyperframes-player");const stage=document.querySelector(".stage");const previous=document.querySelector('[data-action="previous"]');const next=document.querySelector('[data-action="next"]');const toggle=document.querySelector('[data-action="toggle"]');const fullscreen=document.querySelector('[data-action="fullscreen"]');const counter=document.querySelector(".counter");let current=0;let cue=-1;let settled=true;let playing=false;let loading=false;let generation=0;let touchStart=null;const reduceMotion=matchMedia("(prefers-reduced-motion: reduce)").matches;function update(){const cues=compositions[current].cues;counter.textContent=(current+1)+" / "+compositions.length+(cues.length?" · "+Math.max(0,cue+1)+" / "+cues.length:"");previous.disabled=loading||(current===0&&cue<0);next.disabled=loading||(current===compositions.length-1&&cue>=cues.length-1&&settled);toggle.disabled=loading||cues.length===0;toggle.setAttribute("aria-label",playing?"Pause animation":"Play animation");toggle.firstChild.textContent=playing?"❚❚ ":"▶ ";}function monitor(token){if(token!==generation||!playing)return;const target=compositions[current].cues[cue];if(target!==undefined&&player.currentTime>=target-.01){player.pause();playing=false;settled=true;update();return;}requestAnimationFrame(()=>monitor(token));}function playCue(){const cues=compositions[current].cues;if(!cues.length)return;if(cue<0)cue=0;settled=false;playing=true;player.play();update();monitor(generation);}function togglePlay(){if(!compositions[current].cues.length)return;if(playing){player.pause();playing=false;settled=false;update();return;}if(cue>=compositions[current].cues.length-1&&settled){player.seek(0);cue=0;}playCue();}function load(index,atEnd=false){current=Math.max(0,Math.min(compositions.length-1,index));const token=++generation;const settleEnd=atEnd||reduceMotion;loading=true;playing=false;settled=true;cue=settleEnd?compositions[current].cues.length-1:-1;update();const ready=()=>{if(token!==generation)return;loading=false;const initialTime=settleEnd&&cue>=0?compositions[current].cues[cue]:0;player.seek(initialTime);update();};player.addEventListener("ready",ready,{once:true});player.iframeElement.srcdoc=compositions[current].html;}function advance(){if(loading)return;const cues=compositions[current].cues;if(playing||!settled){playCue();return;}if(cue+1<cues.length){cue+=1;playCue();return;}if(current+1<compositions.length)load(current+1);}function reverse(){if(loading)return;if(playing)player.pause();playing=false;const cues=compositions[current].cues;if(cue>=0){cue-=1;player.seek(cue>=0?cues[cue]:0);settled=true;update();return;}if(current>0)load(current-1,true);}function onKey(event){if(event.altKey||event.ctrlKey||event.metaKey)return;if(event.target instanceof Element&&event.target.closest("button,a,input,select,textarea,[contenteditable]"))return;let handled=true;if(event.key===" ")togglePlay();else if(["ArrowRight","ArrowDown","PageDown"].includes(event.key))advance();else if(["ArrowLeft","ArrowUp","PageUp"].includes(event.key))reverse();else if(event.key==="Home")load(0);else if(event.key==="End")load(compositions.length-1,true);else handled=false;if(handled)event.preventDefault();}previous.addEventListener("click",reverse);next.addEventListener("click",advance);toggle.addEventListener("click",togglePlay);player.addEventListener("play",()=>{const cues=compositions[current].cues;if(cue<0&&cues.length)cue=0;playing=true;settled=false;update();monitor(generation);});player.addEventListener("pause",()=>{playing=false;update();});player.addEventListener("ended",()=>{playing=false;settled=true;update();});fullscreen.addEventListener("click",async()=>{try{if(!document.fullscreenElement)await document.documentElement.requestFullscreen();else await document.exitFullscreen();}catch{fullscreen.title="Fullscreen is unavailable in this browser";}});document.addEventListener("fullscreenchange",()=>{const active=!!document.fullscreenElement;fullscreen.setAttribute("aria-label",active?"Exit fullscreen":"Enter fullscreen");});stage.addEventListener("pointerdown",event=>{if(event.pointerType==="touch")touchStart={x:event.clientX,y:event.clientY};});stage.addEventListener("pointerup",event=>{if(!touchStart||event.pointerType!=="touch")return;const dx=event.clientX-touchStart.x;const dy=event.clientY-touchStart.y;touchStart=null;if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy))(dx<0?advance:reverse)();});window.addEventListener("keydown",onKey);load(0);})();`,
  );
}

function renderAnimatedDocument(
  project: ResolvedProjectSnapshot,
  imageData: ReadonlyMap<string, string>,
  assets: AnimationRuntimeAssets,
): string {
  const width = project.manifest.layout.width;
  const height = project.manifest.layout.height;
  const widthPx = width * CSS_PIXELS_PER_INCH;
  const heightPx = height * CSS_PIXELS_PER_INCH;
  const compositions = project.slides.map((slide) =>
    renderComposition(
      slide,
      widthPx,
      heightPx,
      imageData,
      assets.core,
      assets.gsap,
    ),
  );
  const printSlides = renderStaticSlides(project, imageData);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-src 'self' data: blob:;"><title>${escapeHtml(project.manifest.title)}</title><style>:root{color-scheme:dark;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#111;--accent:#${project.manifest.theme.colors.accent}}*{box-sizing:border-box}html,body{width:100%;height:100%;margin:0;overflow:hidden}body{display:grid;grid-template-rows:minmax(0,1fr) auto;background:#111;color:#fff}.stage{min-width:0;min-height:0;display:grid;place-items:center;padding:1rem;overflow:hidden;touch-action:pan-y}hyperframes-player{display:block;width:100%;height:100%;min-width:0;min-height:0}.print-deck{display:none}.controls{display:flex;align-items:center;justify-content:center;gap:.65rem;min-height:4.25rem;padding:.65rem max(.75rem,env(safe-area-inset-right)) max(.65rem,env(safe-area-inset-bottom)) max(.75rem,env(safe-area-inset-left));background:#191919;border-top:1px solid #ffffff22}button{min-width:3rem;min-height:2.75rem;padding:.6rem .9rem;border:1px solid #ffffff38;border-radius:.65rem;background:#2b2b2b;color:#fff;font:600 1rem/1 system-ui;cursor:pointer;touch-action:manipulation}button:hover{background:#383838}button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}button:disabled{opacity:.4;cursor:not-allowed}.counter{min-width:8rem;text-align:center;font-variant-numeric:tabular-nums}@media(max-width:480px){.controls{gap:.4rem}.button-label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}button{padding:.6rem;min-width:3.25rem}}@media print{@page{size:${width}in ${height}in;margin:0}html,body{height:auto;overflow:visible;background:#fff}body{display:block}.stage,.controls{display:none!important}.print-deck{display:block}.print-deck .slide,.print-deck .slide[hidden]{display:block!important;position:relative;width:${width}in;height:${height}in;break-after:page;page-break-after:always}${sharedSlideCss(widthPx, heightPx)}}</style></head><body><main class="stage" aria-label="${escapeHtml(project.manifest.title)} animated slideshow"><hyperframes-player interactive width="${widthPx}" height="${heightPx}" aria-label="Animated slide"></hyperframes-player></main><div class="print-deck" aria-hidden="true">${printSlides}</div>${controls(project.slides.length, true)}<script>${inlineScript(assets.player)}</script><script>${animatedController(compositions)}</script></body></html>`;
}

export async function exportProject(
  project: ResolvedProjectSnapshot,
  outputFile: string,
): Promise<ExportResult> {
  assertProjectIdentity(project);
  const absolute = resolve(outputFile);
  if (extname(absolute).toLowerCase() !== ".html")
    throw new Error(
      `HTML export output must use the .html extension: ${absolute}`,
    );
  const imageData = await resolveImageData(project);
  const animated = project.slides.some((slide) => slide.animations.length > 0);
  const html = animated
    ? renderAnimatedDocument(
        project,
        imageData,
        await loadAnimationRuntimeAssets(),
      )
    : renderStaticDocument(project, imageData);
  const bytes = Buffer.byteLength(html, "utf8");
  await mkdir(dirname(absolute), { recursive: true });
  const temporary = `${absolute}.${process.pid}.${randomUUID()}.tmp.html`;
  try {
    await writeFile(temporary, html, "utf8");
    await rename(temporary, absolute);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
  return {
    outputFile: absolute,
    slideCount: project.slides.length,
    elementCount: project.slides.reduce(
      (count, slide) => count + slide.elements.length,
      0,
    ),
    verification: {
      byteLength: bytes,
      selfContained: true,
      embeddedImageCount: imageData.size,
      animationRuntime: animated ? "hyperframes" : "none",
    },
  };
}
