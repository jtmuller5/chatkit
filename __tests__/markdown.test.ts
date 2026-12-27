import {PARSER} from '../src/Markdown';

const html = (s: string) => PARSER.render(s).trim();

test('bold around a mark alone, after an address, leaves no asterisks', () => {
  expect(html('**Before that, on** http://a.test:4830**:** the pie chart')).toBe('<p><strong>Before that, on</strong> <a href="http://a.test:4830">http://a.test:4830</a>: the pie chart</p>');
  expect(html('**See** http://a.test/x**.**')).toBe('<p><strong>See</strong> <a href="http://a.test/x">http://a.test/x</a>.</p>');
});

test('bold and addresses together stay as they were', () => {
  expect(html('**On http://a.test:4830:** the pie')).toBe('<p><strong>On <a href="http://a.test:4830">http://a.test:4830</a>:</strong> the pie</p>');
  expect(html('**http://a.test** and `a**:**b`')).toBe('<p><strong><a href="http://a.test">http://a.test</a></strong> and <code>a**:**b</code></p>');
});
