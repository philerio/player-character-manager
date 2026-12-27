# Local map art key

[World roadmap](../step-08.md) · [Character visibility](character-knowledge.md)

Use isometric pixel art inside the existing point-up, three-mile hexes. Preserve the printed coordinates. The viewer and editor share the local terrain, landmark and cultivation artwork.

## Regional cities

The [regional map](../../src/components/AtlasViewport.tsx) reads the [capital type](../../shared/capitals.ts) by hex code. The three city frames in [cities.png](../../src/assets/world/cities.png) run from small to large. Damocles and Beryll use [capital.png](../../src/assets/world/capital.png). The build caches small transparent WebP versions. The zoomable map layer draws each frame once, aligned at the gate and independent of the town and keep stamps. The original printed plate is unchanged.

![Seameet, Everwinter, Roses, Damocles and Beryll on the regional map](../../design/Regional-cities.png)

[Browse the artwork](../../map-art.html). The gallery shows the idle, eastbound and westbound frames for each supplied player character. The armored figure covers Fighters, Paladins and Rangers. Magic-Users and Illusionists share the green mage. Thieves and Assassins share the dagger wielder. Clerics, Druids, Monks and Bards have their own figures. Other classes keep the pin. The map follows the current land leg. Waiting and paused characters face forward. Reduced motion freezes the pose.

Travel inn, Barracks and Watchtower are standalone landmark sprites. Tower retains the earlier stone tower. The original sixteen sprites share a sheet. Cultivation uses [gold grain rows](../../src/assets/world/grain-rows.png) at both scales. The underlying terrain still varies by coordinate. Land use overlays terrain beneath roads, rivers and landmarks. Switching **Fields** off restores the existing ground. **Eraser** clears the whole cell.

<details>
<summary>Field artwork generation prompt</summary>

Created with the built-in image generation tool. The app uses one transparent 512 × 512 WebP sprite sheet. Keep [the shared crop rectangle](../../src/app/fieldArt.ts) aligned with the wheat terraces if the sheet changes.

Create ONE square game sprite atlas on a genuinely transparent RGBA background, a perfect 2x2 grid with no dividing lines, four isolated patches of medieval cultivated fields for an original high fantasy pixel-art strategy map. These are small agricultural overlays that will sit atop existing grassy tiles. No underlying diamond base, no solid background, no hexagons. Each of the four compact farmlands viewed from the same high oblique isometric bird's eye angle is perfectly centered in its own equal quadrant, at (25%,25%), (75%,25%), (25%,75%) and (75%,75%). Each patch is about 42% of the whole image width and 32-35% of the whole image height. Transparent gutters and generous transparent margin on all outer edges; no clipped bits. Broad slightly irregular rectangular plots at gentle diagonal angles forming a roughly round footprint. Highly legible classic handcrafted 16-bit pixel art with bold clusters of painted square pixels, twilight olive-brown shadows, bright sunlight from upper left, honey, warm amber and straw yellow wheat and vivid moss-green crops, ocher shaded furrows, dark grass edging, just a few very short sections of rustic wooden rail fence and fieldstones, compact cast shadows contained within each sprite. Need very clear shapes at 60px wide. Each patch has 2-4 joined parcels with fine parallel planted rows of chunky golden wheat, green vegetables and freshly ploughed soil separated by narrow grassy ridges. Top left: golden barley with two smaller green crop beds and a short split rail fence. Top right: 3 staggered terraces of yellow wheat in the reverse orientation and two hand-tied sheaves. Bottom left: larger green planted patch, dark tilled furrows and one bright amber rye plot. Bottom right: ripe golden wheat with a smaller fresh green patch, small cut stubble strip, haystack and short fence. Keep four designs diverse but consistent. No buildings, trees, people, animals, signs, labels, text, roads, water, grid lines, white outlines, glows, UI or logos. No landscape backdrop. Transparent negative space all around each small farm.

</details>

## Forests and landmarks

[Forest terrain](../../src/assets/world/groves.webp) and [wooded clearings](../../src/assets/world/forest-sites.webp) each hold four oak scenes above four pine scenes. Each scene is a 192 × 192 square that fills the hex. Let the canopy reach the shared edges. Keep the foreground trees recognizable and leave room for the coordinates. The regional canvas clips these scenes like all other ground, and the local viewer covers the full width and height before clipping to the point-up hex.

When a forest has a visible landmark or cultivated fields, use the corresponding clearing for the same species and variant. Place the landmark between the trees. Keep the building separate so removing it restores the previous scene. Other terrain uses [terrain-specific clearings](../../src/assets/world/clearings.webp) in the grid order below. Fields move aside, and roads and rivers keep their connections.

The regional layer uses only printed sites. On a local map choose the composition after applying character knowledge and layer visibility. A settlement on unknown ground gets just its symbol. Hidden sites must leave no clues in the artwork.

<details>
<summary>Forest and clearing artwork prompts</summary>

Created with built-in image generation. The two forest sheets are the top and bottom halves of a single painting based on the supplied forest map mockup. The other clearings use the original first terrain sheet as their reference.

**Woodland terrain and inhabited variants**

Using the provided game map mockup as an art reference, paint a sprite atlas for ONLY its forest terrain scenes. Output a SQUARE image, an EXACT 4-column by 4-row grid of sixteen full-bleed square terrain paintings. No outlines, no white space, no hexagonal shape, no borders, no gutters. These squares will be cut into hexes later by the game. No mockup, no interface, no text.
Art direction: match the reference's low-res hand-pixeled miniature AD&D woodland map tiles, warm dark forest with honey-lit upper foliage, chunky intentional pixel clusters, rooted trunks and mossy ground, high oblique isometric strategy-game view, looking downward. No sky, no horizon. This is a landscape that extends past the edges of EACH square. A deep forest continues through the top edge and side edges, NOT a clump planted in an empty field, NOT an isolated icon. Leave the lowest quarter as earthy moss and olive grass, dappled shadow, a couple of little rocks or tufts. Variation in silhouettes, soft warm sun from upper left, yellow-green highlights and rich almost-black forest depths. Calm and readable at tiny scale. Medium sized individual trees, a few gorgeous clearly identifiable whole trees in front of more trees behind them. Vary spacing and number of foreground trees a bit among the four columns. Consistent framing, no close-ups of individual trees.
Strict grid assignments with FOUR variants across each row, same species and type throughout the row:
ROW ONE, top 25% of image: Four separate dense leafy hardwood FOREST scenes. In each square 3 or 4 complete oak trees with lovely rounded crowns, lit gnarled brown trunks and roots in front, and many more trees extending off the edges behind. The main foreground trees must be visible from full crown to roots inside the middle 75 percent of each square. Front tree roots around 72% down each cell. See the reference woodland hexes without buildings.
ROW TWO, 25–50%: Four separate pine FOREST scenes, same composition but instead of oak trees, use distinctive many-tiered, tapered, pointed evergreen pine trees with deeper blue-green foliage and dark trunks. Show 4 or 5 recognizable whole pines across each square, among more pines continuing to the left, top and right.
ROW THREE, 50–75%: Four separate leafy oak forest CLEARINGS. Look at the mockup tiles with cottages and castles but paint ONLY THE TERRAIN around and underneath them. NO structures or buildings at all. Each square has big oaks across the entire back and flanking BOTH sides, some going off the edges, a few small trees framing the foreground corners, but KEEP THE MIDDLE OPEN with a natural grassy clearing on the ground, dappled olive and warm brown earth, one or two small stones. Leave the middle 50% of the width of each square unoccupied from its midpoint through the foreground, so a castle could be placed there later. The leafy forest must be obvious above and around that central empty area.
ROW FOUR, final 25%: Four separate pine forest CLEARINGS, exactly the same open center idea as row three, but surrounded by triangular, cooler dark green spruce trees and no oaks.
IMPORTANT: The final output is just SIXTEEN separate fully painted square illustrations precisely arranged 4 across by 4 down. Fill all the way to the edges. No lines between scenes. No people, houses, roads, camps, paths, rivers, huts, buildings, cut logs, labels, icons or symbols. No black padding.

**Landmark terrain**

Edit the supplied 3x3 terrain sheet into its matching version for use beneath buildings on a small isometric fantasy game map. Keep exactly its 3x3 square grid, same camera, art style and terrain order. The nine paintings must be full bleed, no spaces, no lines between cells and no outside border. Each square should be a complete miniature landscape, prepared for a building to be added later. Paint only the terrain. No buildings, trees, tents, signs, people, paths, roads, text, gradients, icons or drawn hexes.
For each of the 9 tiles I will place a building afterwards, in the exact center. Recompose the scene around a natural, open, level clearing of low texture centered just slightly below the middle (at 55 percent down each cell). This space will take a castle or town. Make this space around 54 percent of each tile's width and 33 percent of its height, an irregular natural contour blending into the terrain with NO outline. The quiet opening must be very legible at tiny scale. Do not make a circle, a hole, a target, a path, or an artificial platform. Concentrate most scenic elements on the upper third to the back of the clearing, frame the sides with much shorter elements, and allow some tussocks at the lower front edge. Set a gentle isometric angle as in the reference. Sun from upper left. Warm hand-painted, earthy, classic 16-bit pixel art, crisp and readable pixel clusters, rich moss-green, olive, ochre and warm stone hues, consistent with the reference.
EXACT cell assignments in reading order:
Top left: a plain with an area of short tawny-green grass and a little worn earth in a sunlit meadow. No big flowers.
Top middle: a shallow depression in the ground with a flat dry earth floor in the middle, ring of rocky banks, low grass above the banks.
Top right: hills, rolling golden grassy ridges behind a flatter grass-covered plateau in the middle foreground, low grass in front.
Middle left: a deep blue pond bordered with reeds and rocks. In its middle a small low grassy islet, ample flat mossy ground where a castle could fit. Show water all around it.
Middle middle: the forest tile must now be a quiet leaf-green grassy forest floor with some moss at the edges, earth peeking through sunlit grass towards the middle, dappled light. No visible trees at all here as I will add trees later myself.
Middle right: marsh, a low dry hummock at the center, surrounded with little pools of muted blue-green water and dark grasses and reeds.
Lower left: rough terrain with a gently worn rocky shelf available at the center between crags, clustered stones on either side.
Lower middle: scrubland, low prickly bushes framing a flat worn patch of ochre grass and bare ground.
Lower right: dark blue ocean waves around a small, low, natural rocky islet with a level top suitable for a tower, wisps of foam at the rocky edges. Blue sea in all four corners of this tile.
The entire square image must be fully painted and opaque. Produce only this 3 by 3 grid of nine landscape paintings. No frame or visible separation outside of the change of terrain.

</details>

## Landmark silhouettes

Use one repeatable icon per site type. The player should be able to recognize a type at a glance and tap to see the known name and details. Keep the light direction, footprint and scale consistent. The four rows below follow the icon sheet from left to right.

| First                                                             | Second                                                 | Third                                          | Fourth                                                      |
| ----------------------------------------------------------------- | ------------------------------------------------------ | ---------------------------------------------- | ----------------------------------------------------------- |
| **Dwelling** · one thatched cottage                               | **Thorp** · two cottages                               | **Hamlet** · three cottages around a well      | **Village** · a green with a steeple and cottages           |
| **Town** · red roofs, clock tower and market awnings              | **City** · dense skyline within stone walls            | **Tower** · a single round crenellated shaft   | **Keep** · a square stone stronghold with one high entrance |
| **Castle** · a stone curtain wall with flanking turrets and flags | **Fort** · timber palisade and watchtower              | **Ruins** · broken arch with scattered masonry | **Tomb** · a low stone vault with a dark doorway            |
| **Cave** · natural opening in a crag                              | **Dungeon** · steps descending between cut stone walls | **Camp** · two tents and a fire                | **Shrine** · open columns and a pediment                    |

Use these as visual conventions. A steeple or market in a symbol does not establish a service. A castle symbol conveys no ownership, garrison strength or current activity. Allow the DM to correct the type during import. Flag unknown types for review. Use a visible entrance only when the character knows about it. A public ruin can conceal a dungeon.

## Terrain and overlays

The [local editor](map-editor.md#098a--valleys-and-mountains) uses four variations for each new type. Bare mountains reuse the 2 × 2 regional peak sheet. The upper row of [valleys.webp](../../src/assets/world/valleys.webp) holds the four grassy valleys. The lower row holds alpine basins for mountain sites or fields. The coordinate selects the variation before visibility checks. Only a visible landmark or field can open a basin. Removing the feature restores the same peaks.

The four terrain sheets have the same grid. Read each row left to right.

| First | Second     | Third |
| ----- | ---------- | ----- |
| Plain | Depression | Hills |
| Pond  | Forest     | Marsh |
| Rough | Scrub      | Ocean |

Pick one of the four variations for each coordinate using a stable map identifier and the printed address. In the preview, walk all 61 cells in printed row order. Exclude variations already assigned to touching cells, then choose among the remaining variants with a seeded tie break. At most three neighbors have been assigned. Keep this order independent of terrain, site discovery and the current viewer. Changing a forest or revealing a ruin must leave adjacent art in place.

Draw terrain, fields, watercourses, roads, known landmarks, visible work and selection separately. A farm can overlay a plain. A tower can stand in a pond. A completed clearing stays cleared until another saved change. Always select the underlying hex, even when tapping a road or a symbol.

Only render information the server has released to this character. Leave unknown cells neutral and distinguish dated observations from current activity. Keep referee maps and full workbooks private. Load the art only when the viewer needs it. Do not ship the self-contained DM preview as the player viewer.
