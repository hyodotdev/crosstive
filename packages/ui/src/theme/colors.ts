/** The colors of a theme. */
export type Colors = {
  /** Surfaces. */
  bg: {
    /** The page. */
    basic: string;
    /** A panel or a card on the page. */
    paper: string;
    /** A control that is disabled. */
    disabled: string;
  };
  /** Colors with a meaning, for text, borders, and icons on the page. */
  role: {
    /** What matters most: the main button, the selected tab. */
    primary: string;
    /** A second emphasis, such as a spinner. */
    secondary: string;
    /** Something went well. */
    success: string;
    /** Something needs attention. */
    warning: string;
    /** Something failed, or cannot be undone. */
    danger: string;
    /** Something to know. */
    info: string;
    /** Decoration. It is too pale to write with. */
    accent: string;
    /** Text that leads somewhere. */
    link: string;
    /** Lines between and around things. */
    border: string;
    /** A light layer over content, such as a pressed row. */
    underlay: string;
    /** A layer over content that hides most of it, such as behind a dialog. */
    underlayContrast: string;
  };
  /** Text. */
  text: {
    /** Body text and titles. */
    basic: string;
    /** Labels and secondary text. */
    label: string;
    /** The hint inside an empty field. */
    placeholder: string;
    /** The text of a disabled control. */
    disabled: string;
    /** A message about a value that is not accepted. */
    validation: string;
    /** Text on a `role.primary` fill. */
    contrast: string;
  };
  /** The fill of each button color, and the text on it. */
  button: {
    primary: { bg: string; text: string };
    secondary: { bg: string; text: string };
    success: { bg: string; text: string };
    danger: { bg: string; text: string };
    warning: { bg: string; text: string };
    info: { bg: string; text: string };
    light: { bg: string; text: string };
    disabled: { bg: string; text: string };
  };
};

// Text colors, and the text and fill of a button, meet WCAG AA (4.5:1) on the
// page of their theme. The light success and warning are darker as text than as
// a button's fill, which is vivid and carries black text.

export const light: Colors = {
  bg: {
    basic: "#FFFFFF",
    paper: "#EDEDED",
    disabled: "#BEBEBE",
  },
  role: {
    primary: "#1B1B1B",
    secondary: "#3374D6",
    success: "#128845",
    warning: "#927201",
    danger: "#D93B3B",
    info: "#2C73DD",
    accent: "#6BF3C5",
    link: "#9B4DE8",
    border: "#CCCCCC",
    underlay: "rgba(0, 0, 0, 0.16)",
    underlayContrast: "rgba(0, 0, 0, 0.8)",
  },
  text: {
    basic: "#000000",
    label: "#4D4D4D",
    placeholder: "#767676",
    disabled: "#BEBEBE",
    validation: "#DA0000",
    contrast: "#FFFFFF",
  },
  button: {
    primary: { bg: "#1B1B1B", text: "#FFFFFF" },
    secondary: { bg: "#3374D6", text: "#FFFFFF" },
    success: { bg: "#1CD66C", text: "#000000" },
    danger: { bg: "#D93B3B", text: "#FFFFFF" },
    warning: { bg: "#E2B101", text: "#000000" },
    info: { bg: "#2C73DD", text: "#FFFFFF" },
    light: { bg: "#E8E8E8", text: "#232323" },
    disabled: { bg: "#EDEDED", text: "#BEBEBE" },
  },
};

export const dark: Colors = {
  bg: {
    basic: "#242424",
    paper: "#1E1D1D",
    disabled: "#474747",
  },
  role: {
    primary: "#FFFFFF",
    secondary: "#3D8BFF",
    success: "#2FFA86",
    warning: "#F4CC3E",
    danger: "#FF4343",
    info: "#2998FF",
    accent: "#4AE3AD",
    link: "#AF68F5",
    border: "#363636",
    underlay: "rgba(255, 255, 255, 0.16)",
    underlayContrast: "rgba(255, 255, 255, 0.8)",
  },
  text: {
    basic: "#FFFFFF",
    label: "#BEBEBE",
    placeholder: "#909090",
    disabled: "#6D6D6D",
    validation: "#FF4343",
    contrast: "#000000",
  },
  button: {
    primary: { bg: "#FFFFFF", text: "#000000" },
    secondary: { bg: "#3D8BFF", text: "#000000" },
    success: { bg: "#2FFA86", text: "#000000" },
    danger: { bg: "#FF4343", text: "#000000" },
    warning: { bg: "#F4CC3E", text: "#000000" },
    info: { bg: "#2998FF", text: "#000000" },
    light: { bg: "#313131", text: "#FFFFFF" },
    disabled: { bg: "#292929", text: "#474747" },
  },
};
