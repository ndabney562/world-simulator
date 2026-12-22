extends SceneTree
## World.Simulator strictly non-visual 11-Organ Portal State Machine contract test.
## Visual Approval Lock compliant: zero scene, shader, texture, lighting, camera, or mesh edits.

const ORGAN_SYSTEMS := [
	"integumentary",
	"skeletal",
	"muscular",
	"nervous",
	"endocrine",
	"cardiovascular",
	"lymphatic",
	"respiratory",
	"digestive",
	"urinary",
	"reproductive",
]

var active_band: String = "human"
var portal_stack: Array[String] = []


func _enter_organ_portal(organ_id: String) -> Dictionary:
	if not ORGAN_SYSTEMS.has(organ_id):
		return {"ok": false, "reason": "unknown_organ_system"}
	portal_stack.append(organ_id)
	active_band = "organ"
	return {"ok": true, "organ": organ_id, "depth": portal_stack.size(), "band": active_band}


func _descend_to_cellular() -> Dictionary:
	if portal_stack.is_empty():
		return {"ok": false, "reason": "no_active_organ_portal"}
	active_band = "cellular"
	return {"ok": true, "organ": portal_stack[portal_stack.size() - 1], "band": active_band}


func _exit_portal() -> Dictionary:
	if active_band == "cellular":
		active_band = "organ"
		return {"ok": true, "band": active_band, "depth": portal_stack.size()}
	if portal_stack.is_empty():
		return {"ok": false, "reason": "stack_empty"}
	var popped: String = portal_stack.pop_back()
	active_band = "human" if portal_stack.is_empty() else "organ"
	return {"ok": true, "exited": popped, "band": active_band, "depth": portal_stack.size()}


func _init() -> void:
	var failures: Array[String] = []
	if ORGAN_SYSTEMS.size() != 11:
		failures.append("Expected 11 NIH Visible Human organ systems")

	# Verify invalid organ rejection
	var bad: Dictionary = _enter_organ_portal("nonexistent_system")
	if bad.get("ok", true):
		failures.append("Accepted invalid organ system")

	# Exercise full enter -> cellular -> exit -> human cycle for all 11 systems
	for organ in ORGAN_SYSTEMS:
		var r1: Dictionary = _enter_organ_portal(organ)
		var r2: Dictionary = _descend_to_cellular()
		var r3: Dictionary = _exit_portal()
		var r4: Dictionary = _exit_portal()
		if not (r1.get("ok", false) and r2.get("ok", false) and r3.get("ok", false) and r4.get("ok", false)):
			failures.append("Portal cycle failed for %s" % organ)
		if active_band != "human" or not portal_stack.is_empty():
			failures.append("Orphan state left after exiting %s" % organ)

	if failures.is_empty():
		print("PASS: test_organ_portal_state_machine (11/11 organ systems, zero orphan states)")
		quit(0)
	else:
		for msg in failures:
			push_error("FAIL: " + msg)
		quit(1)
