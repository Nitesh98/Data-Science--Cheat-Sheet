# Realistic sky: "Why isn't the sky violet?"

A 24-second, 1080x1920 physics reel with realistic computer-generated landscapes. Everything is our own
code: no downloaded models, textures, footage or plugins.

| Upgrade | How it's done | Where |
|---|---|---|
| Erosion-noise mountains | Ridged noise, then 1.5 million simulated raindrops carve gullies, then loose slopes slump | `terrain.cpp` |
| PBR materials | Rock, snow, grass, wet sand with GGX highlights, Fresnel, soft shadows, ambient occlusion | `shaders.js` (2) |
| Wave-shader sea | 34 layered wind waves, sky and mountain reflections, sun glitter, shore foam | `shaders.js` (3) |
| Atmospheric scattering | Rayleigh, haze and ozone with multiple scattering. Sunset colours are computed, not painted | `shaders.js` (4) |
| Volumetric clouds | Ray-marched 3D noise with light travelling through the cloud | `shaders.js` (5) |
| Motion blur + grading | Blur along each pixel's real path, bloom, film tone curve, split-tone grade, grain | `shaders.js` (6) |

```bash
mkdir -p data && g++ -O3 -march=native -ffast-math -fopenmp terrain.cpp -o /tmp/terrain && /tmp/terrain data   # ~10 s
node render.js --size 540x960 --test sunset:0.9   # quick still
node render.js --size 1080x1920                   # all 576 frames (about 50 min without a GPU; resumes if stopped)
node render.js --size 1080x1920 --test dusk:0.45  # cover background: save as out/cover-9x16.jpg (and 1280x720 as out/cover-16x9.jpg)
node finish.js                                    # captions, music, covers, both platforms
```

To make a new video, edit `shots.json` (camera, sun angle, clouds) and `script.json` (captions, covers, post text).
`facts.py` recomputes every number shown on screen from the ASTM G173 and CIE 1931 tables.
