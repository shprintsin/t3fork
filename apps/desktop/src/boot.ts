// oxlint-disable effecttsgo/node-builtin-import -- Runs before main.cjs loads, so only Node itself is available to pick the data folder.
// Personal fork build: runs beside the official app with its own data, profile and no updates.
const nodeOs = require("node:os");
const nodePath = require("node:path");
process.env.T3CODE_HOME ??= nodePath.join(nodeOs.homedir(), ".t3fork");
process.env.T3CODE_DISABLE_AUTO_UPDATE ??= "1";
process.env.T3CODE_DESKTOP_APP_USER_MODEL_ID ??= "com.shprintsin.t3fork";

require("./compileCache.cjs");
require("./main.cjs");
