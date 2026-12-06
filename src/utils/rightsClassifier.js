import { ALLOWED_MEDIA_HOSTS, sanitizeExternalUrl } from './urlSecurity.js';

export const READING_ACCESS = Object.freeze({
  VERIFIED_PUBLIC_DOMAIN: 'verified_public_domain',
  OPENLY_LICENSED: 'openly_licensed',
  AUTHORIZED_FULL_TEXT: 'authorized_full_text',
  EXTERNAL_PREVIEW: 'external_preview',
  METADATA_ONLY: 'metadata_only',
  RESTRICTED: 'restricted',
});

export const INTERNAL_READABLE_ACCESS = new Set([
  READING_ACCESS.VERIFIED_PUBLIC_DOMAIN,
  READING_ACCESS.OPENLY_LICENSED,
  READING_ACCESS.AUTHORIZED_FULL_TEXT,
]);

export function isEligibleForInternalReader(book) {
  if (!book || book.rights_verified !== true) return false;
  if (!INTERNAL_READABLE_ACCESS.has(book.reading_access)) return false;
  return Boolean(book.epub_url || book.pdf_url);
}

/**
 * Classifies rights and allowed reading mode for Project Gutenberg editions.
 * Respects Gutenberg copyright flags: items marked copyrighted or lacking verified
 * public-domain metadata are never marked for internal full-text streaming/download.
 */
export function classifyGutenbergRights({
  sourceId,
  copyrightFlag,
  rightsText = '',
  epubUrl = null,
  pdfUrl = null,
  readingUrl = null,
}) {
  const safeReadingUrl =
    sanitizeExternalUrl(readingUrl, ALLOWED_MEDIA_HOSTS) ||
    `https://www.gutenberg.org/ebooks/${encodeURIComponent(String(sourceId))}`;
  const safeEpub = sanitizeExternalUrl(epubUrl, ALLOWED_MEDIA_HOSTS);
  const safePdf = sanitizeExternalUrl(pdfUrl, ALLOWED_MEDIA_HOSTS);
  const normalizedRights = String(rightsText || '').toLowerCase();

  const explicitlyCopyrighted =
    copyrightFlag === true ||
    normalizedRights.includes('copyrighted') ||
    normalizedRights.includes('all rights reserved');

  const explicitlyPublicDomain =
    !explicitlyCopyrighted &&
    (copyrightFlag === false || normalizedRights.includes('public domain'));

  const now = new Date().toISOString();

  if (explicitlyCopyrighted) {
    return {
      copyright_status: 'copyrighted',
      license_type: rightsText || 'Copyrighted (Special Distribution)',
      rights_verified: false,
      reading_access: READING_ACCESS.RESTRICTED,
      reading_url: safeReadingUrl,
      epub_url: null,
      pdf_url: null,
      download_allowed: false,
      attribution: 'Copyrighted work listed on Project Gutenberg. Read via the official Project Gutenberg page subject to its notice.',
      rights_checked_at: now,
    };
  }

  if (explicitlyPublicDomain && (safeEpub || safePdf)) {
    return {
      copyright_status: 'public_domain',
      license_type: rightsText || 'Public domain in the USA.',
      rights_verified: true,
      reading_access: READING_ACCESS.VERIFIED_PUBLIC_DOMAIN,
      reading_url: safeReadingUrl,
      epub_url: safeEpub,
      pdf_url: safePdf,
      download_allowed: true,
      attribution: 'Public domain edition via Project Gutenberg (www.gutenberg.org). Copyright status may vary outside the United States.',
      rights_checked_at: now,
    };
  }

  if (explicitlyPublicDomain) {
    return {
      copyright_status: 'public_domain',
      license_type: rightsText || 'Public domain in the USA.',
      rights_verified: true,
      reading_access: READING_ACCESS.EXTERNAL_PREVIEW,
      reading_url: safeReadingUrl,
      epub_url: null,
      pdf_url: null,
      download_allowed: false,
      attribution: 'Public domain edition via Project Gutenberg (www.gutenberg.org). No EPUB/PDF file available for the in-app reader.',
      rights_checked_at: now,
    };
  }

  return {
    copyright_status: 'unknown',
    license_type: rightsText || 'Unverified',
    rights_verified: false,
    reading_access: READING_ACCESS.METADATA_ONLY,
    reading_url: safeReadingUrl,
    epub_url: null,
    pdf_url: null,
    download_allowed: false,
    attribution: 'Catalog metadata via Project Gutenberg (www.gutenberg.org). Rights unverified for direct reading.',
    rights_checked_at: now,
  };
}

/**
 * Classifies Open Library search entries strictly as discovery / external preview / metadata.
 * Never bypasses Open Library lending/borrow restrictions or assumes free redistribution rights.
 */
export function classifyOpenLibraryRights({
  workKey,
  ebookAccess = '',
  publicScan = false,
}) {
  const normalizedKey = String(workKey || '').startsWith('/works/')
    ? workKey
    : `/works/${String(workKey || '').replace(/^\/+/, '')}`;
  const readingUrl = sanitizeExternalUrl(
    `https://openlibrary.org${normalizedKey}`,
    ALLOWED_MEDIA_HOSTS
  );
  const access = String(ebookAccess || '').toLowerCase();
  const now = new Date().toISOString();

  if (access === 'public' && publicScan === true) {
    return {
      copyright_status: 'public_domain_external',
      license_type: 'Open Library Public Scan (External)',
      rights_verified: false,
      reading_access: READING_ACCESS.EXTERNAL_PREVIEW,
      reading_url: readingUrl,
      epub_url: null,
      pdf_url: null,
      download_allowed: false,
      attribution: 'Discovery metadata from Open Library (openlibrary.org). View or read directly on Open Library.',
      rights_checked_at: now,
    };
  }

  if (access === 'public' || access === 'borrowable') {
    return {
      copyright_status: access === 'borrowable' ? 'copyrighted_lending' : 'unverified_external',
      license_type: access === 'borrowable' ? 'Controlled Digital Lending (Open Library)' : 'External Access Only',
      rights_verified: false,
      reading_access: READING_ACCESS.EXTERNAL_PREVIEW,
      reading_url: readingUrl,
      epub_url: null,
      pdf_url: null,
      download_allowed: false,
      attribution: 'Discovery metadata from Open Library (openlibrary.org). Reading or borrowing is handled exclusively on Open Library.',
      rights_checked_at: now,
    };
  }

  return {
    copyright_status: 'unknown',
    license_type: 'Metadata Only',
    rights_verified: false,
    reading_access: READING_ACCESS.METADATA_ONLY,
    reading_url: readingUrl,
    epub_url: null,
    pdf_url: null,
    download_allowed: false,
    attribution: 'Bibliographic record from Open Library (openlibrary.org). No full-text edition available in ReadTrack.',
    rights_checked_at: now,
  };
}
