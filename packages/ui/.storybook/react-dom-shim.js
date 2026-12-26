// react-native-web 0.21 calls `findDOMNode`, which React 19 removed.
const ReactDOM = require("../node_modules/react-dom");

if (typeof ReactDOM.findDOMNode !== "function") {
  ReactDOM.findDOMNode = (instance) => {
    if (instance?.nodeType === 1) return instance;
    let fiber = instance?._reactInternals;
    while (fiber && fiber.stateNode?.nodeType !== 1) fiber = fiber.child;
    return fiber?.stateNode ?? null;
  };
}

module.exports = ReactDOM;
