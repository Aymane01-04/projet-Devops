import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';

export type DataStatus = 'REAL' | 'NOT_CONFIGURED' | 'ERROR';
export type Trend = 'BULLISH' | 'BEARISH' | 'NEUTRAL';

const TREND_LABELS: Record<Trend, string> = {
  BULLISH: 'Bullish',
  BEARISH: 'Bearish',
  NEUTRAL: 'Neutral',
};

const STATUS_LABELS: Record<DataStatus, string> = {
  REAL: 'Real data',
  NOT_CONFIGURED: 'Non configuré',
  ERROR: 'Erreur',
};

export function TrendBadge({ trend }: { trend: Trend }) {
  const Icon = trend === 'BULLISH' ? ArrowUpRight : trend === 'BEARISH' ? ArrowDownRight : Minus;
  return (
    <span className={`badge trend-badge trend-${trend.toLowerCase()}`}>
      <Icon size={12} />
      {TREND_LABELS[trend]}
    </span>
  );
}

export function DataStatusBadge({ status }: { status: DataStatus }) {
  return <span className={`badge status-badge status-${status.toLowerCase().replace('_', '-')}`}>{STATUS_LABELS[status]}</span>;
}
