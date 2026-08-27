# Project format v1

## Folder shape

```text
my-deck/
├── hyperslides.json
├── slides/
│   └── title.json
├── assets/
└── renders/
```

## Manifest

```json
{
  "schemaVersion": 1,
  "id": "demo",
  "title": "Demo",
  "layout": { "width": 13.333, "height": 7.5 },
  "theme": {
    "fonts": { "heading": "Aptos Display", "body": "Aptos" },
    "colors": { "background": "F4F1EA", "text": "171717", "accent": "6558D3" }
  },
  "slides": [{ "id": "title", "source": "slides/title.json" }]
}
```

Wide layout is 13.333 by 7.5 inches. Standard layout is 10 by 7.5 inches.

## Slide

```json
{
  "schemaVersion": 1,
  "id": "title",
  "name": "Title",
  "background": { "color": "F4F1EA" },
  "elements": [
    {
      "id": "headline",
      "type": "text",
      "x": 0.8,
      "y": 1.2,
      "w": 8.8,
      "h": 1.2,
      "text": "A clear point",
      "style": {
        "fontFamily": "Aptos Display",
        "fontSize": 34,
        "color": "171717",
        "bold": true,
        "align": "left",
        "verticalAlign": "middle",
        "margin": 0
      }
    }
  ]
}
```

## Common element fields

All elements require `id`, `type`, `x`, `y`, `w`, and `h`. Optional common fields are:

- `rotation`: degrees.
- `opacity`: 0 through 1.
- `locked`: editor hint.
- `decorative`: excludes purely visual layers from accessibility and overlap expectations where applicable.
- `allowOverlap`: suppresses an intentional overlap warning.

## Shape

```json
{
  "id": "accent-card",
  "type": "shape",
  "shape": "rounded-rectangle",
  "x": 0.8,
  "y": 3.0,
  "w": 3.2,
  "h": 1.5,
  "fill": "6558D3",
  "line": { "color": "6558D3", "width": 1 },
  "decorative": true
}
```

`shape` accepts `rectangle`, `rounded-rectangle`, `ellipse`, or `line`.

## Image

```json
{
  "id": "product-shot",
  "type": "image",
  "x": 7.2,
  "y": 1.0,
  "w": 5.0,
  "h": 5.4,
  "src": "assets/product.png",
  "fit": "contain",
  "alt": "Product dashboard showing weekly revenue"
}
```

`fit` accepts `contain`, `cover`, or `stretch`. The file must exist inside the project.
