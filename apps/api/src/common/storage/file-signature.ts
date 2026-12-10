/**
 * Checks that a file's first bytes are what its announced type always starts
 * with. This catches a file of one kind uploaded under another's name; it is
 * not a malware scan and does not validate the rest of the file.
 */

/** How many leading bytes `matchesFileType` needs. */
export const SIGNATURE_BYTES = 12;

const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0): boolean =>
  bytes.length >= offset + signature.length &&
  signature.every((value, index) => bytes[offset + index] === value);

const SIGNATURES: Record<string, (bytes: Uint8Array) => boolean> = {
  'image/jpeg': (bytes) => startsWith(bytes, [0xff, 0xd8, 0xff]),
  'image/png': (bytes) => startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  // "RIFF", four bytes of length, then "WEBP".
  'image/webp': (bytes) =>
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8),
  // "%PDF-"
  'application/pdf': (bytes) => startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]),
};

/** False for a type with no known signature: only listed types may be uploaded. */
export function matchesFileType(bytes: Uint8Array, mimeType: string): boolean {
  return SIGNATURES[mimeType]?.(bytes) ?? false;
}
