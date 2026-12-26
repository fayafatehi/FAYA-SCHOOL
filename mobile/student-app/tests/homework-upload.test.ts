/**
 * M4: the homework file part must satisfy the INSTALLED Expo fetch converter.
 *
 * expo's fetch (node_modules/expo/src/winter/fetch/convertFormData.ts) throws
 * "Unsupported FormDataPart implementation" for React Native's
 * { uri, name, type } parts — its accepted shape is an object exposing
 * bytes() plus name/type for the part headers. This test runs the real
 * installed converter (expo/build/winter/fetch/convertFormData.js) on the
 * built form; on the old code the filename/bytes assertions fail because the
 * { uri } part never converts.
 */
jest.mock('@/lib/session-store', () => ({
  getSessionCookieAsync: jest.fn(async () => 'stored-session-token'),
  setSessionCookie: jest.fn(),
  clearSessionCookie: jest.fn(),
  setMfaCookie: jest.fn(),
  getMfaCookieAsync: jest.fn(async () => null),
  clearMfaCookie: jest.fn(),
  clearAllCookies: jest.fn(),
  peekSessionCookie: jest.fn(() => 'stored-session-token'),
}));

import { convertFormDataAsync } from 'expo/src/winter/fetch/convertFormData';
import { buildSubmissionFormData } from '@/lib/homework-submit';
import type { SubmissionDraft } from '@/lib/types';

const FILE_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e]); // "%PDF-1."

const reader = async (uri: string): Promise<Uint8Array> => {
  if (uri !== 'file:///cache/report.pdf') throw new Error(`unexpected uri: ${uri}`);
  return FILE_BYTES;
};

/**
 * Minimal stand-in for the app runtime's FormData: expo's installFormDataPatch
 * makes RN's FormData store append() values raw and exposes entries() over
 * them (node_modules/expo/src/winter/FormData.ts) — exactly what this
 * recorder does. The CONVERTER below is the real installed code.
 */
function rnStyleForm(): { append: (name: string, value: unknown) => void; entries: () => IterableIterator<[string, unknown]> } {
  const parts: Array<[string, unknown]> = [];
  return {
    append: (name, value) => {
      parts.push([name, value]);
    },
    *entries(): IterableIterator<[string, unknown]> {
      for (const [name, value] of parts) yield [name, value];
    },
  };
}

describe('hand-in file part through the installed expo converter', () => {
  it('converts without throwing and carries name, type and bytes', async () => {
    const draft: SubmissionDraft = {
      content: 'See attachment',
      file: {
        uri: 'file:///cache/report.pdf',
        name: 'report.pdf',
        size: FILE_BYTES.byteLength,
        mimeType: 'application/pdf',
      },
    };
    const form = await buildSubmissionFormData(draft, { readFile: reader, factory: rnStyleForm });
    const { body, boundary } = await convertFormDataAsync(form as never);
    const text = new TextDecoder().decode(body);
    expect(text).toContain(boundary);
    expect(text).toContain('name="content"');
    expect(text).toContain('See attachment');
    expect(text).toContain('filename="report.pdf"');
    expect(text).toContain('content-type: application/pdf');
    expect(text).toContain('%PDF-1.');
  });

  it('uses a generic content type when the picker reports none', async () => {
    const draft: SubmissionDraft = {
      content: '',
      file: { uri: 'file:///cache/x.bin', name: 'x.bin', size: 2, mimeType: null },
    };
    const form = await buildSubmissionFormData(draft, {
      readFile: async () => new Uint8Array([1, 2]),
      factory: rnStyleForm,
    });
    const { body } = await convertFormDataAsync(form as never);
    const text = new TextDecoder().decode(body);
    expect(text).toContain('filename="x.bin"');
    expect(text).toContain('content-type: application/octet-stream');
  });

  it('still builds text-only submissions without a file part', async () => {
    const form = await buildSubmissionFormData(
      { content: 'Only text', file: null },
      { factory: rnStyleForm },
    );
    const { body } = await convertFormDataAsync(form as never);
    const text = new TextDecoder().decode(body);
    expect(text).toContain('Only text');
    expect(text).not.toContain('filename=');
  });
});
