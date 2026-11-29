import { mkdtemp, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { parseVariableOverrides, resolveProject } from "@hyperslides/core";
import { loadProject } from "@hyperslides/core/node";
import { exportProject } from "./export.js";

async function exportedFixture() {
  const root = await mkdtemp(join(tmpdir(), "hyperslides-html-"));
  await mkdir(join(root, "slides"));
  await mkdir(join(root, "assets"));
  const pixel = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const overridePixel = Buffer.concat([pixel, Buffer.from("override-asset")]);
  await writeFile(join(root, "assets/pixel.png"), pixel);
  await writeFile(join(root, "assets/override.png"), overridePixel);
  await writeFile(
    join(root, "hyperslides.json"),
    JSON.stringify({
      schemaVersion: 2,
      id: "deck",
      title: "Deck",
      layout: { width: 10, height: 5.625 },
      theme: {
        fonts: { heading: "Aptos", body: "Aptos" },
        colors: {
          background: "FFFFFF",
          surface: "F7F7F7",
          text: "111111",
          mutedText: "666666",
          accent: "6655DD",
        },
      },
      variables: {
        headline: { type: "string", default: "Editable" },
        brand: { type: "color", default: "6655DD" },
        photo: { type: "asset", default: "assets/pixel.png" },
        bodyFont: { type: "string", default: "Aptos" },
        strokeWidth: { type: "number", default: 2 },
      },
      slides: [
        { id: "one", source: "slides/one.json" },
        { id: "two", source: "slides/two.json" },
      ],
    }),
  );
  await writeFile(
    join(root, "slides/one.json"),
    JSON.stringify({
      schemaVersion: 2,
      id: "one",
      name: "One",
      background: { color: { role: "surface" } },
      elements: [
        {
          id: "title",
          type: "text",
          x: 1,
          y: 0.5,
          w: 5,
          h: 1,
          text: { variable: "headline" },
          opacity: 0.5,
          decorative: true,
          style: {
            fontFamily: { variable: "bodyFont" },
            color: { role: "text" },
          },
        },
        {
          id: "box",
          type: "shape",
          shape: "rounded-rectangle",
          x: 1,
          y: 2,
          w: 2,
          h: 1,
          fill: { variable: "brand" },
          line: { color: "111111", width: 1 },
          opacity: 0.5,
          decorative: true,
        },
        {
          id: "line",
          type: "shape",
          shape: "line",
          x: 4,
          y: 2,
          w: 2,
          h: 0.1,
          line: { color: "111111", width: { variable: "strokeWidth" } },
          opacity: 0.5,
          decorative: true,
        },
        {
          id: "image",
          type: "image",
          x: 7,
          y: 1,
          w: 1,
          h: 1,
          src: { variable: "photo" },
          alt: "Pixel",
          opacity: 0.5,
        },
      ],
    }),
  );
  await writeFile(
    join(root, "slides/two.json"),
    JSON.stringify({
      schemaVersion: 2,
      id: "two",
      name: "Two",
      background: { color: "FFFFFF" },
      elements: [],
    }),
  );
  const file = join(root, "deck.html");
  const project = await loadProject(root);
  const result = await exportProject(resolveProject(project), file);
  return { root, file, result, project, pixel, overridePixel };
}

function embeddedCompositions(
  html: string,
): { html: string; cues: number[] }[] {
  const startMarker = "const compositions=";
  const endMarker = ";const player=document";
  const start = html.lastIndexOf(startMarker);
  const end = html.indexOf(endMarker, start);
  if (start < 0 || end < 0) throw new Error("embedded compositions not found");
  return JSON.parse(html.slice(start + startMarker.length, end));
}

it("exports a self-contained slideshow with navigation and print structure", async () => {
  const { file, result } = await exportedFixture();
  const html = await readFile(file, "utf8");
  expect(result).toMatchObject({
    slideCount: 2,
    elementCount: 4,
    verification: {
      selfContained: true,
      embeddedImageCount: 1,
    },
  });
  expect(result.verification.byteLength).toBe(Buffer.byteLength(html));
  expect(html).toContain("<!doctype html>");
  expect(html.match(/class=\"slide\"/g)).toHaveLength(2);
  expect(html.match(/class=\"slide\"[^>]* hidden/g)).toHaveLength(1);
  expect(html).toContain('data-action="previous"');
  expect(html).toContain('data-action="next"');
  expect(html).toContain('data-action="fullscreen"');
  expect(html).toContain('["ArrowLeft","ArrowUp","PageUp"]');
  expect(html).toContain('["ArrowRight","ArrowDown","PageDown"]');
  expect(html).toContain(
    'event.target.closest("button,a,input,select,textarea,[contenteditable]")',
  );
  expect(html).toContain(
    "stage.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)",
  );
  expect(html).toContain(
    "stage.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom)",
  );
  expect(html).toContain('data-element-id="title" aria-hidden="true"');
  expect(html).toContain("@media print");
  expect(html).toContain("page-break-after:always");
  expect(html).not.toMatch(/<(?:link|script)\b[^>]+src=/i);
  expect(html).not.toMatch(/<link\b/i);
  expect(html).not.toContain("<hyperframes-player");
  expect(result.verification.animationRuntime).toBe("none");
});

it("embeds HyperFrames and GSAP for deterministic animated cue playback", async () => {
  const { root, project } = await exportedFixture();
  const animated = structuredClone(project);
  const animations: NonNullable<
    (typeof animated.slides)[number]["animations"]
  > = [
    {
      id: "title-enter",
      target: "title",
      cue: 0,
      effect: "fade-up",
      duration: { variable: "strokeWidth" },
      delay: 0.1,
      ease: "power3.out",
    },
    {
      id: "image-enter",
      target: "image",
      cue: 1,
      effect: "scale-in",
    },
  ];
  (
    animated.slides[0]! as (typeof animated.slides)[0] & {
      animations: unknown[];
    }
  ).animations = animations;
  const file = join(root, "animated.html");
  const result = await exportProject(resolveProject(animated), file);
  const html = await readFile(file, "utf8");
  expect(result.verification.animationRuntime).toBe("hyperframes");
  expect(html).toContain("<hyperframes-player");
  expect(html).toContain('data-action="toggle"');
  expect(html).toContain("window.__timelines=Object.freeze");
  expect(html).toContain("gsap.timeline({paused:true})");
  expect(html).toContain("tl.addPause(2.1)");
  expect(html).toContain('["ArrowRight","ArrowDown","PageDown"]');
  expect(html).toContain('event.key===" "');
  expect(html).toContain("prefers-reduced-motion: reduce");
  expect(html).toContain("const settleEnd=atEnd||reduceMotion");
  expect(html).toContain(
    "const initialTime=settleEnd&&cue>=0?compositions[current].cues[cue]:0",
  );
  expect(html).not.toContain('player.addEventListener("ready",()=>');
  expect(html).toContain(
    "player.iframeElement.srcdoc=compositions[current].html",
  );
  expect(html).not.toContain(
    'player.setAttribute("srcdoc",compositions[current].html)',
  );
  expect(html).toContain("default-src 'none'");
  const compositions = embeddedCompositions(html);
  expect(compositions).toHaveLength(2);
  for (const composition of compositions) {
    expect(composition.html).toMatch(/__hyperframes\s*=/);
    const compositionMarkup = composition.html.replace(
      /<script>[\s\S]*?<\/script>/gi,
      "<script></script>",
    );
    expect(compositionMarkup).not.toMatch(
      /<(?:script|link)\b[^>]+(?:src|href)=/i,
    );
  }
  const markup = html.replace(
    /<script>[\s\S]*?<\/script>/gi,
    "<script></script>",
  );
  expect(markup).not.toMatch(/<script\s+src=/i);
  expect(markup).not.toMatch(/<link\s+href=/i);
  expect(html).not.toContain("eval(");
});

it("embeds exact selected image bytes and resolved variable values", async () => {
  const { root, project, overridePixel } = await exportedFixture();
  const file = join(root, "override.html");
  await exportProject(
    resolveProject(
      project,
      parseVariableOverrides(
        {
          schemaVersion: 2,
          variables: {
            headline: "Overridden",
            brand: "ff0000",
            photo: "assets/override.png",
            bodyFont: "Courier New",
            strokeWidth: 4,
          },
        },
        project.manifest.variables,
      ),
    ),
    file,
  );
  const html = await readFile(file, "utf8");
  expect(html).toContain("Overridden");
  expect(html).toContain("background:#FF0000");
  expect(html).toContain("font-family:&#39;Courier New&#39;");
  expect(html).toContain(
    `data:image/png;base64,${overridePixel.toString("base64")}`,
  );
  expect(html).toContain('stroke-width="5.3333"');
});

it("escapes markup, attributes, and CSS strings without user-data execution", async () => {
  const { root, project } = await exportedFixture();
  const resolved = structuredClone(resolveProject(project));
  (resolved.manifest as { title: string }).title =
    'Deck </title><script id="title-attack">alert(1)</script>';
  (resolved.slides[0]! as { name: string }).name = 'One" onclick="alert(2)';
  const text = resolved.slides[0]!.elements[0]!;
  if (text.type !== "text") throw new Error("fixture mismatch");
  (text as { text: string }).text =
    '</div><script id="text-attack">alert(3)</script>';
  (text.style as { fontFamily: string }).fontFamily =
    'Aptos" onmouseover="alert(6)" data-x="\';}</style><script id="css-attack">alert(4)</script>';
  const image = resolved.slides[0]!.elements[3]!;
  if (image.type !== "image") throw new Error("fixture mismatch");
  (image as { alt?: string }).alt = 'Pixel" onerror="alert(5)';
  const file = join(root, "escaped.html");
  await exportProject(resolved, file);
  const html = await readFile(file, "utf8");
  expect(html).not.toContain('<script id="title-attack">');
  expect(html).not.toContain('<script id="text-attack">');
  expect(html).not.toContain('<script id="css-attack">');
  expect(html).not.toContain('alt="Pixel" onerror=');
  expect(html).not.toContain('onmouseover="alert(6)"');
  expect(html).toContain("&quot; onmouseover=&quot;alert(6)&quot;");
  expect(html).toContain("&lt;script id=&quot;text-attack&quot;&gt;");
  expect(html).toContain("\\3c /style&gt;\\3c script");
  expect(html).toContain("Pixel&quot; onerror=&quot;alert(5)");
});

it("rejects unsupported extensions and unsafe SVG content", async () => {
  const { root, project } = await exportedFixture();
  await expect(
    exportProject(resolveProject(project), join(root, "deck.pdf")),
  ).rejects.toThrow("must use the .html extension");

  await writeFile(
    join(root, "assets/unsafe.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
  );
  const resolved = structuredClone(resolveProject(project));
  const image = resolved.slides[0]!.elements[3]!;
  if (image.type !== "image") throw new Error("fixture mismatch");
  (image as { src: string }).src = "assets/unsafe.svg";
  (
    resolved.slideEntries[0]! as {
      slide: (typeof resolved.slides)[number];
    }
  ).slide = resolved.slides[0]!;
  await expect(
    exportProject(resolved, join(root, "unsafe.html")),
  ).rejects.toThrow("Unsafe SVG asset");
});

it("rejects symlink-escaping image assets during direct export", async () => {
  const { root, project } = await exportedFixture();
  const outside = await mkdtemp(join(tmpdir(), "hyperslides-html-outside-"));
  await writeFile(join(outside, "secret.png"), "secret");
  await symlink(join(outside, "secret.png"), join(root, "assets/secret.png"));
  await expect(
    exportProject(
      resolveProject(
        project,
        parseVariableOverrides(
          {
            schemaVersion: 2,
            variables: { photo: "assets/secret.png" },
          },
          project.manifest.variables,
        ),
      ),
      join(root, "escaped.html"),
    ),
  ).rejects.toThrow("Symlink escapes project");
});
