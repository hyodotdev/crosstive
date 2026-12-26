jest.mock("@crosstive/haptics", () => ({ Haptics: { impact: jest.fn() } }));

Object.assign(globalThis, { __DEV__: true, IS_REACT_ACT_ENVIRONMENT: true });
