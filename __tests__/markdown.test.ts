import {PARSER, withoutImageNotes} from '../src/Markdown';

const html = (s: string) => PARSER.render(s).trim();

test('bold around a mark alone, after an address, leaves no asterisks', () => {
  expect(html('**Before that, on** http://a.test:4830**:** the pie chart')).toBe('<p><strong>Before that, on</strong> <a href="http://a.test:4830">http://a.test:4830</a>: the pie chart</p>');
  expect(html('**See** http://a.test/x**.**')).toBe('<p><strong>See</strong> <a href="http://a.test/x">http://a.test/x</a>.</p>');
});

test('bold and addresses together stay as they were', () => {
  expect(html('**On http://a.test:4830:** the pie')).toBe('<p><strong>On <a href="http://a.test:4830">http://a.test:4830</a>:</strong> the pie</p>');
  expect(html('**http://a.test** and `a**:**b`')).toBe('<p><strong><a href="http://a.test">http://a.test</a></strong> and <code>a**:**b</code></p>');
});

test("the harness's note about a picture it read is taken out, only as a whole line of that shape", () => {
  const note = '[Image: original 2560x960, displayed at 2000x750. Multiply coordinates by 1.28 to map to original image.]';
  expect(withoutImageNotes(`${note}\n\n**Clip:** 10:30`)).toBe('\n**Clip:** 10:30');
  expect(withoutImageNotes(`Before\n  ${note}  \nAfter`)).toBe('Before\nAfter');
  expect(withoutImageNotes(`Done.\n${note}`)).toBe('Done.\n');
  expect(withoutImageNotes('[Image: original 40x30, displayed at 40x30. Multiply coordinates by 1 to map to original image.]')).toBe('');
  // Inside a sentence, or of another shape, it is the writer's own words.
  for (const kept of [`It said ${note} to me`, `${note} and more`, '[Image: original 2560x960]', '[Image: a cat]', 'No note here']) expect(withoutImageNotes(kept)).toBe(kept);
});
