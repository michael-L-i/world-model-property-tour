# Marble Hackathon

> Turn a flat 2D floor plan into an explorable 3D world.

<p align="center">
  <img src="docs/demo.gif" alt="Floor plan to 3D scene walkthrough demo" width="100%" />
</p>

This project turns a 2D floor plan image into a simple 3D building shell, then lets you plug that result into Marble's scene-generation workflow and view the final result in the local UI.

## High-Level Workflow

The pipeline is a single handoff chain:

```text
floor plan image  ->  local .glb  ->  Marble scene generation + styling prompt  ->  exported scene asset  ->  local UI
```

Step by step:

1. Start with a floor plan image in `floorplan_images/`.
2. Run the Python pipeline to generate:
   - a base 3D `.glb` model
   - an intermediate `.json` file with extracted geometry
3. Upload the generated `.glb` into Marble Labs / Chisel / World Labs and use a styling prompt to generate a richer scene.
4. Export the Marble-generated scene and place it into the frontend.
5. Run the frontend to view the interactive experience.

## What This Repo Produces Locally

The local Python pipeline does **not** generate the final styled Marble scene by itself.

It generates a structural 3D model from the floor plan:

- walls
- floor / ceiling planes
- a clean building shell exported as `.glb`

That `.glb` is the handoff asset you can plug into Marble's platform.

## Repository Structure

- `run.py`: CLI entrypoint for floor plan to `.glb`
- `src/`: floor plan extraction and 3D generation logic
- `floorplan_images/`: input floor plan images
- `output/`: generated `.glb` and `.json`
- `frontend/`: local viewer UI
- `frontend/models/`: place Marble-exported scene assets here

## Setup

### Python environment

```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

## Generate the Base 3D Model

If you already have a floor plan image in `floorplan_images/`, run:

```bash
python run.py
```

By default this will:

- use the first image found in `floorplan_images/`
- generate `output/apartment.glb`
- generate `output/apartment.json`

You can also run it against a specific image:

```bash
python run.py floorplan_images/floorplan.png
```

You can choose a custom output path:

```bash
python run.py floorplan_images/floorplan.png -o output/my_scene.glb
```

If the floor plan scale needs adjustment, use `--scale`:

```bash
python run.py floorplan_images/floorplan.png --scale 18
```

`--scale` means pixels per foot. If you do not pass it, the code assumes the image width represents roughly 50 feet.

## Marble / Chisel Handoff

After the base `.glb` is generated:

1. Upload the `.glb` to Marble's scene-generation workflow.
2. Use your styling / environment prompt there to create the final world or interior scene.
3. Export the result from Marble.

## Plug the Marble Export Back Into the UI

The frontend looks for assets in this order:

1. `frontend/models/final.spz`
2. `frontend/models/scene.glb`
3. fallback: `output/apartment.glb`

That means you have two ways to run the UI:

- `Preferred`: place the Marble-exported scene in `frontend/models/`
- `Fallback`: run the UI directly against the locally generated `output/apartment.glb`

If Marble exports a splat/scene file, place it at:

```text
frontend/models/final.spz
```

Note: the current viewer code looks for `final.spz`. If you export a splat with a different filename such as `scene.spz`, rename it to `final.spz` or update `frontend/viewer.js`.

If Marble exports a GLB scene instead, place it at:

```text
frontend/models/scene.glb
```

If neither is present, the UI will try to load:

```text
output/apartment.glb
```

## Run the Frontend

Serve the `frontend/` directory with a simple local web server:

```bash
cd frontend
python3 -m http.server 8000
```

Then open:

```text
http://localhost:8000
```

## Updating the Floor Plan Preview

If you want the floor plan image shown in the sidebar to match your current run, update:

```text
frontend/images/floorplan.png
```

The current UI uses that image as the 2D reference panel.

## Notes

- The generated local `.glb` is a clean architectural shell, not a fully styled photoreal scene.
- The intermediate `.json` file is useful for debugging extracted geometry.
- The frontend supports drag-and-drop for scene files into the viewer as well.
- The generated model is rotated/exported in a Y-up orientation so it is compatible with GLB viewers and Marble-style pipelines.

## End-to-End Example

```bash
python run.py floorplan_images/floorplan.png -o output/apartment.glb
cd frontend
python3 -m http.server 8000
```

Then:

1. Generate `output/apartment.glb`
2. Upload that `.glb` to Marble / Chisel
3. Generate the styled scene with a prompt
4. Export the result
5. Save it as `frontend/models/final.spz` or `frontend/models/scene.glb`
6. Refresh the browser to view the final UI
