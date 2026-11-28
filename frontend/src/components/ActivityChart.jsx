import { useI18n } from '../i18n/I18nContext.jsx';

export default function ActivityChart({ series = [] }) {
  const { formatDate, formatNumber, t } = useI18n();
  const maxPages = Math.max(10, ...series.map((d) => d.pages));
  const hasAny = series.some((d) => d.pages > 0);

  if (!hasAny) {
    return (
      <div className="empty-state" style={{ padding: '28px 12px' }}>
        <p style={{ margin: 0 }}>{t('dash.noActivity')}</p>
      </div>
    );
  }

  const width = 560;
  const height = 180;
  const padTop = 18;
  const padBottom = 28;
  const chartH = height - padTop - padBottom;
  const step = width / Math.max(1, series.length);
  const barW = Math.max(14, step - 12);

  return (
    <div style={{ width: '100%', overflowX: 'auto' }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', minWidth: 360, height: 'auto', display: 'block' }}
        role="img"
        aria-label={t('dash.activity14Days')}
      >
        <line x1="0" y1={padTop + chartH} x2={width} y2={padTop + chartH} stroke="var(--line)" strokeWidth="1" />
        <line x1="0" y1={padTop + chartH / 2} x2={width} y2={padTop + chartH / 2} stroke="var(--line)" strokeDasharray="3 3" strokeWidth="1" />
        {series.map((d, idx) => {
          const barH = Math.round((d.pages / maxPages) * chartH);
          const x = idx * step + (step - barW) / 2;
          const y = padTop + chartH - barH;
          const label = formatDate(d.dateObj, { month: 'short', day: 'numeric' });
          const showTick = idx === 0 || idx === 6 || idx === series.length - 1;
          return (
            <g key={d.dateKey}>
              <title>{`${label}: ${formatNumber(d.pages)} ${t('common.pagesUnit')}`}</title>
              <rect
                x={x}
                y={d.pages > 0 ? Math.min(y, padTop + chartH - 4) : padTop + chartH - 2}
                width={barW}
                height={d.pages > 0 ? Math.max(4, barH) : 2}
                rx="4"
                fill={d.pages > 0 ? 'var(--accent)' : 'var(--line)'}
              />
              {d.pages > 0 && (
                <text
                  x={x + barW / 2}
                  y={Math.max(12, y - 5)}
                  textAnchor="middle"
                  fontSize="10"
                  fill="var(--ink-soft)"
                >
                  {d.pages}
                </text>
              )}
              {showTick && (
                <text
                  x={x + barW / 2}
                  y={height - 6}
                  textAnchor="middle"
                  fontSize="10"
                  fill="var(--ink-soft)"
                >
                  {label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

