extends ZoomLevel
## The hand-built street and the person whose forearm is the focus of the whole zoom.
const FOREARM := Vector3(0.2328, 0.9525, 0.0327)   # on the person model: outermost point of the forearm
const SPOT := Vector3(2.0, 0.2, 5.6)               # where they stand, in street-model space
var street: Node3D
var person: Node3D

func _ready() -> void:
	unit_m = 1.0; lo = -1.6; hi = 3.0; fade = 0.3
	var feet := -FOREARM
	street = load("res://assets/street/bay-ridge-72nd.glb").instantiate()
	street.rotation.y = PI / 2.0   # model +Z (kerb side) -> local +X (south, toward the camera)
	street.position = feet - Vector3(SPOT.z, SPOT.y, -SPOT.x)
	add_child(street)
	person = load("res://assets/people/person-a.glb").instantiate()
	person.position = feet
	add_child(person)

func update(l: float, _view_m: float, _px_m: float, a: float) -> void:
	set_tree_alpha(street, smoothstep(hi, hi - fade, l) * smoothstep(-0.9, -0.3, l))
	set_tree_alpha(person, smoothstep(hi, hi - fade, l) * smoothstep(lo, lo + fade, l))
