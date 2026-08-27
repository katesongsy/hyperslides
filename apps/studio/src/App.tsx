import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  applySlideOperation,
  type Bounds,
  type CheckReport,
  type DeckManifest,
  type SlideDocument,
  type SlideElement,
  type SlideOperation,
} from "@hyperslides/core";
import { api, type ProjectResponse } from "./api.js";
import { parseNumericDraft } from "./inspectorDrafts.js";

const round = (value: number) => Math.round(value * 1000) / 1000;
const encodeAssetPath = (path: string) =>
  path
    .replace(/^assets\//, "")
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");

type InspectorDraftField = "x" | "y" | "w" | "h" | "text" | "fontSize";
type InspectorDrafts = Record<InspectorDraftField, string>;

const emptyInspectorDrafts: InspectorDrafts = {
  x: "",
  y: "",
  w: "",
  h: "",
  text: "",
  fontSize: "",
};

function draftsFromElement(element: SlideElement): InspectorDrafts {
  return {
    x: String(element.x),
    y: String(element.y),
    w: String(element.w),
    h: String(element.h),
    text: element.type === "text" ? element.text : "",
    fontSize:
      element.type === "text" ? String(element.style?.fontSize ?? 18) : "",
  };
}

function SlideCanvas({
  manifest,
  slide,
  selectedId,
  onSelect,
  onLocalChange,
  onCommit,
}: {
  manifest: DeckManifest;
  slide: SlideDocument;
  selectedId?: string;
  onSelect(id: string): void;
  onLocalChange(operation: SlideOperation): void;
  onCommit(operation: SlideOperation): void;
}) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const drag = useRef<
    | {
        id: string;
        mode: "move" | "resize";
        startX: number;
        startY: number;
        start: Bounds;
        scale: number;
        latest: Bounds;
      }
    | undefined
  >(undefined);

  const begin = (
    event: ReactPointerEvent,
    element: SlideElement,
    mode: "move" | "resize",
  ) => {
    if (element.locked) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect(element.id);
    const scale =
      (canvasRef.current?.getBoundingClientRect().width ?? 1) /
      manifest.layout.width;
    const start = { x: element.x, y: element.y, w: element.w, h: element.h };
    drag.current = {
      id: element.id,
      mode,
      startX: event.clientX,
      startY: event.clientY,
      start,
      scale,
      latest: start,
    };
    const move = (pointer: PointerEvent) => {
      const state = drag.current;
      if (!state) return;
      const dx = (pointer.clientX - state.startX) / state.scale;
      const dy = (pointer.clientY - state.startY) / state.scale;
      const bounds =
        state.mode === "move"
          ? {
              ...state.start,
              x: round(state.start.x + dx),
              y: round(state.start.y + dy),
            }
          : {
              ...state.start,
              w: round(Math.max(0.2, state.start.w + dx)),
              h: round(Math.max(0.2, state.start.h + dy)),
            };
      state.latest = bounds;
      onLocalChange({
        type: "set-element-bounds",
        elementId: state.id,
        bounds,
      });
    };
    const up = () => {
      const state = drag.current;
      drag.current = undefined;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (state)
        onCommit({
          type: "set-element-bounds",
          elementId: state.id,
          bounds: state.latest,
        });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <div className="canvas-wrap">
      <div
        ref={canvasRef}
        className="slide-canvas"
        style={{
          aspectRatio: `${manifest.layout.width}/${manifest.layout.height}`,
          background: `#${slide.background?.color ?? manifest.theme.colors.background}`,
        }}
        onPointerDown={() => onSelect("")}
      >
        {slide.elements.map((element) => {
          const base: CSSProperties = {
            left: `${(element.x / manifest.layout.width) * 100}%`,
            top: `${(element.y / manifest.layout.height) * 100}%`,
            width: `${(element.w / manifest.layout.width) * 100}%`,
            height: `${(element.h / manifest.layout.height) * 100}%`,
            transform: element.rotation
              ? `rotate(${element.rotation}deg)`
              : undefined,
            opacity: element.opacity,
          };
          let content;
          if (element.type === "text")
            content = (
              <div
                className="text-element"
                style={{
                  fontFamily:
                    element.style?.fontFamily ?? manifest.theme.fonts.body,
                  fontSize: `${(element.style?.fontSize ?? 18) * 0.75}px`,
                  color: `#${element.style?.color ?? manifest.theme.colors.text}`,
                  fontWeight: element.style?.bold ? 700 : 400,
                  fontStyle: element.style?.italic ? "italic" : undefined,
                  textAlign: element.style?.align,
                  alignItems:
                    element.style?.verticalAlign === "bottom"
                      ? "flex-end"
                      : element.style?.verticalAlign === "middle"
                        ? "center"
                        : "flex-start",
                  justifyContent:
                    element.style?.align === "center"
                      ? "center"
                      : element.style?.align === "right"
                        ? "flex-end"
                        : "flex-start",
                }}
              >
                {element.text}
              </div>
            );
          else if (element.type === "image")
            content = (
              <img
                className="image-element"
                src={`/api/v1/assets/${encodeAssetPath(element.src)}`}
                alt={element.alt ?? ""}
                style={{
                  objectFit: element.fit === "stretch" ? "fill" : element.fit,
                }}
              />
            );
          else
            content = (
              <div
                className={`shape-element shape-${element.shape}`}
                style={{
                  background:
                    element.shape === "line"
                      ? `#${element.line?.color ?? manifest.theme.colors.text}`
                      : `#${element.fill ?? manifest.theme.colors.accent}`,
                  borderColor: `#${element.line?.color ?? "000000"}`,
                  borderWidth: element.line?.width ?? 0,
                }}
              />
            );
          return (
            <div
              key={element.id}
              className={`element-frame ${selectedId === element.id ? "selected" : ""}`}
              style={base}
              onPointerDown={(event) => begin(event, element, "move")}
            >
              {content}
              {selectedId === element.id && !element.locked && (
                <button
                  className="resize-handle"
                  aria-label="Resize element"
                  onPointerDown={(event) => begin(event, element, "resize")}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function App() {
  const [project, setProject] = useState<ProjectResponse>();
  const [slide, setSlide] = useState<SlideDocument>();
  const [selectedId, setSelectedId] = useState<string>();
  const [report, setReport] = useState<CheckReport>();
  const [status, setStatus] = useState("Loading project…");
  const [busy, setBusy] = useState(false);
  const [inspectorDrafts, setInspectorDrafts] =
    useState<InspectorDrafts>(emptyInspectorDrafts);
  const slideRef = useRef<SlideDocument | undefined>(undefined);
  const revisionRef = useRef("");
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const saveGeneration = useRef(0);
  const inspectorIdentity = useRef("");
  const activeInspectorDraft = useRef<InspectorDraftField | undefined>(
    undefined,
  );

  const replaceSlide = (next: SlideDocument, nextRevision: string) => {
    slideRef.current = next;
    revisionRef.current = nextRevision;
    setSlide(next);
  };

  const loadSlide = async (id: string) => {
    await saveQueue.current.catch(() => undefined);
    const data = await api.slide(id);
    replaceSlide(data.slide, data.revision);
    setSelectedId(undefined);
  };

  useEffect(() => {
    void api
      .project()
      .then(async (data) => {
        setProject(data);
        await loadSlide(data.slides[0]!.id);
        setStatus("All changes are saved to source");
      })
      .catch((error) => setStatus(error.message));
  }, []);

  const selected = useMemo(
    () => slide?.elements.find((item) => item.id === selectedId),
    [slide, selectedId],
  );

  useEffect(() => {
    if (!slide || !selected) {
      inspectorIdentity.current = "";
      activeInspectorDraft.current = undefined;
      setInspectorDrafts(emptyInspectorDrafts);
      return;
    }
    const identity = `${slide.id}:${selected.id}`;
    const fresh = draftsFromElement(selected);
    setInspectorDrafts((current) => {
      if (inspectorIdentity.current !== identity) {
        inspectorIdentity.current = identity;
        activeInspectorDraft.current = undefined;
        return fresh;
      }
      const active = activeInspectorDraft.current;
      return active ? { ...fresh, [active]: current[active] } : fresh;
    });
  }, [slide, selected]);

  const setInspectorDraft = (field: InspectorDraftField, value: string) => {
    setInspectorDrafts((current) => ({ ...current, [field]: value }));
  };

  const beginInspectorDraft = (field: InspectorDraftField) => {
    activeInspectorDraft.current = field;
  };

  const currentSelectedElement = () =>
    slideRef.current?.elements.find((item) => item.id === selectedId);

  const finishNumericDraft = (field: "x" | "y" | "w" | "h" | "fontSize") => {
    activeInspectorDraft.current = undefined;
    const element = currentSelectedElement();
    if (!element) return;
    const value = parseNumericDraft(inspectorDrafts[field], {
      positive: field === "w" || field === "h" || field === "fontSize",
    });
    if (value === undefined) {
      const fallback =
        field === "fontSize" && element.type === "text"
          ? (element.style?.fontSize ?? 18)
          : field === "fontSize"
            ? ""
            : element[field];
      setInspectorDraft(field, String(fallback));
      setStatus(
        field === "x" || field === "y"
          ? `${field.toUpperCase()} must be a finite number`
          : `${field === "fontSize" ? "Font size" : field.toUpperCase()} must be greater than zero`,
      );
      return;
    }
    if (field === "fontSize") {
      if (element.type !== "text") return;
      if (value === (element.style?.fontSize ?? 18)) return;
      void commit({
        type: "patch-text-style",
        elementId: element.id,
        style: { fontSize: value },
      });
      return;
    }
    if (value === element[field]) return;
    void commit({
      type: "set-element-bounds",
      elementId: element.id,
      bounds: {
        x: field === "x" ? value : element.x,
        y: field === "y" ? value : element.y,
        w: field === "w" ? value : element.w,
        h: field === "h" ? value : element.h,
      },
    });
  };

  const finishTextDraft = () => {
    activeInspectorDraft.current = undefined;
    const element = currentSelectedElement();
    if (!element || element.type !== "text") return;
    if (inspectorDrafts.text === element.text) return;
    void commit({
      type: "set-text",
      elementId: element.id,
      text: inspectorDrafts.text,
    });
  };

  const applyLocal = (operation: SlideOperation) =>
    setSlide((current) => {
      if (!current) return current;
      const next = applySlideOperation(current, operation);
      slideRef.current = next;
      return next;
    });
  const commit = (operation: SlideOperation, alreadyApplied = false) => {
    const currentSlide = slideRef.current;
    if (!currentSlide) return Promise.resolve();
    const slideId = currentSlide.id;
    const generation = saveGeneration.current;
    if (!alreadyApplied) applyLocal(operation);
    setStatus("Saving…");
    const pending = saveQueue.current
      .catch(() => undefined)
      .then(async () => {
        if (generation !== saveGeneration.current) return;
        try {
          const result = await api.patch(slideId, revisionRef.current, [
            operation,
          ]);
          revisionRef.current = result.revision;
          setStatus("Saved to source");
        } catch (error) {
          saveGeneration.current++;
          const fresh = await api.slide(slideId);
          if (slideRef.current?.id === slideId)
            replaceSlide(fresh.slide, fresh.revision);
          setStatus(
            (error as { status?: number }).status === 409
              ? "Conflict detected; reloaded the external source"
              : "Save failed; reloaded source",
          );
        }
      });
    saveQueue.current = pending;
    return pending;
  };

  const add = (kind: "text" | "rectangle" | "ellipse") => {
    if (!slide) return;
    const id = `${kind}-${Date.now().toString(36)}`;
    const element: SlideElement =
      kind === "text"
        ? {
            id,
            type: "text",
            x: 1,
            y: 1,
            w: 4,
            h: 0.8,
            text: "New text",
            style: { fontSize: 24 },
          }
        : {
            id,
            type: "shape",
            shape: kind,
            x: 1.2,
            y: 1.4,
            w: 2.2,
            h: 1.2,
            fill: project?.manifest.theme.colors.accent ?? "6558D3",
            decorative: true,
          };
    setSelectedId(id);
    void commit({ type: "add-element", element });
  };

  if (!project || !slide) return <div className="loading">{status}</div>;

  return (
    <div className="studio">
      <header>
        <div className="brand">
          <span className="mark">H</span>
          <div>
            <strong>HyperSlides</strong>
            <small>{project.manifest.title}</small>
          </div>
        </div>
        <div className="header-actions">
          <span className="save-status">{status}</span>
          <button onClick={() => void api.check().then(setReport)}>
            Check
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void api
                .export()
                .then((data) =>
                  setStatus(
                    `Exported ${data.slideCount} slides → ${data.outputFile}`,
                  ),
                )
                .catch((error) => setStatus(error.message))
                .finally(() => setBusy(false));
            }}
          >
            Export PPTX
          </button>
        </div>
      </header>
      <aside className="slide-rail">
        <div className="rail-title">SLIDES</div>
        {project.slides.map((item, index) => (
          <button
            key={item.id}
            className={slide.id === item.id ? "active" : ""}
            onClick={() => void loadSlide(item.id)}
          >
            <span>{String(index + 1).padStart(2, "0")}</span>
            <div className="mini-slide">{item.name}</div>
          </button>
        ))}
      </aside>
      <main>
        <div className="toolbar">
          <button onClick={() => add("text")}>+ Text</button>
          <button onClick={() => add("rectangle")}>+ Rectangle</button>
          <button onClick={() => add("ellipse")}>+ Ellipse</button>
          <span>Drag elements · use the corner handle to resize</span>
        </div>
        <SlideCanvas
          manifest={project.manifest}
          slide={slide}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onLocalChange={applyLocal}
          onCommit={(operation) => void commit(operation, true)}
        />
        {report && (
          <div className={`diagnostics ${report.errors ? "has-errors" : ""}`}>
            <strong>
              {report.errors} errors · {report.warnings} warnings
            </strong>
            {report.diagnostics.slice(0, 4).map((item, index) => (
              <button
                key={`${item.code}-${index}`}
                onClick={() => {
                  if (item.slideId && item.slideId !== slide.id)
                    void loadSlide(item.slideId);
                  setSelectedId(item.elementId);
                }}
              >
                {item.code}: {item.message}
              </button>
            ))}
          </div>
        )}
      </main>
      <aside className="inspector">
        <div className="rail-title">INSPECTOR</div>
        {!selected && (
          <div className="empty-state">
            <strong>Select an element</strong>
            <p>Move, resize, and style native PowerPoint objects.</p>
          </div>
        )}
        {selected && (
          <div className="fields">
            <div className="element-heading">
              <strong>{selected.id}</strong>
              <span>{selected.type}</span>
            </div>
            <div className="grid-fields">
              {(["x", "y", "w", "h"] as const).map((key) => (
                <label key={key}>
                  {key.toUpperCase()}{" "}
                  <input
                    type="number"
                    step="0.1"
                    value={inspectorDrafts[key]}
                    onFocus={() => beginInspectorDraft(key)}
                    onChange={(event) =>
                      setInspectorDraft(key, event.target.value)
                    }
                    onBlur={() => finishNumericDraft(key)}
                  />
                </label>
              ))}
            </div>
            {selected.type === "text" && (
              <>
                <label>
                  Text
                  <textarea
                    value={inspectorDrafts.text}
                    onFocus={() => beginInspectorDraft("text")}
                    onChange={(event) =>
                      setInspectorDraft("text", event.target.value)
                    }
                    onBlur={finishTextDraft}
                  />
                </label>
                <label>
                  Font size
                  <input
                    type="number"
                    value={inspectorDrafts.fontSize}
                    onFocus={() => beginInspectorDraft("fontSize")}
                    onChange={(event) =>
                      setInspectorDraft("fontSize", event.target.value)
                    }
                    onBlur={() => finishNumericDraft("fontSize")}
                  />
                </label>
                <label>
                  Text color
                  <input
                    type="color"
                    value={`#${selected.style?.color ?? project.manifest.theme.colors.text}`}
                    onChange={(event) =>
                      void commit({
                        type: "patch-text-style",
                        elementId: selected.id,
                        style: {
                          color: event.target.value.slice(1).toUpperCase(),
                        },
                      })
                    }
                  />
                </label>
                <label className="check-field">
                  <input
                    type="checkbox"
                    checked={selected.style?.bold ?? false}
                    onChange={(event) =>
                      void commit({
                        type: "patch-text-style",
                        elementId: selected.id,
                        style: { bold: event.target.checked },
                      })
                    }
                  />{" "}
                  Bold
                </label>
              </>
            )}
            {selected.type === "shape" && (
              <label>
                Fill
                <input
                  type="color"
                  value={`#${selected.fill ?? project.manifest.theme.colors.accent}`}
                  onChange={(event) =>
                    void commit({
                      type: "patch-shape-style",
                      elementId: selected.id,
                      fill: event.target.value.slice(1).toUpperCase(),
                    })
                  }
                />
              </label>
            )}
            <div className="row-actions">
              <button
                onClick={() =>
                  void commit({
                    type: "reorder-element",
                    elementId: selected.id,
                    toIndex: 0,
                  })
                }
              >
                Send back
              </button>
              <button
                onClick={() =>
                  void commit({
                    type: "reorder-element",
                    elementId: selected.id,
                    toIndex: slide.elements.length - 1,
                  })
                }
              >
                Bring front
              </button>
            </div>
            <button
              className="danger"
              onClick={() => {
                setSelectedId(undefined);
                void commit({ type: "remove-element", elementId: selected.id });
              }}
            >
              Delete element
            </button>
          </div>
        )}
        <div className="authority-note">
          <strong>Preview is approximate</strong>
          <p>PowerPoint is the final layout and font-rendering authority.</p>
        </div>
      </aside>
    </div>
  );
}
