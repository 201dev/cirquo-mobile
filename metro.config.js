const fs = require('fs');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

// Resolve Windows subst/symlink drives so Metro's watcher matches Node realpaths.
const projectRoot = fs.realpathSync.native(__dirname);

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const config = {
  watchFolders: projectRoot === __dirname ? [] : [__dirname],
};

module.exports = mergeConfig(getDefaultConfig(projectRoot), config);
