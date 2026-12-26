shader_type spatial;
render_mode unshaded;   // no discard here, so the GPU never shades a cell hidden behind another
#include "cell.gdshaderinc"
