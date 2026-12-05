/**
 * @jest-environment jsdom
 */

import { HeadlessSuperConverter } from './HeadlessSuperConverter'
import { EvernoteConverter } from '@standardnotes/ui-services/src/Import/EvernoteConverter/EvernoteConverter'
import { checkboxEnex, highlightEnex } from '@standardnotes/ui-services/src/Import/EvernoteConverter/testData'
import { SPAN_FONT_SIZE_ATTRIBUTE } from '@standardnotes/ui-services/src/Import/HighlightSpanImport'
import { GenerateUuid } from '@standardnotes/services'
import { PureCryptoInterface } from '@standardnotes/sncrypto-common'

describe('HeadlessSuperConverter', () => {
  it('imports mark tags as highlight format', () => {
    const converter = new HeadlessSuperConverter()
    const superString = converter.convertOtherFormatToSuperString('<p><mark>Line 2</mark></p>', 'html', {
      html: {
        addLineBreaks: false,
      },
    })

    expect(superString).toContain('"format":128')
  })

  it('imports Evernote highlight spans as highlight format with background color', () => {
    const converter = new HeadlessSuperConverter()
    const superString = converter.convertOtherFormatToSuperString(
      '<p><span style="--en-highlight:yellow;background-color: #ffef9e;">Line 2</span></p>',
      'html',
      {
        html: {
          addLineBreaks: false,
        },
      },
    )

    expect(superString).toContain('"format":128')
    expect(superString).toContain('background-color')
  })

  it('imports font size from spans carrying the Evernote font size attribute', () => {
    const converter = new HeadlessSuperConverter()
    const superString = converter.convertOtherFormatToSuperString(
      `<p><span ${SPAN_FONT_SIZE_ATTRIBUTE}="14pt"><strong><u>General:</u></strong></span></p>`,
      'html',
      {
        html: {
          addLineBreaks: false,
        },
      },
    )

    expect(superString).toContain('"format":9')
    expect(superString).toContain('font-size: 14pt')
  })

  it('does not import font size or formatting from unmarked spans, so pasted/other HTML is unchanged', () => {
    const converter = new HeadlessSuperConverter()
    const superString = converter.convertOtherFormatToSuperString(
      '<p><span style="font-size: 11pt; font-family: Arial;">Pasted</span></p>',
      'html',
      {
        html: {
          addLineBreaks: false,
        },
      },
    )

    expect(superString).not.toContain('font-size')
  })

  it('imports legacy -evernote-highlight spans as highlight format', () => {
    const converter = new HeadlessSuperConverter()
    const superString = converter.convertOtherFormatToSuperString(
      '<p><span style="background-color: rgb(255, 250, 165);-evernote-highlight:true;">Line 2</span></p>',
      'html',
      {
        html: {
          addLineBreaks: false,
        },
      },
    )

    expect(superString).toContain('"format":128')
  })

  it('imports Evernote checkbox lists as check list type', async () => {
    const crypto = {
      generateUUID: () => String(Math.random()),
    } as unknown as PureCryptoInterface
    const generateUuid = new GenerateUuid(crypto)
    const superConverter = new HeadlessSuperConverter()
    const evernoteConverter = new EvernoteConverter(generateUuid)

    const readFileAsText = async (file: File) => file as unknown as string

    const { successful } = await evernoteConverter.convert(checkboxEnex as unknown as File, {
      insertNote: async ({ text }) => ({ content: { text } }) as never,
      insertTag: async () => ({ content: { references: [] } }) as never,
      convertHTMLToSuper: (html, options) =>
        superConverter.convertOtherFormatToSuperString(html, 'html', { html: options }),
      convertMarkdownToSuper: jest.fn(),
      readFileAsText,
      canUseSuper: true,
      canUploadFiles: false,
      uploadFile: async () => void 0,
      linkItems: async () => void 0,
      cleanupItems: async () => void 0,
    })

    const superString = (successful?.[0] as unknown as { content: { text: string } }).content.text
    expect(superString).toContain('"listType":"check"')
  })

  it('exports imported Evernote highlights as mark elements', async () => {
    const crypto = {
      generateUUID: () => String(Math.random()),
    } as unknown as PureCryptoInterface
    const generateUuid = new GenerateUuid(crypto)
    const superConverter = new HeadlessSuperConverter()
    const evernoteConverter = new EvernoteConverter(generateUuid)

    const readFileAsText = async (file: File) => file as unknown as string

    const { successful } = await evernoteConverter.convert(highlightEnex as unknown as File, {
      insertNote: async ({ text }) => ({ content: { text } }) as never,
      insertTag: async () => ({ content: { references: [] } }) as never,
      convertHTMLToSuper: (html, options) =>
        superConverter.convertOtherFormatToSuperString(html, 'html', { html: options }),
      convertMarkdownToSuper: jest.fn(),
      readFileAsText,
      canUseSuper: true,
      canUploadFiles: false,
      uploadFile: async () => void 0,
      linkItems: async () => void 0,
      cleanupItems: async () => void 0,
    })

    const superString = (successful?.[0] as unknown as { content: { text: string } }).content.text
    expect(superString).toContain('"format":128')
    expect(superString).toContain('background-color')
  })

  it('keeps a pipe inside a markdown table cell through export and import', async () => {
    const converter = new HeadlessSuperConverter()
    const markdown = '| a | yes\\|no | c |\n| 1 | 2 | 3 |'

    const superString = converter.convertOtherFormatToSuperString(markdown, 'md')
    const cellTexts = (JSON.stringify(JSON.parse(superString)).match(/"text":"[^"]*"/g) ?? []).map((t) =>
      t.slice(8, -1).trim(),
    )
    expect(cellTexts).toEqual(['a', 'yes|no', 'c', '1', '2', '3'])

    const exported = await converter.convertSuperStringToOtherFormat(superString, 'md')
    expect(exported).toMatch(/\|\s*a\s*\|\s*yes\\\|no\s*\|\s*c\s*\|/)
  })

  it('imports audio with a type from HTML as audio, with its file name', () => {
    const converter = new HeadlessSuperConverter()
    const superString = converter.convertOtherFormatToSuperString(
      '<audio controls data-file-name="talk.m4a"><source src="data:audio/mp4;base64,AAAA" type="audio/mp4"></audio>',
      'html',
      { html: { addLineBreaks: false } },
    )

    expect(superString).toContain('"mimeType":"audio/mp4"')
    expect(superString).toContain('"fileName":"talk.m4a"')
  })

  it('imports a web image from HTML as a remote image, and an embedded one as an inline file', () => {
    const converter = new HeadlessSuperConverter()
    const superString = converter.convertOtherFormatToSuperString(
      '<p><img src="https://example.com/photo.jpg" alt="photo"></p><p><img src="data:image/png;base64,AAAA"></p>',
      'html',
      { html: { addLineBreaks: false } },
    )

    expect(superString).toContain('"src":"https://example.com/photo.jpg"')
    expect(superString).toContain('"type":"unencrypted-image"')
    expect(superString).toContain('"type":"inline-file"')
  })

  it('imports one line of HTML with a link and a line break as one paragraph', () => {
    const converter = new HeadlessSuperConverter()
    const superString = converter.convertOtherFormatToSuperString(
      'Hello <a href="https://example.com">link</a> world<br>next line',
      'html',
      { html: { addLineBreaks: false } },
    )

    const paragraphs = JSON.parse(superString).root.children.filter(
      (node: { type: string; children: unknown[] }) => node.type === 'paragraph' && node.children.length > 0,
    )
    expect(paragraphs).toHaveLength(1)
    expect(paragraphs[0].children.map((child: { type: string }) => child.type)).toEqual([
      'text',
      'link',
      'text',
      'linebreak',
      'text',
    ])
  })

  it('keeps backslashes and pipes in markdown table cells through export and import', async () => {
    const converter = new HeadlessSuperConverter()
    const markdown = '| ends with \\\\ | a\\|b | c |\n| 1 | 2 | 3 |'

    const superString = converter.convertOtherFormatToSuperString(markdown, 'md')
    const cellTexts = (JSON.stringify(JSON.parse(superString)).match(/"text":"(?:[^"\\]|\\.)*"/g) ?? []).map((t) =>
      JSON.parse(t.slice(7)),
    )
    expect(cellTexts).toEqual(['ends with \\', 'a|b', 'c', '1', '2', '3'])

    const exported = await converter.convertSuperStringToOtherFormat(superString, 'md')
    expect(converter.convertOtherFormatToSuperString(exported, 'md')).toEqual(superString)
  })

  describe('markdown export of formatting', () => {
    const roundTrip = async (markdown: string) => {
      const converter = new HeadlessSuperConverter()
      return converter.convertSuperStringToOtherFormat(converter.convertOtherFormatToSuperString(markdown, 'md'), 'md')
    }

    it('closes bold around a link in a fully bold line, and keeps it bold on re-import', async () => {
      const text = (t: string) => ({
        detail: 0,
        format: 1,
        mode: 'normal',
        style: '',
        text: t,
        type: 'text',
        version: 1,
      })
      const superString = JSON.stringify({
        root: {
          children: [
            {
              children: [
                text('pre '),
                {
                  children: [text('link')],
                  direction: 'ltr',
                  format: '',
                  indent: 0,
                  type: 'link',
                  version: 1,
                  rel: null,
                  target: null,
                  title: null,
                  url: 'https://x.com',
                },
                text(' post'),
              ],
              direction: 'ltr',
              format: '',
              indent: 0,
              type: 'paragraph',
              version: 1,
            },
          ],
          direction: 'ltr',
          format: '',
          indent: 0,
          type: 'root',
          version: 1,
        },
      })
      const converter = new HeadlessSuperConverter()

      const markdown = await converter.convertSuperStringToOtherFormat(superString, 'md')
      expect(markdown).toBe('**pre** [**link**](https://x.com) **post**')
      expect(converter.convertOtherFormatToSuperString(markdown, 'md')).not.toContain('"text":"**')
    })

    it('puts code backticks inside bold', async () => {
      expect(await roundTrip('a **`x`** b')).toBe('a **`x`** b')
    })
  })

  it('treats only real Super content as a valid Super string', () => {
    const converter = new HeadlessSuperConverter()
    expect(converter.isValidSuperString('{"key":"value"}')).toBe(false)
    expect(converter.isValidSuperString('[]')).toBe(false)
    expect(converter.isValidSuperString(converter.convertOtherFormatToSuperString('hello', 'md'))).toBe(true)
  })
})
