import { useI18n } from '../i18n/I18nContext.jsx';

const ACCESS_META = {
  verified_public_domain: { cls: 'badge-ok', key: 'rights.verifiedPublicDomain' },
  openly_licensed: { cls: 'badge-ok', key: 'rights.openlyLicensed' },
  authorized_full_text: { cls: 'badge-ok', key: 'rights.authorizedFullText' },
  external_preview: { cls: 'badge-accent', key: 'rights.externalPreview' },
  metadata_only: { cls: 'badge-muted', key: 'rights.metadataOnly' },
  restricted: { cls: 'badge-danger', key: 'rights.restricted' },
};

export function AccessBadge({ access }) {
  const { t } = useI18n();
  const meta = ACCESS_META[access] || ACCESS_META.metadata_only;
  return <span className={`badge ${meta.cls}`}>{t(meta.key)}</span>;
}

export function SourceLabel({ source }) {
  if (source === 'gutenberg') return 'Project Gutenberg';
  if (source === 'open_library') return 'Open Library';
  return source || 'Catalog';
}
