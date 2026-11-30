module.exports = {
  root: true,
  extends: '@react-native',
  ignorePatterns: ['convex/_generated/'],
  overrides: [
    {
      files: ['jest.setup.js'],
      env: { jest: true },
    },
  ],
};
