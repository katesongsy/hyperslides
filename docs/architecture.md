# Architecture

HyperSlides preserves HyperFrames' most useful product invariant: **the source is the project**. It replaces the video-specific HTML timeline with a presentation-native intermediate representation so exports stay editable.

## Package boundaries

```text
@hyperslides/core  → schemas, typed operations, diagnostics, project store
@hyperslides/pptx  → PptxGenJS adapter and OOXML verification
hyperslides CLI    → init/check/export and local preview API
Studio             → React client consuming core types and the preview API
```

`core` owns persisted semantics and never imports PptxGenJS. The PPTX package is a one-way adapter. Studio and export consume the same geometry and styles; neither owns an alternate document model.

## Shared-source transactions

Slides have content-derived revisions. Studio submits runtime-validated operations with the revision it loaded and serializes its saves. The filesystem store serializes writes per slide, reloads the current slide, rejects stale revisions, validates the result, writes a uniquely named temporary JSON file, re-checks the source revision and project-local target, and atomically renames it. A revision conflict reloads current source in Studio instead of leaving a silently divergent canvas. Non-cooperating filesystem writers still cannot participate in a fully atomic cross-process compare-and-swap; file watching and the immediate pre-rename revision check reduce that residual race.

The preview API is versioned under `/api/v1`. It serves project/slide reads, revision-checked operations, checks, safe project-local assets, export, and source-change server-sent events.

## Native-object policy

Every supported element has an explicit PowerPoint lowering. Text becomes `addText`; shapes become `addShape`; images become `addImage`. Unknown model variants fail schema validation. HyperSlides never silently converts an unsupported slide into a screenshot.

After generation, the exporter reopens the PPTX ZIP and verifies required parts, XML syntax, every internal relationship target, slide count, and exact per-slide native text, non-text shape, and image object counts before atomically delivering the output.

## Fidelity boundary

Studio is approximate because browser and PowerPoint font metrics differ. OOXML structural verification proves package integrity and native-object signals, not perfect appearance. LibreOffice can be added as a smoke renderer. Microsoft PowerPoint remains the release fidelity oracle, and no such manual fidelity validation is claimed here.
