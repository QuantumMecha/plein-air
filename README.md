# Plein Air

A cosy little 3D garden to wander and paint. No goals, no score.

1. **Wander** — drag on the left of the screen to walk, drag on the right to look (WASD + mouse on a computer).
2. **Frame** — hold up a little wooden frame to a view you like (pinch or scroll to zoom).
3. **Paint** — paint the view on paper, using only the colours you can see in it.
4. **Watch** — whatever you painted differently gently changes the garden, but only inside the frame.

What paint does:

- flower colours on grass grow flowers, greens grow grass and shrubs
- blue on the ground digs a pond; brown makes bare earth; grey brings stones
- a shape painted up from the land past the horizon grows a tree as big as you painted it
- paint in open sky makes clouds
- paint over a plant, rock or bench to recolour it; sky-blue over something lets it fade away
- painting what's already there changes nothing

The garden and your paintings are saved in the browser on this device (IndexedDB). Works offline once loaded.

Plain static files, no build step: Three.js r170 is vendored in `vendor/`. Run locally with any static server, e.g. `python3 -m http.server`.

Code: `js/world.js` (garden), `js/pools.js` (instanced plants), `js/paint.js` (palette + brush), `js/morph.js` (painting → garden changes), `js/main.js` (controls, UI, saving).
