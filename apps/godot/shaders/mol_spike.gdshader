shader_type spatial;
// Proteins: the virion's spikes (one MultiMesh), the focus spike, and the cell's receptor.
// Mesh units are nm, the spike stands on +Y from its foot (y = 0) to its tip (y = TIP).
// COLOR.g = 1 on the head; INSTANCE_CUSTOM.x: random. Molecules have no colour at this
// scale: the tints only tell the parts apart.
uniform float flex = 1.2;     // nm the tip sways
uniform float fade = 1.0;     // dithered fade
uniform float vax = 0.0;      // antibodies about: heads dim a little
uniform vec3 stalk_col = vec3(0.78, 0.42, 0.20);
uniform vec3 head_col = vec3(0.95, 0.55, 0.22);
uniform float TIP = 18.1;     // protein length along +Y (nm)
varying float v_head;
void vertex() {
	float h = VERTEX.y / TIP;
	float r = INSTANCE_CUSTOM.x;
	VERTEX.x += flex * sin(TIME * 0.9 + r * 20.0) * h * h;
	VERTEX.z += flex * cos(TIME * 0.7 + r * 13.0) * h * h;
	v_head = COLOR.g;
}
void fragment() {
	if (fade < 1.0 && fract(sin(dot(FRAGCOORD.xy, vec2(12.9898, 78.233))) * 43758.5453) > fade) discard;
	vec3 head = mix(head_col, vec3(0.75, 0.55, 0.42), vax * 0.5);
	ALBEDO = mix(stalk_col, head, v_head);
	ROUGHNESS = 0.55;
	float fres = pow(1.0 - abs(dot(normalize(NORMAL), normalize(VIEW))), 2.0);
	EMISSION = ALBEDO * 0.12 + vec3(1.0, 0.6, 0.35) * fres * 0.25;
}
