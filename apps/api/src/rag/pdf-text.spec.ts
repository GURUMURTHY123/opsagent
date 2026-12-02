import { itemsToText } from './pdf-text';

/** Build a pdf.js-like text item at x/y with a width proportional to its length. */
const item = (str: string, x: number, y: number, fontSize = 10) => ({
  str,
  transform: [fontSize, 0, 0, fontSize, x, y],
  width: str.length * fontSize * 0.5,
  height: fontSize,
});

describe('itemsToText', () => {
  it('joins per-letter items into words using horizontal gaps', () => {
    // "Hi there": letters 5 units wide, a real space gap of 4 units between words.
    const items = [item('H', 0, 100), item('i', 5, 100), item('t', 14, 100), item('h', 19, 100), item('e', 24, 100), item('r', 29, 100), item('e', 34, 100)];
    expect(itemsToText(items)).toBe('Hi there');
  });

  it('keeps per-word items separated by a space', () => {
    const items = [item('Water', 0, 100), item('heater', 30, 100)];
    expect(itemsToText(items)).toBe('Water heater');
  });

  it('starts a new line when the y position changes', () => {
    const items = [item('Line one', 0, 100), item('Line two', 0, 85)];
    expect(itemsToText(items)).toBe('Line one\nLine two');
  });

  it('does not double spaces when the item already carries one', () => {
    const items = [item('Water ', 0, 100), item('heater', 30, 100)];
    expect(itemsToText(items)).toBe('Water heater');
  });
});
