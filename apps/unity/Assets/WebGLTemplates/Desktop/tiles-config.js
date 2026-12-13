/* Build-time tiles settings. scripts/write_tiles_config.py overwrites this file in the exported
 * build with the ion token from the WORLD_SIM_WEB_ION_TOKEN environment variable. Empty by default:
 * without a token (here or pasted into localStorage) the page shows the procedural city. */
globalThis.WORLD_SIM_TILES_CONFIG = {ionToken: ''};
