/** The buttons in a code block's header: Copy, and Expand on a long one. */

/** An iPhone's sheet curve: fast at first, then it settles. */
const MOVE = {
  duration: 460,
  easing: "cubic-bezier(0.32, 0.72, 0, 1)",
  fill: "both",
} as const;

/** Runs the button a click on the page's code landed on. */
export function onCodeClick({ target }: { target: EventTarget | null }) {
  const button = (target as Element).closest<HTMLElement>("figure.code button");
  const block = button?.closest<HTMLElement>("figure.code");
  if (!button || !block) return;
  if ("copy" in button.dataset) copy(button, block);
  if ("expand" in button.dataset) expand(block);
}

function copy(button: HTMLElement, block: HTMLElement) {
  navigator.clipboard
    .writeText(block.querySelector("pre")!.textContent ?? "")
    .then(
      () => {
        button.textContent = "Copied";
        setTimeout(() => (button.textContent = "Copy"), 1500);
      },
      // A browser that refuses the clipboard leaves the text to select by hand.
      () => {},
    );
}

/** Lifts the block off the page into a dialog, and puts it back on close. */
function expand(block: HTMLElement) {
  const dialog = document.createElement("dialog");
  dialog.className = "viewer";
  dialog.ariaLabel = block.querySelector("figcaption span")!.textContent;
  const lifted = block.cloneNode(true) as HTMLElement;
  const shrink = lifted.querySelector<HTMLElement>("[data-expand]")!;
  shrink.ariaLabel = shrink.title = "Close";
  shrink.autofocus = true;
  dialog.append(lifted);
  document.body.append(dialog);
  dialog.showModal();

  const [placed, shown] = [block, lifted].map((one) =>
    one.querySelector("pre")!,
  );
  shown.scrollTo(placed.scrollLeft, placed.scrollTop);
  block.style.visibility = "hidden";
  let closing = false;

  /** Animates between the block's place on the page and the dialog's. */
  const move = async (direction: PlaybackDirection) => {
    const from = block.getBoundingClientRect();
    const to = dialog.getBoundingClientRect();
    // Only as much of a tall block as the window shows.
    const height = Math.min(from.bottom, innerHeight) - from.top;
    const x = from.left + from.width / 2 - innerWidth / 2;
    const y = from.top + height / 2 - innerHeight / 2;
    const options = {
      ...MOVE,
      direction,
      duration: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 0
        : MOVE.duration,
    };
    const fontSize = (pre: Element) =>
      getComputedStyle(pre.querySelector("code")!).fontSize;
    shown
      .querySelector("code")!
      .animate(
        [{ fontSize: fontSize(placed) }, { fontSize: fontSize(shown) }],
        options,
      );
    dialog.animate([{ opacity: 0 }, { opacity: 1 }], {
      ...options,
      pseudoElement: "::backdrop",
    });
    dialog.animate(
      [
        {
          width: `${from.width}px`,
          height: `${height}px`,
          transform: `translate(${x}px, ${y}px)`,
          borderRadius: getComputedStyle(block).borderRadius,
          boxShadow: "0 0 0 rgb(0 0 0 / 0)",
        },
        { width: `${to.width}px`, height: `${to.height}px`, transform: "none" },
      ],
      options,
    );
    await settled();
  };
  const moving = () => dialog.getAnimations({ subtree: true });
  const settled = () => Promise.all(moving().map((one) => one.finished));

  move("normal").then(() => {
    // From here on the dialog follows the window's size.
    if (!closing) moving().forEach((one) => one.cancel());
  });

  const close = async () => {
    if (closing) return;
    closing = true;
    // Closed while it opens, it turns around where it is.
    if (moving().length > 0) {
      moving().forEach((one) => one.reverse());
      await settled();
    } else {
      await move("reverse");
    }
    placed.scrollTo(shown.scrollLeft, shown.scrollTop);
    dialog.close();
  };
  dialog.addEventListener("click", (event) => {
    const { target } = event;
    // The block covers the dialog's box, so the dialog itself is the backdrop.
    if (target === dialog || shrink.contains(target as Node)) close();
    else onCodeClick(event);
  });
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener("close", () => {
    block.style.visibility = "";
    dialog.remove();
    block.querySelector<HTMLElement>("[data-expand]")!.focus({
      preventScroll: true,
    });
  });
}
