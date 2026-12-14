import {
  Box,
  // eslint-disable-next-line no-restricted-imports -- href + variant="text" 連携が @nagiyu/ui Button 未対応のため保留 (Issue #2900 Phase 2 以降で置換予定)
  Button,
  Card,
  CardActionArea,
  // eslint-disable-next-line no-restricted-imports -- color="info" / label プロップが @nagiyu/ui Chip 未対応のため保留 (Issue #2900 Phase 2 以降で置換予定)
  Chip,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  // eslint-disable-next-line no-restricted-imports -- sx={{ minWidth }} と size="small" の組み合わせが必要なため MUI TextField を利用する
  TextField,
  Typography,
} from '@mui/material';
import { formatJstDateTime, hasPermission } from '@nagiyu/common';
import { AccessDeniedView, ErrorAlert } from '@nagiyu/ui';
import type { ErrorEvent } from '@nagiyu/common';
import { getDynamoDBDocumentClient } from '@nagiyu/aws';
import { createErrorEventReader, type ListErrorEventsQuery } from '@nagiyu/admin-core';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { buildUnreadableMessage, formatUnreadableDetail } from '@/lib/errors/unreadable';
import { buildErrorsListHref } from '@/lib/errors/back-href';
import {
  INVALID_CURSOR_WARNING,
  listWithCursorFallback,
} from '@/lib/errors/list-with-cursor-fallback';
import SeverityChip from '@/components/errors/SeverityChip';
import PeriodFilterSelect from '@/components/errors/PeriodFilterSelect';

const ERROR_MESSAGES = {
  ERROR_EVENTS_TABLE_NAME_REQUIRED: 'ERROR_EVENTS_TABLE_NAME が設定されていません',
} as const;

const PERIOD_PRESETS = [
  { label: '直近 24 時間', value: '24h', hours: 24 },
  { label: '直近 7 日', value: '7d', hours: 24 * 7 },
  { label: '直近 30 日', value: '30d', hours: 24 * 30 },
  { label: '指定なし', value: 'all', hours: 0 },
] as const;

type PeriodPresetValue = (typeof PERIOD_PRESETS)[number]['value'];

function isPeriodPreset(value: string): value is PeriodPresetValue {
  return PERIOD_PRESETS.some((preset) => preset.value === value);
}

function getReader() {
  const docClient =
    process.env.USE_IN_MEMORY_DB === 'true' ? undefined : getDynamoDBDocumentClient();
  const tableName = process.env.ERROR_EVENTS_TABLE_NAME;

  if (!docClient) {
    return createErrorEventReader(undefined, undefined);
  }

  if (!tableName) {
    throw new Error(ERROR_MESSAGES.ERROR_EVENTS_TABLE_NAME_REQUIRED);
  }

  return createErrorEventReader(docClient, tableName);
}

function buildQueryFromSearchParams(searchParams: {
  serviceId?: string;
  period?: string;
  cursor?: string;
}): ListErrorEventsQuery {
  const query: ListErrorEventsQuery = {};

  if (searchParams.serviceId) {
    query.serviceId = searchParams.serviceId;
  }

  const periodValue = searchParams.period ?? '24h';
  const period = isPeriodPreset(periodValue) ? periodValue : '24h';
  const preset = PERIOD_PRESETS.find((p) => p.value === period);
  if (preset && preset.hours > 0) {
    const fromMillis = Date.now() - preset.hours * 60 * 60 * 1000;
    query.from = new Date(fromMillis).toISOString();
  }

  if (searchParams.cursor) {
    query.cursor = searchParams.cursor;
  }

  return query;
}

// 空白の無い長い概要で表が広がって操作列が押し出されないよう、概要の列だけ折り返す。
// 最小幅が無いと他の列に幅を取られて極端に潰れる
const SUMMARY_CELL_SX = { minWidth: 240, overflowWrap: 'anywhere' } as const;

// 日時や操作ボタンは、列が狭いときに途中で改行されると読みにくい
const NO_WRAP_CELL_SX = { whiteSpace: 'nowrap' } as const;

// 狭い画面では表の列が収まらず、重大度やタイトルが横スクロールの先に隠れる。
// 狭い画面は行ごとの縦積みに切り替え、広い画面だけ表を出す
const TABLE_DISPLAY_SX = { display: { xs: 'none', sm: 'block' } } as const;
const STACKED_LIST_DISPLAY_SX = { display: { xs: 'block', sm: 'none' } } as const;

// 長いタイトルや本文で 1 行が高くなり、ほかの行が画面から押し出されないよう、一覧では切って出す。
// 全文は詳細画面で読める
function truncateText(text: string): string {
  const max = 80;
  if (text.length <= max) {
    return text;
  }
  return `${text.slice(0, max)}…`;
}

function buildDetailHref(event: ErrorEvent, backHref: string): string {
  const params = new URLSearchParams({
    at: String(event.occurredAt),
    serviceId: event.serviceId,
    back: backHref,
  });
  return `/errors/${encodeURIComponent(event.eventId)}?${params.toString()}`;
}

type PageSearchParams = {
  serviceId?: string;
  period?: string;
  cursor?: string;
};

export default async function ErrorsListPage({
  searchParams,
}: {
  searchParams: Promise<PageSearchParams>;
}) {
  const session = await getSession();
  if (!session) {
    const authUrl = process.env.NEXT_PUBLIC_AUTH_URL || process.env.NEXTAUTH_URL || '';
    redirect(`${authUrl}/signin`);
  }

  if (!hasPermission(session.user.roles, 'errors:read')) {
    return (
      <>
        <AccessDeniedView
          authUrl={process.env.NEXT_PUBLIC_AUTH_URL || process.env.NEXTAUTH_URL || ''}
        />
        <Box sx={{ p: 3, textAlign: 'center' }}>
          <Button href="/dashboard" variant="text">
            ← ダッシュボードへ戻る
          </Button>
        </Box>
      </>
    );
  }

  const rawParams = (await searchParams) ?? {};
  // 入力欄に紛れた前後の空白で完全一致の絞り込みが 0 件にならないよう、検索にも引き継ぎにも除いた値を使う
  const serviceId = rawParams.serviceId?.trim() || undefined;
  const params: PageSearchParams = { ...rawParams, serviceId };
  const query = buildQueryFromSearchParams(params);
  const reader = getReader();
  const { result, cursorIgnored } = await listWithCursorFallback(reader, query);
  const { items, unreadable, nextCursor } = result;

  const periodValue = isPeriodPreset(params.period ?? '24h') ? (params.period ?? '24h') : '24h';

  const nextHref = nextCursor
    ? buildErrorsListHref({ serviceId: params.serviceId, period: periodValue, cursor: nextCursor })
    : null;
  // 詳細から戻ったとき、今の絞り込みと位置を再現する。読めなかった cursor は引き継がない
  const backHref = buildErrorsListHref({
    serviceId: params.serviceId,
    period: periodValue,
    cursor: cursorIgnored ? undefined : query.cursor,
  });

  return (
    <Box sx={{ p: 3, maxWidth: 1200, mx: 'auto' }}>
      <Typography variant="h4" component="h1" gutterBottom>
        エラー履歴
      </Typography>

      <Paper sx={{ p: 2, mb: 2 }}>
        <form method="get" action="/errors">
          <Box
            sx={{
              display: 'flex',
              flexDirection: { xs: 'column', sm: 'row' },
              alignItems: { xs: 'stretch', sm: 'flex-end' },
              gap: 2,
            }}
          >
            <TextField
              name="serviceId"
              label="サービス ID"
              defaultValue={params.serviceId ?? ''}
              size="small"
              sx={{ minWidth: 200 }}
            />
            <Box sx={{ minWidth: 200 }}>
              <PeriodFilterSelect
                defaultValue={periodValue}
                options={PERIOD_PRESETS.map((preset) => ({
                  value: preset.value,
                  label: preset.label,
                }))}
              />
            </Box>
            <Button type="submit" variant="contained">
              絞り込み
            </Button>
          </Box>
        </form>
      </Paper>

      {cursorIgnored && <ErrorAlert severity="warning" message={INVALID_CURSOR_WARNING} />}

      {unreadable.length > 0 && (
        <ErrorAlert
          severity="warning"
          message={buildUnreadableMessage(unreadable.length)}
          details={unreadable.map(formatUnreadableDetail)}
        />
      )}

      {items.length === 0 ? (
        <Paper sx={{ p: 4, textAlign: 'center' }}>
          <Typography color="text.secondary">エラー履歴がありません</Typography>
        </Paper>
      ) : (
        <>
          <TableContainer component={Paper} sx={TABLE_DISPLAY_SX}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell sx={NO_WRAP_CELL_SX}>発生時刻 (JST)</TableCell>
                  <TableCell sx={NO_WRAP_CELL_SX}>サービス</TableCell>
                  <TableCell sx={NO_WRAP_CELL_SX}>重大度</TableCell>
                  <TableCell sx={{ ...NO_WRAP_CELL_SX, ...SUMMARY_CELL_SX }}>
                    タイトル / 概要
                  </TableCell>
                  <TableCell sx={NO_WRAP_CELL_SX}></TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((event) => (
                  <TableRow key={`${event.serviceId}#${event.occurredAt}#${event.eventId}`}>
                    <TableCell sx={NO_WRAP_CELL_SX}>
                      {formatJstDateTime(event.occurredAt, { seconds: true })}
                    </TableCell>
                    <TableCell>
                      <Chip label={event.serviceId} size="small" />
                    </TableCell>
                    <TableCell>
                      <SeverityChip severity={event.severity} />
                    </TableCell>
                    <TableCell sx={SUMMARY_CELL_SX}>
                      <Typography variant="body2" component="div" sx={{ fontWeight: 'bold' }}>
                        {truncateText(event.title)}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {truncateText(event.message)}
                      </Typography>
                    </TableCell>
                    <TableCell sx={NO_WRAP_CELL_SX}>
                      <Button href={buildDetailHref(event, backHref)} size="small" variant="text">
                        詳細
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <Box
            component="ul"
            aria-label="エラー履歴"
            sx={{ ...STACKED_LIST_DISPLAY_SX, listStyle: 'none', p: 0, m: 0 }}
          >
            {items.map((event) => (
              <Box
                component="li"
                key={`${event.serviceId}#${event.occurredAt}#${event.eventId}`}
                sx={{ mb: 1 }}
              >
                <Card>
                  <CardActionArea href={buildDetailHref(event, backHref)} sx={{ p: 2 }}>
                    <Box
                      sx={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: 1,
                        mb: 1,
                      }}
                    >
                      <SeverityChip severity={event.severity} />
                      <Chip label={event.serviceId} size="small" />
                      <Typography variant="caption" color="text.secondary">
                        {formatJstDateTime(event.occurredAt, { seconds: true })}
                      </Typography>
                    </Box>
                    <Typography
                      variant="body2"
                      component="div"
                      sx={{ fontWeight: 'bold', overflowWrap: 'anywhere' }}
                    >
                      {truncateText(event.title)}
                    </Typography>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ overflowWrap: 'anywhere' }}
                    >
                      {truncateText(event.message)}
                    </Typography>
                  </CardActionArea>
                </Card>
              </Box>
            ))}
          </Box>
        </>
      )}

      {nextHref && (
        <Box sx={{ mt: 2, textAlign: 'center' }}>
          <Button href={nextHref} variant="outlined">
            次のページ
          </Button>
        </Box>
      )}

      <Box sx={{ mt: 3 }}>
        <Button href="/dashboard" variant="text">
          ← ダッシュボードへ戻る
        </Button>
      </Box>
    </Box>
  );
}
