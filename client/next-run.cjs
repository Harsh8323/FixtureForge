// Normalize junctions before Next calculates relative manifest paths on Windows.
const fs = require("node:fs");
process.chdir(fs.realpathSync(__dirname));
require("next/dist/bin/next");
