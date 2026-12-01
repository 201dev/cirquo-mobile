const fs = require('fs');
const path = require('path');

// Keep alias resolution on the same canonical drive as Metro when building via Windows subst.
const projectRoot = fs.realpathSync.native(__dirname);

module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [
    '@babel/plugin-transform-export-namespace-from',
    [
      'module-resolver',
      {
        cwd: projectRoot,
        root: [projectRoot],
        alias: {
          '@': path.join(projectRoot, 'src'),
        },
        extensions: ['.ios.js', '.android.js', '.js', '.jsx', '.ts', '.tsx', '.json'],
      },
    ],
    [
      'module:react-native-dotenv',
      {
        moduleName: '@env',
        path: path.join(projectRoot, '.env'),
        safe: false,
        allowUndefined: true,
      },
    ],
  ],
};
