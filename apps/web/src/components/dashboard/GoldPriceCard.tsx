import { Coins, RefreshCw } from 'lucide-react';
import type { XauUsdPriceQuote } from '../../api/marketPrice';
import { formatUtcDateTime } from '../../lib/format';
import MetricCard from './MetricCard';

type GoldPriceCardProps = {
  quote: XauUsdPriceQuote | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  onRefresh: () => void;
};

const usdFormatter = new Intl.NumberFormat('fr-FR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export default function GoldPriceCard({
  quote,
  loading,
  refreshing,
  error,
  onRefresh,
}: GoldPriceCardProps) {
  const stale = Boolean(quote && (quote.stale || error));
  const initialLoading = loading && !quote;
  const unavailable = !quote && !loading && Boolean(error);

  return (
    <MetricCard
      label="Or spot · XAUUSD"
      icon={Coins}
      tone="amber"
      footer={
        <>
          <a
            className="gold-price-source"
            href={quote?.source.url ?? 'https://xaus.com/'}
            target="_blank"
            rel="noopener nofollow"
          >
            Source : {quote?.source.name ?? 'XAUS.com'}
          </a>
          <span className="gold-price-auto">Auto 30 s</span>
          <button
            type="button"
            className="gold-price-refresh"
            onClick={onRefresh}
            disabled={loading || refreshing}
            aria-label="Actualiser le prix XAUUSD"
          >
            <RefreshCw size={11} className={loading || refreshing ? 'spin' : undefined} />
          </button>
        </>
      }
    >
      {initialLoading ? (
        <div className="gold-price-value" aria-busy="true">
          <span className="gold-price-number">—</span>
          <span className="gold-price-unit">Chargement…</span>
        </div>
      ) : unavailable ? (
        <>
          <div className="gold-price-value">
            <span className="gold-price-number">—</span>
            <span className="gold-price-unit">Indisponible</span>
          </div>
          <div className="dash-metric-line gold-price-error">{error}</div>
        </>
      ) : quote ? (
        <>
          <div className="gold-price-value">
            <span className="gold-price-number">{usdFormatter.format(quote.price)}</span>
            <span className="gold-price-unit">USD/oz</span>
            <span className={`gold-price-freshness ${stale ? 'is-stale' : 'is-fresh'}`}>
              {stale ? 'Retardé' : 'Temps réel'}
            </span>
          </div>
          <div className="dash-metric-line">Cotation : {formatUtcDateTime(quote.quoteTime)}</div>
          {error ? <div className="gold-price-error">Actualisation impossible : {error}</div> : null}
        </>
      ) : (
        <div className="dash-metric-line">Prix XAUUSD indisponible.</div>
      )}
    </MetricCard>
  );
}
