jest.mock("@crosstive/haptics", () => ({ Haptics: { impact: jest.fn() } }));

// The real provider, with the window metrics native code would report.
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  initialWindowMetrics: {
    frame: { x: 0, y: 0, width: 390, height: 844 },
    insets: { top: 47, right: 0, bottom: 34, left: 0 },
  },
}));

jest.mock("react-native-worklets", () => ({
  ...jest.requireActual("react-native-worklets/src/mock"),
  // At once, so that a test sees what a gesture did.
  scheduleOnRN: (call: (...args: unknown[]) => void, ...args: unknown[]) =>
    call(...args),
}));

jest.mock("react-native-reanimated", () => ({
  ...jest.requireActual("react-native-reanimated/mock"),
  useReducedMotion: jest.fn(() => false),
}));

Object.assign(globalThis, { __reanimatedWorkletInit: jest.fn() });

beforeAll(() => {
  jest.useFakeTimers();
});

afterAll(() => {
  jest.useRealTimers();
});
