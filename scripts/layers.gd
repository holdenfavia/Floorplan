class_name Layers
## Physics and render layer numbers, kept in one place.
## These are bit values: layer 1 = 1, layer 2 = 2, layer 3 = 4, layer 4 = 8, ...

# Physics layers (names match Project Settings > Layer Names > 2D Physics).
const WALLS := 1      ## Walls, crates, closed doors: block movement, bullets AND vision.
const PLAYERS := 2
const LOW_COVER := 4  ## Waist-high cover: blocks movement only. You can see and shoot over it.

# Render (visibility) layers. Split-screen uses these to hide what a player can't see.
const RENDER_WORLD := 1


## Render layer only drawn in one half of the split screen (0 = left, 1 = right).
static func render_view(view_index: int) -> int:
	return 1 << (1 + view_index)


## Render layer for one player's body, so it can be hidden from enemies who can't see it.
static func render_player(player_index: int) -> int:
	return 1 << (3 + player_index)
