package io.github.hyodotdev.crosstive.print

/** What the module asks of the page it prints. */
internal object PageScripts {
    /** Loads the pictures a page puts off until someone scrolls to them. */
    const val PREPARE = "for (const picture of document.images) picture.loading = 'eager'"

    const val IS_READY = "document.readyState === 'complete' && document.fonts.status === 'loaded' && " +
        "[...document.images].every((picture) => picture.complete)"

    /** Uses the rules for print, since the module draws the page as a screen shows it. */
    const val USE_PRINT_RULES = """(() => {
  const use = (media) => {
    const text = media.mediaText;
    if (/\bprint\b/.test(text)) media.mediaText = text.replace(/\bprint\b/g, 'all');
    else if (/\bscreen\b/.test(text) && !/\bnot screen\b/.test(text)) media.mediaText = 'not all';
  };
  for (const sheet of document.styleSheets) {
    use(sheet.media);
    let rules = [];
    try {
      rules = sheet.cssRules;
    } catch {
      // The page may not read a sheet of another site.
    }
    for (const rule of rules) if (rule instanceof CSSMediaRule) use(rule.media);
  }
})()"""

    /**
     * Cuts the page into sheets of [height] CSS pixels, between lines of text and around pictures,
     * table rows, and what `break-inside: avoid` keeps together, and lists the words of each.
     */
    fun layOut(height: Double) = "($LAY_OUT)($height)"

    /** Moves the page so that [top] is where it starts. */
    fun moveTo(top: Double) = "document.documentElement.style.transform = 'translateY(${-top}px)'"

    private const val LAY_OUT = """(height) => {
  const root = document.documentElement;
  // Set before measuring: it changes what fixed and absolute elements are placed in.
  root.style.transform = 'translateY(0)';
  const boxes = [];
  const breaks = [];
  const words = [];
  const keep = (rect) => {
    if (rect.width > 0 && rect.height > 0) boxes.push([rect.top, rect.bottom]);
  };
  const forced = /^(always|page|left|right|recto|verso)$/;
  for (const element of document.querySelectorAll('body, body *')) {
    const style = getComputedStyle(element);
    if (style.display === 'none') continue;
    const rect = element.getBoundingClientRect();
    if (forced.test(style.breakBefore)) breaks.push(rect.top);
    if (forced.test(style.breakAfter)) breaks.push(rect.bottom);
    const whole = element.matches('img, svg, canvas, video, iframe, object, input, button, select, tr');
    if (whole || /^avoid(-page)?$/.test(style.breakInside)) keep(rect);
  }
  const range = document.createRange();
  const add = (node, start, end, text) => {
    range.setStart(node, start);
    range.setEnd(node, end);
    const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
    if (rects.length === 1) {
      const {left, top, width, height} = rects[0];
      keep(rects[0]);
      words.push([text, left, top, width, height]);
    } else if (rects.length > 1) {
      // A long word, or Chinese or Japanese, that goes on in the next line.
      let at = start;
      for (const character of node.data.slice(start, end)) {
        if (character.length < end - start) add(node, at, at + character.length, character);
        at += character.length;
      }
    }
  };
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const node = texts.currentNode;
    if (getComputedStyle(node.parentElement).visibility !== 'visible') continue;
    for (const match of node.data.matchAll(/(\S+)(\s?)/g)) {
      const end = match.index + match[1].length;
      add(node, match.index, end, match[1] + (match[2] && ' '));
    }
  }
  boxes.sort((a, b) => a[0] - b[0]);
  // A page shorter than its sheet reports the height of the sheet.
  const last = Math.max(root.getBoundingClientRect().bottom, boxes.reduce((most, box) => Math.max(most, box[1]), 0));
  const total = root.scrollHeight > height + 1 ? root.scrollHeight : Math.max(1, last);
  // A break after everything starts no page.
  const used = breaks.filter((at) => at > 1 && boxes.some((box) => box[1] > at + 1));
  const pages = [];
  let top = 0;
  do {
    let end = total - top <= height + 1 ? total : top + height;
    const next = Math.min(...used.filter((at) => at > top + 1), Infinity);
    if (next <= end) {
      end = next;
    } else if (end < total) {
      // Moves up while a line or a picture would be cut. One taller than a page is cut.
      for (let i = boxes.length - 1; i >= 0; i--) {
        const [start, bottom] = boxes[i];
        if (start < end && bottom > end + 0.5 && start > top + 1 && bottom - start <= height) end = start;
      }
    }
    const inside = words.filter((word) => {
      const middle = word[2] + word[4] / 2;
      return middle >= top && middle < end;
    });
    pages.push({
      top,
      height: Math.min(end - top, height),
      words: inside.map(([text, x, y, w, h]) => [text, x, y - top, w, h]),
    });
    top = end;
  } while (top < total);
  return pages;
}"""
}
