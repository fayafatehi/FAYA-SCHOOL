/**
 * expo-document-picker stand-in: the student cancels the picker.
 */
export async function getDocumentAsync(_options?: unknown): Promise<{ canceled: boolean }> {
  return { canceled: true };
}

export const DocumentPicker = { getDocumentAsync };
