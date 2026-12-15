---
name: chat-ui-quality
description: Build a chat page to the standard of a shipped product (ChatGPT, Claude), not a form under a hero. Use when a page has a message field beneath an orb, a 3D scene or a hero image, when answers land in a caption strip, or when a chat looks site-made and breaks on a phone held on its side.
---

# Chat UI quality

A chat page is judged in three seconds, and almost always on a phone. What
makes one read as a product rather than as a page with a form is not the
animation: it is that a conversation exists, that every turn has a place, and
that the field is the last thing in the stack instead of a box in a card.

The reference implementation of everything below is the `Aigameria` repository:
`index.html`, `src/styles.css` and `src/main.js`. Read them before writing a
chat page from scratch, and copy their shape, not their colours.

## The shape, from the bottom up

1. **The composer** is a single pill on the bottom edge: attach, the message
   field, a voice button, send. It sits above the safe area, is centred, and is
   never taller than three lines of text before it stops growing.
2. **The conversation** is a scroll region directly above it, growing upward,
   capped so it never covers the top half of the page. The newest turn is in
   reach; a reader who scrolled up to read stays where they put themselves.
3. **A status line** above the conversation says what the page is doing, in one
   short word. It is a pill, not a title, and it is the only thing that is
   always uppercase.
4. **The hero** (orb, scene, illustration) keeps the rest of the page and is
   never covered by the conversation. Everything that floats over it is glass
   and light: no opaque cards, no hard borders.

## Every turn has a place

- The reader's own message is a bubble on the right, light glass with dark
  text, its own newlines kept.
- The answer is a bubble on the left, dark glass with light text, and it is
  written the way a model writes: **paragraphs, headings, lists, quotes, code
  and links** are rendered, and everything else is escaped first, so a stray
  `<` is a `<` and never markup.
- While the model works, three dots at the beat of the status light sit in an
  answer bubble. They are removed the moment the first words arrive: never a
  spinner over the page, never a second empty bubble.
- What went wrong is a turn too, tinted for a warning, in the conversation.
  A transient notice (a permission, a microphone, an upload) stays in the small
  caption strip instead, because it is not part of the conversation.
- A media answer is the answer's text as a turn, and then the media itself.
- Every new turn animates once, eight pixels up, in a quarter of a second. It
  never animates while the reader is reading the ones before.

## The composer is not a form

- One pill, one border, no nested boxes: the field inside has no border and no
  background of its own, so the words are the only thing that shows.
- The send button is a circle the width of the button row, filled with the
  accent while there is anything to send, and greyed out and untappable while
  there is nothing. It is disabled, not hidden, so the row never jumps.
- `Enter` sends, `Shift` and `Enter` is a new line, and a composer that is
  still composing with an input method never sends.
- The field grows with what is typed and stops at a set height. After sending
  it is one line again.
- Attachment chips sit above the field: a thumbnail for an image, a word for
  anything else, a name, and a remove that takes a whole finger to hit.
- Voice fills the field with words, so the send button becomes usable while
  the microphone listens, and what was said stays there to be put right.

## What a finished chat does with a phone

- **360 to 430 points wide, upright.** The conversation takes 42 percent of
  the height, the bubbles 92 percent of the width, and nothing is cut by the
  safe area at the bottom.
- **Under 560 points** the paddings come in, the conversation shortens, and an
  assistant bubble still fits a long word without a sideways scroll:
  `overflow-wrap: anywhere` on the bubble.
- **Under 620 points tall** (a phone with the keyboard up) the conversation
  takes a third of the height and the bubbles lose a point of size. The hero
  keeps what is left, and the field never drops below the keyboard.
- **On its side, under 500 points tall** the side paddings take the notch
  insets, the conversation takes 40 percent, the bubbles 78 percent, the status
  pill shrinks, and every control is 34 points so the row still fits.
- **A tablet or a computer** keeps everything centred in one column (620
  points), the conversation reaching half the height, never full width.
- **Every scroll region has a touch size, every control 38 points and up, and
  the page never scrolls sideways at any of these widths.**

## Colour, light and motion

- One glass material across the shell: a gradient fill, a bright rim, a top
  sheen, and a blurred backdrop on the large panels only. Controls inside a
  panel get a lighter fill without their own backdrop filter, because nested
  backdrop filters are not drawn reliably on iOS Safari.
- Answers are light on dark, the reader's own messages dark on light. The two
  never swap: the eye learns which side is which from the contrast alone.
- Links are the accent and underlined by a hairline, never the browser's blue.
- One animation language: the status light beats twice and rests, the dots beat
  at the same rate, a turn rises into place. Everything turns off under
  `prefers-reduced-motion: reduce`, and the scroll stops being smooth.

## Rules that keep it from looking site-made

- Never a caption strip as the answer area on a page that has a conversation.
- Never answers appended as plain text with no bubble and no place in the order.
- Never a composer that looks like a search field with a rectangular button.
- Never more than one bordered card around the field.
- Never a full width conversation on a computer, and never a bubble that spans
  the page.
- Never placeholder text that explains the page ("Type here to talk to the AI").
  The field says what to write, and the page says the rest by being it.
- Never a spinner, an overlay or a modal for "thinking".
- Never a fixed height conversation that covers the hero on a small phone.
- Never a disabled send that is hidden, moved, or replaced by an icon change
  the reader has to learn.

## Checking it before calling it done

1. Publish the page, then look at it at 390 by 780, at 430 by 932, at 360 by
   780 with the keyboard up, at 844 by 390 on its side, and at 1280 by 800.
2. Send a message that wraps three times, one with a list, one with a code
   block, one with a link, and one in a right to left language.
3. Watch the answer arrive: the dots must go, and the turn must land at the
   end without the page jumping.
4. Scroll up in a long conversation and send another message: the view must
   stay where the reader left it, and the new turn must not pull them down.
5. Send nothing, then type one letter: the send button must change state in
   the same frame, with no layout shift.
6. Fail a request on purpose: the error must appear as a turn, not as an
   overlay, and the page must keep working after it.
