extends Node
## Keeps the picture moving on slower phones: when the graphics chip needs longer than a frame allows, the 3D picture is
## drawn at a slightly lower resolution and scaled up (sharpened by the chip itself on Apple devices); it goes back up
## when there is room. Text and buttons always stay at full resolution.
const BUDGET_MS := 13.0       # of the 16.7 ms a frame has at 60 a second
const LEAST := 0.5
const STEP := 0.05            # a change rebuilds the picture's buffers, so it moves in steps and seldom
const WAIT := 0.6             # seconds between changes
var _since := 0.0
var _ms := 0.0

## The resolution (a share of full, per side) to go to when a frame drawn at `now` took `ms`. Cost follows the area.
static func next_scale(now: float, ms: float) -> float:
	if ms <= 0.0: return now
	var fits := now * sqrt(BUDGET_MS / ms)
	if ms > BUDGET_MS * 1.08: return clampf(floorf(fits / STEP + 0.001) * STEP, LEAST, 1.0)
	if ms < BUDGET_MS * 0.8 and now < 1.0: return clampf(minf(now + STEP * 2.0, floorf(fits / STEP + 0.001) * STEP), now, 1.0)
	return now

func _ready() -> void:
	var vp := get_viewport()
	RenderingServer.viewport_set_measure_render_time(vp.get_viewport_rid(), true)

func _process(dt: float) -> void:
	var vp := get_viewport(); var ms := RenderingServer.viewport_get_measured_render_time_gpu(vp.get_viewport_rid())
	_ms = ms if _ms == 0.0 else lerpf(_ms, ms, 0.12)
	_since += dt
	if _since < WAIT: return
	var to := next_scale(vp.scaling_3d_scale, _ms)
	if absf(to - vp.scaling_3d_scale) > 0.001: _scale_to(vp, to)

func _scale_to(vp: Viewport, to: float) -> void:
	# The sharpening upscaler costs a millisecond even at full size, so it is on only below that.
	var metal := to < 1.0 and RenderingServer.get_current_rendering_driver_name() == "metal"
	vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_METALFX_SPATIAL if metal else Viewport.SCALING_3D_MODE_BILINEAR
	vp.scaling_3d_scale = to; _since = 0.0; _ms = 0.0
