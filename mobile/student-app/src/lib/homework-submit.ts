/**
 * Pure logic for the homework submission form (batch 2a).
 * Bounds mirror the backend route `assignments/[id]/submissions` exactly:
 *   content: trimmed ≤ 5000 chars · file: ≤ 10 MB · extensions
 *   pdf/png/jpg/jpeg/webp/doc/docx/txt
 * The backend answers 422 VALIDATION_ERROR on violations — every rule is
 * pre-validated here so the request only fires when it can succeed.
 * No react-native imports — this module is unit-tested with ts-jest.
 */
import type { TranslationKey } from '@/i18n/en';
import type { PickedFile, SubmissionDraft } from './types';

/** Backend MAX_CONTENT (see assignments/[id]/submissions/route.ts). */
export const SUBMISSION_CONTENT_MAX = 5000;
/** Backend MAX_SIZE: 10 MB in bytes. */
export const SUBMISSION_FILE_MAX_BYTES = 10 * 1024 * 1024;
/** Backend ALLOWED_EXTS (lowercase, no dots). */
export const SUBMISSION_ALLOWED_EXTENSIONS = [
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'doc',
  'docx',
  'txt',
] as const;

/**
 * MIME types handed to expo-document-picker (`type` option). Kept in sync
 * with SUBMISSION_ALLOWED_EXTENSIONS; the picked file is re-validated by
 * extension anyway (Android pickers can report loose MIME types).
 */
export const PICKER_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
] as const;

/** Lowercase extension of a file name ('' when there is none); max 8 chars like the server. */
export function fileExtension(name: string | null | undefined): string {
  const value = String(name ?? '');
  if (!value.includes('.')) return '';
  const ext = value.split('.').pop()!.trim().toLowerCase().slice(0, 8);
  return ext;
}

/** True when the file name carries one of the backend-allowed extensions. */
export function isAllowedFileName(name: string | null | undefined): boolean {
  const ext = fileExtension(name);
  if (ext.length === 0) return false;
  return (SUBMISSION_ALLOWED_EXTENSIONS as readonly string[]).includes(ext);
}

/** True when the size is known (positive) and beyond the backend 10 MB cap. */
export function fileTooLarge(size: number | null | undefined): boolean {
  const bytes = Number(size);
  if (!Number.isFinite(bytes) || bytes <= 0) return false; // unknown size: let the server decide
  return bytes > SUBMISSION_FILE_MAX_BYTES;
}

export type SubmissionFormErrors = {
  content?: TranslationKey;
  file?: TranslationKey;
  /** When neither text nor a file is provided. */
  form?: TranslationKey;
};

export const SUBMISSION_ERROR_KEYS = {
  contentTooLong: 'homework.validation.contentTooLong',
  fileType: 'homework.validation.fileType',
  fileSize: 'homework.validation.fileSize',
  required: 'homework.validation.required',
} as const;

/**
 * Client-side mirror of the backend validation (assignments/[id]/submissions):
 * content trimmed 0..5000 · optional file with allowed extension · file ≤ 10 MB ·
 * at least one of content/file. All messages are TranslationKeys.
 */
export function validateSubmissionDraft(
  draft: SubmissionDraft,
  options: { keptFile?: boolean } = {},
): SubmissionFormErrors {
  const errors: SubmissionFormErrors = {};
  const content = (draft?.content ?? '').trim();
  if (content.length > SUBMISSION_CONTENT_MAX) {
    errors.content = SUBMISSION_ERROR_KEYS.contentTooLong;
  }
  if (draft?.file) {
    if (!isAllowedFileName(draft.file.name)) {
      errors.file = SUBMISSION_ERROR_KEYS.fileType;
    } else if (fileTooLarge(draft.file.size)) {
      errors.file = SUBMISSION_ERROR_KEYS.fileSize;
    }
  }
  // M5: a kept server-side file counts — empty text with a kept file is fine.
  const keptFile = options.keptFile === true && draft?.removeFile !== true;
  if (content.length === 0 && !draft?.file && !keptFile) {
    errors.form = SUBMISSION_ERROR_KEYS.required;
  }
  return errors;
}

/** True when the errors object is empty (the draft can be submitted). */
export function submissionFormValid(errors: SubmissionFormErrors): boolean {
  return Object.keys(errors).length === 0;
}

/**
 * Minimal append-only surface shared by the web/undici FormData and the React
 * Native FormData — keeps buildSubmissionFormData testable in node without
 * a React Native runtime.
 */
export type MultipartForm = {
  append(name: string, value: unknown): void;
};

/**
 * M4: Expo 58's own fetch converts FormData bodies in JS
 * (node_modules/expo/src/winter/fetch/convertFormData.ts) and throws
 * "Unsupported FormDataPart implementation" for React Native's
 * { uri, name, type } file parts — its final branch accepts only values
 * exposing bytes() (or Blob instances). The installed converter takes the
 * part headers from the part's `name` (filename) and `type` (content-type)
 * fields, so the file part below carries the real name and MIME type.
 *
 * Builds the multipart body for POST /assignments/{id}/submissions:
 * - `content` field only when the trimmed text is non-empty;
 * - `file` part as { bytes(), name, type } — the bytes come from the picked
 *   file via `readFile` (default: fetch(uri) — the installed native fetch
 *   reads file:// URIs on Android (OkHttpFileUrlInterceptor.kt) and iOS
 *   (URLSession), so no extra package is needed).
 * The caller passes the result straight into apiFetch — the api client
 * detects FormData bodies and skips its JSON Content-Type header.
 */
export type UploadFilePart = {
  bytes: () => Uint8Array;
  name: string;
  type: string;
};

export type SubmissionFormOptions = {
  factory?: () => MultipartForm;
  readFile?: (uri: string) => Promise<Uint8Array>;
};

/** Reads the picked file with the app fetch (file:// is handled natively). */
async function defaultReadFile(uri: string): Promise<Uint8Array> {
  const response = await fetch(uri);
  if (!response.ok) {
    throw new Error(`Could not read the picked file (${response.status})`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

export async function buildSubmissionFormData(
  draft: SubmissionDraft,
  options: SubmissionFormOptions = {},
): Promise<MultipartForm> {
  const form = options.factory ? options.factory() : new FormData();
  const content = (draft?.content ?? '').trim();
  if (content.length > 0) form.append('content', content);
  if (draft?.removeFile === true) form.append('removeFile', '1');
  if (draft?.file) {
    const bytes = await (options.readFile ?? defaultReadFile)(draft.file.uri);
    const part: UploadFilePart = {
      bytes: () => bytes,
      name: draft.file.name,
      type: draft.file.mimeType ?? 'application/octet-stream',
    };
    form.append('file', part);
  }
  return form;
}

/** Renders a byte count as "820 KB" / "1.5 MB" / "12 B" for the file chip. */
export function formatFileSize(bytes: number | null | undefined): string {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '';
  if (value < 1024) return `${Math.round(value)} B`;
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

/** File name portion of a stored fileUrl (server paths are not fetchable; name only). */
export function storedFileName(fileUrl: string | null | undefined): string {
  const value = (fileUrl ?? '').trim();
  if (value.length === 0) return '';
  const parts = value.split(/[\\/]/);
  return parts[parts.length - 1] ?? '';
}
