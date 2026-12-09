import { createCn } from "cn/config";

/**
 * The class-name merge, taught the app's type scale.
 *
 * The default config knows Tailwind's own sizes, so a size it does
 * not know is read as a COLOUR. `text-micro text-ink-muted` merged to
 * `text-ink-muted` and the size was dropped without a word: the text
 * stayed at the inherited 16px. The custom sizes are registered here
 * as font sizes, so a size and a colour can sit in the same class
 * list.
 *
 * The scale lives in `webui/src/styles/index.css`. When a step is
 * added there, it is added here too, and the test says so.
 */
export const cn = createCn({
  extend: {
    classGroups: {
      "font-size": [{ text: ["micro", "label", "body", "lead", "title", "figure", "display"] }],
    },
  },
});
