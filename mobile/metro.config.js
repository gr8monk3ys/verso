const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
// The search and the date and title rules are the web app's own files.
config.watchFolders = [path.resolve(__dirname, "../src/lib")];
module.exports = config;
