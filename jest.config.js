module.exports = {
  preset: 'react-native',
  // Its package points Jest at an .mjs build Babel does not pick up; use the CommonJS one.
  moduleNameMapper: {
    '^lucide-react-native$': '<rootDir>/node_modules/lucide-react-native/dist/cjs/lucide-react-native.js',
  },
  // These ship untranspiled ES modules, so Babel must run over them too.
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-native-async-storage|react-native-markdown-display|react-native-svg|lucide-react-native)/)',
  ],
};
