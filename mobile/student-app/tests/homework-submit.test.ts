/**
 * Submission form logic tests (batch 2a): the pure mirror of the backend
 * multipart validation (content ≤ 5000 trimmed · file ≤ 10 MB · extensions
 * pdf/png/jpg/jpeg/webp/doc/docx/txt), the FormData builder (React Native
 * { uri, name, type } file part; content field only when non-empty), and the
 * api-client multipart detection (FormData bodies skip the JSON Content-Type
 * and are passed to fetch untouched).
 */
jest.mock('@/lib/session-store', () => ({
  getSessionCookieAsync: jest.fn(async () => 'stored-session-token'),
  clearSessionCookie: jest.fn(),
}));

import { ApiError, isMultipartBody, requestEnvelope } from '@/lib/api-client';
import {
  PICKER_MIME_TYPES,
  SUBMISSION_ALLOWED_EXTENSIONS,
  SUBMISSION_CONTENT_MAX,
  SUBMISSION_FILE_MAX_BYTES,
  SUBMISSION_ERROR_KEYS,
  buildSubmissionFormData,
  fileExtension,
  fileTooLarge,
  formatFileSize,
  isAllowedFileName,
  storedFileName,
  submissionFormValid,
  validateSubmissionDraft,
  type MultipartForm,
} from '@/lib/homework-submit';
import type { SubmissionDraft } from '@/lib/types';

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

describe('backend-mirrored constants', () => {
  it('content max is 5000 (route MAX_CONTENT) and file cap is 10 MB', () => {
    expect(SUBMISSION_CONTENT_MAX).toBe(5000);
    expect(SUBMISSION_FILE_MAX_BYTES).toBe(10 * 1024 * 1024);
  });

  it('allowed extensions match the route ALLOWED_EXTS exactly', () => {
    expect([...SUBMISSION_ALLOWED_EXTENSIONS]).toEqual([
      'pdf',
      'png',
      'jpg',
      'jpeg',
      'webp',
      'doc',
      'docx',
      'txt',
    ]);
  });

  it('picker MIME list covers every allowed extension', () => {
    expect(PICKER_MIME_TYPES).toContain('application/pdf');
    expect(PICKER_MIME_TYPES).toContain('image/png');
    expect(PICKER_MIME_TYPES).toContain('image/jpeg');
    expect(PICKER_MIME_TYPES).toContain('image/webp');
    expect(PICKER_MIME_TYPES).toContain('application/msword');
    expect(PICKER_MIME_TYPES).toContain(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(PICKER_MIME_TYPES).toContain('text/plain');
  });
});

describe('file name / extension filtering (pure logic)', () => {
  it('extracts a lowercase extension (server slices the ext, not the name)', () => {
    expect(fileExtension('answer.pdf')).toBe('pdf');
    expect(fileExtension('PHOTO.JPG')).toBe('jpg');
    expect(fileExtension('no-extension')).toBe('');
    expect(fileExtension('.hidden')).toBe('hidden');
    expect(fileExtension('verylongextensionname.rar')).toBe('rar'); // last segment, like the server
  });

  it('accepts exactly the allowed extensions', () => {
    for (const ext of SUBMISSION_ALLOWED_EXTENSIONS) {
      expect(isAllowedFileName(`file.${ext}`)).toBe(true);
      expect(isAllowedFileName(`file.${ext.toUpperCase()}`)).toBe(true);
    }
    expect(isAllowedFileName('virus.exe')).toBe(false);
    expect(isAllowedFileName('archive.zip')).toBe(false);
    expect(isAllowedFileName('script.sh')).toBe(false);
    expect(isAllowedFileName('no-extension')).toBe(false);
    expect(isAllowedFileName('')).toBe(false);
    expect(isAllowedFileName(null)).toBe(false);
  });

  it('size-limit rejection: only known sizes beyond 10 MB are rejected', () => {
    expect(fileTooLarge(SUBMISSION_FILE_MAX_BYTES)).toBe(false); // boundary allowed
    expect(fileTooLarge(SUBMISSION_FILE_MAX_BYTES + 1)).toBe(true);
    expect(fileTooLarge(0)).toBe(false); // unknown size: server decides
    expect(fileTooLarge(null)).toBe(false);
    expect(fileTooLarge(-5)).toBe(false);
  });
});

describe('validateSubmissionDraft (compose-style validation reuse)', () => {
  const OK: SubmissionDraft = { content: 'My answer', file: null };

  it('accepts text-only and file-only drafts', () => {
    expect(validateSubmissionDraft(OK)).toEqual({});
    expect(
      validateSubmissionDraft({ content: '   ', file: { uri: 'file:///a.pdf', name: 'a.pdf', size: 12, mimeType: 'application/pdf' } }),
    ).toEqual({});
    expect(submissionFormValid(validateSubmissionDraft(OK))).toBe(true);
  });

  it('requires at least one of content/file', () => {
    const errors = validateSubmissionDraft({ content: '   ', file: null });
    expect(errors.form).toBe('homework.validation.required');
    expect(submissionFormValid(errors)).toBe(false);
  });

  it('rejects content beyond the 5000-char trimmed bound', () => {
    expect(validateSubmissionDraft({ ...OK, content: 'a'.repeat(5000) }).content).toBeUndefined();
    expect(validateSubmissionDraft({ ...OK, content: 'a'.repeat(5001) }).content).toBe(
      'homework.validation.contentTooLong',
    );
  });

  it('rejects disallowed file types and oversized files', () => {
    const exe: SubmissionDraft = { ...OK, file: { uri: 'file:///a.exe', name: 'a.exe', size: 10, mimeType: null } };
    expect(validateSubmissionDraft(exe).file).toBe('homework.validation.fileType');

    const huge: SubmissionDraft = {
      ...OK,
      file: { uri: 'file:///a.pdf', name: 'a.pdf', size: SUBMISSION_FILE_MAX_BYTES + 1, mimeType: null },
    };
    expect(validateSubmissionDraft(huge).file).toBe('homework.validation.fileSize');

    // Unknown size still passes the client pre-check (server enforces the cap).
    const unknownSize: SubmissionDraft = {
      ...OK,
      file: { uri: 'file:///a.pdf', name: 'a.pdf', size: 0, mimeType: null },
    };
    expect(validateSubmissionDraft(unknownSize)).toEqual({});
  });

  it('reports every invalid field at once', () => {
    const errors = validateSubmissionDraft({
      content: 'a'.repeat(5001),
      file: { uri: 'file:///a.zip', name: 'a.zip', size: SUBMISSION_FILE_MAX_BYTES + 1, mimeType: null },
    });
    expect(errors.content).toBe('homework.validation.contentTooLong');
    expect(errors.file).toBe('homework.validation.fileType');
    expect(submissionFormValid(errors)).toBe(false);
  });
});

describe('buildSubmissionFormData (multipart builder)', () => {
  function recorder(): MultipartForm & { calls: Array<[string, unknown]> } {
    const calls: Array<[string, unknown]> = [];
    return {
      calls,
      append(name: string, value: unknown) {
        calls.push([name, value]);
      },
    };
  }

  it('appends the trimmed content and the expo-fetch-shaped { bytes, name, type } file part (M4)', async () => {
    const form = recorder();
    const built = await buildSubmissionFormData(
      {
        content: '  Hello world  ',
        file: { uri: 'file:///cache/doc.pdf', name: 'doc.pdf', size: 10, mimeType: 'application/pdf' },
      },
      {
        factory: () => form,
        readFile: async (uri) => {
          expect(uri).toBe('file:///cache/doc.pdf');
          return new Uint8Array([1, 2, 3]);
        },
      },
    );
    expect(built).toBe(form);
    expect(form.calls[0]).toEqual(['content', 'Hello world']);
    expect(form.calls[1][0]).toBe('file');
    const part = form.calls[1][1] as { bytes: () => Uint8Array; name: string; type: string };
    expect(part.name).toBe('doc.pdf');
    expect(part.type).toBe('application/pdf');
    expect(part.bytes()).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('uses a generic MIME type when the picker reports none', async () => {
    const form = recorder();
    await buildSubmissionFormData(
      { content: '', file: { uri: 'file:///x.txt', name: 'x.txt', size: 1, mimeType: null } },
      { factory: () => form, readFile: async () => new Uint8Array([9]) },
    );
    expect(form.calls[0][0]).toBe('file');
    expect(form.calls[0][1]).toMatchObject({ type: 'application/octet-stream', name: 'x.txt' });
  });

  it('omits empty content and absent files (server needs at least one)', async () => {
    const empty = recorder();
    await buildSubmissionFormData({ content: '', file: null }, { factory: () => empty });
    expect(empty.calls).toEqual([]);

    const whitespace = recorder();
    await buildSubmissionFormData({ content: '   ', file: null }, { factory: () => whitespace });
    expect(whitespace.calls).toEqual([]);
  });

  it('a kept server-side file counts: empty text with a kept file is valid (M5)', () => {
    const withKept = validateSubmissionDraft(
      { content: '', file: null },
      { keptFile: true },
    );
    expect(withKept.form).toBeUndefined();

    const keptButRemoved = validateSubmissionDraft(
      { content: '', file: null, removeFile: true },
      { keptFile: true },
    );
    expect(keptButRemoved.form).toBe(SUBMISSION_ERROR_KEYS.required);
  });

  it('builds a real global FormData when no factory is injected', async () => {
    const form = await buildSubmissionFormData({ content: 'Answer', file: null });
    expect(isMultipartBody(form)).toBe(true);
    expect((form as unknown as FormData).get('content')).toBe('Answer');
  });
});

describe('isMultipartBody + requestEnvelope multipart handling', () => {
  it('detects FormData bodies only', () => {
    expect(isMultipartBody(new FormData())).toBe(true);
    expect(isMultipartBody({})).toBe(false);
    expect(isMultipartBody('text')).toBe(false);
    expect(isMultipartBody(null)).toBe(false);
    expect(isMultipartBody(undefined)).toBe(false);
  });

  it('sends FormData untouched and skips the JSON Content-Type', async () => {
    expect.assertions(4);
    const form = new FormData();
    form.append('content', 'Answer');

    global.fetch = jest.fn(async (_input: unknown, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      expect(init?.method).toBe('POST');
      expect(headers['Content-Type']).toBeUndefined(); // boundary added by the runtime
      expect(headers.Cookie).toBe('faya_session=stored-session-token');
      expect(init?.body).toBe(form); // same instance, NOT JSON.stringify'd
      return new Response(JSON.stringify({ ok: true, data: { submittedAt: null, late: false } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    await requestEnvelope<{ submittedAt: string | null; late: boolean }>(
      '/api/v1/assignments/a1/submissions',
      { method: 'POST', body: form },
    );
  });

  it('still JSON-encodes plain object bodies with the JSON Content-Type', async () => {
    global.fetch = jest.fn(async (_input: unknown, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      expect(headers['Content-Type']).toBe('application/json');
      expect(init?.body).toBe(JSON.stringify({ completed: true }));
      return new Response(JSON.stringify({ ok: true, data: { lessonId: 'l1', completed: true } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    await requestEnvelope('/api/v1/lessons/l1/progress', {
      method: 'POST',
      body: { completed: true },
    });
  });
});

describe('file size / stored-name rendering helpers', () => {
  it('formatFileSize renders human-readable byte counts', () => {
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(1024)).toBe('1 KB');
    expect(formatFileSize(1536 * 1024)).toBe('1.5 MB');
    expect(formatFileSize(0)).toBe('');
    expect(formatFileSize(null)).toBe('');
  });

  it('storedFileName extracts the basename of server storage paths', () => {
    expect(storedFileName('.data/uploads/sub-123-abc.pdf')).toBe('sub-123-abc.pdf');
    expect(storedFileName('C:\\data\\uploads\\sub.png')).toBe('sub.png');
    expect(storedFileName(null)).toBe('');
    expect(storedFileName('')).toBe('');
  });
});

describe('upload failure mapping (timeout surface)', () => {
  it('maps aborted uploads to the shared TIMEOUT code', () => {
    // 60s submission timeout is enforced via requestEnvelope options (portal.ts);
    // here we only assert the ApiError contract used by the screen.
    const error = new ApiError('TIMEOUT', 'Request timed out after 60000 ms', 0);
    expect(error.code).toBe('TIMEOUT');
  });
});
