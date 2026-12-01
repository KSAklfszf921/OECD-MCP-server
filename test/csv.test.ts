import { describe, expect, it } from 'vitest';
import { parseCsv } from '../src/csv.js';
import { cleanText } from '../src/text.js';

describe('parseCsv', () => {
  it('parses plain rows with LF and CRLF line endings', () => {
    expect(parseCsv('a,b\r\n1,2\n3,4\n')).toEqual([['a', 'b'], ['1', '2'], ['3', '4']]);
  });

  it('handles quoted fields with commas, quotes and newlines', () => {
    expect(parseCsv('x,"Growth rate, over 1 year","say ""hi""","two\nlines"\n')).toEqual([
      ['x', 'Growth rate, over 1 year', 'say "hi"', 'two\nlines'],
    ]);
  });

  it('keeps empty fields and a last row without newline', () => {
    expect(parseCsv('a,,c\n,,')).toEqual([['a', '', 'c'], ['', '', '']]);
  });

  it('strips a byte order mark', () => {
    expect(parseCsv('﻿a,b')).toEqual([['a', 'b']]);
  });
});

describe('cleanText', () => {
  it('removes HTML and decodes entities', () => {
    expect(cleanText('Health&nbsp;&amp; <a href="x">care</a><p />spending')).toBe('Health & care spending');
    expect(cleanText('Prices &ndash; 2020&#8211;2024 &#x2013; &unknown;')).toBe('Prices – 2020–2024 – &unknown;');
  });

  it('truncates at a word boundary', () => {
    const text = cleanText('one two three four five six seven', 15);
    expect(text.endsWith('…')).toBe(true);
    expect(text.length).toBeLessThanOrEqual(16);
  });

  it('returns an empty string for non-strings', () => {
    expect(cleanText(undefined)).toBe('');
  });
});
