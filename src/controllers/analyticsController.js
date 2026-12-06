import pool from '../config/db.js';
import { isEligibleForInternalReader } from '../utils/rightsClassifier.js';

// GET /api/analytics/overview
export const getAnalyticsOverview = async (req, res) => {
  try {
    const userId = req.user.id;

    const [
      shelfAgg,
      customBooksAgg,
      sessionTotalsAgg,
      legacyTotalsAgg,
      dailyAgg,
      monthlyAgg,
      continueReadingRes,
      recentlyOpenedRes,
      recentHistoryRes,
    ] = await Promise.all([
      pool.query(
        `SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE ul.shelf_status = 'currently_reading')::int AS currently_reading,
          COUNT(*) FILTER (WHERE ul.shelf_status = 'want_to_read')::int AS want_to_read,
          COUNT(*) FILTER (WHERE ul.shelf_status = 'completed')::int AS completed,
          COUNT(*) FILTER (WHERE ul.shelf_status = 'paused')::int AS paused,
          COALESCE(SUM(ul.total_time_seconds), 0)::int AS total_time_seconds
         FROM user_library ul
         JOIN catalog_books cb ON cb.id = ul.catalog_book_id
         WHERE ul.user_id = $1 AND cb.is_hidden = FALSE`,
        [userId]
      ),
      pool.query(
        `WITH book_totals AS (
          SELECT b.id, b.total_pages, COALESCE(SUM(rp.pages_read), 0)::int AS pages_read
          FROM books b
          LEFT JOIN reading_progress rp ON rp.book_id = b.id
          WHERE b.user_id = $1
          GROUP BY b.id
        )
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE pages_read > 0 AND pages_read < total_pages)::int AS in_progress,
          COUNT(*) FILTER (WHERE total_pages > 0 AND pages_read >= total_pages)::int AS completed
        FROM book_totals`,
        [userId]
      ),
      pool.query(
        `SELECT
          COUNT(*)::int AS sessions_count,
          COALESCE(SUM(pages_read), 0)::int AS pages_read,
          COALESCE(SUM(pages_read) FILTER (WHERE session_date = CURRENT_DATE), 0)::int AS pages_today,
          COALESCE(SUM(pages_read) FILTER (WHERE session_date >= CURRENT_DATE - INTERVAL '6 days'), 0)::int AS pages_last_7_days,
          COALESCE(SUM(duration_seconds), 0)::int AS duration_seconds
         FROM reading_sessions
         WHERE user_id = $1`,
        [userId]
      ),
      pool.query(
        `SELECT
          COUNT(rp.id)::int AS sessions_count,
          COALESCE(SUM(rp.pages_read), 0)::int AS pages_read,
          COALESCE(SUM(rp.pages_read) FILTER (WHERE rp.reading_date = CURRENT_DATE), 0)::int AS pages_today,
          COALESCE(SUM(rp.pages_read) FILTER (WHERE rp.reading_date >= CURRENT_DATE - INTERVAL '6 days'), 0)::int AS pages_last_7_days
         FROM reading_progress rp
         JOIN books b ON b.id = rp.book_id
         WHERE b.user_id = $1`,
        [userId]
      ),
      pool.query(
        `WITH days AS (
          SELECT generate_series(CURRENT_DATE - INTERVAL '13 days', CURRENT_DATE, INTERVAL '1 day')::date AS day
        ),
        combined AS (
          SELECT rp.reading_date AS day, rp.pages_read AS pages, 0 AS seconds
          FROM reading_progress rp
          JOIN books b ON b.id = rp.book_id
          WHERE b.user_id = $1 AND rp.reading_date >= CURRENT_DATE - INTERVAL '13 days'
          UNION ALL
          SELECT rs.session_date AS day, rs.pages_read AS pages, rs.duration_seconds AS seconds
          FROM reading_sessions rs
          WHERE rs.user_id = $1 AND rs.session_date >= CURRENT_DATE - INTERVAL '13 days'
        )
        SELECT
          to_char(d.day, 'YYYY-MM-DD') AS date_key,
          COALESCE(SUM(c.pages), 0)::int AS pages,
          COALESCE(SUM(c.seconds), 0)::int AS duration_seconds
        FROM days d
        LEFT JOIN combined c ON c.day = d.day
        GROUP BY d.day
        ORDER BY d.day ASC`,
        [userId]
      ),
      pool.query(
        `WITH months AS (
          SELECT date_trunc('month', generate_series(
            date_trunc('month', CURRENT_DATE) - INTERVAL '5 months',
            date_trunc('month', CURRENT_DATE),
            INTERVAL '1 month'
          ))::date AS m
        ),
        activity AS (
          SELECT date_trunc('month', rp.reading_date)::date AS m, rp.pages_read AS pages, 0 AS seconds, 1 AS sessions
          FROM reading_progress rp
          JOIN books b ON b.id = rp.book_id
          WHERE b.user_id = $1 AND rp.reading_date >= date_trunc('month', CURRENT_DATE) - INTERVAL '5 months'
          UNION ALL
          SELECT date_trunc('month', rs.session_date)::date AS m, rs.pages_read AS pages, rs.duration_seconds AS seconds, 1 AS sessions
          FROM reading_sessions rs
          WHERE rs.user_id = $1 AND rs.session_date >= date_trunc('month', CURRENT_DATE) - INTERVAL '5 months'
        ),
        completions AS (
          SELECT date_trunc('month', completed_at)::date AS m, COUNT(*)::int AS completed_count
          FROM user_library
          WHERE user_id = $1 AND completed_at >= date_trunc('month', CURRENT_DATE) - INTERVAL '5 months'
          GROUP BY 1
        )
        SELECT
          to_char(months.m, 'YYYY-MM') AS month,
          COALESCE(SUM(a.sessions), 0)::int AS sessions_count,
          COALESCE(SUM(a.pages), 0)::int AS pages_read,
          COALESCE(SUM(a.seconds), 0)::int AS duration_seconds,
          COALESCE(MAX(c.completed_count), 0)::int AS books_completed
        FROM months
        LEFT JOIN activity a ON a.m = months.m
        LEFT JOIN completions c ON c.m = months.m
        GROUP BY months.m
        ORDER BY months.m ASC`,
        [userId]
      ),
      pool.query(
        `SELECT
          ul.*,
          cb.source, cb.source_id, cb.title, cb.authors, cb.cover_url,
          cb.rights_verified, cb.reading_access, cb.epub_url, cb.pdf_url, cb.reading_url
         FROM user_library ul
         JOIN catalog_books cb ON cb.id = ul.catalog_book_id
         WHERE ul.user_id = $1
           AND cb.is_hidden = FALSE
           AND ul.shelf_status IN ('currently_reading', 'paused')
         ORDER BY COALESCE(ul.last_read_at, ul.updated_at) DESC, ul.id DESC
         LIMIT 4`,
        [userId]
      ),
      pool.query(
        `SELECT
          ul.id, ul.catalog_book_id, ul.shelf_status, ul.completion_percent,
          ul.current_chapter, ul.last_read_at, ul.total_time_seconds,
          cb.title, cb.authors, cb.cover_url, cb.rights_verified, cb.reading_access, cb.epub_url, cb.pdf_url
         FROM user_library ul
         JOIN catalog_books cb ON cb.id = ul.catalog_book_id
         WHERE ul.user_id = $1 AND cb.is_hidden = FALSE AND ul.last_read_at IS NOT NULL
         ORDER BY ul.last_read_at DESC
         LIMIT 6`,
        [userId]
      ),
      pool.query(
        `SELECT * FROM (
          SELECT
            'digital'::text AS kind,
            rs.id,
            rs.user_library_id AS target_id,
            rs.catalog_book_id,
            cb.title,
            rs.pages_read,
            rs.progress_percent,
            rs.duration_seconds,
            rs.session_date AS activity_date,
            rs.ended_at AS activity_at
          FROM reading_sessions rs
          JOIN catalog_books cb ON cb.id = rs.catalog_book_id
          WHERE rs.user_id = $1
          UNION ALL
          SELECT
            'manual'::text AS kind,
            rp.id,
            rp.book_id AS target_id,
            NULL::int AS catalog_book_id,
            b.title,
            rp.pages_read,
            NULL::numeric AS progress_percent,
            0::int AS duration_seconds,
            rp.reading_date AS activity_date,
            rp.created_at AS activity_at
          FROM reading_progress rp
          JOIN books b ON b.id = rp.book_id
          WHERE b.user_id = $1
        ) merged
        ORDER BY activity_at DESC, id DESC
        LIMIT 10`,
        [userId]
      ),
    ]);

    const shelf = shelfAgg.rows[0];
    const custom = customBooksAgg.rows[0];
    const sess = sessionTotalsAgg.rows[0];
    const legacy = legacyTotalsAgg.rows[0];

    const mapShelfSummary = (r) => ({
      id: r.id,
      catalog_book_id: r.catalog_book_id,
      shelf_status: r.shelf_status,
      completion_percent: Number(r.completion_percent || 0),
      current_chapter: r.current_chapter,
      current_page: r.current_page,
      total_pages: r.total_pages,
      total_time_seconds: r.total_time_seconds,
      last_read_at: r.last_read_at,
      title: r.title,
      authors: r.authors,
      cover_url: r.cover_url,
      eligible_for_reader: isEligibleForInternalReader(r),
      reading_url: r.reading_url,
    });

    return res.status(200).json({
      library: {
        total: shelf.total + custom.total,
        digital_total: shelf.total,
        custom_total: custom.total,
        currently_reading: shelf.currently_reading + custom.in_progress,
        want_to_read: shelf.want_to_read,
        completed: shelf.completed + custom.completed,
        paused: shelf.paused,
      },
      reading: {
        total_pages_read: sess.pages_read + legacy.pages_read,
        pages_today: sess.pages_today + legacy.pages_today,
        pages_last_7_days: sess.pages_last_7_days + legacy.pages_last_7_days,
        total_sessions: sess.sessions_count + legacy.sessions_count,
        total_time_seconds: shelf.total_time_seconds || sess.duration_seconds,
      },
      daily_activity: dailyAgg.rows,
      monthly_stats: monthlyAgg.rows,
      continue_reading: continueReadingRes.rows.map(mapShelfSummary),
      recently_opened: recentlyOpenedRes.rows.map(mapShelfSummary),
      recent_history: recentHistoryRes.rows,
    });
  } catch (error) {
    console.error('Analytics overview error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};
