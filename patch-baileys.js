/**
 * Patch Baileys: Platform.WEB -> Platform.MACOS (fix 405 Connection Failure)
 * PR: https://github.com/WhiskeySockets/Baileys/pull/2365
 */
const fs = require("fs");
const path = require("path");
const target = path.join(__dirname, "node_modules", "@whiskeysockets", "baileys", "lib", "Utils", "validate-connection.js");
if (fs.existsSync(target)) {
  let content = fs.readFileSync(target, "utf8");
  if (content.includes("platform: proto.ClientPayload.UserAgent.Platform.WEB")) {
    content = content.replace("platform: proto.ClientPayload.UserAgent.Platform.WEB", "platform: proto.ClientPayload.UserAgent.Platform.MACOS");
    fs.writeFileSync(target, content);
    console.log("[session] Patch Baileys 405 fix appliqué.");
  }
}
