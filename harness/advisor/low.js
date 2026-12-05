// Preload (node -r): run this process below normal priority, so overnight jobs leave the PC usable.
const os = require("os");
try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { /* ignore */ }
