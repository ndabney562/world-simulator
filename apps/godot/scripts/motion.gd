class_name Motion
## Recorded human motion (Microsoft Rocketbox, MIT; scripts/build_godot_motion.py) for any figure on the Bip01
## skeleton. Each clip is a run of rows: every bone's turn from the T-pose, 30 a second. The focus person and the
## bystanders are posed from it here; the crowd plays the same clips on the GPU (scripts/pack_godot_motion.gd).
const DIR := "res://assets/crowd/"
## The standing ones keep their hands by them: her "talk" and his "listen" hold the arms out from the body, which at a
## distance, with nobody seen answering, looks like someone about to fall.
const MEN := {"walk": ["m_walk_neutral_02", "m_walk_neutral_03", "m_walk_cool_01", "m_walk_neutral_01"],
	"stand": ["m_gestic_talk_neutral_01", "m_idle_neutral_03", "m_idle_neutral_03", "m_cell_phone_talk_01", "m_cell_phone_textmessage", "m_idle_look_around_03"],
	"turn": "m_turn_left_180_to_walk", "stop": "m_walk_stop", "idle": ["m_idle_neutral_03", "m_idle_look_around_03"], "cough": "m_idle_cough_01"}
const WOMEN := {"walk": ["f_walk_neutral_02", "f_walk_neutral_01", "f_walk_self-assured", "f_walk_stroll_01"],
	"stand": ["f_idle_neutral_04", "f_gestic_listen_neutral_01", "f_idle_neutral_04", "f_cell_phone_talk_01", "f_cell_phone_textmessage", "f_idle_look_around_03"],
	"turn": "f_turn_left_180_to_walk", "stop": "f_walk_stop", "idle": ["f_idle_neutral_04", "f_idle_look_around_03"], "cough": "f_idle_cough_01"}
static var _info := {}
static var _rows := PackedFloat32Array()   # per row: the pelvis' offset, then a quaternion per bone

static func info() -> Dictionary:
	if _info.is_empty():
		var img: Image = load(DIR + "motion.res"); _rows = img.get_data().to_float32_array()
		_info = JSON.parse_string(FileAccess.get_file_as_string(DIR + "motion.json"))
	return _info

static func set_of(rig: String) -> Dictionary: return WOMEN if rig.begins_with("female") else MEN
static func clip(k: String) -> Dictionary: return info()["clips"][k]
static func seconds(k: String) -> float: return float(clip(k)["frames"]) / float(info()["fps"])

var sk: Skeleton3D
var up: Transform3D            # skeleton space -> the figure's own space (metres, Y up, facing +Z)
var ids := PackedInt32Array()  # per clip bone: its bone in this skeleton, or -1
var col := PackedInt32Array()  # per skeleton bone: its column in the clips, or -1
var rest: Array[Quaternion] = []   # each skeleton bone's T-pose turn in the figure's space
var local: Array[Quaternion] = []  # and relative to its parent
var hip := 1.0                 # the figure's hip height over the recorded actor's: scales steps and offsets
var pelvis := -1
var lift := {}                 # clip -> metres to raise each frame so the lower foot stands on the ground

func _init(skeleton: Skeleton3D, to_figure: Transform3D) -> void:
	sk = skeleton; up = to_figure
	var names: Array = info()["bones"]; col.resize(sk.get_bone_count()); col.fill(-1); ids.resize(names.size())
	for i in names.size():
		ids[i] = sk.find_bone(names[i])
		if ids[i] >= 0: col[ids[i]] = i
	for b in sk.get_bone_count():
		rest.append((up.basis * sk.get_bone_global_rest(b).basis).get_rotation_quaternion())
		local.append(sk.get_bone_rest(b).basis.get_rotation_quaternion())
	pelvis = sk.find_bone("Bip01 Pelvis")
	hip = (up * sk.get_bone_global_rest(pelvis).origin).y / float(info()["hip"])

## Metres one loop of walk k carries this figure.
func stride(k: String) -> float: return float(clip(k)["metres"]) * hip

func _row(k: String, t: float) -> Vector3:   # the two rows round time t (frames) and the share of the second
	var c := clip(k); var n := int(c["frames"]); var f := clampf(t, 0.0, n - 1.0) if c["once"] else fposmod(t, n)
	var a := int(f); var b := mini(a + 1, n - 1) if c["once"] else (a + 1) % n
	return Vector3(int(c["row"]) + a, int(c["row"]) + b, f - a)

## The skeleton's own pose as it stands now, in the terms of turns(): to blend into from recorded motion.
func now() -> Array:
	var out := [(up * sk.get_bone_global_pose(pelvis).origin) - (up * sk.get_bone_global_rest(pelvis).origin) * Vector3(1, 0, 1)]
	for i in ids.size():
		out.append(((up.basis * sk.get_bone_global_pose(ids[i]).basis).get_rotation_quaternion() * rest[ids[i]].inverse()) if ids[i] >= 0 else Quaternion.IDENTITY)
	return out

static func _q(row: int, i: int) -> Quaternion:
	var o: int = (row * (_info["bones"].size() + 1) + 1 + i) * 4
	return Quaternion(_rows[o], _rows[o + 1], _rows[o + 2], _rows[o + 3])

static func _off(row: int) -> Vector3:
	var o: int = row * (_info["bones"].size() + 1) * 4
	return Vector3(_rows[o], _rows[o + 1], _rows[o + 2])

## Poses the skeleton as clip k at time t (in frames), turned by spin about the vertical; with share < 1 it is blended
## over the pose given before it in the same figure (hold: that pose, from turns()).
func turns(k: String, t: float, spin := 0.0) -> Array:
	var r := _row(k, t); var ra := int(r.x); var rb := int(r.y); var sp := Quaternion(Vector3.UP, spin); var out := []
	out.append(sp * _off(ra).lerp(_off(rb), r.z) * Vector3(hip, hip, hip))
	for i in ids.size():
		var a := _q(ra, i); var b := _q(rb, i)
		out.append((sp * (a.slerp(b if a.dot(b) >= 0.0 else -b, r.z))).normalized())
	return out

static func mix(p: Array, q: Array, s: float) -> Array:
	if s <= 0.0: return p
	if s >= 1.0: return q
	var out := [(p[0] as Vector3).lerp(q[0], s)]
	for i in range(1, p.size()):
		var a: Quaternion = p[i]; var b: Quaternion = q[i]
		out.append(a.slerp(b if a.dot(b) >= 0.0 else -b, s))
	return out

## Puts the skeleton in a pose from turns() or mix(). raise: metres to lift the figure (see feet()).
func pose(p: Array, raise := 0.0) -> void:
	var at: Array[Quaternion] = []; var root := up.basis.get_rotation_quaternion()
	for b in sk.get_bone_count():
		var pa := sk.get_bone_parent(b); var above: Quaternion = root if pa < 0 else at[pa]
		var q: Quaternion = (p[col[b] + 1] as Quaternion) * rest[b] if col[b] >= 0 else above * local[b]
		at.append(q)
		if col[b] >= 0: sk.set_bone_pose_rotation(b, above.inverse() * q)
	# The pelvis goes where the recording had it, in this figure's size.
	var pp := sk.get_bone_parent(pelvis); var par := up * (sk.get_bone_global_pose(pp) if pp >= 0 else Transform3D.IDENTITY)
	var r0 := up * sk.get_bone_global_rest(pelvis).origin
	sk.set_bone_pose_position(pelvis, par.affine_inverse() * (Vector3(r0.x, 0.0, r0.z) + (p[0] as Vector3) + Vector3.UP * raise))

## How far to raise the figure as posed now, so its lower foot stands on the ground (soles from the T-pose).
func feet() -> float:
	var low := INF
	for n in ["L Foot", "R Foot", "L Toe0", "R Toe0"]:
		var b := sk.find_bone("Bip01 " + n)
		if b < 0: continue
		low = minf(low, (up * sk.get_bone_global_pose(b).origin).y - (up * sk.get_bone_global_rest(b).origin).y)
	return -low if low < INF else 0.0
