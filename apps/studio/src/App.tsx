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
  applySlideOperations,
  prepareSlideOperations,
  type Bounds,
  type CheckReport,
  type ResolvedSlideAnimation,
  type ResolvedSlideDocument,
  type ResolvedSlideElement,
  type SlideOperation,
} from "@hyperslides/core";
import { api, type ProjectResponse } from "./api.js";
import {
  emptyHistory,
  popRedo,
  popUndo,
  recordHistory,
  topEntryAfterPendingSaves,
  type HistoryEntry,
  type HistoryState,
} from "./history.js";
import { parseNumericDraft } from "./inspectorDrafts.js";
import { shortcutFromKeyboardEvent } from "./keyboard.js";

const round = (value: number) => Math.round(value * 1000) / 1000;

export function animationEffectOperation(
  slide: ResolvedSlideDocument,
  elementId: string,
  effect: ResolvedSlideAnimation["effect"] | "none",
): SlideOperation | null {
  const current = slide.animations.find((item) => item.target === elementId);
  if (current)
    return effect === "none"
      ? { type: "remove-animation", animationId: current.id }
      : {
          type: "set-animation-effect",
          animationId: current.id,
          effect,
        };
  if (effect === "none") return null;
  const usedIds = new Set(slide.animations.map((item) => item.id));
  let animationId = `${elementId}-enter`;
  for (let suffix = 2; usedIds.has(animationId); suffix++)
    animationId = `${elementId}-enter-${suffix}`;
  return {
    type: "add-animation",
    animation: {
      id: animationId,
      target: elementId,
      cue: 0,
      effect,
    },
  };
}

const encodeAssetPath = (path: string) =>
  path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");

const equalBounds = (left: Bounds, right: Bounds) =>
  left.x === right.x &&
  left.y === right.y &&
  left.w === right.w &&
  left.h === right.h;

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

function draftsFromElement(element: ResolvedSlideElement): InspectorDrafts {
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

function elementPrefix(slide: ResolvedSlideDocument, elementId: string) {
  const index = slide.elements.findIndex((item) => item.id === elementId);
  return index >= 0 ? `elements[${index}]` : undefined;
}

function pathCovers(paths: readonly string[], path: string) {
  return paths.some((item) => item === path || item.startsWith(`${path}.`));
}

export function boundElementField(
  slide: ResolvedSlideDocument | undefined,
  paths: readonly string[],
  elementId: string | undefined,
  field: string,
) {
  if (!slide || !elementId) return false;
  const prefix = elementPrefix(slide, elementId);
  return prefix ? pathCovers(paths, `${prefix}.${field}`) : false;
}

export function elementHasBoundGeometry(
  slide: ResolvedSlideDocument | undefined,
  paths: readonly string[],
  elementId: string | undefined,
) {
  return ["x", "y", "w", "h"].some((field) =>
    boundElementField(slide, paths, elementId, field),
  );
}

function elementHasBinding(
  slide: ResolvedSlideDocument | undefined,
  paths: readonly string[],
  elementId: string | undefined,
) {
  if (!slide || !elementId) return false;
  const prefix = elementPrefix(slide, elementId);
  return prefix ? pathCovers(paths, prefix) : false;
}

function SlideCanvas({
  manifest,
  slide,
  bindingPaths,
  selectedId,
  onSelect,
  onLocalChange,
  onCommit,
}: {
  manifest: ProjectResponse["manifest"];
  slide: ResolvedSlideDocument;
  bindingPaths: readonly string[];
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
    element: ResolvedSlideElement,
    mode: "move" | "resize",
  ) => {
    if (
      element.locked ||
      elementHasBoundGeometry(slide, bindingPaths, element.id)
    )
      return;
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
      if (state && !equalBounds(state.start, state.latest))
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
          const geometryDisabled =
            element.locked ||
            elementHasBoundGeometry(slide, bindingPaths, element.id);
          return (
            <div
              key={element.id}
              className={`element-frame ${selectedId === element.id ? "selected" : ""} ${geometryDisabled ? "bound" : ""}`}
              style={base}
              onPointerDown={(event) => begin(event, element, "move")}
              title={
                geometryDisabled
                  ? "This element has read-only bound geometry fields"
                  : undefined
              }
            >
              {content}
              {selectedId === element.id && !geometryDisabled && (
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
  const [slide, setSlide] = useState<ResolvedSlideDocument>();
  const [bindingPaths, setBindingPaths] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const [report, setReport] = useState<CheckReport>();
  const [status, setStatus] = useState("Loading project…");
  const [busy, setBusy] = useState(false);
  const [history, setHistoryState] = useState<HistoryState>(emptyHistory());
  const [historyBusy, setHistoryBusy] = useState(false);
  const [activeDraftField, setActiveDraftField] =
    useState<InspectorDraftField>();
  const [inspectorDrafts, setInspectorDrafts] =
    useState<InspectorDrafts>(emptyInspectorDrafts);
  const slideRef = useRef<ResolvedSlideDocument | undefined>(undefined);
  const bindingPathsRef = useRef<string[]>([]);
  const revisionRef = useRef("");
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const saveGeneration = useRef(0);
  const historyRef = useRef(history);
  const inspectorIdentity = useRef("");
  const activeInspectorDraft = useRef<InspectorDraftField | undefined>(
    undefined,
  );

  const setHistory = (next: HistoryState) => {
    historyRef.current = next;
    setHistoryState(next);
  };
  const clearHistory = () => setHistory(emptyHistory());
  const setActiveDraft = (field: InspectorDraftField | undefined) => {
    activeInspectorDraft.current = field;
    setActiveDraftField(field);
  };

  const replaceSlide = (
    next: ResolvedSlideDocument,
    nextRevision: string,
    nextBindingPaths = bindingPathsRef.current,
  ) => {
    slideRef.current = next;
    revisionRef.current = nextRevision;
    bindingPathsRef.current = [...nextBindingPaths];
    setSlide(next);
    setBindingPaths([...nextBindingPaths]);
    setSelectedId((current) =>
      current && next.elements.some((item) => item.id === current)
        ? current
        : undefined,
    );
  };

  const loadSlide = async (id: string) => {
    await saveQueue.current.catch(() => undefined);
    const data = await api.slide(id);
    replaceSlide(data.slide, data.sourceRevision, data.bindingPaths);
    setSelectedId(undefined);
    clearHistory();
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
  const selectedAnimation = useMemo(
    () => slide?.animations.find((item) => item.target === selectedId),
    [slide, selectedId],
  );

  useEffect(() => {
    if (!slide || !selected) {
      inspectorIdentity.current = "";
      setActiveDraft(undefined);
      setInspectorDrafts(emptyInspectorDrafts);
      return;
    }
    const identity = `${slide.id}:${selected.id}`;
    const fresh = draftsFromElement(selected);
    setInspectorDrafts((current) => {
      if (inspectorIdentity.current !== identity) {
        inspectorIdentity.current = identity;
        setActiveDraft(undefined);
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
    setActiveDraft(field);
  };

  const currentSelectedElement = () =>
    slideRef.current?.elements.find((item) => item.id === selectedId);

  interface CommitOptions {
    alreadyApplied?: boolean;
    label: string;
    coalesce?: { key: string; at: number };
    recordHistory?: boolean;
  }

  const applyLocalBatch = (operations: SlideOperation[]) =>
    setSlide((current) => {
      if (!current) return current;
      const next = applySlideOperations(
        current,
        operations,
      ) as ResolvedSlideDocument;
      slideRef.current = next;
      setSelectedId((id) =>
        id && next.elements.some((item) => item.id === id) ? id : undefined,
      );
      return next;
    });

  const applyLocal = (operation: SlideOperation) =>
    applyLocalBatch([operation]);

  const commit = (
    input: SlideOperation | SlideOperation[],
    options: CommitOptions,
  ): Promise<boolean> => {
    const currentSlide = slideRef.current;
    if (!currentSlide) return Promise.resolve(false);
    const operations = Array.isArray(input) ? input : [input];
    const slideId = currentSlide.id;
    const generation = saveGeneration.current;
    if (!options.alreadyApplied) {
      const prepared = prepareSlideOperations(currentSlide, operations);
      if (prepared.noOp) return Promise.resolve(false);
      applyLocalBatch(operations);
    }
    setStatus("Saving…");
    const pending = saveQueue.current
      .catch(() => undefined)
      .then(async () => {
        if (generation !== saveGeneration.current) return false;
        try {
          const result = await api.patch(
            slideId,
            revisionRef.current,
            operations,
          );
          if (generation !== saveGeneration.current) return false;
          replaceSlide(
            result.resolvedSlide,
            result.sourceRevision,
            result.bindingPaths,
          );
          if (options.recordHistory !== false && !result.noOp) {
            const entry: HistoryEntry = {
              slideId,
              label: options.label,
              forward: operations,
              inverse: result.inverseOperations,
              ...(options.coalesce ? { coalesce: options.coalesce } : {}),
            };
            setHistory(recordHistory(historyRef.current, entry));
          }
          setStatus("Saved to source");
          return true;
        } catch (error) {
          saveGeneration.current++;
          clearHistory();
          const fresh = await api.slide(slideId).catch(() => undefined);
          if (fresh && slideRef.current?.id === slideId)
            replaceSlide(fresh.slide, fresh.sourceRevision, fresh.bindingPaths);
          const code = (error as { code?: string }).code;
          setStatus(
            (error as { status?: number }).status === 409
              ? code === "binding.read-only"
                ? "Bound field is read-only; reloaded source"
                : "Conflict detected; reloaded the external source"
              : "Save failed; reloaded source",
          );
          return false;
        }
      });
    saveQueue.current = pending;
    return pending;
  };

  const finishNumericDraft = (field: "x" | "y" | "w" | "h" | "fontSize") => {
    setActiveDraft(undefined);
    const element = currentSelectedElement();
    if (!element) return;
    if (field === "x" || field === "y" || field === "w" || field === "h") {
      if (
        elementHasBoundGeometry(
          slideRef.current,
          bindingPathsRef.current,
          element.id,
        )
      ) {
        setStatus("Bound geometry fields are read-only");
        return;
      }
    } else if (
      boundElementField(
        slideRef.current,
        bindingPathsRef.current,
        element.id,
        field,
      )
    ) {
      setStatus("Bound field is read-only");
      return;
    }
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
      void commit(
        {
          type: "patch-text-style",
          elementId: element.id,
          style: { fontSize: value },
        },
        {
          label: "Change font size",
          coalesce: { key: `fontSize:${element.id}`, at: Date.now() },
        },
      );
      return;
    }
    if (value === element[field]) return;
    void commit(
      {
        type: "set-element-bounds",
        elementId: element.id,
        bounds: {
          x: field === "x" ? value : element.x,
          y: field === "y" ? value : element.y,
          w: field === "w" ? value : element.w,
          h: field === "h" ? value : element.h,
        },
      },
      {
        label: "Change bounds",
        coalesce: { key: `bounds:${element.id}:${field}`, at: Date.now() },
      },
    );
  };

  const finishTextDraft = () => {
    setActiveDraft(undefined);
    const element = currentSelectedElement();
    if (!element || element.type !== "text") return;
    if (
      boundElementField(
        slideRef.current,
        bindingPathsRef.current,
        element.id,
        "text",
      )
    ) {
      setStatus("Bound field is read-only");
      return;
    }
    if (inspectorDrafts.text === element.text) return;
    void commit(
      { type: "set-text", elementId: element.id, text: inspectorDrafts.text },
      {
        label: "Edit text",
        coalesce: { key: `text:${element.id}`, at: Date.now() },
      },
    );
  };

  const runUndo = async () => {
    if (historyBusy || activeInspectorDraft.current) return;
    if (!historyRef.current.undo.length) return;
    setHistoryBusy(true);
    try {
      const entry = await topEntryAfterPendingSaves({
        stack: "undo",
        waitForPendingSaves: () => saveQueue.current.catch(() => undefined),
        getHistory: () => historyRef.current,
        getSlideId: () => slideRef.current?.id,
      });
      if (!entry) return;
      const ok = await commit(entry.inverse, {
        label: `Undo ${entry.label}`,
        recordHistory: false,
      });
      const latest = historyRef.current.undo.at(-1);
      if (ok && latest === entry) setHistory(popUndo(historyRef.current).state);
    } finally {
      setHistoryBusy(false);
    }
  };

  const runRedo = async () => {
    if (historyBusy || activeInspectorDraft.current) return;
    if (!historyRef.current.redo.length) return;
    setHistoryBusy(true);
    try {
      const entry = await topEntryAfterPendingSaves({
        stack: "redo",
        waitForPendingSaves: () => saveQueue.current.catch(() => undefined),
        getHistory: () => historyRef.current,
        getSlideId: () => slideRef.current?.id,
      });
      if (!entry) return;
      const ok = await commit(entry.forward, {
        label: `Redo ${entry.label}`,
        recordHistory: false,
      });
      const latest = historyRef.current.redo.at(-1);
      if (ok && latest === entry) setHistory(popRedo(historyRef.current).state);
    } finally {
      setHistoryBusy(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const shortcut = shortcutFromKeyboardEvent(event);
      if (!shortcut) return;
      if (
        shortcut === "undo" &&
        history.undo.length &&
        !historyBusy &&
        !activeDraftField
      ) {
        event.preventDefault();
        void runUndo();
      }
      if (
        shortcut === "redo" &&
        history.redo.length &&
        !historyBusy &&
        !activeDraftField
      ) {
        event.preventDefault();
        void runRedo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [history, historyBusy, activeDraftField]);

  const copyAgentContext = async () => {
    const targetSlideId = slideRef.current?.id;
    const targetElementId = selectedId ?? null;
    if (!targetSlideId) return;
    setBusy(true);
    try {
      await saveQueue.current.catch(() => undefined);
      if (slideRef.current?.id !== targetSlideId) return;
      const context = await api.agentContext(targetSlideId, targetElementId);
      replaceSlide(
        context.source.slide,
        context.source.slideRevision,
        context.source.bindingPaths,
      );
      await navigator.clipboard.writeText(JSON.stringify(context, null, 2));
      setStatus("Agent context copied");
    } catch (error) {
      setStatus(
        error instanceof Error ? error.message : "Clipboard copy failed",
      );
    } finally {
      setBusy(false);
    }
  };

  const add = (kind: "text" | "rectangle" | "ellipse") => {
    if (!slide) return;
    const id = `${kind}-${crypto.randomUUID()}`;
    const element: ResolvedSlideElement =
      kind === "text"
        ? {
            id,
            type: "text",
            x: 1,
            y: 1,
            w: 4,
            h: 0.8,
            rotation: 0,
            opacity: 1,
            locked: false,
            decorative: false,
            allowOverlap: false,
            text: "New text",
            style: {
              fontFamily: project?.manifest.theme.fonts.body ?? "Aptos",
              fontSize: 24,
              color: project?.manifest.theme.colors.text ?? "111111",
              bold: false,
              italic: false,
              align: "left",
              verticalAlign: "top",
              margin: 0,
            },
          }
        : {
            id,
            type: "shape",
            shape: kind,
            x: 1.2,
            y: 1.4,
            w: 2.2,
            h: 1.2,
            rotation: 0,
            opacity: 1,
            locked: false,
            decorative: true,
            allowOverlap: false,
            fill: project?.manifest.theme.colors.accent ?? "6558D3",
            line: {
              color: project?.manifest.theme.colors.text ?? "111111",
              width: 1,
            },
          };
    setSelectedId(id);
    void commit({ type: "add-element", element }, { label: `Add ${kind}` });
  };

  if (!project || !slide) return <div className="loading">{status}</div>;

  const selectedHasBoundLeaf = elementHasBinding(
    slide,
    bindingPaths,
    selected?.id,
  );
  const selectedHasBoundGeometry = elementHasBoundGeometry(
    slide,
    bindingPaths,
    selected?.id,
  );
  const historyDisabled = historyBusy || Boolean(activeDraftField);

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
          <button disabled={busy} onClick={() => void copyAgentContext()}>
            Copy agent context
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
            Export HTML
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
          <div className="toolbar-group history-controls">
            <button
              aria-label="Undo"
              title="Undo (Ctrl/Cmd+Z)"
              disabled={!history.undo.length || historyDisabled}
              onClick={() => void runUndo()}
            >
              Undo
            </button>
            <button
              aria-label="Redo"
              title="Redo (Ctrl+Y or Ctrl/Cmd+Shift+Z)"
              disabled={!history.redo.length || historyDisabled}
              onClick={() => void runRedo()}
            >
              Redo
            </button>
          </div>
          <div className="toolbar-group">
            <button onClick={() => add("text")}>+ Text</button>
            <button onClick={() => add("rectangle")}>+ Rectangle</button>
            <button onClick={() => add("ellipse")}>+ Ellipse</button>
          </div>
          <span>Drag elements · use the corner handle to resize</span>
        </div>
        <SlideCanvas
          manifest={project.manifest}
          slide={slide}
          bindingPaths={bindingPaths}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onLocalChange={applyLocal}
          onCommit={(operation) =>
            void commit(operation, {
              alreadyApplied: true,
              label: "Move/resize element",
              coalesce: {
                key:
                  operation.type === "set-element-bounds"
                    ? `drag:${operation.elementId}`
                    : "drag",
                at: Date.now(),
              },
            })
          }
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
            <p>Move, resize, and style browser-native slide elements.</p>
          </div>
        )}
        {selected && (
          <div className="fields">
            <div className="element-heading">
              <strong>{selected.id}</strong>
              <span>{selected.type}</span>
            </div>
            {selectedHasBoundLeaf && (
              <p className="binding-note">
                Bound fields are read-only in Studio.
              </p>
            )}
            <div className="grid-fields">
              {(["x", "y", "w", "h"] as const).map((key) => (
                <label key={key}>
                  {key.toUpperCase()}{" "}
                  <input
                    type="number"
                    step="0.1"
                    value={inspectorDrafts[key]}
                    disabled={selectedHasBoundGeometry}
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
                    disabled={boundElementField(
                      slide,
                      bindingPaths,
                      selected.id,
                      "text",
                    )}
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
                    disabled={boundElementField(
                      slide,
                      bindingPaths,
                      selected.id,
                      "style.fontSize",
                    )}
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
                    disabled={boundElementField(
                      slide,
                      bindingPaths,
                      selected.id,
                      "style.color",
                    )}
                    onChange={(event) =>
                      void commit(
                        {
                          type: "patch-text-style",
                          elementId: selected.id,
                          style: {
                            color: event.target.value.slice(1).toUpperCase(),
                          },
                        },
                        {
                          label: "Change text color",
                          coalesce: {
                            key: `text-color:${selected.id}`,
                            at: Date.now(),
                          },
                        },
                      )
                    }
                  />
                </label>
                <label className="check-field">
                  <input
                    type="checkbox"
                    checked={selected.style?.bold ?? false}
                    disabled={boundElementField(
                      slide,
                      bindingPaths,
                      selected.id,
                      "style.bold",
                    )}
                    onChange={(event) =>
                      void commit(
                        {
                          type: "patch-text-style",
                          elementId: selected.id,
                          style: { bold: event.target.checked },
                        },
                        {
                          label: "Toggle bold",
                          coalesce: {
                            key: `text-bold:${selected.id}`,
                            at: Date.now(),
                          },
                        },
                      )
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
                  disabled={boundElementField(
                    slide,
                    bindingPaths,
                    selected.id,
                    "fill",
                  )}
                  onChange={(event) =>
                    void commit(
                      {
                        type: "patch-shape-style",
                        elementId: selected.id,
                        fill: event.target.value.slice(1).toUpperCase(),
                      },
                      {
                        label: "Change fill",
                        coalesce: {
                          key: `shape-fill:${selected.id}`,
                          at: Date.now(),
                        },
                      },
                    )
                  }
                />
              </label>
            )}
            <label>
              Entrance animation
              <select
                value={selectedAnimation?.effect ?? "none"}
                onChange={(event) => {
                  const effect = event.target.value as
                    ResolvedSlideAnimation["effect"] | "none";
                  const operation = animationEffectOperation(
                    slide,
                    selected.id,
                    effect,
                  );
                  if (operation)
                    void commit(operation, {
                      label: "Change entrance animation",
                    });
                }}
              >
                <option value="none">None</option>
                <option value="fade-in">Fade in</option>
                <option value="fade-up">Fade up</option>
                <option value="fade-down">Fade down</option>
                <option value="slide-left">Slide left</option>
                <option value="slide-right">Slide right</option>
                <option value="scale-in">Scale in</option>
              </select>
            </label>
            <div className="row-actions">
              <button
                onClick={() =>
                  void commit(
                    {
                      type: "reorder-element",
                      elementId: selected.id,
                      toIndex: 0,
                    },
                    { label: "Send back" },
                  )
                }
              >
                Send back
              </button>
              <button
                onClick={() =>
                  void commit(
                    {
                      type: "reorder-element",
                      elementId: selected.id,
                      toIndex: slide.elements.length - 1,
                    },
                    { label: "Bring front" },
                  )
                }
              >
                Bring front
              </button>
            </div>
            <button
              className="danger"
              disabled={selectedHasBoundLeaf}
              onClick={() => {
                setSelectedId(undefined);
                void commit(
                  { type: "remove-element", elementId: selected.id },
                  { label: "Delete element" },
                );
              }}
            >
              Delete element
            </button>
          </div>
        )}
        <div className="authority-note">
          <strong>Preview is approximate</strong>
          <p>Review the exported file in target browsers before delivery.</p>
        </div>
      </aside>
    </div>
  );
}
